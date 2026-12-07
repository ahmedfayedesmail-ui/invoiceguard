// A held code never reaches the seller as an UPPER_SNAKE word: not in the summary headline, report.md, the evidence pack or the page text.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, GEN_AT } from './d-helpers.js';
import { claimStateOf, buildBundle, readZip } from '../../src/report/index.js';
import { heldUntilText, HELD_UNTIL, HELD_UNTIL_GENERIC } from '../../src/report/state.js';
import { GATE_REASON_CODES } from '../../src/gate/apply.js';
import { summaryOf } from '../../src/report/summary.js';

const dec = (ents, n) => new TextDecoder().decode(ents.find((e) => e.name === n).bytes);
const CODES = ['HELD_CLAIM_ATTACH', 'HELD_CLAIM_REPORT_MISSING', 'HELD_CLAIM_WINDOW_CONFLICT', 'HELD_OVERLAP', 'HELD_REPORT_DATE_UNREADABLE', 'HELD_CURRENCY_UNKNOWN', 'HELD_CONFIDENCE_UNSPECIFIED', 'HELD_UNLINKED_REVERSAL', 'HELD_PACK_DERIVED', 'HELD_REFERRAL_CATEGORY', 'HELD_LOW_BASELINE', 'HELD_SOMETHING_THE_GATE_ADDS_LATER'];
const SNAKE = /\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g;

async function surfaces(code) {
  const base = fixture({});
  let done = false;
  const report = { ...base.report, findings: base.report.findings.map(({ deadline: _d, ...f }) => {
    if (done || claimStateOf(f) !== 'claimable' || typeof f.money !== 'number') return f;
    done = true; return { ...f, reasons: [...(f.reasons ?? []), { code, text: 'a plain reason sentence' }] };
  }) };
  assert.ok(done, 'vacuous: no claimable finding with money');
  const ents = readZip((await buildBundle(report, { generatedAt: GEN_AT, sources: base.sources })).zip);
  const names = ents.map((e) => e.name).filter((n) => /^report\.md$|evidence|case/i.test(n));
  const sum = summaryOf(report, { book: base.book, generatedAt: GEN_AT });
  const out = { summary: Object.values(sum.byCurrency).map((b) => b.headline).join('\n') };
  for (const n of names) out[n] = dec(ents, n);
  return out;
}

// A held finding whose only hold is a blank key used to fall to the generic "the hold named on each finding is cleared",
// which tells the seller nothing about what the file is missing. The sentence names the fields the gate can find blank,
// and every hold code the gate can emit has words of its own, so a new hold cannot land on the generic sentence again.
test('a finding held only for a blank key says what the file leaves blank, and no hold code falls back to the generic words', () => {
  const text = heldUntilText(['HELD_MISSING_KEY']);
  assert.notEqual(text, HELD_UNTIL_GENERIC, 'the blank-key hold falls back to the generic sentence');
  assert.match(text, /settlement id/, 'the words do not name the fields the file leaves blank: ' + text);
  assert.match(text, /currency/);
  const missing = Object.values(GATE_REASON_CODES).filter((c) => c.startsWith('HELD_') && !Object.hasOwn(HELD_UNTIL, c));
  assert.deepEqual(missing, [], 'these hold codes the gate can emit have no words of their own: ' + missing.join(', '));
});

for (const code of CODES) {
  test(`held code ${code} is never printed on the summary, report.md or evidence`, async () => {
    const s = await surfaces(code);
    assert.ok(Object.keys(s).length >= 3, 'expected summary, report.md and an evidence file');
    let held = 0;
    for (const [name, text] of Object.entries(s)) {
      if (/held until/.test(text)) held++;
      const hits = [...new Set(text.replaceAll('\\', '').match(SNAKE) ?? [])].filter((c) => c.startsWith('HELD_'));
      assert.deepEqual(hits, [], `${name} prints a raw held code: ${text.split("\n").filter((l) => l.includes(hits[0] ?? "\u0000")).join(" // ").slice(0, 400)}`);
    }
    assert.ok(held >= 1, 'vacuous: no surface carried a held sentence');
  });
}
