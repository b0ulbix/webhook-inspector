import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, beforeEach, test } from 'node:test';
import { createApp, checkTarget } from '../app.js';
import { Store } from '../store.js';

const store = new Store(3);
const app = createApp(store);
const received = [];
const target = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  received.push({ signature: req.headers['x-signature'], body: Buffer.concat(chunks).toString() });
  res.writeHead(202).end('ok');
});
let base, targetUrl;

before(async () => {
  await Promise.all([app, target].map((s) => new Promise((done) => s.listen(0, '127.0.0.1', done))));
  base = `http://127.0.0.1:${app.address().port}`;
  targetUrl = `http://127.0.0.1:${target.address().port}/hook`;
});
after(() => { app.close(); target.close(); });
beforeEach(() => store.clear());

const send = (path, body) => fetch(`${base}/in${path}`, { method: 'POST', body, headers: { 'x-signature': 'abc' } }).then((r) => r.json());
const replay = (id, to) => fetch(`${base}/api/requests/${id}/replay`, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ target: to }),
});

test('captures and searches requests', async () => {
  await send('/stripe?a=1', '{"type":"payment.failed"}');
  await send('/other', 'hello');
  const found = await (await fetch(`${base}/api/requests?q=payment`)).json();
  assert.equal(found.length, 1);
  assert.equal(found[0].path, '/stripe?a=1');
  assert.equal(found[0].headers['x-signature'], 'abc');
});

test('replays the exact body and signature', async () => {
  const body = '{ "price":  "10 €" }';
  const { received: id } = await send('/x', body);
  const result = await (await replay(id, targetUrl)).json();
  assert.equal(result.status, 202);
  assert.deepEqual(received.at(-1), { signature: 'abc', body });
});

test('reports a target that is down', async () => {
  const { received: id } = await send('/x', 'a');
  const result = await (await replay(id, 'http://127.0.0.1:1/')).json();
  assert.ok(result.error);
});

test('refuses to replay outside this computer', async () => {
  const { received: id } = await send('/x', 'a');
  assert.equal((await replay(id, 'https://example.com')).status, 422);
  assert.throws(() => checkTarget('http://localhost.example.com'));
  assert.throws(() => checkTarget('file:///etc/passwd'));
});

test('refuses forms sent by another website', async () => {
  const response = await fetch(`${base}/api/requests/1/replay`, { method: 'POST', body: 'target=x' });
  assert.equal(response.status, 415);
});

test('limits the body size and the number of requests', async () => {
  const big = await fetch(`${base}/in`, { method: 'POST', body: 'a'.repeat(1024 * 1024 + 1) });
  assert.equal(big.status, 413);
  for (const n of [1, 2, 3, 4]) await send(`/${n}`, '');
  assert.deepEqual(store.search().map((i) => i.path), ['/4', '/3', '/2']);
});
