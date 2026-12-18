using System.Collections.Concurrent;
using AirPods.Settings;
using WPods.Core;
using WPods.Service;

Environment.SetEnvironmentVariable("AIRPODS_SERVICE_LOG_DIRECTORY", Path.Combine(AppContext.BaseDirectory, "logs"));
int passed = 0;
void Check(bool condition, string name)
{
    if (!condition) throw new InvalidOperationException(name);
    passed++;
    Console.WriteLine($"PASS {name}");
}

Check(Models.FromProximityId(0x2030)?.Name == "AirPods 5 (Wireless Charging Case)"
    && Models.FromProximityId(0x2030) == Models.FromModelNumber("A3439")
    && Models.FromProximityId(0x2036) == Models.FromModelNumber("A3531")
    && Models.FromProximityId(0x2030) != Models.FromProximityId(0x2036),
    "AirPods 5 wireless and USB-C model variants remain distinct");

DateTimeOffset receivedAt = DateTimeOffset.UtcNow;
const ulong senderOne = 0x401122334455;
const ulong senderTwo = 0x402233445566;
byte[] beacon = new byte[27];
new byte[] { 0x07, 0x19, 0x01, 0x30, 0x20, 0x20, 0x86, 0x54 }.CopyTo(beacon, 0);
var samples = new BleBatterySamples();
samples.Observe(senderOne, randomAddress: true, beacon, receivedAt);
var reading = samples.Snapshot().Single();
Check(reading.ProductId == 0x2030 && reading.ReceivedAt == receivedAt
    && reading.Batteries.Left == new Battery(60, BatteryStatus.Charging)
    && reading.Batteries.Right == new Battery(80, BatteryStatus.Discharging)
    && reading.Batteries.Case == new Battery(40, BatteryStatus.Charging),
    "public fields decode three coarse battery levels and their charging flags");

beacon[5] = 0;
beacon[6] = 0x68;
beacon[7] = 0x64;
samples.Observe(senderOne, randomAddress: true, beacon, receivedAt.AddSeconds(1));
Check(samples.Snapshot().Single().Batteries == reading.Batteries,
    "when the primary bud changes, the levels still belong to the same sides");

beacon[6] = 0xFA;
beacon[7] = 0x0B;
samples.Observe(senderOne, randomAddress: true, beacon, receivedAt.AddSeconds(2));
samples.Observe(senderTwo, randomAddress: true, beacon, receivedAt);
beacon[6] = 0x38;
samples.Observe(senderOne, randomAddress: true, beacon, receivedAt);
var latest = samples.Snapshot();
Check(latest.Length == 2 && latest[0].Sender != latest[1].Sender
    && latest[0].Batteries.Left.Percent is null && latest[0].Batteries.Right.Percent == 100
    && latest[0].Batteries.Case.Percent is null && latest[0].ReceivedAt == receivedAt.AddSeconds(2),
    "same-model senders stay separate, missing levels replace old values, and late packets are ignored");

var rejectedBeacons = new BleBatterySamples();
rejectedBeacons.Observe(senderOne, randomAddress: true, beacon.AsSpan(0, 7), receivedAt);
rejectedBeacons.Observe(senderOne, randomAddress: false, beacon, receivedAt);
beacon[3] = 0x35; // A standalone case sender has a separate format.
rejectedBeacons.Observe(senderOne, randomAddress: true, beacon, receivedAt);
beacon[3] = 0x30;
beacon[2] = 0x00;
rejectedBeacons.Observe(senderOne, randomAddress: true, beacon, receivedAt);
Check(rejectedBeacons.Snapshot().Length == 0, "truncated, unsupported and non-paired-state beacons do not produce readings");

var replies = new Queue<byte[]>(
[
    Aap.Handshake,
    [0x04, 0x00, 0x04, 0x00, 0x09, 0x00, 0x0D, 0x02],
    [0x01, 0x00, 0x04, 0x00, 0x00],
    [0x01, 0x00, 0x00, 0x00, 0x00, 0x00],
    [0x01, 0x00, 0x04, 0x00, 0x00, 0x00, 0x01, 0x00, 0x03, 0x00],
]);
var probeWrites = new List<byte[]>();
void RecordProbeWrite(ReadOnlyMemory<byte> packet) => probeWrites.Add(packet.ToArray());
int ReceiveProbePacket(Span<byte> buffer, TimeSpan _)
{
    if (!replies.TryDequeue(out byte[]? packet)) return 0;
    packet.CopyTo(buffer);
    return packet.Length;
}

TimeSpan probeWait = TimeSpan.FromSeconds(1);
ushort? probe = AapConnectionCheck.Run(RecordProbeWrite, ReceiveProbePacket, probeWait, CancellationToken.None);
Check(probe == 0 && replies.Count == 0 && probeWrites.Count == 1 && probeWrites[0].SequenceEqual(Aap.Handshake),
    "only a complete AAP response for service 4 confirms a probe that sends the handshake alone");

