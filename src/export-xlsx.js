// Выгрузка пробника в Excel (ExcelJS — умеет цвета, ошибки красным). Язык — қаз или рус, выбирается при выгрузке.
import { PARTS } from './report.js';
import { DEFAULT_SUBJECTS, SECTIONS } from './subjects.js';

const L = {
  kk: {
    summary: 'Қорытынды', answers: 'Жауаптар', analysis: 'Сұрақтар талдауы', dynamics: 'Динамика', groups: 'Топтар',
    rank: 'Орын', id: 'ID', name: 'Аты-жөні', group: 'Тобы', variant: 'Нұсқа', p1: 'Бейіндік пән 1', p2: 'Бейіндік пән 2',
    total: 'Барлығы', pass: 'Шекті балл', yes: 'өтті', no: 'өтпеді', unknown: 'есептелмеді', note: 'Ескерту',
    manual: 'қолмен түзетілген', flags: 'тексеру керек: {n}', dup: 'бірнеше скан: {n}', key: 'Кілт', subject: 'Пән',
    n: '№', correctPct: 'Дұрыс, %', avgPoints: 'Орташа балл', commonWrong: 'Жиі қате жауап', topic: 'Тақырып', top10: 'Ең қиын 10',
    count: 'Оқушылар', passed: 'Шекті балдан өтті', avg: 'Орташа', change: 'Өзгеріс', title: 'Сынақ ҰБТ нәтижелері',
    legend: 'Қызыл — қате жауап, сары — жауап жоқ.', noName: '(тізімде жоқ)',
    creative: 'Шығармашылық (тарих + оқу, 30-дан)',
    wrongCount: 'Қателескендер', answered: 'Жазғандар', noneRight: 'Ешкім дұрыс жауап бермеді', allRight: 'Барлығы дұрыс жауап берді',
    noneRightLead: 'Бірде-бір оқушы толық дұрыс жауап бермеген сұрақтар', allRightLead: 'Барлық оқушы дұрыс жауап берген сұрақтар', noSuch: 'Мұндай сұрақ жоқ',
    analysisLead: 'Ең көп қателескен сұрақтан ең азына қарай',
    rating: 'Рейтинг', ratingTitle: 'Айлық тест рейтингі (кему ретімен)', results: 'Сынақ ҰБТ нәтижелері', students: 'Барлығы: {n} оқушы',
    hist: 'Қазақстан\nтарихы', mlit: 'Мат.\nсауаттылық', read: 'Оқу\nсауаттылығы', score: 'Балл',
    answersTitle: '{s} — оқушылардың жауаптары', block: '{v}-нұсқа · {n} оқушы', keyRow: 'КІЛТ', correctRow: 'Дұрыс жауап, %',
    legend2: 'Жасыл жол — дұрыс жауап кілті · Қызыл — қате · Сары — жауап жоқ · Ақ — дұрыс',
    passedLine: 'Шекті балдан өтті: {p} / {n}', avgLine: 'Орташа балл: {a}', creativeShort: 'Шығармашылық', notCounted: 'есептелмеді',
    mlitShort: 'Мат. сауаттылық',
  },
  ru: {
    summary: 'Итоги', answers: 'Ответы', analysis: 'Анализ вопросов', dynamics: 'Динамика', groups: 'Группы',
    rank: 'Место', id: 'ID', name: 'ФИО', group: 'Группа', variant: 'Вариант', p1: 'Профиль 1', p2: 'Профиль 2',
    total: 'Итого', pass: 'Порог', yes: 'прошёл', no: 'не прошёл', unknown: 'не посчитан', note: 'Замечания',
    manual: 'исправлен вручную', flags: 'проверить: {n}', dup: 'несколько сканов: {n}', key: 'Ключ', subject: 'Предмет',
    n: '№', correctPct: 'Верно, %', avgPoints: 'Средний балл', commonWrong: 'Частый неверный ответ', topic: 'Тема', top10: 'Топ-10 трудных',
    count: 'Учеников', passed: 'Прошли порог', avg: 'Среднее', change: 'Изменение', title: 'Результаты пробного ЕНТ',
    legend: 'Красный — неверный ответ, жёлтый — нет ответа.', noName: '(нет в списке)',
    creative: 'Творчество (история + чтение, из 30)',
    wrongCount: 'Ошиблись', answered: 'Писали', noneRight: 'Никто не ответил верно', allRight: 'Все ответили верно',
    noneRightLead: 'Вопросы, на которые ни один ученик не ответил полностью верно', allRightLead: 'Вопросы, на которые верно ответили все ученики', noSuch: 'Таких вопросов нет',
    analysisLead: 'От вопроса с наибольшим числом ошибок к наименьшему',
    rating: 'Рейтинг', ratingTitle: 'Рейтинг ежемесячного теста (по убыванию)', results: 'Результаты пробного ЕНТ', students: 'Всего: {n} учеников',
    hist: 'История\nКазахстана', mlit: 'Мат.\nграмотность', read: 'Грамотность\nчтения', score: 'Балл',
    answersTitle: '{s} — ответы учеников', block: 'Вариант {v} · {n} учеников', keyRow: 'КЛЮЧ', correctRow: 'Верных ответов, %',
    legend2: 'Зелёная строка — ключ · Красный — неверно · Жёлтый — нет ответа · Белый — верно',
    passedLine: 'Прошли порог: {p} / {n}', avgLine: 'Средний балл: {a}', creativeShort: 'Творчество', notCounted: 'не посчитан',
    mlitShort: 'Мат. грамотность',
  },
};
const fmt = (s, p) => s.replace(/\{(\w+)\}/g, (_, k) => p[k]);

