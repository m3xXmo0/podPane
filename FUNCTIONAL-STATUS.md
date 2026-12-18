# PodPane – Stand der Geräteanbindung

## Windows-Status, Bedienfeld und Sperrhinweise (Stand 07.12.2026)

| Funktion | Im Code | Mit simulierten Daten getestet | Mit echten AirPods nachgewiesen |
| --- | --- | --- | --- |
| Windows-Verbindung (`linkUp`) im Fenster und Bedienfeld | ja | ja: keine AirPods, gekoppelt/getrennt, verbunden | ausstehend |
| Live-Aktualisierung über Windows-Gerätemeldungen (ohne Dienst) | ja | nein (braucht echte Verbindungswechsel) | ausstehend |
| Sperrgrund bei fehlender AAP-Steuerung, Hörmodus gesperrt | ja | ja | ausstehend |
| Akkuschätzung auf der Startseite und im Bedienfeld | ja | ja: alle Werte, Teilwerte, keine Werte, von Windows beendet | Empfang früher nachgewiesen, neue Anzeige ausstehend |
| Bedienfeld per Klick, Escape, Klick daneben | ja | Öffnen, Inhalt, Größe und Escape im Starttest | ausstehend |
| Bedienfeld beim Überfahren (400 ms, ohne Fokus) | ja | Weg Symbol → Feld als Regressionstest | ausstehend; Windows 11 liefert Hover-Meldungen laut Berichten nicht immer |
| Position an jeder Taskleistenkante und auf zweitem Monitor | ja | Regressionstest der Berechnung | ausstehend |

- Ein installierter, aber zurückgehaltener WPods-Dienst (`Native`) gilt jetzt als normaler Windows-Modus.
  Der Hinweisbalken beschreibt dann den Windows-Status statt der Schutzfunktion.
- **Softwaretests:** 36 Regressionstests bestanden. Der WebView2-Starttest bestand auf Deutsch und Englisch,
  einschließlich acht simulierter Geräte- und Scanzustände und sieben Prüfungen des Bedienfelds.

## Passiver Akkuempfang mit dem Windows-Treiber

- Im Einstellungsfenster unter **Batterie → Akku-Diagnose** lässt sich ein 30 Sekunden langer Empfang starten.
  Windows empfängt nur BLE-Funkmeldungen. Der Modus zeigt die groben Akkustufen, den Ladezustand und die
  Empfangszeit pro Funkquelle. Fehlende Werte bleiben unbekannt. Ein Paar kann unter mehreren Funkkennungen
  erscheinen. Die Quellen werden keinem gekoppelten Gerät zugeordnet.
- **Hardwaretest am 07.12.2026:** Auf dem Laptop hat der neue Empfänger echte Meldungen der kabellosen
  AirPods-5-Variante (`0x2030`) mit Akkustufen für links, rechts und Case empfangen. Beim Herausnehmen und
  Wiedereinsetzen des linken Hörers wechselte dessen Ladestatus passend. Rechts blieb der Ladestatus
  unverändert. Zwei Funkkennungen meldeten denselben Wechsel. `BTHUSB` blieb aktiv, `WPodsService` deaktiviert.
- **Softwaretests:** 28 Regressionstests bestanden. Der WebView2-Starttest prüfte zusätzlich die zunächst leere
  Diagnose und die Anzeige einer simulierten Meldung mit unbekanntem Teilwert. Die Modellzuordnung aus der
  gepaarten Windows-Geräteliste wurde separat auf dem Laptop bestätigt. Die Modellnummer im Fenster stammt
  aus einem Gerätebericht. Die Produkt-ID liefert den Modellnamen und die Variante.

## Test des AAP-Steuerkanals

- **Info → Steuerverbindung prüfen** sucht die NTPodsAAP-Profilschnittstelle für das ausgewählte, in Windows
  gekoppelte Paar. Bei genau einer Schnittstelle und bestehendem Bluetooth-Link kann der Test über
  diesen Treiber `L2CAP PSM 0x1001` öffnen. Er sendet nur die AAP-Anfrage zum Sitzungsaufbau und wertet
  den Resultatcode der Geräteantwort aus. Die Schalter für Hörmodi werden durch den Test nicht freigeschaltet.
- **Softwaretests:** 32 Regressionstests bestanden. Die Fälle zum Sitzungsaufbau prüfen eine gültige Antwort,
  Ablehnung, ein Echo des gesendeten Pakets, fehlende Antwort und Abbruch vor dem Senden. Der
  WebView2-Starttest bestätigt, dass der Testknopf ohne gekoppeltes Gerät gesperrt bleibt.
- **Treiberstatus auf dem Laptop:** Windows kennt den `AAP Server` (`L2CAP PSM 0x1001`) der gekoppelten
  AirPods, stellt für das Paar aber keine NTPodsAAP-Profilschnittstelle bereit. Die verfügbaren
  NTPods-Treiberpakete sind für Testsignierung vorgesehen. Für eine reguläre Installation fehlt ein
  passend signiertes Paket. Die Anbindung an einen geladenen Profiltreiber und Hörmodusbefehle bleiben offen.
