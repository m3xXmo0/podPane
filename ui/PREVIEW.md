# Browser-Vorschau

Im Terminal im Projektordner:

```bash
cd ui
npm ci
npm run preview
```

Öffne anschließend http://127.0.0.1:4173 im Browser. Beenden: Strg+C.
Nach Codeänderungen den Vorschau-Befehl neu starten und die Seite neu laden.

Die Vorschau orientiert sich an den iPhone-Screenshots in `referencepics/`:
Batterieringe, Name, Hörmodus und gruppierte Einstellungszeilen mit Unterseiten.
Die Seitenleiste und Detailansicht übernehmen das Prinzip der macOS-Systemeinstellungen.
Hell, Dunkel und Automatisch lassen sich in der Werkzeugleiste auswählen.
Das AirPods-Symbol rechts oben öffnet das simulierte Verbindungsfenster.
Unter Darstellung lässt sich die automatische 3D-Drehung abschalten.
Mausziehen oder die Pfeiltasten auf der fokussierten 3D-Ansicht drehen das Modell.
Akkuwerte, Modell und Fähigkeiten sind Beispieldaten, keine bestätigte
Abbildung der Hardware. Hörmodus, Schalter, Bedienung und Verbinden/Trennen
werden nur im Arbeitsspeicher simuliert. Neuladen setzt alles zurück.
Windows-Aktionen, Updates, Hotkeys und Mikrofonverarbeitung sind nicht aktiv.
Die Produktdarstellung verwendet Three.js (MIT), ein kostenloses AirPods-4-Modell
von Falah3D (CC BY 4.0) und ein selbst modelliertes Ladecase.
Sie ist eine Annäherung an AirPods 5, keine identische Kopie von Apples Modell.
Quellen, Bearbeitungen und Lizenz: `src/preview/assets/ATTRIBUTION.md`.
Bei fehlendem WebGL bleiben die Einstellungen nutzbar und ein Hinweis ersetzt die 3D-Ansicht.

Designreferenzen:

- https://support.apple.com/en-nz/guide/mac-help/mchld2f124d1/27/mac/27
- https://support.apple.com/en-il/guide/airpods/dev9812f5cc3/web
- https://www.macworld.com/article/823877/how-to-macos-ventura-adjust-airpods.html

Es werden keine Treiber installiert, Dienste gestartet oder Geräte angesprochen.
Der Server lauscht ausschließlich auf 127.0.0.1. Die normale Windows-Version
wird weiterhin mit `npm run build` gebaut; der Demo-Einstieg wird dort nicht eingebunden.
