// IndexedDB：存檔案本體（ArrayBuffer，比 Blob 在舊版 iOS 上更穩）與設定
import { openDB } from 'idb';

const dbPromise = openDB('student-pass', 1, {
  upgrade(db) {
    db.createObjectStore('docs', { keyPath: 'id' });
    db.createObjectStore('kv');
  },
});

export async function listDocs() {
  const all = await (await dbPromise).getAll('docs');
  return all.sort((a, b) => a.order - b.order);
}
export async function putDoc(doc) {
  return (await dbPromise).put('docs', doc);
}
export async function deleteDoc(id) {
  return (await dbPromise).delete('docs', id);
}
export async function getMeta() {
  return (await (await dbPromise).get('kv', 'meta')) || {};
}
export async function setMeta(patch) {
  // 讀取與寫入放在同一個交易裡：連續快速修改時不會互相蓋掉
  const tx = (await dbPromise).transaction('kv', 'readwrite');
  const meta = { ...((await tx.store.get('meta')) || {}), ...patch };
  await tx.store.put(meta, 'meta');
  await tx.done;
  return meta;
}
export async function clearAll() {
  const db = await dbPromise;
  await db.clear('docs');
  await db.clear('kv');
}

// 申請持久化儲存，降低空間不足時被瀏覽器自動清除的機率
export async function requestPersist() {
  try {
    if (navigator.storage?.persisted && (await navigator.storage.persisted())) return true;
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}
export async function storageInfo() {
  const info = { persisted: null, usage: null };
  try { info.persisted = await navigator.storage?.persisted?.(); } catch {}
  try { info.usage = (await navigator.storage?.estimate?.())?.usage ?? null; } catch {}
  return info;
}
