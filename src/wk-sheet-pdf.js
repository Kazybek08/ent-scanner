// PDF бланка недельного теста: вопросы напечатаны на бланке, ответы ученик пишет от руки.
// Пустой бланк (для копирования) или именные бланки на группу: ФИО, группа и ID уже напечатаны и закрашены.
// Работает и в браузере, и в Node (для проверки): jsPDF и шрифты передаются снаружи.

import {
  PAGE, MARKERS, BUBBLE_R, X0, X1, CODE_CELLS, codeBits, versionCells, buildLayout, FOOTER_Y,
} from './wk-template.js';
import { subjectLabel } from './wk-subjects.js';

const NAVY = [30, 58, 138];
const INK = 20, LINE = 70, HINT = 165, SOFT = 200, PANEL = 244;

export const WK_TEXT = {
  title: 'АПТАЛЫҚ ТЕСТ',
  subGum: 'Еженедельный тест · жауап парағы / бланк ответов',
  subEst: 'Еженедельный тест · есептер бланкі / бланк для задач',
  subject: 'Пән / Предмет', week: 'Апта / Неделя', date: 'Күні / Дата', topic: 'Тақырып / Тема:',
  name: 'Оқушының аты-жөні / ФИО ученика', nameShort: 'Аты-жөні / ФИО',
  group: 'Тобы / Группа',
  id: 'ID нөмірі / ID номер',
  hintGum: ['Жауапты тек өз қорабына жазыңыз.', 'Пишите ответ только в своём поле.'],
  hintEst: ['Соңғы жауапты «Жауабы» қорабына.', 'Итоговый ответ — в поле «Ответ».'],
  hintId: ['ID: цифрды жазып, сол жолдан бояңыз.', 'ID: впишите цифру и закрасьте кружок.'],
  tasks: 'Тапсырмалар / Задания',
  estLead: 'Шешуін торлы алаңға жазыңыз, соңғы жауапты «Жауабы» қорабына жеке көрсетіңіз. · Решение пишите в клетках, итоговый ответ — в поле «Жауабы».',
  answer: 'Жауабы / Ответ:',
  solution: 'Шешуі / Решение',
  page: (p, n) => `${p}-бет / ${n}`,
  next: 'Жалғасы келесі бетте → · Продолжение на следующей странице',
};

// Размер шрифта вопроса подбирается, чтобы текст влез в 2 строки (самый длинный — в 3 строки мелко).
const TEXT_FITS = [[8.8, 2, 3.8], [8, 2, 3.5], [7.2, 2, 3.2], [6.6, 3, 2.75]];

/** Как разместить текст вопроса: размер, строки и обрезан ли он. Нужен и для предупреждения в приложении. */
export function fitQuestion(doc, text, width) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  for (const [size, maxLines, lh] of TEXT_FITS) {
    doc.setFontSize(size);
    const lines = doc.splitTextToSize(clean, width);
    if (lines.length <= maxLines) return { size, lh, lines, cut: false };
  }
  const [size, maxLines, lh] = TEXT_FITS.at(-1);
  doc.setFontSize(size);
  const lines = doc.splitTextToSize(clean, width).slice(0, maxLines);
  lines[maxLines - 1] = lines[maxLines - 1].replace(/\s*\S*$/, '') + '…';
  return { size, lh, lines, cut: true };
}

export function newDoc(jsPDF, fonts) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
  doc.addFileToVFS('DejaVuSans.ttf', fonts.regular);
  doc.addFont('DejaVuSans.ttf', 'DejaVu', 'normal');
  doc.addFileToVFS('DejaVuSans-Bold.ttf', fonts.bold);
  doc.addFont('DejaVuSans-Bold.ttf', 'DejaVu', 'bold');
  return doc;
}

