// Проверка недельного теста учителем: вырезки рукописных ответов и кнопки ✓ 1 / ½ / ✗ 0.
// Режим «по вопросам» (один вопрос у всех учеников, ключ сверху — быстро и одинаково строго)
// и «по ученикам» (вся работа одного ученика). Совсем пустые поля уже отмечены 0 — их можно поменять.
import { db } from './db.js';
import { t } from './i18n.js';
import { $, el } from './util.js';
import { getActiveWeekly, testTitle } from './wk-tests.js';
import { collectWork, answerState, scoreWork, sheetFor } from './wk-scoring.js';

let mode = 'q';           // q — по вопросам, s — по ученикам
let current = 1;          // номер вопроса
let currentStudent = null;
let onlyTodo = false;
let urls = [];
let state = null;         // { test, works, students }

const STATE_LABEL = { right: 'wk.g.right', half: 'wk.g.half', wrong: 'wk.g.wrong', empty: 'wk.g.empty', todo: 'wk.g.todo' };

export function initWeeklyGrade() {
  $('#wkGradeMode').querySelectorAll('button').forEach(b => b.addEventListener('click', () => { mode = b.dataset.value; draw(); }));
  $('#wkGradeTodo').addEventListener('change', e => { onlyTodo = e.target.checked; draw(); });
  $('#wkGradeStudent').addEventListener('change', e => { currentStudent = e.target.value; draw(); });
  $('#wkGradeNext').addEventListener('click', () => {
    if (mode === 'q') { current = current % state.test.questions.length + 1; }
    else {
      const ids = orderedWorks().map(w => w.studentId);
      currentStudent = ids[(ids.indexOf(currentStudent) + 1) % ids.length];
    }
    draw();
    window.scrollTo(0, 0);
  });
  // клавиатура (на ноутбуке): 1 — верно, 2 — частично, 0 — неверно для первого непроверенного ответа
  document.addEventListener('keydown', e => {
    if ($('[data-screen=wkgrade]').hidden || e.target.matches('input, textarea, select')) return;
    const v = { 1: 1, 2: 0.5, 0: 0 }[e.key];
    if (v === undefined) return;
    const card = document.querySelector('.ans-card[data-state=todo]');
    if (card) card.querySelector(`[data-v="${v}"]`).click();
  });
}

const collator = new Intl.Collator(['kk', 'ru'], { sensitivity: 'base', numeric: true });
function orderedWorks() {
  const byId = new Map(state.students.map(s => [s.id, s]));
  return [...state.works.values()].sort((a, b) => collator.compare(byId.get(a.studentId)?.name ?? a.studentId, byId.get(b.studentId)?.name ?? b.studentId));
}

let token = 0;
export async function renderWeeklyGrade() {
  const my = ++token;
  const id = await getActiveWeekly();
  const [test, students, sheets] = await Promise.all([id ? db.get('wtests', id) : null, db.all('students'), id ? db.byIndex('wsheets', 'testId', id) : []]);
  if (my !== token) return;
  $('#wkGradeNone').hidden = !!test;
  $('#wkGradeBody').hidden = !test;
  if (!test) return;
  state = { test, students, works: collectWork(test, sheets) };
  if (current > test.questions.length) current = 1;
  $('#wkGradeTitle').textContent = testTitle(test);
  draw();
}

