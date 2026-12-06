// Hardening tests for the independent verifier's findings S1-S6, S8, S9. SYNTHETIC data only.
// Each test edits a generated file the way a real-world accident or attack would, then checks what the seller is told.
import test from 'node:test';
import { applyGate } from '../src/gate/apply.js';
import assert from 'node:assert/strict';
import { generate } from '../gen/generate.js';
import { runAudit } from '../src/engine.js';
import { parseSettlement } from '../src/parse.js';
import { findingsCsv, reportMarkdown } from '../src/export.js';

const STEP = [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }];
const base = (extra = {}) => generate({ seed: 11, refundRate: 0, faults: STEP, marketplace: 'Amazon.com (SYNTHETIC)', ...extra }); // a store with a verified filing route
const audit = (files, g, more = {}) => runAudit({ settlements: files, feePreview: g.feePreview, ...more });
const d1 = (r) => r.findings.find((f) => f.rule === 'D1' && f.sku === 'SYN-SKU-002');
const cents = (v) => Math.round(parseFloat(v.replace(',', '.')) * 100);
/** Edit data rows of one file (fn(cellsByName) may change cells; return false to drop the row), then write the summary total so the file is internally consistent again, unless keepTotal. */
function rewrite(text, fn, { keepTotal = false, append = [] } = {}) {
  const lines = text.split('\n').filter((l) => l !== ''); const head = lines[0].split('\t'); const col = (c) => head.indexOf(c);
  const rows = lines.slice(2).map((l) => Object.fromEntries(l.split('\t').map((v, i) => [head[i], v])));
  const out = []; for (const r of rows) { const k = fn(r); if (k !== false) out.push(r); } for (const r of append) out.push(r);
  const total = out.reduce((a, r) => a + cents(r.amount), 0);
  const sum = lines[1].split('\t'); if (!keepTotal) sum[col('total-amount')] = (total / 100).toFixed(2);
  return [lines[0], sum.join('\t'), ...out.map((r) => head.map((h) => r[h] ?? '').join('\t'))].join('\n') + '\n';
}
const mismatchOf = (r) => r.health.files.flatMap((f) => f.reconcile).filter((x) => x.status === 'mismatch');

