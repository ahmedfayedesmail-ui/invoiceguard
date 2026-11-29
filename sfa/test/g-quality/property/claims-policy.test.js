// Workstream G: the claims policy (docs/product/what-we-claim.md; the machine-readable list beside it in
// docs/product/forbidden-claims.json, branch feat/sfa-v2-rules). The list is the assertion and the doc is
// the reasoning behind it.
//
// This sweep covers the REPORT half of the seller-visible surface: every string the markdown, the CSV
// evidence files, the case text and the JSON carry, from one run. That half is enumerable in one place, so
// it is asserted here. The PAGE half is not enumerable in source - web/i18n is empty and the rendered
// strings live inline across web/app.js, web/pages and web/ui - so it is collected from the rendered DOM
// by the browser sweep instead, and this file says so rather than pretending to cover it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import {
  reportMarkdown, findingsCsv, nextStepsCsv, reportJson, evidenceCsv, caseText, manifestText,
} from '../../../src/report/index.js';
import { fixture } from '../../d-report/d-helpers.js';

const LIST_PATH = new URL('../../../docs/product/forbidden-claims.json', import.meta.url);

// The report owner's deliberate negations. They are the most honest sentences in the product ("a total of
// zero means 'not computed', not 'nothing is wrong'"), so they are removed before the scan instead of
// being allowed to fail it. A sweep that cannot tell a refusal from the claim it refuses is useless.
const NEGATIONS = [/not\s+['"`]nothing is wrong['"`]/gi, /does not show that nothing is wrong/gi];

// Every writer that produces text a seller can read from one run. A writer that throws on this fixture is
// reported by name rather than skipped: a surface we cannot render is a surface we cannot prove.
const renderAll = () => {
  const { report, sources } = fixture();
  const opts = { sources, generatedAt: '2026-11-29T05:00:00.000Z' };
  const out = [];
  for (const [name, fn] of [
    ['report.md', reportMarkdown],
    ['findings.csv', findingsCsv],
    ['next-steps.csv', nextStepsCsv],
    ['report.json', (r, o) => JSON.stringify(reportJson(r, o))],
    ['evidence.csv', evidenceCsv],
    ['case text', caseText],
    ['manifest', (r, o) => manifestText({ generatedAt: o.generatedAt, report: r, files: [], inputs: [], integrity: {}, totals: { byCurrency: {} } })],
  ]) {
    try { out.push([name, String(fn(report, opts) ?? '')]); } catch (e) { out.push([name, null, String(e.message ?? e)]); }
  }
  return out;
};

const strip = (text) => NEGATIONS.reduce((acc, n) => acc.replace(n, ' '), text);

// V5 is the one rule whose note allows the words in a sentence that also says the deadline is unconfirmed:
// "No deadline is known from this data ... this tool does not know the real Amazon window" is the honest
// sentence the policy asks for, and a substring match on "deadline is" reads it as the claim it refuses.
// The exemption is per sentence, so the words are still caught anywhere they appear as a verdict.
const ALLOW = {
  V5: /(not (known|confirmed)|unknown|unconfirmed|does not know|we have not confirmed|no deadline)/i,
  // V4's strings are about Amazon's rates. The manifest says the evidence files are "unchanged since this
  // MANIFEST.txt was written", which is a statement about hashes and not about rates; a bare substring list
  // reads it as the claim V4 refuses. Reported to the list's owner as a scope gap - the fix belongs in the
  // list (a scope on V4, the way V5 has a note), not in a permanently growing set of exemptions here.
  V4: /unchanged since this MANIFEST\.txt was written/i,
};

/** Every forbidden string that appears in one text, for the rules that apply to a marketplace. */
const hitsIn = (text, rules, marketplaces = []) => {
  const body = strip(text).toLowerCase();
  const sentences = body.split(/(?<=[.!?])\s+|\n+/);
  const hits = [];
  for (const rule of rules) {
    if (rule.match === 'regex_applies_to_marketplaces' && !rule.marketplaces.some((m) => marketplaces.includes(m))) continue;
    for (const s of rule.strings ?? []) {
      const needle = String(s).toLowerCase();
      const found = sentences.some((sentence) => sentence.includes(needle) && !(ALLOW[rule.id]?.test(sentence) ?? false));
      if (found) hits.push(`${rule.id} "${s}"`);
    }
  }
  return hits;
};

const todoReason = 'waits for the rules branch to land docs/product/forbidden-claims.json (feat/sfa-v2-rules); the list is the assertion and this tree does not carry it';

test('the report half of the seller-visible surface carries no forbidden claim', { todo: todoReason }, () => {
  assert.ok(existsSync(LIST_PATH), `the claims list is not in this tree: ${LIST_PATH.pathname} - the sweep has nothing to assert against`);
  const { rules } = JSON.parse(readFileSync(LIST_PATH, 'utf8'));
  assert.ok(Array.isArray(rules) && rules.length >= 5, 'the list is a real list');

  const rendered = renderAll();
  const broken = rendered.filter(([, text]) => text === null);
  assert.deepEqual(broken.map(([n, , why]) => `${n}: ${why}`), [], 'every seller-visible writer renders');

  // The scanner must be able to fail, or this test proves nothing. Plant a forbidden string and require it.
  const planted = hitsIn('Your fees are correct and everything checks out.', rules);
  assert.ok(planted.some((h) => h.startsWith('V1')), 'the scanner catches a planted V1 claim');
  assert.ok(planted.length >= 2, 'and more than one of them');

  const marketplaces = [...new Set((rendered.find(([n]) => n === 'report.json')?.[1] ? JSON.parse(rendered.find(([n]) => n === 'report.json')[1]).findings ?? [] : []).map((f) => String(f.marketplace ?? '').toUpperCase()))];
  const total = rendered.reduce((n, [, t]) => n + t.length, 0);
  assert.ok(total > 5000, `the rendered surface is substantial (${total} chars)`);

  const hits = rendered.flatMap(([name, text]) => hitsIn(text, rules, marketplaces).map((h) => `${name}: ${h}`));
  assert.deepEqual(hits, [], `forbidden claims in the report surface (marketplaces: ${marketplaces.join(',') || 'none'}):\n  ${hits.join('\n  ')}`);
});

test('the negations the report is allowed to make survive the sweep', { todo: todoReason }, () => {
  assert.ok(existsSync(LIST_PATH), 'the claims list is not in this tree - the exemption check has nothing to compare against');
  const { rules } = JSON.parse(readFileSync(LIST_PATH, 'utf8'));
  const allowed = "A total of zero for them means 'not computed', not 'nothing is wrong'.";
  assert.deepEqual(hitsIn(allowed, rules), [], 'the report owner\'s deliberate negation is not read as the claim it refuses');
  assert.ok(hitsIn('No errors found in your fees.', rules).length >= 1, 'and the plain form still fails');
});