/**
 * @param {object} o
 * @param {Function} o.jsPDF
 * @param {{regular,bold}} o.fonts
 * @param {object} o.test        { code, kind, subject, week, date, topic, questions: [{text}] }
 * @param {Array} [o.students]   именные бланки: [{ id, name, group }]; пусто — один чистый бланк
 * @param {object} [o.images]    рисунки вопросов: { [номер]: { data: Uint8Array, format: 'PNG'|'JPEG' } }
 * @param {string} [o.center]    название центра в шапке
 * @param {object} [o.logo]      { data, format, w, h }
 * @returns {{doc, cut: number[]}} cut — номера вопросов, текст которых пришлось обрезать
 */
export function buildWeeklyPdf({ jsPDF, fonts, test, students = [], center = '', logo = null, images = {} }) {
  const doc = newDoc(jsPDF, fonts);
  doc.setProperties({ title: `Апталық тест · ${subjectLabel(test.subject, test.lang)} · ${test.week}` });
  const { pages } = buildLayout(test);
  const people = students.length ? students : [null];
  const cut = new Set();
  let first = true;
  for (const st of people) {
    for (const page of pages) {
      if (!first) doc.addPage();
      first = false;
      drawPage(doc, { layout: page, test, student: st, center, logo, pageNo: page.page, pageCount: pages.length, cut, images });
    }
  }
  return { doc, cut: [...cut].sort((a, b) => a - b) };
}

