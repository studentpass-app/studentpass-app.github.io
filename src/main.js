import './style.css';
import { registerSW } from 'virtual:pwa-register';
import * as db from './db.js';
import { platform } from './platform.js';
import { downloadICS, googleCalendarUrl } from './ics.js';
import { daysUntil, nextOccurrence, fmtDate } from './dates.js';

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
// 導覽只保留一層歷史：主畫面 →（進設定）→ 設定。
// 在主畫面按返回鍵就離開 App 回到手機桌面；在設定頁按返回鍵回主畫面。
const HOME = () => location.pathname + location.search;
function openManage(e) {
  e?.preventDefault();
  if (route() === 'manage') return;
  history.pushState({ fromView: true }, '', '#/manage');
  render();
}
function backToView(e) {
  e?.preventDefault();
  if (history.state?.fromView) { history.back(); return; } // 觸發 hashchange → render
  history.replaceState(null, '', HOME());
  render();
}


function revokeUrls() {
  state.objectUrls.forEach((u) => URL.revokeObjectURL(u));
  state.objectUrls = [];
}
function blobUrl(data, mime) {
  const u = URL.createObjectURL(new Blob([data], { type: mime }));
  state.objectUrls.push(u);
  return u;
}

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

async function addFiles(fileList, { replace = false } = {}) {
  const files = [...fileList];
  if (!files.length) return;
  const errors = [];
  const oldIds = replace ? state.docs.map((d) => d.id) : [];
  // 急救重選（曾經存過）時不要跳去設定，可能正在驗票
  const firstSave = !state.docs.length && ls.get('everSaved') !== '1';
  let added = 0;
  let order = state.docs.reduce((m, d) => Math.max(m, d.order), 0);
  for (const [i, file] of files.entries()) {
    const label = files.length > 1 ? `（${i + 1}/${files.length}）` : '';
    try {
      setBusy(`${label}讀取 ${file.name}…`);
      const doc = await processFile(file, label);
      doc.order = ++order;
      doc.addedAt = Date.now();
      await db.putDoc(doc);
      added++;
    } catch (e) {
      errors.push(`${file.name}：${e.message || e}`);
    }
  }
  // 更換：新檔成功存好才刪舊檔，失敗時保留原本的證明
  if (added) for (const id of oldIds) await db.deleteDoc(id);
  setBusy(null);
  await loadState();
  if (state.docs.length) {
    ls.set('everSaved', '1');
    const persisted = await db.requestPersist();
    state.persisted = persisted;
  }
  if (errors.length) alert(`以下檔案無法加入：\n\n${errors.join('\n')}`);
  else toast(replace ? '已更換 ✓' : '已存到這支手機 ✓');
  // 第一次存好且還沒設到期日：帶去設定到期日（出示畫面不顯示到期狀態，避免被查票人員看到）
  if (firstSave && state.docs.length && !state.meta.expiry && route() !== 'manage') {
    history.replaceState(null, '', HOME());
    history.pushState({ fromView: true }, '', '#/manage');
  }
  render();
  if (route() === 'manage' && !state.meta.expiry) document.getElementById('expiry-group')?.scrollIntoView({ block: 'center' });
}

function filePicker(label, cls = 'btn btn-primary', opts = {}) {
  const input = h('input', {
    type: 'file',
    accept: 'application/pdf,.pdf,image/*,.heic,.heif',
    multiple: true,
    hidden: true,
    onchange: (e) => { addFiles(e.target.files, opts); e.target.value = ''; },
  });
  return h('label', { class: cls }, input, label);
}

/* ---------- 圖示 ---------- */

const ICONS = {
  doc: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
  chev: '<path d="m9 6 6 6-6 6"/>',
  back: '<path d="m15 6-6 6 6 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18"/>',
  book: '<path d="M4 19V5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M8 7h7"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  check: '<path d="m5 12 5 5L20 7"/>',
  alert: '<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>',
  id: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="12" r="2"/><path d="M14 10h4M14 14h3"/>',
  share: '<path d="M12 3v12M8 7l4-4 4 4"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
};
function icon(name) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('class', 'i');
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = ICONS[name];
  return s;
}

/* ---------- 到期狀態 ---------- */

