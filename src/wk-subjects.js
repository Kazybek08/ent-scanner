// Предметы недельного теста и вид бланка по умолчанию:
// gum — ауызша (гуманитарные): короткий письменный ответ; est — есеп (естественные): решение + ответ.
export const WK_SUBJECTS = [
  { code: 'kazHistory',   kind: 'gum', kk: 'Қазақстан тарихы',          ru: 'История Казахстана' },
  { code: 'worldHistory', kind: 'gum', kk: 'Дүниежүзі тарихы',          ru: 'Всемирная история' },
  { code: 'law',          kind: 'gum', kk: 'Адам. Қоғам. Құқық',        ru: 'Человек. Общество. Право' },
  { code: 'geography',    kind: 'gum', kk: 'География',                 ru: 'География' },
  { code: 'biology',      kind: 'gum', kk: 'Биология',                  ru: 'Биология' },
  { code: 'kazLang',      kind: 'gum', kk: 'Қазақ тілі',                ru: 'Казахский язык' },
  { code: 'kazLit',       kind: 'gum', kk: 'Қазақ әдебиеті',            ru: 'Казахская литература' },
  { code: 'rusLang',      kind: 'gum', kk: 'Орыс тілі',                 ru: 'Русский язык' },
  { code: 'rusLit',       kind: 'gum', kk: 'Орыс әдебиеті',             ru: 'Русская литература' },
  { code: 'foreignLang',  kind: 'gum', kk: 'Ағылшын тілі',              ru: 'Английский язык' },
  { code: 'reading',      kind: 'gum', kk: 'Оқу сауаттылығы',           ru: 'Грамотность чтения' },
  { code: 'math',         kind: 'est', kk: 'Математика',                ru: 'Математика' },
  { code: 'mathLit',      kind: 'est', kk: 'Математикалық сауаттылық',  ru: 'Математическая грамотность' },
  { code: 'physics',      kind: 'est', kk: 'Физика',                    ru: 'Физика' },
  { code: 'chemistry',    kind: 'est', kk: 'Химия',                     ru: 'Химия' },
  { code: 'informatics',  kind: 'est', kk: 'Информатика',               ru: 'Информатика' },
];

/** Название предмета на языке lang; свой предмет (не из списка) хранится прямо названием. */
export function subjectLabel(code, lang = 'kk') {
  const s = WK_SUBJECTS.find(x => x.code === code);
  return s ? s[lang] ?? s.kk : String(code ?? '');
}

export const defaultKind = code => WK_SUBJECTS.find(x => x.code === code)?.kind ?? 'gum';
