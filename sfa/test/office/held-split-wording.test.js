// A held split must not say what the record does not hold (red team, pass 2, break 2). Two files carry one settlement, BOTH have a readable
// summary row, their lines together add to the total they state. Every place a person reads must say that completeness is unproven, and none may
// say a summary row is missing, that a file does not add up, or that the audit is not reliable, or give the remedy for a missing summary row.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runCheck } from '../../src/server/check-run.js';
import { notCheckedLedger, notCheckedLines } from '../../src/office/not-checked.js';
import { tsv, run, rep } from '../a-engine/redteam/gen.mjs';

const enc = (t) => new TextEncoder().encode(t);
const strings = (o, out = []) => { if (typeof o === 'string') out.push(o); else if (o && typeof o === 'object') for (const v of Object.values(o)) strings(v, out); return out; };
const FALSE_CLAIMS = [
  [/no (file had a )?readable summary (row|total)/i, 'says a summary row or total is missing'],
  [/marked not reliable|is not reliable/i, 'says the audit is not reliable'],
  [/(download|re-download)[^.]{0,60}(again )?with (its|their) summary rows?/i, 'gives the remedy for a missing summary row'],
];
const L = run([...rep(3, 5), ...rep(3.5, 5)], 'AAA', 0, 1);
const T = L.reduce((s, r) => s + Math.round(parseFloat(r.amount) * 100), 0) / 100;
const files = [tsv(L.slice(0, 5), { total: T }), tsv(L.slice(5), { total: T })];

test('a held split: no sentence anywhere says a summary row is missing or a file does not add up', async () => {
  const out = await runCheck({ settlements: files.map((t) => ({ bytes: enc(t) })), events: [], generatedAt: '2026-11-05T10:00:00.000Z' });
  assert.equal(out.ok, true);
  const report = out.report;
  const places = {
    blindSpots: strings(report.blindSpots),
    healthDataQuality: strings(report.health?.dataQuality),
    findingsNextStep: strings((report.findings || []).map((f) => f.nextStep)),
    findingsReasons: strings((report.findings || []).map((f) => [f.confidence, f.reasons])),
    totalsExcluded: strings(report.totals?.excluded),
    notChecked: notCheckedLines(notCheckedLedger(report, null)),
  };
  const bad = [];
  for (const [where, list] of Object.entries(places)) for (const t of list) for (const [re, why] of FALSE_CLAIMS) if (re.test(t)) bad.push(`${where}: ${why}: ${t.slice(0, 160)}`);
  // Owner ruling: for a part that states the whole total, "the file's own lines do not equal the total it states" is TRUE and may stay, but only as a
  // statement about a PART of a SET: it must name the part and the set, must not be presented as the audit being unreliable, and carries no re-download remedy.
  const NOT_ADD = /(do(es)? not|did not) (add up|equal|match)[^.]{0,80}(total|states?)|lines do not (add up|equal)/i;
  const NAMES_SET = /(part of|parts of|a set|the set|more than one file|other files?|files? \d+ and \d+)/i;
  for (const [where, list] of Object.entries(places)) for (const t of list) if (NOT_ADD.test(t) && !/lines together add to/i.test(t)) {
    if (!NAMES_SET.test(t)) bad.push(`${where}: says a file does not add up without naming the part and the set: ${t.slice(0, 160)}`);
    if (/(re-?download|download)[^.]{0,60}summary row/i.test(t)) bad.push(`${where}: a part-total sentence carries the re-download remedy: ${t.slice(0, 160)}`);
  }
  assert.deepEqual(bad, [], 'false sentences on a held split');
  // the true sentence is there: the lines match the stated total and nothing says the files are all of it
  assert.ok(places.healthDataQuality.some((t) => /which matches/.test(t) && /nothing in the files says they are all of it/.test(t)));
  // the stale reason the held state carries when the confidence label was overwritten
  assert.ok(!places.findingsReasons.some((t) => /no recognised confidence label/i.test(t)), 'a held split carries HELD_CONFIDENCE_UNSPECIFIED');
});

test('control: a file with NO summary row still says so (the wording is kept where it is true)', async () => {
  const noSummary = (t) => { const a = t.split('\n'); a.splice(1, 1); return a.join('\n'); };
  const out = await runCheck({ settlements: [{ bytes: enc(noSummary(tsv(L, {}))) }], events: [], generatedAt: '2026-11-05T10:00:00.000Z' });
  assert.equal(out.ok, true);
  const all = [...strings(out.report.blindSpots), ...strings(out.report.health?.dataQuality), ...notCheckedLines(notCheckedLedger(out.report, null))];
  assert.ok(all.some((t) => /no (file had a )?readable summary (row|total)|no summary/i.test(t)), 'the no-summary wording disappeared');
});
