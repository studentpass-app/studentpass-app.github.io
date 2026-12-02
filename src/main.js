import './style.css';
import { registerSW } from 'virtual:pwa-register';
import * as db from './db.js';
import { platform } from './platform.js';
import { downloadICS, openICSAsDataUrl, googleCalendarUrl } from './ics.js';
import { daysUntil, nextOccurrence, fmtDate, guessSemester } from './dates.js';

// LINE 內建瀏覽器無法安裝、儲存也不可靠：加參數讓 LINE 自動改用外部瀏覽器開啟
if (platform.isLine && !new URLSearchParams(location.search).has('openExternalBrowser')) {
  const u = new URL(location.href);
  u.searchParams.set('openExternalBrowser', '1');
  location.replace(u.href);
}

const app = document.getElementById('app');
const state = {
  docs: [],
  meta: {},
  loaded: false,
  dbError: null,
  objectUrls: [],
  wakeLock: null,
  installPrompt: null,
  busy: null,
  tryInBrowser: false,
};

/* ---------- 小工具 ---------- */

function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = v;
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

const ls = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};

let toastTimer;
function toast(text, actionLabel, action) {
  const el = document.getElementById('toast');
  el.replaceChildren(h('span', {}, text));
  if (actionLabel) el.append(h('button', { class: 'toast-btn', onclick: () => { el.hidden = true; action(); } }, actionLabel));
  el.hidden = false;
  clearTimeout(toastTimer);
  if (!actionLabel) toastTimer = setTimeout(() => (el.hidden = true), 3500);
}

function setBusy(text) {
  state.busy = text;
  const el = document.getElementById('busy');
  el.hidden = !text;
  el.querySelector('.busy-text').textContent = text || '';
}

const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
const route = () => (location.hash === '#/manage' ? 'manage' : 'view');
const go = (r) => { location.hash = r === 'manage' ? '#/manage' : ''; };

function revokeUrls() {
  state.objectUrls.forEach((u) => URL.revokeObjectURL(u));
  state.objectUrls = [];
}
function blobUrl(data, mime) {
  const u = URL.createObjectURL(new Blob([data], { type: mime }));
  state.objectUrls.push(u);
  return u;
}

/* ---------- 螢幕防休眠 ---------- */

async function requestWakeLock() {
  const badge = document.getElementById('wl');
  if (!('wakeLock' in navigator)) {
    if (badge) badge.textContent = '此瀏覽器無法保持螢幕常亮';
    return;
  }
  try {
    state.wakeLock = await navigator.wakeLock.request('screen');
    if (badge) badge.textContent = '☀ 螢幕保持常亮';
    state.wakeLock.addEventListener('release', () => {
      const b = document.getElementById('wl');
      if (b) b.textContent = '';
    });
  } catch {
    if (badge) badge.textContent = '';
  }
}
function releaseWakeLock() {
  state.wakeLock?.release().catch(() => {});
  state.wakeLock = null;
}
// 切到背景時瀏覽器會自動解除，回到前景要重新申請
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && route() === 'view' && state.docs.length) requestWakeLock();
});

/* ---------- 檔案處理 ---------- */

function looksLikePdf(file, buf) {
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) return true;
  const head = new Uint8Array(buf, 0, Math.min(5, buf.byteLength));
  return String.fromCharCode(...head) === '%PDF-';
}