function expiryStatus(expiry) {
  if (!expiry) return null;
  const d = daysUntil(expiry);
  if (d < 0) return { level: 'expired', d, short: `已過期 ${-d} 天・請更新證明`, text: `已過期 ${-d} 天` };
  if (d === 0) return { level: 'soon', d, short: '今天到期・記得換新', text: '今天到期' };
  if (d <= 14) return { level: 'soon', d, short: `剩 ${d} 天到期・記得換新`, text: `剩 ${d} 天到期` };
  return { level: 'ok', d, short: `有效・剩 ${d} 天`, text: `有效・剩 ${d} 天` };
}

/* ---------- 畫面：出示 ---------- */

function renderView() {
  const { meta, docs } = state;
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
    h('div', { class: 'vtop' },
      h('div', { class: 'tab-warn', role: 'note' },
        icon('id'), h('span', {}, '驗票須同步出示', h('b', {}, '實體學生證正本')),
        h('a', { class: 'tab-gear', href: '#/manage', 'aria-label': '設定', onclick: openManage }, icon('gear')),
      ),
    ),
    pages,
  );
}

/* ---------- 畫面：首頁／急救 ---------- */

function hero() {
  return h('header', { class: 'hero' },
    h('img', { src: 'icons/icon-192.png', alt: '', width: 84, height: 84 }),
    h('h1', {}, '在學證明隨身夾'),
  );
}

function renderEmpty() {
  const everSaved = ls.get('everSaved') === '1';
  const isPhone = platform.isIOS || platform.isAndroid;
  // 手機上只要不是從桌面圖示打開，第一步一律先加到桌面
  const needsInstall = isPhone && !platform.standalone && !platform.inApp && !state.tryInBrowser;

  if (everSaved && !platform.inApp) {
    // 快取遺失急救畫面：不顯示錯誤，直接給大按鈕重選原檔（離線也能用）
    return h('div', { class: 'content rescue' },
      filePicker([
        h('span', { class: 'icon-chip' }, icon('doc')),
        h('span', { class: 'rescue-title' }, '檔案未設定或已被系統清除'),
        h('span', { class: 'rescue-sub' }, '點此重新選取原檔'),
      ], 'rescue-btn'),
      h('p', { class: 'muted center' }, '原檔通常在「檔案」App 或下載資料夾裡。沒有網路也能重新選取。'),
      h('a', { class: 'link center', href: '#/manage', onclick: openManage }, '設定'),
    );
  }

  let main;
  if (platform.inApp) main = inAppGuide();
  else if (needsInstall) {
    main = [
      installBlock(),
      h('button', { class: 'link center', onclick: () => { state.tryInBrowser = true; render(); } },
        platform.isIOS ? '先在 Safari 裡試用（存的檔案不會出現在主畫面 App）' : '先在瀏覽器裡試用'),
    ];
  } else {
    main = [
      filePicker([icon('plus'), '選取在學證明（PDF 或圖片）']),
      !isPhone && !platform.standalone && h('div', { class: 'panel' },
        h('b', {}, '建議用手機開啟'),
        h('p', { class: 'muted' }, '這個工具是設計給手機在車上出示用的。電腦上也能存檔測試。')),
    ];
  }

  return h('div', {}, hero(), h('div', { class: 'content' }, main, rulesCard()));
}

function rulesCard() {
  const img = (src, alt, w, hgt) => h('img', { class: 'rules-img', src, alt, width: w, height: hgt, loading: 'lazy' });
  return h('details', { class: 'rules' },
    h('summary', {}, h('span', { class: 'icon-chip' }, icon('book')), '高鐵／台鐵大學生優惠規定', h('span', { class: 'chev' }, icon('chev'))),
    h('div', { class: 'rules-body' },
      h('h3', { class: 'rules-label' }, '台灣高鐵'),
      img('img/thsr-rules.jpg', '台灣高鐵「搭乘及相關注意事項」截圖：乘車應攜帶本人實體學生證正本；若無當學期註冊章，須合併出示當學期在學證明，得為紙本或事先下載之電子版；列車上查驗票時不受理連網登入系統，請於上車前先行下載。', 1080, 1380),
      h('h3', { class: 'rules-label' }, '臺鐵'),
      img('img/tra-rules.jpg', '臺鐵「乘車及查驗規定」截圖：須攜帶本人有效學生證正本；如未蓋註冊章，應另備當學期在學證明佐證，得以紙本、電子檔或於查驗時連網出示。', 1080, 952),
      h('p', { class: 'muted rules-note' }, '規定以台灣高鐵、臺鐵公司官網最新公告為準。本工具與台灣高鐵、臺鐵公司無關。'),
    ),
  );
}

