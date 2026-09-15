// Episode 5: one live Ethereum read. No wallet, API key, or transaction.
// First request learns a block number. The second request is the timed eth_getBalance.
const RPC = 'https://ethereum-rpc.publicnode.com';
const ADDRESS = '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045';

async function rpc(method, params, id) {
  const started = performance.now();
  const response = await fetch(RPC, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
    signal: AbortSignal.timeout(10_000),
  });
  const headersAt = performance.now();
  const text = await response.text();
  const bodyAt = performance.now();
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const body = JSON.parse(text);
  if (body.error) throw new Error(`RPC ${body.error.code}: ${body.error.message}`);
  if (body.jsonrpc !== '2.0' || body.id !== id || typeof body.result !== 'string') {
    throw new Error('Unexpected JSON-RPC response');
  }
  const parsedAt = performance.now();
  return {
    result: body.result,
    timings: {
      'request to headers (aggregate)': headersAt - started,
      'headers to decoded body': bodyAt - headersAt,
      'parse + response checks': parsedAt - bodyAt,
      'total to usable RPC result': parsedAt - started,
    },
    decodedBytes: Buffer.byteLength(text),
  };
}

try {
  const { result: block } = await rpc('eth_blockNumber', [], 1);
  console.log('LIVE ETHEREUM — public endpoint, one observation, no provider benchmark');
  console.log('Setup request: block', BigInt(block).toString(), `(${block})`);
  console.log('Balance request pins that number; number pinning is not a reorg guarantee.');
  const balance = await rpc('eth_getBalance', [ADDRESS, block], 2);
  console.log('address:', ADDRESS);
  console.log('wei:', BigInt(balance.result).toString());
  for (const [phase, ms] of Object.entries(balance.timings)) {
    console.log(`${phase}: ${ms.toFixed(3)} ms`);
  }
  console.log('Decoded response body:', balance.decodedBytes, 'bytes (not wire bytes)');
  console.log('DNS/TCP/TLS are not isolated here; the setup request may warm a connection.');
  console.log('The upstream interval includes network + provider + node + response work.');
} catch (error) {
  console.error('Live trace failed:', error.message);
  process.exitCode = 1;
}