replies.Enqueue([0x01, 0x00, 0x04, 0x00, 0x85, 0x00]);
probe = AapConnectionCheck.Run(RecordProbeWrite, ReceiveProbePacket, probeWait, CancellationToken.None);
Check(probe == 0x0085, "a refusal from the device remains distinguishable from a successful probe");

replies.Enqueue(Aap.Handshake);
probe = AapConnectionCheck.Run(RecordProbeWrite, ReceiveProbePacket, probeWait, CancellationToken.None);
Check(probe is null, "an echoed outbound probe followed by silence does not count as a device reply");

using (var canceledProbe = new CancellationTokenSource())
{
    int formerWrites = probeWrites.Count;
    canceledProbe.Cancel();
    bool canceled = false;
    try { AapConnectionCheck.Run(RecordProbeWrite, ReceiveProbePacket, probeWait, canceledProbe.Token); }
    catch (OperationCanceledException) { canceled = true; }
    Check(canceled && probeWrites.Count == formerWrites, "canceling before the probe sends no packet");
}

var slots = new TransferSlots(64);
var held = new List<int>();
for (int i = 0; i < 64; i++)
{
    if (!slots.TryRent(out int slot) || held.Contains(slot)) throw new InvalidOperationException($"Non-exclusive slot {i}");
    held.Add(slot);
}
Check(held.Count == 64, "64 in-flight transfers own different buffers");
Check(!slots.TryRent(out _), "65th transfer cannot overwrite an in-flight buffer");
slots.Return(held[17]);
Check(slots.TryRent(out int released) && released == held[17], "out-of-order completion reuses only the released buffer");
slots.Return(released);
foreach (int slot in held.Where((_, index) => index != 17)) slots.Return(slot);
bool rejected = false;
try { slots.Return(released); } catch (InvalidOperationException) { rejected = true; }
Check(rejected, "duplicate completion cannot release a buffer twice");

var inFlight = new ConcurrentDictionary<int, byte>();
Parallel.For(0, 12, worker =>
{
    for (int i = 0; i < 5000; i++)
    {
        if (!slots.TryRent(out int slot)) { Thread.Yield(); continue; }
        if (!inFlight.TryAdd(slot, 0)) throw new InvalidOperationException("Concurrent buffer reuse");
        Thread.SpinWait(15);
        inFlight.TryRemove(slot, out _);
        slots.Return(slot);
    }
});
Check(inFlight.IsEmpty, "60,000 concurrent slot cycles preserve exclusive ownership");

var steps = new List<int>();
var failures = new List<Exception>();
bool clean = SessionCleanup.Run(failures.Add,
    () => { steps.Add(1); throw new IOException("transport lost"); },
    () => steps.Add(2),
    () => { steps.Add(3); throw new InvalidOperationException("watch removal failed"); },
    () => steps.Add(4));
Check(!clean && failures.Count == 2 && steps.SequenceEqual([1, 2, 3, 4]), "cleanup releases all remaining resources after multiple failures");

var hci = new HciProxy();
byte[] first = [0xFF, 1, 0xA1], second = [0xFF, 1, 0xB2];
hci.FeedEvents([.. first, .. second], complete: true);
byte[] buffer = new byte[64];
int read = hci.Take(events: true, buffer, out bool ended);
Check(ended && buffer.AsSpan(0, read).SequenceEqual(first), "coalesced USB input yields exactly one HCI event per interrupt transfer");
read = hci.Take(events: true, buffer, out ended);
Check(ended && buffer.AsSpan(0, read).SequenceEqual(second), "second HCI event remains separately available");
hci.FeedEvents(first.AsSpan(0, 2), complete: false);
Check(hci.Take(events: true, buffer, out _) == 0, "fragmented event waits for its payload");
hci.FeedEvents(first.AsSpan(2), complete: true);
read = hci.Take(events: true, buffer, out ended);
Check(ended && buffer.AsSpan(0, read).SequenceEqual(first), "fragmented event resumes without losing its boundary");

