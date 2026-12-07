import { Glyph, Icon } from "../icons";
import { listen, post } from "../host";
import type {
  Battery,
  Device,
  HostToMain,
  ListeningMode,
  State,
  ToggleName,
  Capability,
} from "../protocol";
import { createProduct, type ProductView } from "./product";

type Page =
  | "main"
  | "audio"
  | "controls"
  | "accessibility"
  | "battery"
  | "appearance"
  | "stem";
let device: Device | null = null;
let state: State | null = null;
let page: Page = "main";
const liveMode = document.documentElement.dataset.runtime === 'live';
let deviceName = liveMode ? 'AirPods' : "AirPods von Mo";
let liveDetail = 'Die Verbindung wird geprüft …';
let commandDetail = '';
let commandBusy = false;
let liveRendered = false;
let liveModelNumber: string | null = null;
let batteryScan: Extract<HostToMain, { type: 'batteryScan' }> = {
  type: 'batteryScan', status: 'idle', samples: [],
};
let liveBanner!: HTMLDivElement;
let appearance: "light" | "dark" | "auto" = "dark";
let motion = true;
let mediaVolume = 45;
let stemSide = "Links";
let updates: (() => void)[] = [];
let product: ProductView | null = null;
let popupProduct: ProductView | null = null;
let content!: HTMLElement;
let title!: HTMLHeadingElement;
let back!: HTMLButtonElement;
let status!: HTMLElement;
let sidebarName!: HTMLElement;
let themeSelect!: HTMLSelectElement;
let announcements!: HTMLDivElement;
let dialog!: HTMLDialogElement;
const navigation = new Map<Page, HTMLButtonElement>();
const connected = (): boolean => device?.conn === "connected";
const canControl = (capability?: Capability): boolean => connected() && (!liveMode ||
  (!!state?.ready && !state.checking && !commandBusy && (!capability || state.caps.includes(capability))));
const titles: Record<Page, string> = {
  main: "AirPods",
  audio: "Audio & Routing",
  controls: "Steuerungen & Gesten",
  accessibility: "Bedienungshilfen",
  battery: "Batterie",
  appearance: "Darstellung",
  stem: "Drücken und halten",
};
const refresh = (): void => {
  title.textContent =
    page === "main" ? deviceName : page === "stem" ? stemSide : titles[page];
  sidebarName.textContent = deviceName;
  status.textContent = liveMode ? (connected() ? 'Steuerverbindung aktiv' : device ? 'In Windows gekoppelt' : 'Nicht verbunden') : connected()
    ? "Verbunden · Vorschau"
    : "Nicht verbunden · Vorschau";
  status.classList.toggle("offline", !connected());
  liveBanner.hidden = !liveMode;
  liveBanner.textContent = commandDetail || liveDetail;
  back.hidden = page === "main";
  for (const [id, button] of navigation)
    button.setAttribute("aria-current", id === page ? "page" : "false");
  for (const update of updates) update();
};
const go = (next: Page): void => {
  page = next;
  render();
};
const group = (...rows: HTMLElement[]): HTMLElement => {
  const el = document.createElement("div");
  el.className = "apple-group";
  el.append(...rows);
  return el;
};
const heading = (text: string): HTMLElement => {
  const el = document.createElement("h2");
  el.className = "apple-section-title";
  el.textContent = text;
  return el;
};
const footnote = (text: string): HTMLElement => {
  const el = document.createElement("p");
  el.className = "apple-note";
  el.textContent = text;
  return el;
};
const speaker = (): SVGSVGElement =>
  (
    <svg class="wp-icon apple-speaker" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 9h4l5-4v14l-5-4H3Z" />
      <path d="M15 8c2 2 2 6 0 8M18 5c4 4 4 10 0 14" />
    </svg>
  ) as SVGSVGElement;
const row = (label: string, value: string): HTMLElement =>
  (
    <div class="apple-row">
      <span>{label}</span>
      <span class="apple-value">{value}</span>
    </div>
  ) as HTMLElement;
