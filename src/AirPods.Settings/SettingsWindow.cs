using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using WPods.Core;
using WPods.Ui;

namespace AirPods.Settings;

/// <summary>Control-only host. It never installs, starts or retries the Bluetooth service, or creates a mic.</summary>
internal sealed class SettingsWindow : Form
{
    private const string Origin = "https://airpods.settings/";
    private readonly WebView2 _web = new() { Dock = DockStyle.Fill };
    private readonly MessageWriter _writer = new();
    private readonly SettingsStore _settings;
    private readonly ConnectionManager _connections;
    private readonly ServiceStatus _service = new(announceAppStarted: false);
    private readonly CancellationTokenSource _life = new();
    private readonly SemaphoreSlim _commandGate = new(1, 1);
    private readonly System.Windows.Forms.Timer _batteryTimer = new() { Interval = 500 };
    private readonly bool _smokeTest;
    private List<KnownDevice> _pairedDevices = [];
    private BleBatteryScan? _batteryScan;
    private BleBatterySamples? _batterySamples;
    private string _batteryStatus = "idle";
    private ServiceState _serviceState = ServiceState.NotRunning;
    private bool _started, _ready, _closing, _closed;

    public SettingsWindow(bool smokeTest)
    {
        _smokeTest = smokeTest;
        _batteryTimer.Tick += (_, _) => UpdateBatteryScan();
        Text = "AirPods – Einstellungen";
        ClientSize = new Size(1100, 850);
        MinimumSize = new Size(710, 560);
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Color.Black;
        Controls.Add(_web);
        if (smokeTest) { ShowInTaskbar = false; Opacity = 0; }
        string data = Path.Combine(AppContext.BaseDirectory, "data");
        Environment.SetEnvironmentVariable("AIRPODS_SETTINGS_LOG_DIRECTORY", Path.Combine(data, "logs"));
        _settings = new SettingsStore(data, Path.Combine(data, "legacy-unused.jsonl"));
        _connections = new ConnectionManager(_settings, manageHandsFree: false);
        _connections.DevicesChanged += QueueSnapshot;
        _connections.Attached += session => session.Changed += _ => QueueSnapshot();
        _connections.Detached += _ => QueueSnapshot();
        _service.Changed += state => PostUi(() =>
        {
            _serviceState = state;
            if (state == ServiceState.Running && !_started && !_smokeTest)
            {
                _started = true;
                _connections.Start();
            }
            Snapshot();
        });
    }

