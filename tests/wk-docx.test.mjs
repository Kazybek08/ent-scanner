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
  assert.deepEqual({ text: r.questions[0].text, key: r.questions[0].key }, { text: 'Оттек атомының электрондық конфигурациясын жазыңыз.', key: '1s² 2s² 2p⁴' });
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
  assert.deepEqual(r.questions.map(({ text, key }) => ({ text, key })), [{ text: 'Ньютонның екінші заңы', key: 'F = ma' }, { text: 'Қысым формуласы қатты денелер үшін', key: 'p = F/S' }]);
  const none = interpretBlocks([p('1. Сұрақ бір'), p('2. Сұрақ екі')]);
  assert.deepEqual(none.warnings.map(w => w.code), ['noKeys']);
});

test('таблица из 2 колонок без номеров и больше 10 вопросов', () => {
  const rows = [['Сұрақ', 'Жауабы'], ...Array.from({ length: 12 }, (_, i) => [`Q${i + 1}`, `K${i + 1}`])];
  const r = interpretBlocks([{ type: 'tbl', rows }]);
  assert.equal(r.questions.length, 10);
  assert.deepEqual({ text: r.questions[9].text, key: r.questions[9].key }, { text: 'Q10', key: 'K10' });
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

test('рисунки в ячейке вопроса: картинка-вопрос и «текст + рисунок», размер как в Word', async () => {
  const r = await readDocx(file('./fixtures/weekly-picture.docx'));
  assert.equal(r.questions.length, 2);
  assert.equal(r.questions[0].text, 'Суретке қараңыз:');
  assert.equal(r.questions[1].text, '');
  for (const q of r.questions) {
    assert.equal(q.media.length, 1);
    assert.equal(q.media[0].type, 'pic');
    assert.ok(Math.abs(q.media[0].w - 80) < 0.5, `ширина ${q.media[0].w}`);
    assert.ok(r.files[q.media[0].path]?.length > 100);
  }
  assert.deepEqual(r.warnings.map(w => w.code), ['skipped']);   // в шаблоне 10 строк, заполнены 2
});

test('рисунок-группа Word: картинка и надписи становятся рисунком, а не текстом вопроса; запасная копия не задваивает', async () => {
  const { parseDocumentXml, interpretBlocks } = await import('../src/wk-docx.js');
  const xml = `<w:body><w:tbl><w:tr><w:tc><w:p><w:r><w:t>1</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Поршень күші?</w:t></w:r>
    <w:r><mc:AlternateContent><mc:Choice Requires="wpg"><w:drawing><wp:inline><wp:extent cx="2551430" cy="1541780"/><a:graphic><a:graphicData><wpg:wgp>
      <wpg:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="2551430" cy="1541780"/><a:chOff x="1476" y="594"/><a:chExt cx="4018" cy="2428"/></a:xfrm></wpg:grpSpPr>
      <pic:pic><pic:blipFill><a:blip r:embed="rId6"/></pic:blipFill><pic:spPr><a:xfrm><a:off x="1701" y="1119"/><a:ext cx="3793" cy="1903"/></a:xfrm></pic:spPr></pic:pic>
      <wps:wsp><wps:spPr><a:xfrm><a:off x="1476" y="594"/><a:ext cx="1787" cy="540"/></a:xfrm><a:prstGeom prst="rect"/><a:ln><a:noFill/></a:ln></wps:spPr>
        <wps:txbx><w:txbxContent><w:p><w:r><w:rPr><w:sz w:val="28"/></w:rPr><w:t>S</w:t></w:r><w:r><w:rPr><w:vertAlign w:val="subscript"/></w:rPr><w:t>1</w:t></w:r><w:r><w:t> = 5 cм</w:t></w:r></w:p></w:txbxContent></wps:txbx></wps:wsp>
    </wpg:wgp></a:graphicData></a:graphic></wp:inline></w:drawing></mc:Choice><mc:Fallback><w:pict><v:shape><v:imagedata r:id="rId7"/></v:shape><v:textbox><w:txbxContent><w:p><w:r><w:t>S1 = 5 cм</w:t></w:r></w:p></w:txbxContent></v:textbox></w:pict></mc:Fallback></mc:AlternateContent></w:r></w:p></w:tc>
    <w:tc><w:p><w:r><w:t>10000 Н</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body>`;
  const r = interpretBlocks(parseDocumentXml(xml, { rId6: 'word/media/image1.png', rId7: 'word/media/image2.png' }));
  const q = r.questions[0];
  assert.equal(q.text, 'Поршень күші?');
  assert.equal(q.key, '10000 Н');
  assert.equal(q.media.length, 1);
  const g = q.media[0];
  assert.equal(g.type, 'group');
  assert.ok(Math.abs(g.w - 70.87) < 0.1);
  const pic = g.items.find(i => i.kind === 'pic'), label = g.items.find(i => i.kind === 'shape');
  assert.equal(pic.path, 'word/media/image1.png');
  assert.ok(Math.abs(pic.x - (1701 - 1476) * 70.87 / 4018) < 0.1);
  assert.equal(label.text.text, 'S₁ = 5 cм');
  assert.equal(label.text.size, 14);
  assert.equal(label.line, false);
});

test('формула Equation (WMF): буквы, кириллица, дробная черта', async () => {
  const { parseWmf } = await import('../src/wk-wmf.js');
  const w = parseWmf(file('./fixtures/formula-g.wmf'));
  assert.deepEqual(w.box, { x: 0, y: 0, w: 2272, h: 1024 });
  const texts = w.ops.filter(o => o.op === 'text').map(o => o.text);
  for (const c of ['g', '=', 'G', 'M', 'R', '2', 'ж']) assert.ok(texts.includes(c), `нет «${c}» в ${texts}`);
  assert.equal(w.ops.filter(o => o.op === 'line').length, 1);
  assert.ok(w.ops.filter(o => o.op === 'text').every(o => o.align.v === 'alphabetic'));
});
