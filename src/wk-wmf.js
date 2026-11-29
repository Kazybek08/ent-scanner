// Старые рисунки Windows (WMF) — так Word хранит формулы Equation Editor 3.0 и часть рисунков.
// Браузер WMF не показывает, поэтому разбираем сами: текст, линии, многоугольники, прямоугольники, эллипсы.
// parseWmf — чистая функция (команды рисования), paintWmf — рисование на холсте в браузере.

const TA_CENTER = 6, TA_RIGHT = 2, TA_BOTTOM = 8, TA_BASELINE = 24;

// Шрифт Symbol: коды → символы Unicode (греческие буквы и знаки формул).
const SYMBOL = (() => {
  const map = { 0x2D: '−', 0x2A: '∗', 0xA3: '≤', 0xB3: '≥', 0xB9: '≠', 0xBB: '≈', 0xB1: '±', 0xB4: '×', 0xB8: '÷', 0xD7: '·',
    0xD6: '√', 0xA5: '∞', 0xAE: '→', 0xAC: '←', 0xB0: '°', 0xB6: '∂', 0xD1: '∇', 0xE5: '∑', 0xF2: '∫', 0xC8: '∪', 0xC7: '∩',
    0xCE: '∈', 0xCF: '∉', 0xDE: '⇒', 0xDB: '⇔', 0xA2: '′', 0xB2: '″', 0xBC: '…', 0xA6: 'ƒ', 0xE1: '⟨', 0xF1: '⟩',
    0xE6: '(', 0xE7: '(', 0xE8: '(', 0xF6: ')', 0xF7: ')', 0xF8: ')', 0xE9: '[', 0xEA: '[', 0xEB: '[', 0xF9: ']', 0xFA: ']', 0xFB: ']',
    0xEC: '{', 0xED: '{', 0xEE: '{', 0xFC: '}', 0xFD: '}', 0xFE: '}' };
  const greek = 'ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ', small = 'αβχδεφγηιϕκλμνοπθρστυϖωξψζ';
  for (let i = 0; i < 26; i++) { map[0x41 + i] = greek[i]; map[0x61 + i] = small[i]; }
  return map;
})();
const CODEPAGE = { 0: 'windows-1252', 1: 'windows-1252', 204: 'windows-1251', 161: 'windows-1253', 162: 'windows-1254', 238: 'windows-1250', 186: 'windows-1257' };

function decodeText(bytes, charset) {
  if (charset === 2) return [...bytes].map(b => SYMBOL[b] ?? String.fromCharCode(b)).join('');
  try { return new TextDecoder(CODEPAGE[charset] ?? 'windows-1252').decode(bytes); }
  catch { return String.fromCharCode(...bytes); }
}

const colorOf = v => `#${[v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff].map(c => c.toString(16).padStart(2, '0')).join('')}`;

/**
 * Байты WMF → { box: { x, y, w, h } (логические единицы), ops: [...] }.
 * op: { op: 'text', x, y, text, size, weight, italic, face, align: { h, v }, color }
 *     { op: 'line', pts: [[x,y],…], width, color } | { op: 'poly', pts, fill, stroke, width }
 *     { op: 'rect' | 'ellipse', x, y, w, h, fill, stroke, width }
 */
