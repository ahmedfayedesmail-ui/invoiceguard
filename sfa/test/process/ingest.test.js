import test from 'node:test';
import assert from 'node:assert/strict';
import { ingest, normalizeSettings, parseTimestamp, ORDERING_RULE } from '../../src/process/ingest.js';

const S = (o = {}) => normalizeSettings(o).settings;
const row = (c, a, t, extra = {}) => ({ case_id: c, activity: a, timestamp: t, ...extra });

test('R1: every row is counted or refused and the totals reconcile', () => {
  const rows = [row('c1', 'A', '2026-01-01T10:00:00Z'), row('', 'A', '2026-01-01T10:00:00Z'), row('c2', 'A', 'not a time'), null, row('c3', 'B', '2026-01-01T11:00:00Z'), row('c3', 'B', '2026-01-01T11:00:00Z')];
  const r = ingest(rows, S());
  assert.equal(r.rows_in, 6); assert.equal(r.rows_refused, 3); assert.equal(r.rows_used, 3);
  assert.equal(r.rows_in, r.rows_used + r.rows_refused);
  assert.deepEqual(r.refused.map((x) => [x.row, x.reason]), [[1, 'CASE_ID_EMPTY'], [2, 'TIMESTAMP_UNPARSEABLE'], [3, 'ROW_NOT_AN_OBJECT']]);
});
test('R3: a missing or unreadable timestamp is refused, never defaulted', () => {
  const r = ingest([row('c', 'A', undefined), row('c', 'A', ''), row('c', 'A', '2026-02-30T10:00:00Z'), row('c', 'A', '2026-02-30'), row('c', 'A', 1700000000), row('c', 'A', '10:00')], S());
  assert.equal(r.used.length, 0); assert.deepEqual(r.refused.map((x) => x.reason), ['TIMESTAMP_MISSING', 'TIMESTAMP_MISSING', 'TIMESTAMP_UNPARSEABLE', 'TIMESTAMP_UNPARSEABLE', 'TIMESTAMP_MISSING', 'TIMESTAMP_UNPARSEABLE']);
});
test('R4: exact duplicates count once and are recorded with their copies and rows', () => {
  const r = ingest([row('c', 'A', '2026-01-01T10:00:00Z', { resource: 'x' }), row('c', 'A', '2026-01-01T10:00:00.000Z', { resource: 'x' }), row('c', 'A', '2026-01-01T10:00:00Z', { resource: 'y' })], S());
  assert.equal(r.used.length, 2); assert.equal(r.dupExtra, 1); assert.equal(r.rows_used, 3);
  assert.deepEqual(r.duplicates.map((d) => [d.copies, d.rows]), [[2, [0, 1]]]);
});
test('R6: a naive timestamp with no declared zone is refused; with a zone it is converted', () => {
  assert.equal(ingest([row('c', 'A', '2026-01-01T10:00:00')], S()).refused[0].reason, 'TIMESTAMP_NO_ZONE');
  const z = ingest([row('c', 'A', '2026-07-01T12:00:00')], S({ timezone: 'Europe/Madrid' })).used[0].t;
  assert.equal(new Date(z).toISOString(), '2026-07-01T10:00:00.000Z');
  assert.equal(new Date(ingest([row('c', 'A', '2026-01-01T12:00:00')], S({ timezone: 'Europe/Madrid' })).used[0].t).toISOString(), '2026-01-01T11:00:00.000Z');
  assert.equal(new Date(parseTimestamp('2026-01-01T12:00:00+02:00', S()).ms).toISOString(), '2026-01-01T10:00:00.000Z');
});
test('R6: a local time that does not exist is refused; an ambiguous one takes the earlier instant', () => {
  const st = S({ timezone: 'Europe/Madrid' });
  assert.equal(parseTimestamp('2026-03-29T02:30:00', st).reason, 'TIMESTAMP_LOCAL_TIME_DOES_NOT_EXIST');
  assert.equal(new Date(parseTimestamp('2026-10-25T02:30:00', st).ms).toISOString(), '2026-10-25T00:30:00.000Z');
});
test('a timestamp a century out of range is refused', () => {
  const r = ingest([row('c', 'A', '1926-01-01T00:00:00Z'), row('c', 'A', '2126-01-01T00:00:00Z'), row('c', 'A', '2026-01-01T00:00:00Z')], S());
  assert.deepEqual(r.refused.map((x) => x.reason), ['TIMESTAMP_OUT_OF_RANGE', 'TIMESTAMP_OUT_OF_RANGE']); assert.equal(r.used.length, 1);
});
test('R7: amounts are whole minor units and need a currency; floats and strings are refused', () => {
  const st = S({ currency: 'EUR' });
  const r = ingest([row('c', 'A', '2026-01-01T00:00:00Z', { amount: 12.5 }), row('c', 'B', '2026-01-01T00:00:00Z', { amount: '12' }), row('c', 'C', '2026-01-01T00:00:00Z', { amount: 1250 })], st);
  assert.deepEqual(r.refused.map((x) => x.reason), Array(2).fill('AMOUNT_NOT_A_WHOLE_NUMBER_OF_MINOR_UNITS')); assert.equal(r.used[0].amount, 1250);
  assert.equal(ingest([row('c', 'A', '2026-01-01T00:00:00Z', { amount: 5 })], S()).refused[0].reason, 'AMOUNT_WITHOUT_CURRENCY');
});
test('hostile: unicode names, empty strings, non-text fields, whitespace-only values', () => {
  const r = ingest([row('é-案件', 'Prüfung ✓', '2026-01-01T00:00:00Z'), row('c', '   ', '2026-01-01T00:00:00Z'), row(5, 'A', '2026-01-01T00:00:00Z'), row('c', 'A', '2026-01-01T00:00:00Z', { resource: 7 })], S());
  assert.equal(r.used.length, 1); assert.deepEqual(r.refused.map((x) => x.reason), ['ACTIVITY_EMPTY', 'CASE_ID_NOT_TEXT', 'RESOURCE_NOT_TEXT']);
});
test('an invalid zone name is a settings error, not a silent UTC', () => { assert.ok(normalizeSettings({ timezone: 'Mars/Base' }).error); });
test('the ordering rule is stated', () => { assert.match(ORDERING_RULE, /time, then resource, then activity name, then input row number/); });

