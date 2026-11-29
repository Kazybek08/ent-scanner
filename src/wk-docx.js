// Загрузка вопросов и ключей недельного теста из Word (.docx), без сторонних библиотек.
// Понимает:
//  1) шаблон docs/weekly-template.docx — таблица «№ | Сұрақ | Жауабы» (+ таблица «Пән / Апта / Күні / Тақырып»);
//  2) любую таблицу из 2–3 колонок: [№,] вопрос, ответ;
//  3) обычный текст: «1. вопрос», под вопросом «Жауабы: …» или в конце раздел «Жауаптар / Ответы» с «1) …».
// Верхние и нижние индексы из Word (1s², H₂O) сохраняются символами Unicode.
// Рисунки: обычные картинки (png/jpg/gif/bmp), группы Word (картинка + надписи + фигуры), старые формулы Equation (WMF).
// Здесь только находим их и размер на странице Word; рисует их src/wk-images.js (в браузере).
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

// ---------- Текст ----------
const SUP = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '+': '⁺', '-': '⁻', '−': '⁻', '=': '⁼', '(': '⁽', ')': '⁾', n: 'ⁿ', i: 'ⁱ' };
const SUB = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉', '+': '₊', '-': '₋', '−': '₋', '=': '₌', '(': '₍', ')': '₎' };
const script = (s, map) => (map ? [...s].map(c => map[c] ?? c).join('') : s);
const scriptOf = va => (va === 'superscript' ? SUP : va === 'subscript' ? SUB : null);
const ENT = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const unescape = s => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) =>
  e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e] ?? m);

// ---------- Маленький XML-парсер (для фрагментов с рисунками) ----------
/** Строка XML → дерево { name, attrs, children, text }. Имена — как в файле (a:off, wps:wsp). */
export function parseXml(str) {
  const root = { name: '#root', attrs: {}, children: [], text: '' };
  const stack = [root];
  const TAG = /<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|<\?[\s\S]*?\?>|<!--[\s\S]*?-->/g;
  let last = 0, m;
  while ((m = TAG.exec(str))) {
    const top = stack.at(-1);
    if (m.index > last) top.text += unescape(str.slice(last, m.index));
    last = TAG.lastIndex;
    if (!m[2]) continue;
    if (m[1]) { if (stack.length > 1) stack.pop(); continue; }
    const attrs = {};
    for (const a of m[3].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1]] = unescape(a[2] ?? a[3]);
    const node = { name: m[2], attrs, children: [], text: '' };
    top.children.push(node);
    if (!m[4]) stack.push(node);
  }
  return root;
}
const kids = (node, name) => node?.children.filter(c => c.name === name) ?? [];
const kid = (node, name) => node?.children.find(c => c.name === name) ?? null;
function find(node, name) {
  if (!node) return null;
  for (const c of node.children) { if (c.name === name) return c; const f = find(c, name); if (f) return f; }
  return null;
}
function findAll(node, name, out = []) {
  for (const c of node?.children ?? []) { if (c.name === name) out.push(c); findAll(c, name, out); }
  return out;
}

// ---------- Рисунки ----------
const EMU_MM = 1 / 36000;
const PT_MM = 25.4 / 72;
const num = v => (v === undefined || v === null ? 0 : +v);

/** Положение фигуры: a:xfrm → { x, y, w, h, flipH, flipV, chOff, chExt } в координатах родителя (EMU). */
function xfrm(node) {
  const x = find(node, 'a:xfrm');
  const off = kid(x, 'a:off'), ext = kid(x, 'a:ext');
  return {
    x: num(off?.attrs.x), y: num(off?.attrs.y), w: num(ext?.attrs.cx), h: num(ext?.attrs.cy),
    flipH: x?.attrs.flipH === '1', flipV: x?.attrs.flipV === '1', chOff: kid(x, 'a:chOff'), chExt: kid(x, 'a:chExt'),
  };
}

/** Текст надписи (абзацы через \n), размер шрифта в пт и выравнивание. */
function textboxText(node) {
  const content = find(node, 'w:txbxContent');
  if (!content) return null;
  let size = null, align = 'left';
  const paras = findAll(content, 'w:p').map(p => {
    const jc = find(p, 'w:jc')?.attrs['w:val'];
    if (jc === 'center' || jc === 'right') align = jc;
    return kids(p, 'w:r').map(r => {
      const rPr = kid(r, 'w:rPr');
      const sz = kid(rPr, 'w:sz');
      if (sz && size === null) size = +sz.attrs['w:val'] / 2;
      const t = r.children.map(c => (c.name === 'w:t' ? c.text : c.name === 'w:tab' ? ' ' : '')).join('');
      return script(t, scriptOf(kid(rPr, 'w:vertAlign')?.attrs['w:val']));
    }).join('');
  });
  const text = paras.join('\n').trim();
  return text ? { text, size: size ?? 11, align } : null;
}

