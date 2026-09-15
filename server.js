// EP 5 teaching gateway. Ordinary HTTP/fetch instrumentation, not a provider replica.
// Loopback only; two read-only methods; explicit fixture mode never silently replaces live.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const PUBLIC_RPC = 'https://ethereum-rpc.publicnode.com';
const files = {
  '/': ['lab.html', 'text/html; charset=utf-8'],
  '/lab.js': ['lab.js', 'text/javascript; charset=utf-8'],
};
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const quantity = /^0x(?:0|[1-9a-fA-F][0-9a-fA-F]*)$/;

export function createLabServer({ fixture = false, upstreamUrl = PUBLIC_RPC } = {}) {
  return http.createServer(async (req, res) => {
    const started = performance.now();
    const trace = randomUUID().slice(0, 8);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // Host/origin checks prevent unrelated browser pages from using this local lab.
    if (!/^127\.0\.0\.1:\d+$/.test(req.headers.host ?? '') ||
        (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`)) {
      res.writeHead(403).end('Open this lab at http://127.0.0.1:4000');
      return;
    }
    const reply = (status, body, timing = []) => {
      const gatewayMs = performance.now() - started;
      res.setHeader('X-Lab-Trace', trace);
      res.setHeader('Server-Timing', [...timing, `gateway;dur=${gatewayMs.toFixed(2)}`].join(', '));
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
      console.log(`[${trace}] ${fixture ? 'FIXTURE' : 'LIVE'} HTTP ${status} · gateway ${gatewayMs.toFixed(1)} ms${res.destroyed ? ' · client disconnected' : ''}`);
    };
    try {
      const path = (req.url ?? '/').split('?')[0];
      if (req.method === 'GET' && files[path]) {
        const [file, type] = files[path];
        res.writeHead(200, { 'Content-Type': type });
        res.end(await readFile(new URL(file, import.meta.url)));
        return;
      }
      if (req.method === 'GET' && path === '/config') {
        reply(200, { fixture, label: fixture ? 'OFFLINE FIXTURE — synthetic values' : 'LIVE ETHEREUM — via a local teaching gateway' });
        return;
      }
      if (req.method !== 'POST' || path !== '/rpc') {
        res.writeHead(404).end('Not found');
        return;
      }
      if (req.headers['content-type'] !== 'application/json') {
        reply(415, { error: 'Use application/json' });
        return;
      }
      let raw = '';
      for await (const chunk of req) {
        raw += chunk;
        if (Buffer.byteLength(raw) > 4096) {
          reply(413, { error: 'Teaching requests are limited to 4 KB' });
          return;
        }
      }
      let call;
      try { call = JSON.parse(raw); } catch { reply(400, { error: 'Invalid JSON' }); return; }
      const validEnvelope = call && call.jsonrpc === '2.0' && Number.isSafeInteger(call.id) && Array.isArray(call.params);
      const validMethod = validEnvelope && (
        (call.method === 'eth_blockNumber' && call.params.length === 0) ||
        (call.method === 'eth_getBalance' && call.params.length === 2 &&
          /^0x[0-9a-fA-F]{40}$/.test(call.params[0]) && quantity.test(call.params[1]))
      );
      if (!validMethod) {
        reply(400, { error: 'Only eth_blockNumber and a block-number-pinned eth_getBalance are allowed' });
        return;
      }
      const scenario = req.headers['x-lab-scenario'] ?? 'normal';
      if (!['normal', 'delay', 'http-error', 'rpc-error'].includes(scenario)) {
        reply(400, { error: 'Unknown teaching scenario' }); return;
      }
      if (scenario === 'http-error') {
        res.setHeader('Retry-After', '2');
        reply(429, { error: 'INJECTED: teaching gateway rate limit' }); return;
      }
      if (scenario === 'rpc-error') {
        reply(200, { jsonrpc: '2.0', id: call.id, error: { code: -32602, message: 'INJECTED: invalid params example' } }); return;
      }
      const timing = [];
      if (scenario === 'delay') {
        const beforeDelay = performance.now();
        await wait(1200);
        timing.push(`injected;dur=${(performance.now() - beforeDelay).toFixed(2)}`);
      }
      if (fixture) {
        const body = { jsonrpc: '2.0', id: call.id, result: call.method === 'eth_blockNumber' ? '0x123456' : '0xde0b6b3a7640000' };
        reply(200, body, timing);
        return;
      }
      const upstreamStart = performance.now();
      const response = await fetch(upstreamUrl, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(call), signal: AbortSignal.timeout(10_000),
      });
      const upstreamText = await response.text();
      timing.push(`upstream;dur=${(performance.now() - upstreamStart).toFixed(2)}`);
      // Upstream includes connection/network/provider/node/body-transfer work, not node time alone.
      if (!response.ok) { reply(502, { error: `Upstream HTTP ${response.status}` }, timing); return; }
      const body = JSON.parse(upstreamText);
      if (body.jsonrpc !== '2.0' || body.id !== call.id || (!body.error && !quantity.test(body.result))) {
        reply(502, { error: 'Unexpected upstream RPC response' }, timing); return;
      }
      reply(200, body, timing);
    } catch (error) {
      if (!res.headersSent) reply(502, { error: error.name === 'TimeoutError' ? 'Upstream deadline exceeded' : 'Upstream or gateway request failed' });
      else res.end();
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const fixture = process.argv.includes('--fixture');
  const server = createLabServer({ fixture });
  server.on('error', (error) => { console.error(error.message); process.exitCode = 1; });
  server.listen(4000, '127.0.0.1', () => {
    console.log(`EP 5 · http://127.0.0.1:4000 · ${fixture ? 'OFFLINE FIXTURE (synthetic)' : 'LIVE ETHEREUM'}`);
    console.log('Local teaching gateway. No wallet, keys, writes, retries, or product code.');
  });
}
