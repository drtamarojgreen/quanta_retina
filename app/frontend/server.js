import http from 'node:http';
import { request as proxyRequest } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const publicRoot = resolve(fileURLToPath(new URL('./public/', import.meta.url)));
const srcRoot = resolve(fileURLToPath(new URL('./src/', import.meta.url)));
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json' };
// Defaults live in config/server.json; PORT and BACKEND_URL override them.
const config = JSON.parse(await readFile(new URL('./config/server.json', import.meta.url), 'utf8'));
const port = Number(process.env.PORT || config.port);
const backendUrl = process.env.BACKEND_URL || config.backendUrl;
const proxiedPaths = new Set(['/graphql', '/session', '/users']);
const pageAliases = { '/': 'index.html', '/chat': 'chat.html' };

// Requests under /src/ are served from the MVC sources; everything else from public/.
function staticTarget(pathname) {
  if (pathname.startsWith('/src/')) return [srcRoot, resolve(srcRoot, pathname.slice('/src/'.length))];
  return [publicRoot, resolve(publicRoot, pageAliases[pathname] ?? pathname.slice(1))];
}

http.createServer(async (req, res) => {
  let pathname;
  try { pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); }
  catch { res.writeHead(400).end('Bad request'); return; }
  if (proxiedPaths.has(pathname) || pathname.startsWith('/api/')) {
    const backend = new URL(backendUrl);
    const upstream = proxyRequest({ hostname: backend.hostname, port: backend.port, path: req.url, method: req.method, headers: { ...req.headers, host: backend.host, origin: backend.origin, referer: backend.origin } }, upstreamResponse => {
      res.writeHead(upstreamResponse.statusCode || 502, upstreamResponse.headers);
      upstreamResponse.pipe(res);
    });
    upstream.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end('Backend unavailable'); });
    req.pipe(upstream);
    return;
  }
  const [root, target] = staticTarget(pathname);
  if (target !== root && !target.startsWith(root + sep)) {
    res.writeHead(403).end('Forbidden');
    return;
  }
  try {
    const body = await readFile(target);
    res.writeHead(200, { 'Content-Type': types[extname(target)] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' });
    res.end(body);
  } catch {
    res.writeHead(404).end('Not found');
  }
}).listen(port, () => console.log(`Workflow MVC frontend listening on http://localhost:${port} (team chat at /chat)`));
