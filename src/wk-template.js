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
export const WK_VERSIONS = { gum: 20, est1: 21, est2: 22 };
export const WK_READABLE = Object.values(WK_VERSIONS);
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
