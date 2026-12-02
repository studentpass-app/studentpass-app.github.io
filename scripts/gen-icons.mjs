// 用預裝的 Chromium 把 public/icons/icon.svg 轉成各尺寸 PNG（只在改圖示時執行）
import { createRequire } from 'node:module';
// 優先用專案內的 playwright，找不到時用全域安裝的
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(require('node:child_process').execSync('npm root -g').toString().trim() + '/playwright')); }
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const svg = readFileSync(new URL('../public/icons/icon.svg', import.meta.url), 'utf8');
// maskable：滿版底色、圖案縮到中央 80% 安全區，避免 Android 桌面切邊
const maskable = svg
  .replace('rx="112" fill="#ffffff"/>', 'fill="#ffffff"/><g transform="translate(51.2 51.2) scale(0.8)">')
  .replace('</svg>', '</g></svg>');

const jobs = [
  ['icon-192.png', svg, 192],
  ['icon-512.png', svg, 512],
  ['maskable-512.png', maskable, 512],
  ['apple-touch-icon.png', maskable, 180], // iOS 會自己裁圓角，用滿版版本
];
const browser = await chromium.launch();
const page = await browser.newPage();
for (const [name, src, size] of jobs) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>*{margin:0}svg{width:${size}px;height:${size}px;display:block}</style>${src}`);
  await page.screenshot({ path: fileURLToPath(new URL(`../public/icons/${name}`, import.meta.url)), omitBackground: true });
}
await browser.close();
console.log('icons generated');