export function subjectName(code, lang) {
  const s = SECTIONS.find(x => x.key === code) ?? DEFAULT_SUBJECTS.find(x => x.code === code);
  return s ? s[lang] : (code ?? '');
}
const SHORT = {
  kk: { history: 'ҚТ', mathLit: 'МС', reading: 'ОС', profile1: 'Б1', profile2: 'Б2' },
  ru: { history: 'ИК', mathLit: 'МГ', reading: 'ГЧ', profile1: 'П1', profile2: 'П2' },
};
const COUNTS = { history: 20, mathLit: 10, reading: 10, profile1: 40, profile2: 40 };

const FILL = c => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: c } });
const RED = FILL('FFFCA5A5'), YELLOW = FILL('FFFEF08A'), HEAD = FILL('FFD1FAE5'), GREEN = FILL('FFBBF7D0'), GREY = FILL('FFF1F5F9');

// Оформление отчёта «Айлық тест рейтингі және жауаптар» (как в образце центра)
const NAVY = 'FF1F3864', ZEBRA = FILL('FFF2F2F2'), KEYFILL = FILL('FFC6EFCE'), BLOCK = FILL('FFD9E1F2');
const PASS = FILL('FFE2F0D9'), FAIL = FILL('FFFBE2D5');
const BORDER = (() => { const b = { style: 'thin', color: { argb: 'FFA6A6A6' } }; return { top: b, left: b, bottom: b, right: b }; })();
// доля верных ниже этого — красным в строке «Дұрыс жауап, %»
export const LOW_PCT = 40;

function titleRows(ws, title, sub, cols) {
  ws.addRow([title]);
  ws.mergeCells(1, 1, 1, cols);
  Object.assign(ws.getCell(1, 1), { font: { name: 'Calibri', size: 14, bold: true, color: { argb: NAVY } }, alignment: { horizontal: 'center', vertical: 'middle' } });
  ws.getRow(1).height = 18.75;
  ws.addRow([sub]);
  ws.mergeCells(2, 1, 2, cols);
  Object.assign(ws.getCell(2, 1), { font: { name: 'Calibri', size: 10, color: { argb: 'FF595959' } }, alignment: { horizontal: 'center', vertical: 'middle', wrapText: true } });
}

function navyHeader(ws, values, height = 30) {
  const row = ws.addRow(values);
  row.height = height;
  row.eachCell(c => {
    c.fill = FILL(NAVY);
    c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    c.border = BORDER;
  });
  return row;
}

