// Status-file handoff to a workspace host. Pain records R3#1+#2. No workspace data is stored here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStatusBridge } from '../../web/office/attention-status.js';
import { makeCaseEvent, exportStatus } from '../../src/office/case-state.js';
import { mkItem, T } from './helpers.js';
const event = () => makeCaseEvent({ item: mkItem(), input: { action: 'resolve', by: 'me', reason: 'checked rows' }, at: T(1) });
test('bridge: change notifies host, export alone does not claim saved; acknowledge exact export only', () => {
  const seen = []; const b = createStatusBridge({ onChange: (s) => seen.push(s.isDirty) });
  assert.equal(b.isDirty(), false); b.setEvents([event()]); assert.equal(b.isDirty(), true); assert.deepEqual(seen, [true]);
  const text = b.exportStatus(); assert.equal(b.isDirty(), true); b.markExported(text); assert.equal(b.isDirty(), false); assert.deepEqual(seen, [true, false]);
  b.setEvents([...b.getEvents(), makeCaseEvent({ item: mkItem(), input: { action: 'note', by: 'me', note: 'later' }, at: T(2) })]);
  assert.throws(() => b.markExported(text), /changed/); assert.equal(b.isDirty(), true);
});
test('bridge: accepts UTF8 bytes, validates before replacing, merges rather than loses existing events', () => {
  const b = createStatusBridge(); const r = b.importStatus(new TextEncoder().encode(exportStatus([event()])));
  assert.equal(r.added, 1); assert.equal(b.getEvents().length, 1); assert.equal(b.isDirty(), false);
  const copy = b.getEvents(); copy.length = 0; assert.equal(b.getEvents().length, 1);
  assert.throws(() => b.importStatus('{bad')); assert.equal(b.getEvents().length, 1); assert.equal(b.isDirty(), false);
});
test('bridge: importing cannot erase unsaved local changes; duplicate import is quiet', () => {
  let n = 0; const b = createStatusBridge({ onChange: () => n++ }); b.setEvents([event()]);
  b.importStatus(exportStatus([])); assert.equal(b.isDirty(), true); assert.equal(b.getEvents().length, 1);
  b.importStatus(exportStatus([])); assert.equal(n, 1);
});