/* ---------- 在 LINE／FB／IG 裡打開：教學改用 Safari／Chrome ---------- */

function tlStep(n, text, mock) {
  return h('li', { class: 'tl' }, h('span', { class: 'dot' }, n), h('div', { class: 'tl-body' }, h('div', { class: 'tl-text' }, text), mock));
}

function inAppGuide() {
  const browser = platform.isIOS ? 'Safari' : 'Chrome';
  const dots = platform.isIOS ? '⋯' : '⋮';
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(location.origin + location.pathname);
      toast(`已複製網址，打開 ${browser} 貼上即可`);
    } catch {
      toast('無法自動複製，請長按上方網址複製');
    }
  };
  return h('section', { class: 'panel' },
    h('div', { class: 'panel-head' }, h('span', { class: 'tag' }, '第一步'), h('b', {}, `改用 ${browser} 打開`)),
    h('p', { class: 'muted' }, `${platform.inAppName || 'App'} 的內建瀏覽器沒辦法加到桌面，存的檔案也可能被清掉。`),
    h('ol', { class: 'timeline' },
      tlStep(1, `點右上角的「${dots}」`,
        h('div', { class: 'mock' }, h('span', { class: 'url' }, location.host), h('span', { class: 'hl' }, dots))),
      tlStep(2, `選「以外部瀏覽器開啟」或「在 ${browser} 中開啟」`,
        h('div', { class: 'menu' }, h('div', {}, '複製連結'), h('div', { class: 'on' }, `在 ${browser} 中開啟`), h('div', {}, '分享…'))),
      tlStep(3, `在 ${browser} 裡${platform.isIOS ? '加入主畫面' : '加到手機桌面'}`, null),
    ),
    h('button', { class: 'btn', style: 'margin-top:14px', onclick: copy }, '找不到？複製網址'),
  );
}

/* ---------- 加到桌面 ---------- */

function installBlock() {
  if (platform.isIOS) {
    // iPhone 沒有一鍵安裝，只能從 Safari 的分享選單加
    return h('section', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('span', { class: 'tag' }, '第一步'), h('b', {}, '先加到主畫面')),
      platform.isIOSOtherBrowser && h('p', { class: 'muted' }, '建議改用 Safari 操作，步驟最穩定。'),
      h('ol', { class: 'timeline' },
        tlStep(1, ['點 Safari 的「分享」', h('span', { class: 'inline-icon' }, icon('share'))], null),
        tlStep(2, '往下滑，選「加入主畫面」', null),
        tlStep(3, h('b', {}, '從主畫面的「驗票囉」打開，再選在學證明'), null),
      ),
      h('p', { class: 'note' }, 'Safari 和主畫面 App 的儲存空間是分開的：在 Safari 存的檔案，從主畫面打開會看不到。'),
    );
  }

  if (state.installPrompt) {
    return [
      h('button', {
        class: 'btn btn-primary',
        onclick: async () => {
          const p = state.installPrompt;
          state.installPrompt = null;
          p.prompt();
          await p.userChoice.catch(() => {});
          render();
        },
      }, icon('plus'), '加到手機桌面'),
      h('p', { class: 'muted center' }, '加好後從桌面的「驗票囉」打開，再選取在學證明。'),
    ];
  }

  // 還沒收到一鍵安裝事件（或瀏覽器不支援）：只給一行文字
  return h('section', { class: 'panel' },
    h('div', { class: 'panel-head' }, h('span', { class: 'tag' }, '第一步'), h('b', {}, '先加到手機桌面')),
    h('p', {}, platform.isSamsung
      ? '點下方選單「≡」→「新增頁面至」→「主畫面」。'
      : '點右上角「⋮」→「安裝應用程式」或「加到主畫面」。'),
    h('p', { class: 'muted' }, '加好後從桌面的「驗票囉」打開，再選取在學證明。'),
  );
}

