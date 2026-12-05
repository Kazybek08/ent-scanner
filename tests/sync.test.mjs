import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toWire, fromWire, schoolUrlFrom } from '../src/sync.js';

const EXEC = 'https://script.google.com/macros/s/AKfycbx_abc-123/exec';

test('ссылка школы: из ссылки приложения, из адреса скрипта; чужие адреса не принимаются', () => {
  assert.equal(schoolUrlFrom(`https://kazybek08.github.io/ent-scanner/?school=${encodeURIComponent(EXEC)}`), EXEC);
  assert.equal(schoolUrlFrom(EXEC), EXEC);
  assert.equal(schoolUrlFrom(' ' + EXEC + ' '), EXEC);
  assert.equal(schoolUrlFrom('https://evil.example/exec'), null);
  assert.equal(schoolUrlFrom('https://kazybek08.github.io/ent-scanner/?school=https%3A%2F%2Fevil.example'), null);
  assert.equal(schoolUrlFrom('просто текст'), null);
  assert.equal(schoolUrlFrom('http://localhost:8090/'), 'http://localhost:8090/');
});

test('отправка: фото и вырезки остаются на телефоне, оценки уходят', async () => {
  const crop = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' });
  const sheet = { id: 's1', testId: 'w1', studentId: '0001', grades: { 1: 0.5 }, auto: { 2: 'empty' }, crops: { 1: crop }, solutions: {}, thumb: crop };
  const { record, files } = await toWire('wsheets', sheet);
  assert.deepEqual(record, { collection: 'wsheets', id: 's1', data: { id: 's1', testId: 'w1', studentId: '0001', grades: { 1: 0.5 }, auto: { 2: 'empty' } } });
  assert.deepEqual(files, []);
  const ent = await toWire('results', { id: 'r1', answers: { history: {} }, photo: crop, H: [1] });
  assert.equal(ent.record.data.photo, undefined);
  assert.deepEqual(ent.record.data.H, [1]);
  // обратно: фото и вырезки этого телефона не теряются
  const back = fromWire('wsheets', { ...record.data, grades: { 1: 1 } }, sheet);
  assert.equal(back.grades[1], 1);
  assert.equal(back.crops, sheet.crops);
  assert.equal(back.thumb, crop);
});

test('рисунки недельного теста уходят отдельными файлами и возвращаются картинками', async () => {
  const png = new Blob([new Uint8Array([137, 80, 78, 71, 9, 9, 9])], { type: 'image/png' });
  const wt = { id: 'w1', code: 5, questions: [{ text: 'Q', key: 'K', image: { blob: png, w: 70, h: 40 } }, { text: 'Q2', key: '', keyImage: { blob: png, w: 25, h: 11 } }] };
  const { record, files } = await toWire('wtests', wt);
  assert.equal(files.length, 2);
  assert.equal(files[0].id, files[1].id);                              // одинаковая картинка — один и тот же файл
  assert.deepEqual(record.data.questions[0].image, { file: files[0].id, w: 70, h: 40, type: 'image/png' });
  assert.ok(!JSON.stringify(record).includes('blob'));
  // на другом телефоне: из файлов школы
  const filesMap = { [files[0].id]: files[0].data };
  const other = fromWire('wtests', record.data, null, filesMap);
  const bytes = new Uint8Array(await other.questions[0].image.blob.arrayBuffer());
  assert.deepEqual([...bytes], [137, 80, 78, 71, 9, 9, 9]);
  assert.equal(other.questions[1].keyImage.w, 25);
  // на своём телефоне, файл не пришёл повторно — картинка берётся с телефона
  const own = fromWire('wtests', record.data, { ...wt, questions: wt.questions.map(q => ({ ...q, image: q.image && { ...q.image, file: files[0].id } })) }, {});
  assert.equal(own.questions[0].image.blob, png);
});

test('куратор: отпечаток PIN не отправляется, открытый PIN — да (один раз, от завуча)', async () => {
  const { record } = await toWire('curators', { id: 'c1', name: 'Айгүл', groups: ['11 А'], pin: '1111', pinHash: 'x' });
  assert.deepEqual(record.data, { id: 'c1', name: 'Айгүл', groups: ['11 А'], pin: '1111' });
});