const link = (
  label: string,
  action: () => void,
  value = "",
  color = "",
  supported = true,
): HTMLButtonElement => {
  const icon =
    color === "pink"
      ? speaker()
      : Icon({
          name:
            color === "green" ? "bolt" : color === "blue" ? "info" : "press",
        });
  const button = (
    <button class="apple-row apple-link" type="button" onclick={action}>
      <span class={color ? `apple-row-icon ${color}` : "apple-no-icon"}>
        {icon}
      </span>
      <span class="apple-label">{label}</span>
      <span class="apple-value">{value}</span>
      <Icon name="chevron-right" />
    </button>
  ) as HTMLButtonElement;
  button.disabled = !supported;
  if (!supported) button.title = "Unter Windows noch nicht verfügbar";
  return button;
};
const toggle = (label: string, name: ToggleName): HTMLElement => {
  let button!: HTMLButtonElement;
  const el = (
    <div class="apple-row">
      <span class="apple-label">{label}</span>
      <button
        class="apple-switch"
        type="button"
        role="switch"
        aria-label={label}
        ref={button}
        onclick={() => {
          post({ type: "setToggle", name, value: !(state?.[name] ?? false) });
        }}
      >
        <span />
      </button>
    </div>
  ) as HTMLElement;
  updates.push(() => {
    button.setAttribute("aria-checked", String(state?.[name] ?? false));
    button.disabled = !canControl(name as Capability);
  });
  return el;
};
const select = (
  label: string,
  options: [string, string][],
  current: () => string,
  change: (value: string) => void,
): HTMLElement => {
  let input!: HTMLSelectElement;
  const el = (
    <label class="apple-row">
      <span class="apple-label">{label}</span>
      <select
        aria-label={label}
        ref={input}
        onchange={() => {
          change(input.value);
        }}
      />
    </label>
  ) as HTMLElement;
  for (const [value, text] of options) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = text;
    input.append(option);
  }
  updates.push(() => {
    input.value = current();
    input.disabled = !canControl(label === 'Mikrofon' ? 'micSide' : label === 'Geschwindigkeit' ? 'pressSpeed' : 'holdDuration');
  });
  return el;
};
const noiseIcon = (mode: ListeningMode): SVGSVGElement => {
  const icon = (
    <svg
      class={`apple-noise-icon ${mode}`}
      viewBox="0 0 40 40"
      aria-hidden="true"
    >
      <circle class="head" cx="20" cy="15" r="5" />
      <path class="shoulders" d="M10 33c0-11 20-11 20 0Z" />
      <path class="arc inner" d="M12 23a12 12 0 1 1 16 0" />
      <path class="arc outer" d="M8 26a17 17 0 1 1 24 0" />
      <path
        class="spark"
        d="M31 2l1.5 4.5L37 8l-4.5 1.5L31 14l-1.5-4.5L25 8l4.5-1.5Z"
      />
    </svg>
  ) as SVGSVGElement;
  return icon;
};
const ring = (
  part: "left" | "right" | "case",
  compact = false,
): HTMLElement => {
  let arc!: SVGCircleElement;
  let value!: HTMLElement;
  let bolt!: HTMLElement;
  const label =
    part === "left" ? "Links" : part === "right" ? "Rechts" : "Ladecase";
  const el = (
    <div class={compact ? "apple-battery compact" : "apple-battery"}>
      <div class="apple-ring-wrap">
        <svg viewBox="0 0 40 40" aria-hidden="true">
          <circle class="apple-ring-track" cx="20" cy="20" r="16" />
          <circle class="apple-ring-fill" cx="20" cy="20" r="16" ref={arc} />
        </svg>
        <span class="apple-bolt" ref={bolt}>
          <Icon name="bolt" />
        </span>
      </div>
      <div class="apple-battery-value">
        <span class="apple-part">
          {part === "left" ? "L" : part === "right" ? "R" : "▰"}
        </span>
        <span ref={value} />
      </div>
      <span class="apple-battery-label">{label}</span>
    </div>
  ) as HTMLElement;
  updates.push(() => {
    const level = connected() ? state?.battery[part] : null;
    const pct = level?.pct ?? 0;
    arc.setAttribute("stroke-dasharray", `${pct * 1.0053} 100.53`);
    el.classList.toggle("low", pct < 20);
    bolt.hidden = !level?.charging;
    value.textContent = level ? `${pct} %` : "—";
    el.setAttribute(
      "aria-label",
      `${label}: ${level ? `${pct} Prozent${level.charging ? ", wird geladen" : ""}` : "nicht verbunden"}`,
    );
  });
  return el;
};
const volume = (tone = false): HTMLElement => {
  let input!: HTMLInputElement;
  let output!: HTMLOutputElement;
  const el = (
    <label class="apple-volume">
      {speaker()}
      <input
        type="range"
        min="0"
        max="100"
        aria-label={tone ? "Tonlautstärke" : "Lautstärke"}
        ref={input}
        oninput={() => {
          const value = Number(input.value);
          if (tone) {
            if (liveMode) output.value = `${value} %`;
            else post({ type: 'setToneVolume', value });
          } else {
            mediaVolume = value;
            refresh();
          }
        }}
        onchange={() => { if (tone && liveMode) post({type:'setToneVolume', value:Number(input.value)}); }}
      />
      <output ref={output} />
    </label>
  ) as HTMLElement;
  updates.push(() => {
    const value = tone ? (state?.toneVolume ?? 50) : mediaVolume;
    input.value = String(value);
    input.disabled = tone ? !canControl('toneVolume') : liveMode || !connected();
    output.value = liveMode && (!tone || state?.toneVolume == null) ? '—' : `${value} %`;
  });
  return el;
};
const closeDialog = (): void => {
  dialog.close();
};
const showConnection = (): void => {
  popupProduct?.dispose();
  popupProduct = createProduct();
  popupProduct.setMotion(motion);
  let popupBatteries!: HTMLDivElement;
  const body = (
    <div class="apple-connection">
      <button
        type="button"
        class="apple-dialog-close"
        aria-label="Schließen"
        onclick={closeDialog}
      >
        <Icon name="close" />
      </button>
      <h2>{deviceName}</h2>
      {popupProduct.el}
      <div class="apple-popup-batteries" ref={popupBatteries} />
      <p class="apple-note">{liveMode ? 'Batteriestand der verbundenen AirPods' : 'Vorschau · Beispieldaten'}</p>
    </div>
  );
  // Popup battery subscriptions live only while it is open.
  const start = updates.length;
  popupBatteries.append(
    ring("left", true),
    ring("right", true),
    ring("case", true),
  );
  dialog.replaceChildren(body);
  dialog.showModal();
  refresh();
  dialog.addEventListener(
    "close",
    () => {
      popupProduct?.dispose();
      popupProduct = null;
      updates.splice(start);
    },
    { once: true },
  );
};
const rename = (): void => {
  let nameInput!: HTMLInputElement;
  const form = (
    <form
      class="apple-name-form"
      onsubmit={(event) => {
        event.preventDefault();
        const next = nameInput.value.trim();
        if (next) {
          deviceName = next.slice(0, 60);
          refresh();
          closeDialog();
        }
      }}
    >
      <h2>Name</h2>
      <input aria-label="Name der AirPods" ref={nameInput} />
      <div>
        <button type="button" class="apple-secondary" onclick={closeDialog}>
          Abbrechen
        </button>
        <button type="submit" class="apple-primary">
          Fertig
        </button>
      </div>
    </form>
  );
  nameInput.value = deviceName;
  nameInput.maxLength = 60;
  dialog.replaceChildren(form);
  dialog.showModal();
  nameInput.focus();
};
const main = (): HTMLElement => {
  product = createProduct();
  product.setMotion(motion);
  const checkConnection = liveMode ? link("Steuerverbindung prüfen", () => {
    if (device) post({type: 'checkAapConnection', id: device.id});
  }, "", "blue") : null;
  if (checkConnection) {
    updates.push(() => { checkConnection.disabled = !device || connected() || commandBusy; });
  }
  const choices: { id: ListeningMode; label: string }[] = [
    { id: "off", label: "Aus" },
    { id: "transparency", label: "Transparenz" },
    { id: "adaptive", label: "Adaptiv" },
    { id: "noiseCancellation", label: "Geräuschunterdrückung" },
  ];
  let bar!: HTMLDivElement;
  let labels!: HTMLDivElement;
  const el = (
    <div class="apple-page apple-overview">
      <section class="apple-device" aria-label="AirPods und Batteriestand">
        {product.el}
        <div class="apple-batteries">
          {ring("left")}
          {ring("right")}
          {ring("case")}
        </div>
      </section>
      {group(link("Name", rename, deviceName, '', !liveMode))}
      <section class="apple-noise">
        <h2 class="apple-section-title">Hörmodus</h2>
        <div
          class="apple-mode-bar"
          role="group"
          aria-label="Hörmodus"
          ref={bar}
        />
        <div class="apple-mode-labels" aria-hidden="true" ref={labels} />
      </section>
      <section>
        {heading("Lautstärke")}
        {volume()}
        {footnote(liveMode ? 'Die Windows-Lautstärke wird in dieser ersten Geräteanbindung noch nicht verändert.' : 'Die Lautstärke wird in dieser Vorschau simuliert.')}
      </section>
      {group(
        link("Audio & Routing", () => go("audio"), "", "pink"),
        link("Steuerungen & Gesten", () => go("controls"), "", "gray"),
        link("Live-Übersetzung (Beta)", () => {}, "", "teal", false),
        link("Bedienungshilfen", () => go("accessibility"), "", "blue"),
      )}
      {group(
        link("Batterie", () => go("battery"), "", "green"),
        link("Wo ist?", () => {}, "", "green", false),
      )}
      <section>
        {heading("Info")}
        {group(
          row("Modellname", liveMode ? device?.model ?? '—' : 'AirPods 5 (kabellos laden)'),
          row("Modellnummer", liveMode ? liveModelNumber ?? '—' : '—'),
          row("Seriennummer", "—"),
          row("Version", "—"),
          ...(checkConnection ? [checkConnection] : []),
        )}
      </section>
      <button
        class="apple-disconnect"
        type="button"
        onclick={() => {
          if (liveMode) { post({type:'openBluetoothSettings'}); return; }
          if (device)
            post({
              type: connected() ? "disconnect" : "connect",
              id: device.id,
            });
        }}
      >
        {liveMode ? 'Bluetooth-Einstellungen öffnen' : connected() ? 'Verbindung trennen' : 'Verbinden'}
      </button>
      {footnote(
        liveMode ? 'Grau dargestellte Funktionen sind noch nicht verfügbar. Fehlende Gerätewerte werden als — angezeigt.' : 'Vorschau · Beispieldaten. Grau dargestellte Apple-Funktionen sind unter Windows noch nicht verfügbar.',
      )}
    </div>
  ) as HTMLElement;
  for (const choice of choices) {
    const button = (
      <button
        class="apple-mode"
        type="button"
        aria-label={choice.label}
        aria-pressed="false"
        onclick={() => {
          post({ type: "setListeningMode", mode: choice.id });
          announcements.textContent = `Hörmodus: ${choice.label}`;
        }}
      >
        {noiseIcon(choice.id)}
      </button>
    ) as HTMLButtonElement;
    bar.append(button);
    const label = document.createElement("span");
    label.textContent =
      choice.id === "noiseCancellation"
        ? "Geräuschunter-\ndrückung"
        : choice.label;
    labels.append(label);
    updates.push(() => {
      button.setAttribute(
        "aria-pressed",
        String(state?.listeningMode === choice.id),
      );
      button.disabled = !canControl(choice.id === 'adaptive' ? 'adaptive' : 'listeningMode');
    });
  }
  const disconnect = el.lastElementChild
    ?.previousElementSibling as HTMLButtonElement;
  updates.push(() => {
    disconnect.textContent = liveMode ? 'Bluetooth-Einstellungen öffnen' : connected() ? 'Verbindung trennen' : 'Verbinden';
  });
  return el;
};
const audio = (): HTMLElement =>
  (
    <div class="apple-page">
      <section>
        {group(toggle("Personalisierte Lautstärke", "personalizedVolume"))}
        {footnote(
          "Passt die Lautstärke von Medien entsprechend deiner Umgebung an.",
        )}
      </section>
      <section>
        {group(toggle("Konversationserkennung", "conversationAwareness"))}
        {footnote("Reduziert die Medienlautstärke, wenn du sprichst.")}
      </section>
      {group(link("Equalizer", () => {}, "", "", false))}
      <section>
        {group(toggle("Automatische Ohrerkennung", "earDetection"))}
        {footnote(
          "Pausiert die Wiedergabe, wenn du einen AirPod herausnimmst.",
        )}
      </section>
      <section>
        {heading("3D-Audio")}
        {group(link("Personalisiertes 3D-Audio", () => {}, "", "", false))}
        {footnote(
          "Personalisiertes 3D-Audio von Apple ist in dieser Windows-Vorschau nicht verfügbar.",
        )}
      </section>
      {group(
        select(
          "Mikrofon",
          [
            ["automatic", "Automatisch"],
            ["left", "Immer links"],
            ["right", "Immer rechts"],
          ],
          () => state?.micSide ?? "automatic",
          (value) => {
            if (value === "automatic" || value === "left" || value === "right")
              post({ type: "setMicSide", side: value });
          },
        ),
      )}
    </div>
  ) as HTMLElement;