function draw() {
  if (!state) return;
  urls.forEach(u => URL.revokeObjectURL(u));
  urls = [];
  const { test } = state;
  const works = orderedWorks();
  $('#wkGradeMode').querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.value === mode)));
  $('#wkGradeEmpty').hidden = works.length > 0;
  $('#wkGradeMain').hidden = !works.length;
  if (!works.length) return;
  const byId = new Map(state.students.map(s => [s.id, s]));
  const nameOf = id => byId.get(id)?.name ?? t('wk.unknownStudent', { id });

  // вопросы-кнопки с числом непроверенных
  const chips = $('#wkGradeChips');
  chips.textContent = '';
  test.questions.forEach((q, i) => {
    const n = i + 1;
    const todo = works.filter(w => { const s = sheetFor(test, w, n); return s && answerState(s, n) === 'todo'; }).length;
    chips.append(el('button', { type: 'button', class: `qchip${todo ? '' : ' done'}`, 'aria-pressed': String(mode === 'q' && n === current),
      onclick: () => { mode = 'q'; current = n; draw(); } }, String(n), todo ? el('small', { text: String(todo) }) : null));
  });
  $('#wkGradeChips').hidden = mode !== 'q';
  $('#wkGradeStudentWrap').hidden = mode !== 's';

  const list = $('#wkGradeList');
  list.textContent = '';
  const head = $('#wkGradeHead');
  head.textContent = '';

  if (mode === 'q') {
    const q = test.questions[current - 1];
    head.append(
      el('div', { class: 'row-sub', text: t('wk.qN', { n: current, total: test.questions.length }) }),
      q.text ? el('p', { class: 'wk-qtext', text: q.text }) : null,
      picture(q.image, 'q-img', t('wk.img.q', { n: current })),
      el('p', { class: 'wk-key' }, el('span', { text: `${t('wk.key')}: ` }), el('b', { text: q.key || (q.keyImage ? '' : t('wk.noKey')) })),
      picture(q.keyImage, 'key-img', t('wk.img.key', { n: current })),
    );
    let shown = 0;
    for (const w of works) {
      const sheet = sheetFor(test, w, current);
      if (!sheet) continue;
      const st = answerState(sheet, current);
      if (onlyTodo && st !== 'todo') continue;
      list.append(card(sheet, current, nameOf(w.studentId)));
      shown++;
    }
    if (!shown) list.append(el('li', { class: 'card note ok-note', text: t('wk.g.allDone') }));
    $('#wkGradeNext').textContent = t('wk.g.nextQ');
  } else {
    if (!currentStudent || !state.works.has(currentStudent)) currentStudent = works[0].studentId;
    const sel = $('#wkGradeStudent');
    sel.textContent = '';
    for (const w of works) {
      const sc = scoreWork(test, w);
      sel.append(el('option', { value: w.studentId, selected: w.studentId === currentStudent || null,
        text: `${nameOf(w.studentId)} — ${sc.complete ? `${sc.score}/${sc.count}` : t('wk.g.left', { n: sc.count - sc.graded })}` }));
    }
    const w = state.works.get(currentStudent);
    const sc = scoreWork(test, w);
    head.append(el('p', { class: 'wk-total', text: t('wk.g.total', { score: sc.score, count: sc.count }) + (sc.missingPage ? ` · ${t('wk.g.noPage')}` : '') }));
    test.questions.forEach((q, i) => {
      const n = i + 1;
      const sheet = sheetFor(test, w, n);
      if (!sheet) return;
      if (onlyTodo && answerState(sheet, n) !== 'todo') return;
      list.append(card(sheet, n, `${n}. ${q.text || t('wk.img.only')}`, q.key, q));
    });
    $('#wkGradeNext').textContent = t('wk.g.nextS');
  }
}

/** Картинка вопроса или ключа (из Word или добавленная учителем); нажатие — крупнее. */
function picture(img, cls, alt) {
  if (!img?.blob) return null;
  const u = URL.createObjectURL(img.blob);
  urls.push(u);
  return el('img', { class: `q-pic ${cls}`, src: u, alt, onclick: e => e.currentTarget.classList.toggle('zoom') });
}

