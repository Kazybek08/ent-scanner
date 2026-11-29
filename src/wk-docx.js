// Загрузка вопросов и ключей недельного теста из Word (.docx), без сторонних библиотек.
// Понимает:
//  1) шаблон docs/weekly-template.docx — таблица «№ | Сұрақ | Жауабы» (+ таблица «Пән / Апта / Күні / Тақырып»);
//  2) любую таблицу из 2–3 колонок: [№,] вопрос, ответ;
//  3) обычный текст: «1. вопрос», под вопросом «Жауабы: …» или в конце раздел «Жауаптар / Ответы» с «1) …».
// Верхние и нижние индексы из Word (1s², H₂O) сохраняются символами Unicode.
import { WK_SUBJECTS, defaultKind } from './wk-subjects.js';
import { WK_MAX_Q } from './wk-template.js';

// ---------- ZIP (docx — это zip-архив) ----------
async function inflateRaw(bytes) {
  const ds = new DecompressionStream('deflate-raw');
  const out = new Response(new Blob([bytes]).stream().pipeThrough(ds));
  return new Uint8Array(await out.arrayBuffer());
}

/** Достаёт один файл из zip по имени. */
export async function unzipEntry(buffer, name) {
  const u8 = new Uint8Array(buffer);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('notDocx');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  for (let i = 0; i < count; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('notDocx');
    const method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true), extra = dv.getUint16(p + 30, true), comment = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const entry = dec.decode(u8.subarray(p + 46, p + 46 + nameLen));
    if (entry === name) {
      const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
      const data = u8.subarray(start, start + size);
      if (method === 0) return data;
      if (method === 8) return inflateRaw(data);
      throw new Error('notDocx');
    }
    p += 46 + nameLen + extra + comment;
  }
  throw new Error('notDocx');
}

// ---------- document.xml → абзацы и таблицы ----------
const SUP = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '+': '⁺', '-': '⁻', '−': '⁻', '=': '⁼', '(': '⁽', ')': '⁾', n: 'ⁿ', i: 'ⁱ' };
const SUB = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉', '+': '₊', '-': '₋', '−': '₋', '=': '₌', '(': '₍', ')': '₎' };
const script = (s, map) => (map ? [...s].map(c => map[c] ?? c).join('') : s);
const ENT = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const unescape = s => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) =>
  e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e] ?? m);

/** Блоки документа по порядку: { type: 'p', text } или { type: 'tbl', rows: [[ячейка, …], …] }. */
export function parseDocumentXml(xml) {
  const body = xml.slice(Math.max(0, xml.indexOf('<w:body')));
  const TAG = /<(\/?)(w:tbl|w:tr|w:tc|w:p|w:r|w:t|w:tab|w:br|w:cr|w:vertAlign)\b([^>]*?)(\/?)>/g;
  const blocks = [];
  const tables = [];             // стек таблиц (вложенные — редкость, текст уходит во внешнюю ячейку)
  let para = null, run = null, inText = false, textStart = 0;
  const cellOf = () => { const t = tables.at(-1); const row = t?.rows.at(-1); return row ? row : null; };
  let m;
  while ((m = TAG.exec(body))) {
    const [, close, tag, attrs, self] = m;
    if (inText && tag === 'w:t' && close) {
      if (run) run.text += unescape(body.slice(textStart, m.index));
      inText = false; continue;
    }
    if (close) {
      if (tag === 'w:r' && run && para) { para.text += script(run.text, run.va === 'superscript' ? SUP : run.va === 'subscript' ? SUB : null); run = null; }
      else if (tag === 'w:p' && para) {
        const row = cellOf();
        if (row && tables.at(-1).inCell) row[row.length - 1] += (row[row.length - 1] ? '\n' : '') + para.text;
        else blocks.push({ type: 'p', text: para.text });
        para = null;
      } else if (tag === 'w:tc' && tables.length) tables.at(-1).inCell = false;
      else if (tag === 'w:tbl') { const t = tables.pop(); if (!tables.length) blocks.push({ type: 'tbl', rows: t.rows }); }
      continue;
    }
    switch (tag) {
      case 'w:tbl': tables.push({ rows: [], inCell: false }); break;
      case 'w:tr': if (tables.length) tables.at(-1).rows.push([]); break;
      case 'w:tc': { const row = cellOf(); if (row && tables.length === 1 || (row && !tables.at(-1).inCell)) { row.push(''); tables.at(-1).inCell = true; } break; }
      case 'w:p': if (!self) para = { text: '' }; break;
      case 'w:r': if (!self) run = { text: '', va: null }; break;
      case 'w:vertAlign': if (run) run.va = (attrs.match(/w:val="(\w+)"/) ?? [])[1] ?? null; break;
      case 'w:tab': if (run) run.text += ' '; break;
      case 'w:br': case 'w:cr': if (run) run.text += '\n'; break;
      case 'w:t': if (!self) { inText = true; textStart = m.index + m[0].length; } break;
    }
  }
  return blocks;
}

