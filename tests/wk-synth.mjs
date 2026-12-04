// Искусственные «фото» бланка недельного теста для автотестов: метки, коды, кружки ID и «почерк» в полях.
import { PAGE, MARKERS, BUBBLE_R, LAYOUTS, CODE_CELLS, codeBits, versionCells, idBubbles } from '../src/wk-template.js';
import { homography, project } from '../src/omr.js';
import { rng } from './synth.mjs';

const K = 6;   // пикселей на мм у «листа»

function drawPage({ version, code, id = '0412', idStyle = {}, written = {}, seed = 1, layout: given = null }) {
  const R = rng(seed);
  // гибкая раскладка: страница из buildLayout (её version — код на листе); иначе — старые бланки 20–22
  const layout = given ?? LAYOUTS[version];
  version = given ? given.version : version;
  const W = Math.round(PAGE.w * K), Hh = Math.round(PAGE.h * K);
  const p = new Float32Array(W * Hh).fill(245);
  const put = (x, y, v) => { if (x >= 0 && y >= 0 && x < W && y < Hh) { const i = y * W + x; if (v < p[i]) p[i] = v; } };
  const rect = (x, y, w, h, v) => {
    for (let yy = Math.round(y * K); yy < Math.round((y + h) * K); yy++)
      for (let xx = Math.round(x * K); xx < Math.round((x + w) * K); xx++) put(xx, yy, v);
  };
  const frame = (x, y, w, h, v, t = 0.3) => { rect(x, y, w, t, v); rect(x, y + h - t, w, t, v); rect(x, y, t, h, v); rect(x + w - t, y, t, h, v); };
  const disc = (cx, cy, r, v) => {
    for (let yy = Math.floor((cy - r) * K); yy <= Math.ceil((cy + r) * K); yy++)
      for (let xx = Math.floor((cx - r) * K); xx <= Math.ceil((cx + r) * K); xx++)
        if (Math.hypot(xx / K - cx, yy / K - cy) <= r) put(xx, yy, v);
  };
  const ringAt = (cx, cy) => {
    for (let yy = Math.floor((cy - BUBBLE_R - 0.3) * K); yy <= Math.ceil((cy + BUBBLE_R + 0.3) * K); yy++)
      for (let xx = Math.floor((cx - BUBBLE_R - 0.3) * K); xx <= Math.ceil((cx + BUBBLE_R + 0.3) * K); xx++)
        if (Math.abs(Math.hypot(xx / K - cx, yy / K - cy) - BUBBLE_R) <= 0.13) put(xx, yy, 70);
  };
  // штрих «ручкой» от (x0,y0) до (x1,y1)
  const stroke = (x0, y0, x1, y1, v = 40, wdt = 0.35) => {
    const len = Math.hypot(x1 - x0, y1 - y0), steps = Math.max(2, Math.ceil(len * K * 2));
    for (let i = 0; i <= steps; i++) disc(x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * i / steps, wdt / 2, v);
  };

  for (const m of MARKERS) rect(m.x, m.y, m.size, m.size, 15);
  for (const c of versionCells(version)) if (c.filled) rect(c.x, c.y, c.size, c.size, 15); else frame(c.x, c.y, c.size, c.size, 15, 0.2);
  const bits = code === null ? [] : codeBits(code);
  CODE_CELLS.forEach((c, i) => { if (bits[i]) rect(c.x, c.y, c.size, c.size, 15); else frame(c.x, c.y, c.size, c.size, 15, 0.2); });
  // «печатный текст» шапки
  for (let i = 0; i < 14; i++) rect(17 + i * 6, 17, 4.5, 4, 20);
  for (let i = 0; i < 30; i++) rect(17 + i * 5.5, 24.5, 4, 1.8, 90);
  // ID
  for (const b of idBubbles(layout)) { ringAt(b.x, b.y); rect(b.x - 0.5, b.y - 0.7, 1, 1.4, 170); }
  for (const row of layout.student.id.rows) frame(row.box.x, row.box.y, row.box.w, row.box.h, 70);
  [...id].forEach((d, pos) => {
    if (d === '?') return;
    const b = layout.student.id.rows[pos].bubbles[+d];
    const st = idStyle[pos] ?? 'full';
    if (st === 'full') disc(b.x, b.y, BUBBLE_R * 0.95, 35);
    else if (st === 'light') disc(b.x, b.y, BUBBLE_R * 0.95, 165);
  });
  // вопросы: номер, текст, поля
  for (const s of layout.slots) {
    frame(s.badge.x, s.badge.y, 7, 7, 60, 0.5);
    for (let i = 0; i < 18; i++) rect(s.text.x + i * 7, s.text.y - 2.2, 5, 2.6, 30);
    if (s.grid) {
      for (let x = s.grid.x + 5; x < s.grid.x + s.grid.w; x += 5) rect(x, s.grid.y, 0.12, s.grid.h, 232);
      frame(s.grid.x, s.grid.y, s.grid.w, s.grid.h, 70);
      rect(s.answerLabel.x, s.answerLabel.y - 1.2, 25, 2.4, 25);
    }
    if (s.image) { frame(s.image.x, s.image.y, s.image.w, s.image.h, 40, 0.4); for (let y = s.image.y + 3; y < s.image.y + s.image.h - 2; y += 4) rect(s.image.x + 3, y, s.image.w - 6, 1.2, 50); }
    frame(s.answer.x, s.answer.y, s.answer.w, s.answer.h, 60, 0.45);
    const wr = written[s.n];
    if (!wr) continue;
    // «слово» из N букв: каждая буква — пара штрихов; 'dash' — один прочерк
    const x0 = s.answer.x + 4 + R() * 10, yb = s.answer.y + s.answer.h * 0.7;
    if (wr === 'dash') { stroke(x0, yb - 2, x0 + 8, yb - 2); continue; }
    for (let i = 0; i < wr; i++) {
      const x = x0 + i * 2.6;
      stroke(x, yb, x + 0.8, yb - 3.2); stroke(x + 0.8, yb - 3.2, x + 1.8, yb);
    }
  }
  return { p, W, H: Hh };
}

