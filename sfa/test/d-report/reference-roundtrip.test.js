// The finding reference, proved against the real exporters. "finding N" is the position of a finding in the list this report prints: the same
// string in findings.csv, next-steps.csv and report.json, the same number as the report.md section, and it never carries anything from an
// internal id. Eight properties, P1 to P8; each one was shown to bite (the mutation that makes it fail is named in docs/ws/d/REQUESTS.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import { findingsCsv, nextStepsCsv, reportMarkdown, reportJson, buildBundle, readZip } from '../../src/report/index.js';
import { clientReportModel, clientReportMarkdown, clientReportHtml } from '../../src/package/client-report.js';
import { parseCsv } from '../../src/report/csv.js';
import { SourceBook } from '../../src/report/sources.js';
import { positionOf } from '../../src/report/reference.js';
import { fixture, GEN_AT } from './d-helpers.js';

const REF = /^finding ([1-9]\d*)$/;
const META = { clientRef: 'SYN-1', period: '2026-10-01 to 2026-10-31', grade: 'full', clientName: 'Synthetic Client', preparedBy: 'Synthetic Office', officeName: 'Synthetic Office' };
const BOOK = new SourceBook([]);

// One synthetic finding, and a report that holds it. Synthetic data only; the fields are the ones the exporters read.
const mkf = (id, o = {}) => ({
  id, rule: 'D1', kind: 'fee_step', sku: 'SKU-A', firstDay: '2026-10-01', lastDay: '2026-10-01', currency: 'EUR', money: 5, units: 5, orders: 5,
  title: 'Fee charged above the level the file itself shows', formula: 'sum of 5 line(s)', confidence: 'high', doesNotProve: 'This does not show Amazon agrees.',
  assumptions: [], refs: [{ file: 0, line: 2 }], refsTotal: 1, refsTruncated: false, claimable: true, claimState: 'claimable', filingState: 'ready', ...o,
});
const repOf = (findings) => ({ ok: true, params: {}, findings, health: { files: [], rejected: [], rulesRun: [], rulesNotRun: [], notes: [], blindSpots: [], dictionary: '' }, dataQuality: [] });

