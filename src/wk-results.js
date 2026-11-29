// Отчёты недельных тестов: результаты одного теста (для учителя) и сводка по школе (для администрации).
import { db } from './db.js';
import { t, getLang } from './i18n.js';
import { $, el, shareOrSave, loadExcelJS, fmtDate } from './util.js';
import { getActiveWeekly, testTitle, openWeekly } from './wk-tests.js';
import { testReport, schoolReport, RISK_PCT, RISK_DROP, byTime } from './wk-scoring.js';
import { buildTestWorkbook, buildSchoolWorkbook, testFileName } from './wk-export.js';
import { subjectLabel } from './wk-subjects.js';

const collator = new Intl.Collator(['kk', 'ru'], { sensitivity: 'base', numeric: true });
const pctClass = p => (p === null || p === undefined ? 'h-none' : p >= 85 ? 'h5' : p >= 65 ? 'h4' : p >= 40 ? 'h3' : 'h2');
const stat = (value, label) => el('div', { class: 'stat' }, el('b', { text: String(value) }), el('span', { text: label }));
const xlsx = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

let resGroup = '';
let resLast = null;

export function initWeeklyResults() {
  $('#wkResGroup').addEventListener('change', e => { resGroup = e.target.value; renderWeeklyResults(); });
  $('#wkResExcel').addEventListener('click', async () => {
    if (!resLast) return;
    const ExcelJS = await loadExcelJS();
    const wb = buildTestWorkbook(ExcelJS, resLast.report, { test: resLast.test, lang: getLang() });
    await shareOrSave(new Blob([await wb.xlsx.writeBuffer()], { type: xlsx }), testFileName(resLast.test, getLang()));
  });
  $('#wkStGroup').addEventListener('change', e => { stFilter.group = e.target.value; renderWeeklyStats(); });
  $('#wkStSubject').addEventListener('change', e => { stFilter.subject = e.target.value; renderWeeklyStats(); });
  $('#wkStPeriod').addEventListener('change', e => { stFilter.period = e.target.value; renderWeeklyStats(); });
  $('#wkStStudent').addEventListener('change', e => { stFilter.student = e.target.value; drawStudent(); });
  $('#wkStExcel').addEventListener('click', async () => {
    if (!stLast) return;
    const ExcelJS = await loadExcelJS();
    const wb = buildSchoolWorkbook(ExcelJS, stLast.school, { lang: getLang(), periodNote: stLast.note });
    await shareOrSave(new Blob([await wb.xlsx.writeBuffer()], { type: xlsx }), `${t('wk.st.file')}.xlsx`);
  });
}

