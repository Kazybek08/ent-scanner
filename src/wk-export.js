// Excel по недельным тестам (ExcelJS): отчёт учителя по одному тесту и сводка для школы.
import { subjectLabel } from './wk-subjects.js';
import { GRADE_BANDS, RISK_PCT, RISK_DROP } from './wk-scoring.js';

const L = {
  kk: {
    results: 'Нәтижелер', questions: 'Сұрақтар', missing: 'Тапсырмағандар', summary: 'Жиынтық', groups: 'Топтар',
    students: 'Оқушылар', attention: 'Назар аудару керек',
    place: 'Орын', id: 'ID', name: 'Аты-жөні', group: 'Тобы', score: 'Балл', pct: '%', grade: 'Баға', note: 'Ескерту',
    notGraded: 'тексерілмеген: {n}', noPage: '2-бет жоқ', dupes: 'қайта скан: {n}', noName: '(тізімде жоқ)',
    n: '№', question: 'Сұрақ', key: 'Кілт', right: 'Дұрыс', half: 'Жартылай', wrong: 'Қате', empty: 'Бос', done: 'Орындалуы, %',
    lead: 'Ең қиын сұрақтан бастап. Дұрыс — 1 балл, жартылай — 0,5.', subject: 'Пән', week: 'Апта', avg: 'Орташа, %',
    tests: 'Тест саны', weakest: 'Ең әлсіз пән', reason: 'Себебі', low: `орташа ${RISK_PCT}%-дан төмен`, drop: `${RISK_DROP}+ пунктке төмендеді`,
    picture: '[сурет]', title: 'Апталық тест', school: 'Апталық тесттер: мектеп бойынша жиынтық',
    bands: `Баға: 5 — ${GRADE_BANDS[0].min}% бастап, 4 — ${GRADE_BANDS[1].min}%, 3 — ${GRADE_BANDS[2].min}%`, all: 'Барлығы', date: 'Күні', topic: 'Тақырып',
  },
  ru: {
    results: 'Результаты', questions: 'Вопросы', missing: 'Не сдали', summary: 'Сводка', groups: 'Группы',
    students: 'Ученики', attention: 'Требуют внимания',
    place: 'Место', id: 'ID', name: 'ФИО', group: 'Группа', score: 'Балл', pct: '%', grade: 'Оценка', note: 'Замечания',
    notGraded: 'не проверено: {n}', noPage: 'нет 2-й страницы', dupes: 'повторный скан: {n}', noName: '(нет в списке)',
    n: '№', question: 'Вопрос', key: 'Ключ', right: 'Верно', half: 'Частично', wrong: 'Неверно', empty: 'Пусто', done: 'Выполнение, %',
    lead: 'От самого трудного вопроса. Верно — 1 балл, частично — 0,5.', subject: 'Предмет', week: 'Неделя', avg: 'Среднее, %',
    tests: 'Тестов', weakest: 'Слабый предмет', reason: 'Причина', low: `средний ниже ${RISK_PCT}%`, drop: `падение на ${RISK_DROP}+ пунктов`,
    picture: '[рисунок]', title: 'Еженедельный тест', school: 'Еженедельные тесты: сводка по школе',
    bands: `Оценка: 5 — от ${GRADE_BANDS[0].min}%, 4 — от ${GRADE_BANDS[1].min}%, 3 — от ${GRADE_BANDS[2].min}%`, all: 'Всего', date: 'Дата', topic: 'Тема',
  },
};
const fmt = (s, p) => s.replace(/\{(\w+)\}/g, (_, k) => p[k]);
const FILL = c => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: c } });
const HEAD = FILL('FFDBEAFE'), RED = FILL('FFFCA5A5'), ORANGE = FILL('FFFED7AA'), YELLOW = FILL('FFFEF08A'), GREEN = FILL('FFBBF7D0'), GREY = FILL('FFF1F5F9');
const pctFill = p => (p === null || p === undefined ? GREY : p >= 85 ? GREEN : p >= 65 ? YELLOW : p >= 40 ? ORANGE : RED);
const gradeFill = g => ({ 5: GREEN, 4: YELLOW, 3: ORANGE, 2: RED }[g] ?? GREY);