test('S1: untouched synthetic files reconcile to their own totals', () => {
  const g = base(); const r = audit(g.files, g);
  assert.equal(mismatchOf(r).length, 0); assert.equal(r.reliable, true); assert.equal(r.dataQuality.length, 0);
  assert.ok(r.health.files.every((f) => f.reconcile.every((x) => x.status === 'ok')));
});
test('S1: file cut at a line boundary is flagged, its findings are not claimable and not in totals', () => {
  const g = base(); const clean = audit(g.files, g); const last = g.files.length - 1;
  const lines = g.files[last].split('\n'); const cut = lines.slice(0, 2 + Math.floor((lines.length - 3) * 0.4)).join('\n') + '\n';
  const files = [...g.files.slice(0, last), cut]; const r = audit(files, g);
  assert.ok(mismatchOf(r).length >= 1); assert.equal(r.reliable, false);
  assert.ok(r.dataQuality.some((x) => /does? NOT add up/.test(x)));
  const f = d1(r); if (f) { assert.equal(f.claimable, false); assert.match(f.confidence, /not reliable/); }
  for (const x of r.findings.filter((x) => x.unreliable)) assert.equal(x.claimable, false);
  assert.ok(!r.totalsByCurrency.EUR || r.totalsByCurrency.EUR < (clean.totalsByCurrency.EUR ?? 0) + 0.001);
  assert.match(reportMarkdown(r), /does? NOT add up/); assert.match(findingsCsv(r), /does? NOT add up/);
});
test('S1: summary total multiplied by 3, and every second row deleted, are both caught', () => {
  const g = base(); const lines = g.files[0].split('\n'); const head = lines[0].split('\t'); const s = lines[1].split('\t'); const i = head.indexOf('total-amount');
  s[i] = (parseFloat(s[i]) * 3).toFixed(2); const tampered = [lines[0], s.join('\t'), ...lines.slice(2)].join('\n');
  assert.ok(mismatchOf(audit([tampered, ...g.files.slice(1)], g)).length >= 1);
  const half = lines.filter((l, k) => k < 2 || k % 2 === 0).join('\n') + '\n';
  assert.ok(mismatchOf(audit([half, ...g.files.slice(1)], g)).length >= 1);
});
test('S9: a download cut in the middle of the last line is detected and that line is ignored (guards the cut-off branch)', () => {
  const g = base(); const text = g.files[0]; const lastNl = text.trimEnd().lastIndexOf('\n'); const lastLine = text.slice(lastNl + 1).trimEnd();
  const cutText = text.slice(0, lastNl + 1) + lastLine.split('\t').slice(0, 6).join('\t');
  const full = parseSettlement(text), cutP = parseSettlement(cutText);
  assert.equal(cutP.ok, true); assert.equal(cutP.stats.truncated, true); assert.ok(cutP.notes.some((n) => /cut off/.test(n)));
  assert.equal(cutP.rows.length, full.rows.length - 1, 'exactly the cut line is dropped');
  assert.equal(full.stats.truncated, false); assert.equal(full.notes.length, 0);
  const r = audit([cutText, ...g.files.slice(1)], g); assert.ok(r.health.notes.some((n) => /cut off/.test(n))); assert.ok(r.dataQuality.some((n) => /cut off/.test(n)));
  assert.ok(mismatchOf(r).length >= 1, 'a missing row also fails the total check');
});
test('S2: mixed decimal marks: the file is REFUSED (never half-read), and the refusal is shown on the page data, report.md and findings.csv', () => {
  const g = base(); let n = 0;
  const files = g.files.map((t, fi) => (fi === 0 ? rewrite(t, (r) => { if (r.amount.includes('.') && n++ % 3 === 0) r.amount = r.amount.replace('.', ','); }, { keepTotal: true }) : t));
  const r = audit(files, g);
  const rej = r.health.rejected.find((x) => x.file === 0);
  assert.ok(rej, 'the mixed-format file is rejected'); assert.equal(rej.error, 'MIXED_NUMBER_FORMATS');
  assert.ok(n > 0, 'the fixture really mixed the decimal marks');
  assert.equal(r.partial, true, 'the audit is partial: the refused file is in no figure');
  assert.ok(r.dataQuality.some((x) => /was not read/.test(x) && /number format/.test(x)));
  assert.match(reportMarkdown(r), /File 1 rejected/); assert.match(reportMarkdown(r), /number format/);
  assert.match(findingsCsv(r), /was not read/);
});
test('S2: unreadable and ambiguous dates are counted and shown', () => {
  const g = base(); let n = 0; const files = g.files.map((t, fi) => (fi === 0 ? rewrite(t, (r) => { n++; if (n % 7 === 0) { r['posted-date'] = '03/04/2026'; r['posted-date-time'] = ''; } if (n % 11 === 0) { r['posted-date'] = 'soon'; r['posted-date-time'] = ''; } }) : t));
  const r = audit(files, g); const s = r.health.files[0].skipped;
  assert.ok(s.ambiguousDate > 0 && s.badDate > 0); const txt = r.dataQuality.join(' ');
  assert.match(txt, new RegExp(`ambiguous day/month date: ${s.ambiguousDate}`)); assert.match(txt, new RegExp(`unreadable date: ${s.badDate}`));
});
test('S3: near-zero baseline fee lines do not produce a claimable "consistent" finding', () => {
  const g = generate({ seed: 11, refundRate: 0, faults: [] }); let k = 0;
  const files = g.files.map((t, fi) => (fi === 0 ? rewrite(t, (r) => { if (r.sku === 'SYN-SKU-004' && r['amount-description'] === 'FBAPerUnitFulfillmentFee' && k < 4) { k++; r.amount = (-0.01 * Number(r['quantity-purchased'] || 1)).toFixed(2); } }) : t));
  assert.equal(k, 4); const r = audit(files, g); const f = r.findings.find((x) => x.rule === 'D1' && x.sku === 'SYN-SKU-004');
  if (f) { assert.equal(f.claimable, false); assert.equal(f.confidence, 'verify baseline first'); assert.equal(f.baselineWarning, true); assert.ok(f.assumptions.some((a) => /under 10%/.test(a))); assert.ok(!(r.totalsByCurrency.EUR > 0) || r.totalsByCurrency.EUR < f.money); }
  assert.ok(f, 'the engine still lists the change, it just does not call it claimable');
});
test('S3: a genuine step from a normal baseline is still claimable and consistent', () => {
  const g = base(); const f = d1(audit(g.files, g)); assert.equal(f.claimable, true); assert.equal(f.confidence, 'consistent'); assert.ok(!f.baselineWarning);
});
test('S4: fee reversals on refunded order lines are deducted from D1 money', () => {
  const g = base(); const gross = d1(audit(g.files, g)); const last = g.files.length - 1;
  const head = g.files[last].split('\n')[0].split('\t'); const app = [];
  const rows = g.files[last].split('\n').slice(2).filter(Boolean).map((l) => Object.fromEntries(l.split('\t').map((v, i) => [head[i], v])));
  for (const r of rows) if (r.sku === 'SYN-SKU-002' && r['amount-description'] === 'FBAPerUnitFulfillmentFee' && r['transaction-type'] === 'Order') app.push({ ...r, 'transaction-type': 'Refund', amount: (-parseFloat(r.amount)).toFixed(2), 'adjustment-id': 'SYN-ADJ-X' });
  assert.ok(app.length > 0); const files = [...g.files.slice(0, last), rewrite(g.files[last], () => true, { append: app })];
  const f = d1(audit(files, g)); assert.ok(f.money < gross.money); assert.ok(Math.abs(f.grossMoney - gross.money) < 0.011); assert.ok(f.refundLines === app.length); assert.match(f.formula, /reversals/);
  assert.match(f.doesNotProve, /reversal/);
});
test('S5: every data row duplicated: duplicates removed because the total only adds up without them, and the seller is told', () => {
  const g = base(); const clean = d1(audit(g.files, g));
  const files = g.files.map((t) => { const l = t.split('\n').filter(Boolean); return [l[0], l[1], ...l.slice(2).flatMap((x) => [x, x])].join('\n') + '\n'; });
  const r = audit(files, g); assert.equal(d1(r).money, clean.money); assert.ok(r.dataQuality.some((x) => /duplicate lines? (was|were) removed/.test(x)));
  assert.ok(r.health.files.every((f) => f.collapsedDuplicates > 0)); assert.equal(r.reliable, true);
});
test('S5: identical lines that the total confirms are real are kept (D8 lists them, nothing is removed)', () => {
  const g = generate({ seed: 5, refundRate: 0, faults: [{ kind: 'dup_line', sku: 'SYN-SKU-001', day: 10 }] }); const r = audit(g.files, g);
  assert.ok(r.findings.some((f) => f.rule === 'D8')); assert.equal(r.health.files.reduce((a, f) => a + (f.collapsedDuplicates || 0), 0), 0);
});
test('S6: a fee description renamed mid-period is disclosed', () => {
  const g = base(); const files = g.files.map((t, fi) => (fi >= 2 ? rewrite(t, (r) => { if (r['amount-description'] === 'FBAPerUnitFulfillmentFee') r['amount-description'] = 'FBAWeightBasedFee'; }) : t));
  const r = audit(files, g); assert.ok(r.dataQuality.some((x) => /FBAPerUnitFulfillmentFee" last appears on .* "FBAWeightBasedFee" first appears/.test(x)));
  assert.match(reportMarkdown(r), /FBAWeightBasedFee/);
});
// The v1 "double count" caveat sentence was replaced by a guard: a charge line cited by two findings counts once (the second carries HELD_OVERLAP). This test asserts that behaviour, not the old wording.
test('S8: report.md and findings.csv carry the total, and a charge cited by two findings counts once', () => {
  const g = base(); const r = audit(g.files, g); assert.ok(r.totalsByCurrency.EUR > 0);
  const md = reportMarkdown(r), csv = findingsCsv(r);
  // Property (was: the text says "double count"): the same money is never counted twice in the claimable total. The gate now enforces it (HELD_OVERLAP: a second finding that claims a fee row another claimable finding already claims is held),
  // so no row is cited by two claimable findings, and the text says estimates and review money are never added to the claimable figure. The old sentence warned of a hazard the gate now removes.
  assert.match(md, /## Totals/); assert.ok(md.includes(r.totalsByCurrency.EUR.toFixed(2))); assert.match(md, /never counted|not counted in that figure/);
  const claimed = new Map(); for (const f of r.findings.filter((x) => x.claimState === 'claimable')) for (const ref of (f.refs ?? [])) { const k = ref.file + ':' + ref.line; assert.ok(!claimed.has(k), `row ${k} is cited by two claimable findings (${claimed.get(k)} and ${f.id}): the total double counts it`); claimed.set(k, f.id); }
  assert.match(csv, /,TOTAL,/); assert.match(csv, /never added to the money we can point to/); assert.match(csv, /file_data_quality/);
  { const mk = (id, rule, money, line) => ({ id, rule, proposal: 'claim', money, currency: 'EUR', marketplace: 'Amazon.com', refs: [{ file: 0, line }], refsFiles: [], confidence: 'depends on your numbers' }); const fs = [mk('a', 'D1', 4, 7), mk('b', 'D6', 1, 7)];
    const out = applyGate({ input: {}, health: { dataQuality: [] }, findings: fs, unchecked: [], badFiles: [], unverifiedFiles: [] });
    assert.equal(out.totals.byCurrency.EUR.claimable.minor, 400); assert.equal(fs[1].claimState, 'needs_review'); assert.equal(fs[1].overlapsWith, 'a'); assert.ok(fs[1].reasons.some((x) => x.code === 'HELD_OVERLAP')); }
  const two = runAudit({ settlements: g.files, feePreview: g.feePreview }); assert.ok(two.findings.filter((f) => f.rule === 'D1' || f.rule === 'D4').length >= 1);
});
test('D1 window rule: three matching lines followed by unrelated levels are not a step (guards the 60% window rule)', () => {
  const g = generate({ seed: 21, refundRate: 0, ordersPerDay: 2, faults: [] }); let k = 0;
  const seq = [5.15, 5.15, 5.15, 5.15, 5.15, 6.0, 6.0, 6.0, 7.3, 8.4, 9.6, 10.8]; // SYN-SKU-004's normal fee is 5.15; the rows after the pattern go back to it
  const files = g.files.map((t, fi) => (fi === 0 ? rewrite(t, (r) => { if (r.sku === 'SYN-SKU-004' && r['amount-description'] === 'FBAPerUnitFulfillmentFee' && r['transaction-type'] === 'Order' && k < seq.length) { const u = seq[k]; k++; r.amount = (-u * Number(r['quantity-purchased'] || 1)).toFixed(2); } }) : t));
  assert.equal(k, seq.length, 'enough rows to build the pattern');
  const r = audit(files, g); assert.ok(!r.findings.some((f) => f.rule === 'D1' && f.sku === 'SYN-SKU-004'), 'no step is claimed from a pattern that never settles at one level');
});
import { RunMedian } from '../src/engine.js';
const bigFile = (copies) => { // rows concentrated in few SKUs: the first file of a 2-SKU synthetic set, cloned with new order ids
  const g = generate({ seed: 3, skus: 2, refundRate: 0, faults: [] }); const L = g.files[0].split('\n').filter(Boolean); const head = L[0].split('\t'); const oi = head.indexOf('order-id'), ai = head.indexOf('amount'), ti = head.indexOf('total-amount');
  const sum = L[1].split('\t'); const out = []; let total = 0;
  for (let c = 0; c < copies; c++) for (const l of L.slice(2)) { const cells = l.split('\t'); cells[oi] = cells[oi] + '-' + c; total += Math.round(parseFloat(cells[ai]) * 100); out.push(cells.join('\t')); }
  sum[ti] = (total / 100).toFixed(2); return { text: [L[0], sum.join('\t'), ...out].join('\n') + '\n', rows: out.length, g };
};
test('P1-2: running median equals the sorted median on random sequences (including ties and negative values)', () => {
  let seed = 7; const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  for (let t = 0; t < 200; t++) { const rm = new RunMedian(); const xs = []; const n = 1 + Math.floor(rnd() * 60); for (let i = 0; i < n; i++) { const x = Math.round((rnd() - 0.3) * 20) / 4; xs.push(x); rm.add(x); const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; const want = s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; assert.equal(rm.median() + 0, want + 0); } }
});
test('P1-2: 100,000 rows (about 20,000 per fee series) concentrated in two SKUs are audited in under 10 CPU seconds (the quadratic median took 7.8 s)', () => {
  const b = bigFile(1500); assert.ok(b.rows >= 100000, 'rows ' + b.rows); // CPU SECONDS, not a wall-time guard. Valid only while runAudit is synchronous with no I/O, subprocess or worker (src/engine/index.js: no awaits, no fs, no child_process); the day the audit path gains any of those, nothing off-CPU is measured here and this test must be redone. process.cpuUsage is process-wide, so a load generator must stay in SEPARATE processes: an in-process worker or generator would add its own CPU to this number.
  // CPU time of this process, not wall time: the quadratic median is a CPU cost, and wall time on a shared or loaded machine measured the machine (13.8 s with 3 busy loops on 1 core, same code). Same 10 s limit, same 100,000-row input.
  const c0 = process.cpuUsage(); const r = runAudit({ settlements: [b.text] }); const cu = process.cpuUsage(c0); const ms = Math.round((cu.user + cu.system) / 1000);
  assert.equal(r.ok, true); assert.ok(ms < 10000, `took ${ms} ms CPU (limit 10,000 ms CPU) for ${b.rows} rows`);
});