var confirmation = new SettingConfirmation(0x0D, 3);
confirmation.Observe([4, 0, 4, 0, 9, 0, 0x0D, 2]);
confirmation.Observe([4, 0, 4, 0, 9, 0, 0x28, 3]);
confirmation.Observe([0, 0, 4, 0, 9, 0, 0x0D, 3]);
confirmation.Observe([4, 0, 4, 0, 9, 0, 0x0D]);
Check(!confirmation.Reply.IsCompleted, "wrong value, unrelated report, malformed header and truncated reply cannot confirm a command");
confirmation.Observe([4, 0, 4, 0, 9, 0, 0x0D, 3]);
await confirmation.Reply.WaitAsync(TimeSpan.FromSeconds(1));
Check(confirmation.Reply.IsCompletedSuccessfully, "matching device-originated report confirms the requested mode");
var unanswered = new SettingConfirmation(0x0D, 4);
bool timedOut = false;
try { await unanswered.Reply.WaitAsync(TimeSpan.FromMilliseconds(20)); } catch (TimeoutException) { timedOut = true; }
Check(timedOut && !unanswered.Reply.IsCompleted, "no reply remains unconfirmed and times out instead of reporting success");
// Reproduce the installer outcomes seen on the real laptop without touching PnP.
int installs = 0, verifies = 0, refreshes = 0;
bool ready = DriverTransition.TakeOver(() => { installs++; return true; }, () => { verifies++; return true; }, CancellationToken.None);
Check(!ready && installs == 1 && verifies == 0, "takeover requiring a reboot does not open a device whose driver has not started");
ready = DriverTransition.TakeOver(() => false, () => false, CancellationToken.None);
Check(!ready, "installer success with an inactive replacement driver cannot start an AAP session");
ready = DriverTransition.TakeOver(() => false, () => true, CancellationToken.None);
Check(ready, "completed takeover proceeds only after runtime verification");
using (var stopped = new CancellationTokenSource())
{
    stopped.Cancel(); installs = 0;
    bool canceled = false;
    try { DriverTransition.TakeOver(() => { installs++; return false; }, () => true, stopped.Token); }
    catch (OperationCanceledException) { canceled = true; }
    Check(canceled && installs == 0, "service stop before takeover leaves the driver untouched");
}
using (var stopped = new CancellationTokenSource())
{
    verifies = 0; bool canceled = false;
    try { DriverTransition.TakeOver(() => { stopped.Cancel(); return false; }, () => { verifies++; return true; }, stopped.Token); }
    catch (OperationCanceledException) { canceled = true; }
    Check(canceled && verifies == 0, "stop during installation cannot proceed to an AAP session afterwards");
}
verifies = 0; refreshes = 0;
ready = DriverTransition.Restore(() => true, () => { verifies++; return true; }, () => refreshes++);
Check(!ready && verifies == 0 && refreshes == 0, "restore needing a reboot neither force-cycles the USB port nor reports native Bluetooth restored");
ready = DriverTransition.Restore(() => false, () => false);
Check(!ready, "installer success without a running native adapter keeps recovery incomplete");
ready = DriverTransition.Restore(() => false, () => true);
Check(ready, "a verified running native adapter completes recovery");
bool refreshed = false;
ready = DriverTransition.Restore(() => false, () => refreshed, () => refreshed = true);
Check(ready && refreshed, "uninstall refresh finishes before the final native driver verification");
verifies = 0; bool installFailed = false;
try { DriverTransition.Restore(() => throw new IOException("PnP install failed"), () => { verifies++; return true; }); }
catch (IOException) { installFailed = true; }
Check(installFailed && verifies == 0, "failed driver installation cannot be hidden by a stale native status");

// Tray panel placement: next to the taskbar edge, centred on the icon, inside the work area (1920x1080 screen).
var screen = new System.Drawing.Rectangle(0, 0, 1920, 1080);
var panelSize = new System.Drawing.Size(340, 300);
Check(TrayPanel.PlaceAt(new(1800, 1060), new(0, 0, 1920, 1032), screen, panelSize, 12) == new System.Drawing.Rectangle(1568, 720, 340, 300)
    && TrayPanel.PlaceAt(new(900, 1060), new(0, 0, 1920, 1032), screen, panelSize, 12) == new System.Drawing.Rectangle(730, 720, 340, 300),
    "panel sits above a bottom taskbar, centred on the icon and kept inside the screen");
Check(TrayPanel.PlaceAt(new(1800, 20), new(0, 48, 1920, 1032), screen, panelSize, 12).Y == 60
    && TrayPanel.PlaceAt(new(20, 1000), new(48, 0, 1872, 1080), screen, panelSize, 12).X == 60
    && TrayPanel.PlaceAt(new(1900, 1000), new(0, 0, 1872, 1080), screen, panelSize, 12).Right == 1860,
    "panel follows a taskbar at the top, left or right edge");
Check(TrayPanel.PlaceAt(new(4000, 1060), new(1920, 0, 2560, 1392), new(1920, 0, 2560, 1440), new(510, 450), 18)
    == new System.Drawing.Rectangle(3745, 924, 510, 450),
    "panel uses the icon's monitor and its scale on a second screen");
var panelRect = new System.Drawing.Rectangle(1568, 720, 340, 300);
Check(TrayPanel.Keeps(new(1800, 1060), new(1800, 1060), panelRect, 1)
    && TrayPanel.Keeps(new(1800, 1035), new(1800, 1060), panelRect, 1)
    && TrayPanel.Keeps(new(1700, 900), new(1800, 1060), panelRect, 1)
    && !TrayPanel.Keeps(new(1000, 900), new(1800, 1060), panelRect, 1)
    && !TrayPanel.Keeps(new(1800, 400), new(1800, 1060), panelRect, 1),
    "the way from the icon to the panel keeps a hover-opened panel open, elsewhere does not");

Console.WriteLine($"{passed} checks passed. No driver, service or hardware was started.");

