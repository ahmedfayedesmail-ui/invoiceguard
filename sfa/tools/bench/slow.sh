#!/bin/bash
# usage: _slow.sh <factor> <rows> <optsjson> [heapMB]   factor-1 busy loops share the single core => about factor x slower
cd "$(dirname "$0")/../.."; f=$1; pids=""
for i in $(seq 2 $f); do node -e "while(1);" & pids="$pids $!"; done
timeout 100 node tools/bench/slow-case.mjs 1 $2 "$3" $4 2>&1 | cut -c1-330
kill $pids 2>/dev/null
