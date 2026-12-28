# rpc-call-anatomy

**Where did the waiting go?** Trace one real Ethereum RPC call, read its network timings, then break it on purpose in a local lab: an injected delay, a client deadline, an HTTP 429, and a JSON-RPC error hiding inside an HTTP 200.

Companion code for **Episode 5** of *Understanding RPC*, a 6-part deep dive into the RPC layer every dApp, wallet, and indexer uses to talk to a blockchain.

▶️ **Watch the video:** [Why Is Your RPC Call Slow? Find Where the Time Goes (Ep. 5)](https://youtu.be/2jphOlLZnNE)

🎙️ **Full series:** [Understanding RPC playlist](https://www.youtube.com/playlist?list=PL66mrrQHvPpELl18nsUK3pt3Osqu47cZP)

---

## Requirements

- **Node.js ≥ 22** (ESM, global `fetch`, `AbortSignal.timeout`)
- **curl ≥ 7.76** (for `--fail-with-body`) and bash, for the HTTPS timing script
- A modern browser for the lab; an internet connection for the live scripts

No install step, no dependencies, no API key, no wallet.

---

## Quick start

```bash
git clone https://github.com/jesperkristensen58/rpc-call-anatomy.git
cd rpc-call-anatomy

node 01-trace-balance.js
# copy the hex block printed above into the next command
bash 02-https-timing.sh 0x18ba59a

node server.js
# open http://127.0.0.1:4000
```

`0x18ba59a` is just an example. Use the fresh block your own run prints. (`npm run trace`, `npm start`, `npm run fixture`, and `npm test` also work.)

---

## What each file shows (episode order)

| File | Run | What it shows |
|---|---|---|
| `01-trace-balance.js` | `node 01-trace-balance.js` | **Live mainnet.** Learn a block number, then time an `eth_getBalance` pinned to it: request → headers, headers → body, parse, total |
| `02-https-timing.sh` | `bash 02-https-timing.sh 0xBLOCK` | **Live mainnet.** curl's DNS / TCP / TLS / first-byte / complete milestones for the same pinned read |
| `server.js` + `lab.html` + `lab.js` | `node server.js` | **The lab.** A local teaching gateway you control, with request/response, `Server-Timing`, and trace IDs in the browser |
| `boards/` | open the files | Seven whiteboards from the episode: `.svg` to view, `.excalidraw` to edit at [excalidraw.com](https://excalidraw.com) |
| `diagrams.svg` | open the file | The whole route of one call on a single page |
| `lab.test.js` | `node --test lab.test.js` | Tests for the lab (local servers only, no Ethereum) |

---

## The lab: break it on purpose

Open **http://127.0.0.1:4000** (use the IP, not `localhost`; the lab checks its host). Open DevTools → Network, click **1. Pin a block number**, then run these in order:

| Step | Scenario | Client deadline | What you should see |
|---|---|---|---|
| 1 | Normal | 10,000 ms | A balance, plus measured boundaries |
| 2 | INJECT 1,200 ms delay | 10,000 ms | The injected delay shows up inside the gateway time; the upstream timer starts after it |
| 3 | Same delay | 400 ms | **Client deadline reached.** Remote completion unknown; the gateway keeps going |
| 4 | INJECT RPC error, HTTP 200 | 10,000 ms | Green HTTP 200, but the body has JSON-RPC error `-32602` |
| 5 | INJECT HTTP 429 | 10,000 ms | Rejected at the HTTP layer with a `Retry-After` header |
| 6 | Normal | 10,000 ms | Everything works again |

The delay and errors are **injected by this local server**, not by a real provider. They show what each failure looks like, not how often providers fail. The lab never retries automatically.

### Offline fixture (no internet)

```bash
node server.js --fixture
```

Reload and re-pin. The page shows **OFFLINE FIXTURE — synthetic values**: block `0x123456`, balance 1 ETH, no external request. The fixture never switches on automatically after a live failure. The lab walkthrough in the video uses this mode.

---

## Reading the numbers

- **curl milestones are cumulative** from the start of the request. Subtract consecutive milestones; never add them up.
- **"Waiting for server" / upstream time** includes network, provider gateway, routing, the node, and body transfer. It is not a node execution timer.
- **Gateway time** includes its own work, any injected delay, and the upstream interval. The `Server-Timing` rows overlap.
- **Body bytes** are the decoded JSON size, not total bytes on the wire (headers and TLS add more).
- **Pinning a block number** keeps reads on one screen consistent, but a reorg can still change what that number refers to.
- **A client timeout** stops *your* wait. It does not stop or roll back work the server already started. Retrying a read is safe; blindly resending a transaction is not.
- **HTTP 200 is not RPC success.** Check `response.ok` *and* `body.error`.
- One run is an observation, not a benchmark. Public endpoints vary.

---

## What's deliberately NOT here

- **No transaction sending** and no keys. Everything is read-only.
- **No retries, caching, batching, or failover.** Episode 6, the series finale, covers batching and gives a short rule for each of the others.
- **No provider internals.** The gateway is ordinary teaching code, not a replica of any real RPC provider.

---

## Troubleshooting

- **`EADDRINUSE` on port 4000:** a previous lab is still running. Stop it with Ctrl+C in its terminal.
- **403 from the lab:** open `http://127.0.0.1:4000` directly. Cross-origin requests are rejected on purpose.
- **400 "unpinned read":** click **Pin a block number** first. The lab rejects `latest` for balances to teach explicit block context.
- **`fetch failed` / upstream 502 / deadline:** check your connection. The public endpoint (`ethereum-rpc.publicnode.com`) can throttle. Wait ~30 s, or use `--fixture`.
- **The 400 ms deadline fails even on Normal:** a live network can exceed that budget. It's a teaching control, not a recommended production setting.
- **Mode label looks wrong after restarting the server:** reload the page and pin again.

---

## The series

**Understanding RPC** is a 6-episode series: [watch the playlist](https://www.youtube.com/playlist?list=PL66mrrQHvPpELl18nsUK3pt3Osqu47cZP).

| Episode | Video | Code |
|---|---|---|
| 1. What RPC is, and where it came from | [Watch](https://youtu.be/ZBOSUE9a5hI) | — |
| 2. Build your own JSON-RPC server | [Watch](https://youtu.be/_eIXiZ4Ian4) | [build-your-own-rpc](https://github.com/jesperkristensen58/build-your-own-rpc) |
| 3. JSON-RPC vs gRPC vs REST vs WebSocket | [Watch](https://youtu.be/ylTSxxGgPPk) | [rpc-wire-size](https://github.com/jesperkristensen58/rpc-wire-size) |
| 4. Talk to Ethereum mainnet by hand | [Watch](https://youtu.be/eKruNL0CofA) | [eth-rpc-by-hand](https://github.com/jesperkristensen58/eth-rpc-by-hand) |
| **5. Why is your RPC call slow?** | [Watch](https://youtu.be/2jphOlLZnNE) | this repo |
| 6. Where a whole page's time goes (the finale) | Coming soon | — |

Made by [Jesper Kristensen](https://www.youtube.com/@cryptojesperk), a founder of [Direct](https://direct.dev).

---

## License

MIT — see [LICENSE](LICENSE). Use it, fork it, learn from it.
