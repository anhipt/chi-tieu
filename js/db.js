// Lưu dữ liệu ngay trên máy (IndexedDB). Không cần server.
// Thiết kế để sau này thêm đồng bộ / nhận SMS: mọi thay đổi đi qua put/del và có updatedAt.
const DB_NAME = 'chitieu';
const VERSION = 1;
const STORES = ['tx', 'wallets', 'goals', 'categories', 'meta'];
let dbp;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const s of STORES) {
        if (!db.objectStoreNames.contains(s)) {
          const os = db.createObjectStore(s, { keyPath: 'id' });
          if (s === 'tx') os.createIndex('date', 'date');
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

function run(store, mode, fn) {
  return open().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const os = t.objectStore(store);
    let result;
    Promise.resolve(fn(os)).then((r) => { result = r; });
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}
const reqP = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export const db = {
  all: (store) => run(store, 'readonly', (os) => reqP(os.getAll())),
  get: (store, id) => run(store, 'readonly', (os) => reqP(os.get(id))),
  put: (store, obj) => run(store, 'readwrite', (os) => { obj.updatedAt = Date.now(); os.put(obj); return obj; }),
  putMany: (store, arr) => run(store, 'readwrite', (os) => { arr.forEach((o) => os.put(o)); return arr.length; }),
  del: (store, id) => run(store, 'readwrite', (os) => { os.delete(id); }),
  clear: (store) => run(store, 'readwrite', (os) => { os.clear(); }),
};

export async function getMeta(key, fallback) {
  const r = await db.get('meta', key);
  return r ? r.value : fallback;
}
export function setMeta(key, value) { return db.put('meta', { id: key, value }); }

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export async function exportAll() {
  const out = { app: 'chitieu', version: 1, exportedAt: new Date().toISOString() };
  for (const s of STORES) out[s] = await db.all(s);
  return out;
}
export async function importAll(data) {
  if (!data || data.app !== 'chitieu') throw new Error('File không phải bản sao lưu của app');
  for (const s of STORES) {
    if (Array.isArray(data[s])) { await db.clear(s); await db.putMany(s, data[s]); }
  }
}
export async function wipeAll() { for (const s of STORES) await db.clear(s); }

export async function requestPersist() {
  try { if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist(); } catch (e) { /* bỏ qua */ }
  return false;
}
