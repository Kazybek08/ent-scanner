// Хранилище в памяти iPhone (IndexedDB). Всё остаётся на телефоне, без интернета и серверов.
const NAME = 'ent-scanner';
const VERSION = 3;          // 2 — недельные тесты (wtests, wsheets); 3 — школа: кураторы и очередь отправки
let dbPromise;

function open() {
  return (dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('students')) db.createObjectStore('students', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('tests')) db.createObjectStore('tests', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('results')) {
        const s = db.createObjectStore('results', { keyPath: 'id' });
        s.createIndex('testId', 'testId');
      }
      if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });
      // недельные тесты с рукописными ответами
      if (!db.objectStoreNames.contains('wtests')) db.createObjectStore('wtests', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('wsheets')) {
        const s = db.createObjectStore('wsheets', { keyPath: 'id' });
        s.createIndex('testId', 'testId');
      }
      // школа (Google Таблица): кураторы и очередь изменений, которые ещё не отправлены
      if (!db.objectStoreNames.contains('curators')) db.createObjectStore('curators', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('outbox')) db.createObjectStore('outbox', { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}

// Эти разделы общие для школы: каждое изменение сразу попадает в очередь отправки (outbox) той же операцией.
export const SYNCED = ['students', 'tests', 'results', 'wtests', 'wsheets', 'curators'];

async function run(store, mode, fn, outboxFn = null) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(outboxFn ? [store, 'outbox'] : store, mode);
    const s = tx.objectStore(store);
    let out;
    if (outboxFn) outboxFn(tx.objectStore('outbox'));
    Promise.resolve(fn(s)).then(r => { out = r; });
    tx.oncomplete = () => resolve(out instanceof IDBRequest ? out.result : out);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

const mark = (store, ids, deleted = false) => (SYNCED.includes(store)
  ? o => {
    const at = Date.now();
    for (const id of ids) o.put({ key: `${store}:${id}`, store, id, deleted, at });
    // сообщаем разделу «Школа»: изменения (кроме результатов) он отправит сам, когда есть интернет
    if (typeof document !== 'undefined') setTimeout(() => document.dispatchEvent(new CustomEvent('outboxchange', { detail: store })), 0);
  }
  : null);

export const db = {
  all: store => run(store, 'readonly', s => s.getAll()),
  get: (store, key) => run(store, 'readonly', s => s.get(key)),
  put: (store, value) => run(store, 'readwrite', s => s.put(value), mark(store, [value.id])),
  putMany: (store, values) => run(store, 'readwrite', s => { for (const v of values) s.put(v); }, mark(store, values.map(v => v.id))),
  del: (store, key) => run(store, 'readwrite', s => s.delete(key), mark(store, [key], true)),
  // пришло с сервера школы — в очередь отправки не ставим
  putRemote: (store, values) => run(store, 'readwrite', s => { for (const v of values) s.put(v); }),
  delRemote: (store, keys) => run(store, 'readwrite', s => { for (const k of keys) s.delete(k); }),
  outbox: () => run('outbox', 'readonly', s => s.getAll()),
  unmark: keys => run('outbox', 'readwrite', s => { for (const k of keys) s.delete(k); }),
  byIndex: (store, index, value) => run(store, 'readonly', s => s.index(index).getAll(value)),
  countByIndex: (store, index, value) => run(store, 'readonly', s => s.index(index).count(value)),
};

const STORES = ['students', 'tests', 'results', 'settings', 'wtests', 'wsheets', 'curators'];

/** Всё содержимое — для резервной копии. */
export async function dumpAll() {
  const out = {};
  for (const s of STORES) out[s] = await db.all(s);
  return out;
}

/** Заменить всё содержимое одной операцией: либо восстановится всё, либо ничего не изменится. */
export async function replaceAll(dump) {
  const database = await open();
  return new Promise((resolve, reject) => {
    const tx = database.transaction(STORES, 'readwrite');
    for (const s of STORES) {
      const store = tx.objectStore(s);
      store.clear();
      for (const v of dump[s] ?? []) store.put(v);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function getSetting(key, fallback = null) {
  const r = await db.get('settings', key);
  return r ? r.value : fallback;
}
export const setSetting = (key, value) => db.put('settings', { key, value });

/** Просим систему не удалять данные при нехватке места (Safari разрешает это установленному на экран «Домой» приложению). */
export async function requestPersistence() {
  try {
    if (navigator.storage?.persisted && await navigator.storage.persisted()) return true;
    return navigator.storage?.persist ? await navigator.storage.persist() : false;
  } catch { return false; }
}

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
