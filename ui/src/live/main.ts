import { language, tr } from '../preview/language';

document.documentElement.dataset.runtime = 'live';
document.documentElement.lang = language;
document.title = tr('AirPods – Einstellungen', 'AirPods – Settings');

if (window.chrome?.webview) {
  await import('../preview/window');
} else {
  document.body.textContent = tr('Diese Ansicht benötigt die Windows-App. Die Browser-Vorschau verwendet weiterhin Beispieldaten.',
    'This view requires the Windows app. The browser preview uses sample data.');
}

export {};
