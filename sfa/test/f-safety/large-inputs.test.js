// S12 (security review): array spread into push()/Math.min() puts every element on the call stack. Above about 125,000 elements Node throws
// RangeError (Maximum call stack size exceeded). Two reachable places: src/ingest/settlement.js (duplicate collapse: rows.push(...kept)) and
// src/engine/index.js (c.unchecked.push(...res.unchecked), one entry per SKU). A real large seller's file hit them and the run died as "could not run".
import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { parseSettlement } from '../../src/ingest/index.js';
import { runAudit } from '../../src/engine.js';

const g = generate({ seed: 41, periodDays: 56, faults: [] });
const lines = g.files[0].split('\n'); const H = lines[0].split('\t'); const ix = (c) => H.indexOf(c);
const sumRow = lines.slice(1).find((l) => l && !l.split('\t')[ix('transaction-type')]);
const tmpl = lines.slice(1).filter((l) => l.split('\t')[ix('sku')] && /FBAPerUnit/.test(l) && l.split('\t')[ix('transaction-type')]);
const N = 150000; // over the spread limit (about 125k) and under the 500k row cap

test('S12 a settlement with 150,000 rows and one exact duplicate line collapses the duplicate and reads every row (no stack overflow)', () => {
  const rows = []; let total = 0;
  for (let i = 0; i < N; i++) { const c = tmpl[i % tmpl.length].split('\t'); c[ix('settlement-id')] = '999'; c[ix('order-id')] = '111-' + i; c[ix('amount')] = '-1.00'; total -= 1; rows.push(c.join('\t')); }
  rows.push(rows[5]);
  const sc = sumRow.split('\t'); sc[ix('settlement-id')] = '999'; sc[ix('total-amount')] = total.toFixed(2);
  const r = parseSettlement([lines[0], sc.join('\t'), ...rows].join('\n'));
  assert.equal(r.ok, true, String(r.error)); assert.equal(r.stats.collapsedDuplicates, 1, 'sanity: the duplicate was collapsed, so the spread path ran'); assert.equal(r.rows.length, N);
});
test('S12 an audit over 150,000 distinct SKUs finishes (one unchecked entry per SKU must not be spread onto the stack)', () => {
  const rows = []; for (let i = 0; i < N; i++) { const c = tmpl[i % tmpl.length].split('\t'); c[ix('sku')] = 'U' + i; c[ix('order-id')] = '111-' + i; rows.push(c.join('\t')); }
  const r = runAudit({ settlements: [[lines[0], ...rows].join('\n')], feePreview: g.feePreview, declared: g.declared });
  assert.ok(r && Array.isArray(r.findings), 'the audit returned no report');
});
