import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  // 相對路徑：同時適用 Cloudflare Pages（根目錄）與 GitHub Pages（/repo-name/ 子路徑）
  base: './',
  plugins: [
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['icons/*.png', 'icons/*.svg'],
      manifest: {
        name: '在學證明隨身夾',
        short_name: '驗票囉',
        description: '高鐵、台鐵大學生優惠驗票用：離線出示在學證明，檔案只存在你的手機。',
        lang: 'zh-Hant-TW',
        start_url: './',
        scope: './',
        display: 'standalone',
        background_color: '#000000',
        theme_color: '#000000',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Cache-First 預先快取：首次載入就把 HTML/JS/CSS/圖示/PDF.js 與中文字型資料全部存起來
        globPatterns: ['**/*.{html,js,mjs,css,png,jpg,svg,webmanifest,bcmap,pfb,ttf,icc,wasm}'],
        globIgnores: ['og.png'], // 分享預覽圖，App 本身用不到，不必離線快取
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
      },
    }),
  ],
});