async function canDisplayImage(buf, mime) {
  const url = URL.createObjectURL(new Blob([buf], { type: mime }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img.naturalWidth > 0;
  } catch {
    return false;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function processFile(file, label) {
  const buf = await file.arrayBuffer();
  if (looksLikePdf(file, buf)) {
    setBusy(`${label}載入 PDF 引擎…`);
    const { pdfToImages } = await import('./pdfrender.js');
    const pages = await pdfToImages(buf, (i, n) => setBusy(`${label}轉換第 ${i} / ${n} 頁…`));
    if (!pages.length) throw new Error('這份 PDF 沒有任何頁面');
    return { id: newId(), name: file.name, kind: 'pdf', mime: 'application/pdf', original: buf, pages };
  }
  const isHeic = /heic|heif/i.test(file.type) || /\.(heic|heif)$/i.test(file.name);
  if (file.type.startsWith('image/') || isHeic) {
    const mime = file.type || (isHeic ? 'image/heic' : 'application/octet-stream');
    if (!(await canDisplayImage(buf, mime))) {
      throw new Error(isHeic
        ? 'HEIC 格式在這台裝置上無法顯示，請改用 JPG／PNG 或直接截圖'
        : '無法讀取這張圖片');
    }
    return { id: newId(), name: file.name, kind: 'image', mime, original: buf, pages: [] };
  }
  throw new Error('只支援 PDF 或圖片檔（JPG、PNG、WebP）');
}

async function addFiles(fileList) {
  const files = [...fileList];
  if (!files.length) return;
  const errors = [];
  let order = state.docs.reduce((m, d) => Math.max(m, d.order), 0);
  for (const [i, file] of files.entries()) {
    const label = files.length > 1 ? `（${i + 1}/${files.length}）` : '';
    try {
      setBusy(`${label}讀取 ${file.name}…`);
      const doc = await processFile(file, label);
      doc.order = ++order;
      doc.addedAt = Date.now();
      await db.putDoc(doc);
    } catch (e) {
      errors.push(`${file.name}：${e.message || e}`);
    }
  }
  setBusy(null);
  await loadState();
  if (state.docs.length) {
    ls.set('everSaved', '1');
    const persisted = await db.requestPersist();
    state.persisted = persisted;
  }
  if (errors.length) alert(`以下檔案無法加入：\n\n${errors.join('\n')}`);
  else if (files.length) toast('已存到這支手機 ✓');
  render();
}

function filePicker(label, cls = 'btn btn-primary') {
  const input = h('input', {
    type: 'file',
    accept: 'application/pdf,.pdf,image/*,.heic,.heif',
    multiple: true,
    hidden: true,
    onchange: (e) => { addFiles(e.target.files); e.target.value = ''; },
  });
  return h('label', { class: cls }, input, label);
}

/* ---------- 到期狀態 ---------- */

function expiryStatus(expiry) {
  if (!expiry) return null;
  const d = daysUntil(expiry);
  if (d < 0) return { level: 'expired', text: `⛔ 已過期 ${-d} 天（${fmtDate(expiry)}）：請換成當學期的在學證明` };
  if (d === 0) return { level: 'warn', text: `⚠️ 今天到期（${fmtDate(expiry)}）：請盡快換新` };
  if (d <= 14) return { level: 'warn', text: `⚠️ 剩 ${d} 天到期（${fmtDate(expiry)}）：記得換新學期的在學證明` };
  return { level: 'ok', text: `有效至 ${fmtDate(expiry)}・剩 ${d} 天` };
}

/* ---------- 畫面：出示 ---------- */

function renderView() {
  const { meta, docs } = state;
  const status = expiryStatus(meta.expiry);
  const pages = h('main', { class: 'pages' });

  for (const doc of docs) {
    const imgs = doc.kind === 'pdf' ? doc.pages : [{ data: doc.original, mime: doc.mime }];
    if (docs.length > 1) pages.append(h('div', { class: 'doc-caption' }, doc.name));
    imgs.forEach((p, i) => {
      pages.append(h('img', {
        class: 'page',
        src: blobUrl(p.data, p.mime),
        alt: imgs.length > 1 ? `${doc.name} 第 ${i + 1} 頁` : doc.name,
        width: p.width, height: p.height,
        decoding: 'async',
      }));
    });
  }

  return h('div', { class: 'viewer' },
    h('header', { class: 'vbar' },
      h('div', { class: 'id-warn' }, '⚠️ 驗票須同步出示【實體學生證正本】'),
      status && status.level !== 'ok' && h('div', { class: `exp exp-${status.level}` }, status.text),
      h('div', { class: 'vrow' },
        h('div', { class: 'vinfo' },
          h('strong', {}, meta.semester || '在學證明'),
          status?.level === 'ok' && h('span', { class: 'muted' }, status.text),
          h('span', { id: 'wl', class: 'muted' }),
        ),
        h('a', { class: 'gear', href: '#/manage' }, '設定'),
      ),
    ),
    pages,
    h('p', { class: 'zoom-hint' }, '雙指可放大・上下滑動看其他頁'),
  );
}

/* ---------- 畫面：空白／急救 ---------- */

function renderEmpty() {
  const everSaved = ls.get('everSaved') === '1';
  const iosNeedsInstall = platform.isIOS && !platform.standalone && !platform.inApp && !state.tryInBrowser;

  if (everSaved) {
    // 快取遺失急救畫面：不顯示錯誤，直接給大按鈕重選原檔（離線也能用）
    return h('div', { class: 'empty rescue' },
      filePicker(h('span', {},
        h('span', { class: 'big-icon' }, '📄'),
        h('span', { class: 'rescue-title' }, '檔案未設定或已被系統清除'),
        h('span', { class: 'rescue-sub' }, '點此重新選取原檔'),
      ), 'rescue-btn'),
      h('p', { class: 'muted center' }, '原檔通常在「檔案」App 或下載資料夾裡。沒有網路也能重新選取。'),
      h('div', { class: 'id-warn' }, '⚠️ 驗票須同步出示【實體學生證正本】'),
      h('a', { class: 'link center', href: '#/manage' }, '設定'),
    );
  }

  return h('div', { class: 'empty' },
    h('img', { src: 'icons/icon-192.png', class: 'logo', alt: '', width: 72, height: 72 }),
    h('h1', {}, '在學證明隨身夾'),
    h('p', { class: 'lead' }, '高鐵列車上查票時，', h('b', {}, '不受理當場連網登入學籍系統'), '。先把在學證明存進手機，進隧道、沒訊號也能 1 秒打開。'),
    platform.inApp && inAppNotice(),
    iosNeedsInstall
      ? [
          installCard(),
          h('button', { class: 'link center', onclick: () => { state.tryInBrowser = true; render(); } }, '先在 Safari 裡試用（存的檔案不會出現在主畫面 App）'),
        ]
      : [
          filePicker('選取在學證明（PDF 或圖片）'),
          h('p', { class: 'muted center' }, '可一次選多個檔案。檔案只存在這支手機，不會上傳到任何地方。'),
          !platform.standalone && !platform.inApp && installCard(),
        ],
    rulesCard(),
  );
}

function rulesCard() {
  return h('details', { class: 'card' },
    h('summary', {}, '為什麼需要這個？（高鐵大學生優惠規定）'),
    h('ul', {},
      h('li', {}, '乘車時要攜帶本人實體學生證正本。'),
      h('li', {}, '學生證沒有當學期註冊章（或模糊、免蓋）時，要合併出示當學期的「在學證明」，紙本或', h('b', {}, '事先下載的電子版'), '都可以。'),
      h('li', {}, '列車上查票不受理連網登入系統查詢，請上車前先下載。'),
      h('li', {}, '不符規定要照章補票，並加收票價差額 50% 違約金。'),
    ),
    h('p', { class: 'muted' }, '規定以台灣高鐵官網最新公告為準。本工具與台灣高鐵無關。'),
  );
}

function inAppNotice() {
  return h('div', { class: 'card card-warn' },
    h('strong', {}, `你正在 ${platform.inAppName} 的內建瀏覽器裡`),
    h('p', {}, '這裡無法加到手機桌面，存的檔案也可能被清掉。請點右上角「⋯」選「以瀏覽器開啟」，',
      platform.isIOS ? '用 Safari 開啟。' : '用 Chrome 開啟。'),
  );
}

/* ---------- 安裝引導 ---------- */

function installCard() {
  if (platform.standalone) {
    return h('div', { class: 'card' }, h('strong', {}, '✓ 已從手機桌面開啟'), h('p', { class: 'muted' }, '可以離線使用。'));
  }
  if (platform.inApp) return inAppNotice();

  if (platform.isIOS) {
    return h('div', { class: 'card card-accent' },
      h('strong', {}, '第一步：先加到主畫面'),
      platform.isIOSOtherBrowser && h('p', { class: 'muted' }, '建議改用 Safari 操作，步驟最穩定。'),
      h('ol', { class: 'steps' },
        h('li', {}, '點 Safari 下方的「分享」按鈕（方框加向上箭頭）'),
        h('li', {}, '往下滑，選「加入主畫面」，再點「加入」'),
        h('li', {}, h('b', {}, '回到主畫面點新圖示打開，在那裡選取在學證明')),
      ),
      h('p', { class: 'note' }, '⚠️ iPhone 上 Safari 和主畫面 App 的儲存空間是分開的：在 Safari 存的檔案，從主畫面打開會看不到。刪掉主畫面圖示也會一起刪掉檔案，請保留原檔。'),
    );
  }

  if (state.installPrompt) {
    return h('div', { class: 'card card-accent' },
      h('strong', {}, '加到手機桌面，沒網路也打得開'),
      h('button', {
        class: 'btn btn-primary',
        onclick: async () => {
          const p = state.installPrompt;
          state.installPrompt = null;
          p.prompt();
          await p.userChoice.catch(() => {});
          render();
        },
      }, '＋ 加到手機桌面'),
    );
  }

  if (platform.isAndroid) {
    return h('div', { class: 'card card-accent' },
      h('strong', {}, '加到手機桌面'),
      platform.isSamsung
        ? h('ol', { class: 'steps' }, h('li', {}, '點下方選單「≡」'), h('li', {}, '選「新增頁面至」→「主畫面」'))
        : h('ol', { class: 'steps' }, h('li', {}, '點右上角「⋮」'), h('li', {}, '選「安裝應用程式」或「加到主畫面」')),
      h('p', { class: 'muted' }, '在瀏覽器裡存的檔案，加到桌面後一樣看得到。'),
    );
  }

  return h('div', { class: 'card' },
    h('strong', {}, '建議用手機開啟'),
    h('p', { class: 'muted' }, '這個工具是設計給手機在車上出示用的。電腦上也能存檔測試。'),
  );
}

/* ---------- 畫面：設定 ---------- */

function section(title, ...body) {
  return h('section', { class: 'card' }, h('h2', {}, title), ...body);
}

function renderManage() {
  const { docs, meta } = state;

  const fileList = h('ul', { class: 'files' },
    docs.map((doc, i) => h('li', {},
      h('div', { class: 'file-name' },
        h('span', {}, doc.kind === 'pdf' ? '📄' : '🖼️'),
        h('span', {}, doc.name),
        h('span', { class: 'muted' }, doc.kind === 'pdf' ? `${doc.pages.length} 頁` : '圖片'),
      ),
      h('div', { class: 'file-actions' },
        h('button', { class: 'btn-sm', disabled: i === 0, onclick: () => moveDoc(i, -1), 'aria-label': '上移' }, '↑'),
        h('button', { class: 'btn-sm', disabled: i === docs.length - 1, onclick: () => moveDoc(i, 1), 'aria-label': '下移' }, '↓'),
        h('button', { class: 'btn-sm', onclick: () => saveOriginal(doc) }, '下載原檔'),
        h('button', { class: 'btn-sm danger', onclick: () => removeDoc(doc) }, '刪除'),
      ),
    )),
  );

  const dateInput = h('input', {
    type: 'date', value: meta.expiry || '', class: 'input',
    onchange: (e) => updateMeta({ expiry: e.target.value || null }),
  });
  const semesterInput = h('input', {
    type: 'text', value: meta.semester || '', class: 'input', placeholder: guessSemester(),
    onchange: (e) => updateMeta({ semester: e.target.value.trim() || null }),
  });
  const status = expiryStatus(meta.expiry);

  return h('div', { class: 'manage' },
    h('header', { class: 'mbar' },
      docs.length ? h('a', { class: 'back', href: '#' }, '← 出示畫面') : h('a', { class: 'back', href: '#' }, '← 返回'),
      h('h1', {}, '設定'),
    ),

    section('在學證明檔案',
      docs.length ? fileList : h('p', { class: 'muted' }, '還沒有檔案。'),
      filePicker(docs.length ? '＋ 加入更多檔案' : '選取在學證明（PDF 或圖片）', docs.length ? 'btn' : 'btn btn-primary'),
      h('p', { class: 'muted' }, '出示時依上面的順序由上往下排列。'),
    ),

    section('學期與到期日',
      h('label', { class: 'field' }, h('span', {}, '這份證明是哪個學期'),
        h('div', { class: 'row' }, semesterInput,
          h('button', { class: 'btn-sm', onclick: () => updateMeta({ semester: guessSemester() }) }, '填入本學期'))),
      h('label', { class: 'field' }, h('span', {}, '到期日'), dateInput),
      h('div', { class: 'row wrap' },
        h('button', { class: 'chip', onclick: () => updateMeta({ expiry: nextOccurrence(3, 31) }) }, `上學期（${fmtDate(nextOccurrence(3, 31))}）`),
        h('button', { class: 'chip', onclick: () => updateMeta({ expiry: nextOccurrence(10, 31) }) }, `下學期（${fmtDate(nextOccurrence(10, 31))}）`),
      ),
      status && h('p', { class: `exp-inline exp-${status.level}` }, status.text),
      h('p', { class: 'muted' }, '快選日期請以台灣高鐵最新規定為準。剩 14 天內，出示畫面會顯示黃色提醒，過期顯示紅色。'),
    ),

    section('行事曆提醒',
      h('p', { class: 'muted' }, '到期前 7 天與前 1 天早上 9 點提醒你換新。'),
      h('button', { class: 'btn', disabled: !meta.expiry, onclick: () => downloadICS(meta.expiry) }, '📅 加入行事曆（.ics）'),
      meta.expiry && platform.isIOS && h('button', { class: 'link', onclick: () => openICSAsDataUrl(meta.expiry) }, '點了沒反應？換個方式開啟'),
      meta.expiry && !platform.isIOS && h('a', { class: 'btn', href: googleCalendarUrl(meta.expiry), target: '_blank', rel: 'noopener' }, 'Google 日曆新增（需連網）'),
      !meta.expiry && h('p', { class: 'muted' }, '請先設定到期日。'),
    ),

    section('加到手機桌面', installCard()),

    section('儲存與隱私',
      h('p', { id: 'storage-info', class: 'muted' }, '讀取中…'),
      h('ul', { class: 'muted' },
        h('li', {}, '檔案只存在這支手機的瀏覽器裡，不會上傳，本站也沒有任何廣告或追蹤碼。'),
        h('li', {}, '清除瀏覽器資料、刪除主畫面圖示，或手機空間不足時，檔案可能被刪除。', h('b', {}, '請保留原檔'), '，被清掉時打開 App 就能直接重選。'),
      ),
      docs.length > 0 && h('button', { class: 'btn danger', onclick: clearEverything }, '清除全部資料'),
    ),

    h('p', { class: 'muted center footer' }, '本工具與台灣高鐵無關'),
  );
}

async function fillStorageInfo() {
  const el = document.getElementById('storage-info');
  if (!el) return;
  const info = await db.storageInfo();
  const parts = [];
  if (info.persisted === true) parts.push('✓ 已取得持久化儲存（較不會被系統自動清除）');
  else if (info.persisted === false) parts.push('尚未取得持久化儲存：瀏覽器可能在空間不足時清除檔案');
  if (info.usage != null) parts.push(`目前使用約 ${(info.usage / 1024 / 1024).toFixed(1)} MB`);
  el.textContent = parts.join('・') || '此瀏覽器不提供儲存狀態資訊';
}

async function updateMeta(patch) {
  state.meta = await db.setMeta(patch);
  render();
}

async function moveDoc(i, dir) {
  const a = state.docs[i];
  const b = state.docs[i + dir];
  [a.order, b.order] = [b.order, a.order];
  await Promise.all([db.putDoc(a), db.putDoc(b)]);
  await loadState();
  render();
}

async function removeDoc(doc) {
  if (!confirm(`確定刪除「${doc.name}」？`)) return;
  await db.deleteDoc(doc.id);
  await loadState();
  render();
}

function saveOriginal(doc) {
  const url = URL.createObjectURL(new Blob([doc.original], { type: doc.mime }));
  const a = h('a', { href: url, download: doc.name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

async function clearEverything() {
  if (!confirm('確定清除所有檔案與設定？此動作無法復原。')) return;
  await db.clearAll();
  ls.del('everSaved');
  await loadState();
  go('view');
  render();
}

/* ---------- 主流程 ---------- */

async function loadState() {
  try {
    [state.docs, state.meta] = await Promise.all([db.listDocs(), db.getMeta()]);
    state.dbError = null;
  } catch (e) {
    state.dbError = e;
  }
  state.loaded = true;
}

function render() {
  revokeUrls();
  const r = route();
  let view;
  if (state.dbError) {
    view = h('div', { class: 'empty' },
      h('h1', {}, '無法使用本機儲存'),
      h('p', { class: 'lead' }, '這個瀏覽器（可能是無痕模式或內建瀏覽器）不允許儲存檔案。請改用 Safari 或 Chrome 一般模式開啟。'),
      platform.inApp && inAppNotice(),
    );
  } else if (r === 'manage') {
    view = renderManage();
  } else if (state.docs.length) {
    view = renderView();
  } else {
    view = renderEmpty();
  }

  document.body.classList.toggle('mode-view', r === 'view' && state.docs.length > 0);
  document.body.classList.toggle('mode-dark-shell', r === 'view');
  app.replaceChildren(view);

  if (r === 'view' && state.docs.length) requestWakeLock();
  else releaseWakeLock();
  if (r === 'manage') fillStorageInfo();
  window.scrollTo(0, 0);
}

window.addEventListener('hashchange', render);
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  state.installPrompt = e;
  if (state.loaded && (route() === 'manage' || !state.docs.length)) render();
});
window.addEventListener('appinstalled', () => {
  state.installPrompt = null;
  toast('已加到手機桌面 ✓');
});

const updateSW = registerSW({
  onNeedRefresh() { toast('有新版本可用', '更新', () => updateSW(true)); },
  onOfflineReady() { toast('✓ 已可離線使用，進隧道也打得開'); },
});

await loadState();
render();