const controls = (): HTMLElement =>
  (
    <div class="apple-page">
      <section>
        {heading("AirPod gedrückt halten")}
        {group(
          link(
            "Links",
            () => {
              stemSide = "Links";
              go("stem");
            },
            "Hörmodus",
          ),
          link(
            "Rechts",
            () => {
              stemSide = "Rechts";
              go("stem");
            },
            "Hörmodus",
          ),
        )}
        {footnote("Die Modusauswahl gilt in der Vorschau für beide AirPods.")}
      </section>
      <section>
        {heading("Anrufsteuerung")}
        {group(
          row("Anruf annehmen", "Einmal drücken"),
          link("Ton aus & Ton ein", () => {}, "Zweimal drücken", "", false),
          link("Anruf beenden", () => {}, "Einmal drücken", "", false),
        )}
      </section>
      {group(link("Kopfgesten", () => {}, "Aus", "", false))}
      <section>
        {group(link("Kamerafernbedienung", () => {}, "Aus", "", false))}
        {footnote(
          "Kopfgesten und Kamerafernbedienung sind unter Windows noch nicht verfügbar.",
        )}
      </section>
    </div>
  ) as HTMLElement;
const accessibility = (): HTMLElement =>
  (
    <div class="apple-page">
      <section>
        {heading("Drückgeschwindigkeit")}
        {group(
          select(
            "Geschwindigkeit",
            [
              ["default", "Standard"],
              ["slower", "Langsamer"],
              ["slowest", "Am langsamsten"],
            ],
            () => state?.pressSpeed ?? "default",
            (value) => {
              if (
                value === "default" ||
                value === "slower" ||
                value === "slowest"
              )
                post({ type: "setPressSpeed", value });
            },
          ),
        )}
      </section>
      <section>
        {heading("Dauer des Gedrückthaltens")}
        {group(
          select(
            "Dauer",
            [
              ["default", "Standard"],
              ["shorter", "Kürzer"],
              ["shortest", "Am kürzesten"],
            ],
            () => state?.holdDuration ?? "default",
            (value) => {
              if (
                value === "default" ||
                value === "shorter" ||
                value === "shortest"
              )
                post({ type: "setHoldDuration", value });
            },
          ),
        )}
      </section>
      {group(toggle("Geräuschunterdrückung mit einem AirPod", "oneBudAnc"))}
      <section>
        {heading("Tonlautstärke")}
        {group(volume(true))}
        {footnote("Lautstärke der Hinweistöne deiner AirPods.")}
      </section>
    </div>
  ) as HTMLElement;
