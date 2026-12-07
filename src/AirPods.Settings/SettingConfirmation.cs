namespace AirPods.Settings;

/// <summary>Matches a device-originated setting report, never a successful pipe write alone.</summary>
internal sealed class SettingConfirmation(byte id, byte expected)
{
    private readonly TaskCompletionSource _reply = new(TaskCreationOptions.RunContinuationsAsynchronously);
    public Task Reply => _reply.Task;

    public void Observe(ReadOnlySpan<byte> packet)
    {
        if (packet.Length >= 8 && packet[0] == 4 && packet[1] == 0 && packet[2] == 4 && packet[3] == 0
            && packet[4] == 9 && packet[5] == 0 && packet[6] == id && packet[7] == expected)
        {
            _reply.TrySetResult();
        }
    }
}
