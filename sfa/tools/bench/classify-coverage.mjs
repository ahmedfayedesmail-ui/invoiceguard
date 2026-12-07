// Classification coverage of the settlement reader against a SYNTHETIC ground-truth corpus.
//
// Every number this prints is about synthetic files. It is NOT a real-world accuracy claim and must never be read as one:
// the corpus is generated from the engine's own observed value list, so it measures whether the reader recognises the pairs
// it already has a record of, and what it does with pairs it does not - not whether the engine agrees with Amazon.
//
// Ground truth per line comes from the pair the line was generated with, and nothing else:
//   audited  - a pair in the engine's CLS map (item_price, referral_fee, fba_fee, shipping, tax, promotion)
//   other    - a pair in the observed value list that the engine audits with no rule (expected 'observed_other')
//   unlisted - a pair that is in no list at all (expected HELD_UNKNOWN_VALUE: kept, counted, never guessed)
// A line's outcome is:
//   correct  - the reader's class equals the ground truth for that pair
//   declined - the reader held the line as HELD_UNKNOWN_VALUE when its pair IS in the list (a coverage gap: it has a record
//              of the pair and still does not recognise it)
//   wrong    - the reader gave the line an audited class when its ground truth is other or unlisted (it would audit a fee it
//              has no rule for), or a different audited class from the one its pair carries
//
// Usage: node tools/bench/classify-coverage.mjs [--seed 20261207] [--lines 400] [--json out.json]
import { writeFileSync } from 'node:fs';
import { parseSettlement } from '../../src/ingest/settlement.js';
import { classifyPairDetailed, HELD_UNKNOWN_VALUE } from '../../src/ingest/dictionary.js';
import { VALUE_SETS } from '../../src/ingest/value-sets.js';

const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : dflt; };
const SEED = Number(opt('seed', 20261207));
const LINES = Number(opt('lines', 400));

// Deterministic PRNG (mulberry32): the same seed gives the same corpus, so every number below is reproducible from the
// seed and the command in the header.
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const rand = rng(SEED);
const pick = (arr) => arr[Math.floor(rand() * arr.length)];

const AUDITED = new Map([
  ['itemprice|principal', 'item_price'], ['itemfees|commission', 'referral_fee'], ['itemfees|refundcommission', 'referral_fee'],
  ['itemfees|fbaperunitfulfillmentfee', 'fba_fee'], ['itemfees|fbaweightbasedfee', 'fba_fee'], ['itemfees|fbaperorderfulfillmentfee', 'fba_fee'],
  ['itemprice|shipping', 'shipping'], ['itemprice|tax', 'tax'], ['promotion|shipping', 'promotion'],
]);
const norm = (s) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

// The pairs the corpus draws from, all taken from the engine's own observed list (value-sets.js), plus a fixed set of
// invented names for the "unlisted" arm. Nothing here states a fee rule; a pair is only a label plus a name.
const observed = [];
for (const e of VALUE_SETS.amountDescription) {
  for (const t of [...(e.amountTypesSeen ?? [])].map((x) => String(x).replace(/\?$/, ''))) observed.push({ type: t, desc: String(e.value) });
}
const auditedPairs = observed.filter((p) => AUDITED.has(norm(p.type).replace(/\s/g, '') + '|' + norm(p.desc).replace(/\s/g, '')));
const otherPairs = observed.filter((p) => !AUDITED.has(norm(p.type).replace(/\s/g, '') + '|' + norm(p.desc).replace(/\s/g, '')));
const unlistedPairs = [
  { type: 'ItemFees', desc: 'Marketplace Withholding Service Fee' }, { type: 'ItemFees', desc: 'Peak Season Storage Surcharge' },
  { type: 'ItemFees', desc: 'Listing Renewal Charge' }, { type: 'ItemPrice', desc: 'Gift Wrap Charge' },
];

const truthOf = (p) => {
  const key = norm(p.type).replace(/\s/g, '') + '|' + norm(p.desc).replace(/\s/g, '');
  if (AUDITED.has(key)) return AUDITED.get(key);
  const listed = observed.some((q) => norm(q.type) === norm(p.type) && norm(q.desc) === norm(p.desc));
  return listed ? 'observed_other' : 'unlisted';
};

