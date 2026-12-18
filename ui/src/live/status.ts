// Shared wording for the settings window and the tray panel: what Windows reports, why controls are locked,
// and the approximate battery from the passive scan. Keeps both views telling the same story.
import type { Batteries, Battery, Device, HostToMain, State } from '../protocol';
import { language, tr } from '../preview/language';

export type Scan = Extract<HostToMain, { type: 'batteryScan' }>;
export type Link = 'none' | 'paired' | 'windows' | 'control';
export type Estimate = { battery: Batteries; receivedAt: string };

export const linkOf = (device: Device | null): Link =>
  !device ? 'none' : device.conn === 'connected' ? 'control' : device.linkUp ? 'windows' : 'paired';

export const linkText = (link: Link): string => ({
  none: tr('Keine AirPods gekoppelt', 'No AirPods paired'),
  paired: tr('Gekoppelt · nicht verbunden', 'Paired · not connected'),
  windows: tr('Mit Windows verbunden', 'Connected to Windows'),
  control: tr('Steuerverbindung aktiv', 'Control connection active'),
})[link];

/** Why device settings are locked, or null when they can be used. */
export const lockReason = (device: Device | null, state: State | null, aapDriver: boolean): string | null => {
  switch (linkOf(device)) {
    case 'none':
      return tr('Gesperrt: Koppel zuerst AirPods in den Windows-Bluetooth-Einstellungen.', 'Locked: pair AirPods in Windows Bluetooth Settings first.');
    case 'paired':
      return tr('Gesperrt: Die AirPods sind gerade nicht mit Windows verbunden.', 'Locked: the AirPods are not connected to Windows right now.');
    case 'windows':
      return aapDriver
        ? tr('Gesperrt: Die Apple-Steuerverbindung (AAP) ist nicht aufgebaut.', 'Locked: the Apple control connection (AAP) is not open.')
        : tr('Gesperrt: Hörmodi und Einstellungen brauchen eine Apple-Steuerverbindung (AAP). Der nötige Treiber ist auf diesem PC nicht installiert.',
          'Locked: listening modes and settings need an Apple control connection (AAP). The required driver is not installed on this PC.');
    default:
      return !state?.ready || state.checking
        ? tr('Gesperrt: Warte auf die erste Antwort der AirPods.', 'Locked: waiting for the first response from the AirPods.')
        : null;
  }
};

/** The newest scan reading of the selected pair's model. Broadcasts carry no address, so this is a model match only. */
export const estimate = (device: Device | null, scan: Scan): Estimate | null => {
  if (!device) return null;
  let latest: Scan['samples'][number] | null = null;
  for (const sample of scan.samples) {
    if (sample.model === device.model && (!latest || Date.parse(sample.receivedAt) > Date.parse(latest.receivedAt))) latest = sample;
  }
  return latest && { battery: latest.battery, receivedAt: latest.receivedAt };
};

export const approx = (battery: Battery): string =>
  battery ? `${tr('ca.', 'approx.')} ${battery.pct} %${battery.charging ? tr(' · lädt', ' · charging') : ''}` : '—';

export const scanButtonText = (scan: Scan): string =>
  scan.status === 'running' ? tr('Messung beenden', 'Stop Measuring') : tr('Akku messen (ca. 30 s)', 'Measure Battery (about 30 s)');

export const scanText = (scan: Scan, found: Estimate | null): string => {
  if (scan.status === 'running' && !found)
    return tr('Messung läuft. Öffne kurz das Ladecase in der Nähe des PCs.', 'Measuring. Briefly open the charging case near the PC.');
  if (scan.status === 'error')
    return tr('Windows hat den Bluetooth-Empfang beendet oder nicht gestartet. Ist Bluetooth eingeschaltet?',
      'Windows stopped or did not start the Bluetooth scan. Is Bluetooth turned on?');
  if (found) {
    const time = new Intl.DateTimeFormat(language, { timeStyle: 'medium' }).format(new Date(found.receivedAt));
    const partial = !found.battery.left || !found.battery.right || !found.battery.case;
    return tr(`Ungefähre Werte aus einer Bluetooth-Funkmeldung von ${time}. Passendes Modell, nicht sicher deinem Paar zugeordnet.`,
      `Approximate values from a Bluetooth broadcast at ${time}. Matching model, not reliably matched to your pair.`)
      + (partial ? tr(' Nicht alle Werte wurden gemeldet.', ' Not all values were reported.') : '');
  }
  if (scan.status === 'finished')
    return scan.samples.length
      ? tr('Keine Funkmeldung von diesem Modell empfangen.', 'No broadcast from this model was received.')
      : tr('Keine Funkmeldung empfangen. Öffne das Ladecase in der Nähe des PCs und miss erneut.', 'No broadcast received. Open the charging case near the PC and measure again.');
  return tr('Akkustand unbekannt. Noch nicht gemessen.', 'Battery level unknown. Not measured yet.');
};