/** Элементы группы в её собственных координатах. t — перевод координат вложенной группы в координаты группы. */
function groupItems(grp, t, items, rels) {
  for (const c of grp.children) {
    if (c.name === 'pic:pic') {
      const f = xfrm(c);
      const rid = find(c, 'a:blip')?.attrs['r:embed'];
      items.push(t({ kind: 'pic', path: rels[rid] ?? null, x: f.x, y: f.y, w: f.w, h: f.h }));
    } else if (c.name === 'wps:wsp') {
      const f = xfrm(c);
      const spPr = kid(c, 'wps:spPr');
      const ln = kid(spPr, 'a:ln');
      const line = ln ? !kid(ln, 'a:noFill') : !!find(c, 'wps:style');
      const fill = kid(spPr, 'a:solidFill') ? find(kid(spPr, 'a:solidFill'), 'a:srgbClr')?.attrs.val ?? '000000' : null;
      const body = find(c, 'wps:bodyPr');
      const ins = (k, d) => (body?.attrs[k] !== undefined ? +body.attrs[k] * EMU_MM : d);
      items.push(t({
        kind: 'shape', geom: find(c, 'a:prstGeom')?.attrs.prst ?? 'rect', line, fill,
        lineW: ln?.attrs.w ? +ln.attrs.w * EMU_MM : 0.25, flipH: f.flipH, flipV: f.flipV, text: textboxText(c),
        inset: { l: ins('lIns', 2.54), t: ins('tIns', 1.27), r: ins('rIns', 2.54), b: ins('bIns', 1.27) },
        x: f.x, y: f.y, w: f.w, h: f.h,
      }));
    } else if (c.name === 'wpg:grpSp') {
      const f = xfrm(kid(c, 'wpg:grpSpPr'));
      const cx = num(f.chOff?.attrs.x), cy = num(f.chOff?.attrs.y);
      const sx = f.chExt ? f.w / num(f.chExt.attrs.cx) : 1, sy = f.chExt ? f.h / num(f.chExt.attrs.cy) : 1;
      groupItems(c, g => t({ ...g, x: f.x + (g.x - cx) * sx, y: f.y + (g.y - cy) * sy, w: g.w * sx, h: g.h * sy }), items, rels);
    }
  }
  return items;
}

/** Описание рисунка из <w:drawing>, <w:pict> или <w:object>. Размеры — мм на странице Word. */
export function describeMedia(fragment, rels = {}) {
  const tree = parseXml(fragment);
  const extent = find(tree, 'wp:extent');
  if (extent) {
    const w = num(extent.attrs.cx) * EMU_MM, h = num(extent.attrs.cy) * EMU_MM;
    const grp = find(tree, 'wpg:wgp');
    const single = grp ? null : find(tree, 'wps:wsp');
    if (grp || single) {
      let items;
      if (grp) {
        // дети группы — в «координатах детей» (chOff/chExt) → мм внутри рисунка
        const f = xfrm(kid(grp, 'wpg:grpSpPr'));
        const cx = num(f.chOff?.attrs.x), cy = num(f.chOff?.attrs.y);
        const cw = f.chExt ? num(f.chExt.attrs.cx) : f.w, ch = f.chExt ? num(f.chExt.attrs.cy) : f.h;
        const sx = cw ? w / cw : EMU_MM, sy = ch ? h / ch : EMU_MM;
        items = groupItems(grp, g => g, [], rels).map(i => ({ ...i, x: (i.x - cx) * sx, y: (i.y - cy) * sy, w: i.w * sx, h: i.h * sy, lineW: i.lineW }));
      } else {
        items = groupItems({ children: [single] }, g => g, [], rels).map(i => ({ ...i, x: 0, y: 0, w, h }));
      }
      return { type: 'group', w, h, items };
    }
    const blip = find(tree, 'a:blip');
    if (blip) return { type: 'pic', path: rels[blip.attrs['r:embed']] ?? null, w, h };
    return { type: 'unsupported', w, h, why: find(tree, 'c:chart') ? 'chart' : 'other' };
  }
  // VML (старые рисунки и формулы Equation): <v:shape style="width:63pt;height:28.5pt"><v:imagedata r:id="…"/>
  const shape = find(tree, 'v:shape');
  const img = find(tree, 'v:imagedata');
  const style = shape?.attrs.style ?? '';
  const dim = k => {
    const m = style.match(new RegExp(`(?:^|;)\\s*${k}\\s*:\\s*([\\d.]+)(pt|in|mm|cm|px)?`));
    return m ? +m[1] * ({ pt: PT_MM, in: 25.4, mm: 1, cm: 10, px: 25.4 / 96 }[m[2] ?? 'pt']) : 0;
  };
  if (img) return { type: 'pic', path: rels[img.attrs['r:id']] ?? null, w: dim('width'), h: dim('height'), formula: !!find(tree, 'o:OLEObject') };
  return { type: 'unsupported', w: dim('width'), h: dim('height'), why: 'vml' };
}

