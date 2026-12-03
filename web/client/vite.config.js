import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { serviceWorker } from './scripts/sw-plugin.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
// @capacitor/background-runner loads `public/<src>` ("runners/background.js", capacitor.config.json) from the
// native bundle, so the runner must sit in dist/ before `npx cap sync`. Vite empties dist on every build.
const backgroundRunner = () => ({
  name: 'offerglide-background-runner',
  apply: 'build',
  closeBundle() {
    const out = path.resolve(here, 'dist/runners');
    fs.mkdirSync(out, { recursive: true });
    fs.copyFileSync(path.resolve(here, 'runners/background.js'), path.join(out, 'background.js'));
  },
});

// The browser extension (extension/) is offered for download from Settings → Browser helper. The zip is built by
// extension/tools/package.js: copied into dist on every build and served on demand by the dev server.
// A production build fails if the zip can't be built (the server would otherwise answer the download link with HTML).
// Set AP_SKIP_EXTENSION_ZIP=1 to build without it on purpose.
const extensionZip = () => {
  const pkg = () => createRequire(import.meta.url)('../../extension/tools/package.js');
  const devBuild = () => { try { return pkg().main({ release: false }); } catch (e) { console.warn(`[offerglide] extension zip not built: ${e.message}`); return null; } };
  return {
    name: 'offerglide-extension-zip',
    closeBundle() {
      if (process.env.AP_SKIP_EXTENSION_ZIP === '1') { console.warn('[offerglide] AP_SKIP_EXTENSION_ZIP=1: dist has no offerglide-extension.zip'); return; }
      let z;
      try { z = pkg().main({ release: true }); } catch (e) { throw new Error(`[offerglide] extension zip could not be built: ${e.message}`); }
      fs.copyFileSync(z, path.resolve(here, 'dist/offerglide-extension.zip'));
    },
    configureServer(server) {
      server.middlewares.use('/offerglide-extension.zip', (req, res, next) => {
        const z = devBuild();
        if (!z) return next();
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader('Content-Disposition', 'attachment; filename="offerglide-extension.zip"');
        fs.createReadStream(z).pipe(res);
      });
    },
  };
};

const API_TARGET = process.env.AP_API_TARGET || 'http://localhost:8787';

export default defineConfig(async () => {
  const plugins = [react(), serviceWorker(), backgroundRunner(), extensionZip()];
  return {
    plugins,
    base: '/',
    resolve: {
      alias: {
        '@shared': path.resolve(here, '../shared'),
        '@schema': path.resolve(here, '../../electron/data/profile-schema.json'),
      },
    },
    server: {
      port: 5174,
      strictPort: true,
      fs: { allow: [here, path.resolve(here, '../shared'), path.resolve(here, '../../electron/data')] },
      proxy: { '/api': { target: API_TARGET, changeOrigin: false, secure: false } },
    },
    preview: { port: 5174, proxy: { '/api': { target: API_TARGET, changeOrigin: false } } },
    build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 2500, sourcemap: false, target: 'es2022' },
    worker: { format: 'es' },
  };
});
