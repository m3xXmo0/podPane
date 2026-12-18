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
import { changeLanguage, language, languagePreference, tr } from "./language";
import { createProduct, type ProductView } from "./product";
import { estimate, linkOf, linkText, lockReason, scanButtonText, scanText } from "../live/status";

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
let deviceName = liveMode ? "AirPods" : "AirPods (Demo)";
let liveDetail = tr("Die Verbindung wird geprüft …", "Checking the connection …");
let commandDetail = '';
let commandBusy = false;
let liveRendered = false;
let liveModelNumber: string | null = null;
let aapDriver = false;
let batteryScan: Extract<HostToMain, { type: 'batteryScan' }> = {
  type: 'batteryScan', status: 'idle', samples: [],
};
let liveBanner!: HTMLDivElement;
const themeKey = "podpane.theme";
const savedTheme = localStorage.getItem(themeKey);
let appearance: "light" | "dark" | "auto" =
  savedTheme === "light" || savedTheme === "dark" || savedTheme === "auto" ? savedTheme : liveMode ? "auto" : "dark";
let motion = true;
let mediaVolume = 45;
let stemSide = tr("Links", "Left");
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
  controls: tr("Steuerungen & Gesten", "Controls & Gestures"),
  accessibility: tr("Bedienungshilfen", "Accessibility"),
  battery: tr("Batterie", "Battery"),
  appearance: tr("Darstellung", "Appearance"),
  stem: tr("Drücken und halten", "Press and Hold"),
};
const refresh = (): void => {
  title.textContent =
    page === "main" ? deviceName : page === "stem" ? stemSide : titles[page];
  sidebarName.textContent = deviceName;
  const link = linkOf(device);
  status.textContent = liveMode ? linkText(link) : connected()
    ? tr("Verbunden · Vorschau", "Connected · Preview")
    : tr("Nicht verbunden · Vorschau", "Not connected · Preview");
  status.classList.toggle("offline", liveMode ? link === "none" || link === "paired" : !connected());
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
  if (!supported) button.title = tr("Unter Windows noch nicht verfügbar", "Not yet available on Windows");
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
  capability: Capability,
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
    input.disabled = !canControl(capability);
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
    part === "left" ? tr("Links", "Left") : part === "right" ? tr("Rechts", "Right") : tr("Ladecase", "Charging Case");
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
    // Without AAP the live window shows the passive scan's approximate value, marked as such.
    const approximate = liveMode && !connected();
    const level = approximate ? estimate(device, batteryScan)?.battery[part] : connected() ? state?.battery[part] : null;
    const pct = level?.pct ?? 0;
    arc.setAttribute("stroke-dasharray", `${pct * 1.0053} 100.53`);
    el.classList.toggle("low", pct < 20);
    bolt.hidden = !level?.charging;
    value.textContent = level ? `${approximate ? tr("ca. ", "≈ ") : ""}${pct} %` : "—";
    el.setAttribute(
      "aria-label",
      `${label}: ${level ? `${approximate ? tr("ungefähr ", "approximately ") : ""}${pct} ${tr("Prozent", "percent")}${level.charging ? tr(", wird geladen", ", charging") : ""}` : tr("unbekannt", "unknown")}`,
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
        aria-label={tone ? tr("Tonlautstärke", "Tone Volume") : tr("Lautstärke", "Volume")}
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
        aria-label={tr("Schließen", "Close")}
        onclick={closeDialog}
      >
        <Icon name="close" />
      </button>
      <h2>{deviceName}</h2>
      {popupProduct.el}
      <div class="apple-popup-batteries" ref={popupBatteries} />
      <p class="apple-note">{liveMode ? tr("Batteriestand der verbundenen AirPods", "Battery levels of connected AirPods") : tr("Vorschau · Beispieldaten", "Preview · Sample data")}</p>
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
      <input aria-label={tr("Name der AirPods", "AirPods name")} ref={nameInput} />
      <div>
        <button type="button" class="apple-secondary" onclick={closeDialog}>
          {tr("Abbrechen", "Cancel")}
        </button>
        <button type="submit" class="apple-primary">
          {tr("Fertig", "Done")}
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
  const checkConnection = liveMode ? link(tr("Steuerverbindung prüfen", "Check control connection"), () => {
    if (device) post({type: 'checkAapConnection', id: device.id});
  }, "", "blue") : null;
  if (checkConnection) {
    updates.push(() => {
      checkConnection.disabled = !device || connected() || commandBusy || !aapDriver;
      checkConnection.title = aapDriver ? "" : tr("Der NTPodsAAP-Profiltreiber ist auf diesem PC nicht installiert.", "The NTPodsAAP profile driver is not installed on this PC.");
    });
  }
  const choices: { id: ListeningMode; label: string }[] = [
    { id: "off", label: tr("Aus", "Off") },
    { id: "transparency", label: tr("Transparenz", "Transparency") },
    { id: "adaptive", label: tr("Adaptiv", "Adaptive") },
    { id: "noiseCancellation", label: tr("Geräuschunterdrückung", "Noise Cancellation") },
  ];
  let bar!: HTMLDivElement;
  let labels!: HTMLDivElement;
  const modeLock = footnote("");
  modeLock.classList.add("apple-lock");
  updates.push(() => {
    const reason = liveMode ? lockReason(device, state, aapDriver) : null;
    modeLock.hidden = !reason;
    modeLock.textContent = reason ?? "";
  });
  const liveBattery = liveMode ? batteryEstimate() : null;
  const el = (
    <div class="apple-page apple-overview">
      <section class="apple-device" aria-label={tr("AirPods und Batteriestand", "AirPods and battery levels")}>
        {product.el}
        <div class="apple-batteries">
          {ring("left")}
          {ring("right")}
          {ring("case")}
        </div>
      </section>
      {liveBattery}
      {group(link("Name", rename, deviceName, '', !liveMode))}
      <section class="apple-noise">
        <h2 class="apple-section-title">{tr("Hörmodus", "Listening Mode")}</h2>
        <div
          class="apple-mode-bar"
          role="group"
          aria-label={tr("Hörmodus", "Listening Mode")}
          ref={bar}
        />
        <div class="apple-mode-labels" aria-hidden="true" ref={labels} />
        {modeLock}
      </section>
      <section>
        {heading(tr("Lautstärke", "Volume"))}
        {volume()}
        {footnote(liveMode ? tr("Die Windows-Lautstärke wird in dieser ersten Geräteanbindung noch nicht verändert.", "Windows volume control is not available in this version.") : tr("Die Lautstärke wird in dieser Vorschau simuliert.", "Volume is simulated in this preview."))}
      </section>
      {group(
        link("Audio & Routing", () => go("audio"), "", "pink"),
        link(tr("Steuerungen & Gesten", "Controls & Gestures"), () => go("controls"), "", "gray"),
        link(tr("Live-Übersetzung (Beta)", "Live Translation (Beta)"), () => {}, "", "teal", false),
        link(tr("Bedienungshilfen", "Accessibility"), () => go("accessibility"), "", "blue"),
      )}
      {group(
        link(tr("Batterie", "Battery"), () => go("battery"), "", "green"),
        link(tr("Wo ist?", "Find My"), () => {}, "", "green", false),
      )}
      <section>
        {heading(tr("Info", "About"))}
        {group(
          row(tr("Modellname", "Model Name"), liveMode ? device?.model ?? '—' : tr("AirPods 5 (kabellos laden)", "AirPods 5 (Wireless Charging Case)")),
          row(tr("Modellnummer", "Model Number"), liveMode ? liveModelNumber ?? '—' : '—'),
          row(tr("Seriennummer", "Serial Number"), "—"),
          row(tr("Version", "Version"), "—"),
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
        {liveMode ? tr("Bluetooth-Einstellungen öffnen", "Open Bluetooth Settings") : connected() ? tr("Verbindung trennen", "Disconnect") : tr("Verbinden", "Connect")}
      </button>
      {footnote(
        liveMode ? tr("Grau dargestellte Funktionen sind noch nicht verfügbar. Fehlende Gerätewerte werden als — angezeigt.", "Grayed-out features are unavailable. Missing device readings appear as a dash.") : tr("Vorschau · Beispieldaten. Grau dargestellte Apple-Funktionen sind unter Windows noch nicht verfügbar.", "Preview · Sample data. Grayed-out Apple features are not yet available on Windows."),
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
          announcements.textContent = `${tr("Hörmodus", "Listening Mode")}: ${choice.label}`;
        }}
      >
        {noiseIcon(choice.id)}
      </button>
    ) as HTMLButtonElement;
    bar.append(button);
    const label = document.createElement("span");
    label.textContent =
      choice.id === "noiseCancellation"
        ? tr("Geräuschunter-\ndrückung", "Noise\nCancellation")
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
    disconnect.textContent = liveMode ? tr("Bluetooth-Einstellungen öffnen", "Open Bluetooth Settings") : connected() ? tr("Verbindung trennen", "Disconnect") : tr("Verbinden", "Connect");
  });
  return el;
};
const audio = (): HTMLElement =>
  (
    <div class="apple-page">
      <section>
        {group(toggle(tr("Personalisierte Lautstärke", "Personalized Volume"), "personalizedVolume"))}
        {footnote(
          tr("Passt die Lautstärke von Medien entsprechend deiner Umgebung an.", "Adjusts media volume based on your surroundings."),
        )}
      </section>
      <section>
        {group(toggle(tr("Konversationserkennung", "Conversation Awareness"), "conversationAwareness"))}
        {footnote(tr("Reduziert die Medienlautstärke, wenn du sprichst.", "Lowers media volume when you start speaking."))}
      </section>
      {group(link("Equalizer", () => {}, "", "", false))}
      <section>
        {group(toggle(tr("Automatische Ohrerkennung", "Automatic Ear Detection"), "earDetection"))}
        {footnote(
          tr("Pausiert die Wiedergabe, wenn du einen AirPod herausnimmst.", "Pauses playback when you take out an AirPod."),
        )}
      </section>
      <section>
        {heading(tr("3D-Audio", "Spatial Audio"))}
        {group(link(tr("Personalisiertes 3D-Audio", "Personalized Spatial Audio"), () => {}, "", "", false))}
        {footnote(
          tr("Personalisiertes 3D-Audio von Apple ist in dieser Windows-Vorschau nicht verfügbar.", "Apple’s Personalized Spatial Audio is unavailable in this Windows preview."),
        )}
      </section>
      {group(
        select(
          tr("Mikrofon", "Microphone"),
          [
            ["automatic", tr("Automatisch", "Automatic")],
            ["left", tr("Immer links", "Always Left")],
            ["right", tr("Immer rechts", "Always Right")],
          ],
          () => state?.micSide ?? "automatic",
            "micSide",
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
        {heading(tr("AirPod gedrückt halten", "Press and Hold AirPods"))}
        {group(
          link(
            tr("Links", "Left"),
            () => {
              stemSide = tr("Links", "Left");
              go("stem");
            },
            tr("Hörmodus", "Listening Mode"),
          ),
          link(
            tr("Rechts", "Right"),
            () => {
              stemSide = tr("Rechts", "Right");
              go("stem");
            },
            tr("Hörmodus", "Listening Mode"),
          ),
        )}
        {footnote(tr("Die Modusauswahl gilt in der Vorschau für beide AirPods.", "Mode selection applies to both AirPods in the preview."))}
      </section>
      <section>
        {heading(tr("Anrufsteuerung", "Call Controls"))}
        {group(
          row(tr("Anruf annehmen", "Answer Call"), tr("Einmal drücken", "Press Once")),
          link(tr("Ton aus & Ton ein", "Mute & Unmute"), () => {}, tr("Zweimal drücken", "Press Twice"), "", false),
          link(tr("Anruf beenden", "End Call"), () => {}, tr("Einmal drücken", "Press Once"), "", false),
        )}
      </section>
      {group(link(tr("Kopfgesten", "Head Gestures"), () => {}, tr("Aus", "Off"), "", false))}
      <section>
        {group(link(tr("Kamerafernbedienung", "Camera Remote"), () => {}, tr("Aus", "Off"), "", false))}
        {footnote(
          tr("Kopfgesten und Kamerafernbedienung sind unter Windows noch nicht verfügbar.", "Head Gestures and Camera Remote are not yet available on Windows."),
        )}
      </section>
    </div>
  ) as HTMLElement;
const accessibility = (): HTMLElement =>
  (
    <div class="apple-page">
      <section>
        {heading(tr("Drückgeschwindigkeit", "Press Speed"))}
        {group(
          select(
            tr("Geschwindigkeit", "Speed"),
            [
              ["default", tr("Standard", "Default")],
              ["slower", tr("Langsamer", "Slower")],
              ["slowest", tr("Am langsamsten", "Slowest")],
            ],
            () => state?.pressSpeed ?? "default",
            "pressSpeed",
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
        {heading(tr("Dauer des Gedrückthaltens", "Press and Hold Duration"))}
        {group(
          select(
            tr("Dauer", "Duration"),
            [
              ["default", tr("Standard", "Default")],
              ["shorter", tr("Kürzer", "Shorter")],
              ["shortest", tr("Am kürzesten", "Shortest")],
            ],
            () => state?.holdDuration ?? "default",
            "holdDuration",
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
      {group(toggle(tr("Geräuschunterdrückung mit einem AirPod", "Noise Cancellation with One AirPod"), "oneBudAnc"))}
      <section>
        {heading(tr("Tonlautstärke", "Tone Volume"))}
        {group(volume(true))}
        {footnote(tr("Lautstärke der Hinweistöne deiner AirPods.", "Adjusts the volume of AirPods alerts."))}
      </section>
    </div>
  ) as HTMLElement;
const stem = (): HTMLElement => {
  const el = document.createElement("div");
  el.className = "apple-page";
  el.append(heading(tr("Hörmodi zum Wechseln auswählen", "Choose Listening Modes")));
  const modes: { id: ListeningMode; label: string }[] = [
    { id: "off", label: tr("Aus", "Off") },
    { id: "transparency", label: tr("Transparenz", "Transparency") },
    { id: "adaptive", label: tr("Adaptiv", "Adaptive") },
    { id: "noiseCancellation", label: tr("Geräuschunterdrückung", "Noise Cancellation") },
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
            announcements.textContent = tr("Wähle mindestens zwei Hörmodi aus.", "Choose at least two listening modes.");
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
      tr("Wähle mindestens zwei Hörmodi. Drücken und Halten wechselt zwischen diesen Modi.", "Choose at least two listening modes. Press and hold to cycle through them."),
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
  const timeFormat = new Intl.DateTimeFormat(language, { timeStyle: 'medium' });
  let lastSamples = '';
  const formatLevel = (battery: Battery): string =>
    battery ? `${tr("ca.", "approx.")} ${battery.pct} %${battery.charging ? tr(" · lädt", " · charging") : ''}` : tr("Unbekannt", "Unknown");
  updates.push(() => {
    action.textContent = batteryScan.status === 'running' ? tr("Empfang beenden", "Stop Scan") : tr("30 Sekunden empfangen", "Scan for 30 Seconds");
    const text = batteryScan.status === 'running'
      ? tr("Empfang läuft. Öffne das Ladecase oder nimm einen Hörer heraus.", "Scanning. Open the charging case or take out an AirPod.")
      : batteryScan.status === 'error'
        ? tr("Der Bluetooth-Empfang ist fehlgeschlagen oder wurde von Windows beendet.", "The Bluetooth scan failed or was stopped by Windows.")
        : batteryScan.status === 'finished'
          ? batteryScan.samples.length
            ? tr("Empfang beendet. Die Uhrzeit zeigt, wann der jeweilige Wert empfangen wurde.", "Scan complete. The times show when each reading was received.")
            : tr("Keine passenden Funkmeldungen empfangen.", "No matching Bluetooth broadcasts received.")
          : '';
    if (scanStatus.textContent !== text) scanStatus.textContent = text;

    const currentSamples = JSON.stringify(batteryScan.samples);
    if (lastSamples === currentSamples) return;
    lastSamples = currentSamples;
    readings.replaceChildren(...batteryScan.samples.map((sample) =>
      group(
        row(`${tr("Funkquelle", "Broadcast source")} ${sample.sender} · ${sample.model}`, timeFormat.format(new Date(sample.receivedAt))),
        row(tr("Links", "Left"), formatLevel(sample.battery.left)),
        row(tr("Rechts", "Right"), formatLevel(sample.battery.right)),
        row(tr("Ladecase", "Charging Case"), formatLevel(sample.battery.case)),
      ),
    ));
  });
  const section = document.createElement('section');
  section.append(
    heading(tr("Akku-Diagnose", "Battery Diagnostics")),
    group(action),
    footnote(tr("Bluetooth-Funkmeldungen von AirPods 5 liefern grobe Akkustufen. Die Funkquellen sind keinem gekoppelten Paar zugeordnet.", "AirPods 5 broadcasts provide approximate battery levels. Broadcast sources are not matched to paired devices.")),
    scanStatus,
    readings,
  );
  return section;
};

// Live main page: one button and one honest line under the rings.
const batteryEstimate = (): HTMLElement => {
  const action = document.createElement("button");
  action.type = "button";
  action.className = "apple-scan";
  action.onclick = () => post({ type: batteryScan.status === "running" ? "stopBatteryScan" : "startBatteryScan" });
  const note = footnote("");
  note.setAttribute("role", "status");
  updates.push(() => {
    action.textContent = scanButtonText(batteryScan);
    action.disabled = !device;
    const text = scanText(batteryScan, estimate(device, batteryScan));
    if (note.textContent !== text) note.textContent = text;
  });
  const section = document.createElement("section");
  section.className = "apple-estimate";
  section.append(action, note);
  return section;
};
const lockNote = (): HTMLElement => {
  const note = footnote("");
  note.classList.add("apple-lock");
  updates.push(() => {
    const reason = lockReason(device, state, aapDriver);
    note.hidden = !reason;
    note.textContent = reason ? `${reason} ${tr("Die Werte unten sind deshalb nicht änderbar.", "The settings below cannot be changed for now.")}` : "";
  });
  return note;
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
      {footnote(liveMode ? tr("Batteriewerte werden von den AirPods gemeldet. Das Ladecase meldet sich nicht ständig.", "Battery levels are reported by the AirPods. The case does not report continuously.") : tr("Die angezeigten Batteriestände sind Beispieldaten.", "The battery levels shown are sample data."))}
      {liveMode ? batteryDiagnosis() : null}
    </div>
  ) as HTMLElement;
const appearancePage = (): HTMLElement => {
  let languageChoice!: HTMLSelectElement;
  let choice!: HTMLSelectElement;
  let animateButton!: HTMLButtonElement;
  const el = (
    <div class="apple-page">
      {group((
        <label class="apple-row">
          <span>{tr("Sprache", "Language")}</span>
          <select
            aria-label={tr("Sprache", "Language")}
            ref={languageChoice}
            onchange={() => changeLanguage(languageChoice.value)}
          >
            <option value="system">{tr("Systemsprache", "System Language")}</option>
            <option value="de">Deutsch</option>
            <option value="en">English</option>
          </select>
        </label>
      ) as HTMLElement)}
      {group(
        (
          <label class="apple-row">
            <span>{tr("Erscheinungsbild", "Theme")}</span>
            <select
              aria-label={tr("Erscheinungsbild", "Theme")}
              ref={choice}
              onchange={() => {
                appearance = choice.value as typeof appearance;
                localStorage.setItem(themeKey, appearance);
                applyTheme();
                refresh();
              }}
            >
              <option value="auto">{tr("Automatisch", "Automatic")}</option>
              <option value="light">{tr("Hell", "Light")}</option>
              <option value="dark">{tr("Dunkel", "Dark")}</option>
            </select>
          </label>
        ) as HTMLElement,
        (
          <div class="apple-row">
            <span>{tr("3D-Animation", "3D Animation")}</span>
            <button
              class="apple-switch"
              type="button"
              role="switch"
              aria-label={tr("3D-Animation", "3D Animation")}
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
        tr("Die 3D-Darstellung lässt sich mit der Maus oder den Pfeiltasten drehen. Bei reduzierten Bewegungen im System wird sie nicht automatisch animiert.", "Use the mouse or arrow keys to rotate the 3D view. It will not rotate automatically if reduced motion is enabled."),
      )}
    </div>
  ) as HTMLElement;
  languageChoice.value = languagePreference;
  const credit = footnote(tr("3D-Modell „AirPods 4“ von Falah3D · CC BY 4.0. ", "“AirPods 4” 3D model by Falah3D · CC BY 4.0. "));
  const source = document.createElement('a');
  source.href = 'https://sketchfab.com/3d-models/airpods-4-e44730974131402eb496352cab19c82e';
  source.target = '_blank';
  source.rel = 'noopener noreferrer';
  source.textContent = tr("Modell und Urheber", "Model and Creator");
  const license = document.createElement('a');
  license.href = 'THIRD-PARTY-NOTICES.txt';
  license.target = '_blank';
  license.rel = 'noopener noreferrer';
  license.textContent = tr("Lizenzhinweise", "License Notices");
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
  const lockable = liveMode && (page === "audio" || page === "controls" || page === "accessibility" || page === "stem");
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
  if (lockable) content.firstElementChild?.prepend(lockNote());
  content.scrollTop = 0;
  refresh();
};
let nav!: HTMLElement;
const shell = (
  <div class="apple-window">
    <aside class="apple-sidebar">
      <div class="apple-sidebar-title">{tr("Einstellungen", "Settings")}</div>
      <div class="apple-sidebar-device">
        <Glyph name="pair" />
        <div>
          <strong ref={sidebarName} />
          <span ref={status} />
        </div>
      </div>
      <nav aria-label={tr("AirPods-Einstellungen", "AirPods Settings")} ref={nav} />
      <div class="apple-sidebar-footer">{liveMode ? tr("AirPods für Windows", "AirPods for Windows") : tr("Vorschau · Keine Geräteverbindung", "Preview · No Device Connected")}</div>
    </aside>
    <div class="apple-detail">
      <header class="apple-toolbar">
        <div class="apple-toolbar-title">
          <button
            class="apple-back"
            type="button"
            aria-label={tr("Zurück", "Back")}
            ref={back}
            onclick={() => go(page === "stem" ? "controls" : "main")}
          >
            <Icon name="chevron-left" />
          </button>
          <h1 ref={title} />
        </div>
        <div class="apple-toolbar-actions">
          <select
            aria-label={tr("Erscheinungsbild", "Theme")}
            ref={themeSelect}
            onchange={() => {
              appearance = themeSelect.value as typeof appearance;
              localStorage.setItem(themeKey, appearance);
              applyTheme();
              refresh();
            }}
          >
            <option value="auto">{tr("Automatisch", "Automatic")}</option>
            <option value="light">{tr("Hell", "Light")}</option>
            <option value="dark">{tr("Dunkel", "Dark")}</option>
          </select>
          <button
            class="apple-popup-button"
            type="button"
            aria-label={tr("Verbindungsfenster anzeigen", "Show Connection Window")}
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
  { id: "controls", label: tr("Steuerungen & Gesten", "Controls & Gestures"), icon: "press" },
  { id: "accessibility", label: tr("Bedienungshilfen", "Accessibility"), icon: "info" },
  { id: "battery", label: tr("Batterie", "Battery"), icon: "bolt" },
  { id: "appearance", label: tr("Darstellung", "Appearance"), icon: "pc" },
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
      aapDriver = message.aapDriver;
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
post({ type: "ready", page: "main", code: language });