- **Direkter Windows-Socket:** Der paketorientierte Socket (`SOCK_SEQPACKET`) liefert `SocketNotSupported`.
  Windows lässt einen Stream-Socket erzeugen und meldet dafür den Anbieter `MSAFD L2CAP [Bluetooth]`.
  Der echte Verbindungsversuch am 07.12.2026 bei bestehendem Bluetooth-Link lieferte über den direkten
  PSM und über die AAP-Dienstkennung jeweils Windows-Socketfehler `10050` (`WSAENETDOWN`).
  Der Fehler trat beim Öffnen des Kanals auf, bevor eine AAP-Anfrage gesendet werden konnte.

## Fertig implementiert

- Eigenständig startbare Windows-App: `.build/settings-app/AirPods.Settings.exe`.
  Die Browser-Demo und der echte Einstieg sind getrennt. Der echte Einstieg erzeugt
  keine Beispielgeräte oder Akkustände und ersetzt niemals selbst einen Treiber.
- Die App liest den Zustand des vorhandenen WPods-Dienstes, ohne ihn zu installieren,
  zu starten, zur Adapterübernahme aufzufordern oder ein Update auszulösen.
- Akku und Fähigkeiten stammen bei einer bestehenden AAP-Verbindung aus dem Gerät.
- Hörmodus und bestätigbare Einstellungen werden über die echte AAP-Verbindung
  gesendet. Eine passende eingehende Gerätemeldung wird höchstens acht Sekunden
  erwartet. Ein erfolgreicher Schreibvorgang allein gilt nicht als Bestätigung.
- Ohrerkennung, Mikrofonseite und Hörmodus-Zyklus werden als „gesendet“ gekennzeichnet,
  weil das Protokoll hierfür keine separate Bestätigung garantiert.
- Der Einstellungs-Host erzeugt kein virtuelles Mikrofon, lädt keine Audio-KI-Modelle
  und schaltet beim Verbinden nicht automatisch Windows' Hands-Free-Profil ab.
- Nicht implementierte Aktionen (unter anderem Medienlautstärke, Umbenennen und
  Apple-exklusive Funktionen) werden im echten Modus nicht simuliert.

## Korrigierte Fehler im Dienst

1. **Überlappende native Audio-Puffer:** Der alte Rundlauf konnte einen noch laufenden
   Transfer überschreiben. Jetzt gehört jeder Puffer genau einem Transfer bis zum
   Einlesen seines Abschlusses. Überkapazität wird ohne Warten unter dem Audio-Lock
   abgewiesen. Das schützt vor dieser konkreten Speicherfehlersituation; es beweist
   nicht die Behebung aller gemeldeten Bluescreens.
2. **Zusammengeklebte Bluetooth-Ereignisse:** Jedes vollständige HCI-Ereignis bekommt
   eine eigene Paketgrenze für den Windows-Interrupttransfer, auch bei gemeinsamem
   USB-Eingang oder fragmentierter Zustellung.
3. **Ausgelassene Bereinigung nach Ausnahmen:** Transport, Geräte-Handle, Watcher,
   Mikrofon und USB/IP-Wiederverbindung werden auch bei Fehlern aufgeräumt. Ein
   fehlgeschlagener Schritt verhindert die folgenden Schritte nicht.
4. **Erneute Übernahme nach Prozessabsturz:** Eine laufende Übernahme wird vor dem
   Treiberwechsel dauerhaft markiert. Nach einem unsauberen Ende bleibt die
   Schutzsperre gesetzt und der Dienst versucht zunächst die native Wiederherstellung.
   Die Sperre wird vor der Wiederherstellung gespeichert.
5. **Updates des ursprünglichen Projekts:** Automatische Upstream-Binärupdates sind
   im Fork deaktiviert, einschließlich bereits vorgemerkter Installationsdateien,
   damit sie unsere Änderungen nicht überschreiben.
6. **Herunterfahren bei manuellem Dienststart:** Auch beim normalen Herunterfahren
   wird die native Wiederherstellung angefordert. Sonst könnte der Adapter beim
   nächsten Start noch an WinUSB hängen, während der Testdienst ausgeschaltet bleibt.

## Prüfung

- Windows-App und Dienst als eigenständige x64-Release-Ausgaben gebaut.
- Regressionstests: Puffergrenzen und Überbelegung, Abschluss außerhalb der Reihenfolge,
  doppelte Freigabe, 60.000 konkurrierende Pufferzyklen, mehrere Bereinigungsfehler,
  HCI-Paketgrenzen und Fragmentierung, falsche/fehlende/passende Gerätebestätigungen.
- Echter WebView2-Starttest: Live-Einstieg, 3D-Ansicht, keine Beispiel-Akkustände,
  gesperrte Geräteschalter und korrekter Hinweis bei fehlendem Dienst.
- Installation auf dem Laptop am 07.12.2026 ausgeführt. Der Treiberwechsel blockiert im Windows-PnP-System; die native Wiederherstellung nach dem Neustart ist inzwischen bestätigt.

## Noch nicht bewiesen

