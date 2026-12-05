// Простой локальный сервер для проверки на ноутбуке: npm run serve → http://localhost:8080
import { createServer } from 'node:http';
import { readFile, stat, writeFile, mkdir } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const port = Number(process.env.PORT) || 8080;
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.pdf': 'application/pdf',
  '.ttf': 'font/ttf', '.md': 'text/markdown; charset=utf-8',
};

createServer(async (req, res) => {
  // для отладки: страница может сохранить файл в out/debug/ (папка не попадает в git), например вырезку или PDF
  if (req.method === 'POST' && req.url.startsWith('/__debug/')) {
    const name = decodeURIComponent(req.url.slice('/__debug/'.length)).replace(/[^\w.-]+/g, '_');
    const chunks = [];
    for await (const c of req) chunks.push(c);
    await mkdir(join(root, 'out', 'debug'), { recursive: true });
    await writeFile(join(root, 'out', 'debug', name), Buffer.concat(chunks));
    res.writeHead(204); res.end();
    return;
  }
  try {
    let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (path.endsWith('/')) path += 'index.html';
    const file = normalize(join(root, path));
    if (!file.startsWith(root)) throw new Error('outside');
    if (!(await stat(file)).isFile()) throw new Error('not file');
    // отладка: файлы из out/debug можно забрать с другой страницы (например, текст скрипта для редактора Google)
    const cors = path.startsWith('/out/debug/') ? { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Private-Network': 'true' } : {};
    res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store', ...cors });
    res.end(await readFile(file));
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  }
}).listen(port, () => console.log(`http://localhost:${port}`));
