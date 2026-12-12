import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeDataset, checkOcelIntegrity, generateSyntheticDataset } from '../src/platform/dataset-analysis.js';
import { hasPlatformPermission } from '../src/platform/access.js';

test('synthetic dataset: labelled synthetic from the flag, audit and process view run, finding follows the contract', async () => {
  const r = await analyzeDataset(generateSyntheticDataset({ seed: 1, source: 'audit' }), { syntheticOverride: true });
  assert.equal(r.dataset.synthetic, true);
  assert.equal(r.dataset.label, 'SYNTHETIC generated data');
  assert.equal(r.refused, null);
  assert.equal(r.settlementAudit.ran, true);
  assert.equal(r.process.ran, true);
  assert.ok(r.findings.length >= 1);
  const f = r.findings[0];
  for (const k of ['id', 'kind', 'title', 'action', 'status', 'money', 'objects', 'events', 'evidence']) assert.ok(k in f, k);
  assert.ok(f.evidence.rows.length > 0 && f.evidence.calculation && f.evidence.limits.length);
  assert.match(f.money.amount, /^\d+\.\d\d$/);
  assert.notEqual(f.status, 'claimable');
  assert.equal(r.netRevenue.ran, true);
  assert.match(r.netRevenue.total.amount, /^-?\d+\.\d\d$/);
  assert.equal(r.netRevenue.residual.amount, '0.00');
});

test('a dataset is only synthetic when its flag says so', async () => {
  const d = generateSyntheticDataset({ seed: 2, source: 'audit' });
  assert.equal((await analyzeDataset({ ...d, synthetic: false })).dataset.label, 'SELLER SUPPLIED');
  assert.equal((await analyzeDataset({ ...d, synthetic: true })).dataset.synthetic, true);
});

test('a repeated money movement is refused before audit, net revenue and process view, with the code in the response', async () => {
  const d = generateSyntheticDataset({ seed: 1, source: 'audit' });
  const lines = d.files[0].text.split('\n');
  // total in the summary row is wrong, so the repeat cannot be proven to be a double listing: refuse
  const broken = d.files[0].text.replace(/3839\.71/g, '3000.00') + '\n' + lines[3];
  const dup = { ...d, files: [{ ...d.files[0], text: broken }, ...d.files.slice(1)] };
  const r = await analyzeDataset(dup);
  assert.equal(r.refused?.code, 'DUPLICATE_EVENT_ID');
  assert.equal(r.integrity[0].handling, 'refused');
  assert.equal(r.settlementAudit.ran, false);
  assert.equal(r.process.ran, false);
  assert.equal(r.findings.length, 0);
  assert.match(r.integrity[0].message, /more than once/);
});

test('guard: duplicate event ids and dangling links in an OCEL document are detected, not passed silently', () => {
  const doc = { objects: [{ id: 'o1' }], events: [{ id: 'e1', relationships: [{ objectId: 'o1' }] }, { id: 'e1', relationships: [{ objectId: 'ghost' }] }] };
  const g = checkOcelIntegrity(doc, { strictRefs: true });
  assert.deepEqual(g.issues.map((i) => i.code).sort(), ['DANGLING_OBJECT_REF', 'DUPLICATE_EVENT_ID']);
  assert.ok(g.issues.every((i) => i.severity === 'blocking'));
  const lenient = checkOcelIntegrity(doc);
  assert.equal(lenient.issues.find((i) => i.code === 'DANGLING_OBJECT_REF').handling, 'flagged_and_excluded');
});

test('a dangling refund link is flagged and excluded while the money rows are kept', async () => {
  const d = generateSyntheticDataset({ seed: 1, withFault: false, source: 'audit' });
  const hdr = d.files[0].text.split('\n')[0].split('\t');
  const row = Object.fromEntries(hdr.map((h) => [h, '']));
  Object.assign(row, { 'settlement-id': 'SYN-SET-100000', 'settlement-start-date': '2026-09-01', 'settlement-end-date': '2026-09-15', 'deposit-date': '2026-09-16', currency: 'EUR', 'transaction-type': 'Refund', 'order-id': 'SYN-GHOST-9', 'marketplace-name': 'Amazon.es (SYNTHETIC)', 'amount-type': 'ItemPrice', 'amount-description': 'Principal', amount: '-5.00', 'posted-date': '2026-09-03', 'posted-date-time': '2026-09-03T10:00:00+00:00', sku: 'SYN-SKU-001', 'quantity-purchased': '1' });
  const text = d.files[0].text.replace(/\n*$/, '\n') + hdr.map((h) => row[h]).join('\t') + '\n';
  const r = await analyzeDataset({ ...d, files: [{ ...d.files[0], text }, ...d.files.slice(1)] });
  const issue = r.integrity.find((i) => i.code === 'DANGLING_OBJECT_REF');
  assert.ok(issue, JSON.stringify(r.integrity));
  assert.equal(issue.handling, 'flagged_and_excluded');
  assert.ok(issue.ids.includes('order:SYN-GHOST-9'));
  assert.equal(r.refused, null);
});

test('dataset:analyze is deny-by-default for viewer and operator', () => {
  assert.equal(hasPlatformPermission('analyst', 'dataset:analyze'), true);
  assert.equal(hasPlatformPermission('viewer', 'dataset:analyze'), false);
  assert.equal(hasPlatformPermission('operator', 'dataset:analyze'), false);
});

test('an exact repeated line that the settlement total proves is a double listing is counted once and flagged, not silent', async () => {
  const d = generateSyntheticDataset({ seed: 1, source: 'audit' });
  const lines = d.files[0].text.split('\n');
  const r = await analyzeDataset({ ...d, files: [{ ...d.files[0], text: d.files[0].text + '\n' + lines[3] }, ...d.files.slice(1)] });
  const issue = r.integrity.find((i) => i.code === 'DUPLICATE_EVENT_ID');
  assert.ok(issue);
  assert.equal(issue.handling, 'flagged_and_excluded');
  assert.equal(r.refused, null);
});

import { analyzePlatformProcess } from '../src/platform/process-intelligence.js';
test('user-supplied OCEL with a repeated event id or an undeclared object is refused by the process route', () => {
  const doc = { eventTypes: [{ name: 'a' }], objectTypes: [{ name: 'order' }], objects: [{ id: 'o1', type: 'order' }], events: [{ id: 'e1', type: 'a', time: '2026-09-01T00:00:00Z', relationships: [{ objectId: 'o1' }] }, { id: 'e1', type: 'a', time: '2026-09-01T00:00:00Z', relationships: [{ objectId: 'ghost' }] }] };
  const r = analyzePlatformProcess({ format: 'ocel2-json', content: JSON.stringify(doc) });
  assert.equal(r.status, 'REFUSED');
  assert.deepEqual(r.integrity.map((i) => i.code).sort(), ['DANGLING_OBJECT_REF', 'DUPLICATE_EVENT_ID']);
});
