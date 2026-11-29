// Рисунки вопросов недельного теста (в браузере): описание из Word (src/wk-docx.js) → готовая картинка PNG.
// Картинка хранится в вопросе как { blob, w, h } — размер в мм, каким он будет на бланке.
import { parseWmf, paintWmf } from './wk-wmf.js';

export const IMG_MAX_W = 166;      // ширина поля вопроса на бланке, мм
export const IMG_MAX_H = 90;       // выше — на страницу не поместится 2 вопроса (у задач бланк ужмёт ещё до 75)
const PX_MM = 10;                  // ≈ 254 точки на дюйм: чётко и на бумаге, и на экране
const GAP = 1.5;                   // между несколькими рисунками одного вопроса, мм

const TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp', wmf: 'wmf', emf: 'emf' };
const typeOf = path => TYPES[String(path).split('.').pop().toLowerCase()] ?? 'other';

/** Размер на бланке: как в Word, но не шире поля и не выше IMG_MAX_H. */
export function fitSize(w, h, maxW = IMG_MAX_W, maxH = IMG_MAX_H) {
  if (!(w > 0) || !(h > 0)) return { w: 40, h: 30 };
  const k = Math.min(1, maxW / w, maxH / h);
  return { w: +(w * k).toFixed(2), h: +(h * k).toFixed(2) };
}

async function bitmapOf(bytes, type) {
  return createImageBitmap(new Blob([bytes], { type }));
}

/** Один рисунок или элемент группы в прямоугольник (px). Возвращает false, если нарисовать не удалось. */
async function drawPicture(ctx, path, files, x, y, w, h) {
  const bytes = files[path];
  const type = typeOf(path);
  if (!bytes) return false;
  try {
    if (type === 'wmf') { paintWmf(ctx, parseWmf(bytes), x, y, w, h); return true; }
    if (type === 'emf' || type === 'other') return false;
    const bmp = await bitmapOf(bytes, type);
    ctx.drawImage(bmp, x, y, w, h);
    bmp.close?.();
    return true;
  } catch (e) { console.warn('рисунок', path, e); return false; }
}

function placeholder(ctx, x, y, w, h) {
  ctx.save();
  ctx.strokeStyle = '#94A3B8'; ctx.setLineDash([6, 4]); ctx.lineWidth = 2;
  ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
  ctx.restore();
}

/** Фигура Word: прямоугольник, эллипс, линия, стрелка + надпись. k — px на мм. */
function drawShape(ctx, s, x, y, k) {
  const w = s.w * k, h = s.h * k;
  ctx.save();
  ctx.lineWidth = Math.max(1, s.lineW * k);
  ctx.strokeStyle = '#000';
  if (s.geom === 'line' || s.geom.includes('Connector') || s.geom.endsWith('Arrow') && s.geom !== 'rightArrow') {
    const [x1, x2] = s.flipH ? [x + w, x] : [x, x + w], [y1, y2] = s.flipV ? [y + h, y] : [y, y + h];
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  } else if (s.fill || s.line) {
    ctx.beginPath();
    if (s.geom === 'ellipse') ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    else if (s.geom === 'triangle') { ctx.moveTo(x + w / 2, y); ctx.lineTo(x + w, y + h); ctx.lineTo(x, y + h); ctx.closePath(); }
    else ctx.rect(x, y, w, h);
    if (s.fill) { ctx.fillStyle = `#${s.fill}`; ctx.fill(); }
    if (s.line) ctx.stroke();
  }
  if (s.text) {
    const px = s.text.size * 0.3528 * k;
    ctx.fillStyle = '#000';
    ctx.font = `${px.toFixed(1)}px "Times New Roman", serif`;
    ctx.textBaseline = 'top';
    ctx.textAlign = s.text.align;
    const tx = s.text.align === 'center' ? x + w / 2 : s.text.align === 'right' ? x + w - s.inset.r * k : x + s.inset.l * k;
    s.text.text.split('\n').forEach((line, i) => ctx.fillText(line, tx, y + s.inset.t * k + i * px * 1.15));
  }
  ctx.restore();
}

/** Одно описание (pic / group / unsupported) в прямоугольник. */
async function drawDesc(ctx, d, files, x, y, k) {
  const w = d.w * k, h = d.h * k;
  if (d.type === 'pic') return (await drawPicture(ctx, d.path, files, x, y, w, h)) || (placeholder(ctx, x, y, w, h), false);
  if (d.type === 'group') {
    let ok = true;
    // сначала картинки, потом фигуры и надписи поверх — как в Word
    for (const it of d.items.filter(i => i.kind === 'pic')) ok = (await drawPicture(ctx, it.path, files, x + it.x * k, y + it.y * k, it.w * k, it.h * k)) && ok;
    for (const it of d.items.filter(i => i.kind === 'shape')) drawShape(ctx, it, x + it.x * k, y + it.y * k, k);
    return ok;
  }
  placeholder(ctx, x, y, w, h);
  return false;
}

/**
 * Рисунки одного вопроса (или ответа) → { blob: PNG, w, h, ok }. Несколько рисунков — друг под другом.
 * ok = false, если какой-то рисунок не удалось показать (на его месте пунктирная рамка).
 */
export async function renderMedia(list, files) {
  const items = (list ?? []).filter(d => d && d.w > 0 && d.h > 0);
  if (!items.length) return null;
  const W = Math.max(...items.map(d => d.w));
  const H = items.reduce((a, d) => a + d.h, 0) + GAP * (items.length - 1);
  const size = fitSize(W, H);
  const k = PX_MM * (size.w / W);                    // px на мм размера в Word
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(W * k); canvas.height = Math.ceil(H * k);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  let y = 0, ok = true;
  for (const d of items) { ok = (await drawDesc(ctx, d, files, 0, y * k, k)) && ok; y += d.h + GAP; }
  const blob = await new Promise(r => canvas.toBlob(r, 'image/png'));
  return { blob, w: size.w, h: size.h, ok };
}

/**
 * Картинка, выбранная учителем (фото, скриншот) → { blob, w, h }.
 * Размер на бланке: 150 точек на дюйм, но не больше поля; фото уменьшается и сжимается в JPEG.
 */
export async function imageFromFile(file) {
  const bmp = await createImageBitmap(file);
  const size = fitSize(bmp.width * 25.4 / 150, bmp.height * 25.4 / 150);
  const scale = Math.min(1, (size.w * PX_MM) / bmp.width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close?.();
  const photo = /jpe?g|heic|heif/i.test(file.type);
  const blob = await new Promise(r => canvas.toBlob(r, photo ? 'image/jpeg' : 'image/png', 0.85));
  return { blob, w: size.w, h: size.h };
}

/** Картинка вопроса для jsPDF: байты и формат. */
export async function pdfImage(img) {
  if (!img?.blob) return null;
  return { data: new Uint8Array(await img.blob.arrayBuffer()), format: img.blob.type === 'image/jpeg' ? 'JPEG' : 'PNG', w: img.w, h: img.h };
}