import { rowsToLog } from '../../src/process/ingest.js';
import { validateLog, discoverVariants, analyzeProcess } from '../../src/process/index.js';
test('rowsToLog: the log it builds passes validateLog and runs through the existing variants and analysis', () => {
  const rows = []; for (let c = 0; c < 6; c++) for (const [i, a] of ['Open', 'Check', 'Close'].entries()) rows.push(row('k' + c, a, new Date(Date.UTC(2026, 0, 1, 9 + i, c)).toISOString(), { resource: i === 1 ? 'amy' : undefined }));
  rows.push(row('', 'Open', '2026-01-01T00:00:00Z'));
  const r = rowsToLog(rows, { origin: 'uploaded' });
  assert.equal(r.ok, true); assert.deepEqual(r.counts, { rows_in: 19, rows_used: 18, rows_refused: 1, duplicates_counted_once: 0, events: 18 });
  assert.equal(validateLog(r.log).ok, true);
  assert.equal(discoverVariants(r.log).variants.length, 1); assert.equal(analyzeProcess(r.log).ok, true);
  assert.equal(r.log.events[0].source.line, 1); assert.equal(r.log.events[1].actor, 'amy'); assert.equal(r.log.events[0].actor, null);
});
test('rowsToLog: an amount keeps its currency, no amount stays unknown, synthetic carries the label, origin is required', () => {
  const t = '2026-01-01T00:00:00Z';
  const a = rowsToLog([row('c', 'A', t, { amount: 1250 }), row('c', 'B', t)], { origin: 'synthetic', currency: 'EUR' });
  assert.deepEqual(a.log.events.map((e) => [e.amountCents, e.currency, e.synthetic]), [[1250, 'EUR', true], [0, null, true]]); assert.equal(validateLog(a.log).ok, true);
  assert.equal(rowsToLog([row('c', 'A', t)], {}).ok, false);
});
test('rowsToLog: empty input and all-refused input are refusals with a reason, never an empty log', () => {
  assert.deepEqual([rowsToLog([], { origin: 'uploaded' }).ok, rowsToLog([row('', 'A', 'x')], { origin: 'uploaded' }).ok], [false, false]);
  assert.match(rowsToLog([row('', 'A', 'x')], { origin: 'uploaded' }).reason, /nothing to report/);
});

test('v1.1 A: a date-only timestamp is accepted at precision day, at 00:00 UTC; a date with a time stays precision time', () => {
  const r = ingest([row('c', 'A', '2026-03-05'), row('c', 'B', '2026-03-05T00:00:00Z')], S());
  assert.deepEqual(r.used.map((e) => [e.precision, new Date(e.t).toISOString()]), [['day', '2026-03-05T00:00:00.000Z'], ['time', '2026-03-05T00:00:00.000Z']]);
  assert.equal(ingest([row('c', 'A', '1926-03-05')], S()).refused[0].reason, 'TIMESTAMP_OUT_OF_RANGE');
  const log = rowsToLog([row('c', 'A', '2026-03-05'), row('c', 'B', '2026-03-05T09:00:00Z')], { origin: 'uploaded' }).log;
  assert.deepEqual(log.events.map((e) => e.precision), ['day', 'time']); assert.equal(validateLog(log).ok, true);
});
test('R4/B4: identical rows count once; rows that differ in amount or resource are separate events', () => {
  const t = '2026-01-01T00:00:00Z'; const st = S({ currency: 'EUR' });
  const r = ingest([row('c', 'Sale', t, { amount: 500 }), row('c', 'Sale', t, { amount: 500 }), row('c', 'Sale', t, { amount: 700 }), row('c', 'Sale', t, { amount: 500, resource: 'x' })], st);
  assert.equal(r.used.length, 3); assert.equal(r.dupExtra, 1); assert.equal(r.rows_used, 4);
  assert.deepEqual(r.used.map((e) => e.amount), [500, 700, 500]);
});
