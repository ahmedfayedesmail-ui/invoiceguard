import test from 'node:test';
import assert from 'node:assert/strict';
import { validateEvent, validateLog, SYNTHETIC_LABEL } from '../../src/process/index.js';

const ok = () => ({ caseId: 'A1', activity: 'Sale', timestamp: 1767607200000, precision: 'time', actor: null, amountCents: 1000, currency: 'EUR', source: { file: 0, line: 2, settlementId: 'S1' }, synthetic: false });
const log = (events, meta = { origin: 'uploaded' }) => ({ meta, events });

test('a complete event is valid', () => assert.deepEqual(validateEvent(ok()), []));
test('each field is checked on its own', () => {
  const bad = { caseId: '', activity: ' ', timestamp: 1.5, precision: 'hour', actor: '', amountCents: 10.5, currency: 'eur', source: { file: 0, line: 0, settlementId: 'S' }, synthetic: 'no' };
  for (const [k, v] of Object.entries(bad)) { const e = { ...ok(), [k]: v }; const p = validateEvent(e); assert.ok(p.length >= 1 && p.some((x) => x.startsWith(k) || (k === 'source' && x.startsWith('source'))), k + ' -> ' + p); }
});
test('a missing field and an unknown field are both refused', () => {
  const e = ok(); delete e.amountCents; assert.ok(validateEvent(e).length);
  assert.ok(validateEvent({ ...ok(), extra: 1 }).some((x) => /unknown field extra/.test(x)));
  assert.ok(validateEvent(null).length); assert.ok(validateEvent([]).length);
});
test('null actor and null currency are allowed (not known, not invented)', () => assert.deepEqual(validateEvent({ ...ok(), actor: null, currency: null }), []));
test('an uploaded log is valid without a label and refused with one', () => {
  assert.equal(validateLog(log([ok()])).ok, true);
  assert.equal(validateLog(log([ok()], { origin: 'uploaded', label: SYNTHETIC_LABEL })).ok, false);
});
test('a synthetic log needs the exact label and every event flagged synthetic', () => {
  const s = { ...ok(), synthetic: true };
  assert.equal(validateLog(log([s], { origin: 'synthetic', label: SYNTHETIC_LABEL })).ok, true);
  assert.equal(validateLog(log([s], { origin: 'synthetic' })).ok, false, 'no label');
  assert.equal(validateLog(log([s], { origin: 'synthetic', label: 'sample' })).ok, false, 'wrong label');
  assert.equal(validateLog(log([ok()], { origin: 'synthetic', label: SYNTHETIC_LABEL })).ok, false, 'event not flagged');
  assert.equal(validateLog(log([s], { origin: 'uploaded' })).ok, false, 'synthetic event inside an uploaded log');
});
test('a log without a known origin or without events is refused', () => {
  assert.equal(validateLog({ events: [] }).ok, false); assert.equal(validateLog(log([], { origin: 'real' })).ok, false); assert.equal(validateLog({ meta: { origin: 'uploaded' } }).ok, false);
});
