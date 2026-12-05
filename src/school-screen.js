// Раздел «Школа»: подключение по ссылке школы, вход (завуч / куратор + PIN), обмен данными, кураторы, перенос данных.
import { db, uid, getSetting, setSetting } from './db.js';
import { t } from './i18n.js';
import { $, el, confirmAsk } from './util.js';
import { openForm } from './form.js';
import {
  ADMIN, getSchool, getSession, mode, schoolUrlFrom, connect, hello, login, logout, disconnect, pull, push, pending,
  migrateAll, localCounts, setPin, SchoolError, isOpen,
} from './sync.js';

const collator = new Intl.Collator(['kk', 'ru'], { sensitivity: 'base', numeric: true });
let roleChoice = 'curator';
let curatorsCache = [];
let busy = false;

const errText = e => t(`school.err.${e instanceof SchoolError ? e.code : 'server'}`, { error: e?.message ?? '' });
const changed = () => document.dispatchEvent(new CustomEvent('datachange'));

export function initSchool() {
  $('#schConnect').addEventListener('click', () => doConnect($('#schLink').value));
  $('#schLogin').addEventListener('click', doLogin);
  $('#schRole').querySelectorAll('button').forEach(b => b.addEventListener('click', () => { roleChoice = b.dataset.value; drawLogin(); }));
  $('#schPull').addEventListener('click', () => guarded(async () => { const r = await pull(); await push('other'); return t('school.pulled', { n: r.changed }); }));
  $('#schPush').addEventListener('click', () => guarded(sendAll));
  $('#schLogout').addEventListener('click', async () => {
    const p = await pending();
    if (p.total && !confirmAsk(t('school.logoutPending', { n: p.total }))) return;
    await logout(); changed(); renderSchool();
  });
  $('#schDisconnect').addEventListener('click', async () => {
    const p = await pending();
    if (!confirmAsk(t(p.total ? 'school.disconnectPending' : 'school.disconnectAsk', { n: p.total }))) return;
    await disconnect(); changed(); renderSchool();
  });
  $('#schMyPin').addEventListener('click', changeMyPin);
  $('#schMigrate').addEventListener('click', () => guarded(async () => {
    if (!confirmAsk(t('school.migrateAsk'))) return null;
    const r = await migrateAll();
    await setSetting('migrated', Date.now());
    return t('school.migrated', { n: r.sent }) + rejectedText(r.rejected);
  }));
  $('#schCuratorAdd').addEventListener('click', () => editCurator(null));
}

/** Ссылка школы в адресе (…?school=…): подключаем сразу, без вопросов — это только адрес таблицы. */
export async function connectFromLocation() {
  const url = schoolUrlFrom(location.href);
  if (!url) return;
  const school = await getSchool();
  if (school?.url === url) return;
  try { const r = await connect(url); if (r.open) await pull(); location.hash = 'school'; changed(); }
  catch (e) { console.warn('school link', e); location.hash = 'school'; }
}

// Правки учеников, тестов, кураторов уходят сами через несколько секунд после изменения (если есть интернет).
// Результаты — только по кнопке «Отправить результаты завучу». В открытом режиме уходит всё, и результаты тоже.
let pushTimer = null;
document.addEventListener('outboxchange', async e => {
  const open = await isOpen();
  if (!open && ['results', 'wsheets'].includes(e.detail)) { document.dispatchEvent(new CustomEvent('pendingchange')); return; }
  clearTimeout(pushTimer);
  pushTimer = setTimeout(async () => {
    if (!['admin', 'curator'].includes(await mode()) || !navigator.onLine) return;
    try { await push(open ? null : 'other'); } catch (err) { console.warn('push', err); }
    document.dispatchEvent(new CustomEvent('pendingchange'));
  }, 3000);
});

/** При запуске: если вошли и есть интернет — забрать новое и отправить правки (кроме результатов; в открытом режиме — всё). */
let syncing = false;
export async function autoSync() {
  if (syncing || !['admin', 'curator'].includes(await mode()) || !navigator.onLine) return;
  syncing = true;
  try {
    const r = await pull();
    await push((await isOpen()) ? null : 'other');
    if (r.changed) changed();
    document.dispatchEvent(new CustomEvent('pendingchange'));
  } catch (e) { console.warn('sync', e); } finally { syncing = false; }
}