function drawPage(doc, { layout, test, student, center, logo, pageNo, pageCount, cut, images = {} }) {
  const font = (size, style = 'normal', color = INK) => {
    doc.setFont('DejaVu', style);
    doc.setFontSize(size);
    if (Array.isArray(color)) doc.setTextColor(...color); else doc.setTextColor(color);
  };
  const subj = subjectLabel(test.subject, test.lang);
  const date = test.date ? test.date.split('-').reverse().join('.') : '';

  // угловые метки
  doc.setFillColor(0);
  for (const m of MARKERS) doc.rect(m.x, m.y, m.size, m.size, 'F');

  if (layout.page === 1) {
    // --- Шапка ---
    let tx = X0;
    if (logo?.data) {
      const k = Math.min(13 / logo.w, 13 / logo.h);
      doc.addImage(logo.data, logo.format || 'PNG', X0, 10, logo.w * k, logo.h * k);
      tx = X0 + logo.w * k + 3;
    }
    if (center) { font(7.2, 'bold', NAVY); doc.text(center.toUpperCase(), tx, 13.2, { charSpace: 0.25 }); }
    font(17, 'bold');
    doc.text(WK_TEXT.title, tx, 21);
    font(7.2, 'normal', 90);
    doc.text(layout.kind === 'gum' ? WK_TEXT.subGum : WK_TEXT.subEst, tx, 26);

    // напечатанные поля: предмет, неделя, дата
    const boxes = [[WK_TEXT.subject, 104, 42, subj], [WK_TEXT.week, 150, 18, String(test.week ?? '')], [WK_TEXT.date, 171, 22, date]];
    for (const [label, x, w, value] of boxes) {
      font(6.4, 'bold', 60);
      doc.text(label, x, 12.4);
      doc.setDrawColor(LINE); doc.setLineWidth(0.3);
      doc.roundedRect(x, 14, w, 8, 1.2, 1.2);
      font(9.5, 'bold');
      shrinkTo(doc, value, w - 2.5, 6.5);
      doc.text(fitText(doc, value, w - 2), x + w / 2, 18.2, { align: 'center', baseline: 'middle' });
    }
    if (test.topic) {
      font(7.6, 'bold', 60);
      doc.text(WK_TEXT.topic, X0, 30.6);
      const lw = doc.getTextWidth(WK_TEXT.topic) + 1.5;
      font(7.6, 'normal');
      doc.text(fitText(doc, test.topic, X1 - X0 - lw), X0 + lw, 30.6);
    }
    doc.setDrawColor(...NAVY); doc.setLineWidth(0.6);
    doc.line(X0, 33, X1, 33);

    // --- Блок ученика ---
    const sb = layout.student;
    doc.setFillColor(PANEL);
    doc.roundedRect(sb.box.x, sb.box.y, sb.box.w, sb.box.h, 2, 2, 'F');
    field(doc, font, WK_TEXT.name, sb.name, student?.name);
    field(doc, font, WK_TEXT.group, sb.group, student?.group);
    font(6.3, 'normal', 70);
    const hint = layout.kind === 'gum' ? WK_TEXT.hintGum : WK_TEXT.hintEst;
    [...hint, ...WK_TEXT.hintId].forEach((line, i) => doc.text(line, sb.hint.x, sb.hint.y - 3.4 + i * 2.5));
    drawId(doc, font, sb.id, student?.id);
  } else {
    // --- Компактная шапка 2-й страницы ---
    font(12, 'bold');
    doc.text(WK_TEXT.title, X0, 16);
    font(7, 'normal', 90);
    doc.text(`${WK_TEXT.page(pageNo, pageCount)} · ${subj} · ${test.week ? `№${test.week}` : ''} ${date}`.trim(), X0, 20.6);
    field(doc, font, WK_TEXT.nameShort, layout.student.name, student?.name);
    drawId(doc, font, layout.student.id, student?.id);
    doc.setDrawColor(...NAVY); doc.setLineWidth(0.6);
    doc.line(X0, 38.5, X1, 38.5);
  }

  // --- Заголовок заданий ---
  if (layout.page === 1) {
    const slots = layout.slots;
    const from = slots[0].n, to = Math.min(slots.at(-1).n, test.questions.length);
    if (layout.kind === 'est') {
      font(6.6, 'normal', 60);
      doc.splitTextToSize(WK_TEXT.estLead, X1 - X0).slice(0, 2).forEach((l, i) => doc.text(l, X0, 67.4 + i * 2.7));
    } else {
      font(9, 'bold');
      doc.text(WK_TEXT.tasks + (to > from ? `  ${from}–${to}` : ''), X0, 69.4);
      doc.setDrawColor(SOFT); doc.setLineWidth(0.25);
      doc.line(X0 + doc.getTextWidth(WK_TEXT.tasks + `  ${from}–${to}`) + 3, 68.6, X1, 68.6);
    }
  }

  // --- Вопросы ---
  for (const s of layout.slots) {
    const q = test.questions[s.n - 1];
    if (!q) continue;
    // номер — только контур: залитый квадрат сканер мог бы принять за угловую метку
    doc.setDrawColor(...NAVY); doc.setLineWidth(0.5);
    doc.roundedRect(s.badge.x, s.badge.y, s.badge.size, s.badge.size, 1.4, 1.4, 'S');
    font(s.n >= 10 ? 8.5 : 10, 'bold', NAVY);
    doc.text(String(s.n), s.badge.x + s.badge.size / 2, s.badge.y + s.badge.size / 2 + 0.2, { align: 'center', baseline: 'middle' });
    // текст вопроса
    if (q.text) {
      font(8.8);
      const fit = fitQuestion(doc, q.text, s.text.w);
      if (fit.cut) cut.add(s.n);
      font(fit.size);
      fit.lines.forEach((line, i) => doc.text(line, s.text.x, s.text.y + i * fit.lh));
    }
    // рисунок вопроса (место под него раскладка уже оставила)
    if (s.image) {
      const img = images[s.n];
      if (img?.data) doc.addImage(img.data, img.format || 'PNG', s.image.x, s.image.y, s.image.w, s.image.h, `q${s.n}`, 'FAST');
      else { doc.setDrawColor(SOFT); doc.setLineWidth(0.3); doc.rect(s.image.x, s.image.y, s.image.w, s.image.h); }
    }
    // поле для решения в клетку (ЕСТ)
    if (s.grid) {
      const g = s.grid;
      doc.setDrawColor(232); doc.setLineWidth(0.12);
      for (let x = g.x + 5; x < g.x + g.w - 0.5; x += 5) doc.line(x, g.y, x, g.y + g.h);
      for (let y = g.y + 5; y < g.y + g.h - 0.5; y += 5) doc.line(g.x, y, g.x + g.w, y);
      doc.setDrawColor(LINE); doc.setLineWidth(0.3);
      doc.roundedRect(g.x, g.y, g.w, g.h, 1.2, 1.2);
      font(6, 'normal', 120);
      doc.text(WK_TEXT.solution, g.x + 1.6, g.y + 3);
      font(7.4, 'bold');
      doc.text(WK_TEXT.answer, s.answerLabel.x, s.answerLabel.y, { baseline: 'middle' });
    }
    // поле ответа
    doc.setDrawColor(...NAVY); doc.setLineWidth(s.grid ? 0.55 : 0.4);
    doc.roundedRect(s.answer.x, s.answer.y, s.answer.w, s.answer.h, 1.4, 1.4);
  }

  // --- Низ: подпись, код версии, код теста ---
  font(5.6, 'normal', 120);
  const more = layout.page < pageCount ? ` · ${WK_TEXT.next}` : '';
  doc.text(`${WK_TEXT.page(pageNo, pageCount)} · ${subj} · ${test.week ? `№${test.week}` : ''} · код ${test.code}${more}`, X0, FOOTER_Y);
  doc.setDrawColor(0); doc.setFillColor(0); doc.setLineWidth(0.2);
  for (const c of versionCells(layout.version)) doc.rect(c.x, c.y, c.size, c.size, c.filled ? 'FD' : 'S');
  const bits = codeBits(test.code);
  CODE_CELLS.forEach((c, i) => doc.rect(c.x, c.y, c.size, c.size, bits[i] ? 'FD' : 'S'));
}

