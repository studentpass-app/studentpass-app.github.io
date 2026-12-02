// 把 PDF.js 需要的中文字型對照表（cmaps）、標準字型、wasm 解碼器複製進 public/，
// 讓它們跟著網站一起被 Service Worker 離線快取，不依賴任何 CDN。
import { cpSync, rmSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = dirname(require.resolve('pdfjs-dist/package.json'));
const out = new URL('../public/pdfjs/', import.meta.url).pathname;

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const dir of ['cmaps', 'standard_fonts', 'iccs']) {
  cpSync(join(root, dir), join(out, dir), { recursive: true });
}
// quickjs 只用於 PDF 內嵌 JavaScript（我們關閉了），不需要
cpSync(join(root, 'wasm'), join(out, 'wasm'), {
  recursive: true,
  filter: (src) => !/quickjs/i.test(src),
});
console.log('pdf.js assets copied to public/pdfjs');
