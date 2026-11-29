// ШАБЛОН БЛАНКОВ НЕДЕЛЬНОГО ТЕСТА (апталық тест) — рукописные ответы.
// Координаты — в мм от левого верхнего угла A4. По этому файлу рисуется PDF и вырезаются ответы с фото.
// Угловые метки и место кода версии — те же, что у бланка ЕНТ (src/template.js): распознавание общее.
//
// Два вида бланка:
//  gum — гуманитарные (ауызша) предметы: 1 страница, 10 вопросов, у каждого поле «Жауабы»;
//  est — естественные (есеп) предметы: 2 страницы, у каждого вопроса клетка для решения и поле «Жауабы»
//        (1-я страница — вопросы 1–4, 2-я — 5–10).

import { PAGE, MARKERS, VERSION_CODE, BUBBLE_R } from './template.js';

export { PAGE, MARKERS, BUBBLE_R };

// Номер версии в коде внизу листа: по нему приложение отличает недельный бланк от ЕНТ и страницы друг от друга.
// 20–22 — первые бланки (жёсткая раскладка, читаются по-прежнему).
// 31–39 / 41–49 — гибкая раскладка (buildLayout): гуманитарный / задачи, последняя цифра — номер страницы.
export const WK_VERSIONS = { gum: 20, est1: 21, est2: 22 };
export const WK_DYN = { gum: 30, est: 40 };
export const WK_MAX_PAGES = 9;
const dynVersions = base => Array.from({ length: WK_MAX_PAGES }, (_, i) => base + i + 1);
export const WK_READABLE = [...Object.values(WK_VERSIONS), ...dynVersions(WK_DYN.gum), ...dynVersions(WK_DYN.est)];
export const isLegacyVersion = v => Object.values(WK_VERSIONS).includes(v);
/** Вид бланка и номер страницы по версии. */
export function versionInfo(v) {
  if (v === WK_VERSIONS.gum) return { kind: 'gum', page: 1, legacy: true };
  if (v === WK_VERSIONS.est1) return { kind: 'est', page: 1, legacy: true };
  if (v === WK_VERSIONS.est2) return { kind: 'est', page: 2, legacy: true };
  if (v > WK_DYN.gum && v <= WK_DYN.gum + WK_MAX_PAGES) return { kind: 'gum', page: v - WK_DYN.gum, legacy: false };
  if (v > WK_DYN.est && v <= WK_DYN.est + WK_MAX_PAGES) return { kind: 'est', page: v - WK_DYN.est, legacy: false };
  return null;
}
export const WK_MAX_Q = 10;
export const EST_PAGE1_Q = 4;           // ЕСТ: на 1-й странице вопросы 1–4

export const X0 = 17, X1 = 193;          // рабочая ширина между метками
const TEXT_X = 27;                       // начало текста вопроса и полей (после номера)

/** Ячейки кода версии (те же места, что у ЕНТ), закрашены по номеру версии. */
export function versionCells(version) {
  const bits = version.toString(2).padStart(6, '0');
  const last = VERSION_CODE.cells.length - 1;
  return VERSION_CODE.cells.map((c, i) => ({ ...c, filled: i === 0 || i === last || bits[i - 1] === '1' }));
}

// ---------- Код теста ----------
// 12 клеток 3×3 мм справа внизу: [0] всегда чёрная, [1..10] — номер теста (1–1023) в двоичном виде,
// [11] — контроль чётности (чёрная, если единиц в номере нечётное число).
export const CODE_MAX = 1023;
export const CODE_CELLS = Array.from({ length: 12 }, (_, i) => ({ x: 143 + i * 4, y: 284.5, size: 3 }));

export function codeBits(code) {
  const bits = [...code.toString(2).padStart(10, '0')].map(b => b === '1');
  const parity = bits.filter(Boolean).length % 2 === 1;
  return [true, ...bits, parity];
}

/** states — массив из 12 значений true/false/null (null — не понятно). Возвращает номер или null. */
export function decodeCode(states) {
  if (states.length !== 12 || states.some(s => s === null) || !states[0]) return null;
  const bits = states.slice(1, 11);
  const parity = bits.filter(Boolean).length % 2 === 1;
  if (parity !== states[11]) return null;
  const code = parseInt(bits.map(b => (b ? '1' : '0')).join(''), 2);
  return code >= 1 ? code : null;
}

// ---------- ID ученика: 4 строки (по цифре), в строке кружки 0–9 ----------
const ID_PITCH_X = 5.4, ID_ROW = 5;
function idGrid(x, firstRowY) {
  return Array.from({ length: 4 }, (_, pos) => {
    const y = firstRowY + pos * ID_ROW;
    return {
      pos,
      box: { x, y: y - 2.2, w: 4.4, h: 4.4 },                 // клетка, куда ученик пишет цифру
      bubbles: Array.from({ length: 10 }, (_, d) => ({ value: d, x: x + 9 + d * ID_PITCH_X, y })),
    };
  });
}

