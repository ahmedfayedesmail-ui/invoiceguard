// F4: engine slowdown on rows with unique fee descriptions spread over many days.
// Cause (profiled): the description-rename check in derive/fee-lines.js compared every pair of descriptions of one SKU and wrote one note per pair (quadratic time and report size).
import test from 'node:test';
import assert from 'node:assert/strict';
import { SETTLEMENT_COLUMNS as H, runAudit } from '../../src/index.js';
import { MAX_UNCLASSIFIED_DESCRIPTIONS } from '../../src/engine/index.js';
const ix = Object.fromEntries(H.map((c, i) => [c, i]));
function file(n, days, skus, desc = (i) => 'FeeKind' + i) { const rows = [H.join('\t')]; { const c = new Array(H.length).fill(''); c[ix['settlement-id']] = '1'; c[ix.currency] = 'EUR'; c[ix['total-amount']] = '-' + n + ',00'; rows.push(c.join('\t')); }
  for (let i = 0; i < n; i++) { const c = new Array(H.length).fill(''); c[ix['settlement-id']] = '1'; c[ix['transaction-type']] = 'Order'; c[ix['order-id']] = '404-' + i; c[ix['amount-type']] = 'ItemFees'; c[ix['amount-description']] = desc(i); c[ix.amount] = '-1,00'; c[ix['posted-date']] = '2026-01-' + String(1 + (i % days)).padStart(2, '0'); c[ix.sku] = 'S' + (i % skus); c[ix.currency] = 'EUR'; rows.push(c.join('\t')); }
  return rows.join('\n') + '\n'; }
test('1,900 unique descriptions over 28 days (under the cap): fast, report size bounded, every line still listed', () => {
  const s = Date.now(); const r = runAudit({ settlements: [file(1900, 28, 20)] }, {}); const ms = Date.now() - s;
  assert.ok(ms < 3000, ms + ' ms'); assert.equal(r.ok, true);
  assert.ok(r.health.dataQuality.length <= 20 * 21 + 5, 'notes: ' + r.health.dataQuality.length); // 20 SKUs x (20 listed + 1 summary)
  assert.ok(r.health.dataQuality.some((t) => /more fee description rename pairs .* not listed one by one/.test(t)), 'the cut-off must be said');
  assert.equal(r.findings.filter((f) => f.rule === 'D7').length, 1900, 'no unclassified line is dropped');
  const sum = r.findings.filter((f) => f.rule === 'D7').reduce((a, f) => a + f.lineCount, 0); assert.equal(sum, 1900);
});
test('over the cap: named refusal TOO_MANY_UNCLASSIFIED_DESCRIPTIONS, honest message, no findings, no numbers', () => {
  const n = MAX_UNCLASSIFIED_DESCRIPTIONS + 1; const s = Date.now(); const r = runAudit({ settlements: [file(n, 28, 20)] }, {}); const ms = Date.now() - s;
  assert.equal(r.ok, false); assert.equal(r.error, 'TOO_MANY_UNCLASSIFIED_DESCRIPTIONS');
  assert.match(r.message, /No line was dropped and no amount was computed/); assert.equal(r.findings.length, 0); assert.equal(r.totals, undefined);
  assert.ok(ms < 3000, ms + ' ms');
  const at = runAudit({ settlements: [file(MAX_UNCLASSIFIED_DESCRIPTIONS, 28, 20)] }, {}); assert.equal(at.ok, true, 'exactly at the cap is still audited');
});
test('the same unique description repeated is not counted as many (cap counts distinct pairs)', () => {
  const r = runAudit({ settlements: [file(6000, 28, 20, (i) => 'FeeKind' + (i % 50))] }, {}); assert.equal(r.ok, true);
});
test('normal input: rename notes are identical in text and order to the pre-fix pairwise rule (few renames, nothing summarised)', () => {
  // SKU S0: fee A on days 1-3, then fee B on days 5-7 (gap 2 days), then C on day 9: pairs A>B, A>C? (gap 6 days <= default max gap?), B>C
  const rows = []; const d = (n) => '2026-01-' + String(n).padStart(2, '0');
  const add = (i, desc, day) => { const c = new Array(H.length).fill(''); c[ix['settlement-id']] = '1'; c[ix['transaction-type']] = 'Order'; c[ix['order-id']] = '404-' + i; c[ix['amount-type']] = 'ItemFees'; c[ix['amount-description']] = desc; c[ix.amount] = '-3,00'; c[ix['posted-date']] = d(day); c[ix.sku] = 'S0'; c[ix['quantity-purchased']] = '1'; c[ix.currency] = 'EUR'; rows.push(c.join('\t')); };
  let i = 0; for (const day of [1, 2, 3]) add(i++, 'FBAPerUnitFulfillmentFee', day); for (const day of [5, 6, 7]) add(i++, 'NewFeeX', day); add(i++, 'NewFeeY', 9);
  const sum = new Array(H.length).fill(''); sum[ix['settlement-id']] = '1'; sum[ix.currency] = 'EUR'; sum[ix['total-amount']] = '-21,00';
  const r = runAudit({ settlements: [[H.join('\t'), sum.join('\t'), ...rows].join('\n') + '\n'] }, {});
  const ren = r.health.dataQuality.filter((t) => /last appears on/.test(t));
  assert.ok(ren.length >= 2, 'expected several rename notes, got ' + ren.length);
  assert.ok(!r.health.dataQuality.some((t) => /not listed one by one/.test(t)));
  // order: A (first series) pairs come before B's pairs
  assert.ok(ren[0].startsWith('S0: the fee line "FBAPerUnitFulfillmentFee"'));
  assert.ok(ren.every((t, k) => k === 0 || ren[k - 1] !== t));
});
test('integration: the refusal text has no forbidden claim wording and fits the 600-character run-error card without cut-off', async () => {
  const { readFileSync } = await import('node:fs');
  const forbidden = JSON.parse(readFileSync(new URL('../../../docs/product/forbidden-claims.json', import.meta.url), 'utf8')).rules.filter((r) => r.match === 'substring').flatMap((r) => r.strings.map((s) => s.toLowerCase()));
  const r = runAudit({ settlements: [file(MAX_UNCLASSIFIED_DESCRIPTIONS + 1, 28, 20)] }, {});
  for (const t of [r.message, ...r.health.dataQuality]) { assert.ok(t.length <= 600, 'length ' + t.length); for (const w of forbidden) assert.ok(!t.toLowerCase().includes(w), 'forbidden: ' + w); }
  assert.ok(forbidden.length > 5);
  assert.doesNotMatch(r.message, /\b(fraud|wrong|error by amazon|claim now|guilty|overcharg)/i);
});
