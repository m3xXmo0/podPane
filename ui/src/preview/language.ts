type Language = "de" | "en";
type Preference = Language | "system";

const storageKey = "podpane.language";
const params = new URLSearchParams(location.search);
const systemLanguage = params.get("systemLanguage") ?? navigator.language;
const previewLanguage = params.get("lang");
const saved = localStorage.getItem(storageKey);

export const languagePreference: Preference =
  previewLanguage === "de" || previewLanguage === "en" ? previewLanguage
  : saved === "de" || saved === "en" ? saved : "system";
export const language: Language = languagePreference === "system"
  ? (/^de(?:-|$)/i.test(systemLanguage) ? "de" : "en")
  : languagePreference;

export const tr = (de: string, en: string): string => language === "de" ? de : en;

export function changeLanguage(preference: string): void {
  if (preference !== "system" && preference !== "de" && preference !== "en") return;
  localStorage.setItem(storageKey, preference);
  params.delete("lang");
  const url = new URL(location.href);
  url.search = params.toString();
  location.replace(url);
}
