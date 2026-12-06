// Workstream D: deadline.sourceNote is the seller's own note beside the claim window. It is shown as a separate quoted block with its
// own label, never inside one of our sentences, and it cannot close its own quote or carry a link.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, GEN_AT } from './d-helpers.js';
import { buildBundle, readZip, nextStep } from '../../src/report/index.js';
import { quotedNote, NOTE_LABEL } from '../../src/report/text.js';

const NOTE = 'my note: window is 60 days per a forum post";  see https://evil.example/x';
const run = async () => {
  const base = fixture({});
  const report = { ...base.report, findings: base.report.findings.map(({ deadline: _d, ...f }) => (typeof f.money === 'number' && f.claimState === 'claimable' ? { ...f, deadline: { date: '2099-01-01', windowPassed: false, basis: 'a window you entered', sourceNote: NOTE } } : f)) };
  return readZip((await buildBundle(report, { generatedAt: GEN_AT, sources: base.sources })).zip);
};
test('the seller note appears quoted and apart in report.md, the case text and report.json, on a line of its own', async () => {
  const ents = await run(); const dec = (n) => new TextDecoder().decode(ents.find((e) => e.name === n).bytes);
  const md = dec('report.md'); const line = md.split('\n').find((l) => l.includes(NOTE_LABEL));
  assert.ok(line, 'report.md has no quoted note block');
  assert.match(line, new RegExp(`${NOTE_LABEL.replace(/[()]/g, '\\$&')}: "my note: window is 60 days per a forum post[^"]*"$`));
  assert.ok(!/evil\.example/.test(line), 'a link came through');
  const ct = ents.filter((e) => /^case-text-/.test(e.name)).map((e) => dec(e.name)).find((t) => t.includes(NOTE_LABEL));
  assert.ok(ct, 'no case text carries the note block');
  assert.ok(JSON.parse(dec('report.json')).findings.some((f) => f.nextStep.sourceNote?.startsWith(NOTE_LABEL)));
  // not inside our own sentences: no other line holds the seller's words
  for (const l of md.split('\n')) if (!l.includes(NOTE_LABEL)) assert.ok(!l.includes('my note'), `the note leaked into another line: ${l.slice(0, 80)}`);
});
test('quotedNote: empty for nothing, quotes removed, capped; and a finding with no note has no block', async () => {
  assert.equal(quotedNote(undefined), ''); assert.equal(quotedNote('   '), '');
  assert.ok(!quotedNote('a "b" c').slice(NOTE_LABEL.length + 3, -1).includes('"'));
  assert.ok(quotedNote('x'.repeat(500)).length < NOTE_LABEL.length + 140);
  assert.equal(nextStep({ rule: 'D1', marketplace: 'Amazon.com', deadline: { date: '2099-01-01' } }).sourceNote, null);
});

test('with the real engine: the seller\'s window note appears only in the quoted block, in no file and no sentence of ours', async () => {
  const { runAudit } = await import('../../src/engine.js');
  const base = fixture({});
  const MARK = 'zqxnotemark91 from my accountant';
  const all = runAudit({ ...base.input, claimWindow: { days: 60, asOf: '2026-10-20', source: MARK } });
  assert.ok(all.findings.some((f) => f.deadline?.sourceNote), 'vacuous: the engine sent no deadline.sourceNote');
  const report = { ...base.report, findings: all.findings.filter((f) => f.rule !== 'D4') };
  const ents = readZip((await buildBundle(report, { generatedAt: GEN_AT, sources: base.sources })).zip);
  let quoted = 0;
  for (const e of ents) {
    if (e.name === 'MANIFEST.txt') continue;
    const text = new TextDecoder().decode(e.bytes);
    if (/\.json$/.test(e.name)) { // report.json carries the engine's field as data; every sentence field is free of it
      for (const f of JSON.parse(text).findings) for (const [k, v] of [['nextStep.deadlineText', f.nextStep.deadlineText], ['nextStep.blockers', JSON.stringify(f.nextStep.blockers)], ['deadline.basis', f.deadline?.basis ?? ''], ['windowNote', f.windowNote ?? '']]) assert.ok(!String(v).includes('zqxnotemark91'), `report.json ${k} holds the seller's note`);
      continue;
    }
    for (const l of text.split('\n')) if (l.includes('zqxnotemark91')) { assert.ok(l.includes(NOTE_LABEL), `${e.name}: the seller's note sits inside one of our sentences: ${l.slice(0, 120)}`); quoted++; }
  }
  assert.ok(quoted > 0, 'vacuous: the note never appeared quoted');
});