// ---------- Результаты одного теста ----------
let resToken = 0;
export async function renderWeeklyResults() {
  const my = ++resToken;
  const id = await getActiveWeekly();
  const [test, students, sheets] = await Promise.all([id ? db.get('wtests', id) : null, db.all('students'), id ? db.byIndex('wsheets', 'testId', id) : []]);
  if (my !== resToken) return;
  $('#wkResNone').hidden = !!test;
  $('#wkResBody').hidden = !test;
  if (!test) return;
  $('#wkResTitle').textContent = testTitle(test);
  const full = testReport({ test, sheets, students });
  const groups = [...new Set([...full.rows.map(r => r.group), ...(test.groups ?? [])].filter(Boolean))].sort(collator.compare);
  if (resGroup && !groups.includes(resGroup)) resGroup = '';
  const sel = $('#wkResGroup');
  sel.textContent = '';
  sel.append(el('option', { value: '', text: t('res.allGroups') }), ...groups.map(g => el('option', { value: g, text: g, selected: g === resGroup || null })));
  const report = resGroup ? testReport({ test, sheets, students, group: resGroup }) : full;
  resLast = { report, test };
  const s = report.summary;

  $('#wkResEmpty').hidden = report.rows.length > 0;
  $('#wkResContent').hidden = !report.rows.length;
  $('#wkResTodo').hidden = !s.toGrade;
  $('#wkResTodo').textContent = '';
  if (s.toGrade) $('#wkResTodo').append(t('wk.r.todo', { n: s.toGrade }), ' ', el('button', { type: 'button', class: 'btn-link', text: t('wk.grade'), onclick: () => openWeekly(test.id, 'wkgrade') }));

  $('#wkResStats').textContent = '';
  $('#wkResStats').append(
    stat(`${s.complete}/${s.submitted}`, t('wk.r.checked')),
    stat(s.avgScore ?? '—', t('wk.r.avgScore', { n: s.count })),
    stat(s.avgPct !== null ? `${s.avgPct}%` : '—', t('wk.r.avgPct')),
  );
  // распределение оценок
  const dist = $('#wkResGrades');
  dist.textContent = '';
  const total = Math.max(1, s.complete);
  for (const g of [5, 4, 3, 2]) {
    const n = s.gradeDist[g];
    dist.append(el('div', { class: 'gd-row' },
      el('span', { class: 'gd-label', text: t('wk.r.grade', { g }) }),
      el('span', { class: 'bar' }, el('i', { class: `g${g}`, style: `width:${(n / total * 100).toFixed(1)}%` })),
      el('b', { text: String(n) })));
  }
  // вопросы: процент выполнения
  const ql = $('#wkResQuestions');
  ql.textContent = '';
  for (const q of report.questions) {
    ql.append(el('li', { class: 'q-row' },
      el('div', { class: 'q-top' },
        el('span', { class: 'q-n', text: String(q.n) }),
        el('span', { class: 'q-text', text: q.text || t('wk.img.only') }),
        el('b', { class: `q-pct ${pctClass(q.pct)}`, text: q.pct !== null ? `${q.pct}%` : '—' })),
      el('span', { class: 'bar' }, el('i', { class: pctClass(q.pct), style: `width:${q.pct ?? 0}%` })),
      el('div', { class: 'row-sub', text: `${t('wk.key')}: ${q.key || '—'} · ${t('wk.r.qStats', { right: q.right, half: q.half, wrong: q.wrong, empty: q.empty })}${q.todo ? ` · ${t('wk.r.qTodo', { n: q.todo })}` : ''}` }),
    ));
  }
  const hard = report.questions.filter(q => q.pct !== null && q.pct < 50).sort((a, b) => a.pct - b.pct);
  $('#wkResHard').textContent = hard.length ? t('wk.r.hard', { list: hard.map(q => `№${q.n} (${q.pct}%)`).join(', ') }) : '';
  $('#wkResHard').hidden = !hard.length;

  // рейтинг
  const rl = $('#wkResList');
  rl.textContent = '';
  for (const r of report.rows) {
    rl.append(el('li', { class: 'rank-row-wk' },
      el('span', { class: 'rank', text: r.place ?? '·' }),
      el('span', { class: 'row-main' },
        el('span', { class: 'row-title', text: r.name ?? t('wk.unknownStudent', { id: r.studentId }) }),
        el('span', { class: 'row-sub', text: [r.group, r.complete ? '' : r.missingPage ? t('wk.g.noPage') : t('wk.g.left', { n: r.count - r.graded })].filter(Boolean).join(' · ') })),
      el('span', { class: 'wk-score' }, el('b', { text: `${r.score}` }), el('small', { text: `/${r.count}` })),
      r.grade ? el('span', { class: `grade-badge h${r.grade}`, text: String(r.grade) }) : el('span', { class: 'grade-badge h-none', text: '—' }),
    ));
  }
  const miss = $('#wkResMissing');
  miss.hidden = !report.notSubmitted.length;
  miss.textContent = report.notSubmitted.length ? `${t('wk.r.missing', { n: report.notSubmitted.length })}: ${report.notSubmitted.map(x => x.name).join(', ')}` : '';
}

// ---------- Сводка по школе ----------
const stFilter = { group: '', subject: '', period: 'all', student: '' };
let stLast = null;
let stToken = 0;

