/* Type-checks and bundles the UI into src/WPods/web (generated, not committed).
   .tsx files go through the JSX-to-DOM transform in tools/jsx-dom.mjs, so no JSX runtime is bundled. */
import { spawnSync } from 'node:child_process';
import { copyFile, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { jsxDomPlugin } from './tools/jsx-dom.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(here, 'src');
const preview = process.argv.includes('--preview');
const out = preview ? path.join(here, '.preview') : path.resolve(here, '../src/WPods/web');

const tsc = spawnSync(
  process.execPath,
  [
    path.join(here, 'node_modules/typescript/bin/tsc'),
    '-p',
    path.join(here, 'tsconfig.json'),
  ],
  { stdio: 'inherit' },
);
if (tsc.status !== 0) {
  console.error('tsc failed');
  process.exit(1);
}

await rm(out, { recursive: true, force: true });
const result = await build({
  entryPoints: {
    main: path.join(src, preview ? 'preview/main.ts' : 'main.tsx'),
    settings: path.join(src, 'live/main.ts'),
    panel: path.join(src, 'live/panel.tsx'),
    popup: path.join(src, 'popup/popup.tsx'),
    osd: path.join(src, 'osd/osd.tsx'),
    app: path.join(src, 'styles/index.css'),
    previewStyles: path.join(src, 'preview/preview.css'),
  },
  outdir: out,
  bundle: true,
  minify: true,
  // Splitting makes each language's hyphenation patterns (i18n.ts) a chunk loaded on first use.
  format: 'esm',
  splitting: true,
  chunkNames: 'chunks/[name]-[hash]',
  target: ['es2022', 'chrome120'],
  legalComments: 'none',
  metafile: true,
  logLevel: 'warning',
  plugins: [jsxDomPlugin({ i18nModule: path.join(src, 'i18n.ts') })],
});
for (const page of ['index.html', 'popup.html', 'osd.html']) {
  await copyFile(path.join(src, 'shell', page), path.join(out, page));
}
const settingsShell = await readFile(path.join(src, 'shell/index.html'), 'utf8');
await writeFile(path.join(out, 'settings.html'), settingsShell.replace('src="main.js"', 'src="settings.js"').replace('</head>', '<link rel="stylesheet" href="previewStyles.css" /></head>'));
await writeFile(path.join(out, 'panel.html'), settingsShell.replace('src="main.js"', 'src="panel.js"').replace('</head>', '<link rel="stylesheet" href="previewStyles.css" /></head>'));
await copyFile(path.resolve(here, '../THIRD-PARTY-NOTICES.txt'), path.join(out, 'THIRD-PARTY-NOTICES.txt'));
if (preview) {
  await copyFile(path.resolve(here, '../THIRD-PARTY-NOTICES.txt'), path.join(out, 'THIRD-PARTY-NOTICES.txt'));
  const index = path.join(out, 'index.html');
  const html = await readFile(index, 'utf8');
  await writeFile(index, html.replace('</head>', '<link rel="stylesheet" href="previewStyles.css" /></head>'));
}

// The UI keeps element references instead of searching the DOM or parsing markup.
for (const [file, info] of Object.entries(result.metafile.outputs)) {
  if (file.endsWith('.js')) {
    const code = await readFile(path.resolve(file), 'utf8');
    if (
      /querySelector|getElementById|getElementsBy|innerHTML|outerHTML/.test(
        code,
      )
    ) {
      console.error(`${file}: forbidden DOM search or markup parsing`);
      process.exit(1);
    }
  }
  console.log(`${path.relative(here, path.resolve(file))}  ${info.bytes} B`);
}
