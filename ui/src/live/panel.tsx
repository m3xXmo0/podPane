// The compact tray panel (live only). Order: name and Windows link, battery estimate, usable actions.
import { Glyph } from '../icons';
import { listen, post } from '../host';
import type { Device, HostToMain, ListeningMode, State } from '../protocol';
import { language, tr } from '../preview/language';
import { approx, estimate, linkOf, linkText, lockReason, scanButtonText, scanText, type Scan } from './status';

document.documentElement.dataset.runtime = 'live';
document.documentElement.lang = language;
document.title = 'PodPane';

let device: Device | null = null;
let state: State | null = null;
let aapDriver = false;
let scan: Scan = { type: 'batteryScan', status: 'idle', samples: [] };
let command = '';

const dark = matchMedia('(prefers-color-scheme: dark)');
const applyTheme = (): void => { document.documentElement.dataset.appleTheme = dark.matches ? 'dark' : 'light'; };
dark.addEventListener('change', applyTheme);
applyTheme();

const cell = (part: 'left' | 'right' | 'case', label: string): [HTMLElement, () => void] => {
  let value!: HTMLElement;
  const el = (
    <div class="pp-cell">
      <span class="pp-cell-label">{label}</span>
      <strong ref={value} />
    </div>
  ) as HTMLElement;
  return [el, () => {
    const battery = linkOf(device) === 'control' ? state?.battery[part] ?? null : estimate(device, scan)?.battery[part] ?? null;
    value.textContent = linkOf(device) === 'control' ? (battery ? `${battery.pct} %` : '—') : approx(battery);
    el.setAttribute('aria-label', `${label}: ${battery ? value.textContent : tr('unbekannt', 'unknown')}`);
  }];
};

let root!: HTMLDivElement;
let name!: HTMLHeadingElement;
let link!: HTMLElement;
let note!: HTMLParagraphElement;
let scanButton!: HTMLButtonElement;
let lock!: HTMLParagraphElement;
let modes!: HTMLDivElement;
let cellRow!: HTMLDivElement;
let status!: HTMLParagraphElement;
const cells = [cell('left', tr('Links', 'Left')), cell('right', tr('Rechts', 'Right')), cell('case', tr('Case', 'Case'))];
const choices: { id: ListeningMode; label: string }[] = [
  { id: 'off', label: tr('Aus', 'Off') },
  { id: 'transparency', label: tr('Transparenz', 'Transparency') },
  { id: 'adaptive', label: tr('Adaptiv', 'Adaptive') },
  { id: 'noiseCancellation', label: tr('Geräusch­unterdrückung', 'Noise Cancellation') },
];
const modeButtons = choices.map((choice) => (
  <button type="button" class="pp-mode" aria-pressed="false" onclick={() => post({ type: 'setListeningMode', mode: choice.id })}>
    {choice.label}
  </button>
) as HTMLButtonElement);

document.body.append(
  <div class="pp-panel" role="dialog" aria-label="PodPane" tabindex="-1" ref={root}>
    <header class="pp-head">
      <Glyph name="pair" />
      <div>
        <h1 ref={name} />
        <span class="pp-link" ref={link} />
      </div>
    </header>
    <section class="pp-card" aria-label={tr('Akku', 'Battery')}>
      <div class="pp-cells" ref={cellRow} />
      <p class="pp-note" role="status" ref={note} />
      <button type="button" class="pp-button" ref={scanButton}
        onclick={() => post({ type: scan.status === 'running' ? 'stopBatteryScan' : 'startBatteryScan' })} />
    </section>
    <section class="pp-card" aria-label={tr('Hörmodus', 'Listening Mode')}>
      <span class="pp-label">{tr('Hörmodus', 'Listening Mode')}</span>
      <p class="pp-lock" ref={lock} />
      <div class="pp-modes" role="group" aria-label={tr('Hörmodus', 'Listening Mode')} ref={modes} />
      <p class="pp-note" role="status" ref={status} />
    </section>
    <footer class="pp-actions">
      <button type="button" class="pp-button" onclick={() => post({ type: 'openBluetoothSettings' })}>
        {tr('Bluetooth-Einstellungen', 'Bluetooth Settings')}
      </button>
      <button type="button" class="pp-button pp-primary" onclick={() => post({ type: 'openSettings' })}>
        {tr('Alle Einstellungen', 'All Settings')} ›
      </button>
    </footer>
  </div>,
);

// The JSX transform inserts single nodes only, so lists are appended here.
cellRow.append(...cells.map(([el]) => el));
modes.append(...modeButtons);

const refresh = (): void => {
  const current = linkOf(device);
  name.textContent = device?.name ?? 'PodPane';
  link.textContent = linkText(current);
  link.classList.toggle('offline', current === 'none' || current === 'paired');
  for (const [, update] of cells) update();
  const found = current === 'control' ? null : estimate(device, scan);
  note.hidden = current === 'control';
  note.textContent = scanText(scan, found);
  scanButton.hidden = current === 'control';
  scanButton.disabled = !device;
  scanButton.textContent = scanButtonText(scan);
  const reason = lockReason(device, state, aapDriver);
  lock.hidden = !reason;
  lock.textContent = reason ?? '';
  modes.hidden = !!reason;
  for (const [index, button] of modeButtons.entries()) {
    const id = choices[index]!.id;
    button.setAttribute('aria-pressed', String(state?.listeningMode === id));
    button.disabled = !!reason || !state?.caps.includes(id === 'adaptive' ? 'adaptive' : 'listeningMode');
  }
  status.hidden = !command;
  status.textContent = command;
};

// The host sizes the window to the content.
new ResizeObserver(() => post({ type: 'panelHeight', value: Math.ceil(root.getBoundingClientRect().height) })).observe(root);
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') post({ type: 'closePanel' });
});

listen<HostToMain>((message) => {
  switch (message.type) {
    case 'liveSnapshot':
      device = message.devices.find((item) => item.id === message.selected) ?? message.devices[0] ?? null;
      state = message.state;
      aapDriver = message.aapDriver;
      break;
    case 'batteryScan':
      scan = message;
      break;
    case 'commandStatus':
      command = message.detail;
      break;
    case 'panelFocus':
      root.focus();
      break;
    default:
      return;
  }
  refresh();
});
refresh();
post({ type: 'ready', page: 'panel', code: language });
