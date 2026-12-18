using Microsoft.Web.WebView2.WinForms;
using WPods.Ui;

namespace AirPods.Settings;

/// <summary>
/// The compact panel above the notification-area icon: frameless, rounded, DWM shadow, topmost, not in the taskbar.
/// A click opens it focused (Escape, Tab, click outside). Hovering opens it without focus, so typing elsewhere goes on,
/// and it closes once the pointer has left the icon, the panel and the gap between them for a moment.
/// </summary>
internal sealed class TrayPanel : Form
{
    public const int WidthDip = 340;
    private const int MarginDip = 12;
    private const int IconRadiusDip = 20;
    private const int HoverOpenMs = 400;
    private const int HoverCloseMs = 300;
    // A click on the tray icon first deactivates (hides) an open panel; that click must not reopen it.
    private const int ReopenGuardMs = 300;

    private readonly System.Windows.Forms.Timer _timer = new() { Interval = 50 };
    private Point _anchor;
    private Point _hoverPoint;
    private long _hoverSince = -1;
    private long _awaySince = -1;
    private long _hiddenAt;
    private int _heightDip = 300;
    private bool _dark;

    public TrayPanel()
    {
        AutoScaleMode = AutoScaleMode.None;
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = false;
        TopMost = true;
        StartPosition = FormStartPosition.Manual;
        Text = "PodPane";
        Controls.Add(Web);
        _timer.Tick += (_, _) => Tick();
        Deactivate += (_, _) => HidePanel();
    }

    public WebView2 Web { get; } = new() { Dock = DockStyle.Fill };

    /// <summary>The panel became visible (to refresh data, for example).</summary>
    public event Action<bool>? Opened;

    protected override bool ShowWithoutActivation => true;

    protected override CreateParams CreateParams
    {
        get
        {
            CreateParams cp = base.CreateParams;
            // A thick frame (removed again by WM_NCCALCSIZE) gives the window its DWM shadow.
            cp.Style |= NativeUi.WsThickFrame;
            cp.ExStyle |= NativeUi.WsExToolWindow | NativeUi.WsExTopmost;
            return cp;
        }
    }

    public void SetDark(bool dark)
    {
        _dark = dark;
        BackColor = dark ? Color.FromArgb(0x1c, 0x1c, 0x1e) : Color.FromArgb(0xf5, 0xf5, 0xf7);
        if (IsHandleCreated) NativeUi.SetWindowInt(Handle, NativeUi.DwmwaUseImmersiveDarkMode, dark ? 1 : 0);
    }

    /// <summary>Content height in CSS pixels (= DIP at 100 % page zoom), reported by the page.</summary>
    public void SetContentHeight(int heightDip)
    {
        _heightDip = Math.Clamp(heightDip, 120, 640);
        if (Visible) Place();
    }

    /// <summary>Tray icon click: toggles the panel; it opens focused for the keyboard.</summary>
    public void IconClicked(Point cursor)
    {
        _hoverSince = -1;
        if (Visible && ContainsFocus) { HidePanel(); return; }
        if (!Visible && Environment.TickCount64 - _hiddenAt < ReopenGuardMs) return;
        Open(cursor, activate: true);
    }

    /// <summary>The pointer moved over the tray icon.</summary>
    public void IconHovered(Point cursor)
    {
        if (Visible) { _anchor = cursor; _awaySince = -1; return; }
        if (_hoverSince < 0)
        {
            _hoverSince = Environment.TickCount64;
            _hoverPoint = cursor;
            _timer.Start();
        }
    }

    public void Open(Point anchor, bool activate)
    {
        _anchor = anchor;
        _awaySince = -1;
        bool wasVisible = Visible;
        Place();
        if (!wasVisible) Show();
        if (activate)
        {
            Activate();
            Web.Focus();
        }
        _timer.Start();
        Opened?.Invoke(activate);
    }

    public void HidePanel()
    {
        _hoverSince = -1;
        if (!Visible) return;
        _hiddenAt = Environment.TickCount64;
        _timer.Stop();
        Hide();
    }

