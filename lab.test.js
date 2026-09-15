import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createLabServer } from './server.js';

const ADDRESS = '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045';
const balanceCall = { jsonrpc: '2.0', id: 5, method: 'eth_getBalance', params: [ADDRESS, '0x123456'] };

async function listen(server, t) {
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  t.after(() => { server.closeAllConnections(); server.close(); });
  return `http://127.0.0.1:${server.address().port}`;
}
const post = (url, body = balanceCall, scenario = 'normal', signal) => fetch(`${url}/rpc`, {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-lab-scenario': scenario },
  body: JSON.stringify(body), signal,
});

test('fixture is explicit, pins a block, and provides correlation/timing', async (t) => {
  const url = await listen(createLabServer({ fixture: true }), t);
  assert.equal((await (await fetch(`${url}/config`)).json()).fixture, true);
  const block = await (await post(url, { jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] })).json();
  const response = await post(url, { ...balanceCall, params: [ADDRESS, block.result] });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('x-lab-trace'), /^[a-f0-9]{8}$/);
  assert.match(response.headers.get('server-timing'), /gateway;dur=/);
  assert.deepEqual(await response.json(), { jsonrpc: '2.0', id: 5, result: '0xde0b6b3a7640000' });
});

test('HTTP failure and RPC failure are different successful teaching scenarios', async (t) => {
  const url = await listen(createLabServer({ fixture: true }), t);
  const httpError = await post(url, balanceCall, 'http-error');
  assert.equal(httpError.status, 429);
  assert.equal(httpError.headers.get('retry-after'), '2');
  const rpcError = await post(url, balanceCall, 'rpc-error');
  assert.equal(rpcError.status, 200);
  assert.equal((await rpcError.json()).error.code, -32602);
});

test('injected delay is measured and exceeds a short client deadline', async (t) => {
  const url = await listen(createLabServer({ fixture: true }), t);
  const response = await post(url, balanceCall, 'delay');
  const injected = Number(response.headers.get('server-timing').match(/injected;dur=([\d.]+)/)[1]);
  assert.ok(injected >= 1150, `Expected roughly 1200 ms, got ${injected}`);
  await assert.rejects(post(url, balanceCall, 'delay', AbortSignal.timeout(100)), { name: 'TimeoutError' });
  assert.equal((await post(url)).status, 200, 'gateway still works after caller gives up');
});

test('writes, unpinned reads, foreign origins, malformed and oversized requests are rejected', async (t) => {
  const url = await listen(createLabServer({ fixture: true }), t);
  for (const call of [
    { ...balanceCall, method: 'eth_sendRawTransaction' },
    { ...balanceCall, params: [ADDRESS, 'latest'] },
    { ...balanceCall, params: [ADDRESS, '0x001'] },
    null,
  ]) assert.equal((await post(url, call)).status, 400);
  const foreign = await fetch(`${url}/rpc`, { method: 'POST', headers: { origin: 'https://example.com', 'content-type': 'application/json' }, body: JSON.stringify(balanceCall) });
  assert.equal(foreign.status, 403);
  for (const [body, status] of [['{', 400], ['x'.repeat(5000), 413]]) {
    assert.equal((await fetch(`${url}/rpc`, { method: 'POST', headers: { 'content-type': 'application/json' }, body })).status, status);
  }
});

test('live-mode gateway forwards the exact pinned call and labels upstream timing', async (t) => {
  let received;
  const upstream = http.createServer(async (req, res) => {
    let raw = ''; for await (const chunk of req) raw += chunk;
    received = JSON.parse(raw);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ jsonrpc: '2.0', id: received.id, result: '0x2a' }));
  });
  const upstreamUrl = await listen(upstream, t);
  const url = await listen(createLabServer({ upstreamUrl }), t);
  assert.equal((await (await fetch(`${url}/config`)).json()).fixture, false);
  const response = await post(url);
  assert.match(response.headers.get('server-timing'), /upstream;dur=/);
  assert.equal((await response.json()).result, '0x2a');
  assert.deepEqual(received, balanceCall);
});

test('upstream HTTP failure is surfaced; live mode never silently falls back to fixture', async (t) => {
  const upstreamUrl = await listen(http.createServer((req, res) => { res.writeHead(503).end('unavailable'); }), t);
  const url = await listen(createLabServer({ upstreamUrl }), t);
  const response = await post(url);
  assert.equal(response.status, 502);
  assert.equal((await response.json()).error, 'Upstream HTTP 503');
});

test('the lab serves only the core page and script', async (t) => {
  const url = await listen(createLabServer({ fixture: true }), t);
  const lab = await (await fetch(url)).text();
  assert.match(lab, /type="module"/);
  assert.match(lab, /lab\.js/);
  assert.doesNotMatch(lab, /Recording flow/);
  assert.doesNotMatch(lab, /flow\.html/);
  assert.doesNotMatch(lab, /presenter-nav/);
  assert.equal((await fetch(url + '/lab.js')).status, 200);
  for (const path of ['/flow.html', '/flow.js', '/whiteboard.html', '/whiteboard.js', '/diagrams.svg', '/script.md', '/show-notes.html']) {
    assert.equal((await fetch(url + path)).status, 404, path);
  }
});
