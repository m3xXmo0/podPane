# PodPane

[English](README.md) · Deutsch

**AirPods-Einstellungen für Windows.**

PodPane ist eine eigenständige Weiterentwicklung von [WPods](https://github.com/FPNDev/wpods), einem Projekt von FPNDev und weiteren Mitwirkenden. Stand 7. Dezember 2026 bietet PodPane ein eigenes Einstellungsfenster mit 3D-Ansicht und eine passive Akkudiagnose über den Windows-Bluetooth-Treiber.

![PodPane-Vorschau mit einer 3D-Ansicht der AirPods und ihres Ladecase](docs/screenshots/podpane-preview.png)

*PodPane-Browservorschau mit simulierten Akkuständen und Einstellungen.*

## Funktionsstand

| Funktion | Stand |
| --- | --- |
| Akkudiagnose | Mit AirPods 5 mit kabellosem Ladecase getestet. Zeigt ungefähre Akkustände, Ladestatus und den Zeitpunkt der letzten Meldung je Bluetooth-Quelle. |
| AirPods-Erkennung | Listet mit Windows gekoppelte AirPods auf und zeigt die erkannte Modellvariante an. Zeigt, ob Windows eine aktive Bluetooth-Verbindung meldet, und aktualisiert das bei geöffneter App (mit simulierten Zuständen getestet; Prüfung am echten Gerät steht aus). |
| Bedienfeld im Infobereich | Kompaktes Feld über dem PodPane-Symbol neben der Uhr. Öffnet sich per Klick (Escape oder Klick daneben schließt es) und nach kurzem Überfahren, ohne den Tastaturfokus zu nehmen. Mit simulierten Daten getestet; Überfahren unter echtem Windows 11 steht aus. |
| AAP-Verbindungstest | Der manuelle Test wurde mit simulierten Geräteantworten geprüft. Er setzt einen installierten und laufenden kompatiblen Bluetooth-Profiltreiber voraus. |
| Geräuschunterdrückung und Transparenzmodus | Am Testgerät noch nicht nachgewiesen. |

Mit **Akku messen** auf der Startseite oder im Bedienfeld startet ein 30 Sekunden langer passiver Scan. Beim Öffnen misst das Bedienfeld erneut, wenn die letzte Messung älter als zwei Minuten ist. Die Werte sind ungefähr und nur über das Modell zugeordnet. Die ausführliche Liste bleibt unter **Batterie → Akku-Diagnose**.

Beim Schließen des Fensters läuft PodPane im Infobereich weiter. Windows 11 versteckt das Symbol anfangs eventuell hinter dem Pfeil `^`. Zieh es neben die Uhr oder schalte es unter *Einstellungen → Personalisierung → Taskleiste → Andere Symbole der Taskleiste* ein. Beenden über einen Rechtsklick auf das Symbol.

Unter **Batterie → Akku-Diagnose** lässt sich ein 30 Sekunden langer passiver Scan starten. Die Ergebnisse sind nach Bluetooth-Quelle aufgelistet. Fehlende Werte werden als unbekannt angezeigt.

Bei deutscher Windows-Anzeigesprache startet PodPane auf Deutsch, sonst auf Englisch. Unter **Darstellung → Sprache** kannst du die Sprache selbst auswählen.

Der [technische Funktionsstand](FUNCTIONAL-STATUS.md) beschreibt den Hardwaretest, die Softwaretests und die bisherigen Treiberversuche.

## Aus dem Quellcode bauen und starten

Du brauchst Windows 11 x64, PowerShell 7, Node.js mit npm, das [.NET 10 SDK aus `global.json`](global.json) oder eine kompatible Patchversion sowie die WebView2 Runtime.

Führe im Projektordner diese Befehle aus.

~~~powershell
pwsh -NoProfile -File tools/build-settings.ps1
pwsh -NoProfile -File start-settings.ps1
~~~

Das Build-Skript baut die App und den Dienst lokal und führt die Regressionstests aus. Für die Akkudiagnose verwendet die App den vorhandenen Windows-Bluetooth-Treiber. Die Übernahme des Bluetooth-Adapters ist experimentell. Der [technische Funktionsstand](FUNCTIONAL-STATUS.md) dokumentiert den bisherigen Versuch und die Wiederherstellung.

## Mitwirkende und Lizenz

Der Quellcode steht unter der [GNU General Public License Version 3](LICENSE). Die [Drittanbieterhinweise](THIRD-PARTY-NOTICES.txt) und die [Quellenangaben zum 3D-Modell](ui/src/preview/assets/ATTRIBUTION.md) nennen die jeweiligen Quellen und Lizenzen.