/* ---------- 畫面：設定 ---------- */

function docSummary(docs) {
  if (docs.length > 1) return `${docs.length} 個檔案・已存在這支手機`;
  const d = docs[0];
  return d.kind === 'pdf' ? `PDF・${d.pages.length} 頁・已存在這支手機` : '圖片・已存在這支手機';
}

function renderManage() {
  const { docs, meta } = state;
  const status = expiryStatus(meta.expiry);
  const sem1 = nextOccurrence(3, 31);
  const sem2 = nextOccurrence(10, 31);

  let docBlock;
  if (docs.length) {
    const first = docs[0];
    const p = first.kind === 'pdf' ? first.pages[0] : { data: first.original, mime: first.mime };
    docBlock = h('section', { class: 'panel doc-card' },
      h('img', { class: 'thumb', src: blobUrl(p.data, p.mime), alt: '' }),
      h('div', { class: 'doc-meta' }, h('b', {}, '在學證明'), h('span', {}, docSummary(docs))),
      filePicker('更換', 'btn-sm', { replace: true }),
    );
  } else {
    docBlock = filePicker([icon('plus'), '選取在學證明（PDF 或圖片）']);
  }

  const segBtn = (date, label, md) => h('button', {
    class: meta.expiry === date ? 'on' : null,
    'aria-pressed': meta.expiry === date ? 'true' : 'false',
    onclick: () => setExpiry(date),
  }, label, h('small', {}, `${md} 到期`));

  return h('div', {},
    h('nav', { class: 'topbar' }, h('a', { class: 'back', href: './', onclick: backToView }, icon('back'), docs.length ? '出示畫面' : '返回')),
    h('h1', { class: 'big-title' }, '設定'),
    h('div', { class: 'content' },
      docBlock,

      h('div', { class: 'group-label' }, '到期日'),
      h('section', { class: 'group', id: 'expiry-group' },
        docs.length > 0 && !meta.expiry && h('div', { class: 'expiry-hint' }, icon('cal'), '設定到期日，到期前提醒你換新'),
        h('label', { class: 'grow' }, h('span', { class: 'icon-chip' }, icon('cal')), h('span', { class: 'grow-label' }, '到期日'),
          h('input', {
            type: 'date', class: 'val-input', value: meta.expiry || '',
            onchange: (e) => setExpiry(e.target.value || null),
          })),
        h('div', { class: 'seg', role: 'group', 'aria-label': '快速設定到期日' },
          segBtn(sem1, '第 1 學期證明', '3/31'),
          segBtn(sem2, '第 2 學期證明', '10/31'),
        ),
        h('div', { class: 'status-wrap' },
          status && h('span', { class: `status status-${status.level}` }, icon(status.level === 'ok' ? 'check' : 'alert'), status.text),
          h('p', { class: 'group-note' }, '高鐵、台鐵規定：第 1 學期證明有效至 3/31，第 2 學期至 10/31。'),
        ),
        meta.expiry && h('button', { class: 'grow cal-row', onclick: () => showCalendarPrompt(meta.expiry) },
          h('span', { class: 'icon-chip' }, icon('cal')), '加到行事曆提醒', h('span', { class: 'chev' }, icon('chev'))),
      ),

      h('div', { class: 'group-label' }, '隱私'),
      h('section', { class: 'group' },
        h('div', { class: 'grow' }, h('span', { class: 'icon-chip' }, icon('lock')),
          h('div', { class: 'grow-text' }, '檔案只存在這支手機，不會上傳，也沒有廣告或追蹤碼',
            h('small', {}, '清除瀏覽器資料或刪除桌面圖示時檔案會消失，請保留原檔。'),
            h('small', { id: 'storage-info' }, ''))),
        docs.length > 0 && h('button', { class: 'grow danger', onclick: clearEverything },
          h('span', { class: 'icon-chip', style: 'background:transparent;color:inherit' }, icon('trash')), '清除全部資料'),
      ),

      h('p', { class: 'muted center footer' }, '本工具與台灣高鐵、臺鐵公司無關', h('br'), '由 xingyue0414 製作・',
        h('a', { href: 'https://github.com/xingyue0414/student-pass', target: '_blank', rel: 'noopener' }, 'GitHub')),
    ),
  );
}

