// Dungeon Sleepers for local play: serves the game and runs shared camps
// with an in-memory store saved to data/store.json. On Vercel the same camp
// code runs from api/index.js instead.
// No dependencies. Run it with `node server.js` (Node 18 or newer).

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { handleApi, RequestError } = require('./lib/camps');
const { createStore } = require('./lib/store');

const PORT = Number(process.env.PORT) || 3000;
const GAME_FILE = path.join(__dirname, 'dungeon-sleepers.html');

const store = createStore();

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 10000) {
        reject(new RequestError(413, 'Request too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        const body = raw ? JSON.parse(raw) : {};
        resolve(body && typeof body === 'object' ? body : {});
      } catch (err) {
        reject(new RequestError(400, 'Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const parts = url.pathname.split('/').filter(Boolean);

  try {
    if (parts[0] === 'api') {
      const body = req.method === 'POST' ? await readBody(req) : {};
      const { status, data } = await handleApi(store, {
        method: req.method,
        parts: parts.slice(1),
        body,
        ip: req.socket.remoteAddress || 'unknown'
      });
      return sendJson(res, status, data);
    }

    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/dungeon-sleepers.html')) {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer'
      });
      return fs.createReadStream(GAME_FILE).pipe(res);
    }

    sendJson(res, 404, { error: 'Not found' });
  } catch (err) {
    if (!(err instanceof RequestError)) console.error(err);
    sendJson(res, err.status || 500, { error: err.status ? err.message : 'Something went wrong on the server.' });
  }
});

function shutDown() {
  if (store && store.flush) store.flush();
  process.exit(0);
}
process.on('SIGINT', shutDown);
process.on('SIGTERM', shutDown);

server.listen(PORT, () => {
  console.log(`Dungeon Sleepers camp is open at http://localhost:${PORT} (${store ? store.kind : 'no'} storage)`);
});
