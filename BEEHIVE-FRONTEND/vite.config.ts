import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import path from 'path'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    tailwindcss(),
    react({
      babel: {
        plugins: [['babel-plugin-react-compiler']],
      },
    }),
    VitePWA({
      registerType: 'autoUpdate',
      // Registration is done in-app via `virtual:pwa-register/react` (see App.tsx)
      // so we can show an "Offline Ready" toast when precaching completes.
      injectRegister: null,
      manifest: {
        name: 'BEEHIVE POS',
        short_name: 'BEEHIVE',
        description: 'BEEHIVE Café & Resto point-of-sale system. Works fully offline on your device.',
        theme_color: '#F9C900',
        background_color: '#FFF9E6',
        display: 'standalone',
        orientation: 'any',
        scope: '/',
        start_url: '/',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,webp,jpg,jpeg,woff,woff2}'],
        // The optional background-removal WASM (ONNX runtime ~23 MB + its JS
        // bundles) is lazy-loaded only when that feature is used and is far too
        // large to precache. Everything else (one JS bundle + CSS + icons) is
        // precached, so first-time offline installation finishes in seconds.
        globIgnores: ['**/assets/ort*'],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        inlineWorkboxRuntime: true,
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        navigateFallback: '/index.html',
      },
      devOptions: {
        enabled: false,
      },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
  },
})