// Открытый режим: изменения другого телефона подтягиваются раз в минуту, пока приложение открыто,
// и сразу, когда приложение снова на экране (вернулись из камеры, из другого приложения).
const PULL_EVERY = 60_000;
setInterval(async () => { if (document.visibilityState === 'visible' && (await isOpen())) autoSync(); }, PULL_EVERY);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') autoSync(); });
globalThis.addEventListener?.('online', () => autoSync());

async function guarded(fn) {
  if (busy) return;
  busy = true;
  const msg = $('#schMsg');
  msg.classList.remove('error');
  msg.textContent = t('school.working');
  try {
    const text = await fn();
    msg.textContent = text ?? '';
    changed();
  } catch (e) {
    console.error(e);
    msg.classList.add('error');
    msg.textContent = errText(e);
  } finally {
    busy = false;
    renderSchool();
  }
}

async function sendAll() {
  const r = await push(null);
  await pull();
  return (r.sent ? t('school.sent', { n: r.sent }) : t('school.nothingToSend')) + rejectedText(r.rejected);
}

function rejectedText(rejected) {
  if (!rejected?.length) return '';
  return ` ${t('school.rejected', { n: rejected.length })}`;
}

async function doConnect(text) {
  // открытый режим: после подключения сразу забираем общие данные
  const url = schoolUrlFrom(text);
  if (!url) { $('#schMsg').textContent = t('school.badLink'); $('#schMsg').classList.add('error'); return; }
  const counts = await localCounts();
  const hasData = Object.values(counts).some(Boolean);
  const school = await getSchool();
  if (school && school.url !== url && !confirmAsk(t('school.switchAsk'))) return;
  if (!school && hasData) $('#schMsg').textContent = '';
  await guarded(async () => {
    const r = await connect(url);
    if (r.open) { const p = await pull(); return t('school.connectedOpen', { name: r.school.name, n: p.changed }); }
    return t('school.connected', { name: r.school.name });
  });
}

async function doLogin() {
  const pin = $('#schPin').value.trim();
  const user = roleChoice === 'admin' ? ADMIN : $('#schWho').value;
  if (!user) { $('#schMsg').textContent = t('school.pickCurator'); return; }
  if (!/^\d{4,8}$/.test(pin)) { $('#schMsg').textContent = t('school.pinFormat'); $('#schMsg').classList.add('error'); return; }
  await guarded(async () => {
    const u = await login(user, pin);
    $('#schPin').value = '';
    await pull();
    await push('other');
    return u.role === 'admin' ? t('school.welcomeAdmin') : t('school.welcomeCurator', { name: u.name });
  });
}

function changeMyPin() {
  openForm({
    title: t('school.myPin'),
    fields: [{ name: 'pin', label: t('school.newPin'), type: 'password', autocomplete: 'new-password' }],
    submit: t('form.save'),
    onSubmit: async v => {
      if (!/^\d{4,8}$/.test(v.pin)) return t('school.pinFormat');
      try { await setPin(v.pin); } catch (e) { return errText(e); }
      const s = await getSession();
      await setSetting('session', { ...s, pin: v.pin });
      return null;
    },
  });
}

// ---------- кураторы (только завуч) ----------
async function editCurator(c) {
  const students = await db.all('students');
  const groups = [...new Set(students.filter(s => s.status !== 'left').map(s => s.group).filter(Boolean))].sort(collator.compare);
  openForm({
    title: c ? c.name : t('school.curatorAdd'),
    message: t('school.groupsHint', { list: groups.join(', ') || '—' }),
    fields: [
      { name: 'name', label: t('school.curatorName'), value: c?.name ?? '', required: true, autocomplete: 'off' },
      { name: 'groups', label: t('school.curatorGroups'), value: (c?.groups ?? []).join(', '), autocomplete: 'off' },
      { name: 'pin', label: c ? t('school.curatorPinNew') : t('school.curatorPin'), type: 'text', autocomplete: 'off' },
    ],
    submit: t('form.save'),
    danger: c ? { label: t('school.curatorDelete'), confirm: t('school.curatorDeleteAsk', { name: c.name }), action: async () => { await db.del('curators', c.id); await quietPush(); renderSchool(); } } : null,
    onSubmit: async v => {
      const name = v.name.replace(/\s+/g, ' ').trim();
      if (!name) return t('school.curatorName');
      const list = v.groups.split(/[,;]+/).map(g => g.trim()).filter(Boolean);
      const unknown = list.filter(g => !groups.includes(g));
      if (unknown.length && !confirmAsk(t('school.unknownGroups', { list: unknown.join(', ') }))) return t('school.checkGroups');
      if (!c && !/^\d{4,8}$/.test(v.pin)) return t('school.pinFormat');
      if (c && v.pin && !/^\d{4,8}$/.test(v.pin)) return t('school.pinFormat');
      const rec = { ...(c ?? { id: `c${uid()}` }), name, groups: list };
      if (v.pin) rec.pin = v.pin;                         // уйдёт на сервер один раз и сотрётся с телефона
      await db.put('curators', rec);
      await quietPush();
      renderSchool();
      return null;
    },
  });
}

