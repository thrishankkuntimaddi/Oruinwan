import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { fileURLToPath } from 'url';
import { copyFileSync, cpSync, existsSync, readFileSync, rmSync } from 'fs';
import { createRequire } from 'module';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Dev and preview proxy target, from the shell or client/.env (loadEnv reads both).
const apiProxyTarget = loadEnv(process.env.NODE_ENV === 'production' ? 'production' : 'development', __dirname, '')
  .API_PROXY_TARGET || 'http://localhost:8080';

// Build modes (vite build --mode …):
//  - default: the web client a server hosts itself (server/server.js serves ../dist).
//  - app:  the web client inside the desktop app (desktop/) and on tablets in the Android/iOS
//          app (mobile/). The user picks the server at runtime (src/appMode), so the
//          server URL is read from globalThis.__ORUINWAN_SERVER__ / __ORUINWAN_API__
//          (set by src/appMode/preboot.js) instead of being baked in.
//  - site: the product website on GitHub Pages: landing, docs and legal pages, with
//          "Open web app" sending people to their own server. SITE_BASE sets the path.
// Files in public/ that the client never loads (legacy brand art, demo media, the service
// worker). App and site bundles ship without them, which keeps the Android/iOS app small; the
// server-hosted client keeps them.
const NOT_IN_APPS = [
  'assets/Background.jpg', 'assets/OruinwanAI-logo.png', 'assets/OruinwanFavico.png',
  'OruinwanAI-animation.mp4', 'hover-animation.mp4', 'oruinwan-logo.jpg',
  'icons/Oruinwan.png', 'sw.js',
];
// Both post-build plugins use the resolved outDir, so `vite build --outDir …` works too.
const pruneAppBundle = (defaultOutDir) => {
  let outDir = defaultOutDir;
  return {
    name: 'oruinwan-prune-app-bundle',
    apply: 'build',
    configResolved(config) { outDir = path.resolve(config.root, config.build.outDir); },
    closeBundle() {
      for (const file of NOT_IN_APPS) rmSync(path.join(outDir, file), { force: true });
    },
  };
};

// GitHub Pages serves 404.html for any path it doesn't have, so deep links (/docs, /privacy)
// load the single-page site and its router takes over.
const pagesFallback = (defaultOutDir) => {
  let outDir = defaultOutDir;
  return {
    name: 'oruinwan-pages-fallback',
    apply: 'build',
    configResolved(config) { outDir = path.resolve(config.root, config.build.outDir); },
    closeBundle() {
      copyFileSync(path.join(outDir, 'index.html'), path.join(outDir, '404.html'));
    },
  };
};

// The on-device sticker cut-out engine (MediaPipe WebAssembly, ~15 MB) for every app, served by
// the server at /vendor/mediapipe/<version>/ (platform/media/cutout.js). Only the server-hosted
// build carries it, so app updates stay small; apps download it the first time it's used.
const mediapipeVendor = (defaultOutDir) => {
  let outDir = defaultOutDir;
  return {
    name: 'oruinwan-mediapipe-vendor',
    apply: 'build',
    configResolved(config) { outDir = path.resolve(config.root, config.build.outDir); },
    closeBundle() {
      const req = createRequire(import.meta.url);
      // The package's main file sits at its root (its exports hide package.json).
      const dir = path.dirname(req.resolve('@mediapipe/tasks-vision'));
      const { version } = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'));
      // Only the engine platform/media/cutout.js loads (vision_wasm_internal.*), not the module build.
      cpSync(path.join(dir, 'wasm'), path.join(outDir, 'vendor', 'mediapipe', version), {
        recursive: true,
        filter: (src) => !/vision_wasm_module_internal/.test(src),
      });
    },
  };
};

// The Oruinwan version (mobile/package.json, one number for every platform) and an id for this
// build. The web app polls /version.json and offers "Reload" when a newer build is deployed
// (src/appMode/updates/store.js).
const mobilePackage = path.resolve(__dirname, '../mobile/package.json');
const productVersion = process.env.ORUINWAN_APP_VERSION
  || (existsSync(mobilePackage) ? JSON.parse(readFileSync(mobilePackage, 'utf8')).version : '');
const buildId = process.env.ORUINWAN_BUILD_ID || `${productVersion || 'dev'}-${Date.now().toString(36)}`;
const versionFile = () => ({
  name: 'oruinwan-version-file',
  apply: 'build',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: `${JSON.stringify({ version: productVersion, build: buildId })}\n` });
  },
});

