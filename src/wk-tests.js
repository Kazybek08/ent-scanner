// Недельные тесты: список, создание и правка (вопросы и ключи), печать бланков.
import { db, uid, getSetting, setSetting } from './db.js';
import { t, getLang } from './i18n.js';
import { $, el, fmtDate, today, loadFonts, saveBlob, confirmAsk, shareOrSave } from './util.js';
import { readDocx } from './wk-docx.js';
import { WK_SUBJECTS, subjectLabel, defaultKind } from './wk-subjects.js';
import { WK_MAX_Q, layoutSignature } from './wk-template.js';
import { renderMedia, imageFromFile, pdfImage } from './wk-images.js';
import { nextTestCode, parseNumbered, testReport, byTime } from './wk-scoring.js';
import { buildWeeklyPdf } from './wk-sheet-pdf.js';
import { openForm } from './form.js';
import { mode, issueCode } from './sync.js';

const collator = new Intl.Collator(['kk', 'ru'], { sensitivity: 'base', numeric: true });

export const getActiveWeekly = () => getSetting('wkActive', null);
export async function openWeekly(id, screen) {
  await setSetting('wkActive', id);
  location.hash = screen;
}
export const testTitle = test => `${subjectLabel(test.subject, getLang())} · ${t('wk.weekN', { n: test.week ?? '—' })}`;

export function initWeeklyTests() {
  $('#wkAdd').addEventListener('click', async () => { await setSetting('wkEdit', null); location.hash = 'wkedit'; });
  $('#wkEditSave').addEventListener('click', saveEditor);
  $('#wkEditDelete').addEventListener('click', deleteTest);
  $('#wkEditAddQ').addEventListener('click', () => { readRows(); if (draft.questions.length < WK_MAX_Q) draft.questions.push({ text: '', key: '' }); drawRows(); });
  $('#wkPasteQ').addEventListener('click', () => pasteList('text'));
  $('#wkPasteK').addEventListener('click', () => pasteList('key'));
  // Word: шаблон и загрузка (со списка — новый тест, в редакторе — в текущий)
  $('#wkWordTemplate').addEventListener('click', async () => {
    const blob = await (await fetch('docs/weekly-template.docx')).blob();
    await shareOrSave(blob, t('wk.word.templateFile'));
  });
  $('#wkWordFile').addEventListener('change', async e => {
    const file = e.target.files[0];
    e.target.value = '';
    const result = file && await importWord(file);
    if (!result) return;
    pendingImport = result;
    await setSetting('wkEdit', null);
    location.hash = 'wkedit';
  });
  $('#wkEditWordFile').addEventListener('change', async e => {
    const file = e.target.files[0];
    e.target.value = '';
    const result = file && await importWord(file);
    if (!result) return;
    readHead(); readRows();
    applyImport(result, false);
  });
  $('#wkSubject').addEventListener('change', e => {
    $('#wkSubjectOther').hidden = e.target.value !== '_other';
    if (e.target.value !== '_other') setKind(defaultKind(e.target.value));
  });
  document.addEventListener('langchange', () => {
    if (!$('[data-screen=weekly]').hidden) renderWeeklyList();
  });
}

