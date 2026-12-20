import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// base を相対パスにして、GitHub Pages などのサブパス配信でもそのまま動くようにする
export default defineConfig({
  base: './',
  plugins: [
    react(),
    // Service Worker で画面一式をキャッシュし、オフラインでも一覧・詳細を見られるようにする
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'script',
      // Access 配下ではマニフェストの取得にもログインの Cookie が要る
      useCredentials: true,
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,webmanifest}'],
        navigateFallback: 'index.html',
        // API と Cloudflare Access のログイン用パスは画面の代わりに index.html を返さない
        navigateFallbackDenylist: [/^\/api\//, /^\/cdn-cgi\//],
      },
      manifest: {
        name: 'いきたい',
        short_name: 'いきたい',
        description: '行きたい場所をストックして、週末の候補を出すアプリ',
        lang: 'ja',
        display: 'standalone',
        orientation: 'portrait',
        start_url: './',
        scope: './',
        background_color: '#fff8ef',
        theme_color: '#f08a4b',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
  // npm run dev のときは、API を wrangler（npm run cf:dev）に転送する
  server: { proxy: { '/api': 'http://localhost:8788' } },
  test: { environment: 'node' },
});
