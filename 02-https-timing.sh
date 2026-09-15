#!/usr/bin/env bash
# Episode 5: HTTPS milestones for one pinned balance read.
# Forced HTTP/1.1 so DNS / TCP / TLS match the connection drawing.
# Usage: bash 02-https-timing.sh 0xBLOCK_FROM_SCRIPT_01
set -euo pipefail
BLOCK="${1:?Pass the hex block number printed by 01-trace-balance.js}"
if [[ ! "$BLOCK" =~ ^0x(0|[1-9a-fA-F][0-9a-fA-F]*)$ ]]; then
  echo 'Expected a minimal hex block quantity, e.g. 0x18ba550' >&2
  exit 1
fi
printf 'LIVE HTTPS, HTTP/1.1, block %s — cumulative seconds from curl start\n' "$BLOCK"
curl --silent --show-error --fail-with-body --max-time 15 --http1.1 \
  'https://ethereum-rpc.publicnode.com' \
  -H 'content-type: application/json' \
  --data "{\"jsonrpc\":\"2.0\",\"id\":5,\"method\":\"eth_getBalance\",\"params\":[\"0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045\",\"$BLOCK\"]}" \
  --write-out '\nHTTP %{http_code} · HTTP version %{http_version}\nDNS complete       %{time_namelookup}s\nTCP complete       %{time_connect}s\nTLS complete       %{time_appconnect}s\nTransfer ready     %{time_pretransfer}s\nFirst byte         %{time_starttransfer}s\nResponse complete  %{time_total}s\nBody downloaded    %{size_download} bytes\n'
printf '\nSubtract consecutive milestones; do not add these cumulative values.\n'
printf 'First byte minus transfer-ready includes request upload + network + provider work.\n'
printf 'A new curl process does not guarantee cold OS DNS or cold provider caches.\n'
