# PodPane

English · [Deutsch](README.de.md)

**AirPods settings for Windows.**

PodPane is an independent project based on [WPods](https://github.com/FPNDev/wpods) by FPNDev and contributors. As of December 7, 2026, PodPane adds a dedicated Windows settings window with a 3D view and a passive battery scan that uses the standard Windows Bluetooth driver.

![PodPane settings preview in English with a 3D view of the AirPods and their case](docs/screenshots/podpane-preview-en.png)

*PodPane browser preview with simulated battery levels and settings.*

## Feature status

| Feature | Status |
| --- | --- |
| Battery diagnostics | Tested with AirPods 5 with a Wireless Charging Case. Shows approximate battery levels, charging status, and the time of the last report from each Bluetooth source. |
| AirPods detection | Lists AirPods paired with Windows and shows the detected model variant. Shows whether Windows reports an active Bluetooth connection and updates while the app is open (tested with simulated states; check on real hardware pending). |
| Tray panel | A compact panel above the PodPane icon in the notification area next to the clock. Opens on click (Escape or a click outside closes it) and after a short hover without taking keyboard focus. Tested with simulated data; hover on real Windows 11 pending. |
| AAP connection check | The manual check has been tested with simulated device responses. It requires a compatible Bluetooth profile driver to be installed and running. |
| Noise cancellation and Transparency mode | Still unverified on the test device. |

Use **Measure Battery** on the main page or in the tray panel to start a 30-second passive scan. The panel measures again when opened if the last scan is older than two minutes. Values are approximate and matched by model only. The detailed list remains under **Battery → Battery Diagnostics**.

Closing the window keeps PodPane in the notification area. Windows 11 may first hide the icon behind the `^` arrow; drag it next to the clock or turn it on under *Settings → Personalization → Taskbar → Other system tray icons*. Right-click the icon to exit.

Open **Battery → Battery Diagnostics** to start a 30-second passive scan. Readings are listed by Bluetooth source. Missing readings appear as unknown.

PodPane starts in German if the Windows display language is German and in English otherwise. Select **Appearance → Language** to set your preference.

The [technical status notes (German)](FUNCTIONAL-STATUS.md) cover the hardware test, software tests, and previous driver experiments.

## Build and run from source

You need Windows 11 x64, PowerShell 7, Node.js with npm, the [.NET 10 SDK version listed in global.json](global.json) or a compatible patch release, and the WebView2 Runtime.

Run these commands from the project directory.

~~~powershell
pwsh -NoProfile -File tools/build-settings.ps1
pwsh -NoProfile -File start-settings.ps1
~~~

The build script compiles the app and service locally and runs the regression tests. The app uses the existing Windows Bluetooth driver for battery diagnostics. Bluetooth adapter takeover is experimental. The [technical status notes](FUNCTIONAL-STATUS.md) document the previous takeover attempt and recovery procedure.

## Credits and license

The source code is licensed under the [GNU General Public License Version 3](LICENSE). See the [third-party notices](THIRD-PARTY-NOTICES.txt) and [3D model attribution](ui/src/preview/assets/ATTRIBUTION.md) for their respective sources and licenses.
