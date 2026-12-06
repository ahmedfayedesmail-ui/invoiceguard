// Parent ruling (decision 2, 22:38): humans get words, machines get codes, and the two must never disagree about which rule
// it is, so both come from RULE_LABELS. The client markdown spells the label; findings.csv, accounting-findings.csv and
// report.json keep the code. Where no label exists the code stands in, so nothing is silently lost.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cases } from '../integration/golden-cases.js';
import { runAudit } from '../../src/engine.js';
import { reportMarkdown, findingsCsv } from '../../src/export.js';
import { reportJson } from '../../src/report/report-json.js';
import { RULE_LABELS, ruleWords } from '../../src/engine/derive/coverage.js';

const CODE = /\bD(?:10|[1-9])\b/;

test('the client markdown carries no rule code in any golden case', () => {
  const offenders = [];
  for (const c of cases()) {
    const r = runAudit(c.input);
    if (!r.ok) continue;
    for (const line of reportMarkdown(r).split('\n')) if (CODE.test(line)) offenders.push(`${c.name}: ${line.trim().slice(0, 160)}`);
  }
  assert.deepEqual(offenders.slice(0, 6), [], `${offenders.length} client lines still show a rule code`);
});

test('the machine files keep the code, so the two never disagree', () => {
  const c = cases().find((x) => x.name === 'corpus-1004');
  const r = runAudit(c.input);
  assert.ok(r.ok);
  const csv = findingsCsv(r);
  assert.match(csv, /(?:^|,)D7(?:,|$)/m, 'findings.csv lost the rule code');
  const json = JSON.stringify(reportJson(r));
  assert.ok(json.includes('"rule":"D7"') || json.includes('"rule": "D7"'), 'report.json lost the rule code');
});

test('every rule the report can name has a label, and a rule with no label falls back to its code', () => {
  for (const rule of ['D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10']) assert.ok(RULE_LABELS[rule], `${rule} has no seller-facing label`);
  assert.equal(ruleWords('D7'), RULE_LABELS.D7);
  assert.equal(ruleWords('D99'), 'D99', 'a rule with no label must fall back to the code, never to a made-up name');
  assert.equal(ruleWords(null), 'a check this report does not name');
});
