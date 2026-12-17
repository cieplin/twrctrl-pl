import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'icons/icon-192.svg', 'icons/icon-512.svg'],
      manifest: {
        name: 'TWRCTRL-PL — Symulator Kontroli Lotniska',
        short_name: 'TWRCTRL-PL',
        description:
          'Działający offline przeglądarkowy symulator kontroli lotniska (Tower + Ground) dla polskich lotnisk EPWA, EPKK i EPGD z radiem głosowym VHF i Push-To-Talk.',
        theme_color: '#0b1118',
        background_color: '#0b1118',
        display: 'standalone',
        orientation: 'landscape',
        lang: 'pl',
        start_url: '/',
        icons: [
          {
            src: 'icons/icon-192.svg',
            sizes: '192x192',
            type: 'image/svg+xml',
            purpose: 'any maskable',
          },
          {
            src: 'icons/icon-512.svg',
            sizes: '512x512',
            type: 'image/svg+xml',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,woff2,json,wasm}'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
      },
    }),
  ],
  build: {
    target: 'es2022',
    sourcemap: false,
  },
});
