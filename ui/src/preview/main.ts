// This entry is bundled only with --preview. No native APIs or device access.
import german from "../../../src/WPods/locales/de-DE.json";
import english from "../../../src/WPods/locales/en-US.json";
import type { Device, HostToMain, MainToHost, State } from "../protocol";
import { language, tr } from "./language";

if (window.chrome?.webview) {
  throw new Error("The browser preview must not run inside the native host.");
}

const device: Device = {
  id: "preview-airpods",
  name: "AirPods (Demo)",
  model: tr("AirPods 5 (Beispieldaten)", "AirPods 5 (sample data)"),
  art: "airpods4",
  caps: [
    "listeningMode",
    "adaptive",
    "earDetection",
    "conversationAwareness",
    "oneBudAnc",
    "personalizedVolume",
    "allowOff",
    "micSide",
    "pressSpeed",
    "holdDuration",
    "toneVolume",
  ],
  conn: "connected",
  hasKeys: true,
  batteries: {
    left: { pct: 86, charging: false },
    right: { pct: 82, charging: false },
    case: { pct: 64, charging: true },
    headphone: null,
  },
  host: {
    disableHandsFree: false,
    lowLatency: false,
    lowLatencyMic: false,
    micMode: "standard",
    duckPercent: 30,
    hdVoice: false,
  },
  stemModes: ["noiseCancellation", "transparency", "adaptive"],
  saved: {
    listeningMode: "noiseCancellation",
    earDetection: true,
    conversationAwareness: false,
    personalizedVolume: false,
    oneBudAnc: false,
    allowOff: true,
    micSide: "automatic",
    pressSpeed: "default",
    holdDuration: "default",
    toneVolume: 50,
    hearingAidEnrolled: false,
    hearingAidEnabled: false,
    mediaAssistCalls: false,
    mediaAssistMedia: false,
  },
};
const state: State = {
  ...device.saved,
  battery: device.batteries!,
  ear: { left: "inEar", right: "inEar" },
  heartRate: "off",
  heartRateBpm: null,
  caps: device.caps,
  checking: false,
  ready: true,
};
const listeners: ((event: { data: unknown }) => void)[] = [];
const send = (data: HostToMain): void => {
  // Host messages are asynchronous, just like WebView messages.
  const snapshot = structuredClone(data);
  queueMicrotask(() => {
    for (const listener of listeners) listener({ data: snapshot });
  });
};
const status = document.createElement("div");
status.className = "preview-status";
status.setAttribute("role", "status");
status.textContent = tr("VORSCHAU · Beispieldaten · Keine Geräteverbindung", "PREVIEW · Sample data · No device connected");
document.body.append(status);
const notice = (): void => {
  status.textContent =
    tr("VORSCHAU · Diese Aktion ist nur in der Windows-App verfügbar.", "PREVIEW · This action is available in the Windows app only.");
};

window.chrome = {
  webview: {
    addEventListener: (_type, listener) => {
      listeners.push(listener);
    },
    postMessage: (raw) => {
      const message = raw as MainToHost;
      switch (message.type) {
        case "ready":
          send({
            type: "init",
            labels: { ...(language === "de" ? german.labels : english.labels), "app.name": tr("AirPods · Vorschau", "AirPods · Preview") },
            lang: language,
            rtl: false,
            theme: "auto",
            useAccent: false,
            accent: null,
            visible: true,
            languages: [
              { code: "de-DE", originalName: "Deutsch", engName: "German" },
              { code: "en-US", originalName: "English", engName: "English" },
            ],
            language: language === "de" ? "de-DE" : "en-US",
            windowsLanguageName: tr("Deutsch", "English"),
            startup: false,
            showCasePopup: true,
            firstRun: false,
            adapterUnsupported: false,
            restartPending: false,
            update: {
              version: tr("Vorschau", "Preview"),
              available: null,
              status: "idle",
              checked: false,
              auto: false,
              dismissed: null,
            },
            devices: [device],
            attached: device.conn === "connected" ? device.id : null,
            selected: device.id,
            state: device.conn === "connected" ? state : null,
            mic: "notActive",
            micCatalog: {
              standard: [],
              voiceIsolation: [],
              wideSpectrum: [],
              enhancement: [],
            },
            micConfig: {
              modes: ["standard"],
              models: { standard: "", voiceIsolation: "", wideSpectrum: "" },
              enhancement: null,
            },
            mixer: {
              devices: [],
              enabled: false,
              hideDisconnected: false,
              hideDisabled: false,
            },
            hotkeys: { sounds: false, items: [] },
          });
          break;
        case "setListeningMode":
          state.listeningMode = message.mode;
          send({ type: "listeningMode", listeningMode: message.mode });
          break;
        case "setToggle":
          state[message.name] = message.value;
          send({
            type: "settings",
            settings: { [message.name]: message.value },
          });
          break;
        case "setPressSpeed":
          state.pressSpeed = message.value;
          send({ type: "state", state });
          break;
        case "setHoldDuration":
          state.holdDuration = message.value;
          send({ type: "state", state });
          break;
        case "setToneVolume":
          state.toneVolume = message.value;
          send({ type: "state", state });
          break;
        case "setMicSide":
          state.micSide = message.side;
          send({ type: "state", state });
          break;
        case "setStemModes":
          device.stemModes = message.modes;
          send({ type: "devices", devices: [device], attached: device.id });
          break;
        case "setHostSetting":
          device.host = { ...device.host, [message.name]: message.value };
          send({
            type: "hostSettings",
            id: device.id,
            host: device.host,
            handsFreeApplying: false,
          });
          break;
        case "disconnect":
        case "connect":
        case "reconnect":
          device.conn =
            message.type === "disconnect" ? "notConnected" : "connected";
          send({
            type: "devices",
            devices: [device],
            attached: device.conn === "connected" ? device.id : null,
          });
          send({
            type: "state",
            state: device.conn === "connected" ? state : null,
          });
          break;
        case "setTheme":
          send({ type: "prefs", theme: message.theme });
          break;
        case "setAccent":
          send({ type: "prefs", useAccent: message.value });
          break;
        case "beginDrag":
        case "fitHeight":
          break;
        default:
          notice();
          break;
      }
    },
  },
};

await import("./window");
document.title = tr("AirPods – Browser-Vorschau", "AirPods – Browser Preview");
document.documentElement.lang = language;
