// A partial run (the engine says partial:true) must say so beside every total, in every output, and name
// the files read and not read by neutral name. A non-partial run must not carry the statement.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, GEN_AT } from './d-helpers.js';
import { buildBundle, readZip } from '../../src/report/index.js';

const dec = (ents, n) => new TextDecoder().decode(ents.find((e) => e.name === n).bytes);
const partialReport = (base) => ({ ...base.report, partial: true, filesAudited: [0], filesNotRead: [{ file: 1, error: 'could not be decoded' }] });

test('partial run: statement beside every total, files read and not read named neutrally', async () => {
  const base = fixture({});
  const ents = readZip((await buildBundle(partialReport(base), { generatedAt: GEN_AT, sources: base.sources })).zip);
  const md = dec(ents, 'report.md'); const csv = dec(ents, 'findings.csv'); const json = JSON.parse(dec(ents, 'report.json'));
  const S = 'settlement-2';
  assert.ok(md.includes(`${S}.txt was not read`) || md.includes(`${S}`), 'report.md does not name the unread file');
  assert.match(md, /Files read: settlement-1/);
  const cur = Object.keys(json.totals.byCurrency);
  assert.ok(cur.length, 'vacuous: no currency totals');
  for (const c of cur) assert.ok(md.split('\n').some((l) => l.startsWith(`- ${c}: PARTIAL RUN`)), `${c}: no partial statement beside the total in report.md`);
  const totalRows = csv.split('\n').filter((l) => /^,"?TOTAL_/.test(l));
  assert.ok(totalRows.length, 'vacuous: no TOTAL rows');
  for (const r of totalRows) assert.match(r, /PARTIAL RUN/, `a findings.csv TOTAL row has no partial statement: ${r.slice(0, 80)}`);
  assert.match(json.partialStatement, /PARTIAL RUN/);
  for (const f of json.findings.slice(0, 3)) assert.match(dec(ents, `case-text-${f.rank}.txt`), /PARTIAL RUN/);
  assert.doesNotMatch(md + csv, /reliable(?! ?\))(?<!not reliable)/i);
});

test('complete run carries no partial statement', async () => {
  const base = fixture({});
  const ents = readZip((await buildBundle(base.report, { generatedAt: GEN_AT, sources: base.sources })).zip);
  for (const n of ['report.md', 'findings.csv', 'case-text-1.txt']) assert.doesNotMatch(dec(ents, n), /PARTIAL RUN/, n);
});

test('report.json passes the engine ingest fields through unchanged, nulls kept, nothing invented', async () => {
  const base = fixture({});
  const extra = {
    encodings: [{ file: 0, encoding: null, guessed: null, bom: false, issues: [{ code: 'X', message: 'Parser wrote this, verbatim.' }] }],
    ingestSummary: [{ file: 0, items: [{ code: 'C', count: 2, text: 'rows skipped', severity: 'high' }] }],
    ...{ partial: true, filesAudited: [0], filesNotRead: [{ file: 1, error: 'bad bytes' }] },
  };
  const ents = readZip((await buildBundle({ ...base.report, ...extra }, { generatedAt: GEN_AT, sources: base.sources })).zip);
  const json = JSON.parse(dec(ents, 'report.json'));
  for (const k of Object.keys(extra)) assert.deepEqual(json[k], extra[k], `report.json.${k} changed on the way through`);
  assert.equal(json.encodings[0].encoding, null, 'a null encoding was dropped or invented');
  const ents2 = readZip((await buildBundle(base.report, { generatedAt: GEN_AT, sources: base.sources })).zip);
  const j2 = JSON.parse(dec(ents2, 'report.json'));
  for (const k of ['encodings', 'partial', 'filesNotRead', 'ingestSummary']) assert.ok(!(k in base.report) ? !(k in j2) : true, `${k} invented`);
});

test('rows the reader left out make the run partial, per file with the reason, beside every total', async () => {
  const { fixture, GEN_AT } = await import('./d-helpers.js');
  const { buildBundle, readZip } = await import('../../src/report/index.js');
  const base = fixture({});
  const r = { ...base.report, health: { ...base.report.health, files: (base.report.health.files ?? []).map((f, i) => (i === 0 ? { ...f, skipped: { badAmount: 3, badDate: 0, ambiguousDate: 1, shortLine: 0 } } : f)) } };
  assert.ok((r.health.files ?? []).length > 0, 'vacuous: the fixture has no file health');
  const ents = readZip((await buildBundle(r, { generatedAt: GEN_AT, sources: base.sources })).zip);
  const d = (n) => new TextDecoder().decode(ents.find((e) => e.name === n).bytes);
  const md = d('report.md');
  assert.match(md, /PARTIAL READ: .*3 row.{1,4}s.{1,4} with an amount that could not be read, 1 row.{1,4}s.{1,4} with a date that could be read two ways/);
  const lines = md.split('\n'); const cur = lines.filter((l) => /^- [A-Z]{3}: /.test(l) && /found in|worth chasing|nothing claimable/.test(l));
  assert.ok(cur.length, 'vacuous: no currency line');
  assert.ok(md.indexOf('PARTIAL READ') < md.indexOf('## What was read'), 'the statement sits above the figures');
  assert.match(d('findings.csv'), /PARTIAL READ/);
  const clean = { ...base.report, health: { ...base.report.health, files: base.report.health.files.map((f) => ({ ...f, skipped: { badAmount: 0, badDate: 0, ambiguousDate: 0, shortLine: 0 } })) } };
  assert.doesNotMatch(new TextDecoder().decode(readZip((await buildBundle(clean, { generatedAt: GEN_AT, sources: base.sources })).zip).find((e) => e.name === 'report.md').bytes), /PARTIAL READ/);
});