export default defineConfig(({ mode }) => {
  const app = mode === 'app';
  const site = mode === 'site';
  const outDir = app ? path.resolve(__dirname, 'dist-app') : site ? path.resolve(__dirname, 'dist-site') : path.resolve(__dirname, '../dist');
  // A server-hosted build made without VITE_BACKEND_URL (the Docker image) talks to the server
  // it was loaded from, so one build works on any domain.
  const env = loadEnv(mode, __dirname, 'VITE_');
  // Not under Vitest: its workers evaluate these defines before the DOM exists (no location).
  const sameOrigin = !app && !site && !process.env.VITEST && !env.VITE_BACKEND_URL
    ? {
        'import.meta.env.VITE_BACKEND_URL': 'globalThis.location.origin',
        ...(env.VITE_API_URL ? {} : { 'import.meta.env.VITE_API_URL': '"/api"' }),
      }
    : {};
  return {
    plugins: [react(), versionFile(), ...(app || site ? [pruneAppBundle(outDir)] : [mediapipeVendor(outDir)]), ...(site ? [pagesFallback(outDir)] : [])],

    base: site ? process.env.SITE_BASE || '/' : '/',

    define: app
      ? {
          'import.meta.env.VITE_BACKEND_URL': 'globalThis.__ORUINWAN_SERVER__',
          'import.meta.env.VITE_API_URL': 'globalThis.__ORUINWAN_API__',
          // Google sign-in is tied to the web origin it was registered for; apps don't offer it.
          'import.meta.env.VITE_GOOGLE_CLIENT_ID': '""',
          // The Oruinwan app version (mobile/package.json), for the in-app update check.
          'import.meta.env.VITE_ORUINWAN_APP_VERSION': JSON.stringify(productVersion || '0.0.0'),
          'import.meta.env.VITE_ORUINWAN_BUILD_ID': JSON.stringify(buildId),
        }
      : {
          ...sameOrigin,
          'import.meta.env.VITE_ORUINWAN_APP_VERSION': JSON.stringify(productVersion),
          'import.meta.env.VITE_ORUINWAN_BUILD_ID': JSON.stringify(buildId),
        },

    // Tell Vite/esbuild to treat .js files as JSX (matches CRA Babel behavior)
    esbuild: {
      include: /src\/.*\.[jt]sx?$/,
      exclude: [],
      loader: 'jsx',
    },

    optimizeDeps: {
      esbuildOptions: {
        loader: {
          '.js': 'jsx',
        },
      },
    },

    // Dev and preview proxy target. Override to reach an API on another machine:
    //   API_PROXY_TARGET=http://100.64.0.10:8080 (shell or client/.env)
    server: {
      port: 3000,
      strictPort: true,
      proxy: {
        '/api': {
          target: apiProxyTarget,
          changeOrigin: true,
          ws: true,
        },
        '/uploads': {
          target: apiProxyTarget,
          changeOrigin: true,
        },
      },
    },

    resolve: {
      alias: {
        '@shared': path.resolve(__dirname, 'src/shared'),
        '@features': path.resolve(__dirname, 'src/features'),
        '@api': path.resolve(__dirname, 'src/api'),
        '@contexts': path.resolve(__dirname, 'src/contexts'),
        '@hooks': path.resolve(__dirname, 'src/hooks'),
        '@utils': path.resolve(__dirname, 'src/utils'),
        '@components': path.resolve(__dirname, 'src/components'),
        '@pages': path.resolve(__dirname, 'src/pages'),
        '@services': path.resolve(__dirname, 'src/services'),
        '@platform': path.resolve(__dirname, '../platform'),
      },
    },

    build: {
      outDir,
      emptyOutDir: true,
      chunkSizeWarningLimit: 1200,
      rollupOptions: {
        output: {
          // Split heavy vendors out of the app chunk so they cache independently.
          manualChunks: {
            'vendor-react': ['react', 'react-dom', 'react-router-dom'],
            'vendor-realtime': ['socket.io-client', 'axios'],
            'vendor-charts': ['recharts'],
            'vendor-markdown': ['react-markdown', 'remark-breaks', 'react-syntax-highlighter'],
            'vendor-emoji': ['emoji-picker-react'],
          },
        },
      },
    },
  };
});
