#!/bin/sh
# smallest --max-old-space-size (MB, 24 MB resolution) in which audit + bundle completes. Usage: sh bundle-minheap.sh <rows> [lo] [hi]
cd "$(dirname "$0")/../.." || exit 1; n=$1; lo=${2:-150}; hi=${3:-1600}
ok() { node --no-warnings --max-old-space-size=$1 tools/bench/bundle-case.mjs $n >/dev/null 2>&1; }
ok $hi || { echo "{\"rows\":$n,\"minOldHeapMb\":null,\"note\":\"does not finish at $hi MB\"}"; exit 0; }
while [ $((hi - lo)) -gt 24 ]; do mid=$(( (lo + hi) / 2 )); if ok $mid; then hi=$mid; else lo=$mid; fi; done
echo "{\"rows\":$n,\"minOldHeapMb\":$hi,\"resolutionMb\":$((hi - lo))}"
