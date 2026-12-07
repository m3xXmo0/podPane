namespace WPods.Service;

/// <summary>Exclusive ownership of native transfer buffers until their OS completion has been consumed.</summary>
internal sealed class TransferSlots
{
    private readonly Lock _lock = new();
    private readonly Queue<int> _free;
    private readonly bool[] _leased;

    public TransferSlots(int count)
    {
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(count);
        _free = new Queue<int>(Enumerable.Range(0, count));
        _leased = new bool[count];
    }

    // Never block while RadioLink's iso lock is held: completions may need that lock themselves.
    public bool TryRent(out int slot)
    {
        lock (_lock)
        {
            if (!_free.TryDequeue(out slot))
            {
                return false;
            }
            _leased[slot] = true;
            return true;
        }
    }

    public void Return(int slot)
    {
        lock (_lock)
        {
            if ((uint)slot >= (uint)_leased.Length || !_leased[slot])
            {
                throw new InvalidOperationException("Transfer slot was not leased.");
            }
            _leased[slot] = false;
            _free.Enqueue(slot);
        }
    }
}