// ---------- Список ----------
let listToken = 0;
export async function renderWeeklyList() {
  const my = ++listToken;
  const [tests, sheets, students] = await Promise.all([db.all('wtests'), db.all('wsheets'), db.all('students')]);
  if (my !== listToken) return;
  tests.sort((a, b) => -byTime(a, b));
  const list = $('#wkList');
  list.textContent = '';
  $('#wkEmpty').hidden = tests.length > 0;
  for (const test of tests) {
    const mine = sheets.filter(s => s.testId === test.id);
    const rep = testReport({ test, sheets: mine, students });
    const bad = mine.filter(s => !s.ok || !s.studentId).length;
    const sub = [
      test.kind === 'est' ? t('wk.kind.est') : t('wk.kind.gum'),
      fmtDate(test.date),
      t('wk.qCount', { n: test.questions.length }),
      test.groups?.length ? test.groups.join(', ') : '',
    ].filter(Boolean).join(' · ');
    const progress = rep.summary.submitted
      ? [t('wk.progress', { n: rep.summary.submitted, done: rep.summary.complete }), rep.summary.avgPct !== null ? t('wk.avgPct', { p: rep.summary.avgPct }) : '', bad ? t('wk.badSheets', { n: bad }) : '']
        .filter(Boolean).join(' · ')
      : t('wk.noSheets');
    const btn = (label, screen, primary = false) => el('button', { type: 'button', class: primary ? 'btn-primary btn-small' : 'btn-secondary btn-small', text: label, onclick: () => openWeekly(test.id, screen) });
    list.append(el('li', { class: 'test-card wk-card' },
      el('div', { class: 'test-head' },
        el('div', {},
          el('div', { class: 'row-title', text: testTitle(test) }),
          el('div', { class: 'row-sub', text: sub }),
          test.topic ? el('div', { class: 'row-sub', text: test.topic }) : null),
        el('button', { type: 'button', class: 'btn-link', text: t('wk.edit'), onclick: async () => { await setSetting('wkEdit', test.id); location.hash = 'wkedit'; } })),
      el('p', { class: `test-keys${rep.summary.toGrade ? ' warn' : ''}`, text: progress + (rep.summary.toGrade ? ` · ${t('wk.toGrade', { n: rep.summary.toGrade })}` : '') }),
      el('div', { class: 'wk-actions' },
        btn(t('wk.print'), 'wkprint'),
        btn(t('wk.scan'), 'wkscan', !rep.summary.submitted),
        btn(t('wk.grade'), 'wkgrade', !!rep.summary.toGrade),
        btn(t('wk.results'), 'wkres')),
    ));
  }
}

// ---------- Загрузка из Word ----------
let pendingImport = null;

/** Файл → результат разбора или null (тогда учитель уже видит понятное сообщение). */
async function importWord(file) {
  const fail = text => { openForm({ title: t('wk.word.title'), message: text, submit: t('form.ok'), onSubmit: () => null }); return null; };
  if (/\.doc$/i.test(file.name)) return fail(t('wk.word.oldDoc'));
  let result;
  try { result = await readDocx(await file.arrayBuffer()); }
  catch (e) { console.error(e); return fail(t('wk.word.notDocx')); }
  if (!result.questions.length) return fail(t('wk.word.none'));
  return result;
}

function wordReport(r) {
  const keys = r.questions.filter(q => q.key && !q.keyImage).length;
  const keys2 = r.questions.filter(q => q.keyImage).length;
  const pics = r.questions.filter(q => q.image).length;
  const lines = [t('wk.word.loaded', { n: r.questions.length, k: keys + keys2 })];
  if (pics) lines.push(t('wk.word.pictures', { n: pics }));
  for (const w of r.warnings) {
    if (w.code === 'tooMany') lines.push(t('wk.word.tooMany', { n: w.n, max: WK_MAX_Q }));
    else if (w.code === 'noKey') lines.push(t('wk.word.noKey', { list: w.list.join(', ') }));
    else if (w.code === 'noKeys') lines.push(t('wk.word.noKeys'));
    else if (w.code === 'noText') lines.push(t('wk.word.noText', { list: w.list.join(', ') }));
    else if (w.code === 'badMedia') lines.push(t('wk.word.badMedia', { list: w.list.join(', ') }));
  }
  lines.push(t('wk.word.check'));
  return lines.join(' ');
}

