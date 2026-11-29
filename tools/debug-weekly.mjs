// Отладка распознавания недельного бланка на фото: node tools/debug-weekly.mjs фото.jpg [фото2.jpg ...]
// Фото переводится в оттенки серого через Python (Pillow), как в браузере — уменьшение до 1600 по длинной стороне.
import { execFileSync } from 'node:child_process';
import { recognizeWeekly } from '../src/wk-omr.js';
import { __debug } from '../src/omr.js';

const PY = `
import sys
from PIL import Image
im = Image.open(sys.argv[1]).convert('L')
k = min(1, 1600 / max(im.size))
im = im.resize((round(im.width * k), round(im.height * k)), Image.BILINEAR)
sys.stdout.buffer.write(im.width.to_bytes(4, 'little') + im.height.to_bytes(4, 'little') + im.tobytes())
`;

for (const file of process.argv.slice(2)) {
  const buf = execFileSync('python', ['-I', '-c', PY, file], { maxBuffer: 64 << 20 });
  const width = buf.readUInt32LE(0), height = buf.readUInt32LE(4);
  const img = { width, height, gray: new Uint8Array(buf.subarray(8)) };
  const r = recognizeWeekly(img);
  const { H, marks, ...rest } = r;
  console.log(file, JSON.stringify(rest));
  if (!r.ok) {
    const d = __debug(img);
    console.log('  кандидатов меток:', d.cands.length, d.cands.slice(0, 12).map(c => `${Math.round(c.x)},${Math.round(c.y)}:${Math.round(c.side)}`).join(' '));
    const why = {};
    for (const c of d.comps) if (c.area > 40) why[c.why] = (why[c.why] ?? 0) + 1;
    console.log('  отсев:', JSON.stringify(why), 'углы:', d.corners ? d.corners.q.map(p => `${Math.round(p.x)},${Math.round(p.y)}`).join(' ') : null);
  }
}