/** Связи document.xml.rels: rId → путь в архиве (word/media/…). */
export function parseRels(xml) {
  const out = {};
  for (const m of String(xml).matchAll(/<Relationship\b[^>]*>/g)) {
    const id = m[0].match(/\bId="([^"]+)"/)?.[1], target = m[0].match(/\bTarget="([^"]+)"/)?.[1];
    if (id && target && !/TargetMode="External"/.test(m[0])) out[id] = target.startsWith('/') ? target.slice(1) : `word/${target}`;
  }
  return out;
}

// Метка рисунка в тексте:  + символ номера +  (личная зона Unicode — в обычном тексте её нет).
const MARK = /([-])/g;
const markOf = i => `${String.fromCharCode(0xE100 + i)}`;
/** Текст → текст без меток и номера рисунков по порядку. */
export function takeMedia(s) {
  const ids = [];
  const text = String(s ?? '').replace(MARK, (_, c) => { ids.push(c.charCodeAt(0) - 0xE100); return ' '; });
  return { text, ids };
}
// верхний/нижний индекс не трогает метки рисунков
const scriptKeepMarks = (s, va) => s.split(/([-])/).map(p => (p.startsWith('') ? p : script(p, scriptOf(va)))).join('');

// ---------- document.xml → абзацы и таблицы ----------
/**
 * Блоки документа по порядку: { type: 'p', text } или { type: 'tbl', rows: [[ячейка, …], …] }.
 * У массива есть поле media — описания рисунков; в тексте на их местах метки (см. takeMedia).
 */
