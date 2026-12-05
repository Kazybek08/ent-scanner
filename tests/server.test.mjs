import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeSchool } from './gas-fake.mjs';

const admin = { user: 'admin', pin: '1234' };

function setupSchool() {
  const s = fakeSchool();
  const push = (auth, records) => s.post({ action: 'push', auth, records });
  push(admin, [
    { collection: 'curators', id: 'c1', data: { name: 'Айгүл', groups: ['11 А'], pin: '1111' } },
    { collection: 'curators', id: 'c2', data: { name: 'Бауыржан', groups: ['11 Ә'], pin: '2222' } },
    { collection: 'students', id: '0001', data: { id: '0001', name: 'Әлия', group: '11 А' } },
    { collection: 'students', id: '0002', data: { id: '0002', name: 'Бекзат', group: '11 Ә' } },
    { collection: 'tests', id: 't1', data: { name: 'Сынақ', keys: {} } },
    { collection: 'wtests', id: 'w1', data: { code: 1, groups: ['11 Ә'], questions: [] } },
    { collection: 'wtests', id: 'w2', data: { code: 2, groups: [], questions: [{ text: 'Q', image: { file: 'f1', w: 10, h: 5 } }] } },
    { collection: 'files', id: 'f1', data: { type: 'image/png', b64: 'AAAA' } },
  ]);
  return { s, push, c1: { user: 'c1', pin: '1111' }, c2: { user: 'c2', pin: '2222' } };
}

test('без PIN — только название школы и список кураторов (без отпечатков PIN)', () => {
  const { s } = setupSchool();
  const h = s.post({ action: 'hello' });
  assert.equal(h.school.name, 'Тест мектебі');
  assert.deepEqual(h.curators, [{ id: 'c1', name: 'Айгүл' }, { id: 'c2', name: 'Бауыржан' }]);
  assert.ok(!JSON.stringify(h).includes('pinHash'));
  assert.match(s.get(), /\?school=https%3A%2F%2Fscript\.google\.com/);
});

test('вход: верный PIN — роль и классы, неверный — отказ', () => {
  const { s, c1 } = setupSchool();
  assert.deepEqual(s.post({ action: 'login', auth: c1 }).user, { id: 'c1', role: 'curator', name: 'Айгүл', groups: ['11 А'] });
  assert.equal(s.post({ action: 'login', auth: admin }).user.role, 'admin');
  assert.equal(s.post({ action: 'login', auth: { user: 'c1', pin: '9999' } }).error, 'auth');
  assert.equal(s.post({ action: 'pull', auth: { user: 'admin', pin: '0000' } }).error, 'auth');
});

test('куратор видит только свои классы; тест завуча — если он для его класса или для всех', () => {
  const { s, c1, push } = setupSchool();
  push(c1, [{ collection: 'wsheets', id: 's1', data: { testId: 'w2', studentId: '0001', grades: { 1: 1 } } }]);
  push(admin, [{ collection: 'wsheets', id: 's2', data: { testId: 'w2', studentId: '0002', grades: { 1: 0 } } }]);
  const p = s.post({ action: 'pull', auth: c1, since: 0 });
  const ids = c => p.data[c].map(r => r.id).sort();
  assert.deepEqual(ids('students'), ['0001']);
  assert.deepEqual(ids('wtests'), ['w2']);                 // w1 — для 11 Ә
  assert.deepEqual(ids('wsheets'), ['s1']);
  assert.deepEqual(ids('curators'), ['c1']);
  assert.deepEqual(ids('files'), ['f1']);                  // рисунок видимого теста
  assert.ok(!JSON.stringify(p.data.curators).includes('pinHash'));
  const a = s.post({ action: 'pull', auth: admin, since: 0 });
  assert.deepEqual(a.data.wsheets.map(r => r.id).sort(), ['s1', 's2']);
  assert.equal(a.data.wsheets.find(r => r.id === 's1').by, 'c1');   // завуч видит, кто проверил
});

test('куратор не может менять чужие классы, пробники и кураторов; свой тест — только он сам', () => {
  const { s, c1, c2, push } = setupSchool();
  const r = push(c1, [
    { collection: 'students', id: '0002', data: { id: '0002', name: 'Бекзат!', group: '11 Ә' } },
    { collection: 'students', id: '0003', data: { id: '0003', name: 'Жаңа', group: '11 А' } },
    { collection: 'tests', id: 't1', data: { name: 'хак' } },
    { collection: 'curators', id: 'c1', data: { name: 'Айгүл', groups: ['11 А', '11 Ә'] } },
    { collection: 'wtests', id: 'w3', data: { code: 3, groups: ['11 А'], questions: [] } },
    { collection: 'wtests', id: 'w4', data: { code: 4, groups: ['11 Ә'], questions: [] } },
    { collection: 'wsheets', id: 's9', data: { studentId: '0002', grades: {} } },
  ]);
  assert.deepEqual(r.accepted.map(x => x.id), ['0003', 'w3']);
  assert.deepEqual(r.rejected.map(x => `${x.id}:${x.reason}`).sort(), ['0002:group', 'c1:role', 's9:group', 't1:role', 'w4:group']);
  const w3 = s.post({ action: 'pull', auth: admin, since: 0 }).data.wtests.find(x => x.id === 'w3');
  assert.equal(w3.data.owner, 'c1');
  // другой куратор свой тест не видит и не может переписать
  assert.ok(!s.post({ action: 'pull', auth: c2, since: 0 }).data.wtests.some(x => x.id === 'w3'));
  assert.equal(push(c2, [{ collection: 'wtests', id: 'w3', data: { code: 3, groups: [] } }]).rejected[0].reason, 'owner');
  // завуч может всё, владелец теста при этом не меняется
  push(admin, [{ collection: 'wtests', id: 'w3', data: { code: 3, groups: ['11 А'], questions: [{ text: 'исправлено' }] } }]);
  assert.equal(s.post({ action: 'pull', auth: c1, since: 0 }).data.wtests.find(x => x.id === 'w3').data.owner, 'c1');
});