Auf einem Windows-11-Testrechner mit MediaTek-Bluetooth-Adapter wurde am
07.12.2026 der korrigierte Dienst mit manuellem Start installiert. USB/IP
0.9.8.1 wurde nach Hash- und Signaturprüfung installiert. Vorher wurden der
Originaltreiber und der Quellcode gesichert sowie Windows-Wiederherstellungspunkte
angelegt.

Der echte Übernahmeversuch hing in `DiInstallDevice`. Das Windows-Protokoll
`C:\Windows\INF\setupapi.dev.log` meldete einen Query-Remove-Timeout und einen
Treiberhang bei `BTH\MS_RFCOMM`. Es wurde kein virtueller Adapter bereitgestellt.
Der Dienst wurde daraufhin gestoppt und auf **Disabled** gesetzt. Die native
Wiederherstellung benötigte einen Windows-Neustart.

**Nach dem Neustart bestätigt:** Originaltreiber mit Dienst `BTHUSB`,
Problemcode 0 und funktionierende Tonwiedergabe über die AirPods. Die lesende
Prüfung `WPods.Service.exe --check-native` bestätigt einen gestarteten nativen
Adapter. Der installierte Dienst wurde gestoppt und deaktiviert.

Zusätzliche Korrektur im Quellcode, noch nicht im installierten Dienst ausgerollt:
- Nur ein Installationsversuch pro Übernahmeanforderung. Wenn Windows bereits einen
  Treiberneustart verlangt, wird kein weiterer Installationsaufruf begonnen.
- Ein verlangter Neustart oder ein nicht aktiver neuer Treiber sperrt weitere
  Übernahmeversuche in diesem Dienstprozess; kein erzwungener USB-Port-Neustart.
  Auch die Hintergrundbereinigung, der normale Dienststopp und die Retry-Anforderung
  lösen in diesem Zustand keinen weiteren Treiberwechsel aus. Die explizite
  native Wiederherstellung bleibt ein separater Benutzerschritt.
- Wiederherstellung wird erst nach Prüfung von gestartetem Gerät, Problemcode,
  Dienstzuordnung und Neustartstatus als erfolgreich gemeldet. Die
  Sicherheitsmarkierung bleibt bei einer unbestätigten Wiederherstellung bestehen.
- Zusätzliche Protokollierung direkt vor `DiInstallDevice` und verständlicher
  Fehlerhinweis im Einstellungsfenster. Rein lesender CLI-Befehl `--check-native`.
- 23 Regressionstests bestanden; Release-Ausgaben gebaut. Die Tests simulieren
  unter anderem Neustartanforderungen, unvollständige Treiberwechsel und Abbruch.

**Offener Blocker:** Der native Windows-Aufruf `DiInstallDevice` selbst kann
weiterhin blockieren. Diese Änderung macht ihn nicht abbrechbar und behebt den
RFCOMM-Treiberhang nicht. Daher wurde kein weiterer Übernahmeversuch durchgeführt.
Vor einem neuen Hardwaretest muss die Freigabe des ursprünglichen Treiberstapels
vor der Änderung seiner Zuordnung untersucht und eine entsprechende Lösung geprüft
werden. Ein weiterer Treiberwechsel wäre derzeit ein unbestätigter Versuch.

Es wurden keine AirPods-Einstellungen gesendet. Genaue Akkuwerte über AAP, Hörmodi,
Standby-Verhalten und die Verbindung anderer Bluetooth-Geräte unter einer Adapterübernahme
sind am echten Gerät weiterhin unbestätigt. Der passive Akkuempfang oben lief mit dem
nativen Windows-Treiber. Die Softwaretests belegen keine Lösung dieses Treiberproblems.

Relevante Berichte:
- https://github.com/FPNDev/wpods/issues/52
- https://github.com/FPNDev/wpods/issues/25
- https://github.com/FPNDev/wpods/issues/38
- https://github.com/FPNDev/wpods/issues/35

## Build und Start

```powershell
pwsh -NoProfile -File tools/build-settings.ps1
pwsh -NoProfile -File start-settings.ps1
```

Das Buildskript verwendet das lokal entpackte .NET-SDK oder ein vorhandenes SDK.
Es installiert keine Dienste. Die kompilierten Ausgaben enthalten die Laufzeit.

## Separat freizugebender Hardwaretest

`tools/install-control-service.ps1` benötigt Administratorrechte, den ausdrücklichen
Schalter `-EnableBluetoothTakeover` und bestätigt die Übernahme über `ShouldProcess`.
Vorher werden Adapterinformationen und der vorhandene OEM-Treiber gesichert.
Der gepinnte USB/IP-Installer wird per SHA-256 geprüft. Der Dienst bleibt während
der ersten Erprobung auf manuellem Start; es gibt keine automatische Übernahme beim Booten.

Rückweg: `tools/restore-bluetooth.ps1` als Administrator. Es deaktiviert den Dienst
und fordert die native Wiederherstellung an, entfernt jedoch keinen möglicherweise
von anderen Programmen verwendeten USB/IP-Treiber. Schlägt die Wiederherstellung
fehl, wird dies als Fehler gemeldet, nicht als Erfolg.



