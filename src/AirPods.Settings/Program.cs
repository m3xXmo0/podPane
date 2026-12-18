namespace AirPods.Settings;

internal static class Program
{
    [STAThread]
    private static void Main(string[] args)
    {
        Application.SetHighDpiMode(HighDpiMode.PerMonitorV2);
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        bool smokeTest = args.Contains("--smoke-test", StringComparer.Ordinal);
        string? smokeLanguage = args.Contains("--smoke-en", StringComparer.Ordinal) ? "en"
            : args.Contains("--smoke-de", StringComparer.Ordinal) ? "de" : null;
        if (smokeTest)
        {
            Application.Run(new SettingsWindow(smokeTest, smokeLanguage));
            return;
        }
        // One PodPane per user session: a second start shows the running window and ends.
        using var instance = new Mutex(true, @"Local\PodPane.Settings", out bool first);
        using var showSignal = new EventWaitHandle(false, EventResetMode.AutoReset, @"Local\PodPane.Settings.Show");
        if (!first)
        {
            showSignal.Set();
            return;
        }
        Application.Run(new SettingsWindow(smokeTest: false, showSignal: showSignal));
    }
}
