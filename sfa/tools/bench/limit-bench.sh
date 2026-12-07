#!/bin/sh
# The declared-limit bench: one command, four cases, one process each. Run from sfa/ on the integrated head.
#   TREE=$(git rev-parse --short HEAD) sh tools/bench/limit-bench.sh
# Prints JSON lines. Report them as a measurement with machine and rows, never as a pass.
cd "$(dirname "$0")/../.." || exit 1
export TREE="${TREE:-$(git rev-parse --short HEAD 2>/dev/null)}"
for c in at split-at exact exact-plus1 over split-over engine-boundary; do node --no-warnings tools/bench/limit-case.mjs "$c" || echo "{\"case\":\"$c\",\"crashed\":true}"; done
# Memory claim: the smallest V8 old heap in which a limit-size job completes (about 1 min). Quote it as 'X MB at Y MB of text', never as RSS.
node --no-warnings tools/bench/min-heap.mjs 415000 mixed 200 1400 | sed 's/^/{"case":"min-heap","result":/; s/$/,"tree":"'"$TREE"'"}/'
