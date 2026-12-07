# PodPane

**AirPods-Einstellungen für Windows.**

PodPane ist eine eigenständige Weiterentwicklung von [WPods](https://github.com/FPNDev/wpods) von FPNDev und Mitwirkenden. Diese Version vom 07.12.2026 ergänzt ein separates Windows-Einstellungsfenster mit 3D-Ansicht und einen passiven Akkuempfang über den normalen Windows-Bluetooth-Treiber.

## Funktionsstand

| Funktion | Stand |
| --- | --- |
| Akku-Diagnose | Mit echten AirPods 5 mit kabellosem Ladecase getestet. Zeigt grobe Akkustufen, Ladezustand und Empfangszeit pro Bluetooth-Funkquelle an. |
| AirPods-Erkennung | Das Einstellungsfenster liest gekoppelte AirPods aus Windows aus und zeigt die passende Modellvariante an. |
| AAP-Verbindungstest | Der manuelle Test ist vorbereitet und mit simulierten Geräteantworten geprüft. Er benötigt einen geladenen kompatiblen Bluetooth-Profiltreiber. |
| Geräuschunterdrückung und Transparenz | Auf dem Testgerät noch offen. |

Unter **Batterie → Akku-Diagnose** lässt sich der passive Empfang für 30 Sekunden starten. Funkquellen erscheinen separat. Fehlende Werte werden als unbekannt angezeigt.

Die [technische Dokumentation](FUNCTIONAL-STATUS.md) enthält den Hardwaretest, die Softwaretests und die Ergebnisse der bisherigen Treiberversuche.

## Aus dem Quellcode starten

Voraussetzungen sind Windows 11 x64, PowerShell 7, Node.js mit npm, das [.NET 10 SDK](global.json) in der dort angegebenen Version oder einem kompatiblen Patchstand sowie die WebView2 Runtime.

Führe im Projektordner aus:

~~~powershell
pwsh -NoProfile -File tools/build-settings.ps1
pwsh -NoProfile -File start-settings.ps1
~~~

Das Buildskript baut die App und den Dienst lokal und führt die Regressionstests aus. Der normale App-Start verwendet den vorhandenen Windows-Bluetooth-Treiber für die Akku-Diagnose. Die Adapterübernahme ist ein separater experimenteller Ablauf. Der historische Treiberversuch und der Rückweg stehen im [technischen Status](FUNCTIONAL-STATUS.md).

## Herkunft und Lizenz

Der Quellcode steht unter der [GNU General Public License Version 3](LICENSE). Die [Hinweise zu Drittkomponenten](THIRD-PARTY-NOTICES.txt) und die [Namensnennung für das 3D-Modell](ui/src/preview/assets/ATTRIBUTION.md) dokumentieren die jeweiligen Quellen und Lizenzen.
