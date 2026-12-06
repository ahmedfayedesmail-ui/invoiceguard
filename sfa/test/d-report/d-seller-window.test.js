// A date the seller typed prints only with the engine's basis sentence (this tool does not know the real window), the seller's note stays apart,
// and a finding whose engine window is not_researched is rendered everywhere without a claim about the real window.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, GEN_AT } from './d-helpers.js';
import { buildBundle, readZip, nextStep } from '../../src/report/index.js';
import { NOTE_LABEL, keyOf } from '../../src/report/text.js';

const MARK = 'zqxsellerwin77';
const build = async () => {
  const { runAudit } = await import('../../src/engine.js');
  const base = fixture({});
  const all = runAudit({ ...base.input, claimWindow: { days: 60, asOf: '2026-10-20', source: MARK } });
  const entered = all.findings.filter((f) => f.deadline?.sellerEntered === true);
  const notResearched = all.findings.filter((f) => f.window?.status === 'not_researched');
  assert.ok(entered.length >= 2, 'vacuous: no seller-entered deadline from the engine');
  assert.ok(notResearched.length >= 1, 'vacuous: no not_researched window from the engine');
  const ents = readZip((await buildBundle({ ...base.report, findings: all.findings }, { generatedAt: GEN_AT, sources: base.sources })).zip);
  const dec = (n) => new TextDecoder().decode(ents.find((e) => e.name === n).bytes);
  const json = JSON.parse(dec('report.json')); const texts = entered.map((f) => json.findings.find((x) => x.finding_key === keyOf(f.id))?.nextStep.deadlineText ?? '');
  assert.ok(texts.some((t) => /you entered passed/.test(t)) && texts.some((t) => /you entered ends/.test(t)), 'vacuous: need one passed and one open date in the rendered report');
  return { all, entered, ents, dec, json, md: dec('report.md') };
};

test('every seller-entered date, open or passed, prints with the engine basis sentence in report.json and report.md', async () => {
  const { entered, json, md } = await build();
  for (const f of entered) {
    const jf = json.findings.find((x) => x.finding_key === keyOf(f.id)); assert.ok(jf, `${f.rule}: in report.json`);
    assert.ok(jf.nextStep.deadlineText.includes(f.deadline.basis), `${f.rule}: deadlineText lacks the basis sentence`);
    assert.match(jf.nextStep.deadlineText, new RegExp(`window you entered (passed|ends) on ${f.deadline.date}`), `${f.rule}: wording`);
    assert.equal(jf.deadline?.sellerEntered ?? jf.nextStep.deadline?.sellerEntered, true, `${f.rule}: sellerEntered travels`);
    assert.ok(!jf.nextStep.deadlineText.includes(MARK), `${f.rule}: the note is inside our sentence`);
  }
  assert.ok(md.includes('does not know Amazon\'s real window'), 'report.md lacks the basis sentence');
  for (const l of md.split('\n')) if (l.includes(MARK)) assert.ok(l.includes(NOTE_LABEL), `the note is on a line without its label: ${l.slice(0, 80)}`);
});

test('a dated line in report.md that says "you entered" always has the basis sentence in the same finding block', async () => {
  const { md } = await build();
  const blocks = md.split(/\n(?=#{2,4} )/);
  let seen = 0;
  for (const b of blocks) if (/window you entered (passed|ends) on/.test(b)) { seen++; assert.ok(b.includes("does not know Amazon's real window"), `block lacks the basis: ${b.split("\n").filter((l) => /you entered/.test(l)).join(" | ")}`); }
  assert.ok(seen >= 2, 'vacuous');
});

test('not_researched findings: no renderer states a researched window or a settled one', async () => {
  const { all, json } = await build();
  for (const f of all.findings.filter((x) => x.window?.status === 'not_researched')) {
    const jf = json.findings.find((x) => x.finding_key === keyOf(f.id));
    assert.ok(jf, `${f.rule}: present`);
    assert.ok(!/Amazon pages we hold state this window as settled/.test(jf.nextStep.deadlineText), `${f.rule}: says settled`);
    assert.ok(!/read from the cited source/.test(jf.nextStep.deadlineText), `${f.rule}: says a source window`);
    if (!f.deadline) assert.match(jf.nextStep.deadlineText, /not confirmed a deadline/, `${f.rule}: no-deadline wording`);
  }
});

test('a deadline that is not seller-entered never reads "you entered"; a missing flag is not seller-entered', () => {
  const r = nextStep({ rule: 'D1', marketplace: 'Amazon.com', deadline: { date: '2099-01-01', windowPassed: false, basis: 'engine basis sentence.' } });
  assert.ok(!/you entered/.test(r.deadlineText), r.deadlineText);
  assert.ok(r.deadlineText.includes('engine basis sentence.'));
  const s = nextStep({ rule: 'D1', marketplace: 'Amazon.com', deadline: { date: '2099-01-01', windowPassed: true, sellerEntered: true, basis: 'engine basis sentence.' } });
  assert.match(s.deadlineText, /window you entered passed on 2099-01-01/); assert.ok(s.deadlineText.includes('engine basis sentence.'));
});