export async function renderWeeklyStats() {
  const my = ++stToken;
  const [tests, sheets, students] = await Promise.all([db.all('wtests'), db.all('wsheets'), db.all('students')]);
  if (my !== stToken) return;
  const lang = getLang();
  // фильтры
  const groups = [...new Set(students.map(s => s.group).filter(Boolean))].sort(collator.compare);
  const subjects = [...new Set(tests.map(x => x.subject))];
  fillSelect('#wkStGroup', [['', t('res.allGroups')], ...groups.map(g => [g, g])], stFilter.group);
  fillSelect('#wkStSubject', [['', t('wk.st.allSubjects')], ...subjects.map(s => [s, subjectLabel(s, lang)])], stFilter.subject);
  fillSelect('#wkStPeriod', [['all', t('wk.st.all')], ['4', t('wk.st.last', { n: 4 })], ['8', t('wk.st.last', { n: 8 })]], stFilter.period);

  let list = [...tests].sort(byTime);
  if (stFilter.period !== 'all') {
    const weeks = [...new Set(list.map(x => x.week).filter(w => w !== null && w !== undefined))].sort((a, b) => a - b).slice(-+stFilter.period);
    list = list.filter(x => weeks.includes(x.week));
  }
  const school = schoolReport({ tests: list, sheets, students, group: stFilter.group, subject: stFilter.subject });
  const note = [stFilter.group, stFilter.subject && subjectLabel(stFilter.subject, lang), stFilter.period !== 'all' ? t('wk.st.last', { n: stFilter.period }) : ''].filter(Boolean).join(' · ');
  stLast = { school, note };

  $('#wkStEmpty').hidden = school.summary.results > 0;
  $('#wkStContent').hidden = !school.summary.results;
  if (!school.summary.results) return;
  $('#wkStStats').textContent = '';
  $('#wkStStats').append(
    stat(school.summary.tests, t('wk.st.tests')),
    stat(school.summary.students, t('wk.st.students')),
    stat(school.summary.avgPct !== null ? `${school.summary.avgPct}%` : '—', t('wk.r.avgPct')),
  );

  // предметы × недели
  const tm = $('#wkStMatrix');
  tm.textContent = '';
  tm.append(el('tr', {}, el('th', { text: t('wk.st.subject') }), ...school.weeks.map(w => el('th', { text: String(w) })), el('th', { text: t('wk.st.avg') })));
  for (const m of school.matrix) {
    tm.append(el('tr', {},
      el('td', { class: 'subj', text: subjectLabel(m.subject, lang) }),
      ...m.weeks.map(c => el('td', { class: `heat ${pctClass(c.avg)}`, title: c.n ? t('wk.st.cellN', { n: c.n }) : '', text: c.avg ?? '' })),
      el('td', { class: `heat strong ${pctClass(m.total.avg)}`, text: m.total.avg ?? '' })));
  }
  // группы × предметы
  const tg = $('#wkStGroups');
  tg.textContent = '';
  tg.append(el('tr', {}, el('th', { text: t('res.group') }), ...school.subjects.map(s => el('th', { text: subjectLabel(s, lang) })), el('th', { text: t('wk.st.avg') })));
  for (const g of school.groups) {
    tg.append(el('tr', {}, el('td', { class: 'subj', text: g.group }),
      ...g.subjects.map(c => el('td', { class: `heat ${pctClass(c.avg)}`, text: c.avg ?? '' })),
      el('td', { class: `heat strong ${pctClass(g.total.avg)}`, text: g.total.avg ?? '' })));
  }
  // требуют внимания
  $('#wkStRiskLead').textContent = t('wk.st.riskLead', { pct: RISK_PCT, drop: RISK_DROP });
  const rl = $('#wkStRisk');
  rl.textContent = '';
  $('#wkStRiskNone').hidden = school.atRisk.length > 0;
  for (const s of school.atRisk) {
    const why = s.reasons.map(r => (r === 'low' ? t('wk.st.low', { p: s.avg })
      : s.drops.map(d => t('wk.st.drop', { subject: subjectLabel(d.subject, lang), from: d.from, to: d.to })).join(', ')));
    rl.append(el('li', {}, el('button', { type: 'button', class: 'row-item', onclick: () => { stFilter.student = s.studentId; $('#wkStStudent').value = s.studentId; drawStudent(); $('#wkStStudentCard').scrollIntoView({ behavior: 'smooth' }); } },
      el('span', { class: `grade-badge ${pctClass(s.avg)}`, text: s.avg !== null ? `${Math.round(s.avg)}` : '—' }),
      el('span', { class: 'row-main' },
        el('span', { class: 'row-title', text: `${s.name ?? s.studentId}${s.group ? ` · ${s.group}` : ''}` }),
        el('span', { class: 'row-sub', text: why.join(' · ') + (s.weakest ? ` · ${t('wk.st.weakest', { subject: subjectLabel(s.weakest.subject, lang), p: s.weakest.avg })}` : '') })))));
  }
  // ученик
  const opts = [['', t('wk.st.pickStudent')], ...[...school.students].sort((a, b) => collator.compare(a.name ?? '', b.name ?? '')).map(s => [s.studentId, `${s.name ?? s.studentId}${s.group ? ` · ${s.group}` : ''}`])];
  if (stFilter.student && !school.students.some(s => s.studentId === stFilter.student)) stFilter.student = '';
  fillSelect('#wkStStudent', opts, stFilter.student);
  drawStudent();
}

function drawStudent() {
  const box = $('#wkStStudentCard');
  box.textContent = '';
  if (!stLast || !stFilter.student) return;
  const s = stLast.school.students.find(x => x.studentId === stFilter.student);
  if (!s) return;
  const lang = getLang();
  box.append(el('p', { class: 'row-sub', text: t('wk.st.studentLine', { avg: s.avg ?? '—', n: s.tests }) }));
  const ul = el('ul', { class: 'plain-list' });
  for (const r of [...s.results].sort((a, b) => byTime(b.test, a.test))) {
    ul.append(el('li', { class: 'q-row' },
      el('div', { class: 'q-top' },
        el('span', { class: 'q-text', text: `${subjectLabel(r.test.subject, lang)} · ${t('wk.weekN', { n: r.test.week ?? '—' })} · ${fmtDate(r.test.date)}` }),
        el('b', { class: `q-pct ${pctClass(r.pct)}`, text: `${r.pct}%` })),
      el('span', { class: 'bar' }, el('i', { class: pctClass(r.pct), style: `width:${r.pct}%` }))));
  }
  box.append(ul);
}

function fillSelect(id, options, value) {
  const sel = $(id);
  sel.textContent = '';
  for (const [v, label] of options) sel.append(el('option', { value: v, text: label, selected: v === value || null }));
}
