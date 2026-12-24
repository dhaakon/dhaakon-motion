import { isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import pkg from '../package.json';
import { sourceAliases } from './source-aliases';
import { buildApiReference } from './scripts/api-reference.mjs';

const docs = resolve(fileURLToPath(import.meta.url), '..');

const repo = resolve(docs, '..');

/**
 * Records which source modules each built chunk contains, in `.vite/chunk-modules.json`.
 * `docs/scripts/check-build.mjs` reads it to assert on what a chunk holds, which a chunk's
 * file name cannot tell it.
 */
function chunkModules(): Plugin {
  return {
    name: 'dhaakon-docs:chunk-modules',
    apply: 'build',
    generateBundle(_options, bundle) {
      const chunks: Record<string, string[]> = {};
      for (const output of Object.values(bundle)) {
        if (output.type !== 'chunk') continue;
        chunks[output.fileName] = Object.keys(output.modules)
          .map((id) => {
            // Plugin-wrapped modules are prefixed with NUL and suffixed with a query; the path between is the source file.
            const file = id.replace(/^\0+/, '').split('?')[0];
            return isAbsolute(file) ? relative(repo, file).split('\\').join('/') : file;
          })
          .sort();
      }
      this.emitFile({
        type: 'asset',
        fileName: '.vite/chunk-modules.json',
        source: JSON.stringify(chunks, null, 1),
      });
    },
  };
}

/**
 * `/api-reference.json`, the data behind the /api page, read from `src/` by the TypeScript
 * checker (docs/scripts/api-reference.mjs). A build emits it as a file; the dev server
 * answers with the current source and reads it again after any change under `src/`.
 */
function apiReference(): Plugin {
  const source = resolve(repo, 'src');
  let cached: string | undefined;
  return {
    name: 'dhaakon-docs:api-reference',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'api-reference.json',
        source: JSON.stringify(buildApiReference()),
      });
    },
    configureServer(server) {
      server.watcher.on('all', (_event, file) => {
        if (file.startsWith(source)) cached = undefined;
      });
      server.middlewares.use('/api-reference.json', (_request, response) => {
        cached ??= JSON.stringify(buildApiReference());
        response.setHeader('Content-Type', 'application/json');
        response.end(cached);
      });
    },
  };
}

// The dev server listens on loopback only. To reach it from another machine, opt in:
//   DOCS_DEV_HOST=0.0.0.0 DOCS_DEV_ALLOWED_HOSTS=my-box,my-box.example.net npm run docs:dev
// DOCS_DEV_ALLOWED_HOSTS names the hostnames the server answers to (IP addresses and
// localhost always work); `*` turns the Host check off entirely, which is only safe on a
// network you trust.
const devHost = process.env.DOCS_DEV_HOST?.trim() || 'localhost';
const devAllowedHosts = (process.env.DOCS_DEV_ALLOWED_HOSTS ?? '')
  .split(',')
  .map((host) => host.trim())
  .filter(Boolean);

export default defineConfig({
  root: docs,
  define: { __MOTION_VERSION__: JSON.stringify(pkg.version) },
  plugins: [react(), chunkModules(), apiReference()],
  resolve: {
    alias: sourceAliases,
    dedupe: ['react', 'react-dom'],
  },
  server: {
    port: 5175,
    host: devHost,
    allowedHosts: devAllowedHosts.includes('*') ? true : devAllowedHosts,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    manifest: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/node_modules/three/')) return 'three-vendor';
        },
      },
    },
  },
});