const stem = (): HTMLElement => {
  const el = document.createElement("div");
  el.className = "apple-page";
  el.append(heading("Hörmodi zum Wechseln auswählen"));
  const modes: { id: ListeningMode; label: string }[] = [
    { id: "off", label: "Aus" },
    { id: "transparency", label: "Transparenz" },
    { id: "adaptive", label: "Adaptiv" },
    { id: "noiseCancellation", label: "Geräuschunterdrückung" },
  ];
  const rows = modes.map((mode) => {
    let check!: HTMLElement;
    const button = (
      <button
        type="button"
        class="apple-row apple-check-row"
        aria-pressed="false"
        onclick={() => {
          if (!device) return;
          const next = device.stemModes.includes(mode.id)
            ? device.stemModes.filter((item) => item !== mode.id)
            : [...device.stemModes, mode.id];
          if (next.length < 2) {
            announcements.textContent = "Wähle mindestens zwei Hörmodi aus.";
            return;
          }
          post({ type: "setStemModes", id: device.id, modes: next });
        }}
      >
        <span>{mode.label}</span>
        <span class="apple-check" ref={check}>
          ✓
        </span>
      </button>
    ) as HTMLButtonElement;
    updates.push(() => {
      const on = device?.stemModes.includes(mode.id) ?? false;
      check.hidden = !on;
      button.setAttribute("aria-pressed", String(on));
      button.disabled = !canControl('listeningMode');
    });
    return button;
  });
  el.append(
    group(...rows),
    footnote(
      "Wähle mindestens zwei Hörmodi. Drücken und Halten wechselt zwischen diesen Modi.",
    ),
  );
  return el;
};
const batteryDiagnosis = (): HTMLElement => {
  const action = document.createElement('button');
  action.type = 'button';
  action.className = 'apple-row apple-link';
  action.onclick = () => post({ type: batteryScan.status === 'running' ? 'stopBatteryScan' : 'startBatteryScan' });
  const scanStatus = footnote('');
  scanStatus.setAttribute('role', 'status');
  const readings = document.createElement('div');
  const timeFormat = new Intl.DateTimeFormat('de-DE', { timeStyle: 'medium' });
  let lastSamples = '';
  const formatLevel = (battery: Battery): string =>
    battery ? `ca. ${battery.pct} %${battery.charging ? ' · lädt' : ''}` : 'Unbekannt';
  updates.push(() => {
    action.textContent = batteryScan.status === 'running' ? 'Empfang beenden' : '30 Sekunden empfangen';
    const text = batteryScan.status === 'running'
      ? 'Empfang läuft. Öffne das Ladecase oder nimm einen Hörer heraus.'
      : batteryScan.status === 'error'
        ? 'Der Bluetooth-Empfang ist fehlgeschlagen oder wurde von Windows beendet.'
        : batteryScan.status === 'finished'
          ? batteryScan.samples.length
            ? 'Empfang beendet. Die Uhrzeit zeigt, wann der jeweilige Wert empfangen wurde.'
            : 'Keine passenden Funkmeldungen empfangen.'
          : '';
    if (scanStatus.textContent !== text) scanStatus.textContent = text;

    const currentSamples = JSON.stringify(batteryScan.samples);
    if (lastSamples === currentSamples) return;
    lastSamples = currentSamples;
    readings.replaceChildren(...batteryScan.samples.map((sample) =>
      group(
        row(`Funkquelle ${sample.sender} · ${sample.model}`, timeFormat.format(new Date(sample.receivedAt))),
        row('Links', formatLevel(sample.battery.left)),
        row('Rechts', formatLevel(sample.battery.right)),
        row('Ladecase', formatLevel(sample.battery.case)),
      ),
    ));
  });
  const section = document.createElement('section');
  section.append(
    heading('Akku-Diagnose'),
    group(action),
    footnote('Bluetooth-Funkmeldungen von AirPods 5 liefern grobe Akkustufen. Die Funkquellen sind keinem gekoppelten Paar zugeordnet.'),
    scanStatus,
    readings,
  );
  return section;
};