function header(ws, values) {
  const row = ws.addRow(values);
  row.font = { bold: true };
  row.eachCell(c => { c.fill = HEAD; c.alignment = { vertical: 'middle', wrapText: true }; });
  return row;
}
const title = (ws, text, sub) => {
  ws.addRow([text]).font = { bold: true, size: 14 };
  if (sub) ws.addRow([sub]).font = { color: { argb: 'FF64748B' } };
  ws.addRow([]);
};
const fmtDate = iso => (iso ? iso.split('-').reverse().join('.') : '');

export const testFileName = (test, lang) =>
  `${lang === 'kk' ? 'апталық' : 'неделя'}-${test.week ?? ''}-${subjectLabel(test.subject, lang)}.xlsx`.replace(/[\\/:*?"<>|]+/g, ' ');

/** Отчёт учителя по одному тесту. report — testReport(...). */
export function buildTestWorkbook(ExcelJS, report, { test, lang = 'ru' }) {
  const T = L[lang];
  const wb = new ExcelJS.Workbook();
  const subj = subjectLabel(test.subject, lang);
  const head = `${T.title} · ${subj} · ${T.week} ${test.week ?? ''} · ${fmtDate(test.date)}`;
  const n = test.questions.length;

  // --- Результаты ---
  const ws = wb.addWorksheet(T.results, { views: [{ state: 'frozen', ySplit: 4, xSplit: 3 }] });
  title(ws, head, [test.topic ? `${T.topic}: ${test.topic}` : '', T.bands].filter(Boolean).join(' · '));
  header(ws, [T.place, T.id, T.name, T.group, ...Array.from({ length: n }, (_, i) => i + 1), T.score, T.pct, T.grade, T.note]);
  for (const r of report.rows) {
    const notes = [];
    if (!r.complete && !r.missingPage) notes.push(fmt(T.notGraded, { n: r.count - r.graded }));
    if (r.missingPage) notes.push(T.noPage);
    if (r.dupes) notes.push(fmt(T.dupes, { n: r.dupes }));
    const row = ws.addRow([r.place ?? '', r.studentId, r.name ?? T.noName, r.group, ...r.grades.map(g => g ?? ''), r.score, r.pct ?? '', r.grade ?? '', notes.join('; ')]);
    r.grades.forEach((g, i) => {
      const c = row.getCell(5 + i);
      c.alignment = { horizontal: 'center' };
      if (g === 0) c.fill = RED; else if (g === 0.5) c.fill = YELLOW; else if (g === null) c.fill = GREY;
    });
    row.getCell(6 + n).fill = pctFill(r.pct);
    row.getCell(7 + n).fill = gradeFill(r.grade);
  }
  ws.getColumn(3).width = 30; ws.getColumn(4).width = 10; ws.getColumn(n + 8).width = 28;
  for (let i = 5; i < 5 + n; i++) ws.getColumn(i).width = 4.5;

  // --- Вопросы (от трудного к лёгкому) ---
  const wq = wb.addWorksheet(T.questions);
  title(wq, head, T.lead);
  header(wq, [T.n, T.question, T.key, T.right, T.half, T.wrong, T.empty, T.done]);
  for (const q of [...report.questions].sort((a, b) => (a.pct ?? 101) - (b.pct ?? 101))) {
    const row = wq.addRow([q.n, q.text || T.picture, q.key || (q.keyImage ? T.picture : ''), q.right, q.half, q.wrong, q.empty, q.pct ?? '']);
    row.getCell(8).fill = pctFill(q.pct);
    row.getCell(2).alignment = { wrapText: true, vertical: 'top' };
  }
  wq.getColumn(2).width = 60; wq.getColumn(3).width = 24;

  // --- Не сдали ---
  const wm = wb.addWorksheet(T.missing);
  title(wm, head);
  header(wm, [T.id, T.name, T.group]);
  for (const s of report.notSubmitted) wm.addRow([s.id, s.name, s.group]);
  wm.getColumn(2).width = 30;
  return wb;
}

/** Сводка для школы. school — schoolReport(...). */
export function buildSchoolWorkbook(ExcelJS, school, { lang = 'ru', periodNote = '' } = {}) {
  const T = L[lang];
  const wb = new ExcelJS.Workbook();
  const sub = [periodNote, T.bands].filter(Boolean).join(' · ');

  // --- Предметы × недели ---
  const ws = wb.addWorksheet(T.summary);
  title(ws, T.school, sub);
  header(ws, [T.subject, ...school.weeks.map(w => `${T.week} ${w}`), T.all]);
  for (const m of school.matrix) {
    const row = ws.addRow([subjectLabel(m.subject, lang), ...m.weeks.map(c => c.avg ?? ''), m.total.avg ?? '']);
    m.weeks.forEach((c, i) => { row.getCell(2 + i).fill = pctFill(c.avg); });
    row.getCell(2 + m.weeks.length).fill = pctFill(m.total.avg);
    row.getCell(2 + m.weeks.length).font = { bold: true };
  }
  ws.getColumn(1).width = 30;

  // --- Группы × предметы ---
  const wg = wb.addWorksheet(T.groups);
  title(wg, T.school, sub);
  header(wg, [T.group, ...school.subjects.map(s => subjectLabel(s, lang)), T.all]);
  for (const g of school.groups) {
    const row = wg.addRow([g.group, ...g.subjects.map(c => c.avg ?? ''), g.total.avg ?? '']);
    g.subjects.forEach((c, i) => { row.getCell(2 + i).fill = pctFill(c.avg); });
    row.getCell(2 + g.subjects.length).fill = pctFill(g.total.avg);
  }
  wg.getColumn(1).width = 14;

  // --- Ученики × тесты ---
  const wst = wb.addWorksheet(T.students, { views: [{ state: 'frozen', ySplit: 4, xSplit: 3 }] });
  title(wst, T.school, sub);
  const cols = school.tests;
  header(wst, [T.id, T.name, T.group, ...cols.map(t => `${subjectLabel(t.subject, lang)} · ${t.week ?? ''}`), T.avg, T.weakest]);
  for (const s of [...school.students].sort((a, b) => String(a.group).localeCompare(String(b.group)) || String(a.name).localeCompare(String(b.name)))) {
    const pcts = cols.map(t => s.results.find(r => r.test.id === t.id)?.pct ?? null);
    const row = wst.addRow([s.studentId, s.name ?? T.noName, s.group, ...pcts.map(p => p ?? ''), s.avg ?? '', s.weakest ? subjectLabel(s.weakest.subject, lang) : '']);
    pcts.forEach((p, i) => { if (p !== null) row.getCell(4 + i).fill = pctFill(p); });
    row.getCell(4 + cols.length).fill = pctFill(s.avg);
  }
  wst.getColumn(2).width = 30;

  // --- Требуют внимания ---
  const wa = wb.addWorksheet(T.attention);
  title(wa, T.attention, sub);
  header(wa, [T.id, T.name, T.group, T.avg, T.tests, T.weakest, T.reason]);
  for (const s of school.atRisk) {
    const why = s.reasons.map(r => (r === 'low' ? T.low : `${T.drop}: ${s.drops.map(d => `${subjectLabel(d.subject, lang)} ${d.from}→${d.to}`).join(', ')}`));
    const row = wa.addRow([s.studentId, s.name ?? T.noName, s.group, s.avg ?? '', s.tests, s.weakest ? `${subjectLabel(s.weakest.subject, lang)} (${s.weakest.avg}%)` : '', why.join('; ')]);
    row.getCell(4).fill = pctFill(s.avg);
  }
  wa.getColumn(2).width = 30; wa.getColumn(6).width = 26; wa.getColumn(7).width = 50;
  return wb;
}
