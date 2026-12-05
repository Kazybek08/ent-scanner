/**
 * ЕНТ-сканер — сервер одной школы (Google Apps Script + Google Таблица).
 * ҰБТ-сканер — бір мектептің сервері.
 *
 * Здесь хранятся общие данные школы: ученики и ID, пробники ЕНТ с ключами, недельные тесты,
 * кураторы и их классы, результаты (только баллы — фото и вырезки остаются на телефонах).
 * Каждая школа — своя копия этой таблицы и этого скрипта. Как создать: server/УСТАНОВКА.md.
 */

// ===== Настройки школы: заполните перед первым запуском setup() =====
const SCHOOL_NAME = 'Название школы';
const ADMIN_PIN = '0000';                                   // PIN завуча; потом можно сменить в приложении
const APP_URL = 'https://kazybek08.github.io/ent-scanner/'; // адрес приложения
// Открытый режим (для своего центра, например Prime Academy): без ролей и PIN — все телефоны со ссылкой
// равны, видят и меняют всё, результаты уходят сами. Для школ с завучем и кураторами — false.
const OPEN_ACCESS = false;
// Скрипт отдельно от таблицы (не через «Расширения → Apps Script»)? Впишите ID таблицы — часть её адреса
// между /d/ и /edit. Если скрипт создан из самой таблицы, оставьте пустым.
const SPREADSHEET_ID = '';
// ====================================================================

const COLLECTIONS = ['school', 'curators', 'students', 'tests', 'results', 'wtests', 'wsheets', 'files'];
const SHEET_NAMES = {
  school: 'Мектеп / Школа', curators: 'Кураторлар / Кураторы', students: 'Оқушылар / Ученики',
  tests: 'Сынақ ҰБТ / Пробники', results: 'ҰБТ нәтижелері / Результаты ЕНТ', wtests: 'Апталық тесттер / Недельные тесты',
  wsheets: 'Апталық нәтижелер / Недельные результаты', files: 'Суреттер / Рисунки',
};
const HEAD = ['id', 'updatedAt', 'by', 'deleted', 'json'];
const CHUNK = 45000;               // в ячейке Google Таблицы не больше 50 000 символов — длинный JSON режем на части
const ADMIN = 'admin';

// ---------- веб-приложение ----------

/** Открыли адрес скрипта в браузере — показываем ссылку школы для завуча. */
function doGet() {
  const url = ScriptApp.getService().getUrl();
  const link = APP_URL + '?school=' + encodeURIComponent(url);
  const html = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>' + esc_(SCHOOL_NAME) + '</title>' +
    '<body style="font:16px -apple-system,Segoe UI,Arial,sans-serif;max-width:640px;margin:32px auto;padding:0 16px;line-height:1.5">' +
    '<h2>' + esc_(SCHOOL_NAME) + '</h2>' +
    (OPEN_ACCESS ? '<p>Ортақ сілтеме / Общая ссылка — откройте её на каждом телефоне центра (в Safari) или вставьте в приложении: «Мектеп / Школа» → «Подключить». Все телефоны видят одни и те же данные.</p>'
      : '<p>Мектептің сілтемесі / Ссылка школы — отправьте её завучу и кураторам, открывать в Safari:</p>') +
    '<p><a href="' + esc_(link) + '" style="word-break:break-all">' + esc_(link) + '</a></p>' +
    '</body>';
  return HtmlService.createHtmlOutput(html).setTitle(SCHOOL_NAME);
}

function doPost(e) {
  let res;
  try { res = handle_(JSON.parse(e.postData.contents)); }
  catch (err) { res = { ok: false, error: String(err && err.message || err) }; }
  return ContentService.createTextOutput(JSON.stringify(res)).setMimeType(ContentService.MimeType.JSON);
}

/** Запустите один раз вручную: создаёт листы и запоминает PIN завуча. */
function setup() {
  COLLECTIONS.forEach(sheet_);
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('salt')) props.setProperty('salt', Utilities.getUuid());
  // PIN задаётся только при первом запуске: повторный setup() не сбросит PIN, сменённый в приложении
  if (!props.getProperty('adminHash')) props.setProperty('adminHash', hash_(ADMIN_PIN, props.getProperty('salt')));
  const school = read_('school').find(function (r) { return r.id === 'main'; });
  if (!school) write_('school', [{ id: 'main', data: { name: SCHOOL_NAME }, by: ADMIN, deleted: false }]);
}

/** Забыли PIN завуча: впишите новый в ADMIN_PIN и запустите эту функцию. */
function resetAdminPin() {
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('salt')) props.setProperty('salt', Utilities.getUuid());
  props.setProperty('adminHash', hash_(ADMIN_PIN, props.getProperty('salt')));
}

