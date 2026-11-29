// Баллы и отчёты недельного теста. Чистые функции (без экрана и базы) — покрыты автотестами.
// Балл за вопрос: 1 — верно, 0,5 — частично, 0 — неверно или пусто. Ставит учитель;
// совсем пустое поле приложение заранее отмечает 0 (учитель может поменять).

import { pageOfQuestion, isLegacyVersion } from './wk-template.js';

export const VALUES = [1, 0.5, 0];

// Оценка по проценту (критерии суммативного оценивания: 85 / 65 / 40 %).
export const GRADE_BANDS = [{ min: 85, grade: 5 }, { min: 65, grade: 4 }, { min: 40, grade: 3 }, { min: 0, grade: 2 }];
export const gradeOf = pct => (pct === null || pct === undefined ? null : GRADE_BANDS.find(b => pct >= b.min - 1e-9).grade);

// Порог «нужна помощь»: средний процент ниже этого или падение на столько пунктов между двумя тестами по предмету.
export const RISK_PCT = 50;
export const RISK_DROP = 20;

const round1 = x => Math.round(x * 10) / 10;
const avg = list => (list.length ? round1(list.reduce((a, b) => a + b, 0) / list.length) : null);

/** Балл ответа n на листе: оценка учителя, иначе 0 за пустое поле, иначе null (ещё не проверено). */
export function gradeValue(sheet, n) {
  const g = sheet?.grades?.[n];
  if (VALUES.includes(g)) return g;
  if (sheet?.auto?.[n] === 'empty') return 0;
  return null;
}

/** Состояние ответа для экрана проверки и разбора вопросов. */
export function answerState(sheet, n) {
  const g = sheet?.grades?.[n];
  if (VALUES.includes(g)) return g === 1 ? 'right' : g === 0.5 ? 'half' : sheet?.auto?.[n] === 'empty' ? 'empty' : 'wrong';
  if (sheet?.auto?.[n] === 'empty') return 'empty';
  return 'todo';
}

// Страница листа: старые бланки (20–22) и гибкие (31–49) нумеруются отдельно, чтобы их страницы не путались.
const pageKey = s => `${!s.version || isLegacyVersion(s.version) ? 'L' : 'D'}${s.page}`;

/** На каком листе ученика вопрос n: гибкий бланк хранит номера своих вопросов (ns), старый — по правилу страниц. */
export function sheetFor(test, work, n) {
  let best = null;
  for (const s of Object.values(work?.pages ?? {})) {
    const has = s.ns?.length ? s.ns.includes(n) : pageOfQuestion(test.kind, n) === s.page;
    if (has && (!best || s.createdAt > best.createdAt)) best = s;
  }
  return best;
}

/** Листы, которые относятся к ученику: последний скан каждой страницы. Повторы считаются. */
export function collectWork(test, sheets) {
  const byStudent = new Map();
  for (const s of [...sheets].sort((a, b) => a.createdAt - b.createdAt)) {
    if (!s.ok || !s.studentId || s.testId !== test.id) continue;
    const w = byStudent.get(s.studentId) ?? { studentId: s.studentId, pages: {}, dupes: 0 };
    const key = pageKey(s);
    if (w.pages[key]) w.dupes++;
    w.pages[key] = s;
    byStudent.set(s.studentId, w);
  }
  return byStudent;
}

/** Итог ученика по тесту. */
export function scoreWork(test, work) {
  const count = test.questions.length;
  const grades = [];
  let score = 0, graded = 0, missingPage = false;
  for (let n = 1; n <= count; n++) {
    const sheet = sheetFor(test, work, n);
    if (!sheet) { missingPage = true; grades.push(null); continue; }
    const v = gradeValue(sheet, n);
    grades.push(v);
    if (v !== null) { score += v; graded++; }
  }
  const complete = !missingPage && graded === count;
  const pct = complete && count ? round1(score / count * 100) : null;
  return { grades, score, graded, count, complete, missingPage, pct, grade: gradeOf(pct), dupes: work.dupes };
}

/**
 * Отчёт по одному тесту.
 * @param {object} o  { test, sheets, students, group? }
 */
export function testReport({ test, sheets, students, group = '' }) {
  const byId = new Map(students.map(s => [s.id, s]));
  const works = collectWork(test, sheets);
  let rows = [...works.values()].map(w => {
    const st = byId.get(w.studentId);
    return { studentId: w.studentId, name: st?.name ?? null, group: st?.group ?? '', work: w, ...scoreWork(test, w) };
  });
  if (group) rows = rows.filter(r => r.group === group);
  rows.sort((a, b) => (b.complete - a.complete) || (b.score - a.score) || String(a.name ?? '').localeCompare(String(b.name ?? '')));
  let place = 0, prev = null;
  rows.forEach((r, i) => { if (r.complete) { if (r.score !== prev) { place = i + 1; prev = r.score; } r.place = place; } else r.place = null; });

  // разбор вопросов
  const questions = test.questions.map((q, i) => {
    const n = i + 1, st = { n, text: q.text, key: q.key, keyImage: !!q.keyImage, image: !!q.image, right: 0, half: 0, wrong: 0, empty: 0, todo: 0 };
    for (const r of rows) {
      const sheet = sheetFor(test, r.work, n);
      if (!sheet) continue;
      st[answerState(sheet, n)]++;
    }
    const graded = st.right + st.half + st.wrong + st.empty;
    st.graded = graded;
    st.pct = graded ? round1((st.right + st.half * 0.5) / graded * 100) : null;
    return st;
  });

  const done = rows.filter(r => r.complete);
  const gradeDist = { 5: 0, 4: 0, 3: 0, 2: 0 };
  for (const r of done) gradeDist[r.grade]++;
  const toGrade = questions.reduce((a, q) => a + q.todo, 0);

  // кто не сдал: активные ученики групп, которые писали тест
  const groups = group ? [group] : (test.groups?.length ? test.groups : [...new Set(rows.map(r => r.group).filter(Boolean))]);
  const notSubmitted = students
    .filter(s => s.status !== 'left' && groups.includes(s.group) && !works.has(s.id))
    .sort((a, b) => a.name.localeCompare(b.name));

  return {
    rows, questions, notSubmitted,
    summary: {
      submitted: rows.length, complete: done.length, toGrade,
      avgScore: avg(done.map(r => r.score)), avgPct: avg(done.map(r => r.pct)),
      gradeDist, count: test.questions.length,
    },
  };
}

