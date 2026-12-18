using System.Globalization;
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
    private readonly string? _smokeLanguage;
    private string _language = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName == "de" ? "de" : "en";

    private string Translate(string de, string en) => _language == "de" ? de : en;
    private List<KnownDevice> _pairedDevices = [];
    // Windows' own link notifications (no service needed): connect/disconnect is shown while the window is open.
    private readonly BluetoothLink _link = new();
    private bool _linkStarted;
    private bool _aapDriver;
    private BleBatteryScan? _batteryScan;
    private BleBatterySamples? _batterySamples;
    private string _batteryStatus = "idle";
    private ServiceState _serviceState = ServiceState.NotRunning;
    private bool _started, _ready, _closing, _closed;
    // Tray icon and compact panel. Closing the window hides it; "Exit" in the icon's menu ends the app.
    private readonly TrayPanel _panel = new();
    private NotifyIcon? _tray;
    private ToolStripMenuItem? _menuPanel, _menuSettings, _menuExit;
    private Icon? _trayIcon;
    private nint _trayIconHandle;
    private bool? _trayLinked;
    private Point _iconPoint;
    private bool _panelReady, _exiting, _hintShown;
    private DateTimeOffset _scanStartedAt = DateTimeOffset.MinValue;

    public SettingsWindow(bool smokeTest, string? smokeLanguage = null, EventWaitHandle? showSignal = null)
    {
        _smokeTest = smokeTest;
        _smokeLanguage = smokeLanguage;
        // A second start of the app asks this one to show its window.
        if (showSignal is not null) ThreadPool.RegisterWaitForSingleObject(showSignal, (_, _) => PostUi(ShowSettings), null, Timeout.Infinite, false);
        _panel.Opened += OnPanelOpened;
        _panel.SetDark(!WindowsTheme.AppsUseLight());
        _batteryTimer.Tick += (_, _) => UpdateBatteryScan();
        Text = Translate("AirPods – Einstellungen", "AirPods – Settings");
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
            string webProfile = _smokeTest ? "webview-smoke" : "webview";
            var environment = await CoreWebView2Environment.CreateAsync(null, Path.Combine(AppContext.BaseDirectory, "data", webProfile));
            await _web.EnsureCoreWebView2Async(environment);
            CoreWebView2 core = _web.CoreWebView2;
            Configure(core, () => _ready = false);
            if (!_smokeTest)
            {
                _link.LinkChanged += (_, _) => PostUi(RefreshPaired);
                _link.DevicesChanged += () => PostUi(RefreshPaired);
                _link.Start();
                _linkStarted = true;
                ReadPaired();
            }
            string languageQuery = _smokeLanguage is null ? "" : $"&lang={_smokeLanguage}";
            core.Navigate(Origin + $"settings.html?systemLanguage={_language}{languageQuery}");
            // The panel's page loads now, so the first hover shows data at once.
            _ = _panel.Handle;
            _ = _panel.Web.Handle;
            await _panel.Web.EnsureCoreWebView2Async(environment);
            Configure(_panel.Web.CoreWebView2, () => _panelReady = false);
            _panel.Web.CoreWebView2.Navigate(Origin + $"panel.html?systemLanguage={_language}{languageQuery}");
            if (!_smokeTest) CreateTray();
            _service.Start();
            if (_smokeTest) await SmokeTestAsync();
        }
        catch (Exception error) when (error is not OutOfMemoryException)
        {
            if (_smokeTest) File.WriteAllText(Path.Combine(AppContext.BaseDirectory, "smoke-result.json"), JsonSerializer.Serialize(new { passed = false, error = error.ToString() }));
            else MessageBox.Show(this, error.Message, Translate("AirPods konnten nicht gestartet werden", "AirPods could not start"), MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
        }
    }

    private void Configure(CoreWebView2 core, Action navigating)
    {
        core.Settings.AreHostObjectsAllowed = false;
        core.Settings.AreDefaultContextMenusEnabled = false;
        core.Settings.IsStatusBarEnabled = false;
        core.Settings.IsPasswordAutosaveEnabled = false;
        core.Settings.IsGeneralAutofillEnabled = false;
        core.SetVirtualHostNameToFolderMapping("airpods.settings", Path.Combine(AppContext.BaseDirectory, "web"), CoreWebView2HostResourceAccessKind.Deny);
        core.NavigationStarting += (_, args) =>
        {
            if (!args.Uri.StartsWith(Origin, StringComparison.Ordinal)) args.Cancel = true;
            else navigating();
        };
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
    }

    /// <summary>Sends a host message to every page that is ready (settings window and tray panel).</summary>
    private void Post(string json)
    {
        if (_ready) _web.CoreWebView2.PostWebMessageAsJson(json);
        if (_panelReady) _panel.Web.CoreWebView2.PostWebMessageAsJson(json);
    }

    private void CreateTray()
    {
        _menuPanel = new ToolStripMenuItem("", null, (_, _) => _panel.Open(_iconPoint, activate: true));
        _menuSettings = new ToolStripMenuItem("", null, (_, _) => ShowSettings());
        _menuExit = new ToolStripMenuItem("", null, (_, _) => { _exiting = true; Close(); });
        var menu = new ContextMenuStrip();
        menu.Items.AddRange([_menuPanel, _menuSettings, new ToolStripSeparator(), _menuExit]);
        _tray = new NotifyIcon { ContextMenuStrip = menu, Text = "PodPane" };
        _tray.MouseMove += (_, _) => { _iconPoint = Cursor.Position; _panel.IconHovered(_iconPoint); };
        _tray.MouseClick += (_, e) =>
        {
            _iconPoint = Cursor.Position;
            if (e.Button == MouseButtons.Left) _panel.IconClicked(_iconPoint);
        };
        LocalizeTray();
        UpdateTray(false);
        _tray.Visible = true;
    }

    private void LocalizeTray()
    {
        if (_menuPanel is null) return;
        _menuPanel.Text = Translate("Bedienfeld öffnen", "Open Panel");
        _menuSettings!.Text = Translate("Alle Einstellungen öffnen", "Open All Settings");
        _menuExit!.Text = Translate("PodPane beenden", "Exit PodPane");
    }

    private void UpdateTray(bool linked)
    {
        if (_tray is null || _trayLinked == linked) return;
        _trayLinked = linked;
        int size = NativeUi.GetSystemMetricsForDpi(NativeUi.SmCxSmIcon, NativeUi.PrimaryMonitor().Dpi);
        nint handle = TrayIconRenderer.Render(new TrayGlyph(size, WindowsTheme.TaskbarUsesLight(), linked, TrayDevice.Buds, -1, false, false));
        Icon? oldIcon = _trayIcon;
        nint oldHandle = _trayIconHandle;
        _trayIcon = Icon.FromHandle(handle);
        _trayIconHandle = handle;
        _tray.Icon = _trayIcon;
        _tray.Text = linked ? Translate("PodPane – mit Windows verbunden", "PodPane – connected to Windows") : "PodPane";
        oldIcon?.Dispose();
        if (oldHandle != 0) NativeUi.DestroyIcon(oldHandle);
    }

    private void OnPanelOpened(bool focused)
    {
        _panel.SetDark(!WindowsTheme.AppsUseLight());
        if (focused && _panelReady) _panel.Web.CoreWebView2.PostWebMessageAsJson("""{"type":"panelFocus"}""");
        // Opening the panel measures the battery again when the last measurement is older than two minutes.
        if (!_smokeTest && _batteryScan is null && _pairedDevices.Count > 0 && DateTimeOffset.Now - _scanStartedAt > TimeSpan.FromMinutes(2))
            StartBatteryScan();
    }

    private void ShowSettings()
    {
        _panel.HidePanel();
        if (!Visible) Show();
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        Activate();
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
        RefreshPaired();
    }

    private void ReadPaired()
    {
        _pairedDevices = _connections.ReadPairedDevices();
        ulong selected = _pairedDevices.FirstOrDefault(d => d.LinkUp)?.Address ?? _pairedDevices.FirstOrDefault()?.Address ?? 0;
        _aapDriver = selected != 0 && NtpodsAapProfile.FindInterfaces(selected).Length > 0;
    }

    private void RefreshPaired()
    {
        if (_closing) return;
        if (!_started) ReadPaired();
        Snapshot();
    }

    private void Snapshot()
    {
        if (_closing) return;
        AapSession? session = _serviceState == ServiceState.Running ? _connections.Session : null;
        List<KnownDevice> devices = _started ? _connections.GetDevices() : _pairedDevices;
        ulong selected = session?.Address ?? devices.FirstOrDefault(d => d.LinkUp)?.Address
            ?? devices.FirstOrDefault()?.Address ?? 0;
        UpdateTray(devices.Any(d => d.Address == selected && d.LinkUp) || session is not null);
        if (!_ready && !_panelReady) return;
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
            ServiceState.NotRunning => WindowsLinkDetail(devices.FirstOrDefault(d => d.Address == selected)),
            // The experimental service is installed but held back: Windows Bluetooth is in use, which is PodPane's normal mode.
            ServiceState.Native => WindowsLinkDetail(devices.FirstOrDefault(d => d.Address == selected)),
            ServiceState.Unsupported when _service.Detail == "driver-transition-incomplete" => Translate("Windows hat den Bluetooth-Treiberwechsel nicht abgeschlossen. Keine weiteren Versuche. Zuerst den ursprünglichen Treiber wiederherstellen und einen erforderlichen Windows-Neustart durchführen.", "Windows did not complete the Bluetooth driver switch. Restore the original driver and restart Windows if required before trying again."),
            ServiceState.Unsupported => Translate("Der Adapter kann derzeit nicht übernommen werden: ", "The adapter cannot currently be taken over: ") + _service.Detail,
            ServiceState.Starting => Translate("Der Bluetooth-Dienst startet. Geräteeinstellungen sind noch gesperrt.", "The Bluetooth service is starting. Device settings are still locked."),
            ServiceState.Updating => Translate("Der Bluetooth-Dienst wird aktualisiert.", "The Bluetooth service is being updated."),
            _ when session is null => Translate("Verbinde deine AirPods in den Windows-Bluetooth-Einstellungen. Danach werden die Gerätedaten hier angezeigt.", "Connect your AirPods in Windows Bluetooth Settings to see device readings here."),
            _ when session.State.Status != SessionStatus.Ready || !session.State.InitialReportDone => Translate("Die AirPods werden abgefragt. Warte auf die erste Geräteantwort.", "Reading your AirPods. Waiting for the first device response."),
            _ => Translate("Mit deinen AirPods verbunden. Werte stammen vom Gerät.", "Connected to your AirPods. Readings are from the device."),
        });
        w.WriteBoolean("aapDriver", _aapDriver);
        Post(_writer.End());
    }

    private string WindowsLinkDetail(KnownDevice? device) => device switch
    {
        null => Translate("Windows kennt keine gekoppelten AirPods. Koppel sie über „Bluetooth-Einstellungen öffnen“.",
            "Windows has no paired AirPods. Pair them via “Open Bluetooth Settings”."),
        { LinkUp: false } => Translate("Die AirPods sind in Windows gekoppelt, aber gerade nicht verbunden. Öffne das Ladecase oder verbinde sie in den Bluetooth-Einstellungen.",
            "The AirPods are paired with Windows but not connected right now. Open the charging case or connect them in Bluetooth Settings."),
        _ => Translate("Mit Windows verbunden. Den ungefähren Akkustand kannst du messen. Hörmodi und Einstellungen brauchen eine Apple-Steuerverbindung (AAP), die noch fehlt.",
            "Connected to Windows. You can measure the approximate battery level. Listening modes and settings need an Apple control connection (AAP), which is not available yet."),
    };

    private async void OnMessage(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (!e.Source.StartsWith(Origin, StringComparison.Ordinal) || e.WebMessageAsJson.Length > 8192 || _closing) return;
        try
        {
            PageMessage? message = JsonSerializer.Deserialize(e.WebMessageAsJson, PageJson.Default.PageMessage);
            if (message is null) return;
            if (ReferenceEquals(sender, _panel.Web.CoreWebView2))
            {
                switch (message.Type)
                {
                    case "ready":
                        _panelReady = true;
                        Snapshot();
                        SendBatteryScan();
                        return;
                    case "closePanel":
                        _panel.HidePanel();
                        return;
                    case "openSettings":
                        ShowSettings();
                        return;
                    case "panelHeight" when message.Value.ValueKind == JsonValueKind.Number:
                        _panel.SetContentHeight((int)Math.Ceiling(message.Value.GetDouble()));
                        return;
                }
            }
            if (message.Type == "ready")
            {
                if (message.Code is "de" or "en") _language = message.Code;
                Text = Translate("AirPods – Einstellungen", "AirPods – Settings");
                LocalizeTray();
                _ready = true;
                Snapshot();
                SendBatteryScan();
                return;
            }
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
                        throw new InvalidOperationException(Translate("Verbinde die AirPods zuerst in den Windows-Bluetooth-Einstellungen.", "Connect your AirPods in Windows Bluetooth Settings first."));
                    Snapshot(); return;
                }
                AapSession session = _connections.Session ?? throw new InvalidOperationException(Translate("Keine AirPods-Steuerverbindung vorhanden.", "There is no AirPods control connection."));
                if (_serviceState != ServiceState.Running || session.State.Status != SessionStatus.Ready || !session.State.InitialReportDone)
                    throw new InvalidOperationException(Translate("Die AirPods sind noch nicht bereit.", "The AirPods are not ready yet."));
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
            throw new InvalidOperationException(Translate("Der vorhandene WPods-Dienst verwendet Bluetooth. Der Profiltest benötigt den nativen Windows-Adapter.", "The WPods service is using Bluetooth. This profile test requires the native Windows Bluetooth adapter."));
        }
        if (!Mac.TryParse(id, out ulong address) || !_pairedDevices.Any(device => device.Address == address))
        {
            throw new InvalidOperationException(Translate("Windows muss das ausgewählte AirPods-Paar kennen.", "Pair these AirPods with Windows before running the connection check."));
        }

        Command("pending", Translate("Der Profiltreiber und die Antwort der AirPods werden geprüft …", "Checking the profile driver and waiting for an AirPods response …"));
        ushort? result = await Task.Run(() => NtpodsAapProfile.CheckConnection(address, _life.Token, Translate), _life.Token);
        if (result == 0)
        {
            Command("confirmed", Translate("Die AirPods haben den Aufbau der AAP-Steuerverbindung bestätigt. Der Test ist beendet.", "The AirPods confirmed the AAP control connection. The check is complete."));
        }
        else if (result is { } refusal)
        {
            Command("failed", Translate($"Die AirPods haben den Aufbau der AAP-Verbindung abgelehnt (Code 0x{refusal:X4}).", $"The AirPods rejected the AAP connection (code 0x{refusal:X4})."));
        }
        else
        {
            Command("failed", Translate("Der Bluetooth-Steuerkanal ließ sich öffnen. Die AirPods haben den AAP-Aufbau nicht bestätigt.", "The Bluetooth control channel opened. The AirPods did not confirm the AAP connection."));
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
            _scanStartedAt = DateTimeOffset.Now;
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
        if ((!_ready && !_panelReady) || _closing) return;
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
        Post(_writer.End());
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
            Command("pending", Translate("Warte auf die Antwort der AirPods …", "Waiting for the AirPods to respond …"));
            var confirmation = new SettingConfirmation(s.Id, s.Value);
            session.PacketReceived += confirmation.Observe;
            try
            {
                byte[] packet = s.Id == Aap.ToneVolumeId ? Aap.ToneVolume(s.Value) : Aap.Setting(s.Id, s.Value);
                if (!await session.WriteAsync(packet, _life.Token)) throw new IOException(Translate("Die Einstellung konnte nicht gesendet werden.", "The setting could not be sent."));
                await confirmation.Reply.WaitAsync(TimeSpan.FromSeconds(8), _life.Token);
                if (_connections.Session != session) throw new IOException(Translate("Die Verbindung wurde während der Änderung getrennt.", "The AirPods disconnected while the setting was being changed."));
                Command("confirmed", Translate("Die AirPods haben die Einstellung zurückgemeldet.", "The AirPods confirmed the setting."));
            }
            catch (TimeoutException) { throw new IOException(Translate("Keine passende Gerätebestätigung erhalten. Die Änderung ist nicht bestätigt.", "The AirPods did not send the expected confirmation. The change is unconfirmed.")); }
            finally { session.PacketReceived -= confirmation.Observe; }
            return;
        }
        // These are per-host settings; the protocol does not provide a separate acknowledgement for them.
        bool sent;
        Command("pending", Translate("Einstellung wird gesendet …", "Sending the setting …"));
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
        else throw new InvalidOperationException(Translate("Diese Aktion ist in der echten Anbindung noch nicht verfügbar.", "This action is not yet available with a connected device."));
        if (!sent) throw new IOException(Translate("Die Einstellung konnte nicht gesendet werden.", "The setting could not be sent."));
        Command("sent", Translate("Gesendet. Für diese Einstellung liefert das Protokoll keine separate Bestätigung.", "Sent. The protocol does not provide a separate confirmation for this setting."));
    }

    private void Require(AapSession session, DeviceCapabilities capability)
    {
        if (!session.State.Capabilities.HasFlag(capability)) throw new InvalidOperationException(Translate("Diese Funktion wird vom verbundenen Modell nicht unterstützt.", "The connected model does not support this feature."));
    }

    private void Command(string status, string detail)
    {
        if (!_closing) Post(JsonSerializer.Serialize(new { type = "commandStatus", status, detail }));
    }

    private async Task SmokeTestAsync()
    {
        for (int i = 0; i < 80 && !_ready; i++) await Task.Delay(100);
        await Task.Delay(600);
        CoreWebView2 core = _web.CoreWebView2;
        string initialLanguage = _language;
        string main = await core.ExecuteScriptAsync("""
            ({ live: document.documentElement.dataset.runtime === 'live',
               language: document.documentElement.lang,
               sidebar: document.querySelector('.apple-sidebar-title')?.textContent,
               canvas: !!document.querySelector('canvas'),
               noDemo: !document.body.innerText.includes('86 %'),
               locked: [...document.querySelectorAll('.apple-mode')].every(button => button.disabled),
               aapCheckRequiresDevice: [...document.querySelectorAll('button')]
                 .some(button => button.textContent.trim() ===
                   (document.documentElement.lang === 'de' ? 'Steuerverbindung prüfen' : 'Check control connection') && button.disabled),
               banner: document.querySelector('.apple-live-status')?.textContent })
            """);
        string before = await core.ExecuteScriptAsync("""
            (() => {
              const german = document.documentElement.lang === 'de';
              const battery = [...document.querySelectorAll('.apple-nav')].find(button => button.textContent.trim() === (german ? 'Batterie' : 'Battery'));
              battery?.click();
              const text = document.body.innerText;
              return german ? text.includes('30 Sekunden empfangen') && !text.includes('Funkquelle 1')
                            : text.includes('Scan for 30 Seconds') && !text.includes('Broadcast source 1');
            })()
            """);
        _batterySamples = new BleBatterySamples();
        byte[] beacon = new byte[27];
        new byte[] { 0x07, 0x19, 0x01, 0x30, 0x20, 0x20, 0xF6, 0x54 }.CopyTo(beacon, 0);
        _batterySamples.Observe(0x401122334455, randomAddress: true, beacon, DateTimeOffset.Now);
        _batteryStatus = "finished";
        SendBatteryScan();
        await Task.Delay(200);
        string after = await core.ExecuteScriptAsync("""
            (() => {
              const text = document.body.innerText;
              return document.documentElement.lang === 'de'
                ? text.includes('Funkquelle 1') && text.includes('ca. 60 %') && text.includes('Unbekannt')
                  && text.includes('keinem gekoppelten Paar zugeordnet')
                : text.includes('Broadcast source 1') && text.includes('approx. 60 %') && text.includes('Unknown')
                  && text.includes('not matched to paired devices');
            })()
            """);
        var states = await SmokeDeviceStatesAsync(core);
        var panel = await SmokePanelAsync();
        string switchedLanguage = initialLanguage == "de" ? "en" : "de";
        await core.ExecuteScriptAsync("""
            (() => {
              const german = document.documentElement.lang === 'de';
              [...document.querySelectorAll('.apple-nav')]
                .find(button => button.textContent.trim() === (german ? 'Darstellung' : 'Appearance'))?.click();
              const choice = document.querySelector(german ? 'select[aria-label="Sprache"]' : 'select[aria-label="Language"]');
              if (!choice) return;
              choice.value = german ? 'en' : 'de';
              choice.dispatchEvent(new Event('change'));
            })()
            """);
        for (int i = 0; i < 80 && (!_ready || _language != switchedLanguage); i++) await Task.Delay(100);
        string preference = await core.ExecuteScriptAsync("""
            (() => {
              const german = document.documentElement.lang === 'de';
              [...document.querySelectorAll('.apple-nav')]
                .find(button => button.textContent.trim() === (german ? 'Darstellung' : 'Appearance'))?.click();
              const choice = document.querySelector(german ? 'select[aria-label="Sprache"]' : 'select[aria-label="Language"]');
              return !new URLSearchParams(location.search).has('lang') && choice?.value === document.documentElement.lang;
            })()
            """);
        using JsonDocument mainResult = JsonDocument.Parse(main);
        JsonElement overview = mainResult.RootElement;
        bool languageSwitchSaved = _ready && _language == switchedLanguage && preference == "true";
        bool passed = overview.GetProperty("live").GetBoolean() && overview.GetProperty("canvas").GetBoolean()
            && overview.GetProperty("noDemo").GetBoolean() && overview.GetProperty("locked").GetBoolean()
            && overview.GetProperty("aapCheckRequiresDevice").GetBoolean()
            && overview.GetProperty("language").GetString() == (_smokeLanguage ?? initialLanguage)
            && overview.GetProperty("sidebar").GetString() == (initialLanguage == "de" ? "Einstellungen" : "Settings")
            && before == "true" && after == "true" && languageSwitchSaved
            && states.Values.All(ok => ok) && panel.Values.All(ok => ok);
        var result = new { passed, main = overview, diagnosisStartsEmpty = before == "true", simulatedReadingShown = after == "true", languageSwitchSaved, states, panel, panelText = _smokePanelText };
        File.WriteAllText(Path.Combine(AppContext.BaseDirectory, "smoke-result.json"), JsonSerializer.Serialize(result));
        Close();
    }

    private string _smokePanelText = "";

    private string Want(string de, string en) => _language == "de" ? de : en;

    private static async Task<string> TextAsync(CoreWebView2 core, string script) =>
        JsonSerializer.Deserialize<string>(await core.ExecuteScriptAsync(script)) ?? "";

    private static KnownDevice SmokeDevice(bool linkUp) => new(0x0011223344AA, "AirPods Test", Models.ModelNumberOf(0x2030), linkUp,
        false, false, DeviceCapabilities.None, default, default);

    private void SmokeScan(string status, byte? levels)
    {
        _batterySamples = new BleBatterySamples();
        if (levels is { } value)
        {
            byte[] beacon = new byte[27];
            new byte[] { 0x07, 0x19, 0x01, 0x30, 0x20, 0x20, value, 0x54 }.CopyTo(beacon, 0);
            _batterySamples.Observe(0x401122334455, randomAddress: true, beacon, DateTimeOffset.Now);
        }
        _batteryStatus = status;
        SendBatteryScan();
    }

    /// <summary>Simulated Windows states and scan results on the main page. Software only, no hardware.</summary>
    private async Task<Dictionary<string, bool>> SmokeDeviceStatesAsync(CoreWebView2 core)
    {
        await core.ExecuteScriptAsync("[...document.querySelectorAll('.apple-nav')][0]?.click()");
        const string statusScript = "document.querySelector('.apple-sidebar-device span')?.textContent ?? ''";
        const string noteScript = "document.querySelector('.apple-estimate .apple-note')?.textContent ?? ''";
        const string ringsScript = "document.querySelector('.apple-batteries')?.innerText ?? ''";
        var result = new Dictionary<string, bool>();
        async Task<string> After(List<KnownDevice> devices, string script)
        {
            _pairedDevices = devices;
            Snapshot();
            await Task.Delay(200);
            return await TextAsync(core, script);
        }
        result["noAirPods"] = await After([], statusScript) == Want("Keine AirPods gekoppelt", "No AirPods paired");
        result["pairedDisconnected"] = await After([SmokeDevice(false)], statusScript) == Want("Gekoppelt · nicht verbunden", "Paired · not connected");
        result["windowsConnected"] = await After([SmokeDevice(true)], statusScript) == Want("Mit Windows verbunden", "Connected to Windows");
        result["controlsLockedWithoutAap"] = await TextAsync(core, """
            String([...document.querySelectorAll('.apple-mode')].every(b => b.disabled)
              && (document.querySelector('.apple-noise .apple-lock:not([hidden])')?.textContent ?? '').includes('AAP'))
            """) == "true";
        SmokeScan("finished", null);
        await Task.Delay(200);
        result["scanNoValues"] = (await TextAsync(core, noteScript)).Contains(Want("Keine Funkmeldung", "No broadcast"));
        SmokeScan("finished", 0x86);
        await Task.Delay(200);
        string rings = await TextAsync(core, ringsScript);
        result["scanAllValues"] = rings.Contains(Want("ca. 60 %", "≈ 60 %")) && rings.Contains(Want("ca. 40 %", "≈ 40 %"))
            && !(await TextAsync(core, noteScript)).Contains(Want("Nicht alle", "Not all"));
        SmokeScan("finished", 0xF6);
        await Task.Delay(200);
        result["scanPartialValues"] = (await TextAsync(core, noteScript)).Contains(Want("Nicht alle Werte", "Not all values"))
            && (await TextAsync(core, ringsScript)).Contains('—');
        SmokeScan("error", null);
        await Task.Delay(200);
        result["scanStoppedByWindows"] = (await TextAsync(core, noteScript)).Contains(Want("Windows hat den Bluetooth-Empfang", "Windows stopped"));
        SmokeScan("finished", 0x86);
        return result;
    }

    /// <summary>Opens the tray panel (invisible), checks its content, then closes it with Escape.</summary>
    private async Task<Dictionary<string, bool>> SmokePanelAsync()
    {
        var result = new Dictionary<string, bool>();
        _panel.Opacity = 0;
        // The anchor is the pointer, so the hover rule keeps the panel open even without keyboard focus.
        _panel.Open(Cursor.Position, activate: true);
        for (int i = 0; i < 80 && !_panelReady; i++) await Task.Delay(100);
        Snapshot();
        SendBatteryScan();
        await Task.Delay(400);
        CoreWebView2 core = _panel.Web.CoreWebView2;
        string text = _panelReady ? await TextAsync(core, "document.body.innerText") : "";
        result["panelReady"] = _panelReady;
        _smokePanelText = text;
        result["panelShowsNameAndLink"] = text.Contains("AirPods Test") && text.Contains(Want("Mit Windows verbunden", "Connected to Windows"));
        result["panelShowsEstimate"] = text.Contains(Want("ca. 60 %", "approx. 60 %"));
        result["panelExplainsLock"] = text.Contains("AAP");
        result["panelSizedToContent"] = _panel.Height > 150 * DeviceDpi / 96;
        result["panelOpen"] = _panel.Visible;
        if (_panelReady) await core.ExecuteScriptAsync("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))");
        await Task.Delay(400);
        result["escapeCloses"] = !_panel.Visible;
        return result;
    }

    protected override async void OnFormClosing(FormClosingEventArgs e)
    {
        if (_closed) { base.OnFormClosing(e); return; }
        e.Cancel = true;
        if (!_exiting && _tray is not null && e.CloseReason == CloseReason.UserClosing)
        {
            Hide();
            if (!_hintShown)
            {
                _hintShown = true;
                _tray.ShowBalloonTip(5000, "PodPane", Translate("PodPane läuft im Infobereich neben der Uhr weiter. Beenden über einen Rechtsklick auf das Symbol.",
                    "PodPane keeps running in the notification area next to the clock. Right-click its icon to exit."), ToolTipIcon.None);
            }
            return;
        }
        if (_closing) return;
        _closing = true;
        StopBatteryScan("finished");
        _batteryTimer.Dispose();
        if (_linkStarted) _link.Dispose();
        if (_tray is not null) { _tray.Visible = false; _tray.Dispose(); }
        _panel.HidePanel();
        _panel.Web.Dispose();
        _panel.Dispose();
        _trayIcon?.Dispose();
        if (_trayIconHandle != 0) NativeUi.DestroyIcon(_trayIconHandle);
        await _life.CancelAsync();
        _service.Dispose();
        await _connections.DisposeAsync();
        _web.Dispose();
        _closed = true;
        Close();
    }
}