/** Вопросы и ключи из Word заменяют текущие; шапка (предмет, неделя…) — только то, что нашлось в файле. */
async function applyImport(result, fresh) {
  const msg = $('#wkEditMsg');
  if (result.questions.some(q => q.media?.length || q.keyMedia?.length)) { msg.classList.remove('error'); msg.textContent = t('wk.word.drawing'); }
  // рисунки из Word → готовые картинки; то, что нарисовать не удалось, отмечается в отчёте
  const bad = new Set(result.warnings.find(w => w.code === 'badMedia')?.list ?? []);
  const questions = [];
  for (const [i, q] of result.questions.entries()) {
    const image = await renderMedia(q.media, result.files ?? {});
    const keyImage = await renderMedia(q.keyMedia, result.files ?? {});
    if ((image && !image.ok) || (keyImage && !keyImage.ok)) bad.add(i + 1);
    questions.push({ text: q.text, key: q.key, image: image && { blob: image.blob, w: image.w, h: image.h }, keyImage: keyImage && { blob: keyImage.blob, w: keyImage.w, h: keyImage.h } });
  }
  result.questions = questions;
  result.warnings = result.warnings.filter(w => w.code !== 'badMedia');
  if (bad.size) result.warnings.push({ code: 'badMedia', list: [...bad].sort((a, b) => a - b) });
  draft.questions = questions;
  const i = result.info;
  if (i.subject) { draft.subject = i.subject; draft.kind = i.kind; }
  if (i.week) draft.week = i.week;
  if (i.date) draft.date = i.date;
  if (i.topic) draft.topic = i.topic;
  // язык вопросов — по буквам: казахские буквы → қаз
  if (fresh) draft.lang = /[әғқңөұүһі]/i.test(draft.questions.map(q => q.text).join(' ')) ? 'kk' : 'ru';
  fillHead();
  drawRows();
  msg.classList.toggle('error', result.warnings.some(w => w.code !== 'skipped'));
  msg.textContent = wordReport(result);
  msg.scrollIntoView?.({ block: 'nearest' });
}

// ---------- Редактор теста ----------
let draft = null;
let editorGroups = [];

