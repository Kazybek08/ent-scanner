import { test } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import { buildReport, passInfo, DEFAULT_THRESHOLDS } from '../src/report.js';
import { buildWorkbook } from '../src/export-xlsx.js';

function key(seed = 0) {
  const k = { history: {}, mathLit: {}, reading: {}, subjects: { math: {}, physics: {} } };
  for (let n = 1; n <= 20; n++) k.history[n] = { a: 'ABCDE'[(n + seed) % 5], topic: n === 3 ? 'Казахское ханство' : '' };
  for (let n = 1; n <= 10; n++) { k.mathLit[n] = { a: 'B' }; k.reading[n] = { a: 'C' }; }
  for (const s of ['math', 'physics']) for (let n = 1; n <= 40; n++) k.subjects[s][n] = { a: n >= 31 ? 'AB' : 'D' };
  return k;
}
// бланк, где ученик ошибся в `wrong` вопросах истории и ничего не ответил в `blank` вопросах чтения
function sheet(id, studentId, k, { wrong = 0, blank = 0, createdAt = 1, edits } = {}) {
  const answers = { history: {}, mathLit: {}, reading: {}, profile1: {}, profile2: {} };
  for (let n = 1; n <= 20; n++) { const a = k.history[n].a; answers.history[n] = { marked: n <= wrong ? (a === 'A' ? 'B' : 'A') : a, weak: '', status: 'ok', scores: [] }; }
  for (let n = 1; n <= 10; n++) { answers.mathLit[n] = { marked: 'B', weak: '', status: 'ok', scores: [] }; answers.reading[n] = { marked: n <= blank ? '' : 'C', weak: '', status: 'ok', scores: [] }; }
  for (const s of ['profile1', 'profile2']) for (let n = 1; n <= 40; n++) answers[s][n] = { marked: n >= 31 ? 'AB' : 'D', weak: '', status: 'ok', scores: [] };
  return { id, ok: true, testId: 't1', createdAt, studentId, studentIdRaw: studentId, variant: '01', variantRaw: '01', subjects: ['math', 'physics'], answers, flags: [], edits };
}

const students = [
  { id: '0001', name: 'Әлібеков Нұрлан', group: '11А' },
  { id: '0002', name: 'Иванова Анна', group: '11А' },
  { id: '0003', name: 'Петров Илья', group: '11Б' },
];

test('порог: общий балл и минимумы по предметам', () => {
  const sc = { complete: true, total: 60, parts: { history: { points: 4 }, mathLit: { points: 5 }, reading: { points: 5 }, profile1: { points: 20 }, profile2: { points: 26 } } };
  assert.deepEqual(passInfo(sc, DEFAULT_THRESHOLDS), { pass: false, fails: ['history'] });
  sc.parts.history.points = 5;
  assert.equal(passInfo(sc).pass, true);
  assert.equal(passInfo({ complete: false }).pass, null, 'неполный балл — порог не решаем');
});

test('рейтинг, одинаковые места, последний скан ученика, средние по группам', () => {
  const k = key();
  const test1 = { id: 't1', name: 'Ноябрь', date: '2026-11-28', keys: { '01': k } };
  const results = [
    sheet('a', '0001', k, { wrong: 2, createdAt: 1 }),      // 138
    sheet('b', '0002', k, { wrong: 2, createdAt: 2 }),      // 138 — делит 1-е место
    sheet('c', '0003', k, { wrong: 5, blank: 3, createdAt: 3 }),   // 132
    sheet('d', '0003', k, { wrong: 1, createdAt: 0 }),      // старый скан Петрова — не считается
  ];
  const r = buildReport({ test: test1, students, results });
  assert.deepEqual(r.rows.map(x => [x.id, x.total, x.rank]), [['0001', 138, 1], ['0002', 138, 1], ['0003', 132, 3]]);
  assert.equal(r.rows.find(x => x.id === '0003').duplicates, 1);
  assert.equal(r.summary.passed, 3);
  assert.deepEqual(r.groups.map(g => [g.group, g.count, g.avgTotal]), [['11А', 2, 138], ['11Б', 1, 132]]);
});

