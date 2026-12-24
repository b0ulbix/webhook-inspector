import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { Store } from './store.js';

const MAX_BODY = 1024 * 1024;
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];
// These belong to the original connection: fetch sets its own.
const NOT_REPLAYED = ['host', 'connection', 'content-length', 'transfer-encoding', 'expect', 'keep-alive', 'upgrade'];

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, 'The body is larger than 1 MB.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

const toJson = (item) => ({ ...item, body: item.body.toString('utf8') });

/** Replays only go to this computer, so a copied webhook cannot hit a real service by mistake. */
export function checkTarget(target) {
  let url;
  try {
    url = new URL(target);
  } catch {
    throw new HttpError(422, 'The target is not a valid URL.');
  }
  if (!['http:', 'https:'].includes(url.protocol) || !LOCAL_HOSTS.includes(url.hostname)) {
    throw new HttpError(422, 'The target must be on localhost.');
  }
  return url;
}

async function replay(item, target) {
  const headers = Object.fromEntries(Object.entries(item.headers).filter(([name]) => !NOT_REPLAYED.includes(name)));
  const hasBody = !['GET', 'HEAD'].includes(item.method);
  const started = performance.now();
  let result;
  try {
    const response = await fetch(target, {
      method: item.method,
      headers,
      body: hasBody ? item.body : undefined,
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
    });
    result = { status: response.status, body: (await response.text()).slice(0, 2000) };
  } catch (error) {
    result = { error: error.cause?.code ?? error.message };
  }
  result = { target: target.href, at: new Date().toISOString(), ms: Math.round(performance.now() - started), ...result };
  item.replays.push(result);
  return result;
}

export function createApp(store = new Store()) {
  async function handle(req, res) {
    const url = new URL(req.url, 'http://localhost');

    if (url.pathname === '/in' || url.pathname.startsWith('/in/')) {
      const item = store.add({
        method: req.method,
        path: url.pathname.slice(3) + url.search || '/',
        headers: req.headers,
        body: await readBody(req),
      });
      return sendJson(res, 200, { received: item.id });
    }

    // A website open in the same browser must not be able to read or replay requests.
    const host = new URL(`http://${req.headers.host}`).hostname;
    if (!LOCAL_HOSTS.includes(host)) throw new HttpError(403, 'Open this page on localhost.');
    if (req.method !== 'GET' && !req.headers['content-type']?.startsWith('application/json')) {
      throw new HttpError(415, 'Send JSON.');
    }

    const replayed = url.pathname.match(/^\/api\/requests\/(\d+)\/replay$/);
    if (req.method === 'POST' && replayed) {
      const item = store.find(Number(replayed[1]));
      if (!item) throw new HttpError(404, 'This request no longer exists.');
      let target;
      try {
        ({ target } = JSON.parse(await readBody(req)));
      } catch (error) {
        throw error instanceof HttpError ? error : new HttpError(400, 'The JSON is not valid.');
      }
      return sendJson(res, 200, await replay(item, checkTarget(target)));
    }
    if (req.method === 'GET' && url.pathname === '/api/requests') {
      return sendJson(res, 200, store.search(url.searchParams.get('q') ?? '').map(toJson));
    }
    if (req.method === 'DELETE' && url.pathname === '/api/requests') {
      store.clear();
      return sendJson(res, 200, { cleared: true });
    }
    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end(await readFile(new URL('index.html', import.meta.url)));
    }
    throw new HttpError(404, 'Not found.');
  }

  return http.createServer((req, res) => {
    handle(req, res).catch((error) => {
      if (!error.status) console.error(error);
      sendJson(res, error.status ?? 500, { error: error.status ? error.message : 'Unexpected error.' });
    });
  });
}
