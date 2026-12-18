import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

import { zip } from './kickbot/zip.ts';

/** KickBotin widget yhtenä tiedostona, jonka striimaaja lataa asetussivulta. Aina sama kuin kansio kickbot/. */
const widget = {
  name: 'kickbot-widget',
  generateBundle(this: { emitFile(f: { type: 'asset'; fileName: string; source: Uint8Array }): void }) {
    const files = ['index.html', 'style.css', 'script.js', 'widget.json'].map((n): [string, Uint8Array] => [n, readFileSync(resolve('kickbot', n))]);
    this.emitFile({ type: 'asset', fileName: 'kickbot-silta.zip', source: zip(files) });
  },
};

export default defineConfig({
  plugins: [widget],
  root: 'src',
  build: {
    outDir: '../dist', emptyOutDir: true, target: 'es2022', assetsInlineLimit: 0, chunkSizeWarningLimit: 1500,
    rollupOptions: { input: { index: resolve('src/index.html'), panel: resolve('src/panel.html'), pulse: resolve('src/pulse.html'), phone: resolve('src/phone.html'), setup: resolve('src/setup.html') } },
  },
  worker: { format: 'es' },
});