function card(sheet, n, title, key = null, q = null) {
  const st = answerState(sheet, n);
  const li = el('li', { class: 'ans-card', 'data-state': st });
  const crop = sheet.crops?.[n];
  const url = crop ? URL.createObjectURL(crop) : null;
  if (url) urls.push(url);
  const label = el('span', { class: `ans-state s-${st}`, text: t(STATE_LABEL[st]) });
  const buttons = [[1, '✓ 1', 'wk.g.right'], [0.5, '½', 'wk.g.half'], [0, '✗ 0', 'wk.g.wrong']].map(([v, text, aria]) =>
    el('button', { type: 'button', class: `gbtn g${String(v).replace('.', '')}`, 'data-v': v, 'aria-label': t(aria), 'aria-pressed': String(sheet.grades?.[n] === v || (v === 0 && st === 'empty')), text,
      onclick: () => setGrade(sheet, n, v, li) }));
  li.append(...[
    el('div', { class: 'ans-head' }, el('span', { class: 'ans-name', text: title }), label),
    q ? picture(q.image, 'q-img small', t('wk.img.q', { n })) : null,
    key !== null ? el('div', { class: 'row-sub wk-key-small', text: `${t('wk.key')}: ${key || (q?.keyImage ? '' : t('wk.noKey'))}` }) : null,
    q ? picture(q.keyImage, 'key-img', t('wk.img.key', { n })) : null,
    url ? el('img', { class: 'ans-img', src: url, alt: t('wk.answerImg'), loading: 'lazy', onclick: e => e.currentTarget.classList.toggle('zoom') }) : el('p', { class: 'note', text: t(sheet.syncedBy && !sheet.thumb ? 'sync.otherPhoneWeekly' : 'wk.g.noCrop') }),
  ].filter(Boolean));
  if (sheet.solutions?.[n]) {
    const sol = el('button', { type: 'button', class: 'btn-link', text: t('wk.g.solution'), onclick: () => {
      const u = URL.createObjectURL(sheet.solutions[n]);
      urls.push(u);
      sol.replaceWith(el('img', { class: 'ans-img sol', src: u, alt: t('wk.g.solution'), onclick: e => e.currentTarget.classList.toggle('zoom') }));
    } });
    li.append(sol);
  }
  li.append(el('div', { class: 'gbtns' }, buttons));
  return li;
}

async function setGrade(sheet, n, v, li) {
  sheet.grades = { ...(sheet.grades ?? {}), [n]: v };
  await db.put('wsheets', sheet);
  const st = answerState(sheet, n);
  li.dataset.state = st;
  const label = li.querySelector('.ans-state');
  label.className = `ans-state s-${st}`;
  label.textContent = t(STATE_LABEL[st]);
  li.querySelectorAll('.gbtn').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.v === v)));
  // счётчики на кнопках вопросов
  const chip = $('#wkGradeChips').children[n - 1];
  if (chip) {
    const { test } = state;
    const todo = [...state.works.values()].filter(w => { const s = sheetFor(test, w, n); return s && answerState(s, n) === 'todo'; }).length;
    chip.classList.toggle('done', !todo);
    chip.querySelector('small')?.remove();
    if (todo) chip.append(el('small', { text: String(todo) }));
  }
  // режим «по ученикам»: обновить итог ученика сверху и в списке
  if (mode === 's') {
    const w = state.works.get(currentStudent);
    const sc = scoreWork(state.test, w);
    const opt = $('#wkGradeStudent').selectedOptions[0];
    const name = state.students.find(s => s.id === currentStudent)?.name ?? t('wk.unknownStudent', { id: currentStudent });
    if (opt) opt.textContent = `${name} — ${sc.complete ? `${sc.score}/${sc.count}` : t('wk.g.left', { n: sc.count - sc.graded })}`;
    const total = $('#wkGradeHead .wk-total');
    if (total) total.textContent = t('wk.g.total', { score: sc.score, count: sc.count }) + (sc.missingPage ? ` · ${t('wk.g.noPage')}` : '');
  }
  // к следующему непроверенному
  const next = [...document.querySelectorAll('#wkGradeList .ans-card[data-state=todo]')].find(c => c.compareDocumentPosition(li) & Node.DOCUMENT_POSITION_PRECEDING);
  if (next) next.scrollIntoView({ behavior: 'smooth', block: 'center' });
}