/** Фото листа с перспективой, тенью и шумом. */
export function wkPhoto(opts) {
  const { seed = 1, camW = 1200, camH = 1600, tilt = 1, upside = false, noise = 5 } = opts;
  const R = rng(seed + 99);
  const page = drawPage(opts);
  const j = v => (R() - 0.5) * v * tilt;
  let dst = [[camW * 0.08 + j(80), camH * 0.06 + j(70)], [camW * 0.92 + j(80), camH * 0.06 + j(70)],
    [camW * 0.92 + j(80), camH * 0.94 + j(70)], [camW * 0.08 + j(80), camH * 0.94 + j(70)]];
  if (upside) dst = [dst[2], dst[3], dst[0], dst[1]];
  const Hinv = homography(dst, [[0, 0], [PAGE.w, 0], [PAGE.w, PAGE.h], [0, PAGE.h]]);
  const out = new Uint8Array(camW * camH);
  for (let y = 0; y < camH; y++) for (let x = 0; x < camW; x++) {
    const [X, Y] = project(Hinv, x + 0.5, y + 0.5);
    let v;
    if (X < 0 || Y < 0 || X >= PAGE.w || Y >= PAGE.h) v = 100 + 20 * Math.sin(x * 0.05);
    else {
      const px = X * K, py = Y * K, x0 = Math.min(page.W - 2, px | 0), y0 = Math.min(page.H - 2, py | 0), tx = px - x0, ty = py - y0, P = page.p, W = page.W;
      v = (P[y0 * W + x0] * (1 - tx) + P[y0 * W + x0 + 1] * tx) * (1 - ty) + (P[(y0 + 1) * W + x0] * (1 - tx) + P[(y0 + 1) * W + x0 + 1] * tx) * ty;
    }
    v = v * (1 - 0.2 * (x / camW + y / camH) / 2) + (R() - 0.5) * 2 * noise;
    out[y * camW + x] = v < 0 ? 0 : v > 255 ? 255 : v;
  }
  return { width: camW, height: camH, gray: out };
}

/**
 * Печать «N страниц на листе»: страницы рядом, каждая уменьшена (A4 альбомный — 2 страницы по 70 %).
 * pages — опции страниц как у wkPhoto; side — страницы рядом по горизонтали.
 */
export function wkPhotoSheet({ pages, seed = 1, camW = 1600, camH = 1150, tilt = 1, noise = 5 }) {
  const R = rng(seed + 7);
  const rasters = pages.map(o => drawPage(o));
  const n = pages.length;
  // лист на фото: небольшая перспектива; внутри — n страниц с полями между ними
  const j = v => (R() - 0.5) * v * tilt;
  const sheet = [[camW * 0.05 + j(50), camH * 0.06 + j(40)], [camW * 0.95 + j(50), camH * 0.06 + j(40)],
    [camW * 0.95 + j(50), camH * 0.94 + j(40)], [camW * 0.05 + j(50), camH * 0.94 + j(40)]];
  const S = homography([[0, 0], [1, 0], [1, 1], [0, 1]], sheet);            // доля листа → пиксель фото
  const slotW = 1 / n, padX = 0.03 * slotW, padY = 0.04;
  const inv = rasters.map((_, i) => {
    const x0 = i * slotW + padX, x1 = (i + 1) * slotW - padX;
    const quad = [[x0, padY], [x1, padY], [x1, 1 - padY], [x0, 1 - padY]].map(([u, v]) => project(S, u, v));
    return homography(quad, [[0, 0], [PAGE.w, 0], [PAGE.w, PAGE.h], [0, PAGE.h]]);
  });
  const toSheet = homography(sheet, [[0, 0], [1, 0], [1, 1], [0, 1]]);
  const out = new Uint8Array(camW * camH);
  for (let y = 0; y < camH; y++) for (let x = 0; x < camW; x++) {
    const [u, v] = project(toSheet, x + 0.5, y + 0.5);
    let val;
    if (u < 0 || v < 0 || u >= 1 || v >= 1) val = 100 + 20 * Math.sin(x * 0.05);
    else {
      val = 245;
      const i = Math.min(n - 1, Math.floor(u / slotW));
      const [X, Y] = project(inv[i], x + 0.5, y + 0.5);
      if (X >= 0 && Y >= 0 && X < PAGE.w && Y < PAGE.h) {
        const P = rasters[i].p, W = rasters[i].W, K2 = 6;
        const px = X * K2, py = Y * K2, x0 = Math.min(W - 2, px | 0), y0 = Math.min(rasters[i].H - 2, py | 0), tx = px - x0, ty = py - y0;
        val = (P[y0 * W + x0] * (1 - tx) + P[y0 * W + x0 + 1] * tx) * (1 - ty) + (P[(y0 + 1) * W + x0] * (1 - tx) + P[(y0 + 1) * W + x0 + 1] * tx) * ty;
      }
    }
    val = val * (1 - 0.15 * (x / camW + y / camH) / 2) + (R() - 0.5) * 2 * noise;
    out[y * camW + x] = val < 0 ? 0 : val > 255 ? 255 : val;
  }
  return { width: camW, height: camH, gray: out };
}