function field(doc, font, label, box, value) {
  font(6.6, 'bold', 60);
  doc.text(label, box.x, box.labelY);
  doc.setFillColor(255);
  doc.setDrawColor(LINE); doc.setLineWidth(0.3);
  doc.roundedRect(box.x, box.y, box.w, box.h, 1.2, 1.2, 'FD');
  if (value) {
    font(10, 'bold');
    doc.text(fitText(doc, value, box.w - 4), box.x + 2, box.y + box.h / 2, { baseline: 'middle' });
  }
}

function drawId(doc, font, id, value) {
  font(6.6, 'bold', 60);
  doc.text(WK_TEXT.id, id.x, id.labelY);
  for (const row of id.rows) {
    const digit = value ? Number(value[row.pos]) : null;
    doc.setFillColor(255); doc.setDrawColor(LINE); doc.setLineWidth(0.3);
    doc.roundedRect(row.box.x, row.box.y, row.box.w, row.box.h, 0.6, 0.6, 'FD');
    if (digit !== null) {
      font(8.5, 'bold');
      doc.text(String(digit), row.box.x + row.box.w / 2, row.box.y + row.box.h / 2 + 0.2, { align: 'center', baseline: 'middle' });
    }
    for (const b of row.bubbles) {
      doc.setFillColor(255); doc.setDrawColor(LINE); doc.setLineWidth(0.25);
      if (b.value === digit) { doc.setFillColor(0); doc.setDrawColor(0); doc.circle(b.x, b.y, BUBBLE_R, 'FD'); continue; }
      doc.circle(b.x, b.y, BUBBLE_R, 'FD');
      doc.setFont('DejaVu', 'normal'); doc.setFontSize(5.2); doc.setTextColor(HINT);
      doc.text(String(b.value), b.x, b.y + 0.05, { align: 'center', baseline: 'middle' });
    }
  }
}

function shrinkTo(doc, text, width, min) {
  let size = doc.getFontSize();
  while (size > min && doc.getTextWidth(String(text)) > width) doc.setFontSize(size -= 0.5);
}

function fitText(doc, text, width) {
  let s = String(text);
  if (doc.getTextWidth(s) <= width) return s;
  while (s.length > 1 && doc.getTextWidth(s + '…') > width) s = s.slice(0, -1);
  return s + '…';
}

export { PAGE };