/** Порядок тестов во времени: дата, затем неделя. */
export const byTime = (a, b) => (a.date || '').localeCompare(b.date || '') || (a.week ?? 0) - (b.week ?? 0) || a.createdAt - b.createdAt;

/**
 * Сводка школы за период: предметы × недели, группы × предметы, ученики и кому нужна помощь.
 * @param {object} o  { tests, sheets, students, group?, subject? }
 */
export function schoolReport({ tests, sheets, students, group = '', subject = '' }) {
  const list = tests.filter(t => !subject || t.subject === subject).sort(byTime);
  const byTest = new Map();
  for (const s of sheets) { if (!byTest.has(s.testId)) byTest.set(s.testId, []); byTest.get(s.testId).push(s); }

  const results = [];          // { test, studentId, group, pct }
  for (const t of list) {
    const rep = testReport({ test: t, sheets: byTest.get(t.id) ?? [], students, group });
    for (const r of rep.rows) if (r.complete) results.push({ test: t, studentId: r.studentId, name: r.name, group: r.group, pct: r.pct });
  }

  const weeks = [...new Set(list.map(t => t.week))].filter(w => w !== undefined && w !== null && w !== '').sort((a, b) => a - b);
  const subjects = [...new Set(list.map(t => t.subject))];
  const cell = (fn) => { const p = results.filter(fn).map(r => r.pct); return { avg: avg(p), n: p.length }; };

  const matrix = subjects.map(subj => ({
    subject: subj,
    weeks: weeks.map(w => cell(r => r.test.subject === subj && r.test.week === w)),
    total: cell(r => r.test.subject === subj),
  }));
  const groupNames = [...new Set(results.map(r => r.group).filter(Boolean))].sort();
  const groups = groupNames.map(g => ({
    group: g,
    subjects: subjects.map(subj => cell(r => r.group === g && r.test.subject === subj)),
    total: cell(r => r.group === g),
  }));

  // ученики: средний процент, последний результат по каждому предмету, падения
  const byStudent = new Map();
  for (const r of results) {
    if (!byStudent.has(r.studentId)) byStudent.set(r.studentId, { studentId: r.studentId, name: r.name, group: r.group, results: [] });
    byStudent.get(r.studentId).results.push(r);
  }
  const studentsOut = [...byStudent.values()].map(s => {
    const bySubj = {};
    for (const r of s.results) (bySubj[r.test.subject] ??= []).push(r.pct);
    const subjAvg = Object.fromEntries(Object.entries(bySubj).map(([k, v]) => [k, avg(v)]));
    const drops = Object.entries(bySubj)
      .filter(([, v]) => v.length >= 2 && v.at(-2) - v.at(-1) >= RISK_DROP)
      .map(([k, v]) => ({ subject: k, from: v.at(-2), to: v.at(-1) }));
    const weakest = Object.entries(subjAvg).sort((a, b) => a[1] - b[1])[0] ?? null;
    const average = avg(s.results.map(r => r.pct));
    const reasons = [];
    if (average !== null && average < RISK_PCT) reasons.push('low');
    if (drops.length) reasons.push('drop');
    return { ...s, avg: average, tests: s.results.length, subjAvg, drops, weakest: weakest && { subject: weakest[0], avg: weakest[1] }, reasons };
  }).sort((a, b) => (a.avg ?? 0) - (b.avg ?? 0));

  return {
    tests: list, weeks, subjects, matrix, groups, students: studentsOut,
    atRisk: studentsOut.filter(s => s.reasons.length),
    summary: { tests: list.length, results: results.length, students: studentsOut.length, avgPct: avg(results.map(r => r.pct)) },
  };
}

/** Следующий свободный код теста (1–1023): печатается на бланке, по нему скан находит тест. */
export function nextTestCode(tests, max = 1023) {
  const used = new Set(tests.map(t => t.code));
  const last = Math.max(0, ...tests.map(t => t.code ?? 0));
  for (let i = 1; i <= max; i++) {
    const c = ((last + i - 1) % max) + 1;
    if (!used.has(c)) return c;
  }
  return null;
}

/**
 * Разбор вставленного списком текста: «1. Вопрос», «2) ...», по строке на пункт.
 * Строки без номера приклеиваются к предыдущему пункту. Возвращает массив строк по порядку номеров.
 */
export function parseNumbered(text) {
  const NUM = /^(\d{1,2})\s*[.)\-–:]\s*(.*)$/;
  const lines = String(text).split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  // ни одного номера — каждая строка отдельный пункт (например, ключи по строке)
  if (!lines.some(l => NUM.test(l))) return lines.map((l, i) => ({ n: i + 1, text: l }));
  const out = [];
  let cur = null;
  for (const line of lines) {
    const m = line.match(NUM);
    if (m) { cur = { n: +m[1], text: m[2].trim() }; out.push(cur); }
    else if (cur) cur.text = `${cur.text} ${line}`.trim();
    else { cur = { n: out.length + 1, text: line }; out.push(cur); }
  }
  return out;
}