const header = ['settlement-id', 'settlement-start-date', 'settlement-end-date', 'deposit-date', 'total-amount', 'currency', 'transaction-type', 'order-id', 'merchant-order-id', 'adjustment-id', 'shipment-id', 'marketplace-name', 'fulfillment-id', 'posted-date', 'order-item-code', 'merchant-order-item-id', 'merchant-adjustment-item-id', 'sku', 'quantity-purchased', 'amount-type', 'amount-description', 'amount', 'price-type', 'price-amount', 'item-related-fee-type', 'item-related-fee-amount', 'misc-fee-amount', 'other-fee-amount', 'other-fee-reason-description', 'promotion-id', 'promotion-type', 'promotion-amount', 'direct-payment-type', 'direct-payment-amount', 'other-amount'];
const col = (h) => header.indexOf(h);
const mkRow = (cells) => header.map((h) => cells[h] ?? '').join('\t');

function buildFile(shape, pairs) {
  const conv = shape.conv; // 'dot' | 'comma'
  const money = (n) => conv === 'comma' ? String(n).replace('.', ',') : String(n);
  const rows = [];
  rows.push(header.join('\t')); // line 1 is the header, as in a real downloaded report; line 2 is the summary row
  rows.push(mkRow({ 'settlement-id': 'S1', 'settlement-start-date': '2026-11-01', 'settlement-end-date': '2026-11-30', 'deposit-date': '2026-12-01', 'total-amount': money('100.00'), currency: 'EUR', 'marketplace-name': 'amazon.de' }));
  const gen = [];
  for (let i = 0; i < pairs.length; i += 1) {
    const p = pairs[i];
    const amt = (1 + (i % 97)) + '.' + String((i * 7) % 100).padStart(2, '0');
    rows.push(mkRow({ 'settlement-id': 'S1', 'settlement-start-date': '2026-11-01', 'settlement-end-date': '2026-11-30', 'deposit-date': '2026-12-01', 'total-amount': money('100.00'), currency: 'EUR', 'transaction-type': p.type === 'Promotion' ? 'Promotion' : 'Order', 'order-id': 'O-' + i, 'merchant-order-id': 'O-' + i, 'marketplace-name': 'amazon.de', 'posted-date': `2026-11-${String((i % 28) + 1).padStart(2, '0')}`, sku: 'SKU-' + i, 'quantity-purchased': '1', 'amount-type': p.type, 'amount-description': p.desc, amount: money(amt) }));
    gen.push({ line: rows.length, type: p.type, desc: p.desc, expected: truthOf(p) });
  }
  return { text: rows.join('\n') + '\n', lines: gen };
}

function legacyFile(pairs) {
  // The V1 shape: legacy column names, no amount-type/amount-description/amount. The engine refuses it whole, which is the
  // outcome to report for this shape rather than a classification of each line.
  const h = ['settlement-id', 'settlement-start-date', 'settlement-end-date', 'deposit-date', 'total-amount', 'currency', 'transaction-type', 'order-id', 'price-type', 'price-amount', 'item-related-fee-type', 'item-related-fee-amount'];
  const rows = [h.join('\t')];
  for (let i = 0; i < pairs.length; i += 1) rows.push(['S1', '2026-11-01', '2026-11-30', '2026-12-01', '100.00', 'EUR', 'Order', 'O-' + i, 'Principal', '10.00', 'Commission', '1.00'].join('\t'));
  return { text: rows.join('\n') + '\n', lines: pairs.map((p, i) => ({ line: i + 2, type: p.type, desc: p.desc, expected: truthOf(p) })) };
}

const variant = (p) => ({ type: rand() < 0.5 ? p.type.toUpperCase() : ' ' + p.type + ' ', desc: rand() < 0.5 ? p.desc.toUpperCase() : p.desc + ' ' });
const shapes = [
  { name: 'settlement-v2-case-and-space-variants', conv: 'dot', build: () => buildFile({ conv: 'dot' }, Array.from({ length: LINES }, () => variant(pick(auditedPairs.length ? auditedPairs : observed)))) },
  { name: 'settlement-v2-dot', conv: 'dot', build: () => buildFile({ conv: 'dot' }, Array.from({ length: LINES }, () => pick(auditedPairs.length ? auditedPairs : observed))) },
  { name: 'settlement-v2-comma-eur', conv: 'comma', build: () => buildFile({ conv: 'comma' }, Array.from({ length: LINES }, () => pick(auditedPairs.length ? auditedPairs : observed))) },
  { name: 'settlement-v2-mixed-audited-other-unlisted', conv: 'dot', build: () => buildFile({ conv: 'dot' }, Array.from({ length: LINES }, (_, i) => i % 3 === 0 ? pick(otherPairs) : i % 3 === 1 ? pick(unlistedPairs) : pick(auditedPairs))) },
  { name: 'settlement-v1-legacy', conv: 'dot', build: () => legacyFile(Array.from({ length: LINES }, () => pick(auditedPairs.length ? auditedPairs : observed))) },
];

