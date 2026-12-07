using WPods.Nearby;

namespace AirPods.Settings;

internal sealed record BleBatterySample(int Sender, ushort ProductId, DateTimeOffset ReceivedAt, PodBatteries Batteries);

/// <summary>Latest packet per anonymous sender in one scan. Bluetooth addresses stay in this process.</summary>
internal sealed class BleBatterySamples
{
    private const int MaxSenders = 8;
    private readonly Lock _lock = new();
    private readonly Dictionary<(ulong Address, ushort ProductId), BleBatterySample> _samples = [];

    public void Observe(ulong address, bool randomAddress, ReadOnlySpan<byte> payload, DateTimeOffset receivedAt)
    {
        if (!Proximity.IsValid(address, randomAddress ? (byte)1 : (byte)0, payload))
        {
            return;
        }
        ushort productId = Proximity.ModelId(payload);
        if (productId is not (0x2030 or 0x2036))
        {
            return;
        }

        PodBatteries batteries = Proximity.ReadClearPodBatteries(payload);
        var senderKey = (address, productId);
        lock (_lock)
        {
            if (_samples.TryGetValue(senderKey, out BleBatterySample? previous))
            {
                if (receivedAt < previous.ReceivedAt)
                {
                    return;
                }
            }
            else if (_samples.Count == MaxSenders)
            {
                return;
            }
            _samples[senderKey] = new BleBatterySample(previous?.Sender ?? _samples.Count + 1, productId, receivedAt, batteries);
        }
    }

    public BleBatterySample[] Snapshot()
    {
        lock (_lock)
        {
            return [.. _samples.Values];
        }
    }
}