const batteryPage = (): HTMLElement =>
  (
    <div class="apple-page">
      <section class="apple-battery-card">
        <div class="apple-batteries">
          {ring("left")}
          {ring("right")}
          {ring("case")}
        </div>
      </section>
      {footnote(liveMode ? 'Batteriewerte werden von den AirPods gemeldet. Das Ladecase meldet sich nicht ständig.' : 'Die angezeigten Batteriestände sind Beispieldaten.')}
      {liveMode ? batteryDiagnosis() : null}
    </div>
  ) as HTMLElement;
const appearancePage = (): HTMLElement => {
  let choice!: HTMLSelectElement;
  let animateButton!: HTMLButtonElement;
  const el = (
    <div class="apple-page">
      {group(
        (
          <label class="apple-row">
            <span>Erscheinungsbild</span>
            <select
              aria-label="Erscheinungsbild"
              ref={choice}
              onchange={() => {
                appearance = choice.value as typeof appearance;
                applyTheme();
                refresh();
              }}
            >
              <option value="auto">Automatisch</option>
              <option value="light">Hell</option>
              <option value="dark">Dunkel</option>
            </select>
          </label>
        ) as HTMLElement,
        (
          <div class="apple-row">
            <span>3D-Animation</span>
            <button
              class="apple-switch"
              type="button"
              role="switch"
              aria-label="3D-Animation"
              ref={animateButton}
              onclick={() => {
                motion = !motion;
                refresh();
              }}
            >
              <span />
            </button>
          </div>
        ) as HTMLElement,
      )}
      {footnote(
        "Die 3D-Darstellung lässt sich mit der Maus oder den Pfeiltasten drehen. Bei reduzierten Bewegungen im System wird sie nicht automatisch animiert.",
      )}
    </div>
  ) as HTMLElement;
  const credit = footnote('3D-Modell „AirPods 4“ von Falah3D · CC BY 4.0. ');
  const source = document.createElement('a');
  source.href = 'https://sketchfab.com/3d-models/airpods-4-e44730974131402eb496352cab19c82e';
  source.target = '_blank';
  source.rel = 'noopener noreferrer';
  source.textContent = 'Modell und Urheber';
  const license = document.createElement('a');
  license.href = 'THIRD-PARTY-NOTICES.txt';
  license.target = '_blank';
  license.rel = 'noopener noreferrer';
  license.textContent = 'Lizenzhinweise';
  credit.append(source, ' · ', license);
  el.append(credit);
  updates.push(() => {
    choice.value = appearance;
    animateButton.setAttribute("aria-checked", String(motion));
  });
  return el;
};
const applyTheme = (): void => {
  const dark =
    appearance === "dark" ||
    (appearance === "auto" &&
      matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.appleTheme = dark ? "dark" : "light";
  themeSelect.value = appearance;
};
const render = (): void => {
  product?.dispose();
  product = null;
  updates = [];
  content.replaceChildren(
    page === "main"
      ? main()
      : page === "audio"
        ? audio()
        : page === "controls"
          ? controls()
          : page === "accessibility"
            ? accessibility()
            : page === "battery"
              ? batteryPage()
              : page === "stem"
                ? stem()
                : appearancePage(),
  );
  content.scrollTop = 0;
  refresh();
};
let nav!: HTMLElement;
const shell = (
  <div class="apple-window">
    <aside class="apple-sidebar">
      <div class="apple-sidebar-title">Einstellungen</div>
      <div class="apple-sidebar-device">
        <Glyph name="pair" />
        <div>
          <strong ref={sidebarName} />
          <span ref={status} />
        </div>
      </div>
      <nav aria-label="AirPods-Einstellungen" ref={nav} />
      <div class="apple-sidebar-footer">{liveMode ? 'AirPods für Windows' : 'Vorschau · Keine Geräteverbindung'}</div>
    </aside>
    <div class="apple-detail">
      <header class="apple-toolbar">
        <div class="apple-toolbar-title">
          <button
            class="apple-back"
            type="button"
            aria-label="Zurück"
            ref={back}
            onclick={() => go(page === "stem" ? "controls" : "main")}
          >
            <Icon name="chevron-left" />
          </button>
          <h1 ref={title} />
        </div>
        <div class="apple-toolbar-actions">
          <select
            aria-label="Erscheinungsbild"
            ref={themeSelect}
            onchange={() => {
              appearance = themeSelect.value as typeof appearance;
              applyTheme();
              refresh();
            }}
          >
            <option value="auto">Automatisch</option>
            <option value="light">Hell</option>
            <option value="dark">Dunkel</option>
          </select>
          <button
            class="apple-popup-button"
            type="button"
            aria-label="Verbindungsfenster anzeigen"
            onclick={showConnection}
          >
            <Glyph name="pair" />
          </button>
        </div>
      </header>
      <div class="apple-live-status" role="status" ref={liveBanner} hidden />
      <main class="apple-content" ref={content} />
    </div>
    <div
      class="apple-sr"
      role="status"
      aria-live="polite"
      ref={announcements}
    />
    <dialog
      class="apple-dialog"
      ref={dialog}
      onclick={(event) => {
        if (event.target === dialog) closeDialog();
      }}
    />
  </div>
);
const items: {
  id: Page;
  label: string;
  icon: "pair" | "tone" | "press" | "info" | "bolt" | "pc";
}[] = [
  { id: "main", label: "AirPods", icon: "pair" },
  { id: "audio", label: "Audio & Routing", icon: "tone" },
  { id: "controls", label: "Steuerungen & Gesten", icon: "press" },
  { id: "accessibility", label: "Bedienungshilfen", icon: "info" },
  { id: "battery", label: "Batterie", icon: "bolt" },
  { id: "appearance", label: "Darstellung", icon: "pc" },
];
for (const item of items) {
  const icon =
    item.icon === "pair" ? Glyph({ name: "pair" }) : Icon({ name: item.icon });
  const button = (
    <button class="apple-nav" type="button" onclick={() => go(item.id)}>
      {icon}
      <span>{item.label}</span>
    </button>
  ) as HTMLButtonElement;
  navigation.set(item.id, button);
  nav.append(button);
}
document.body.append(shell);
applyTheme();
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
  if (appearance === "auto") applyTheme();
});
listen<HostToMain>((message) => {
  switch (message.type) {
    case 'liveSnapshot': {
      const previous = `${device?.id}/${device?.model}/${liveModelNumber}`;
      device = message.devices.find(item => item.id === message.selected) ?? message.devices[0] ?? null;
      state = message.state;
      liveModelNumber = message.modelNumber;
      liveDetail = message.detail;
      deviceName = device?.name ?? 'AirPods';
      if (!liveRendered || previous !== `${device?.id}/${device?.model}/${liveModelNumber}`) { liveRendered = true; render(); return; }
      break;
    }
    case 'batteryScan':
      batteryScan = message;
      break;
    case 'commandStatus':
      commandBusy = message.status === 'pending';
      commandDetail = message.detail;
      announcements.textContent = message.detail;
      liveBanner.classList.toggle('is-error', message.status === 'failed');
      break;
    case "init":
      device = message.devices[0] ?? null;
      state = message.state;
      render();
      return;
    case "devices":
      device = message.devices[0] ?? null;
      break;
    case "state":
      state = message.state;
      break;
    case "settings":
      if (state) Object.assign(state, message.settings);
      break;
    case "listeningMode":
      if (state) state.listeningMode = message.listeningMode;
      break;
    default:
      break;
  }
  refresh();
});
post({ type: "ready", page: "main" });
