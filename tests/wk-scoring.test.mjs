import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gradeOf, gradeValue, testReport, schoolReport, nextTestCode, parseNumbered, collectWork } from '../src/wk-scoring.js';

const q = n => Array.from({ length: n }, (_, i) => ({ text: `Q${i + 1}`, key: `K${i + 1}` }));
const students = [
  { id: '0001', name: 'Әлия', group: '11А' }, { id: '0002', name: 'Бекзат', group: '11А' },
  { id: '0003', name: 'Дана', group: '11Ә' }, { id: '0004', name: 'Ерлан', group: '11А', status: 'left' },
  { id: '0005', name: 'Жанар', group: '11А' },
];
let t0 = 1;
const sheet = (testId, studentId, page, grades, auto = {}) => ({ id: `s${t0}`, testId, studentId, page, ok: true, createdAt: t0++, grades, auto });
const full = v => Object.fromEntries(Array.from({ length: 10 }, (_, i) => [i + 1, v]));

test('оценка по проценту: 85 / 65 / 40', () => {
  assert.equal(gradeOf(100), 5); assert.equal(gradeOf(85), 5); assert.equal(gradeOf(84.9), 4);
  assert.equal(gradeOf(65), 4); assert.equal(gradeOf(40), 3); assert.equal(gradeOf(39.9), 2); assert.equal(gradeOf(null), null);
});

test('балл ответа: учитель важнее авто-пустого, без оценки — null', () => {
  assert.equal(gradeValue({ grades: {}, auto: { 3: 'empty' } }, 3), 0);
  assert.equal(gradeValue({ grades: { 3: 1 }, auto: { 3: 'empty' } }, 3), 1);
  assert.equal(gradeValue({ grades: { 3: 0.5 } }, 3), 0.5);
  assert.equal(gradeValue({ grades: {} }, 4), null);
});

test('гуманитарный тест: баллы, половинки, места, разбор вопросов, кто не сдал', () => {
  const T = { id: 'T', kind: 'gum', questions: q(10), groups: ['11А'] };
  const sheets = [
    sheet('T', '0001', 1, { ...full(1), 3: 0.5, 7: 0 }),                // 8,5
    sheet('T', '0002', 1, { ...full(1), 1: 0, 2: 0 }, { 2: 'empty' }),  // 8
    sheet('T', '0003', 1, { 1: 1 }),                                    // не проверен
    sheet('X', '0005', 1, full(1)),                                     // другой тест
    { ...sheet('T', null, 1, {}), studentId: null },                    // ID не распознан
  ];
  const r = testReport({ test: T, sheets, students });
  assert.deepEqual(r.rows.map(x => [x.studentId, x.score, x.complete, x.place]), [['0001', 8.5, true, 1], ['0002', 8, true, 2], ['0003', 1, false, null]]);
  assert.equal(r.rows[0].pct, 85); assert.equal(r.rows[0].grade, 5);
  assert.equal(r.rows[1].grade, 4);
  assert.equal(r.summary.avgScore, 8.3);
  assert.deepEqual(r.summary.gradeDist, { 5: 1, 4: 1, 3: 0, 2: 0 });
  assert.equal(r.summary.toGrade, 9);
  const q1 = r.questions[0], q2 = r.questions[1], q3 = r.questions[2];
  assert.deepEqual([q1.right, q1.wrong, q1.graded, q1.pct], [2, 1, 3, 66.7]);
  assert.deepEqual([q2.right, q2.empty, q2.todo], [1, 1, 1]);
  assert.equal(q3.half, 1);
  assert.deepEqual(r.notSubmitted.map(s => s.id), ['0005']);           // Ерлан выбыл, Дана из другой группы
  assert.deepEqual(testReport({ test: T, sheets, students, group: '11Ә' }).rows.map(x => x.studentId), ['0003']);
});

test('естественный тест: две страницы, без второй — не считается; повторный скан заменяет', () => {
  const T = { id: 'E', kind: 'est', questions: q(10) };
  const g1 = { 1: 1, 2: 1, 3: 0, 4: 1 }, g2 = { 5: 1, 6: 0.5, 7: 1, 8: 0, 9: 1, 10: 1 };
  const sheets = [
    sheet('E', '0001', 1, g1), sheet('E', '0001', 2, { ...g2, 10: 0 }), sheet('E', '0001', 2, g2),
    sheet('E', '0002', 1, g1),
  ];
  const works = collectWork(T, sheets);
  assert.equal(works.get('0001').dupes, 1);
  const r = testReport({ test: T, sheets, students });
  const a = r.rows.find(x => x.studentId === '0001'), b = r.rows.find(x => x.studentId === '0002');
  assert.equal(a.score, 7.5); assert.equal(a.complete, true); assert.equal(a.pct, 75);
  assert.equal(b.complete, false); assert.equal(b.missingPage, true); assert.equal(b.pct, null);
});