    protected override async void OnShown(EventArgs e)
    {
        base.OnShown(e);
        try
        {
            var environment = await CoreWebView2Environment.CreateAsync(null, Path.Combine(AppContext.BaseDirectory, "data", "webview"));
            await _web.EnsureCoreWebView2Async(environment);
            CoreWebView2 core = _web.CoreWebView2;
            core.Settings.AreHostObjectsAllowed = false;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.IsPasswordAutosaveEnabled = false;
            core.Settings.IsGeneralAutofillEnabled = false;
            core.SetVirtualHostNameToFolderMapping("airpods.settings", Path.Combine(AppContext.BaseDirectory, "web"), CoreWebView2HostResourceAccessKind.Deny);
            core.NavigationStarting += (_, args) => { if (!args.Uri.StartsWith(Origin, StringComparison.Ordinal)) args.Cancel = true; };
            core.PermissionRequested += (_, args) => args.State = CoreWebView2PermissionState.Deny;
            core.NewWindowRequested += (_, args) =>
            {
                args.Handled = true;
                if (args.Uri == Origin + "THIRD-PARTY-NOTICES.txt")
                {
                    Process.Start(new ProcessStartInfo(Path.Combine(AppContext.BaseDirectory, "web", "THIRD-PARTY-NOTICES.txt")) { UseShellExecute = true });
                }
                else if (args.Uri is "https://sketchfab.com/3d-models/airpods-4-e44730974131402eb496352cab19c82e")
                {
                    Process.Start(new ProcessStartInfo(args.Uri) { UseShellExecute = true });
                }
            };
            core.WebMessageReceived += OnMessage;
            if (!_smokeTest) _pairedDevices = _connections.ReadPairedDevices();
            core.Navigate(Origin + "settings.html");
            _service.Start();
            if (_smokeTest) await SmokeTestAsync();
        }
        catch (Exception error) when (error is not OutOfMemoryException)
        {
            if (_smokeTest) File.WriteAllText(Path.Combine(AppContext.BaseDirectory, "smoke-result.json"), JsonSerializer.Serialize(new { passed = false, error = error.ToString() }));
            else MessageBox.Show(this, error.Message, "AirPods konnten nicht gestartet werden", MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
        }
    }

    private void PostUi(Action action)
    {
        if (_closing || IsDisposed || !IsHandleCreated) return;
        try { BeginInvoke(() => { if (!_closing) action(); }); }
        catch (InvalidOperationException) { }
    }

    private void QueueSnapshot() => PostUi(Snapshot);

    protected override void OnActivated(EventArgs e)
    {
        base.OnActivated(e);
        if (!_ready || _closing || _started || _smokeTest) return;
        _pairedDevices = _connections.ReadPairedDevices();
        Snapshot();
    }

    private void Snapshot()
    {
        if (!_ready || _closing) return;
        AapSession? session = _serviceState == ServiceState.Running ? _connections.Session : null;
        List<KnownDevice> devices = _started ? _connections.GetDevices() : _pairedDevices;
        ulong selected = session?.Address ?? devices.FirstOrDefault(d => d.LinkUp)?.Address
            ?? devices.FirstOrDefault()?.Address ?? 0;
        var w = _writer.Begin("liveSnapshot");
        w.WriteString("selected", selected == 0 ? null : Mac.Format(selected));
        // The modeled fallback in KnownDevice selects artwork and features. Only a device report supplies its number.
        w.WriteString("modelNumber", _settings.GetModel(selected)?.Number);
        w.WriteStartArray("devices");
        foreach (KnownDevice d in devices)
        {
            MessageWriter.WriteDevice(w, d, session?.Address == d.Address ? "connected" : "notConnected", null,
                _settings.Get(d.Address), _settings.GetPodSettings(d.Address), _settings.GetEarDetection(d.Address), _settings.GetAllowOff(d.Address), _settings.GetMicSide(d.Address));
        }
        w.WriteEndArray();
        MessageWriter.WriteState(w, session?.State);
        w.WriteString("service", _serviceState.ToString());
        w.WriteString("detail", _serviceState switch
        {
            ServiceState.NotRunning => "Der Bluetooth-Steuerdienst ist nicht installiert oder läuft nicht. Windows-Bluetooth bleibt unverändert.",
            ServiceState.Native => "Die Schutzfunktion hat die Adapterübernahme angehalten. Windows-Bluetooth verwenden und zuerst die Ursache prüfen.",
            ServiceState.Unsupported when _service.Detail == "driver-transition-incomplete" => "Windows hat den Bluetooth-Treiberwechsel nicht abgeschlossen. Keine weiteren Versuche. Zuerst den ursprünglichen Treiber wiederherstellen und einen erforderlichen Windows-Neustart durchführen.",
            ServiceState.Unsupported => "Der Adapter kann derzeit nicht übernommen werden: " + _service.Detail,
            ServiceState.Starting => "Der Bluetooth-Dienst startet. Geräteeinstellungen sind noch gesperrt.",
            ServiceState.Updating => "Der Bluetooth-Dienst wird aktualisiert.",
            _ when session is null => "Verbinde deine AirPods in den Windows-Bluetooth-Einstellungen. Danach werden die Gerätedaten hier angezeigt.",
            _ when session.State.Status != SessionStatus.Ready || !session.State.InitialReportDone => "Die AirPods werden abgefragt. Warte auf die erste Geräteantwort.",
            _ => "Mit deinen AirPods verbunden. Werte stammen vom Gerät.",
        });
        _web.CoreWebView2.PostWebMessageAsJson(_writer.End());
    }

    private async void OnMessage(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (!e.Source.StartsWith(Origin, StringComparison.Ordinal) || e.WebMessageAsJson.Length > 8192 || _closing) return;
        try
        {
            PageMessage? message = JsonSerializer.Deserialize(e.WebMessageAsJson, PageJson.Default.PageMessage);
            if (message is null) return;
            if (message.Type == "ready") { _ready = true; Snapshot(); SendBatteryScan(); return; }
            if (message.Type == "startBatteryScan") { StartBatteryScan(); return; }
            if (message.Type == "stopBatteryScan") { StopBatteryScan("finished"); return; }
            if (message.Type == "openBluetoothSettings")
            {
                Process.Start(new ProcessStartInfo("ms-settings:bluetooth") { UseShellExecute = true }); return;
            }
            if (!await _commandGate.WaitAsync(0, _life.Token)) return;
            try
            {
                if (message.Type == "checkAapConnection")
                {
                    if (!_smokeTest) await CheckAapConnectionAsync(message.Id);
                    return;
                }
                if (message.Type == "connect")
                {
                    if (!_started || !Mac.TryParse(message.Id, out ulong address) || !await Task.Run(() => _connections.ConnectAsync(address)))
                        throw new InvalidOperationException("Verbinde die AirPods zuerst in den Windows-Bluetooth-Einstellungen.");
                    Snapshot(); return;
                }
                AapSession session = _connections.Session ?? throw new InvalidOperationException("Keine AirPods-Steuerverbindung vorhanden.");
                if (_serviceState != ServiceState.Running || session.State.Status != SessionStatus.Ready || !session.State.InitialReportDone)
                    throw new InvalidOperationException("Die AirPods sind noch nicht bereit.");
                await ExecuteAsync(session, message);
            }
            finally { _commandGate.Release(); Snapshot(); }
        }
        catch (OperationCanceledException) when (_closing) { }
        catch (Exception error) when (error is not OutOfMemoryException)
        {
            Command("failed", error.Message);
        }
    }

    private async Task CheckAapConnectionAsync(string? id)
    {
        if (_serviceState is ServiceState.Starting or ServiceState.Running or ServiceState.Updating)
        {
            throw new InvalidOperationException("Der vorhandene WPods-Dienst verwendet Bluetooth. Der Profiltest benötigt den nativen Windows-Adapter.");
        }
        if (!Mac.TryParse(id, out ulong address) || !_pairedDevices.Any(device => device.Address == address))
        {
            throw new InvalidOperationException("Windows muss das ausgewählte AirPods-Paar kennen.");
        }

        Command("pending", "Der Profiltreiber und die Antwort der AirPods werden geprüft …");
        ushort? result = await Task.Run(() => NtpodsAapProfile.CheckConnection(address, _life.Token), _life.Token);
        if (result == 0)
        {
            Command("confirmed", "Die AirPods haben den Aufbau der AAP-Steuerverbindung bestätigt. Der Test ist beendet.");
        }
        else if (result is { } refusal)
        {
            Command("failed", $"Die AirPods haben den Aufbau der AAP-Verbindung abgelehnt (Code 0x{refusal:X4}).");
        }
        else
        {
            Command("failed", "Der Bluetooth-Steuerkanal ließ sich öffnen. Die AirPods haben den AAP-Aufbau nicht bestätigt.");
        }
    }

    private void StartBatteryScan()
    {
        if (_batteryScan is not null || _smokeTest) return;
        _batterySamples = null;
        try
        {
            _batteryScan = new BleBatteryScan();
            _batteryScan.Start();
            _batterySamples = _batteryScan.Samples;
            _batteryStatus = "running";
            _batteryTimer.Start();
            SendBatteryScan();
        }
        catch (Exception error) when (error is COMException or InvalidOperationException or UnauthorizedAccessException)
        {
            Log.Warn("ble", $"passive scan could not start: {error.HResult:X8}");
            StopBatteryScan("error");
        }
    }

    private void UpdateBatteryScan()
    {
        if (_batteryScan is not { } scan) return;
        if (scan.Aborted) StopBatteryScan("error");
        else if (scan.Finished) StopBatteryScan("finished");
        else SendBatteryScan();
    }

    private void StopBatteryScan(string status)
    {
        _batteryTimer.Stop();
        try { _batteryScan?.Dispose(); }
        catch (COMException error) { Log.Warn("ble", $"passive scan could not stop: {error.HResult:X8}"); }
        _batteryScan = null;
        _batteryStatus = status;
        SendBatteryScan();
    }

    private void SendBatteryScan()
    {
        if (!_ready || _closing) return;
        var w = _writer.Begin("batteryScan");
        w.WriteString("status", _batteryStatus);
        w.WriteStartArray("samples");
        foreach (BleBatterySample sample in _batterySamples?.Snapshot() ?? [])
        {
            w.WriteStartObject();
            w.WriteNumber("sender", sample.Sender);
            w.WriteString("model", Models.FromProximityId(sample.ProductId)?.Name);
            w.WriteString("receivedAt", sample.ReceivedAt);
            var battery = sample.Batteries;
            MessageWriter.WriteBatteries(w, "battery", battery.Left, battery.Right, battery.Case, battery.Headphone);
            w.WriteEndObject();
        }
        w.WriteEndArray();
        _web.CoreWebView2.PostWebMessageAsJson(_writer.End());
    }

    private async Task ExecuteAsync(AapSession session, PageMessage m)
    {
        (byte Id, byte Value, DeviceCapabilities Capability)? setting = m.Type switch
        {
            "setListeningMode" when MessageWriter.TryParse(m.Mode, out ListeningMode mode) => (Aap.ListeningModeId, (byte)mode, mode == ListeningMode.Adaptive ? DeviceCapabilities.Adaptive : DeviceCapabilities.ListeningMode),
            "setPressSpeed" when m.Value.ValueKind == JsonValueKind.String && MessageWriter.TryParse(m.Value.GetString(), out PressSpeed speed) => (Aap.PressSpeedId, (byte)speed, DeviceCapabilities.PressSpeed),
            "setHoldDuration" when m.Value.ValueKind == JsonValueKind.String && MessageWriter.TryParse(m.Value.GetString(), out HoldDuration duration) => (Aap.HoldDurationId, (byte)duration, DeviceCapabilities.HoldDuration),
            "setToneVolume" when m.Value.TryGetByte(out byte volume) && volume <= 100 => (Aap.ToneVolumeId, volume, DeviceCapabilities.ToneVolume),
            "setToggle" when m.Value.ValueKind is JsonValueKind.True or JsonValueKind.False => m.Name switch
            {
                "conversationAwareness" => (Aap.ConversationAwarenessId, Aap.Bool(m.Value.GetBoolean()), DeviceCapabilities.ConversationAwareness),
                "personalizedVolume" => (Aap.PersonalizedVolumeId, Aap.Bool(m.Value.GetBoolean()), DeviceCapabilities.PersonalizedVolume),
                "oneBudAnc" => (Aap.OneBudAncId, Aap.Bool(m.Value.GetBoolean()), DeviceCapabilities.OneBudAnc),
                _ => null,
            },
            _ => null,
        };
        if (setting is { } s)
        {
            Require(session, s.Capability);
            Command("pending", "Warte auf die Antwort der AirPods …");
            var confirmation = new SettingConfirmation(s.Id, s.Value);
            session.PacketReceived += confirmation.Observe;
            try
            {
                byte[] packet = s.Id == Aap.ToneVolumeId ? Aap.ToneVolume(s.Value) : Aap.Setting(s.Id, s.Value);
                if (!await session.WriteAsync(packet, _life.Token)) throw new IOException("Die Einstellung konnte nicht gesendet werden.");
                await confirmation.Reply.WaitAsync(TimeSpan.FromSeconds(8), _life.Token);
                if (_connections.Session != session) throw new IOException("Die Verbindung wurde während der Änderung getrennt.");
                Command("confirmed", "Die AirPods haben die Einstellung zurückgemeldet.");
            }
            catch (TimeoutException) { throw new IOException("Keine passende Gerätebestätigung erhalten. Die Änderung ist nicht bestätigt."); }
            finally { session.PacketReceived -= confirmation.Observe; }
            return;
        }
        // These are per-host settings; the protocol does not provide a separate acknowledgement for them.
        bool sent;
        Command("pending", "Einstellung wird gesendet …");
        if (m.Type == "setToggle" && m.Name == "earDetection" && m.Value.ValueKind is JsonValueKind.True or JsonValueKind.False)
        {
            Require(session, DeviceCapabilities.EarDetection);
            sent = await session.SetEarDetectionAsync(m.Value.GetBoolean(), _life.Token);
        }
        else if (m.Type == "setMicSide" && MessageWriter.TryParse(m.Side, out MicSide side))
        {
            Require(session, DeviceCapabilities.MicSide); sent = await session.SetMicSideAsync(side, _life.Token);
        }
        else if (m.Type == "setStemModes" && m.Modes is not null && MessageWriter.TryParseStemModes(m.Modes, out StemModes modes))
        {
            Require(session, DeviceCapabilities.ListeningMode);
            if (modes.HasFlag(StemModes.Adaptive)) Require(session, DeviceCapabilities.Adaptive);
            sent = await session.SetStemModesAsync(modes, _life.Token);
        }
        else throw new InvalidOperationException("Diese Aktion ist in der echten Anbindung noch nicht verfügbar.");
        if (!sent) throw new IOException("Die Einstellung konnte nicht gesendet werden.");
        Command("sent", "Gesendet. Für diese Einstellung liefert das Protokoll keine separate Bestätigung.");
    }

    private static void Require(AapSession session, DeviceCapabilities capability)
    {
        if (!session.State.Capabilities.HasFlag(capability)) throw new InvalidOperationException("Diese Funktion wird vom verbundenen Modell nicht unterstützt.");
    }

    private void Command(string status, string detail)
    {
        if (_ready && !_closing) _web.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new { type = "commandStatus", status, detail }));
    }

    private async Task SmokeTestAsync()
    {
        for (int i = 0; i < 80 && !_ready; i++) await Task.Delay(100);
        await Task.Delay(600);
        CoreWebView2 core = _web.CoreWebView2;
        string main = await core.ExecuteScriptAsync("""
            ({ live: document.documentElement.dataset.runtime === 'live',
               canvas: !!document.querySelector('canvas'),
               noDemo: !document.body.innerText.includes('86 %'),
               locked: [...document.querySelectorAll('.apple-mode')].every(button => button.disabled),
               aapCheckRequiresDevice: [...document.querySelectorAll('button')]
                 .some(button => button.textContent.trim() === 'Steuerverbindung prüfen' && button.disabled),
               banner: document.querySelector('.apple-live-status')?.textContent })
            """);
        string before = await core.ExecuteScriptAsync("""
            (() => {
              const battery = [...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'Batterie');
              battery?.click();
              return document.body.innerText.includes('30 Sekunden empfangen') && !document.body.innerText.includes('Funkquelle 1');
            })()
            """);
        _batterySamples = new BleBatterySamples();
        byte[] beacon = new byte[27];
        new byte[] { 0x07, 0x19, 0x01, 0x30, 0x20, 0x20, 0xF6, 0x54 }.CopyTo(beacon, 0);
        _batterySamples.Observe(0x401122334455, randomAddress: true, beacon, DateTimeOffset.Now);
        _batteryStatus = "finished";
        SendBatteryScan();
        string after = await core.ExecuteScriptAsync("""
            (() => {
              const text = document.body.innerText;
              return text.includes('Funkquelle 1') && text.includes('ca. 60 %') && text.includes('Unbekannt')
                && text.includes('keinem gekoppelten Paar zugeordnet');
            })()
            """);
        using JsonDocument mainResult = JsonDocument.Parse(main);
        var result = new { main = mainResult.RootElement, diagnosisStartsEmpty = before == "true", simulatedReadingShown = after == "true" };
        File.WriteAllText(Path.Combine(AppContext.BaseDirectory, "smoke-result.json"), JsonSerializer.Serialize(result));
        Close();
    }

    protected override async void OnFormClosing(FormClosingEventArgs e)
    {
        if (_closed) { base.OnFormClosing(e); return; }
        e.Cancel = true;
        if (_closing) return;
        _closing = true;
        StopBatteryScan("finished");
        _batteryTimer.Dispose();
        await _life.CancelAsync();
        _service.Dispose();
        await _connections.DisposeAsync();
        _web.Dispose();
        _closed = true;
        Close();
    }
}

