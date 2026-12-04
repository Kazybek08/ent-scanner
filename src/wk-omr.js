// РАСПОЗНАВАНИЕ БЛАНКА НЕДЕЛЬНОГО ТЕСТА.
// Рукописный текст приложение не читает (офлайн это ненадёжно) — оно находит бланк, читает напечатанный код теста,
// ID ученика по кружкам и замечает пустые поля ответа. Сами ответы вырезаются с фото и проверяются учителем.
// Работает и в браузере, и в Node (для автотестов).

import { locateSheet, locateSheets, bubbleInk, squareInk, classify, sample, project } from './omr.js';
import { WK_READABLE, LAYOUTS, CODE_CELLS, decodeCode, idBubbles, inkArea, versionInfo, headerFor } from './wk-template.js';

// Доля «чернил» в поле ответа, ниже которой поле считаем пустым (сразу 0 баллов, учитель может поменять).
// Короткое слово занимает ~0,4–1 % поля, одна буква или «1» — ~0,1–0,2 %. Порог с запасом: 0 баллов
// автоматически ставится только совсем чистому полю.
export const EMPTY_INK = 0.0006;
const DARK = 140;          // пиксель темнее 55 % бумаги — чернила

/** Доля тёмных точек внутри прямоугольника (мм). */
export function areaInk(norm, w, h, H, box, step = 0.35) {
  return inkStats(norm, w, h, H, box, step).ratio;
}

/** Доля тёмных точек и правый край надписи (мм; null — чернил нет). Нужен, чтобы вырезать только написанное. */
export function inkStats(norm, w, h, H, box, step = 0.35) {
  let dark = 0, n = 0, right = null;
  for (let x = box.x0; x <= box.x1; x += step) {
    let col = 0;
    for (let y = box.y0; y <= box.y1; y += step) {
      const [px, py] = project(H, x, y);
      if (sample(norm, w, h, px, py) < DARK) col++;
      n++;
    }
    dark += col;
    if (col >= 2) right = x;            // одиночная точка (пылинка) — не надпись
  }
  return { ratio: n ? dark / n : 0, right };
}

function readCode(norm, w, h, H) {
  const states = CODE_CELLS.map(c => {
    const ink = squareInk(norm, w, h, H, c.x + c.size / 2, c.y + c.size / 2, c.size * 0.3);
    return ink > 0.6 ? true : ink < 0.3 ? false : null;
  });
  return decodeCode(states);
}

function readId(norm, w, h, H, layout, flags, marks) {
  const bubbles = idBubbles(layout);
  const raw = bubbles.map(b => bubbleInk(norm, w, h, H, b.x, b.y));
  const base = [...raw].sort((a, b) => a - b)[Math.floor(raw.length / 2)];   // большинство кружков пустые
  const score = i => Math.max(0, Math.min(1, (raw[i] - base) / (1 - base)));
  let value = '', ok = true;
  for (const row of layout.student.id.rows) {
    const st = bubbles.map((b, i) => ({ b, i })).filter(x => x.b.pos === row.pos).map(x => ({ ...x, c: classify(score(x.i)) }));
    for (const s of st) if (s.c !== 'empty') marks.push({ x: s.b.x, y: s.b.y, c: s.c });
    const filled = st.filter(s => s.c === 'filled'), weak = st.filter(s => s.c === 'doubtful');
    if (filled.length === 1 && !weak.length) value += filled[0].b.value;
    else {
      ok = false; value += '?';
      flags.push({ kind: 'id', column: row.pos, reason: !filled.length && !weak.length ? 'empty' : filled.length > 1 ? 'multiple' : 'weak' });
    }
  }
  return { value, ok };
}

/**
 * @param img  RGBA (ImageData) или { width, height, gray }
 * @param {object} [o]
 * @param {Function} [o.layoutFor]  (code, version) → страница гибкой раскладки теста ({ slots, … }) или { error }.
 *   Нужна для бланков 31–49: где поля ответов, зависит от рисунков конкретного теста.
 * @returns {{ok, error?, version, kind, page, code, ns, studentId, studentIdRaw, ink, solutionInk, empty, flags, marks, H, pxPerMm, ms}}
 */
export function recognizeWeekly(img, { layoutFor = null } = {}) {
  const t0 = Date.now();
  return readSheet(locateSheet(img, WK_READABLE), layoutFor, t0);
}

/**
 * Все бланки на фото: обычно один, при печати «2 страницы на листе» — два (каждый читается отдельно).
 * @returns {Array} результаты как у recognizeWeekly, слева направо; хотя бы один элемент
 */
export function recognizeWeeklyMany(img, { layoutFor = null } = {}) {
  const t0 = Date.now();
  const all = locateSheets(img, WK_READABLE).map(loc => readSheet(loc, layoutFor, t0));
  if (all.length > 1) for (const r of all) if (r.pxPerMm >= 2.6) r.warnings = (r.warnings ?? []).filter(w => w !== 'small');
  return all;
}

function readSheet(loc, layoutFor, t0) {
  if (!loc.ok) return { ...loc, ms: Date.now() - t0 };
  const { norm, w, h, H, corners } = loc;
  const info = versionInfo(loc.version);
  const flags = [], marks = [];

  const code = readCode(norm, w, h, H);
  if (code === null) flags.push({ kind: 'code' });
  // ID читается до того, как известен тест: шапка зависит только от номера страницы
  const id = readId(norm, w, h, H, { student: info.legacy ? LAYOUTS[loc.version].student : headerFor(info.page) }, flags, marks);
  const base = { version: loc.version, kind: info.kind, page: info.page, code, studentId: id.ok ? id.value : null, studentIdRaw: id.value, flags, marks, H };
  let layout = info.legacy ? LAYOUTS[loc.version] : null;
  if (!layout) {
    const r = layoutFor ? layoutFor(code, loc.version) : { error: 'unknownTest' };
    if (!r || r.error) return { ok: false, error: r?.error ?? 'unknownTest', ...base, ms: Date.now() - t0 };
    layout = r;
  }

  const ink = {}, inkRight = {}, solutionInk = {}, empty = [];
  for (const s of layout.slots) {
    const st = inkStats(norm, w, h, H, inkArea(s.answer));
    ink[s.n] = +st.ratio.toFixed(4);
    inkRight[s.n] = st.right === null ? null : +st.right.toFixed(1);
    if (ink[s.n] < EMPTY_INK) empty.push(s.n);
    if (s.grid) solutionInk[s.n] = +areaInk(norm, w, h, H, { x0: s.grid.x + 1, y0: s.grid.y + 4, x1: s.grid.x + s.grid.w - 1, y1: s.grid.y + s.grid.h - 1 }, 0.5).toFixed(4);
  }

  const warnings = [];
  if (corners.pxPerMm < 3.2) warnings.push('small');
  return {
    ok: true, ...base, ns: layout.slots.map(s => s.n), slots: layout.slots, corners: corners.q.map(p => [p.x, p.y]),
    ink, inkRight, solutionInk, empty, warnings,
    pxPerMm: +corners.pxPerMm.toFixed(2), ms: Date.now() - t0,
  };
}

