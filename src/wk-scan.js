// Сканирование недельного теста: фото или PDF → находим бланк, код теста, ID ученика →
// вырезаем каждое поле ответа (и решение у ЕСТ) и сохраняем. Совсем пустые поля сразу получают 0.
import { recognizeWeeklyMany } from './wk-omr.js';
import { buildLayout, versionInfo } from './wk-template.js';
import { imageFileToCanvas, pdfFileToCanvases, canvasToImageData, compressCanvas, downscaleCanvas } from './image-input.js';
import { cropSheet } from './crop.js';
import { t } from './i18n.js';
import { db, uid } from './db.js';
import { $, el, confirmAsk } from './util.js';
import { getActiveWeekly, testTitle } from './wk-tests.js';
import { collectWork } from './wk-scoring.js';
import { openForm } from './form.js';

const HI_RES = 2600;          // для вырезок почерка нужно больше точек, чем для кружков
let busy = false;
let urls = [];

export function initWeeklyScan() {
  $('#wkScanCamera').addEventListener('change', e => takeFiles(e.target));
  $('#wkScanFiles').addEventListener('change', e => takeFiles(e.target));
}

async function takeFiles(input) {
  const files = [...input.files];
  input.value = '';
  if (!files.length || busy) return;
  const activeId = await getActiveWeekly();
  if (!activeId) return;
  busy = true;
  const notes = [];
  let done = 0;
  setStatus('');
  try {
    for (const file of files) {
      try {
        if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
          for await (const p of pdfFileToCanvases(file, HI_RES)) {
            notes.push(await handle(activeId, p.canvas, `${file.name} · ${p.page}/${p.pages}`));
            setStatus(t('scan.progress', { done: ++done }));
          }
        } else {
          notes.push(await handle(activeId, await imageFileToCanvas(file, HI_RES), file.name));
          setStatus(t('scan.progress', { done: ++done }));
        }
      } catch (e) {
        console.error(e);
        setStatus(t('scan.err.file', { error: e.message || String(e) }), true);
      }
    }
    const other = notes.filter(Boolean);
    if (done) setStatus([t('scan.saved', { n: done }), ...new Set(other)].join(' '), other.length > 0);
  } finally {
    busy = false;
  }
}

const toJpeg = (canvas, q = 0.72) => new Promise(r => canvas.toBlob(r, 'image/jpeg', q));

async function handle(activeId, big, label) {
  const small = downscaleCanvas(big);
  const scale = big.width / small.width;
  const tests = await db.all('wtests');
  const active = tests.find(x => x.id === activeId);
  // где поля ответов на гибком бланке — по раскладке того теста, чей код напечатан на листе
  const layoutFor = (code, version) => {
    const tt = code !== null ? tests.find(x => x.code === code) : active;
    if (!tt) return { error: 'unknownTest' };
    if (tt.kind !== versionInfo(version)?.kind) return { error: 'kind' };
    return buildLayout(tt).pages.find(p => p.version === version) ?? { error: 'pageMissing' };
  };
  // на фото может быть несколько бланков (печать «2 страницы на листе») — каждый сохраняется отдельным листом
  const found = recognizeWeeklyMany(canvasToImageData(small), { layoutFor });
  const data = found.some(r => r.ok) ? canvasToImageData(big) : null;
  let note = null;
  for (const [i, res] of found.entries()) {
    const n = await savePage(res, { tests, active, activeId, big, data, scale, label: found.length > 1 ? `${label} · ${i + 1}/${found.length}` : label, whole: found.length === 1 });
    note ??= n;
  }
  await renderWeeklyScan();
  await new Promise(r => setTimeout(r, 0));
  return note;
}

