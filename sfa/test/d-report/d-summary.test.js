// "In short" is one computation (summaryOf); report.md renders it. And no generated text turns "not flagged" into "correct".
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, GEN_AT } from './d-helpers.js';
import { buildBundle, readZip, summaryOf, deriveTotals } from '../../src/report/index.js';
import { exportView } from '../../src/report/view.js';

const dec = (ents, n) => new TextDecoder().decode(ents.find((e) => e.name === n).bytes);

test('summaryOf equals the report.json totals, adds no figure, and report.md renders it', async () => {
  const base = fixture({});
  const s = summaryOf(base.report, { book: base.book, generatedAt: GEN_AT });
  const ents = readZip((await buildBundle(base.report, { generatedAt: GEN_AT, sources: base.sources })).zip);
  const json = JSON.parse(dec(ents, 'report.json')); const md = dec(ents, 'report.md');
  const curs = Object.keys(s.byCurrency);
  assert.ok(curs.length, 'vacuous: no currency in the summary');
  for (const cur of curs) {
    const c = s.byCurrency[cur]; const t = json.totals.byCurrency[cur];
    assert.equal(c.claimable.minor, t.claimable.minor, `${cur}: summary claimable differs from report.json`);
    assert.equal(c.notClaimed.minor, t.needsReview.minor, `${cur}: summary not-claimed differs from report.json`);
    assert.equal(c.parts.reduce((n, p) => n + p.minor, 0), c.claimable.minor, `${cur}: the parts do not add to the claimable figure`);
    assert.ok(md.includes(c.headline), `${cur}: report.md does not print the summary headline`);
    assert.equal(c.mixed, c.parts.length > 1);
  }
  const inShort = md.indexOf('## In short'); assert.ok(inShort >= 0 && inShort < md.indexOf('## What was read'));
  void deriveTotals; void exportView;
});

test('no generated markdown turns an absence of findings into a verdict of correctness', async () => {
  // Explicit negations are allowed on purpose, not by accident: "does not show that nothing is wrong" and "not 'nothing is wrong'" are the honest wording
  // (coverage.js, report.md) and must not be punished. Only the affirmative form is a verdict of correctness.
  const BAD = [/no errors? (were )?found/i, /fees? (are|is) correct/i, /everything checks out/i, /all fees? (are )?verified/i, /fees? (are|is) (all )?(fine|right|accurate)/i, /no (problems|issues|mistakes) (were )?found/i, /(?<!does not show that )(?<!not ')nothing (is )?wrong/i, /matches amazon/i, /amazon (says|requires)/i];
  const base = fixture({});
  const variants = [base.report, { ...base.report, findings: [], totalsByCurrency: {} }, { ...base.report, findings: base.report.findings.map(({ deadline: _d, ...f }) => f) }];
  for (const r of variants) {
    const ents = readZip((await buildBundle(r, { generatedAt: GEN_AT, sources: base.sources })).zip);
    for (const e of ents) {
      if (!/\.(md|txt|csv)$/.test(e.name)) continue;
      const text = new TextDecoder().decode(e.bytes);
      for (const re of BAD) assert.ok(!re.test(text), `${e.name} says "${text.slice(Math.max(0, text.search(re) - 60), text.search(re) + 40)}", which reads a missing finding as correct`);
    }
  }
});

// The research owner's machine-checkable list (docs/product/forbidden-claims.json, on the rules branch until integration).
// Run for US, ES and DE. V5 (deadline wording) applies to ES and DE only and is allowed only beside an "unconfirmed" statement.
import { existsSync, readFileSync } from 'node:fs';
test('forbidden-claims.json: no listed string in any bundle text, per marketplace', async () => {
  const path = [process.env.FORBIDDEN_CLAIMS, 'docs/product/forbidden-claims.json', '../docs/product/forbidden-claims.json'].find((p) => p && existsSync(p));
  if (!path) { console.log('SKIP forbidden-claims.json not on this branch yet; the inline sweep above still runs'); return; }
  const rules = JSON.parse(readFileSync(path, 'utf8')).rules;
  const base = fixture({});
  let scanned = 0;
  for (const mk of ['US', 'ES', 'DE']) {
    const r = { ...base.report, findings: base.report.findings.map((f) => ({ ...f, marketplace: mk })) };
    const ents = readZip((await buildBundle(r, { generatedAt: GEN_AT, sources: base.sources })).zip);
    for (const e of ents) {
      if (!/\.(md|txt|csv)$/.test(e.name)) continue;
      const text = new TextDecoder().decode(e.bytes); const low = text.toLowerCase(); scanned++;
      for (const rule of rules) {
        if (rule.match === 'regex_applies_to_marketplaces' && !(rule.marketplaces ?? []).includes(mk)) continue;
        for (const s of rule.strings ?? []) {
          const at = low.indexOf(String(s).toLowerCase());
          if (at < 0) continue;
          const ctx = low.slice(Math.max(0, at - 160), at + 160);
          if (rule.id === 'V5' && /unconfirmed|not confirmed|have not confirmed|could not confirm/.test(ctx)) continue;
          assert.fail(`${mk} ${e.name} contains the ${rule.id} string "${s}": ...${text.slice(Math.max(0, at - 60), at + 60).replace(/\n/g, ' ')}...`);
        }
      }
    }
  }
  assert.ok(scanned >= 6, 'vacuous: too few files scanned');
});
