// Ordinary fetch with explicit timing boundaries. No wallet, keys, or retries.
const ADDRESS = '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045';
const $ = (id) => document.getElementById(id);
let blockNumber;
let nextId = 1;

async function traceCall(method, params, scenario = 'normal', deadlineMs = 10000) {
  const call = { jsonrpc: '2.0', id: nextId++, method, params };
  $('request').textContent = JSON.stringify(call, null, 2);
  $('response').textContent = 'Waiting…';
  $('timings').replaceChildren();
  const started = performance.now();
  const response = await fetch('/rpc', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-lab-scenario': scenario },
    body: JSON.stringify(call), signal: AbortSignal.timeout(deadlineMs),
  });
  const headersAt = performance.now();
  const text = await response.text();
  const bodyAt = performance.now();
  $('response').textContent = `HTTP ${response.status} · trace ${response.headers.get('x-lab-trace')}\n${text}`;
  const addRow = (label, value) => {
    const row = document.createElement('tr');
    for (const cell of [label, value]) { const td = document.createElement('td'); td.textContent = cell; row.append(td); }
    $('timings').append(row);
  };
  addRow('Browser request → headers', `${(headersAt - started).toFixed(2)} ms`);
  addRow('Headers → decoded body', `${(bodyAt - headersAt).toFixed(2)} ms`);
  addRow('Decoded JSON body', `${new TextEncoder().encode(text).length} bytes`);
  for (const metric of (response.headers.get('server-timing') ?? '').split(',')) {
    const match = metric.trim().match(/^(gateway|upstream|injected);dur=([\d.]+)$/);
    if (match) addRow({ gateway: 'Gateway total (overlaps other rows)', upstream: 'Upstream aggregate (not node time)', injected: 'INJECTED delay (measured)' }[match[1]], `${match[2]} ms`);
  }
  // Two independent success boundaries: HTTP transport and JSON-RPC application.
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${text}`);
  const body = JSON.parse(text);
  if (body.error) throw new Error(`JSON-RPC ${body.error.code}: ${body.error.message}`);
  if (body.jsonrpc !== '2.0' || body.id !== call.id || typeof body.result !== 'string') throw new Error('Unexpected RPC response');
  addRow('Parse + response checks + table update', `${(performance.now() - bodyAt).toFixed(2)} ms`);
  addRow('Browser total through checks / table update', `${(performance.now() - started).toFixed(2)} ms`);
  return body.result;
}

async function run(action) {
  $('pin').disabled = true; $('run').disabled = true;
  $('status').textContent = 'Request in flight…';
  try { await action(); } catch (error) {
    const timedOut = error.name === 'TimeoutError';
    $('status').textContent = timedOut ? 'Client deadline reached — remote completion unknown.' : error.message;
    if ($('response').textContent === 'Waiting…') {
      $('response').textContent = timedOut ? 'No complete response before the deadline. No automatic retry.' : 'No usable response. Inspect the gateway terminal and Network panel.';
    }
  } finally { $('pin').disabled = false; $('run').disabled = !blockNumber; }
}

$('pin').onclick = () => run(async () => {
  blockNumber = await traceCall('eth_blockNumber', []);
  $('block').textContent = `Setup complete: block ${BigInt(blockNumber)} (${blockNumber}). The next request pins this number.`;
  $('status').textContent = 'Block pinned. Predict what the balance request will do.';
});
$('run').onclick = () => run(async () => {
  const wei = await traceCall('eth_getBalance', [ADDRESS, blockNumber], $('scenario').value, Number($('deadline').value));
  $('status').textContent = `Success — ${BigInt(wei)} wei at block ${BigInt(blockNumber)}`;
});

try {
  const response = await fetch('/config');
  if (!response.ok) throw new Error('Configuration unavailable');
  $('mode').textContent = (await response.json()).label;
  $('pin').disabled = false;
} catch {
  $('mode').textContent = 'Gateway unavailable — start node server.js, then reload.';
}
