#!/bin/sh
cd "$(dirname "$0")/../.."
cd bench/out/fn
run() { REPS=10 node ../../fn/sweep.mjs "$1" "$3" > "c-$1-$2.jsonl"; echo "== $1 $2 $3"; node ../../fn/rows-curve.mjs "c-$1-$2.jsonl" "$4"; }
run fee-nb minBase1 '{"minBase":1}' b
run fee-nb minBase2 '{"minBase":2}' b
run ref-nb minBase1 '{"minBase":1}' b
run ref-nb minBase2 '{"minBase":2}' b
run fee-na minRun2 '{"minRun":2}' a
run ref-na minRun2 '{"minRun":2}' a
