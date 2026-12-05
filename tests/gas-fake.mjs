// Имитация Google Apps Script для проверки server/Code.gs на ноутбуке:
// Таблица — массивы в памяти, свойства скрипта — объект, хэш — node:crypto.
import { readFileSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import vm from 'node:vm';

class FakeRange {
  constructor(sheet, row, col, rows, cols) { Object.assign(this, { sheet, row, col, rows, cols }); }
  getValues() {
    const out = [];
    for (let r = 0; r < this.rows; r++) {
      const src = this.sheet.cells[this.row - 1 + r] ?? [];
      out.push(Array.from({ length: this.cols }, (_, c) => src[this.col - 1 + c] ?? ''));
    }
    return out;
  }
  setValues(values) {
    values.forEach((vals, r) => {
      const row = (this.sheet.cells[this.row - 1 + r] ??= []);
      // формат «@»: всё хранится текстом, как в настоящей Таблице
      vals.forEach((v, c) => { row[this.col - 1 + c] = this.sheet.text && v !== '' ? String(v) : v; });
    });
    return this;
  }
  setNumberFormat(f) { if (f === '@') this.sheet.text = true; return this; }
  setFontWeight() { return this; }
}

class FakeSheet {
  constructor(name) { this.name = name; this.cells = []; this.text = false; }
  getRange(row, col, rows = 1, cols = 1) { return new FakeRange(this, row, col, rows, cols); }
  getLastRow() { let n = 0; this.cells.forEach((r, i) => { if (r?.some(v => v !== '' && v !== undefined)) n = i + 1; }); return n; }
  getLastColumn() { return Math.max(0, ...this.cells.map(r => (r ?? []).reduce((a, v, i) => (v !== '' && v !== undefined ? i + 1 : a), 0))); }
  setFrozenRows() {}
}

/** Новый «сервер школы»: { post(body) → ответ, sheets, props }. */
export function fakeSchool({ name = 'Тест мектебі', adminPin = '1234', open = false } = {}) {
  let code = readFileSync(new URL('../server/Code.gs', import.meta.url), 'utf8');
  code = code.replace(/const SCHOOL_NAME = '[^']*';/, `const SCHOOL_NAME = ${JSON.stringify(name)};`)
    .replace(/const ADMIN_PIN = '[^']*';/, `const ADMIN_PIN = ${JSON.stringify(adminPin)};`)
    .replace(/const OPEN_ACCESS = (true|false);/, `const OPEN_ACCESS = ${open};`);
  const sheets = new Map();
  const props = {};
  let clock = 1_000;
  const ctx = {
    console, JSON, Math, String, Number, Object, Array, Error,
    Date: class extends Date { static now() { return (clock += 10); } },
    SpreadsheetApp: (() => {
      const book = () => ({
        getSheetByName: n => sheets.get(n) ?? null,
        insertSheet: n => { const s = new FakeSheet(n); sheets.set(n, s); return s; },
      });
      return { getActiveSpreadsheet: book, openById: book };
    })(),
    PropertiesService: { getScriptProperties: () => ({
      getProperty: k => (k in props ? props[k] : null),
      setProperty: (k, v) => { props[k] = String(v); },
    }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
      computeDigest: (alg, s) => [...createHash('sha256').update(s, 'utf8').digest()].map(b => (b > 127 ? b - 256 : b)),
      getUuid: () => randomUUID(),
    },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: t => ({ text: t, setMimeType() { return this; } }) },
    HtmlService: { createHtmlOutput: h => ({ html: h, setTitle() { return this; } }) },
    ScriptApp: { getService: () => ({ getUrl: () => 'https://script.google.com/macros/s/FAKE/exec' }) },
  };
  vm.createContext(ctx);
  vm.runInContext(code, ctx, { filename: 'Code.gs' });
  vm.runInContext('setup()', ctx);
  return {
    post: body => JSON.parse(vm.runInContext(`doPost(${JSON.stringify({ postData: { contents: JSON.stringify(body) } })}).text`, ctx)),
    get: () => vm.runInContext('doGet().html', ctx),
    sheets, props,
  };
}
