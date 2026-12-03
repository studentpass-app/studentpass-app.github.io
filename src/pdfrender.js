// PDF.js（legacy build 支援較舊的 iOS Safari）。存檔時把每一頁轉成高解析 PNG，
// 出示時只顯示圖片：開啟快、可原生雙指縮放、放大不糊。原始 PDF 不保留，省空間。
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const assetBase = new URL('pdfjs/', document.baseURI).href;
const TARGET_WIDTH = 2000; // A4 約 240 dpi
const MAX_PAGES = 5; // 在學證明通常 1～2 頁；超過多半是選錯檔案
const MAX_PIXELS = 12_000_000; // iOS canvas 面積上限約 16.7M，保留餘裕

// askPassword(retry) 回傳使用者輸入的密碼，按取消回傳 null。密碼只用來解開這一次，不會被存起來
export async function pdfToImages(buffer, onProgress = () => {}, askPassword = async () => null) {
  let task;
  let doc;
  let cancelled = false;
  try {
    task = pdfjs.getDocument({
      data: new Uint8Array(buffer.slice(0)), // pdf.js 會轉移 buffer 所有權，給它一份副本
      cMapUrl: assetBase + 'cmaps/', // 沒內嵌字型的中文 PDF 靠這個才不會變空白
      cMapPacked: true,
      standardFontDataUrl: assetBase + 'standard_fonts/',
      wasmUrl: assetBase + 'wasm/', // 掃描檔常見的 JBIG2 / JPEG2000 影像解碼
      iccUrl: assetBase + 'iccs/',
      isEvalSupported: false,
      enableScripting: false,
    });
    // 加密 PDF：pdf.js 會呼叫 onPassword（reason 1＝需要密碼，2＝密碼錯誤）
    task.onPassword = async (updatePassword, reason) => {
      const pw = await askPassword(reason === pdfjs.PasswordResponses.INCORRECT_PASSWORD);
      if (pw == null) {
        cancelled = true;
        task.destroy();
      } else {
        updatePassword(pw);
      }
    };
    doc = await task.promise;
  } catch (e) {
    task?.destroy();
    if (cancelled) throw new Error('CANCELLED');
    if (e?.name === 'PasswordException') throw new Error('這份 PDF 有密碼保護，請先到學校系統下載未加密版本');
    throw new Error('無法讀取這份 PDF，檔案可能已損毀');
  }

  const pages = [];
  try {
    if (doc.numPages > MAX_PAGES) throw new Error(`這份 PDF 有 ${doc.numPages} 頁，在學證明通常只有 1～2 頁，請確認是否選對檔案（最多支援 ${MAX_PAGES} 頁）`);
    for (let i = 1; i <= doc.numPages; i++) {
      onProgress(i, doc.numPages);
      const page = await doc.getPage(i);
      const base = page.getViewport({ scale: 1 });
      let scale = TARGET_WIDTH / base.width;
      const area = base.width * base.height * scale * scale;
      if (area > MAX_PIXELS) scale *= Math.sqrt(MAX_PIXELS / area);
      const viewport = page.getViewport({ scale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, canvas, viewport }).promise;

      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('頁面轉換失敗（記憶體不足？）');
      pages.push({ data: await blob.arrayBuffer(), mime: 'image/png', width: canvas.width, height: canvas.height });
      canvas.width = canvas.height = 0; // 立即釋放 iOS canvas 記憶體
      page.cleanup();
    }
  } finally {
    await task.destroy(); // v6 起由 loading task 負責釋放 worker
  }
  return pages;
}
