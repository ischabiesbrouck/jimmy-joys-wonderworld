import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/**
 * Dev-only helper: POST a PNG data URL to /__shot?name=foo and it is saved as
 * .shots/foo.png. Used for visual checks of rendering changes. Never part of
 * production builds (apply: 'serve'), and it only writes into .shots/.
 */
function devScreenshots(): Plugin {
  return {
    name: 'dev-screenshots',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__shot', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end();
          return;
        }
        const url = new URL(req.url ?? '', 'http://localhost');
        const name = (url.searchParams.get('name') ?? 'shot').replace(/[^a-z0-9_-]/gi, '').slice(0, 40) || 'shot';
        const chunks: Buffer[] = [];
        req.on('data', (c: Buffer) => chunks.push(c));
        req.on('end', () => {
          const body = Buffer.concat(chunks).toString();
          const base64 = body.replace(/^data:image\/png;base64,/, '');
          const dir = resolve(__dirname, '.shots');
          mkdirSync(dir, { recursive: true });
          writeFileSync(resolve(dir, `${name}.png`), Buffer.from(base64, 'base64'));
          res.end('ok');
        });
      });
    },
  };
}

export default defineConfig({
  // Relative paths, so the built game runs from any folder on any web host (e.g. example.nl/spel/).
  base: './',
  plugins: [devScreenshots()],
  server: {
    port: 5173,
    open: false,
  },
  build: {
    target: 'es2022',
    // Rapier's compat build inlines its WASM as base64, so the vendor chunk is large by design.
    chunkSizeWarningLimit: 3700,
  },
});