// ---------- Страницы ----------
// Блок ученика на первой странице (одинаков для gum и est1).
const STUDENT_BLOCK = {
  box: { x: X0, y: 36, w: X1 - X0, h: 28 },
  name: { x: 21, y: 42, w: 97, h: 8, labelY: 40.3 },
  group: { x: 21, y: 56, w: 30, h: 6, labelY: 54.3 },
  hint: { x: 54, y: 57.6 },
  id: { x: 124, labelY: 40.3, rows: idGrid(124, 44.6) },
};

function gumSlots() {
  const top0 = 72, step = 20.2;
  return Array.from({ length: WK_MAX_Q }, (_, i) => {
    const top = top0 + i * step;
    const answer = { x: TEXT_X, y: top + 9, w: X1 - TEXT_X, h: 10 };
    return {
      n: i + 1, top,
      badge: { x: X0, y: top + 0.6, size: 7 },
      text: { x: TEXT_X, y: top + 3.4, w: X1 - TEXT_X, h: 8.4 },
      answer,
      crop: { x0: TEXT_X - 2, y0: answer.y - 1.8, x1: X1 + 2, y1: answer.y + answer.h + 1.2 },
    };
  });
}

function estSlots(page) {
  const [from, to, top0, step, gridH, ansH] = page === 1
    ? [1, EST_PAGE1_Q, 74, 50, 29, 9]
    : [EST_PAGE1_Q + 1, WK_MAX_Q, 42, (274 - 42) / 6, 18, 8.6];
  const out = [];
  for (let n = from; n <= to; n++) {
    const top = top0 + (n - from) * step;
    const grid = { x: TEXT_X, y: top + 9.2, w: X1 - TEXT_X, h: gridH };
    const answer = { x: 58, y: grid.y + gridH + 1.4, w: X1 - 58, h: ansH };
    out.push({
      n, top,
      badge: { x: X0, y: top + 0.6, size: 7 },
      text: { x: TEXT_X, y: top + 3.4, w: X1 - TEXT_X, h: 8.4 },
      grid,
      answerLabel: { x: TEXT_X, y: answer.y + answer.h / 2 },
      answer,
      crop: { x0: answer.x - 2, y0: answer.y - 1.6, x1: X1 + 2, y1: answer.y + answer.h + 1.2 },
      solutionCrop: { x0: grid.x - 1, y0: grid.y - 1, x1: X1 + 1, y1: grid.y + grid.h + 1 },
    });
  }
  return out;
}

export const LAYOUTS = {
  [WK_VERSIONS.gum]: { kind: 'gum', page: 1, pages: 1, version: WK_VERSIONS.gum, student: STUDENT_BLOCK, slots: gumSlots() },
  [WK_VERSIONS.est1]: { kind: 'est', page: 1, pages: 2, version: WK_VERSIONS.est1, student: STUDENT_BLOCK, slots: estSlots(1) },
  [WK_VERSIONS.est2]: {
    kind: 'est', page: 2, pages: 2, version: WK_VERSIONS.est2,
    // компактная шапка 2-й страницы: ФИО и ID повторяются — страницы сканируются отдельно
    student: {
      name: { x: X0, y: 27, w: 100, h: 7, labelY: 25.4 },
      id: { x: 124, labelY: 13.4, rows: idGrid(124, 17.8) },
    },
    slots: estSlots(2),
  },
};

/** Какие страницы (версии) нужны тесту: gum — одна; est — одна (≤4 вопросов) или две. */
export function pagesFor(kind, count) {
  if (kind === 'gum') return [WK_VERSIONS.gum];
  return count > EST_PAGE1_Q ? [WK_VERSIONS.est1, WK_VERSIONS.est2] : [WK_VERSIONS.est1];
}

/** Номер страницы бланка, на которой стоит вопрос n. */
export const pageOfQuestion = (kind, n) => (kind === 'est' && n > EST_PAGE1_Q ? 2 : 1);

/** Все кружки ID страницы одним списком. */
export const idBubbles = layout => layout.student.id.rows.flatMap(r => r.bubbles.map(b => ({ ...b, pos: r.pos })));

// Внутренняя часть поля ответа, где ищем чернила (без рамки).
export const inkArea = a => ({ x0: a.x + 1.2, y0: a.y + 1.2, x1: a.x + a.w - 1.2, y1: a.y + a.h - 1.2 });

export const FOOTER_Y = 280.6;

// ---------- Гибкая раскладка (вопросы с рисунками) ----------
// Зависит только от вида бланка, наличия текста у вопроса и размера его рисунка — не от самого текста:
// поправка опечатки в вопросе не сдвигает поля, и уже напечатанные бланки читаются.
// Высота рисунка ограничена так, чтобы на страницу помещалось хотя бы 2 вопроса: 10 вопросов — не больше 6 страниц.
export const IMG_MAX_H = { gum: 90, est: 75 };
const FLOW = { firstTop: { gum: 72, est: 74 }, nextTop: 42, bottom: 275, gridMin: 18 };
/** Шапка ученика: на 1-й странице полная, дальше — компактная (ФИО и ID). */
export const headerFor = page => (page === 1 ? STUDENT_BLOCK : LAYOUTS[WK_VERSIONS.est2].student);

