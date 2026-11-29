import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readDocx, interpretBlocks, matchSubject } from '../src/wk-docx.js';

const file = p => readFileSync(new URL(p, import.meta.url));

test('пустой шаблон: читается, вопросов нет', async () => {
  const r = await readDocx(file('../docs/weekly-template.docx'));
  assert.deepEqual(r.questions, []);
  assert.deepEqual(r.info, {});
});

test('заполненный шаблон: шапка, индексы из Word, пустая строка пропущена, перенос строки в вопросе', async () => {
  const r = await readDocx(file('./fixtures/weekly-chem.docx'));
  assert.equal(r.source, 'table');
  assert.deepEqual(r.info, { subject: 'chemistry', kind: 'est', week: 12, date: '2026-11-28', topic: 'Электрондық конфигурация' });
  assert.equal(r.questions.length, 4);
  assert.deepEqual(r.questions[0], { text: 'Оттек атомының электрондық конфигурациясын жазыңыз.', key: '1s² 2s² 2p⁴' });
  assert.equal(r.questions[1].key, 'H₂O');
  assert.equal(r.questions[3].text, 'Период бойынша солдан оңға қарай бейметалдық қасиет қалай өзгереді?');
  assert.deepEqual(r.warnings.map(w => w.code), ['skipped']);
});

test('обычный текст: номера, потом «Жауаптар:» с ключами', async () => {
  const r = await readDocx(file('./fixtures/weekly-plain.docx'));
  assert.equal(r.source, 'text');
  assert.deepEqual(r.questions.map(q => q.key), ['Өзбек', 'Бердібек', 'Жаса']);
  assert.equal(r.questions[0].text, 'Алтын Орда мемлекетінде ислам дінін жариялаған хан?');
});

test('текст с «Жауабы:» под каждым вопросом; без ключей — предупреждение', () => {
  const p = text => ({ type: 'p', text });
  const r = interpretBlocks([p('Физика'), p('1. Ньютонның екінші заңы'), p('Жауабы: F = ma'), p('2. Қысым формуласы'), p('қатты денелер үшін'), p('Ответ - p = F/S')]);
  assert.deepEqual(r.questions, [{ text: 'Ньютонның екінші заңы', key: 'F = ma' }, { text: 'Қысым формуласы қатты денелер үшін', key: 'p = F/S' }]);
  const none = interpretBlocks([p('1. Сұрақ бір'), p('2. Сұрақ екі')]);
  assert.deepEqual(none.warnings.map(w => w.code), ['noKeys']);
});

test('таблица из 2 колонок без номеров и больше 10 вопросов', () => {
  const rows = [['Сұрақ', 'Жауабы'], ...Array.from({ length: 12 }, (_, i) => [`Q${i + 1}`, `K${i + 1}`])];
  const r = interpretBlocks([{ type: 'tbl', rows }]);
  assert.equal(r.questions.length, 10);
  assert.deepEqual(r.questions[9], { text: 'Q10', key: 'K10' });
  assert.deepEqual(r.warnings.map(w => w.code), ['tooMany']);
});

test('предмет по названию на любом языке, свой предмет — как написан', () => {
  assert.equal(matchSubject('Қазақстан тарихы'), 'kazHistory');
  assert.equal(matchSubject('история казахстана'), 'kazHistory');
  assert.equal(matchSubject('Химия / Химия'), 'chemistry');
  assert.equal(matchSubject('Астрономия'), 'Астрономия');
});

test('не docx — понятная ошибка', async () => {
  await assert.rejects(readDocx(new TextEncoder().encode('это не word').buffer), /notDocx/);
});