test('анализ вопросов: процент верных, частый неверный ответ, тема', () => {
  const k = key();
  const test1 = { id: 't1', name: 'Ноябрь', date: '2026-11-28', keys: { '01': k } };
  const results = [sheet('a', '0001', k, { wrong: 3 }), sheet('b', '0002', k, { wrong: 3 }), sheet('c', '0003', k, { wrong: 1 })];
  const q = buildReport({ test: test1, students, results }).questions;
  const h3 = q.find(x => x.subject === 'history' && x.n === 3);
  assert.equal(h3.correctPct, 33, 'двое из трёх ошиблись');
  assert.equal(h3.topic, 'Казахское ханство');
  assert.equal(h3.commonWrongCount, 2);
  assert.equal(q.find(x => x.subject === 'history' && x.n === 1).correctPct, 0);
  assert.equal(q.find(x => x.subject === 'history' && x.n === 4).correctPct, 100);
  assert.ok(q.filter(x => x.top10).length <= 10);
  for (let i = 1; i < q.length; i++) assert.ok(q[i - 1].wrong >= q[i].wrong, 'по убыванию числа ошибок');
  assert.equal(q[0].wrong, 3, 'первым — вопрос, где ошиблись все');
  assert.equal(q.find(x => x.subject === 'history' && x.n === 1).correct, 0);
  assert.equal(q.find(x => x.subject === 'history' && x.n === 4).wrong, 0);
});

test('динамика по двум пробникам', () => {
  const k = key();
  const t1 = { id: 't1', name: 'Октябрь', date: '2026-10-30', createdAt: 1, keys: { '01': k } };
  const t2 = { id: 't2', name: 'Ноябрь', date: '2026-11-28', createdAt: 2, keys: { '01': k } };
  const r1 = [sheet('a', '0001', k, { wrong: 6 })];
  const r2 = [sheet('b', '0001', k, { wrong: 1 }), sheet('c', '0002', k, {})];
  const rep = buildReport({ test: t2, students, results: r2, history: [{ test: t2, results: r2 }, { test: t1, results: r1 }] });
  assert.deepEqual(rep.dynamics.tests.map(x => x.name), ['Октябрь', 'Ноябрь']);
  const a = rep.dynamics.rows.find(x => x.id === '0001');
  assert.deepEqual(a.totals, [134, 139]);
  assert.equal(a.change, 5);
  assert.equal(rep.dynamics.rows.find(x => x.id === '0002').change, null);
});