export function parseWmf(input) {
  const b = input instanceof Uint8Array ? input : new Uint8Array(input);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let off = 0, box = null;
  if (dv.getUint32(0, true) === 0x9AC6CDD7) {
    const l = dv.getInt16(6, true), t = dv.getInt16(8, true), r = dv.getInt16(10, true), bt = dv.getInt16(12, true);
    box = { x: l, y: t, w: r - l, h: bt - t };
    off = 22;
  }
  off += dv.getUint16(off + 2, true) * 2;           // заголовок WMF (обычно 9 слов)
  const objects = [];
  const st = { font: null, pen: { width: 1, color: '#000000', none: false }, brush: { color: null }, align: 0, color: '#000000', cur: [0, 0], org: null, ext: null };
  const ops = [];
  const add = obj => { let i = objects.indexOf(null); if (i < 0) i = objects.length; objects[i] = obj; };
  const i16 = p => dv.getInt16(p, true), u16 = p => dv.getUint16(p, true);
  const pts = (p, n) => Array.from({ length: n }, (_, i) => [i16(p + i * 4), i16(p + i * 4 + 2)]);
  while (off + 6 <= b.length) {
    const size = dv.getUint32(off, true), fn = u16(off + 4), p = off + 6;
    if (size < 3 || fn === 0) break;
    switch (fn) {
      case 0x020B: st.org = [i16(p + 2), i16(p)]; break;                                   // SetWindowOrg
      case 0x020C: st.ext = [i16(p + 2), i16(p)]; break;                                   // SetWindowExt
      case 0x012E: st.align = u16(p); break;                                               // SetTextAlign
      case 0x0209: st.color = colorOf(dv.getUint32(p, true)); break;                       // SetTextColor
      case 0x02FB: {                                                                        // CreateFontIndirect
        const face = new TextDecoder('latin1').decode(b.subarray(p + 18, Math.min(p + 50, off + size * 2))).split('\0')[0];
        add({ type: 'font', h: i16(p), weight: i16(p + 8), italic: b[p + 10] !== 0, charset: b[p + 13], face });
        break;
      }
      case 0x02FA: add({ type: 'pen', none: (u16(p) & 0xf) === 5, width: Math.max(1, i16(p + 2)), color: colorOf(dv.getUint32(p + 6, true)) }); break;
      case 0x02FC: add({ type: 'brush', color: u16(p) === 1 ? null : colorOf(dv.getUint32(p + 2, true)) }); break;
      case 0x00F7: case 0x0142: case 0x01F9: case 0x06FF: add({ type: 'other' }); break;  // палитра, растровые кисти, регион
      case 0x012D: {                                                                        // SelectObject
        const o = objects[u16(p)];
        if (o?.type === 'font') st.font = o; else if (o?.type === 'pen') st.pen = o; else if (o?.type === 'brush') st.brush = o;
        break;
      }
      case 0x01F0: objects[u16(p)] = null; break;                                          // DeleteObject
      case 0x0214: st.cur = [i16(p + 2), i16(p)]; break;                                   // MoveTo
      case 0x0213: {                                                                        // LineTo
        const to = [i16(p + 2), i16(p)];
        if (!st.pen.none) ops.push({ op: 'line', pts: [st.cur, to], width: st.pen.width, color: st.pen.color });
        st.cur = to; break;
      }
      case 0x0325: { const n = i16(p); if (!st.pen.none) ops.push({ op: 'line', pts: pts(p + 2, n), width: st.pen.width, color: st.pen.color }); break; }
      case 0x0324: { const n = i16(p); ops.push({ op: 'poly', pts: pts(p + 2, n), fill: st.brush.color, stroke: st.pen.none ? null : st.pen.color, width: st.pen.width }); break; }
      case 0x041B: case 0x0418: {                                                           // Rectangle, Ellipse
        const bt = i16(p), r = i16(p + 2), t = i16(p + 4), l = i16(p + 6);
        ops.push({ op: fn === 0x041B ? 'rect' : 'ellipse', x: l, y: t, w: r - l, h: bt - t, fill: st.brush.color, stroke: st.pen.none ? null : st.pen.color, width: st.pen.width });
        break;
      }
      case 0x0521: case 0x0A32: {                                                           // TextOut, ExtTextOut
        let x, y, n, sp;
        if (fn === 0x0521) { n = i16(p); sp = p + 2; y = i16(sp + ((n + 1) & ~1)); x = i16(sp + ((n + 1) & ~1) + 2); }
        else { y = i16(p); x = i16(p + 2); n = i16(p + 4); const opt = u16(p + 6); sp = p + 8 + (opt & 0x0006 ? 8 : 0); }
        if (n <= 0) break;
        const f = st.font ?? { h: -12, weight: 400, italic: false, charset: 0, face: 'Times New Roman' };
        if (st.align & 1) { x = st.cur[0]; y = st.cur[1]; }
        const a = st.align;
        ops.push({
          op: 'text', x, y, text: decodeText(b.subarray(sp, sp + n), f.charset), size: Math.abs(f.h) || 12, weight: f.weight, italic: f.italic,
          face: f.charset === 2 ? 'Times New Roman' : f.face, color: st.color,
          align: { h: (a & TA_CENTER) === TA_CENTER ? 'center' : (a & TA_RIGHT) ? 'right' : 'left', v: (a & TA_BASELINE) === TA_BASELINE ? 'alphabetic' : (a & TA_BOTTOM) ? 'bottom' : 'top' },
        });
        break;
      }
      default: break;
    }
    off += size * 2;
  }
  // система координат: окно (SetWindowOrg/Ext), иначе рамка из заголовка
  if (st.org && st.ext) box = { x: st.org[0], y: st.org[1], w: st.ext[0], h: st.ext[1] };
  if (!box) box = { x: 0, y: 0, w: 1000, h: 1000 };
  return { box, ops };
}

/** Рисует разобранный WMF в прямоугольник (px) на холсте. */
export function paintWmf(ctx, wmf, x0, y0, w, h) {
  const { box, ops } = wmf;
  const sx = w / box.w, sy = h / box.h;
  const X = x => x0 + (x - box.x) * sx, Y = y => y0 + (y - box.y) * sy;
  ctx.save();
  ctx.lineCap = 'round';
  for (const o of ops) {
    if (o.op === 'text') {
      ctx.fillStyle = o.color;
      ctx.font = `${o.italic ? 'italic ' : ''}${o.weight >= 600 ? 'bold ' : ''}${Math.max(1, o.size * Math.abs(sy)).toFixed(2)}px "${o.face}", "Times New Roman", serif`;
      ctx.textAlign = o.align.h;
      ctx.textBaseline = o.align.v;
      ctx.fillText(o.text, X(o.x), Y(o.y));
    } else if (o.op === 'line' || o.op === 'poly') {
      ctx.beginPath();
      o.pts.forEach(([x, y], i) => (i ? ctx.lineTo(X(x), Y(y)) : ctx.moveTo(X(x), Y(y))));
      if (o.op === 'poly') { ctx.closePath(); if (o.fill) { ctx.fillStyle = o.fill; ctx.fill(); } }
      if (o.op === 'line' || o.stroke) { ctx.strokeStyle = o.color ?? o.stroke; ctx.lineWidth = Math.max(1, o.width * Math.abs(sx)); ctx.stroke(); }
    } else {
      ctx.beginPath();
      if (o.op === 'rect') ctx.rect(X(o.x), Y(o.y), o.w * sx, o.h * sy);
      else ctx.ellipse(X(o.x + o.w / 2), Y(o.y + o.h / 2), Math.abs(o.w * sx / 2), Math.abs(o.h * sy / 2), 0, 0, Math.PI * 2);
      if (o.fill) { ctx.fillStyle = o.fill; ctx.fill(); }
      if (o.stroke) { ctx.strokeStyle = o.stroke; ctx.lineWidth = Math.max(1, o.width * Math.abs(sx)); ctx.stroke(); }
    }
  }
  ctx.restore();
}