// ---------- запросы приложения ----------

function handle_(req) {
  const action = req && req.action;
  if (action === 'hello') return hello_();
  const user = auth_(req.auth || {});
  if (!user) return { ok: false, error: 'auth' };
  switch (action) {
    case 'login': return { ok: true, user: publicUser_(user) };
    case 'pull': return pull_(user, Number(req.since) || 0);
    case 'push': return withLock_(function () { return push_(user, req.records || []); });
    case 'issueIds': return withLock_(function () { return issueIds_(Math.max(1, Math.min(500, Number(req.count) || 1))); });
    case 'issueCode': return withLock_(issueCode_);
    case 'setPin': return withLock_(function () { return setPin_(user, req); });
    default: return { ok: false, error: 'action' };
  }
}

/** Без PIN: название школы и список кураторов для экрана входа. */
function hello_() {
  const school = read_('school').find(function (r) { return r.id === 'main'; });
  const curators = read_('curators').filter(function (r) { return !r.deleted; })
    .map(function (r) { return { id: r.id, name: r.data.name }; })
    .sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); });
  return { ok: true, school: school ? school.data : { name: SCHOOL_NAME }, curators: OPEN_ACCESS ? [] : curators, open: OPEN_ACCESS };
}

function auth_(a) {
  const props = PropertiesService.getScriptProperties();
  const salt = props.getProperty('salt') || '';
  // открытый режим: телефон называет себя сам (id и имя устройства), PIN не нужен
  if (OPEN_ACCESS && a.user && a.user !== ADMIN) return { id: String(a.user).slice(0, 40), role: 'admin', name: String(a.name || 'Телефон').slice(0, 60), groups: [], open: true };
  if (!a.user || !a.pin) return null;
  if (a.user === ADMIN) return hash_(String(a.pin), salt) === props.getProperty('adminHash') ? { id: ADMIN, role: 'admin', name: 'Завуч', groups: [] } : null;
  const c = read_('curators').find(function (r) { return r.id === a.user && !r.deleted; });
  if (!c || c.data.pinHash !== hash_(String(a.pin), salt)) return null;
  return { id: c.id, role: 'curator', name: c.data.name, groups: c.data.groups || [] };
}
const publicUser_ = u => Object.assign({ id: u.id, role: u.role, name: u.name, groups: u.groups }, u.open ? { open: true } : {});

/** Смена PIN: завуч — свой и любого куратора, куратор — только свой. */
function setPin_(user, req) {
  if (OPEN_ACCESS) return { ok: false, error: 'open' };
  const pin = String(req.pin || '');
  if (!/^\d{4,8}$/.test(pin)) return { ok: false, error: 'pin' };
  const props = PropertiesService.getScriptProperties();
  const salt = props.getProperty('salt') || '';
  const target = req.target || user.id;
  if (target === ADMIN) {
    if (user.role !== 'admin') return { ok: false, error: 'forbidden' };
    props.setProperty('adminHash', hash_(pin, salt));
    return { ok: true };
  }
  if (user.role !== 'admin' && target !== user.id) return { ok: false, error: 'forbidden' };
  const c = read_('curators').find(function (r) { return r.id === target && !r.deleted; });
  if (!c) return { ok: false, error: 'notFound' };
  c.data.pinHash = hash_(pin, salt);
  write_('curators', [{ id: c.id, data: c.data, by: user.id, deleted: false }]);
  return { ok: true };
}

// ---------- кто что видит ----------

function studentGroups_() {
  const m = {};
  read_('students').forEach(function (r) { if (!r.deleted) m[r.id] = r.data.group || ''; });
  return m;
}
const inGroups_ = (groups, g) => groups.indexOf(g) >= 0;
const intersects_ = (a, b) => (a || []).some(function (x) { return (b || []).indexOf(x) >= 0; });

/** Виден ли куратору недельный тест: свой — да; тест завуча — если он для его классов или для всех. */
function wtestVisible_(user, r) {
  if (user.role === 'admin') return true;
  if (r.data.owner === user.id) return true;
  return r.data.owner === ADMIN || !r.data.owner ? (!(r.data.groups || []).length || intersects_(r.data.groups, user.groups)) : false;
}