/** Один распознанный бланк → запись в базе: вырезки ответов, пустые поля, перенос оценок при повторном скане. */
async function savePage(res, { tests, active, activeId, big, data, scale, label, whole }) {
  let test = active, note = null;
  const flags = [...(res.flags ?? [])];
  let error = res.ok ? null : res.error;
  if (res.ok) {
    if (res.code !== null) {
      const byCode = tests.find(x => x.code === res.code);
      if (!byCode) error = 'unknownTest';
      else if (byCode.id !== activeId) { test = byCode; note = t('wk.scan.otherTest', { name: testTitle(byCode) }); }
    }
    if (!error && test.kind !== res.kind) error = 'kind';
  }

  const rec = {
    id: uid(), testId: test.id, createdAt: Date.now(), label,
    ok: res.ok && !error, error, version: res.version ?? null, page: res.page ?? null, code: res.code ?? null, onSheet: !whole,
    studentId: res.studentId ?? null, studentIdRaw: res.studentIdRaw ?? null,
    ns: (res.ns ?? []).filter(n => n <= test.questions.length),          // какие вопросы на этой странице
    flags, warnings: res.warnings ?? [], ink: res.ink ?? {}, auto: {}, grades: {}, crops: {}, solutions: {},
    ms: res.ms,
  };
  if (rec.ok) {
    for (const s of res.slots) {
      if (s.n > test.questions.length) continue;
      // только написанное: от начала поля до правого края надписи (+ запас), но не уже 70 мм —
      // так на телефоне короткий ответ показывается крупно
      const right = res.inkRight[s.n];
      const box = right === null ? s.crop : { ...s.crop, x1: Math.min(s.crop.x1, Math.max(s.answer.x + 70, right + 8)) };
      rec.crops[s.n] = await toJpeg(cropSheet(data, res.H, scale, box, 8));
      if (s.solutionCrop) rec.solutions[s.n] = await toJpeg(cropSheet(data, res.H, scale, s.solutionCrop, 5), 0.6);
      if (res.empty.includes(s.n)) rec.auto[s.n] = 'empty';
    }
    // повторный скан той же страницы того же ученика (например, первое фото было размытым):
    // оценки учителя переносятся, чтобы не проверять заново
    if (rec.studentId) {
      const prev = (await db.byIndex('wsheets', 'testId', test.id))
        .filter(x => x.ok && x.studentId === rec.studentId && x.page === rec.page && x.version === rec.version)
        .sort((a, b) => b.createdAt - a.createdAt)[0];
      if (prev?.grades) rec.grades = { ...prev.grades };
    }
  }
  rec.thumb = (await compressCanvas(whole || !res.corners ? big : pageArea(big, res.corners, scale), 1000, 0.6)).blob;
  await db.put('wsheets', rec);
  return note;
}

/** Часть фото с одним бланком (для превью, когда на фото их несколько). */
function pageArea(big, corners, scale) {
  const xs = corners.map(p => p[0] * scale), ys = corners.map(p => p[1] * scale);
  const pad = 0.04 * (Math.max(...xs) - Math.min(...xs));
  const x0 = Math.max(0, Math.min(...xs) - pad), y0 = Math.max(0, Math.min(...ys) - pad);
  const x1 = Math.min(big.width, Math.max(...xs) + pad), y1 = Math.min(big.height, Math.max(...ys) + pad);
  const c = document.createElement('canvas');
  c.width = Math.round(x1 - x0); c.height = Math.round(y1 - y0);
  c.getContext('2d').drawImage(big, x0, y0, c.width, c.height, 0, 0, c.width, c.height);
  return c;
}

function setStatus(text, warn = false) {
  const s = $('#wkScanStatus');
  s.textContent = text;
  s.classList.toggle('error', warn);
}

// ---------- Список отсканированных листов ----------
const ERR = { markers: 'scan.err.markers', orientation: 'scan.err.orientation', version: 'wk.err.version', unknownTest: 'wk.err.unknownTest', kind: 'wk.err.kind', pageMissing: 'wk.err.pageMissing' };