test('Excel в формате «Айлық тест»: рейтинг, листы предметов по вариантам, ошибки красным, пустые жёлтым', async () => {
  const k = key();
  const test1 = { id: 't1', name: 'Ноябрь', date: '2026-11-28', keys: { '01': k } };
  const results = [sheet('a', '0001', k, { wrong: 2, blank: 1 }), sheet('b', '0002', k, {})];
  const report = buildReport({ test: test1, students, results, history: [{ test: test1, results }] });
  for (const lang of ['ru', 'kk']) {
    const wb = buildWorkbook(ExcelJS, report, { test: test1, lang, center: 'Prime Academy' });
    const buf = await wb.xlsx.writeBuffer();
    // читается другой библиотекой — значит, файл корректный
    const back = XLSX.read(buf, { type: 'buffer' });
    // Рейтинг, 3 обязательных предмета, 2 профильных (математика, физика), группы, анализ, никто / все верно, динамика
    assert.equal(back.SheetNames.length, 11);
    assert.equal(back.SheetNames[0], 'Рейтинг');
    if (lang === 'kk') assert.deepEqual(back.SheetNames.slice(1, 6), ['Қазақстан тарихы', 'Мат. сауаттылық', 'Оқу сауаттылығы', 'Математика', 'Физика']);
    // анализ: по убыванию «ошиблись»; отдельные листы «никто не ответил верно» и «все ответили верно»
    const an = XLSX.utils.sheet_to_json(back.Sheets[back.SheetNames[7]], { header: 1 }).slice(2);
    for (let i = 1; i < an.length; i++) assert.ok(an[i - 1][4] >= an[i][4], 'ошибки по убыванию');
    const none = XLSX.utils.sheet_to_json(back.Sheets[back.SheetNames[8]], { header: 1 }).slice(2);
    const all = XLSX.utils.sheet_to_json(back.Sheets[back.SheetNames[9]], { header: 1 }).slice(2);
    assert.equal(none.length, report.questions.filter(q => q.correct === 0).length || 1, 'пусто — строка «таких вопросов нет»');
    assert.equal(all.length, report.questions.filter(q => q.wrong === 0).length);

    const wb2 = new ExcelJS.Workbook();
    await wb2.xlsx.load(buf);
    // рейтинг: шапка, лучший сверху, «өтті / прошёл» зелёным, итоги внизу
    const rt = wb2.worksheets[0];
    assert.match(String(rt.getCell('A1').value), /^Prime Academy · /);
    assert.equal(rt.getCell('A3').fill.fgColor.argb, 'FF1F3864');
    assert.equal(rt.getCell('B4').value, '0002');
    assert.equal(rt.getCell('M4').value, 140);
    assert.equal(rt.getCell('N4').fill.fgColor.argb, 'FFE2F0D9');
    assert.equal(rt.getCell('B5').value, '0001');
    assert.equal(rt.getCell('A5').fill.fgColor.argb, 'FFF2F2F2', 'чётные строки серые');
    assert.deepEqual(rt.views[0].xSplit, 3);
    let foot = '';
    rt.eachRow(r => { foot += ` ${r.getCell(3).value}`; });
    assert.match(foot, /2 \/ 2/);
    // история: вариант, ключ, ошибки красным, процент верных
    const hs = wb2.worksheets[1];
    const rows = [];
    hs.eachRow(r => rows.push(r));
    assert.match(String(rows[2].getCell(1).value), /01/);
    const keyRow = rows.find(r => /КІЛТ|КЛЮЧ/.test(String(r.getCell(2).value)));
    assert.equal(keyRow.getCell(5).value, k.history[1].a);
    assert.equal(keyRow.getCell(5).fill.fgColor.argb, 'FFC6EFCE');
    const nurlan = rows.find(r => r.getCell(2).value === 'Әлібеков Нұрлан');
    assert.equal(nurlan.getCell(4).value, 18);
    assert.equal(nurlan.getCell(5).fill.fgColor.argb, 'FFFCA5A5', 'неверный ответ — красный');
    assert.notEqual(nurlan.getCell(7).fill?.fgColor?.argb, 'FFFCA5A5', 'верный ответ не красный');
    const pct = rows.find(r => /%/.test(String(r.getCell(1).value)));
    assert.equal(pct.getCell(5).value, 50);
    assert.equal(pct.getCell(7).value, 100);
    // чтение: пустой ответ — жёлтый
    const rs = wb2.worksheets[3];
    let nurlanR;
    rs.eachRow(r => { if (r.getCell(2).value === 'Әлібеков Нұрлан') nurlanR = r; });
    assert.equal(nurlanR.getCell(5).fill.fgColor.argb, 'FFFEF08A');
    // профильный: 40 вопросов, ответ 31–40 из двух букв
    const ms = wb2.worksheets[4];
    let anyStudent;
    ms.eachRow(r => { if (r.getCell(2).value === 'Иванова Анна') anyStudent = r; });
    assert.equal(anyStudent.getCell(4 + 31).value, 'AB');
    assert.equal(ms.getRow(4).getCell(44).value, 40);
  }
});

test('«Творчество»: отдельный рейтинг из 30, без общего порога, не входит в средние', () => {
  const k = key();
  const test1 = { id: 't1', name: 'Ноябрь', date: '2026-11-28', keys: { '01': k } };
  const cr = (id, sid, wrong) => ({ ...sheet(id, sid, k, { wrong }), subjects: [], creative: true });
  const results = [sheet('a', '0001', k, { wrong: 2 }), cr('b', '0002', 0), cr('c', '0003', 18)];
  const r = buildReport({ test: test1, students, results });
  assert.deepEqual(r.rows.map(x => [x.id, x.total, x.rank, x.creative, x.max]),
    [['0001', 138, 1, false, 140], ['0002', 30, 1, true, 30], ['0003', 12, 2, true, 30]]);
  assert.equal(r.rows[1].pass, true, 'общий порог 50 к «Творчеству» не применяется');
  assert.equal(r.rows[2].pass, false, 'история 2 < минимума 5');
  assert.deepEqual(r.rows[2].fails, ['history']);
  assert.equal(r.summary.complete, 1);
  assert.deepEqual(r.summary.creative, { count: 2, passed: 1, avgTotal: 21 });
  assert.deepEqual(r.groups.map(g => [g.group, g.count]), [['11А', 1]]);
  assert.ok(!r.questions.some(q => q.part === 'mathLit' && q.answered > 1), 'математическая грамотность творческих не считается');
});
