// Школа: подключение телефона к Google Таблице школы (server/Code.gs), вход по роли и PIN, обмен данными.
// Открытый режим (OPEN_ACCESS в Code.gs, для своего центра): без входа — все телефоны равны, всё уходит само.
// Без подключения приложение работает как раньше — всё только на этом телефоне.
// Фото и вырезки ответов никуда не уходят: школе отправляются только баллы и оценки.
import { db, getSetting, setSetting, SYNCED } from './db.js';

export const ADMIN = 'admin';
// Результаты уходят только по кнопке «Отправить результаты завучу»; остальное — сразу, когда есть интернет.
export const RESULT_STORES = ['results', 'wsheets'];
const BLOB_FIELDS = { results: ['photo'], wsheets: ['crops', 'solutions', 'thumb'] };
const BATCH = 60;                         // записей за один запрос
const BATCH_BYTES = 2_500_000;            // и не больше ~2,5 МБ

// ---------- состояние ----------
export const getSchool = () => getSetting('school', null);       // { url, name, logo? }
export const getSession = () => getSetting('session', null);     // { id, role, name, groups, pin, open? }
/** Открытый режим: телефон сразу участник, результаты отправляются сами. */
export const isOpen = async () => !!(await getSession())?.open;

/** Постоянный номер этого телефона — им подписываются его изменения в таблице. */
export async function deviceId() {
  let id = await getSetting('deviceId', null);
  if (!id) { id = `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`; await setSetting('deviceId', id); }
  return id;
}
/** Имя телефона в таблице: «iPhone» + последние знаки номера, чтобы различать телефоны. */
const deviceName = id => `${/iPhone/.test(globalThis.navigator?.userAgent ?? '') ? 'iPhone' : 'Телефон'} ${id.slice(-4)}`;
export async function mode() {
  const [school, session] = await Promise.all([getSchool(), getSession()]);
  if (!school) return 'local';
  return session ? session.role : 'guest';
}

/** Ссылка школы (…?school=<адрес скрипта>) или сам адрес скрипта → адрес скрипта либо null. */
export function schoolUrlFrom(text) {
  let s = String(text ?? '').trim();
  if (!s) return null;
  try {
    const u = new URL(s);
    const p = u.searchParams.get('school');
    if (p) s = p;
  } catch { return null; }
  if (/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(s)) return s;
  if (/^http:\/\/(localhost|127\.0\.0\.1):\d+\/?$/.test(s)) return s;          // тестовая школа на ноутбуке
  return null;
}

// ---------- запросы ----------
export class SchoolError extends Error {
  constructor(code) { super(code); this.code = code; }
}

async function call(action, body = {}, auth = undefined) {
  const school = await getSchool();
  if (!school) throw new SchoolError('notConnected');
  return callUrl(school.url, action, body, auth === undefined ? await authOf() : auth);
}

async function authOf() {
  const s = await getSession();
  return s ? { user: s.id, pin: s.pin, name: s.name } : null;
}

async function callUrl(url, action, body, auth) {
  let res;
  try {
    // text/plain — без предварительного запроса CORS, Apps Script такой принимает
    res = await fetch(url, { method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, auth, ...body }) });
  } catch { throw new SchoolError('offline'); }
  if (!res.ok) throw new SchoolError('server');
  let json;
  try { json = await res.json(); } catch { throw new SchoolError('server'); }
  if (!json.ok) throw new SchoolError(json.error || 'server');
  return json;
}

/** Подключить телефон к школе: проверяем ссылку и запоминаем название школы. */
export async function connect(url) {
  const res = await callUrl(url, 'hello', {}, null);
  const old = await getSchool();
  await setSetting('school', { url, name: res.school.name, logo: res.school.logo ?? null, open: !!res.open });
  if (old?.url !== url) { await setSetting('session', null); await setSetting('syncSince', 0); }
  // открытый режим: входить не нужно — телефон сразу участник
  if (res.open) {
    const id = await deviceId();
    await setSetting('session', { id, role: 'admin', name: deviceName(id), groups: [], pin: '-', open: true });
  }
  return res;
}