export function parseDocumentXml(xml, rels = {}) {
  let body = xml.slice(Math.max(0, xml.indexOf('<w:body')));
  // запасные копии рисунков для старых версий Word не нужны — иначе рисунок задвоится
  let prev;
  do { prev = body; body = body.replace(/<mc:Fallback\b[^>]*>(?:(?!<mc:Fallback\b)[\s\S])*?<\/mc:Fallback>/g, ''); } while (body !== prev);
  body = body.replace(/<\/?mc:(?:AlternateContent|Choice)\b[^>]*>/g, '');
  // рисунки → метки; надписи внутри рисунков не попадают в текст вопроса
  const media = [];
  const toMark = frag => { media.push(describeMedia(frag, rels)); return `<w:t>${markOf(media.length - 1)}</w:t>`; };
  body = body.replace(/<w:object\b[\s\S]*?<\/w:object>/g, toMark);
  body = body.replace(/<w:pict\b[\s\S]*?<\/w:pict>/g, toMark);
  body = body.replace(/<w:drawing\b[\s\S]*?<\/w:drawing>/g, toMark);

  const TAG = /<(\/?)(w:tbl|w:tr|w:tc|w:p|w:r|w:t|w:tab|w:br|w:cr|w:vertAlign)\b([^>]*?)(\/?)>/g;
  const blocks = [];
  blocks.media = media;
  const tables = [];             // стек таблиц (вложенные — редкость, текст уходит во внешнюю ячейку)
  let para = null, run = null, inText = false, textStart = 0;
  const cellOf = () => tables.at(-1)?.rows.at(-1) ?? null;
  let m;
  while ((m = TAG.exec(body))) {
    const [, close, tag, attrs, self] = m;
    if (inText && tag === 'w:t' && close) {
      if (run) run.text += unescape(body.slice(textStart, m.index));
      inText = false; continue;
    }
    if (close) {
      if (tag === 'w:r' && run && para) { para.text += scriptKeepMarks(run.text, run.va); run = null; }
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
      case 'w:tc': { const row = cellOf(); if (row && !tables.at(-1).inCell) { row.push(''); tables.at(-1).inCell = true; } break; }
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

// сокращения: «Мат сауаттылық», «мат. грамотность»
const ALIASES = [['mathLit', /^мат\.?\s*(сауат|грамот)/iu]];

export function matchSubject(text) {
  const alias = ALIASES.find(([, re]) => re.test(clean(text)));
  if (alias) return alias[0];
  const s = clean(text).toLowerCase().replace(/\s*\/.*$/, '');
  if (!s) return null;
  const hit = WK_SUBJECTS.find(x => [x.kk, x.ru].some(n => n.toLowerCase() === s))
    ?? WK_SUBJECTS.find(x => [x.kk, x.ru].some(n => s.includes(n.toLowerCase()) || n.toLowerCase().includes(s)))
    ?? WK_SUBJECTS.find(x => [x.kk, x.ru].some(n => n.toLowerCase().split(' ')[0].slice(0, 5) === s.split(' ')[0].slice(0, 5)
      && n.toLowerCase().split(' ').length === s.split(' ').length));
  return hit ? hit.code : clean(text);
}

function parseDate(s) {
  const m = clean(s).match(/(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/);
  if (!m) return null;
  const y = m[3].length === 2 ? `20${m[3]}` : m[3];
  return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

/**
 * Блоки документа → { info, questions: [{ text, key, media, keyMedia }], warnings: [{code, …}], source }.
 * info: { subject?, kind?, week?, date?, topic? } — только то, что нашлось.
 * media / keyMedia — описания рисунков вопроса и ответа по порядку.
 */
export function interpretBlocks(blocks, media = blocks.media ?? []) {
  const info = {}, warnings = [];
  let rows = [];          // { n, text, key } — текст с метками рисунков
  const has = s => { const x = takeMedia(s); return !!clean(x.text) || x.ids.length > 0; };
  for (const b of blocks.filter(b => b.type === 'tbl')) {
    for (const cells of b.rows) {
      const c = cells.map(x => String(x ?? '').trim());
      if (!c.length || !c.some(has)) continue;
      const first = clean(takeMedia(c[0]).text);
      const label = LABELS.find(([, re]) => re.test(first));
      if (label && c.length >= 2 && !NUM_CELL.test(first)) {
        const v = clean(takeMedia(c.slice(1).join(' ')).text);
        if (v) info[label[0]] = v;
        continue;
      }
      if (HEADER.test(first) && (c.length < 2 || HEADER.test(clean(c[1])) || !has(c[1]))) continue;
      const numMatch = first.match(NUM_CELL);
      if (numMatch && c.length >= 2) rows.push({ n: +numMatch[1], text: c[1] ?? '', key: c[2] ?? '' });
      else if (c.length === 2) rows.push({ n: null, text: c[0], key: c[1] });
    }
  }
  let source = 'table';
  if (!rows.some(r => has(r.text) || has(r.key))) {
    source = 'text';
    rows = fromText(blocks.filter(b => b.type === 'p').map(b => b.text));
  }

  // пустые строки шаблона пропускаем, номера — по порядку
  const filled = rows.filter(r => has(r.text) || has(r.key));
  if (filled.length < rows.length && filled.length) warnings.push({ code: 'skipped', n: rows.length - filled.length });
  let questions = filled.map(r => {
    const q = takeMedia(r.text), k = takeMedia(r.key);
    return {
      text: clean(q.text), key: clean(k.text),
      media: q.ids.map(i => media[i]).filter(Boolean), keyMedia: k.ids.map(i => media[i]).filter(Boolean),
    };
  });
  if (questions.length > WK_MAX_Q) { warnings.push({ code: 'tooMany', n: questions.length }); questions = questions.slice(0, WK_MAX_Q); }
  const list = test => questions.map((q, i) => (test(q) ? i + 1 : null)).filter(Boolean);
  const noText = list(q => !q.text && !q.media.length);
  if (noText.length) warnings.push({ code: 'noText', list: noText });
  const noKey = list(q => !q.key && !q.keyMedia.length);
  if (noKey.length && noKey.length < questions.length) warnings.push({ code: 'noKey', list: noKey });
  if (noKey.length && noKey.length === questions.length) warnings.push({ code: 'noKeys' });
  const bad = list(q => [...q.media, ...q.keyMedia].some(d => d.type === 'unsupported'));
  if (bad.length) warnings.push({ code: 'badMedia', list: bad });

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
    else if (cur && !cur.key) cur.text += ` ${l}`;        // перенос строки или рисунок под вопросом
    else if (cur) cur.key += ` ${l}`;                      // рисунок под «Жауабы:»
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

/**
 * Файл .docx → то же, что interpretBlocks, плюс files: { путь в архиве: байты } для нужных рисунков.
 * Бросает Error('notDocx') для .doc и других файлов.
 */
export async function readDocx(buffer) {
  const dec = new TextDecoder();
  const xml = dec.decode(await unzipEntry(buffer, 'word/document.xml'));
  let rels = {};
  try { rels = parseRels(dec.decode(await unzipEntry(buffer, 'word/_rels/document.xml.rels'))); } catch { /* без рисунков */ }
  const result = interpretBlocks(parseDocumentXml(xml, rels));
  const paths = new Set();
  const collect = d => { if (d.path) paths.add(d.path); for (const i of d.items ?? []) if (i.path) paths.add(i.path); };
  for (const q of result.questions) [...q.media, ...q.keyMedia].forEach(collect);
  result.files = {};
  for (const p of paths) {
    try { result.files[p] = new Uint8Array(await unzipEntry(buffer, p)); } catch { /* битая ссылка — рисунок пропустим */ }
  }
  return result;
}
