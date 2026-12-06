# F4 notes: engine slowdown on unique fee descriptions over many days
Base d864ff4 plus C1 engine-perf.test.js and desc-probe.mjs (C1 patch 79eaed05, only those two files).
Hot spot (CPU profile, node --cpu-prof, 2,000 rows 28 days): runAudit self time + deriveFeeLines + GC = 95%. Cause is the description-rename check in src/engine/derive/fee-lines.js: all pairs of descriptions per SKU compared, one note string per matching pair, `renameNotes` rebuilt by array spread per note. 2,000 rows -> 85,701 notes, 63 MB report. Not D7 and not the readers.
Fix 1: binary search on start times, notes written in the same order, at most 20 per SKU group, one summary note for the rest ("N more fee description rename pairs ... not listed one by one").
Fix 2: refusal TOO_MANY_UNCLASSIFIED_DESCRIPTIONS when more than 2000 distinct unrecognised (amount-type, description) pairs (each becomes a listed D7 line; 250k such lines made a 353 MB report). No rows dropped, no numbers.
Detection thresholds untouched. Golden untouched.