async function fillStorageInfo() {
  const el = document.getElementById('storage-info');
  if (!el) return;
  const info = await db.storageInfo();
  const parts = [];
  if (info.persisted === true) parts.push('已取得持久化儲存');
  else if (info.persisted === false) parts.push('尚未取得持久化儲存');
  if (info.usage != null) parts.push(`使用約 ${(info.usage / 1024 / 1024).toFixed(1)} MB`);
  el.textContent = parts.join('・');
}

async function setExpiry(expiry) {
  const changed = expiry && expiry !== state.meta.expiry;
  await updateMeta({ expiry });
  if (changed) showCalendarPrompt(expiry);
}

// 設定到期日後詢問要不要加到行事曆（按鈕點擊本身就是使用者手勢，下載不會被擋）
function showCalendarPrompt(expiry) {
  const close = () => sheet.remove();
  const done = () => { close(); toast('已送出行事曆提醒'); };
  // Android：Google 日曆網頁版（需要網路）；iPhone：行事曆檔（離線也能用）
  const offline = platform.isAndroid && !navigator.onLine;
  const primary = offline
    ? h('p', { class: 'note' }, '目前沒有網路，Google 日曆需要連網。連上網路後，可以在設定頁點「加到行事曆提醒」再加一次。')
    : platform.isAndroid
    ? h('a', { class: 'btn btn-primary', href: googleCalendarUrl(expiry), target: '_blank', rel: 'noopener', onclick: done }, '加入 Google 日曆')
    : h('button', { class: 'btn btn-primary', onclick: () => { downloadICS(expiry); done(); } }, '加入行事曆');
  const sheet = h('div', { class: 'sheet-backdrop', onclick: (e) => { if (e.target === sheet) close(); } },
    h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'cal-title' },
      h('h2', { id: 'cal-title' }, h('span', { class: 'icon-chip' }, icon('cal')), '要加到行事曆嗎？'),
      h('p', { class: 'muted' }, platform.isAndroid
        ? `到期日 ${fmtDate(expiry)}。會打開 Google 日曆，按「儲存」就完成。`
        : `到期日 ${fmtDate(expiry)}。到期前 7 天與前 1 天早上 9 點會提醒你換新的在學證明。`),
      primary,
      h('button', { class: 'btn', onclick: close }, '不用了'),
    ),
  );
  document.body.append(sheet);
}

async function updateMeta(patch) {
  state.meta = await db.setMeta(patch);
  render();
}

async function clearEverything() {
  if (!confirm('確定清除所有檔案與設定？此動作無法復原。')) return;
  await db.clearAll();
  ls.del('everSaved');
  await loadState();
  history.replaceState(null, '', HOME());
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
    view = h('div', {}, hero(), h('div', { class: 'content' },
      platform.inApp
        ? inAppGuide()
        : h('section', { class: 'panel' },
            h('b', {}, '無法使用本機儲存'),
            h('p', { class: 'muted' }, '這個瀏覽器（可能是無痕模式）不允許儲存檔案。請改用 Safari 或 Chrome 一般模式開啟。')),
    ));
  } else if (r === 'manage') {
    view = renderManage();
  } else if (state.docs.length) {
    view = renderView();
  } else {
    view = renderEmpty();
  }

  const viewing = r === 'view' && state.docs.length > 0 && !state.dbError;
  document.body.classList.toggle('mode-view', viewing);
  for (const m of document.querySelectorAll('meta[name=theme-color]')) {
    m.dataset.base ??= m.content;
    m.content = viewing ? '#FDE047' : m.dataset.base;
  }
  app.replaceChildren(view);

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
  toast('已加到手機桌面 ✓ 請從桌面圖示打開');
});

const updateSW = registerSW({
  onNeedRefresh() { toast('有新版本可用', '更新', () => updateSW(true)); },
  onOfflineReady() { toast('✓ 已可離線使用，進隧道也打得開'); },
});

await loadState();
render();