// The finding rows of a findings-style CSV, as objects. Totals, the kept-out block, the note row and the trailing blank are not findings.
const rowsOf = (text) => {
  const table = parseCsv(text); const head = table[0]; const at = head.indexOf('finding_id');
  return { head, rows: table.slice(1).filter((r) => REF.test(r[at] ?? '')).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]]))) };
};
// The report.md sections, by the number in their heading.
const sectionsOf = (md) => {
  const out = new Map(); let cur = null;
  for (const line of md.split('\n')) {
    const m = /^### (\d+)\. /.exec(line);
    if (m) { cur = Number(m[1]); out.set(cur, []); continue; }
    if (/^## /.test(line)) cur = null;
    else if (cur != null) out.get(cur).push(line);
  }
  return out;
};

test('P1 the internal id reaches no client-facing text: the client report page and every CSV in the packet', async () => {
  const { report, book, sources } = fixture({ marketplace: 'Amazon.com (SYNTHETIC)' });
  const token = 'ZZID_7f3a9c';
  const tagged = { ...report, findings: report.findings.map((f, i) => ({ ...f, id: `${token}_${i}:${f.id}` })) };
  // The token really is in the input, so the scan below is not vacuous: report.json is the machine file and keeps it.
  const json = reportJson(tagged, { book, generatedAt: GEN_AT });
  assert.ok(JSON.stringify(json).includes(token), 'the token never reached the report, so this test would prove nothing');
  const bundle = await buildBundle(tagged, { generatedAt: GEN_AT, sources });
  const csvs = readZip(bundle.zip).filter((e) => e.name.endsWith('.csv'));
  assert.ok(csvs.length >= 2, 'the packet carries CSVs to scan');
  for (const e of csvs) assert.ok(!new TextDecoder().decode(e.bytes).includes(token), `${e.name} carries the internal id`);
  assert.ok(!findingsCsv(tagged, { book, generatedAt: GEN_AT }).includes(token), 'findings.csv carries the internal id');
  assert.ok(!nextStepsCsv(tagged, { book, generatedAt: GEN_AT }).includes(token), 'next-steps.csv carries the internal id');
  const model = clientReportModel(tagged, { book, generatedAt: GEN_AT, meta: META });
  assert.ok(!clientReportMarkdown(model).includes(token), 'the client report page carries the internal id');
  assert.ok(!clientReportHtml(model).includes(token), 'the client report html carries the internal id');
  // And the cells that used to hold it hold the reference instead.
  const { rows } = rowsOf(findingsCsv(tagged, { book, generatedAt: GEN_AT }));
  assert.deepEqual(rows.map((r) => r.finding_id), rows.map((_, i) => `finding ${i + 1}`), 'a row does not carry its position');
  // The machine key is a salted hash, not a rearrangement of the id: no component of the id may appear in it in readable form.
  // P1 as first written would not have caught a "hash" that concatenated the SKU and the date.
  for (const r of rows) {
    assert.match(r.finding_key, /^fk1-[0-9a-f]{16}$/, `a row has no key or a key of the wrong shape: ${JSON.stringify(r.finding_key)}`);
    for (const part of String(token).toLowerCase().split(/[-_.:]+/).filter((x) => x.length > 2)) assert.ok(!r.finding_key.toLowerCase().includes(part), `the key carries "${part}" from the id`);
  }
  assert.equal(new Set(rows.map((r) => r.finding_key)).size, rows.length, 'two rows share a key');
});

test('P2 hostile ids: the reference is a position, the CSV stays whole, and nothing from an id is rendered', () => {
  const hostile = ['a\nb', '#x', 'a|b', '`c`', '<b>x</b>', '../up', 'a:b', 'x'.repeat(300), '', null, 7, 'finding 2'];
  const findings = hostile.map((id, i) => mkf(id, { sku: `SKU-${String.fromCharCode(65 + i)}`, money: i + 1 }));
  const rep = repOf(findings);
  const { head, rows } = rowsOf(findingsCsv(rep, {}));
  assert.equal(rows.length, hostile.length, 'a newline in an id split a row, or lost one');
  for (const r of rows) assert.equal(Object.keys(r).length, head.length, 'a row lost a cell');
  assert.deepEqual(rows.map((r) => r.finding_id), hostile.map((_, i) => `finding ${i + 1}`), 'a row does not carry its position');
  assert.equal(rows.filter((r) => r.finding_id === 'finding 2').length, 1, 'the id "finding 2" made a second reference 2');
  for (const r of rows) assert.match(r.finding_id, REF);
  const page = clientReportMarkdown(clientReportModel(rep, { book: BOOK, meta: META, generatedAt: GEN_AT }));
  assert.ok(!page.includes('<b>x</b>'), 'an id reached the client page as markup');
  assert.ok(!page.includes('x'.repeat(300)), 'a long id reached the client page');
  const html = clientReportHtml(clientReportModel(rep, { book: BOOK, meta: META, generatedAt: GEN_AT }));
  assert.ok(!html.includes('<b>x</b>'), 'an id reached the client html as markup');
});

test('P3 the number and the section move together: heading N in report.md and the row "finding N" are the same finding', () => {
  const base = ['SKU-A', 'SKU-B', 'SKU-C', 'SKU-D'].map((sku, i) => mkf(`ID-${i}`, { sku, money: i + 1 }));
  const orders = [base, [...base].reverse(), [base[2], base[0], base[3], base[1]]];
  assert.equal(findingsCsv(repOf(base), {}), findingsCsv(repOf(base), {}), 'two renders of the same input differ');
  for (const order of orders) {
    const rep = repOf(order);
    const { rows } = rowsOf(findingsCsv(rep, {}));
    const sections = sectionsOf(reportMarkdown(rep, { generatedAt: GEN_AT }));
    for (const r of rows) {
      const n = positionOf(r.finding_id);
      assert.ok(n != null, `${r.finding_id} is not a reference`);
      assert.ok(sections.has(n), `report.md has no section ${n} for ${r.finding_id}`);
      assert.ok(sections.get(n).join('\n').includes(`SKU ${r.sku}`), `section ${n} is not the row for ${r.sku}`);
    }
    assert.equal(sections.size, rows.length, 'report.md and findings.csv disagree about how many findings there are');
  }
});

test('P4 a pointer to a finding that is not in this report names no position and no id', () => {
  const rep = repOf([mkf('ID-A', { sku: 'SKU-A', money: 5, overlapsWith: 'ZZOTHERCLIENT_id' })]);
  const md = reportMarkdown(rep, { generatedAt: GEN_AT });
  assert.ok(!md.includes('ZZOTHERCLIENT_id'), 'an id from a finding that is not in this report appears');
  assert.match(md, /not in this report/);
  const sections = sectionsOf(md);
  for (const m of md.matchAll(/[Ff]inding (\d+)/g)) assert.ok(sections.has(Number(m[1])), `the report names finding ${m[1]}, which has no section`);
});

test('P5 a refused or a held finding keeps a reference, and its section says what is wrong with the figure', () => {
  const rep = repOf([
    mkf('ID-REFUSED', { sku: 'SKU-A', money: 1.005 }),
    mkf('ID-CLEAN', { sku: 'SKU-B', money: 5 }),
    mkf('ID-HELD', { sku: 'SKU-C', money: 4, claimState: 'needs_review', filingState: 'held', claimable: false }),
  ]);
  const { rows } = rowsOf(findingsCsv(rep, {}));
  const sections = sectionsOf(reportMarkdown(rep, { generatedAt: GEN_AT }));
  assert.deepEqual(rows.map((r) => r.finding_id), ['finding 1', 'finding 2', 'finding 3'], 'every finding has a reference, refused and held included');
  for (const r of rows) assert.ok(sections.get(positionOf(r.finding_id)).join('\n').includes(`SKU ${r.sku}`), `${r.finding_id} does not point at its own section`);
  const refused = sections.get(1).join('\n');
  assert.match(refused, /Money: not shown, because the finding carries a money figure that is not exact in whole minor units/, 'the section for a refused figure does not say the figure is refused');
  const held = sections.get(3).join('\n');
  assert.match(held, /a person needs to decide|needs review/i, 'the section for a held finding does not say a person has to decide');
});

test('P6 no "finding 0", no "1 findings", and past the detail cap the other findings are located', () => {
  for (const n of [0, 1, 2, 5]) {
    const rep = repOf(Array.from({ length: n }, (_, i) => mkf(`ID-${i}`, { sku: `SKU-${i}`, money: i + 1 })));
    const text = reportMarkdown(rep, { generatedAt: GEN_AT }) + findingsCsv(rep, {}) + nextStepsCsv(rep, {});
    assert.ok(!/\bfinding 0\b/i.test(text), `"finding 0" appears with ${n} findings`);
    assert.ok(!/\b1 findings\b/.test(text), `"1 findings" appears with ${n} findings`);
    if (n >= 2) assert.ok(!/\b(2|5) finding\b(?!s)/.test(text), `the plural is missing with ${n} findings`);
    assert.equal(rowsOf(findingsCsv(rep, {})).rows.length, n, `findings.csv has the wrong number of rows for ${n}`);
  }
  const rep = repOf(Array.from({ length: 5 }, (_, i) => mkf(`ID-${i}`, { sku: `SKU-${i}`, money: i + 1 })));
  const md = reportMarkdown(rep, { generatedAt: GEN_AT, detailCap: 2 });
  assert.match(md, /Findings 3 to 5/, 'past the detail cap the report does not say which findings are left out');
  assert.match(md, /findings\.csv/, 'past the detail cap the report does not say where the other findings are');
  assert.equal(sectionsOf(md).size, 2, 'the report wrote out a finding past the detail cap');
  const json = reportJson(rep, { generatedAt: GEN_AT, detailCap: 2 });
  assert.deepEqual(json.findings.map((f) => f.reference), ['finding 1', 'finding 2', 'finding 3', 'finding 4', 'finding 5'], 'report.json drops the reference past the detail cap');
});

test('P7 the same reference names the same finding in report.md, findings.csv, next-steps.csv and report.json', () => {
  const { report, book } = fixture({ marketplace: 'Amazon.com (SYNTHETIC)' });
  const opts = { book, generatedAt: GEN_AT };
  const rows = rowsOf(findingsCsv(report, opts)).rows;
  const nsRows = rowsOf(nextStepsCsv(report, opts)).rows;
  const json = reportJson(report, opts);
  const sections = sectionsOf(reportMarkdown(report, opts));
  assert.ok(rows.length >= 3, 'the fixture carries findings');
  assert.deepEqual(nsRows.map((r) => r.finding_id), rows.map((r) => r.finding_id), 'next-steps.csv numbers a different list from findings.csv');
  assert.deepEqual(json.findings.map((f) => f.reference), rows.map((r) => r.finding_id), 'report.json numbers a different list from findings.csv');
  for (const f of json.findings) {
    // CHANGED (F1, 6 December): report.json carries finding_key, not the engine's id. The office keys on the key, which is a
    // deterministic function of the id (text.js keyOf), so traceability survives and the client artifact holds no raw id.
    assert.ok(typeof f.finding_key === 'string' && f.finding_key.startsWith('fk1-'), 'report.json lost the key the office joins on');
    assert.equal(f.id, undefined, 'report.json carries the engine id again');
    assert.match(f.reference, REF, 'report.json lost the reference');
  }
  for (const r of rows) assert.ok(sections.has(positionOf(r.finding_id)), `report.md has no section for ${r.finding_id}`);
  // The join, not just the presence (parent, 6 December): an accountant's tool takes a key from a CSV and looks it up in report.json,
  // so the three artifacts must agree on which finding a key names. Presence alone would let each derive its own key and still look
  // correct on its own while every lookup returned nothing.
  const keys = (list) => [...new Set(list.map((x) => x.finding_key).filter(Boolean))].sort();
  const csvKeys = keys(rows), nsKeys = keys(nsRows), jsonKeys = keys(json.findings);
  assert.ok(csvKeys.length >= 3, 'vacuous: findings.csv carries no keys');
  assert.deepEqual(jsonKeys, csvKeys, 'report.json and findings.csv disagree on which finding a key names');
  assert.deepEqual(nsKeys, csvKeys, 'next-steps.csv and findings.csv disagree on which finding a key names');
  for (const r of rows) {
    const ns = nsRows.find((x) => x.finding_id === r.finding_id);
    if (ns) assert.equal(ns.finding_key, r.finding_key, `the same position names a different finding in the two CSVs: ${r.finding_id}`);
  }
});

test('P8 the overlap line names the target finding by its own position in each order', () => {
  const a = mkf('ID-A', { sku: 'SKU-A', money: 1 });
  const b = mkf('ID-B', { sku: 'SKU-B', money: 9 });
  const c = mkf('ID-C', { sku: 'SKU-C', money: 5, overlapsWith: 'ID-B' });
  for (const order of [[a, b, c], [c, b, a], [b, a, c]]) {
    const md = reportMarkdown(repOf(order), { generatedAt: GEN_AT });
    const line = md.split('\n').find((l) => /point at the same charge line/.test(l));
    assert.ok(line, 'the overlap line is missing');
    const named = [...line.matchAll(/[Ff]inding (\d+)/g)].map((m) => Number(m[1]));
    assert.ok(named.length >= 1, 'the overlap line names no position');
    const sections = sectionsOf(md);
    for (const n of named) assert.ok(sections.has(n), `the overlap line names finding ${n}, which has no section`);
    assert.ok(sections.get(named[0]).join('\n').includes('SKU SKU-B'), `the overlap line names finding ${named[0]}, which is not the target`);
  }
});
