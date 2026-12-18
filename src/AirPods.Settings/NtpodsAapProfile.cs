using System.Buffers.Binary;
using System.ComponentModel;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
using WPods.Core;

namespace AirPods.Settings;

/// <summary>Client for the NTPodsAAP Bluetooth profile interface. It uses an already installed driver.</summary>
internal static partial class NtpodsAapProfile
{
    // ABI from arctumn/ntpods, windows/drivers/aap/NTPodsAAP.h.
    private static readonly Guid InterfaceId = new("C0FFEE00-1337-4A5B-9E6F-A1B2C3D4E5F6");
    private const uint ConnectChannel = 0x80002000;
    private const uint SendPacket = 0x80002008;
    private const uint ReceivePacket = 0x8000200C;
    private const ushort AapPsm = 0x1001;

    internal static string[] FindInterfaces(ulong address) =>
        Native.GetPresentDeviceIds(Native.AapServicePrefix)
            .Where(id => Mac.TryParseInterfacePath(id, out ulong target) && target == address)
            .SelectMany(id => Native.GetInterfaces(InterfaceId, id))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToArray();

    public static ushort? CheckConnection(ulong address, CancellationToken cancellationToken, Func<string, string, string> translate)
    {
        cancellationToken.ThrowIfCancellationRequested();
        string[] interfaces = FindInterfaces(address);
        if (interfaces.Length == 0)
        {
            throw new InvalidOperationException(translate("Windows stellt für dieses Paar keinen NTPodsAAP-Profiltreiber bereit.", "Windows does not expose an NTPodsAAP profile driver for this pair."));
        }
        if (interfaces.Length != 1)
        {
            throw new InvalidOperationException(translate("Windows meldet mehrere AAP-Schnittstellen für dieses Paar.", "Windows reports multiple AAP interfaces for this pair."));
        }
        if (!BluetoothLink.ReadPairedDevices().Any(device => device.Address == address && device.Up))
        {
            throw new InvalidOperationException(translate("Verbinde dieses AirPods-Paar zuerst über Windows-Bluetooth.", "Connect this pair in Windows Bluetooth Settings first."));
        }
        cancellationToken.ThrowIfCancellationRequested();

        const uint genericReadWrite = 0xC0000000;
        const uint openExisting = 3;
        // The driver closes its L2CAP channel when this exclusive client releases the handle.
        using SafeFileHandle handle = OpenDevice(interfaces[0], genericReadWrite, 0, 0, openExisting, 0, 0);
        if (handle.IsInvalid)
        {
            int error = Marshal.GetLastPInvokeError();
            if (error is 32 or 170)
            {
                throw new InvalidOperationException(translate("Eine andere App verwendet diese AirPods-Steuerschnittstelle.", "Another app is using this AirPods control interface."));
            }
            throw new Win32Exception(error, translate($"Der AAP-Profiltreiber ließ sich nicht öffnen (Windows-Fehler {error}).", $"The AAP profile driver could not be opened (Windows error {error})."));
        }
        OpenChannel(handle, address, translate);
        return AapConnectionCheck.Run(
            request => Control(handle, SendPacket, request.Span, Span<byte>.Empty, translate),
            (buffer, timeout) => Receive(handle, buffer, timeout, translate),
            TimeSpan.FromSeconds(5), cancellationToken);
    }

    private static void OpenChannel(SafeFileHandle handle, ulong address, Func<string, string, string> translate)
    {
        Span<byte> request = stackalloc byte[10];
        BinaryPrimitives.WriteUInt64LittleEndian(request, address);
        BinaryPrimitives.WriteUInt16LittleEndian(request[8..], AapPsm);

        Span<byte> reply = stackalloc byte[8];
        if (Control(handle, ConnectChannel, request, reply, translate) != reply.Length)
        {
            throw new IOException(translate("Der AAP-Profiltreiber hat einen ungültigen Kanalstatus gemeldet.", "The AAP profile driver returned an invalid channel status."));
        }
        uint status = BinaryPrimitives.ReadUInt32LittleEndian(reply[4..]);
        if (BinaryPrimitives.ReadUInt32LittleEndian(reply) == 0 || (status & 0x80000000) != 0)
        {
            throw new IOException(translate($"Der Profiltreiber konnte den Bluetooth-Steuerkanal nicht öffnen (Status 0x{status:X8}).", $"The profile driver could not open the Bluetooth control channel (status 0x{status:X8})."));
        }
    }

    private static int Receive(SafeFileHandle handle, Span<byte> buffer, TimeSpan timeout, Func<string, string, string> translate)
    {
        Span<byte> request = stackalloc byte[4];
        BinaryPrimitives.WriteUInt32LittleEndian(request, (uint)Math.Ceiling(timeout.TotalMilliseconds));
        try { return Control(handle, ReceivePacket, request, buffer, translate); }
        catch (Win32Exception error) when (error.NativeErrorCode is 121 or 258 or 1460) { return 0; }
    }

    private static unsafe int Control(SafeFileHandle handle, uint code, ReadOnlySpan<byte> input, Span<byte> output, Func<string, string, string> translate)
    {
        fixed (byte* request = input)
        fixed (byte* reply = output)
        {
            if (!DeviceIoControl(handle, code, request, input.Length, reply, output.Length, out int returned, 0))
            {
                int error = Marshal.GetLastPInvokeError();
                throw new Win32Exception(error, translate($"Der Profiltreiber hat die Anfrage abgebrochen (Windows-Fehler {error}).", $"The profile driver aborted the request (Windows error {error})."));
            }
            return returned;
        }
    }

    [LibraryImport("kernel32.dll", EntryPoint = "CreateFileW", SetLastError = true, StringMarshalling = StringMarshalling.Utf16)]
    private static partial SafeFileHandle OpenDevice(string path, uint access, uint share, nint security,
        uint disposition, uint flags, nint template);

    [LibraryImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static unsafe partial bool DeviceIoControl(SafeFileHandle device, uint code, byte* input,
        int inputLength, byte* output, int outputLength, out int returned, nint overlapped);
}