async function quietPush() {
  try { await push('other'); } catch (e) { $('#schMsg').textContent = errText(e); }
}

// ---------- экран ----------
let token = 0;
export async function renderSchool() {
  const my = ++token;
  const [school, session, m, p, lastPull, lastPush, migrated, counts] = await Promise.all([
    getSchool(), getSession(), mode(), pending(), getSetting('lastPull', null), getSetting('lastPush', null), getSetting('migrated', null), localCounts(),
  ]);
  if (my !== token) return;
  $('#schLocal').hidden = !!school;
  $('#schConnected').hidden = !school;
  $('#schLoginCard').hidden = m !== 'guest';
  $('#schSession').hidden = !session;
  $('#schAdmin').hidden = m !== 'admin';
  $('#schCuratorsCard').hidden = !!session?.open;                 // кураторы — только у школ с ролями
  $('#schLogout').hidden = !!session?.open;
  $('#schMyPin').hidden = !!session?.open;
  if (!school) return;
  $('#schName').textContent = school.name;
  if (m === 'guest') {
    try { curatorsCache = (await hello()).curators; } catch (e) { $('#schMsg').textContent = errText(e); }
    drawLogin();
  }
  if (session) {
    $('#schWhoami').textContent = session.open ? t('school.youOpen', { name: session.name })
      : session.role === 'admin' ? t('school.youAdmin') : t('school.youCurator', { name: session.name, groups: session.groups.join(', ') || '—' });
    const fmt = ts => (ts ? new Date(ts).toLocaleString() : '—');
    $('#schTimes').textContent = t('school.times', { pull: fmt(lastPull), push: fmt(lastPush) });
    $('#schPushLabel').textContent = session.open ? t('school.pushOpen', { n: p.total })
      : session.role === 'admin' ? t('school.pushAdmin', { n: p.total }) : t('school.pushCurator', { n: p.results });
    $('#schPush').classList.toggle('btn-primary', p.total > 0);
    $('#schPush').classList.toggle('btn-secondary', !p.total);
    const rej = await getSetting('syncRejected', []);
    $('#schRejected').hidden = !rej.length;
    $('#schRejected').textContent = rej.length ? t('school.rejectedList', { list: rej.slice(0, 8).map(r => `${t(`school.store.${r.store}`)} ${r.id}`).join(', ') }) : '';
  }
  // перенос «своих» данных телефона в общую таблицу: завучу и в открытом режиме (первый телефон центра)
  if (m === 'admin') {
    const local = Object.values(counts).reduce((a, b) => a + b, 0);
    $('#schMigrateCard').hidden = !local || !!migrated;
    $('#schMigrateText').textContent = t('school.migrateText', { students: counts.students, tests: counts.tests + counts.wtests, results: counts.results + counts.wsheets });
    if (session?.open) return;
    const curators = (await db.all('curators')).sort((a, b) => collator.compare(a.name, b.name));
    const list = $('#schCurators');
    list.textContent = '';
    $('#schCuratorsEmpty').hidden = curators.length > 0;
    for (const c of curators) {
      list.append(el('li', {}, el('button', { type: 'button', class: 'row-item', onclick: () => editCurator(c) },
        el('span', { class: 'row-main' },
          el('span', { class: 'row-title', text: c.name }),
          el('span', { class: 'row-sub', text: (c.groups ?? []).join(', ') || t('school.noGroups') })))));
    }
  }
}

function drawLogin() {
  $('#schRole').querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === roleChoice)));
  $('#schWhoWrap').hidden = roleChoice !== 'curator';
  const sel = $('#schWho');
  const cur = sel.value;
  sel.textContent = '';
  sel.append(el('option', { value: '', text: t('school.pickCurator') }));
  for (const c of curatorsCache) sel.append(el('option', { value: c.id, text: c.name, selected: c.id === cur || null }));
  $('#schNoCurators').hidden = roleChoice !== 'curator' || curatorsCache.length > 0;
}
