// 把 PDF.js 需要的中文字型對照表（cmaps）、標準字型、wasm 解碼器複製進 public/，
// 讓它們跟著網站一起被 Service Worker 離線快取，不依賴任何 CDN。
import { cpSync, rmSync, mkdirSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = dirname(require.resolve('pdfjs-dist/package.json'));
const out = fileURLToPath(new URL('../public/pdfjs/', import.meta.url));

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const dir of ['standard_fonts', 'iccs']) {
  cpSync(join(root, dir), join(out, dir), { recursive: true });
}
// 只留繁中相關 cmap（在學證明都是繁中）：Adobe-CNS1、UniCNS、CNS、Big5、ETen、香港字集；
// Identity-H/V 內建在 pdf.js 裡，不需要檔案
const keep = /^(Adobe-CNS1|UniCNS|CNS|B5|ETen|ETHK|HK)|^LICENSE$/;
cpSync(join(root, 'cmaps'), join(out, 'cmaps'), {
  recursive: true,
  filter: (src) => src === join(root, 'cmaps') || keep.test(basename(src)),
});
// quickjs 只用於 PDF 內嵌 JavaScript（我們關閉了），不需要
cpSync(join(root, 'wasm'), join(out, 'wasm'), {
  recursive: true,
  filter: (src) => !/quickjs/i.test(src),
});
console.log('pdf.js assets copied to public/pdfjs');
