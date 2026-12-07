using System.Buffers.Binary;
using System.Diagnostics;
using WPods.Core;

namespace AirPods.Settings;

/// <summary>Checks the AAP session handshake without subscribing, changing settings, or requesting keys.</summary>
internal static class AapConnectionCheck
{
    internal delegate int ReceivePacket(Span<byte> buffer, TimeSpan timeout);

    // CONNECT_RSP (1) for AACP service 4. The next little-endian word is the device result.
    private static ReadOnlySpan<byte> ReplyHeader => [0x01, 0x00, 0x04, 0x00];

    /// <returns>The device's result code, or null when no valid reply arrives.</returns>
    public static ushort? Run(Action<ReadOnlyMemory<byte>> send, ReceivePacket receive, TimeSpan timeout,
        CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        send(Aap.Handshake);
        var elapsed = Stopwatch.StartNew();
        Span<byte> packet = stackalloc byte[2048];
        while (true)
        {
            cancellationToken.ThrowIfCancellationRequested();
            TimeSpan remaining = timeout - elapsed.Elapsed;
            if (remaining <= TimeSpan.Zero) return null;

            int length = receive(packet, remaining);
            cancellationToken.ThrowIfCancellationRequested();
            if (length == 0) return null;
            if (length < 0 || length > packet.Length)
            {
                throw new IOException("Der Profiltreiber hat eine ungültige Paketlänge gemeldet.");
            }
            if (length >= 6 && packet[..length].StartsWith(ReplyHeader))
            {
                return BinaryPrimitives.ReadUInt16LittleEndian(packet[4..]);
            }
        }
    }
}
