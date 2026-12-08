import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const serverPath = fileURLToPath(new URL('../server.js', import.meta.url));
let backend; let frontend; let base; const seen = [];

before(async () => {
  backend = http.createServer((req, res) => { seen.push(`${req.method} ${req.url} ${req.headers.authorization ?? ''}`); res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"ok":true}'); });
  await new Promise(done => backend.listen(0, '127.0.0.1', done));
  const port = 40000 + Math.floor(Math.random() * 20000);
  frontend = spawn(process.execPath, [serverPath], { env: { ...process.env, PORT: String(port), BACKEND_URL: `http://127.0.0.1:${backend.address().port}` }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise(done => frontend.stdout.once('data', done));
  base = `http://127.0.0.1:${port}`;
});

after(() => { frontend?.kill(); backend?.close(); });

test('serves both pages and their MVC modules', async () => {
  for (const [path, type] of [['/', 'text/html'], ['/chat', 'text/html'], ['/chat.css', 'text/css'], ['/src/chat.js', 'text/javascript'], ['/src/controllers/editor_controller.js', 'text/javascript']]) {
    const response = await fetch(base + path);
    assert.equal(response.status, 200, path);
    assert.match(response.headers.get('content-type'), new RegExp(type), path);
  }
});

test('refuses to serve files outside public/ and src/', async () => {
  const response = await fetch(`${base}/src/..%2fserver.js`);
  assert.equal(response.status, 403);
});

test('proxies chat API calls to the backend with their auth header', async () => {
  const response = await fetch(`${base}/api/messages?room_id=r1`, { headers: { Authorization: 'Bearer abc' } });
  assert.equal(response.status, 200);
  assert.ok(seen.includes('GET /api/messages?room_id=r1 Bearer abc'));
});
