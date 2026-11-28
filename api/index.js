// Vercel function for every /api/... request (vercel.json rewrites them here
// with the rest of the path in ?path=). The camp rules live in lib/camps.js.

const { handleApi, RequestError } = require('../lib/camps');
const { createStore } = require('../lib/store');

const store = createStore();

function routeParts(req) {
  const url = new URL(req.url, 'http://localhost');
  let route = (req.query && req.query.path) || url.searchParams.get('path');
  if (Array.isArray(route)) route = route.join('/');
  if (!route) route = url.pathname.replace(/^\/api\/?/, '');
  return String(route).split('/').filter(Boolean);
}

// Vercel has usually parsed a JSON body already; reading it can throw on bad JSON
function readBody(req) {
  if (req.method !== 'POST') return {};
  let body;
  try {
    body = req.body;
  } catch (err) {
    throw new RequestError(400, 'Invalid JSON');
  }
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch (err) {
      throw new RequestError(400, 'Invalid JSON');
    }
  }
  return body && typeof body === 'object' ? body : {};
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
    const { status, data } = await handleApi(store, {
      method: req.method,
      parts: routeParts(req),
      body: readBody(req),
      ip
    });
    res.status(status).json(data);
  } catch (err) {
    if (!(err instanceof RequestError)) console.error(err);
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Something went wrong on the server.' });
  }
};