const out = { seed: SEED, linesPerShape: LINES, synthetic: true, shapes: [] };
for (const shape of shapes) {
  const { text, lines } = shape.build();
  const r = parseSettlement(text);
  const tally = new Map(); // expected -> {correct, declined, wrong}
  const declinedPairs = new Map(); // 'type | desc' -> count, for lines the reader held although its pair is listed
  const add = (k, f) => { if (!tally.has(k)) tally.set(k, { correct: 0, declined: 0, wrong: 0 }); tally.get(k)[f] += 1; };
  if (r.ok === false) {
    for (const l of lines) add(l.expected, 'declined');
    out.shapes.push({ shape: shape.name, refused: r.error, lines: lines.length, byExpected: Object.fromEntries([...tally].map(([k, v]) => [k, v])) });
    continue;
  }
  // Match generated lines to read rows by their order in the file: the reader keeps file order and reports the line number.
  const byLine = new Map(r.rows.map((x) => [x.line, x]));
  for (const l of lines) {
    const row = byLine.get(l.line);
    if (!row) { add(l.expected, 'declined'); continue; }
    const c = classifyPairDetailed(row.amountType, row.desc);
    if (l.expected === 'unlisted') { if (c.cls === HELD_UNKNOWN_VALUE) add('unlisted', 'correct'); else add('unlisted', 'wrong'); continue; }
    if (l.expected === 'observed_other') { if (c.cls === 'observed_other') add('observed_other', 'correct'); else if (c.cls === HELD_UNKNOWN_VALUE) { add('observed_other', 'declined'); const k = l.type + ' | ' + l.desc; declinedPairs.set(k, (declinedPairs.get(k) ?? 0) + 1); } else add('observed_other', 'wrong'); continue; }
    if (c.cls === l.expected) add(l.expected, 'correct');
    else if (c.cls === HELD_UNKNOWN_VALUE) add(l.expected, 'declined');
    else add(l.expected, 'wrong');
  }
  out.shapes.push({ shape: shape.name, refused: null, lines: lines.length, byExpected: Object.fromEntries([...tally].map(([k, v]) => [k, v])), declinedPairs: [...declinedPairs].sort((a, b) => b[1] - a[1]) });
}

const rows = [];
rows.push('| shape | ground truth | lines | correct | declined | wrong |');
rows.push('| --- | --- | --- | --- | --- | --- |');
for (const s of out.shapes) {
  if (s.refused) { rows.push(`| ${s.shape} | all | ${s.lines} | 0 | ${s.lines} | 0 |`); continue; }
  for (const [k, v] of Object.entries(s.byExpected).sort()) rows.push(`| ${s.shape} | ${k} | ${v.correct + v.declined + v.wrong} | ${v.correct} | ${v.declined} | ${v.wrong} |`);
}
const totals = { lines: 0, correct: 0, declined: 0, wrong: 0 };
for (const s of out.shapes) for (const v of Object.values(s.byExpected)) { totals.lines += v.correct + v.declined + v.wrong; totals.correct += v.correct; totals.declined += v.declined; totals.wrong += v.wrong; }
rows.push(`| ALL SHAPES | | ${totals.lines} | ${totals.correct} | ${totals.declined} | ${totals.wrong} |`);
out.totals = totals;
out.table = rows.join('\n');
const jsonPath = opt('json', null);
if (jsonPath) writeFileSync(jsonPath, JSON.stringify(out, null, 2));
process.stdout.write(`seed ${SEED}, ${LINES} lines per shape, synthetic corpus\n\n${out.table}\n`);