test('обновления «с момента»: приходят только изменения и удаления', () => {
  const { s, c1, push } = setupSchool();
  const first = s.post({ action: 'pull', auth: c1, since: 0 });
  push(admin, [{ collection: 'students', id: '0001', deleted: true }, { collection: 'students', id: '0004', data: { id: '0004', name: 'Ж', group: '11 А' } }]);
  const next = s.post({ action: 'pull', auth: c1, since: first.now });
  assert.deepEqual(next.data.students.map(r => [r.id, r.deleted]), [['0001', true], ['0004', false]]);
  assert.deepEqual(next.data.tests, []);
});

test('ID учеников и коды тестов выдаёт сервер — без повторов; длинные записи режутся по ячейкам', () => {
  const { s, c1, push } = setupSchool();
  assert.deepEqual(s.post({ action: 'issueIds', auth: c1, count: 2 }).ids, ['0003', '0004']);
  assert.deepEqual(s.post({ action: 'issueIds', auth: admin, count: 1 }).ids, ['0005']);
  assert.equal(s.post({ action: 'issueCode', auth: admin }).code, 3);
  const big = 'x'.repeat(120000);
  push(admin, [{ collection: 'tests', id: 'big', data: { note: big } }]);
  const back = s.post({ action: 'pull', auth: admin, since: 0 }).data.tests.find(r => r.id === 'big');
  assert.equal(back.data.note.length, 120000);
  const sheet = [...s.sheets.values()].find(x => x.name.includes('Пробники'));
  assert.equal(sheet.cells.find(r => r[0] === 'big').length, 4 + 3);
  // ID остаётся текстом «0001», а не числом 1
  assert.equal([...s.sheets.values()].find(x => x.name.includes('Ученики')).cells[1][0], '0001');
});

test('PIN: куратор меняет свой, завуч — любой; слабый PIN не принимается', () => {
  const { s, c1 } = setupSchool();
  assert.equal(s.post({ action: 'setPin', auth: c1, pin: '5555' }).ok, true);
  assert.equal(s.post({ action: 'login', auth: { user: 'c1', pin: '5555' } }).ok, true);
  assert.equal(s.post({ action: 'setPin', auth: { user: 'c1', pin: '5555' }, target: 'c2', pin: '7777' }).error, 'forbidden');
  assert.equal(s.post({ action: 'setPin', auth: admin, target: 'c2', pin: '7777' }).ok, true);
  assert.equal(s.post({ action: 'setPin', auth: admin, pin: '12' }).error, 'pin');
  assert.equal(s.post({ action: 'setPin', auth: admin, target: 'admin', pin: '4321' }).ok, true);
  assert.equal(s.post({ action: 'login', auth: { user: 'admin', pin: '4321' } }).ok, true);
});

test('открытый режим (свой центр): без PIN, все телефоны равны и видят всё; PIN сменить нельзя', () => {
  const s = fakeSchool({ name: 'Prime Academy', open: true });
  const a = { user: 'dA', name: 'iPhone A' }, b = { user: 'dB', name: 'iPhone B' };
  const h = s.post({ action: 'hello' });
  assert.equal(h.open, true);
  assert.deepEqual(h.curators, []);
  assert.equal(s.post({ action: 'pull', since: 0 }).error, 'auth');            // без «имени телефона» — нельзя
  const push = s.post({ action: 'push', auth: a, records: [
    { collection: 'students', id: '0001', data: { id: '0001', name: 'Әлия', group: '11 А' } },
    { collection: 'tests', id: 't1', data: { name: 'Сынақ', keys: {} } },
    { collection: 'wtests', id: 'w1', data: { code: 1, groups: ['11 А'], questions: [] } },
    { collection: 'wsheets', id: 's1', data: { testId: 'w1', studentId: '0001', grades: { 1: 1 } } },
  ] });
  assert.deepEqual(push.rejected, []);
  const fromB = s.post({ action: 'pull', since: 0, auth: b });
  assert.deepEqual(['students', 'tests', 'wtests', 'wsheets'].map(c => fromB.data[c].length), [1, 1, 1, 1]);
  assert.equal(fromB.user.open, true);
  assert.equal(fromB.data.wsheets[0].by, 'dA');                                  // видно, какой телефон
  // второй телефон ставит оценку — первый её получает
  s.post({ action: 'push', auth: b, records: [{ collection: 'wsheets', id: 's1', data: { testId: 'w1', studentId: '0001', grades: { 1: 0.5 } } }] });
  const back = s.post({ action: 'pull', since: push.now, auth: a });
  assert.equal(back.data.wsheets[0].data.grades[1], 0.5);
  // ID учеников на разных телефонах не повторяются
  const ids = [...s.post({ action: 'issueIds', count: 2, auth: a }).ids, ...s.post({ action: 'issueIds', count: 2, auth: b }).ids];
  assert.deepEqual(ids, ['0002', '0003', '0004', '0005']);
  assert.equal(s.post({ action: 'setPin', pin: '9999', auth: a }).error, 'open');
});