    private void Tick()
    {
        long now = Environment.TickCount64;
        Point cursor = Cursor.Position;
        float scale = NativeUi.MonitorAt(cursor).Dpi / 96f;
        if (!Visible)
        {
            if (_hoverSince < 0) { _timer.Stop(); return; }
            if (now - _hoverSince < HoverOpenMs) return;
            _hoverSince = -1;
            // Still resting on the icon after the delay: open without taking the keyboard.
            if (Near(cursor, _hoverPoint, IconRadiusDip * scale)) Open(_hoverPoint, activate: false);
            else _timer.Stop();
            return;
        }
        if (ContainsFocus) return; // Focused: Deactivate (click outside) or Escape closes it.
        if (Keeps(cursor, _anchor, Bounds, scale)) { _awaySince = -1; return; }
        if (_awaySince < 0) _awaySince = now;
        else if (now - _awaySince >= HoverCloseMs) HidePanel();
    }

    /// <summary>The pointer is on the icon, on the panel, or in the gap between them (with a small margin).</summary>
    internal static bool Keeps(Point cursor, Point icon, Rectangle panel, float scale)
    {
        int pad = (int)(8 * scale);
        var iconBox = new Rectangle(icon.X - (int)(IconRadiusDip * scale), icon.Y - (int)(IconRadiusDip * scale),
            (int)(2 * IconRadiusDip * scale), (int)(2 * IconRadiusDip * scale));
        Rectangle panelBox = Rectangle.Inflate(panel, pad, pad);
        if (panelBox.Contains(cursor) || iconBox.Contains(cursor)) return true;
        // The corridor: as wide as the icon, from the icon to the panel's near edge.
        Rectangle corridor = Rectangle.Union(iconBox, new Rectangle(
            Math.Clamp(icon.X, panel.Left, panel.Right - 1) - iconBox.Width / 2, Math.Clamp(icon.Y, panel.Top, panel.Bottom - 1) - iconBox.Height / 2,
            iconBox.Width, iconBox.Height));
        return corridor.Contains(cursor);
    }

    private static bool Near(Point a, Point b, float radius) =>
        Math.Abs(a.X - b.X) <= radius && Math.Abs(a.Y - b.Y) <= radius;

    private void Place()
    {
        (Rectangle work, uint dpi) = NativeUi.MonitorAt(_anchor);
        Rectangle screen = Screen.FromPoint(_anchor).Bounds;
        float scale = dpi / 96f;
        var size = new Size((int)MathF.Round(WidthDip * scale), (int)MathF.Ceiling(_heightDip * scale));
        Rectangle bounds = PlaceAt(_anchor, work, screen, size, (int)MathF.Round(MarginDip * scale));
        if (IsHandleCreated) NativeUi.SetBounds(Handle, bounds);
        else Bounds = bounds;
    }

    /// <summary>Next to the taskbar edge that holds the icon, centred on it and kept inside the work area.</summary>
    internal static Rectangle PlaceAt(Point anchor, Rectangle work, Rectangle screen, Size size, int margin)
    {
        int x = Math.Clamp(anchor.X - size.Width / 2, work.Left + margin, Math.Max(work.Left + margin, work.Right - margin - size.Width));
        int y = Math.Clamp(anchor.Y - size.Height / 2, work.Top + margin, Math.Max(work.Top + margin, work.Bottom - margin - size.Height));
        if (work.Top > screen.Top) y = work.Top + margin;                        // taskbar at the top
        else if (work.Left > screen.Left) x = work.Left + margin;                // taskbar on the left
        else if (work.Right < screen.Right) x = work.Right - margin - size.Width; // taskbar on the right
        else y = work.Bottom - margin - size.Height;                             // bottom, also auto-hide
        return new Rectangle(x, y, size.Width, size.Height);
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        NativeUi.SetWindowInt(Handle, NativeUi.DwmwaWindowCornerPreference, NativeUi.DwmwcpRound);
        NativeUi.SetWindowInt(Handle, NativeUi.DwmwaUseImmersiveDarkMode, _dark ? 1 : 0);
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        // Alt+F4 hides the panel; the app closes it only on exit.
        if (e.CloseReason == CloseReason.UserClosing) { e.Cancel = true; HidePanel(); }
        base.OnFormClosing(e);
    }

    protected override void WndProc(ref Message m)
    {
        switch (m.Msg)
        {
            case NativeUi.WmNcCalcSize when m.WParam != 0:
                m.Result = 0;
                return;
            case NativeUi.WmNcHitTest:
                m.Result = NativeUi.HtClient;
                return;
            case NativeUi.WmDpiChanged:
                m.Result = 0;
                if (Visible) Place();
                return;
            default:
                base.WndProc(ref m);
                return;
        }
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) _timer.Dispose();
        base.Dispose(disposing);
    }
}
