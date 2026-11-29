// Собирает примеры бланков недельного теста: node tools/make-weekly.mjs → out/weekly-*.pdf
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { jsPDF } from 'jspdf';
import { buildWeeklyPdf } from '../src/wk-sheet-pdf.js';
import { SAMPLE_GUM, SAMPLE_EST } from '../tests/wk-samples.mjs';

const root = new URL('..', import.meta.url);
const b64 = async p => (await readFile(new URL(p, root))).toString('base64');
const fonts = { regular: await b64('vendor/fonts/DejaVuSans.ttf'), bold: await b64('vendor/fonts/DejaVuSans-Bold.ttf') };

await mkdir(new URL('out/', root), { recursive: true });
for (const [name, test, students] of [
  ['weekly-gum', SAMPLE_GUM, []],
  ['weekly-est', SAMPLE_EST, []],
  ['weekly-gum-named', SAMPLE_GUM, [{ id: '0412', name: 'Әлібекова Аружан', group: '11 А' }, { id: '0007', name: 'Сейтқали Нұрсұлтан', group: '11 А' }]],
]) {
  const { doc, cut } = buildWeeklyPdf({ jsPDF, fonts, test, students, center: 'Prime Academy' });
  await writeFile(new URL(`out/${name}.pdf`, root), Buffer.from(doc.output('arraybuffer')));
  console.log('Готово:', `out/${name}.pdf`, cut.length ? `обрезаны вопросы ${cut}` : '');
}
