import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recognizeWeekly } from '../src/wk-omr.js';
import { WK_VERSIONS, codeBits, decodeCode } from '../src/wk-template.js';
import { recognize } from '../src/omr.js';
import { wkPhoto } from './wk-synth.mjs';

test('код теста: кодирование и чтение, ошибка одной клетки ловится', () => {
  for (const c of [1, 37, 512, 1023]) assert.equal(decodeCode(codeBits(c)), c);
  const b = codeBits(37); b[4] = !b[4];
  assert.equal(decodeCode(b), null);
  assert.equal(decodeCode(codeBits(37).map((x, i) => (i === 3 ? null : x))), null);
});

test('гуманитарный бланк: код, ID, пустые поля', () => {
  const written = { 1: 5, 2: 8, 3: 4, 5: 6, 6: 3, 7: 1, 8: 'dash', 9: 4, 10: 4 };   // 4 — пусто
  const r = recognizeWeekly(wkPhoto({ version: WK_VERSIONS.gum, code: 37, id: '0412', written, seed: 3 }));
  assert.ok(r.ok, r.error);
  assert.equal(r.kind, 'gum'); assert.equal(r.page, 1);
  assert.equal(r.code, 37);
  assert.equal(r.studentId, '0412');
  assert.deepEqual(r.empty, [4]);
  // правый край надписи: слово из 8 «букв» начинается в 31–41 мм и занимает ~21 мм
  assert.ok(r.inkRight[2] > 50 && r.inkRight[2] < 66, `inkRight[2] = ${r.inkRight[2]}`);
  assert.equal(r.inkRight[4], null);
});

test('естественный бланк, 2-я страница вверх ногами', () => {
  const written = { 5: 3, 6: 9, 8: 2, 9: 5, 10: 6 };
  const r = recognizeWeekly(wkPhoto({ version: WK_VERSIONS.est2, code: 1000, id: '9031', written, seed: 5, upside: true }));
  assert.ok(r.ok, r.error);
  assert.equal(r.kind, 'est'); assert.equal(r.page, 2);
  assert.equal(r.code, 1000);
  assert.equal(r.studentId, '9031');
  assert.deepEqual(r.empty, [7]);
});

test('ID: пустая строка и слабая отметка — подсветка, а не догадка', () => {
  const r = recognizeWeekly(wkPhoto({ version: WK_VERSIONS.est1, code: 5, id: '1?34', idStyle: { 2: 'light' }, written: { 1: 4 }, seed: 7 }));
  assert.ok(r.ok, r.error);
  assert.equal(r.studentId, null);
  assert.equal(r.studentIdRaw, '1??4');
  assert.deepEqual(r.flags.filter(f => f.kind === 'id').map(f => f.reason), ['empty', 'weak']);
});

test('недельный бланк не принимается за бланк ЕНТ', () => {
  const img = wkPhoto({ version: WK_VERSIONS.gum, code: 2, seed: 9 });
  assert.equal(recognize(img).error, 'version');
});

test('гибкая раскладка с рисунками: страницы по коду, поля ответов там, где у этого теста', async () => {
  const { buildLayout } = await import('../src/wk-template.js');
  const test = { code: 77, kind: 'gum', questions: Array.from({ length: 10 }, (_, i) => ({ text: i % 3 ? 'Сұрақ' : '', image: i % 3 ? null : { w: 125, h: 30 } })) };
  const { pages } = buildLayout(test);
  assert.ok(pages.length >= 2, `страниц: ${pages.length}`);
  const layoutFor = (code, version) => (code === 77 ? pages.find(p => p.version === version) ?? { error: 'kind' } : { error: 'unknownTest' });
  for (const [i, page] of pages.entries()) {
    const ns = page.slots.map(s => s.n);
    const written = Object.fromEntries(ns.slice(1).map(n => [n, 4]));         // первое поле страницы пустое
    const r = recognizeWeekly(wkPhoto({ layout: page, code: 77, id: '0305', written, seed: 20 + i, upside: i === 1 }), { layoutFor });
    assert.ok(r.ok, r.error);
    assert.equal(r.page, i + 1);
    assert.deepEqual(r.ns, ns);
    assert.equal(r.studentId, '0305');
    assert.deepEqual(r.empty, [ns[0]]);
  }
  const lost = recognizeWeekly(wkPhoto({ layout: pages[0], code: 78, seed: 30 }), { layoutFor });
  assert.equal(lost.ok, false);
  assert.equal(lost.error, 'unknownTest');
  assert.equal(lost.studentId, '0412');            // ID всё равно прочитан — можно подсказать учителю
});