let token = 0;
export async function renderWeeklyScan() {
  const my = ++token;
  const id = await getActiveWeekly();
  const [test, students, sheets] = await Promise.all([id ? db.get('wtests', id) : null, db.all('students'), id ? db.byIndex('wsheets', 'testId', id) : []]);
  if (my !== token) return;
  $('#wkScanNone').hidden = !!test;
  $('#wkScanBody').hidden = !test;
  urls.forEach(u => URL.revokeObjectURL(u));
  urls = [];
  if (!test) return;
  $('#wkScanTitle').textContent = testTitle(test);
  $('#wkScanLead').textContent = test.kind === 'est' && test.questions.length > 4 ? t('wk.scan.leadEst') : t('wk.scan.lead');
  const byId = new Map(students.map(s => [s.id, s]));
  const works = collectWork(test, sheets);
  const latest = new Set([...works.values()].flatMap(w => Object.values(w.pages).map(s => s.id)));
  sheets.sort((a, b) => b.createdAt - a.createdAt);

  const list = $('#wkScanList');
  list.textContent = '';
  let ok = 0, fix = 0;
  for (const s of sheets) {
    const st = s.studentId ? byId.get(s.studentId) : null;
    let state = 'ok', title, sub = [];
    if (!s.ok) { state = 'fail'; title = t(ERR[s.error] ?? 'scan.fail'); }
    else if (!s.studentId) { state = 'check'; title = t('wk.scan.noId', { raw: s.studentIdRaw ?? '????' }); }
    else if (!st) { state = 'check'; title = t('wk.scan.unknownId', { id: s.studentId }); }
    else title = `${st.name} · ${st.group || ''}`.replace(/ · $/, '');
    if (s.ok) {
      if (test.kind === 'est') sub.push(t('wk.page', { n: s.page }));
      const empty = Object.keys(s.auto ?? {}).length;
      if (empty) sub.push(t('wk.scan.empty', { n: empty }));
      if (s.flags?.some(f => f.kind === 'code')) sub.push(t('wk.scan.codeUnread'));
      if (s.studentId && !latest.has(s.id)) { sub.push(t('wk.scan.replaced')); state = 'check'; }
      if (s.warnings?.includes('small')) sub.push(t('scan.warn.small'));
    }
    sub.push(s.label);
    if (state === 'ok') ok++; else fix++;
    const thumbUrl = s.thumb ? URL.createObjectURL(s.thumb) : null;
    if (thumbUrl) urls.push(thumbUrl);
    const canAssign = s.ok && (!s.studentId || !st);
    list.append(el('li', { class: 'result-row' },
      el('button', { type: 'button', class: `result result-${state}`, onclick: canAssign ? () => assignStudent(s, students) : null, disabled: !canAssign || null },
        thumbUrl ? el('img', { src: thumbUrl, alt: '' }) : null,
        el('span', { class: 'result-body' },
          el('span', { class: 'result-title', text: title }),
          el('span', { class: 'result-sub', text: sub.join(' · ') }),
          canAssign ? el('span', { class: 'result-sub link-text', text: t('wk.scan.assign') }) : null)),
      el('button', { type: 'button', class: 'result-del', 'aria-label': t('scan.delete'), onclick: async () => {
        if (!confirmAsk(t('wk.scan.deleteAsk'))) return;
        await db.del('wsheets', s.id); renderWeeklyScan();
      } }, svgTrash()),
    ));
  }
  $('#wkScanSummary').hidden = !sheets.length;
  $('#wkScanSummary').textContent = t('wk.scan.summary', { total: sheets.length, ok, fix });
}

function svgTrash() {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.innerHTML = '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>';
  return s;
}

function assignStudent(sheet, students) {
  const active = students.filter(s => s.status !== 'left');
  const options = active.map(s => `${s.id} · ${s.name}${s.group ? ` · ${s.group}` : ''}`);
  openForm({
    title: t('wk.scan.assignTitle'),
    message: t('wk.scan.assignLead', { raw: sheet.studentIdRaw ?? '????' }),
    fields: [{ name: 'who', label: t('wk.scan.who'), list: options, autocomplete: 'off' }],
    submit: t('form.save'),
    onSubmit: async v => {
      const m = v.who.trim().match(/^(\d{4})\b/) ?? v.who.trim().match(/^(\d{1,4})$/);
      let id = m ? m[1].padStart(4, '0') : null;
      if (!id) {
        const byName = active.filter(s => s.name.toLowerCase().includes(v.who.trim().toLowerCase()));
        if (byName.length === 1) id = byName[0].id;
      }
      if (!id || !students.some(s => s.id === id)) return t('wk.scan.whoNotFound');
      await db.put('wsheets', { ...sheet, studentId: id, manualId: true });
      renderWeeklyScan();
      return null;
    },
  });
}
