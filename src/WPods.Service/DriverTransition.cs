namespace WPods.Service;

// A successful installer call is not proof that Windows is using the new driver.
// A reboot request must never be treated as permission to force a USB port cycle.
internal static class DriverTransition
{
    public static bool TakeOver(Func<bool> installNeedsRestart, Func<bool> isReady, CancellationToken stop)
    {
        stop.ThrowIfCancellationRequested();
        if (installNeedsRestart()) return false;
        stop.ThrowIfCancellationRequested();
        return isReady();
    }

    public static bool Restore(Func<bool> installNeedsRestart, Func<bool> isNativeReady, Action? refresh = null)
    {
        if (installNeedsRestart()) return false;
        refresh?.Invoke();
        return isNativeReady();
    }
}
