// Тестовая «школа» на ноутбуке: тот же server/Code.gs, но Google Таблица — в памяти.
// node tools/fake-school.mjs → http://localhost:8090/ (ссылка школы для проверки: …/?school=http://localhost:8090/)
// PIN завуча: 1234. Данные живут, пока запущен процесс.
import { createServer } from 'node:http';
import { fakeSchool } from '../tests/gas-fake.mjs';

const port = Number(process.env.PORT) || 8090;
// OPEN=1 — открытый режим (как у Prime Academy): без ролей и PIN
const school = fakeSchool({ name: process.env.SCHOOL_NAME || 'Тест мектебі', adminPin: process.env.ADMIN_PIN || '1234', open: process.env.OPEN === '1' });

createServer(async (req, res) => {
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type' };
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); res.end(); return; }
  if (req.method === 'GET') { res.writeHead(200, { ...cors, 'Content-Type': 'text/html; charset=utf-8' }); res.end(school.get()); return; }
  const chunks = [];
  for await (const c of req) chunks.push(c);
  let out;
  try { out = school.post(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
  catch (e) { out = { ok: false, error: String(e.message || e) }; }
  res.writeHead(200, { ...cors, 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(out));
}).listen(port, () => console.log(`Тестовая школа: http://localhost:${port}/ (PIN завуча ${process.env.ADMIN_PIN || '1234'})`));
