// B3b-2: .ics reminder file, built locally. SYNTHETIC data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildIcs, icsEscape, icsFold, reminderUid } from '../../src/office/ics.js';

const ev = (o = {}) => ({ clientId: 'C-001', clientLabel: 'Acme, S.L.; "Synthetic"', periodId: '2026-10', findingKey: 'k'.repeat(64), sku: 'SYN-1', deadlineDay: '2026-11-15', windowSource: 'https://example.invalid/synthetic', ...o });
const AT = '2026-12-02T08:00:00.000Z';
const lines = (s) => s.split('\r\n');

test('structure: CRLF everywhere, VCALENDAR with PRODID and VERSION, one all-day VEVENT per reminder, DTSTAMP from the caller', () => {
  const r = buildIcs({ events: [ev(), ev({ sku: 'SYN-2', findingKey: 'j'.repeat(64) })], at: AT }); assert.equal(r.skipped.length, 0);
  const t = r.text; assert.ok(t.endsWith('\r\n')); assert.ok(!/[^\r]\n/.test(t), 'no bare LF');
  const L = lines(t); assert.equal(L[0], 'BEGIN:VCALENDAR'); assert.ok(L.includes('VERSION:2.0')); assert.ok(L.some((x) => x.startsWith('PRODID:'))); assert.equal(L.filter((x) => x === 'BEGIN:VEVENT').length, 2); assert.equal(L.filter((x) => x === 'END:VEVENT').length, 2);
  assert.ok(L.includes('DTSTART;VALUE=DATE:20261115')); assert.ok(L.includes('DTEND;VALUE=DATE:20261116')); assert.ok(L.includes('DTSTAMP:20261202T080000Z'));
});
test('deterministic: same input gives byte-identical output and the same UID; a different finding, client, period or day gives another UID', () => {
  const a = buildIcs({ events: [ev()], at: AT }).text, b = buildIcs({ events: [ev()], at: AT }).text; assert.equal(a, b);
  const u = reminderUid(ev()); assert.match(u, /^[0-9a-f]{32}@sfa\.invalid$/); assert.equal(u, reminderUid(ev()));
  for (const o of [{ findingKey: 'z'.repeat(64) }, { clientId: 'C-002' }, { periodId: '2026-11' }, { deadlineDay: '2026-11-16' }]) assert.notEqual(reminderUid(ev(o)), u);
  assert.equal(reminderUid(ev({ sku: 'OTHER', clientLabel: 'other' })), u, 'labels are not part of the identity');
});
test('escaping: backslash, semicolon, comma and newlines in text values; control characters removed; a value cannot start a new line or property', () => {
  assert.equal(icsEscape('a\\b;c,d\ne\r\nf'), 'a\\\\b\\;c\\,d\\ne\\nf'); assert.equal(icsEscape('x\u0000y\u0007z'), 'xyz');
  const evil = ev({ clientLabel: 'x\r\nBEGIN:VEVENT\r\nATTACH:http://evil.invalid', sku: 'a\nEND:VCALENDAR' }); const t = buildIcs({ events: [evil], at: AT }).text;
  assert.equal(lines(t).filter((x) => x === 'BEGIN:VEVENT').length, 1); assert.ok(!lines(t).some((x) => x.startsWith('ATTACH')) && !/^END:VCALENDAR$/m.test(t.replace(/END:VCALENDAR\r\n$/, '')));
  const t2 = buildIcs({ events: [ev()], at: AT }).text; assert.match(t2.replace(/\r\n /g, ''), /Acme\\, S\.L\.\\; "Synthetic"/);
});
test('folding: no line over 75 octets, continuation lines start with one space, multi-byte characters are never split, unfolding restores the text', () => {
  const long = 'Ünïcödé€ '.repeat(40); const f = icsFold('SUMMARY:' + long); for (const l of f.split('\r\n')) assert.ok(Buffer.byteLength(l) <= 75, String(Buffer.byteLength(l)));
  assert.equal(f.replace(/\r\n /g, ''), 'SUMMARY:' + long); assert.ok(f.split('\r\n').slice(1).every((l) => l.startsWith(' ')));
  assert.ok(!f.includes('\ufffd')); assert.equal(icsFold('short'), 'short');
  const t = buildIcs({ events: [ev({ clientLabel: long })], at: AT }).text; for (const l of lines(t)) assert.ok(Buffer.byteLength(l) <= 75);
});
test('only a verified deadline makes a reminder: others are listed as skipped with a reason, never given a date', () => {
  const r = buildIcs({ events: [ev(), ev({ deadlineDay: undefined, findingKey: 'a'.repeat(64) }), ev({ deadlineDay: '2026-02-30', findingKey: 'b'.repeat(64) }), ev({ windowSource: '', findingKey: 'c'.repeat(64) })], at: AT });
  assert.equal(r.count, 1); assert.deepEqual(r.skipped.map((s) => s.reason), ['no_deadline', 'no_deadline', 'no_source']); assert.equal(lines(r.text).filter((x) => x === 'BEGIN:VEVENT').length, 1);
  assert.equal(buildIcs({ events: [], at: AT }).count, 0); assert.equal(buildIcs({ events: [], at: AT }).text, '');
  assert.throws(() => buildIcs({ events: [ev()], at: 'now' }), /at/);
});
test('content: a reminder alarm with a stated lead, no amounts, no verdict words, no URL except the window source text', () => {
  const t = buildIcs({ events: [ev()], at: AT, alarmDaysBefore: 7 }).text; const L = lines(t.replace(/\r\n /g, ''));
  assert.ok(L.includes('BEGIN:VALARM') && L.includes('TRIGGER:-P7D') && L.includes('ACTION:DISPLAY')); assert.ok(!/[€$£]\s?\d|\d\s?(EUR|GBP|USD)/.test(t)); assert.ok(!/\b(owed|wrong|fraud|entitled|will be paid)\b/i.test(t));
  assert.ok(L.some((x) => x.startsWith('DESCRIPTION:') && /reminder/i.test(x))); assert.equal(buildIcs({ events: [ev()], at: AT, alarmDaysBefore: 0 }).text.includes('VALARM'), false);
  assert.throws(() => buildIcs({ events: [ev()], at: AT, alarmDaysBefore: -1 }), /alarm/); assert.throws(() => buildIcs({ events: [ev()], at: AT, alarmDaysBefore: 400 }), /alarm/);
});
test('static: src/office/ics.js uses no clock, no network and no storage', () => {
  const s = readFileSync(fileURLToPath(new URL('../../src/office/ics.js', import.meta.url)), 'utf8'); assert.ok(!/Date\.now|new Date\(\)|fetch\(|XMLHttpRequest|localStorage|require\(|node:fs|node:http/.test(s));
});