function bodyCell(c, { size = 10, align = 'center', bold = false, fill = null } = {}) {
  c.font = { name: 'Calibri', size, bold };
  c.alignment = { horizontal: align, vertical: 'middle' };
  c.border = BORDER;
  if (fill) c.fill = fill;
}

const fmtDate = iso => (iso || '').split('-').reverse().join('.');

function header(ws, values) {
  const row = ws.addRow(values);
  row.font = { bold: true };
  row.eachCell(c => { c.fill = HEAD; c.alignment = { vertical: 'middle', wrapText: true }; });
  return row;
}

/**
 * @param {object} ExcelJS
 * @param {object} report   buildReport(...)
 * @param {object} o        { test, lang: 'kk'|'ru' }
 */
export function buildWorkbook(ExcelJS, report, { test, lang = 'ru', center = '' }) {
  const t = L[lang];
  const wb = new ExcelJS.Workbook();
  wb.creator = 'ENT scanner';
  wb.created = new Date();
  const base = `${t.results}: ${test.name} · ${fmtDate(test.date)}`;

  // ---- Рейтинг (кему ретімен) ----
  const cols = 14;
  const rt = wb.addWorksheet(t.rating, {
    views: [{ state: 'frozen', xSplit: 3, ySplit: 3 }],
    pageSetup: { orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, horizontalCentered: true,
      margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 }, printTitlesRow: '3:3' },
  });
  titleRows(rt, `${center ? `${center} · ` : ''}${t.ratingTitle}`, `${base}   ·   ${fmt(t.students, { n: report.rows.length })}`, cols);
  navyHeader(rt, [t.rank, t.id, t.name, t.group, t.variant, t.hist, t.mlit, t.read, t.p1, t.score, t.p2, t.score, t.total, t.pass]);
  report.rows.forEach((r, i) => {
    const row = rt.addRow([
      r.rank ?? '', r.id, r.name || t.noName, r.group, r.variant,
      r.parts.history ?? '', r.parts.mathLit ?? '', r.parts.reading ?? '',
      r.creative ? t.creativeShort : subjectName(r.profiles[0], lang), r.creative ? '' : r.parts.profile1 ?? '',
      r.creative ? '' : subjectName(r.profiles[1], lang), r.creative ? '' : r.parts.profile2 ?? '',
      r.total ?? '', r.pass === null ? t.notCounted : r.pass ? t.yes : t.no,
    ]);
    row.height = 17.1;
    const zebra = i % 2 === 1 ? ZEBRA : null;
    for (let c = 1; c <= cols; c++) bodyCell(row.getCell(c), { align: [3, 4, 9, 11].includes(c) ? 'left' : 'center', fill: zebra });
    bodyCell(row.getCell(13), { size: 11, bold: true, fill: zebra });
    row.getCell(14).fill = r.pass === true ? PASS : r.pass === false ? FAIL : zebra ?? GREY;
  });
  rt.columns = [7, 7, 26, 10, 7, 10, 11, 12, 19, 6, 15, 6, 9, 10].map(width => ({ width }));
  rt.addRow([]);
  const done = report.summary.complete + report.summary.creative.count;
  const passed = report.summary.passed + report.summary.creative.passed;
  for (const text of [fmt(t.passedLine, { p: passed, n: done }), fmt(t.avgLine, { a: report.summary.avgTotal ?? '—' })]) {
    const row = rt.addRow([null, null, text]);
    row.getCell(3).font = { name: 'Calibri', size: 11, bold: true };
  }

  // ---- Листы предметов: ответы учеников по вариантам ----
  const subjects = [
    ...['history', 'mathLit', 'reading'].map(part => ({ part, code: part, sheet: part === 'mathLit' ? t.mlitShort : subjectName(part, lang) })),
    ...DEFAULT_SUBJECTS.filter(sub => report.rows.some(r => !r.creative && r.profiles.includes(sub.code)))
      .map(sub => ({ part: null, code: sub.code, sheet: subjectName(sub.code, lang) })),
  ];
  for (const sub of subjects) {
    // ученики этого предмета — в порядке рейтинга; профильный предмет может стоять у ученика первым или вторым
    const entries = report.rows.map(r => {
      const part = sub.part ?? (r.profiles[0] === sub.code ? 'profile1' : r.profiles[1] === sub.code ? 'profile2' : null);
      return part && r.parts[part] !== null && r.parts[part] !== undefined ? { r, part } : null;
    }).filter(Boolean);
    if (!entries.length) continue;
    const count = sub.part ? COUNTS[sub.part] : 40;
    const width = 4 + count;
    const ws = wb.addWorksheet(sub.sheet.slice(0, 31).replace(/[\\/?*[\]:]/g, ' '), {
      views: [{ state: 'frozen', xSplit: 4, ySplit: 2 }],
      pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, horizontalCentered: true,
        margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 } },
    });
    titleRows(ws, fmt(t.answersTitle, { s: subjectName(sub.code, lang) }), `${base}   ·   ${t.legend2}`, width);
    const variants = [...new Set(entries.map(e => e.r.variant))].sort();
    for (const v of variants) {
      const list = entries.filter(e => e.r.variant === v);
      // строка варианта
      const head = ws.addRow([fmt(t.block, { v, n: list.length })]);
      ws.mergeCells(head.number, 1, head.number, width);
      bodyCell(head.getCell(1), { size: 11, bold: true, align: 'left', fill: BLOCK });
      navyHeader(ws, ['№', t.name, t.group, t.score, ...Array.from({ length: count }, (_, i) => i + 1)], 18);
      // ключ
      const vk = test.keys?.[v];
      const keyOf = n => (sub.part ? vk?.[sub.part]?.[n]?.a : vk?.subjects?.[sub.code]?.[n]?.a) ?? '';
      const keyRow = ws.addRow(['', t.keyRow, '', '', ...Array.from({ length: count }, (_, i) => keyOf(i + 1))]);
      for (let c = 1; c <= width; c++) bodyCell(keyRow.getCell(c), { size: c > 4 ? 9 : 10, bold: true, align: c === 2 ? 'left' : 'center', fill: KEYFILL });
      // ученики
      const right = Array(count).fill(0);
      list.forEach(({ r, part }, i) => {
        const marks = Array.from({ length: count }, (_, q) => r.answers?.[part]?.[q + 1]?.marked ?? '');
        const row = ws.addRow([i + 1, r.name || t.noName, r.group, r.parts[part], ...marks]);
        const zebra = i % 2 === 1 ? ZEBRA : null;
        for (let c = 1; c <= 4; c++) bodyCell(row.getCell(c), { align: c === 2 ? 'left' : 'center', bold: c === 4, fill: zebra });
        marks.forEach((m, q) => {
          const wrong = (r.wrong?.[part] ?? []).find(x => x.n === q + 1);
          const cell = row.getCell(5 + q);
          bodyCell(cell, { size: 9, fill: wrong ? (m ? RED : YELLOW) : zebra });
          if (wrong) cell.note = `${t.key}: ${wrong.key}${wrong.points ? ` (${wrong.points}/${wrong.max ?? 2})` : ''}`;
          else if (keyOf(q + 1)) right[q]++;
        });
      });
      // доля полностью верных ответов по вопросу
      const pct = ws.addRow([t.correctRow, '', '', '', ...right.map(x => Math.round((x / list.length) * 100))]);
      ws.mergeCells(pct.number, 1, pct.number, 4);
      bodyCell(pct.getCell(1), { size: 9, bold: true, align: 'left', fill: BLOCK });
      right.forEach((x, q) => {
        const cell = pct.getCell(5 + q);
        bodyCell(cell, { size: 8, bold: true, fill: BLOCK });
        if (Math.round((x / list.length) * 100) < LOW_PCT) cell.font = { name: 'Calibri', size: 8, bold: true, color: { argb: 'FFC00000' } };
      });
      ws.addRow([]);
    }
    ws.columns = [4, 24, 9, 6, ...Array(count).fill(sub.part ? 4.4 : 4.6)].map(w => ({ width: w }));
    // в профильных 31–40 ответ из 2–3 букв — колонки чуть шире
    if (!sub.part) for (let c = 35; c <= 44; c++) ws.getColumn(c).width = 5.4;
  }

  // ---- Топтар: средние по группам ----
  const gs = wb.addWorksheet(t.groups, { views: [{ state: 'frozen', ySplit: 1 }] });
  navyHeader(gs, [t.group, t.count, t.passed, ...PARTS.map(p => (p.startsWith('profile') ? t[p === 'profile1' ? 'p1' : 'p2'] : subjectName(p, lang))), `${t.avg} ${t.total.toLowerCase()}`]);
  report.groups.forEach((g, i) => {
    const row = gs.addRow([g.group, g.count, g.passed, ...PARTS.map(p => g.avg[p]), g.avgTotal]);
    row.eachCell({ includeEmpty: true }, (c, n) => bodyCell(c, { align: n === 1 ? 'left' : 'center', bold: n === 9, fill: i % 2 ? ZEBRA : null }));
  });
  gs.columns = [14, 10, 12, 14, 14, 14, 14, 14, 14].map(width => ({ width }));

  // ---- Анализ вопросов: от самых частых ошибок к самым редким ----
  const s3 = wb.addWorksheet(t.analysis, { views: [{ state: 'frozen', ySplit: 2 }] });
  s3.addRow([t.analysisLead]).font = { italic: true, color: { argb: 'FF64748B' } };
  header(s3, [t.subject, t.variant, t.n, t.key, t.wrongCount, t.answered, t.correctPct, t.avgPoints, t.commonWrong, t.topic, t.top10]);
  for (const q of report.questions) {
    const row = s3.addRow([subjectName(q.subject, lang), q.variant, q.n, q.key, q.wrong, q.answered, q.correctPct, q.avgPoints,
      q.commonWrong ? `${q.commonWrong} (${q.commonWrongCount})` : '', q.topic, q.top10 ? '★' : '']);
    row.getCell(5).font = { bold: true };
    if (q.top10) row.eachCell(c => { c.fill = RED; });
    else if (q.correctPct < 50) row.getCell(7).fill = YELLOW;
  }
  s3.columns = [26, 8, 6, 8, 12, 10, 10, 12, 20, 30, 12].map(width => ({ width }));

  // ---- Никто не ответил верно / все ответили верно ----
  const listSheet = (name, lead, qs, fill) => {
    const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 2 }] });
    ws.addRow([lead]).font = { italic: true, color: { argb: 'FF64748B' } };
    header(ws, [t.subject, t.variant, t.n, t.key, t.answered, t.commonWrong, t.topic]);
    if (!qs.length) ws.addRow([t.noSuch]).font = { italic: true };
    for (const q of [...qs].sort((a, b) => a.subject.localeCompare(b.subject) || a.variant.localeCompare(b.variant) || a.n - b.n)) {
      const row = ws.addRow([subjectName(q.subject, lang), q.variant, q.n, q.key, q.answered,
        q.commonWrong ? `${q.commonWrong} (${q.commonWrongCount})` : '', q.topic]);
      row.getCell(1).fill = fill;
    }
    ws.columns = [26, 8, 6, 8, 10, 20, 30].map(width => ({ width }));
  };
  listSheet(t.noneRight, t.noneRightLead, report.questions.filter(q => q.answered > 0 && q.correct === 0), RED);
  listSheet(t.allRight, t.allRightLead, report.questions.filter(q => q.answered > 0 && q.correct === q.answered), GREEN);

  // ---- Динамика ----
  const s4 = wb.addWorksheet(t.dynamics, { views: [{ state: 'frozen', xSplit: 3, ySplit: 1 }] });
  header(s4, [t.id, t.name, t.group, ...report.dynamics.tests.map(x => `${x.name} (${(x.date || '').split('-').reverse().join('.')})`), t.change]);
  for (const r of report.dynamics.rows) {
    const row = s4.addRow([r.id, r.name, r.group, ...r.totals.map(v => v ?? ''), r.change ?? '']);
    const ch = row.getCell(4 + r.totals.length);
    if (r.change > 0) ch.fill = GREEN; else if (r.change < 0) ch.fill = RED;
  }
  s4.columns = [{ width: 7 }, { width: 28 }, { width: 9 }, ...report.dynamics.tests.map(() => ({ width: 16 })), { width: 11 }];

  return wb;
}
