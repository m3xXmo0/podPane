namespace WPods.Service;

/// <summary>Runs all teardown steps, even if a driver or transport rejects an earlier one.</summary>
internal static class SessionCleanup
{
    public static bool Run(Action<Exception> report, params Action[] steps)
    {
        bool clean = true;
        foreach (Action step in steps)
        {
            try
            {
                step();
            }
            catch (Exception error) when (error is not OutOfMemoryException)
            {
                clean = false;
                report(error);
            }
        }
        return clean;
    }
}
