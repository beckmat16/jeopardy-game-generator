// A small static server for local play: npm start, then open http://localhost:8000
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE = fileURLToPath(new URL('./site', import.meta.url));
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.json': 'application/json',
};

// ignoreBuiltBank makes the page use the sample clues even when a full bank has been built.
export function serve(port = 0, { ignoreBuiltBank = false } = {}) {
  const server = createServer(async (request, response) => {
    // normalize() on an absolute path drops any "..", so requests can't leave the site folder.
    const path = normalize(decodeURIComponent(new URL(request.url, 'http://localhost').pathname));
    try {
      if (ignoreBuiltBank && path.startsWith('/bank/')) throw new Error('ignored');
      const body = await readFile(join(SITE, path === '/' ? 'index.html' : path));
      response.writeHead(200, { 'content-type': TYPES[extname(path)] || TYPES['.html'], 'cache-control': 'no-cache' });
      response.end(body);
    } catch {
      response.writeHead(404).end('Not found');
    }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = await serve(Number(process.env.PORT) || 8000);
  console.log(`Jeopardy Generator is at http://localhost:${server.address().port}`);
}