function imageBox(q, kind) {
  const img = q.image;
  if (!img || !(img.w > 0) || !(img.h > 0)) return null;
  const k = Math.min(1, (X1 - TEXT_X) / img.w, IMG_MAX_H[kind] / img.h);
  return { w: +(img.w * k).toFixed(2), h: +(img.h * k).toFixed(2) };
}

/** Высоты частей вопроса (мм) без учёта места на странице. */
function slotParts(kind, q) {
  const textH = q.text ? (kind === 'est' ? 9.2 : 9) : 1;
  const img = imageBox(q, kind);
  const imgH = img ? img.h + 1.5 : 0;
  const fixed = kind === 'est' ? textH + imgH + FLOW.gridMin + 1.4 + 8.6 + 1.6 : textH + imgH + 10 + 1.2;
  return { textH, img, imgH, fixed };
}

function placeSlot(kind, n, top, parts, gridH) {
  const s = { n, top, badge: { x: X0, y: top + 0.6, size: 7 }, text: { x: TEXT_X, y: top + 3.4, w: X1 - TEXT_X, h: 8.4 } };
  let y = top + parts.textH;
  if (parts.img) { s.image = { x: TEXT_X, y: y + 0.3, w: parts.img.w, h: parts.img.h }; y += parts.imgH; }
  if (kind === 'est') {
    s.grid = { x: TEXT_X, y, w: X1 - TEXT_X, h: gridH };
    s.answer = { x: 58, y: y + gridH + 1.4, w: X1 - 58, h: 8.6 };
    s.answerLabel = { x: TEXT_X, y: s.answer.y + s.answer.h / 2 };
    s.crop = { x0: s.answer.x - 2, y0: s.answer.y - 1.6, x1: X1 + 2, y1: s.answer.y + s.answer.h + 1.2 };
    s.solutionCrop = { x0: s.grid.x - 1, y0: s.grid.y - 1, x1: X1 + 1, y1: s.grid.y + s.grid.h + 1 };
    s.bottom = s.answer.y + s.answer.h + 1.6;
  } else {
    s.answer = { x: TEXT_X, y, w: X1 - TEXT_X, h: 10 };
    s.crop = { x0: TEXT_X - 2, y0: s.answer.y - 1.8, x1: X1 + 2, y1: s.answer.y + s.answer.h + 1.2 };
    s.bottom = s.answer.y + s.answer.h + 1.2;
  }
  return s;
}

/**
 * Раскладка бланка теста по страницам.
 * @param {{kind, questions: [{text, image?: {w, h}}]}} test
 * @returns {{ pages: [{ kind, page, pages, version, student, slots }] }}
 */
export function buildLayout(test) {
  const kind = test.kind === 'est' ? 'est' : 'gum';
  const qs = test.questions.slice(0, WK_MAX_Q);
  const groups = [];               // номера вопросов по страницам
  let page = [], top = FLOW.firstTop[kind];
  qs.forEach((q, i) => {
    const parts = slotParts(kind, q);
    if (page.length && top + parts.fixed > FLOW.bottom) { groups.push(page); page = []; top = FLOW.nextTop; }
    page.push(i);
    top += parts.fixed;
  });
  if (page.length) groups.push(page);
  const pages = groups.slice(0, WK_MAX_PAGES).map((idx, p) => {
    const start = p === 0 ? FLOW.firstTop[kind] : FLOW.nextTop;
    const parts = idx.map(i => slotParts(kind, qs[i]));
    const used = parts.reduce((a, x) => a + x.fixed, 0);
    // в бланке для задач свободное место страницы делится поровну на клетки для решения
    const extra = kind === 'est' ? Math.max(0, FLOW.bottom - start - used) / idx.length : 0;
    let y = start;
    const slots = idx.map((i, j) => { const s = placeSlot(kind, i + 1, y, parts[j], FLOW.gridMin + extra); y = s.bottom; return s; });
    return { kind, page: p + 1, version: WK_DYN[kind] + p + 1, student: headerFor(p + 1), slots };
  });
  pages.forEach(pg => { pg.pages = pages.length; });
  return { pages };
}

/** Подпись раскладки: если она поменялась после печати, напечатанные бланки уже не совпадут. */
export function layoutSignature(test) {
  const kind = test.kind === 'est' ? 'est' : 'gum';
  return JSON.stringify([kind, test.questions.slice(0, WK_MAX_Q).map(q => [q.text ? 1 : 0, imageBox(q, kind)?.w ?? 0, imageBox(q, kind)?.h ?? 0])]);
}