/** Список кураторов для экрана входа (без PIN). */
export async function hello() {
  const school = await getSchool();
  const res = await callUrl(school.url, 'hello', {}, null);
  await setSetting('school', { ...school, name: res.school.name, logo: res.school.logo ?? null });
  return res;
}

export async function login(userId, pin) {
  const res = await call('login', {}, { user: userId, pin: String(pin) });
  await setSetting('session', { ...res.user, pin: String(pin) });
  await setSetting('syncSince', 0);
  return res.user;
}

export async function logout() { await setSetting('session', null); }
export async function disconnect() { await setSetting('session', null); await setSetting('school', null); await setSetting('syncSince', 0); }

export const issueIds = count => call('issueIds', { count }).then(r => r.ids);
export const issueCode = () => call('issueCode').then(r => r.code);
export const setPin = (pin, target) => call('setPin', { pin: String(pin), target });

// ---------- запись ↔ строка школы ----------
function toB64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function fromB64(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
async function sha(bytes) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...d.slice(0, 16)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/** Локальная запись → { record, files } для отправки: без фото и вырезок, рисунки тестов — отдельными файлами. */
export async function toWire(store, rec) {
  const data = { ...rec };
  for (const f of BLOB_FIELDS[store] ?? []) delete data[f];
  delete data.syncedAt; delete data.syncedBy;               // служебные пометки телефона
  const files = [];
  if (store === 'wtests') {
    data.questions = await Promise.all((rec.questions ?? []).map(async q => {
      const out = { ...q };
      for (const k of ['image', 'keyImage']) {
        const img = q[k];
        if (!img) continue;
        if (!img.blob) { out[k] = img.file ? { file: img.file, w: img.w, h: img.h, type: img.type } : null; continue; }
        const bytes = new Uint8Array(await img.blob.arrayBuffer());
        const file = await sha(bytes);
        files.push({ collection: 'files', id: file, data: { type: img.blob.type || 'image/png', b64: toB64(bytes) } });
        out[k] = { file, w: img.w, h: img.h, type: img.blob.type || 'image/png' };
      }
      return out;
    }));
  }
  if (store === 'curators') delete data.pinHash;
  return { record: { collection: store, id: rec.id, data }, files };
}

/** Строка школы → локальная запись: фото и вырезки, которые есть на телефоне, сохраняются; рисунки — из файлов. */
export function fromWire(store, data, local, files = {}) {
  const rec = { ...data };
  for (const f of BLOB_FIELDS[store] ?? []) if (local?.[f] !== undefined) rec[f] = local[f];
  if (store === 'wtests') {
    rec.questions = (data.questions ?? []).map((q, i) => {
      const out = { ...q };
      for (const k of ['image', 'keyImage']) {
        const ref = q[k];
        if (!ref?.file) continue;
        const f = files[ref.file];
        const old = local?.questions?.[i]?.[k];
        const blob = f ? new Blob([fromB64(f.b64)], { type: f.type || ref.type || 'image/png' })
          : (old?.file === ref.file || (old?.blob && !old.file)) ? old.blob : null;
        out[k] = { blob, w: ref.w, h: ref.h, file: ref.file };
      }
      return out;
    });
  }
  return rec;
}

// ---------- обмен ----------
/** Забрать изменения школы: тесты, ученики, кураторы, результаты (что разрешено роли). */
export async function pull() {
  const since = (await getSetting('syncSince', 0)) || 0;
  const res = await call('pull', { since });
  const dirty = new Set((await db.outbox()).map(o => o.key));
  const files = Object.fromEntries((res.data.files ?? []).map(f => [f.id, f.data]));
  const school = res.data.school?.find(r => r.id === 'main');
  if (school && !school.deleted) {
    const cur = await getSchool();
    await setSetting('school', { ...cur, name: school.data.name ?? cur.name, logo: school.data.logo ?? cur.logo ?? null });
  }
  let changed = 0;
  for (const store of SYNCED) {
    const rows = res.data[store] ?? [];
    const put = [], del = [];
    for (const r of rows) {
      if (dirty.has(`${store}:${r.id}`)) continue;            // на телефоне есть свои неотправленные правки
      if (r.deleted) { del.push(r.id); continue; }
      const local = await db.get(store, r.id);
      put.push({ ...fromWire(store, r.data, local, files), id: r.id, syncedBy: r.by, syncedAt: r.updatedAt });
    }
    if (put.length) await db.putRemote(store, put);
    if (del.length) await db.delRemote(store, del);
    changed += put.length + del.length;
  }
  const session = await getSession();
  if (session && res.user) await setSetting('session', { ...session, ...res.user, pin: session.pin });
  await setSetting('syncSince', res.now);
  await setSetting('lastPull', Date.now());
  return { changed };
}

/** Сколько изменений ждут отправки: { results, other }. */
export async function pending() {
  const list = await db.outbox();
  const results = list.filter(o => RESULT_STORES.includes(o.store)).length;
  return { results, other: list.length - results, total: list.length };
}

/**
 * Отправить очередь. only: 'results' — только результаты, 'other' — всё, кроме результатов, null — всё.
 * Возвращает { sent, rejected: [{ store, id, reason }] }.
 */
export async function push(only = null) {
  const list = (await db.outbox()).filter(o => !only || (only === 'results') === RESULT_STORES.includes(o.store));
  // ученики раньше результатов: по ним школа проверяет, чей это класс
  const order = ['curators', 'students', 'tests', 'wtests', 'results', 'wsheets'];
  list.sort((a, b) => order.indexOf(a.store) - order.indexOf(b.store) || a.at - b.at);
  let sent = 0;
  const rejected = [];
  let batch = [], keys = [], size = 0;
  const flush = async () => {
    if (!batch.length) return;
    const res = await call('push', { records: batch });
    const bad = new Set(res.rejected.map(r => `${r.collection}:${r.id}`));
    for (const r of res.rejected) if (r.collection !== 'files') rejected.push({ store: r.collection, id: r.id, reason: r.reason });
    // отклонённое тоже убираем из очереди, иначе оно будет отправляться бесконечно; учитель увидит причину
    await db.unmark(keys);
    const now = res.now ?? Date.now();
    for (const k of keys) {
      if (bad.has(k)) continue;
      const [store, ...rest] = k.split(':');
      const rec = await db.get(store, rest.join(':'));
      if (rec && !rec.syncedAt) await db.putRemote(store, [{ ...rec, syncedAt: now }]);
    }
    sent += keys.filter(k => !bad.has(k)).length;
    batch = []; keys = []; size = 0;
  };
  for (const o of list) {
    const local = o.deleted ? null : await db.get(o.store, o.id);
    const parts = [];
    if (!local) parts.push({ collection: o.store, id: o.id, deleted: true });
    else {
      const w = await toWire(o.store, local);
      parts.push(...w.files, w.record);
    }
    const bytes = parts.reduce((a, p) => a + JSON.stringify(p).length, 0);
    if (batch.length && (batch.length + parts.length > BATCH || size + bytes > BATCH_BYTES)) await flush();
    batch.push(...parts); keys.push(o.key); size += bytes;
    // PIN куратора уходит один раз — на телефоне его не храним
    if (o.store === 'curators' && local?.pin) { const { pin, ...rest } = local; await db.putRemote('curators', [rest]); }
  }
  await flush();
  if (rejected.length) await setSetting('syncRejected', rejected);
  await setSetting('lastPush', Date.now());
  return { sent, rejected };
}

// Своё — то, что появилось на телефоне до подключения к школе: у пришедшего из школы есть syncedAt.
const ownRecords = async store => (await db.all(store)).filter(r => !r.syncedAt);

/**
 * Перенос (для Prime Academy): всё, что было на телефоне до подключения, ставится в очередь и отправляется школе.
 * Пришедшее из школы не трогаем — иначе старые копии могли бы затереть более новые правки кураторов.
 */
export async function migrateAll() {
  for (const store of SYNCED) {
    const own = await ownRecords(store);
    if (own.length) await db.putMany(store, own);          // putMany ставит в очередь отправки
  }
  return push(null);
}

/** Сколько своих записей на телефоне — чтобы предложить перенос. */
export async function localCounts() {
  const out = {};
  for (const s of ['students', 'tests', 'results', 'wtests', 'wsheets']) out[s] = (await ownRecords(s)).length;
  return out;
}
