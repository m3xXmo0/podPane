document.documentElement.dataset.runtime = 'live';
document.documentElement.lang = 'de-DE';
document.title = 'AirPods – Einstellungen';

if (window.chrome?.webview) {
  await import('../preview/window');
} else {
  document.body.textContent = 'Diese Ansicht benötigt die Windows-App. Die Browser-Vorschau verwendet weiterhin Beispieldaten.';
}

export {};