function setKind(kind) {
  $('#wkKind').querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === kind)));
}
const getSeg = id => $(id).querySelector('[aria-checked=true]')?.dataset.value;
function segmented(id, options, value) {
  const wrap = $(id);
  wrap.textContent = '';
  for (const [val, label] of options) {
    wrap.append(el('button', { type: 'button', role: 'radio', 'aria-checked': String(val === value), 'data-value': val, text: label,
      onclick: e => wrap.querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', String(b === e.currentTarget))) }));
  }
}

export async function renderWeeklyEditor() {
  const editId = await getSetting('wkEdit', null);
  const [tests, students, sheets] = await Promise.all([db.all('wtests'), db.all('students'), editId ? db.byIndex('wsheets', 'testId', editId) : []]);
  const test = editId ? tests.find(x => x.id === editId) : null;
  const lastWeek = Math.max(0, ...tests.map(x => +x.week || 0));
  draft = test ? structuredClone(test) : {
    id: null, subject: WK_SUBJECTS[0].code, kind: WK_SUBJECTS[0].kind, lang: getLang(), week: lastWeek || 1, date: today(),
    topic: '', groups: [], questions: Array.from({ length: 10 }, () => ({ text: '', key: '' })),
  };
  $('#wkEditTitle').textContent = test ? `${testTitle(test)} · ${t('wk.code', { n: test.code })}` : t('wk.new');
  editorGroups = [...new Set(students.filter(s => s.status !== 'left').map(s => s.group).filter(Boolean))].sort(collator.compare);
  $('#wkEditDelete').hidden = !test;
  $('#wkEditLocked').hidden = !sheets.length;
  $('#wkEditMsg').textContent = '';
  $('#wkEditMsg').classList.remove('error');
  fillHead();
  drawRows();
  if (pendingImport && !test) applyImport(pendingImport, true);
  pendingImport = null;
}

/** Поля шапки редактора ← draft. */
function fillHead() {
  const sel = $('#wkSubject');
  sel.textContent = '';
  const lang = getLang();
  const known = WK_SUBJECTS.some(s => s.code === draft.subject);
  for (const kind of ['gum', 'est']) {
    const og = el('optgroup', { label: t(`wk.kind.${kind}`) });
    for (const s of WK_SUBJECTS.filter(x => x.kind === kind)) og.append(el('option', { value: s.code, text: s[lang], selected: s.code === draft.subject || null }));
    sel.append(og);
  }
  sel.append(el('option', { value: '_other', text: t('wk.subjectOther'), selected: !known || null }));
  $('#wkSubjectOther').hidden = known;
  $('#wkSubjectOther').value = known ? '' : draft.subject;
  segmented('#wkKind', [['gum', t('wk.kind.gum')], ['est', t('wk.kind.est')]], draft.kind);
  segmented('#wkLang', [['kk', t('lang.kk')], ['ru', t('lang.ru')]], draft.lang ?? 'kk');
  $('#wkWeek').value = draft.week ?? '';
  $('#wkDate').value = draft.date ?? '';
  $('#wkTopic').value = draft.topic ?? '';
  // группы — из списка учеников
  const groups = editorGroups;
  const chips = $('#wkGroups');
  chips.textContent = '';
  for (const g of groups) {
    chips.append(el('button', { type: 'button', class: 'chip', 'aria-pressed': String(draft.groups.includes(g)), text: g,
      onclick: e => e.currentTarget.setAttribute('aria-pressed', String(e.currentTarget.getAttribute('aria-pressed') !== 'true')) }));
  }
  $('#wkGroupsEmpty').hidden = groups.length > 0;
}

/** draft ← поля шапки (чтобы загрузка из Word не стёрла то, что учитель уже ввёл). */
function readHead() {
  const subj = $('#wkSubject').value;
  draft.subject = subj === '_other' ? $('#wkSubjectOther').value.trim() : subj;
  draft.kind = getSeg('#wkKind') ?? draft.kind;
  draft.lang = getSeg('#wkLang') ?? draft.lang;
  draft.week = $('#wkWeek').value.trim() ? +$('#wkWeek').value : null;
  draft.date = $('#wkDate').value;
  draft.topic = $('#wkTopic').value;
  draft.groups = [...document.querySelectorAll('#wkGroups .chip[aria-pressed=true]')].map(b => b.textContent);
}

let rowUrls = [];

/** Выбор картинки с телефона (галерея, скриншот, фото). */
function pickImage(onPicked) {
  const inp = el('input', { type: 'file', accept: 'image/*', class: 'visually-hidden' });
  inp.addEventListener('change', async () => {
    const file = inp.files[0];
    inp.remove();
    if (!file) return;
    try { onPicked(await imageFromFile(file)); }
    catch (e) { console.error(e); openForm({ title: t('wk.img.title'), message: t('wk.img.cantRead'), submit: t('form.ok'), onSubmit: () => null }); }
  });
  document.body.append(inp);
  inp.click();
}

/** Картинка вопроса или ответа в редакторе: превью, «Заменить», «Убрать»; без картинки — «+ Рисунок». */
function imageBlock(q, i, field) {
  const img = q[field];
  const set = v => { readRows(); draft.questions[i][field] = v; drawRows(); };
  const addLabel = field === 'image' ? t('wk.img.add') : t('wk.img.addKey');
  if (!img) return el('button', { type: 'button', class: 'btn-link wk-img-add', text: addLabel, onclick: () => pickImage(set) });
  const url = URL.createObjectURL(img.blob);
  rowUrls.push(url);
  return el('div', { class: `wk-img${field === 'keyImage' ? ' key' : ''}` },
    el('img', { src: url, alt: field === 'image' ? t('wk.img.q', { n: i + 1 }) : t('wk.img.key', { n: i + 1 }) }),
    el('div', { class: 'wk-img-bar' },
      el('span', { class: 'row-sub', text: field === 'image' ? t('wk.img.size', { w: Math.round(img.w), h: Math.round(img.h) }) : t('wk.img.keyNote') }),
      el('button', { type: 'button', class: 'btn-link', text: t('wk.img.replace'), onclick: () => pickImage(set) }),
      el('button', { type: 'button', class: 'btn-link danger-link', text: t('wk.img.remove'), onclick: () => set(null) })));
}

function drawRows() {
  const box = $('#wkQuestions');
  box.textContent = '';
  rowUrls.forEach(u => URL.revokeObjectURL(u));
  rowUrls = [];
  draft.questions.forEach((q, i) => {
    box.append(el('div', { class: 'wk-q' },
      el('span', { class: 'wk-q-n', text: String(i + 1) }),
      el('div', { class: 'wk-q-body' },
        el('textarea', { class: 'wk-q-text', rows: '2', 'data-i': i, placeholder: t('wk.qText'), 'aria-label': `${t('wk.qText')} ${i + 1}` }, q.text),
        imageBlock(q, i, 'image'),
        el('input', { class: 'wk-q-key', 'data-i': i, value: q.key, placeholder: t('wk.qKey'), 'aria-label': `${t('wk.qKey')} ${i + 1}`, autocomplete: 'off' }),
        imageBlock(q, i, 'keyImage')),
      el('button', { type: 'button', class: 'icon-btn wk-q-del', 'aria-label': t('wk.qDelete'), onclick: () => { readRows(); draft.questions.splice(i, 1); drawRows(); } },
        svgX()),
    ));
  });
  $('#wkEditAddQ').hidden = draft.questions.length >= WK_MAX_Q;
  $('#wkQCount').textContent = t('wk.qOf', { n: draft.questions.length, max: WK_MAX_Q });
}

function svgX() {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.innerHTML = '<path d="M18 6L6 18M6 6l12 12"/>';
  return s;
}

function readRows() {
  document.querySelectorAll('.wk-q-text').forEach(x => { draft.questions[+x.dataset.i].text = x.value; });
  document.querySelectorAll('.wk-q-key').forEach(x => { draft.questions[+x.dataset.i].key = x.value; });
}

function pasteList(field) {
  readRows();
  openForm({
    title: field === 'text' ? t('wk.pasteQ') : t('wk.pasteK'),
    message: t('wk.pasteHint'),
    fields: [{ name: 'text', label: field === 'text' ? t('wk.qText') : t('wk.qKey'), type: 'textarea' }],
    submit: t('wk.pasteApply'),
    onSubmit: v => {
      const items = parseNumbered(v.text).filter(x => x.n >= 1 && x.n <= WK_MAX_Q);
      if (!items.length) return t('wk.pasteNone');
      for (const it of items) {
        while (draft.questions.length < it.n) draft.questions.push({ text: '', key: '' });
        draft.questions[it.n - 1][field] = it.text;
      }
      drawRows();
      return null;
    },
  });
}

async function saveEditor() {
  readRows();
  const msg = $('#wkEditMsg');
  const subjSel = $('#wkSubject').value;
  const subject = subjSel === '_other' ? $('#wkSubjectOther').value.trim() : subjSel;
  const questions = draft.questions.map(q => ({ text: q.text.replace(/\s+/g, ' ').trim(), key: q.key.trim(), image: q.image ?? null, keyImage: q.keyImage ?? null }));
  while (questions.length && !questions.at(-1).text && !questions.at(-1).key && !questions.at(-1).image && !questions.at(-1).keyImage) questions.pop();
  const problems = [];
  if (!subject) problems.push(t('wk.err.subject'));
  if (!questions.length) problems.push(t('wk.err.noQ'));
  questions.forEach((q, i) => { if (!q.text && !q.image) problems.push(t('wk.err.qText', { n: i + 1 })); });
  const week = $('#wkWeek').value.trim();
  if (week && !/^\d{1,3}$/.test(week)) problems.push(t('wk.err.week'));
  if (problems.length) { msg.textContent = problems.join(' '); msg.classList.add('error'); return; }
  const noKey = questions.map((q, i) => (q.key || q.keyImage ? null : i + 1)).filter(Boolean);

  const tests = await db.all('wtests');
  let code = draft.code ?? null;
  if (code === null) {
    // в школе код теста выдаёт школа (он печатается на бланке и должен быть единственным)
    if (['admin', 'curator'].includes(await mode())) {
      try { code = await issueCode(); } catch (e) { msg.textContent = t(`school.err.${e.code ?? 'server'}`); msg.classList.add('error'); return; }
    } else code = nextTestCode(tests);
  }
  const rec = {
    ...draft,
    id: draft.id ?? uid(),
    code,
    createdAt: draft.createdAt ?? Date.now(),
    subject, kind: getSeg('#wkKind'), lang: getSeg('#wkLang'),
    week: week ? +week : null, date: $('#wkDate').value, topic: $('#wkTopic').value.trim(),
    groups: [...document.querySelectorAll('#wkGroups .chip[aria-pressed=true]')].map(b => b.textContent),
    questions,
  };
  if (rec.code === null) { msg.textContent = t('wk.err.codes'); msg.classList.add('error'); return; }
  await db.put('wtests', rec);
  await setSetting('wkActive', rec.id);
  await setSetting('wkEdit', rec.id);
  draft = rec;
  msg.classList.toggle('error', false);
  msg.textContent = noKey.length ? t('wk.savedNoKey', { list: noKey.join(', ') }) : t('wk.saved');
  // уже печатали, а места полей изменились (добавили или убрали рисунок, вопрос) — старые бланки не подойдут
  if (rec.printedSig && rec.printedSig !== layoutSignature(rec)) { msg.textContent += ` ${t('wk.reprint')}`; msg.classList.add('error'); }
  $('#wkEditTitle').textContent = `${testTitle(rec)} · ${t('wk.code', { n: rec.code })}`;
  $('#wkEditDelete').hidden = false;
}

async function deleteTest() {
  if (!draft?.id) return;
  const sheets = await db.byIndex('wsheets', 'testId', draft.id);
  if (!confirmAsk(t(sheets.length ? 'wk.deleteAskSheets' : 'wk.deleteAsk', { name: testTitle(draft), n: sheets.length }))) return;
  for (const s of sheets) await db.del('wsheets', s.id);
  await db.del('wtests', draft.id);
  history.back();
}

// ---------- Печать ----------
export async function renderWeeklyPrint() {
  const id = await getActiveWeekly();
  const [test, students] = await Promise.all([id ? db.get('wtests', id) : null, db.all('students')]);
  $('#wkPrintNone').hidden = !!test;
  $('#wkPrintBody').hidden = !test;
  if (!test) return;
  $('#wkPrintTitle').textContent = testTitle(test);
  $('#wkPrintSub').textContent = [t(`wk.kind.${test.kind}`), t('wk.qCount', { n: test.questions.length }), t('wk.pages', { n: test.kind === 'est' && test.questions.length > 4 ? 2 : 1 }), t('wk.code', { n: test.code })].join(' · ');
  const groups = [...new Set(students.filter(s => s.status !== 'left').map(s => s.group).filter(Boolean))].sort(collator.compare);
  const sel = $('#wkPrintGroup');
  sel.textContent = '';
  sel.append(el('option', { value: '', text: t('wk.printBlank') }));
  const preferred = test.groups?.[0] ?? '';
  for (const g of groups) {
    const n = students.filter(s => s.group === g && s.status !== 'left').length;
    sel.append(el('option', { value: g, text: t('wk.printNamed', { group: g, n }), selected: g === preferred || null }));
  }
  $('#wkPrintStatus').textContent = '';
  $('#wkPrintBtn').onclick = () => printTest(test, sel.value);
  $('#wkCenter').value = await getSetting('wkCenter', '');
  $('#wkCenter').onchange = e => setSetting('wkCenter', e.target.value.trim());
}

async function printTest(test, group) {
  const status = $('#wkPrintStatus');
  const btn = $('#wkPrintBtn');
  btn.disabled = true;
  status.classList.remove('error');
  status.textContent = t('print.building');
  try {
    const students = group
      ? (await db.all('students')).filter(s => s.group === group && s.status !== 'left').sort((a, b) => collator.compare(a.name, b.name))
      : [];
    const [fonts, logo, center] = await Promise.all([loadFonts(), getSetting('logo', null), getSetting('wkCenter', '')]);
    const images = {};
    for (const [i, q] of test.questions.entries()) if (q.image) images[i + 1] = await pdfImage(q.image);
    const { doc, cut } = buildWeeklyPdf({ jsPDF: window.jspdf.jsPDF, fonts, test, students, center, logo: logo?.data ? logo : null, images });
    // запоминаем раскладку напечатанного бланка: если потом её изменить, приложение предупредит
    const sig = layoutSignature(test);
    if (test.printedSig !== sig) { test.printedSig = sig; await db.put('wtests', test); }
    const name = `${t('wk.file')}-${test.week ?? ''}-${subjectLabel(test.subject, getLang())}${group ? `-${group}` : ''}.pdf`.replace(/[\\/:*?"<>|]+/g, ' ');
    saveBlob(doc.output('blob'), name);
    status.textContent = t('print.ready') + (cut.length ? ` ${t('wk.cutWarn', { list: cut.join(', ') })}` : '');
    status.classList.toggle('error', cut.length > 0);
  } catch (e) {
    console.error(e);
    status.classList.add('error');
    status.textContent = t('print.error', { error: e.message });
  } finally {
    btn.disabled = false;
  }
}