// ---------- Что учитель имел в виду ----------
const clean = s => String(s ?? '').replace(/\s+/g, ' ').trim();
const NUM_CELL = /^№?\s*(\d{1,2})\s*[.)]?$/;
// \b в JavaScript не считает кириллицу буквами — граница слова через (?!\p{L})
const LABELS = [
  ['subject', /^(пән|пәні|предмет)(?!\p{L})/iu], ['week', /^(апта|недел)/iu], ['date', /^(күні|дата)(?!\p{L})/iu],
  ['topic', /^(тақырып|тема)(?!\p{L})/iu],
];
const HEADER = /^(№|сұрақ|вопрос|жауа[пб]|ответ|кілт|ключ)/iu;
const KEY_LINE = /^(жауабы|жауап|ответ|кілт|ключ)\s*[:\-–—]\s*(.+)$/i;
const KEYS_HEAD = /^(жауаптар|жауаптары|жауабы|кілттер|кілт|ответы|ключи|ключ|дұрыс жауаптар|правильные ответы)\s*[:.]?\s*$/i;
const NUM_LINE = /^(\d{1,2})\s*[.)\-–:]\s*(.*)$/;

export function matchSubject(text) {
  const s = clean(text).toLowerCase().replace(/\s*\/.*$/, '');
  if (!s) return null;
  const hit = WK_SUBJECTS.find(x => [x.kk, x.ru].some(n => n.toLowerCase() === s))
    ?? WK_SUBJECTS.find(x => [x.kk, x.ru].some(n => s.includes(n.toLowerCase()) || n.toLowerCase().includes(s)));
  return hit ? hit.code : clean(text);
}

function parseDate(s) {
  const m = clean(s).match(/(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/);
  if (!m) return null;
  const y = m[3].length === 2 ? `20${m[3]}` : m[3];
  return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

/**
 * Блоки документа → { info, questions: [{text, key}], warnings: [{code, …}], source }.
 * info: { subject?, kind?, week?, date?, topic? } — только то, что нашлось.
 */
export function interpretBlocks(blocks) {
  const info = {}, warnings = [];
  let rows = [];          // { n, text, key }
  for (const b of blocks.filter(b => b.type === 'tbl')) {
    for (const cells of b.rows) {
      const c = cells.map(x => String(x ?? '').trim());
      if (!c.length || c.every(x => !x)) continue;
      const label = LABELS.find(([, re]) => re.test(clean(c[0])));
      if (label && c.length >= 2 && !NUM_CELL.test(clean(c[0]))) {
        const v = clean(c.slice(1).join(' '));
        if (v) info[label[0]] = v;
        continue;
      }
      if (HEADER.test(clean(c[0])) && (c.length < 2 || HEADER.test(clean(c[1])) || !clean(c[1]))) continue;
      const num = clean(c[0]).match(NUM_CELL);
      if (num && c.length >= 2) rows.push({ n: +num[1], text: c[1] ?? '', key: c[2] ?? '' });
      else if (c.length === 2) rows.push({ n: null, text: c[0], key: c[1] });
    }
  }
  let source = 'table';
  if (!rows.some(r => clean(r.text) || clean(r.key))) {
    source = 'text';
    rows = fromText(blocks.filter(b => b.type === 'p').map(b => b.text));
  }

  // пустые строки шаблона пропускаем, номера — по порядку
  const filled = rows.filter(r => clean(r.text) || clean(r.key));
  if (filled.length < rows.length && filled.length) warnings.push({ code: 'skipped', n: rows.length - filled.length });
  let questions = filled.map(r => ({ text: clean(r.text), key: clean(r.key) }));
  if (questions.length > WK_MAX_Q) { warnings.push({ code: 'tooMany', n: questions.length }); questions = questions.slice(0, WK_MAX_Q); }
  const noText = questions.map((q, i) => (q.text ? null : i + 1)).filter(Boolean);
  if (noText.length) warnings.push({ code: 'noText', list: noText });
  const noKey = questions.map((q, i) => (q.key ? null : i + 1)).filter(Boolean);
  if (noKey.length && noKey.length < questions.length) warnings.push({ code: 'noKey', list: noKey });
  if (noKey.length && noKey.length === questions.length) warnings.push({ code: 'noKeys' });

  const out = {};
  if (info.subject) { out.subject = matchSubject(info.subject); out.kind = defaultKind(out.subject); }
  if (info.week && /\d/.test(info.week)) out.week = +info.week.match(/\d+/)[0];
  if (info.date) { const d = parseDate(info.date); if (d) out.date = d; }
  if (info.topic) out.topic = info.topic;
  return { info: out, questions, warnings, source };
}

function fromText(paras) {
  const lines = paras.flatMap(p => p.split('\n')).map(s => s.trim()).filter(Boolean);
  const split = lines.findIndex(l => KEYS_HEAD.test(l));
  const qLines = split < 0 ? lines : lines.slice(0, split);
  const kLines = split < 0 ? [] : lines.slice(split + 1);
  const rows = [];
  let cur = null;
  for (const l of qLines) {
    const key = l.match(KEY_LINE);
    if (key && cur) { cur.key = key[2].trim(); continue; }
    const m = l.match(NUM_LINE);
    if (m) { cur = { n: +m[1], text: m[2], key: '' }; rows.push(cur); }
    else if (cur && !cur.key) cur.text += ` ${l}`;        // перенос строки внутри вопроса
  }
  // раздел ответов: «1) Өзбек» или по строке без номеров
  const numbered = kLines.some(l => NUM_LINE.test(l));
  kLines.forEach((l, i) => {
    const m = l.match(NUM_LINE);
    const n = m ? +m[1] : numbered ? null : i + 1;
    const r = rows.find(x => x.n === n);
    if (r && !r.key) r.key = (m ? m[2] : l).trim();
  });
  return rows;
}

/** Файл .docx → то же, что interpretBlocks. Бросает Error('notDocx') для .doc и других файлов. */
export async function readDocx(buffer) {
  const xml = new TextDecoder().decode(await unzipEntry(buffer, 'word/document.xml'));
  return interpretBlocks(parseDocumentXml(xml));
}