function pull_(user, since) {
  const now = Date.now();
  const sg = studentGroups_();
  const out = {};
  const visible = {
    school: function () { return true; },
    curators: function (r) { return user.role === 'admin' || r.id === user.id; },
    students: function (r) { return user.role === 'admin' || inGroups_(user.groups, r.data.group || '') || r.by === user.id; },
    tests: function () { return true; },
    results: function (r) { return user.role === 'admin' || r.by === user.id || inGroups_(user.groups, sg[r.data.studentId]); },
    wtests: function (r) { return wtestVisible_(user, r); },
    wsheets: function (r) { return user.role === 'admin' || r.by === user.id || inGroups_(user.groups, sg[r.data.studentId]); },
  };
  let files = {};
  for (const c of COLLECTIONS) {
    if (c === 'files') continue;
    const rows = read_(c);
    if (c === 'wtests') {
      // рисунки нужны для видимых тестов — даже если сам файл не менялся, а тест стал виден
      rows.forEach(function (r) {
        if (!r.deleted && wtestVisible_(user, r) && r.updatedAt > since) (r.data.questions || []).forEach(function (q) {
          if (q.image && q.image.file) files[q.image.file] = true;
          if (q.keyImage && q.keyImage.file) files[q.keyImage.file] = true;
        });
      });
    }
    out[c] = rows.filter(function (r) { return r.updatedAt > since && (r.deleted || visible[c](r)); })
      .map(function (r) {
        const data = r.deleted ? null : stripSecrets_(c, r.data);
        return { id: r.id, updatedAt: r.updatedAt, by: r.by, deleted: r.deleted, data: data };
      });
  }
  out.files = read_('files').filter(function (r) { return files[r.id] && !r.deleted; })
    .map(function (r) { return { id: r.id, updatedAt: r.updatedAt, by: r.by, deleted: false, data: r.data }; });
  return { ok: true, now: now, user: publicUser_(user), data: out };
}

function stripSecrets_(c, d) {
  if (c !== 'curators') return d;
  const o = {};
  Object.keys(d).forEach(function (k) { if (k !== 'pinHash') o[k] = d[k]; });
  return o;
}

// ---------- кто что меняет ----------

/** Можно ли пользователю записать запись (null — можно, иначе причина). */
function canWrite_(user, c, rec, old, sg) {
  if (user.role === 'admin') return null;
  const d = rec.data || {};
  switch (c) {
    case 'students': {
      const g = rec.deleted ? (old && old.data.group) : d.group;
      if (!inGroups_(user.groups, g || '')) return 'group';
      if (old && !inGroups_(user.groups, old.data.group || '')) return 'group';
      return null;
    }
    case 'wtests':
      if (old && old.data.owner !== user.id) return 'owner';
      if (!rec.deleted && (d.groups || []).some(function (g) { return !inGroups_(user.groups, g); })) return 'group';
      return null;
    case 'results': case 'wsheets': {
      if (old && old.by !== user.id && !inGroups_(user.groups, sg[old.data.studentId])) return 'group';
      const sid = rec.deleted ? null : d.studentId;
      if (sid && sg[sid] !== undefined && !inGroups_(user.groups, sg[sid])) return 'group';
      return null;
    }
    case 'files': return null;
    default: return 'role';                                       // school, curators, tests — только завуч
  }
}

function push_(user, records) {
  const sg = studentGroups_();
  const byColl = {};
  const accepted = [], rejected = [];
  records.forEach(function (rec) {
    const c = rec.collection;
    if (COLLECTIONS.indexOf(c) < 0 || !rec.id) { rejected.push({ collection: c, id: rec.id, reason: 'bad' }); return; }
    (byColl[c] = byColl[c] || []).push(rec);
  });
  // порядок важен: сначала ученики (по ним проверяются права на результаты)
  ['school', 'curators', 'students', 'tests', 'wtests', 'files', 'results', 'wsheets'].forEach(function (c) {
    const list = byColl[c];
    if (!list) return;
    const old = {};
    read_(c).forEach(function (r) { old[r.id] = r; });
    const writes = [];
    list.forEach(function (rec) {
      const why = canWrite_(user, c, rec, old[rec.id], sg);
      if (why) { rejected.push({ collection: c, id: rec.id, reason: why }); return; }
      let data = rec.deleted ? (old[rec.id] ? old[rec.id].data : {}) : rec.data;
      if (c === 'wtests' && !rec.deleted) data = Object.assign({}, data, { owner: old[rec.id] ? old[rec.id].data.owner || ADMIN : user.id });
      if (c === 'curators' && !rec.deleted) data = curatorData_(data, old[rec.id]);
      writes.push({ id: rec.id, data: data, by: user.id, deleted: !!rec.deleted });
      if (c === 'students' && !rec.deleted) { sg[rec.id] = data.group || ''; bumpCounter_('lastStudentId', Number(rec.id) || 0); }
      accepted.push({ collection: c, id: rec.id });
    });
    if (writes.length) write_(c, writes);
  });
  return { ok: true, now: Date.now(), accepted: accepted, rejected: rejected };
}