test('сводка школы: предметы × недели, группы, кому нужна помощь', () => {
  const tests = [
    { id: 'h1', subject: 'kazHistory', kind: 'gum', week: 1, date: '2026-11-01', questions: q(10) },
    { id: 'h2', subject: 'kazHistory', kind: 'gum', week: 2, date: '2026-11-08', questions: q(10) },
    { id: 'c1', subject: 'chemistry', kind: 'gum', week: 1, date: '2026-11-02', questions: q(10) },
  ];
  const g = k => Object.fromEntries(Array.from({ length: 10 }, (_, i) => [i + 1, i < k ? 1 : 0]));
  const sheets = [
    sheet('h1', '0001', 1, g(9)), sheet('h2', '0001', 1, g(6)),        // падение 30 пунктов
    sheet('h1', '0002', 1, g(3)), sheet('h2', '0002', 1, g(4)),        // низкий средний
    sheet('c1', '0001', 1, g(8)), sheet('c1', '0003', 1, g(10)),
  ];
  const r = schoolReport({ tests, sheets, students });
  assert.deepEqual(r.weeks, [1, 2]);
  const hist = r.matrix.find(m => m.subject === 'kazHistory');
  assert.deepEqual(hist.weeks.map(c => c.avg), [60, 50]);
  assert.equal(hist.total.avg, 55);
  assert.deepEqual(r.groups.map(x => [x.group, x.total.avg]), [['11А', 60], ['11Ә', 100]]);
  const risk = Object.fromEntries(r.atRisk.map(s => [s.studentId, s.reasons]));
  assert.deepEqual(risk, { '0002': ['low'], '0001': ['drop'] });
  assert.equal(r.students.find(s => s.studentId === '0001').weakest.subject, 'kazHistory');
  assert.equal(schoolReport({ tests, sheets, students, subject: 'chemistry' }).summary.results, 2);
  assert.equal(schoolReport({ tests, sheets, students, group: '11Ә' }).summary.results, 1);
});

test('код теста: свободный, после последнего, по кругу', () => {
  assert.equal(nextTestCode([]), 1);
  assert.equal(nextTestCode([{ code: 1 }, { code: 2 }, { code: 7 }]), 8);
  assert.equal(nextTestCode([{ code: 1023 }, { code: 1 }]), 2);
});

test('вставка списком: номера, переносы строк, без номеров', () => {
  const text = '1. Алтын Орда мемлекетінде ислам\nдінін жариялаған хан?\n2) 1357 жылы\n\n10 - Жаса';
  assert.deepEqual(parseNumbered(text), [{ n: 1, text: 'Алтын Орда мемлекетінде ислам дінін жариялаған хан?' }, { n: 2, text: '1357 жылы' }, { n: 10, text: 'Жаса' }]);
  assert.deepEqual(parseNumbered('Өзбек\nБердібек').map(x => x.n), [1, 2]);
});

test('Excel: отчёт учителя и сводка школы собираются и читаются', async () => {
  const ExcelJS = (await import('exceljs')).default;
  const { buildTestWorkbook, buildSchoolWorkbook } = await import('../src/wk-export.js');
  const T = { id: 'T', kind: 'gum', subject: 'kazHistory', week: 3, date: '2026-11-27', questions: q(10), groups: ['11А'] };
  const sheets = [sheet('T', '0001', 1, { ...full(1), 3: 0.5 }), sheet('T', '0002', 1, { 1: 1 })];
  for (const lang of ['kk', 'ru']) {
    const wb = buildTestWorkbook(ExcelJS, testReport({ test: T, sheets, students }), { test: T, lang });
    const back = new ExcelJS.Workbook();
    await back.xlsx.load(await wb.xlsx.writeBuffer());
    assert.equal(back.worksheets.length, 3);
    assert.equal(back.worksheets[0].getRow(5).getCell(3).value, 'Әлия');
    assert.equal(back.worksheets[0].getRow(5).getCell(15).value, 9.5);
    const school = buildSchoolWorkbook(ExcelJS, schoolReport({ tests: [T], sheets, students }), { lang });
    const b2 = new ExcelJS.Workbook();
    await b2.xlsx.load(await school.xlsx.writeBuffer());
    assert.equal(b2.worksheets.length, 4);
    assert.equal(b2.worksheets[0].getRow(5).getCell(2).value, 95);
  }
});

test('гибкий бланк: вопросы ищутся по номерам на странице (ns), старые листы — по правилу страниц', () => {
  const T = { id: 'F', kind: 'gum', questions: q(10) };
  const g = (from, to, v) => Object.fromEntries(Array.from({ length: to - from + 1 }, (_, i) => [from + i, v]));
  const sheets = [
    { ...sheet('F', '0001', 1, g(1, 7, 1)), version: 31, ns: [1, 2, 3, 4, 5, 6, 7] },
    { ...sheet('F', '0001', 2, g(8, 10, 0.5)), version: 32, ns: [8, 9, 10] },
    { ...sheet('F', '0002', 1, g(1, 7, 1)), version: 31, ns: [1, 2, 3, 4, 5, 6, 7] },
  ];
  const r = testReport({ test: T, sheets, students });
  const a = r.rows.find(x => x.studentId === '0001'), b = r.rows.find(x => x.studentId === '0002');
  assert.equal(a.score, 8.5); assert.equal(a.complete, true);
  assert.equal(b.complete, false); assert.equal(b.missingPage, true);
});