/** Куратор от завуча: PIN приходит открытым один раз и хранится только как отпечаток. */
function curatorData_(data, old) {
  const out = {};
  Object.keys(data).forEach(function (k) { if (k !== 'pin' && k !== 'pinHash') out[k] = data[k]; });
  const salt = PropertiesService.getScriptProperties().getProperty('salt') || '';
  out.pinHash = data.pin ? hash_(String(data.pin), salt) : (old && old.data.pinHash) || '';
  return out;
}

// ---------- номера ----------

function bumpCounter_(key, value) {
  const props = PropertiesService.getScriptProperties();
  if (value > (Number(props.getProperty(key)) || 0)) props.setProperty(key, String(value));
}

/** ID учеников выдаёт только сервер — на разных телефонах они не повторятся. */
function issueIds_(count) {
  const props = PropertiesService.getScriptProperties();
  let last = Number(props.getProperty('lastStudentId')) || 0;
  read_('students').forEach(function (r) { last = Math.max(last, Number(r.id) || 0); });
  const ids = [];
  for (let i = 0; i < count; i++) ids.push(String(++last).padStart(4, '0'));
  props.setProperty('lastStudentId', String(last));
  return { ok: true, ids: ids };
}

/** Код недельного теста (1–1023): печатается на бланке. Свободный, следующий за последним выданным. */
function issueCode_() {
  const props = PropertiesService.getScriptProperties();
  const used = {};
  let last = Number(props.getProperty('lastTestCode')) || 0;
  read_('wtests').forEach(function (r) { if (!r.deleted && r.data.code) { used[r.data.code] = true; last = Math.max(last, r.data.code); } });
  for (let i = 1; i <= 1023; i++) {
    const c = ((last + i - 1) % 1023) + 1;
    if (!used[c]) { props.setProperty('lastTestCode', String(c)); return { ok: true, code: c }; }
  }
  return { ok: false, error: 'codes' };
}

// ---------- листы ----------

function sheet_(c) {
  const ss = SPREADSHEET_ID ? SpreadsheetApp.openById(SPREADSHEET_ID) : SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET_NAMES[c]);
  if (!sh) {
    sh = ss.insertSheet(SHEET_NAMES[c]);
    sh.getRange(1, 1, 1, HEAD.length).setValues([HEAD]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

/** Все записи листа: { id, updatedAt, by, deleted, data, row, width }. */
function read_(c) {
  const sh = sheet_(c);
  const n = sh.getLastRow() - 1;
  if (n <= 0) return [];
  const w = Math.max(HEAD.length, sh.getLastColumn());
  return sh.getRange(2, 1, n, w).getValues().map(function (v, i) {
    let json = '';
    for (let k = HEAD.length - 1; k < v.length; k++) json += v[k] === null || v[k] === undefined ? '' : String(v[k]);
    let data = {};
    try { data = json ? JSON.parse(json) : {}; } catch (e) { data = {}; }
    return { id: String(v[0]), updatedAt: Number(v[1]) || 0, by: String(v[2] || ''), deleted: v[3] === '1' || v[3] === 1 || v[3] === true,
      data: data, row: i + 2, width: v.reduce(function (a, x, j) { return x !== '' && x !== null ? j + 1 : a; }, 0) };
  }).filter(function (r) { return r.id; });
}

/** Записать (обновить или добавить) записи; длинный JSON — по нескольким ячейкам. */
function write_(c, writes) {
  const sh = sheet_(c);
  const existing = {};
  read_(c).forEach(function (r) { existing[r.id] = r; });
  const now = Date.now();
  const append = [];
  writes.forEach(function (w) {
    const json = JSON.stringify(w.data || {});
    const parts = [];
    for (let i = 0; i < json.length; i += CHUNK) parts.push(json.slice(i, i + CHUNK));
    if (!parts.length) parts.push('{}');
    // всё как текст: иначе Таблица превратит ID «0001» в число 1
    const row = [String(w.id), String(now), String(w.by || ''), w.deleted ? '1' : ''].concat(parts);
    const old = existing[w.id];
    if (old) {
      while (row.length < old.width) row.push('');
      const rg = sh.getRange(old.row, 1, 1, row.length);
      rg.setNumberFormat('@');
      rg.setValues([row]);
    } else append.push(row);
  });
  if (append.length) {
    const width = append.reduce(function (a, r) { return Math.max(a, r.length); }, 0);
    const rows = append.map(function (r) { while (r.length < width) r.push(''); return r; });
    const rg = sh.getRange(sh.getLastRow() + 1, 1, rows.length, width);
    rg.setNumberFormat('@');
    rg.setValues(rows);
  }
}

// ---------- мелочи ----------

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function hash_(pin, salt) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, (salt || '') + ':' + pin, Utilities.Charset.UTF_8);
  return bytes.map(function (b) { return ((b + 256) % 256).toString(16).padStart(2, '0'); }).join('');
}

function esc_(s) {
  return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
}
