// Item 5: the file-derived fields the report prints, each carrying the peer's 11 hostile strings, through reportMarkdown.
// A leak is any of: the string starting its own Markdown line, raw HTML or a raw link reaching the file, an unescaped backtick pair,
// a bidi override, or a 5000-character file string printed without a cap. SYNTHETIC.
//
// HF-17 naming (this file's own correction): the first version called all 17 fields "printed" and counted 17 x 11 = 187 cases, but four of them
// were never written to the file for this finding (currency, routeLabel, id, overlapsWith), so 44 of those cases could not fail. The list below is
// split into what the report really prints and what it does not, each half asserting its own claim:
//  - PRINTED: the field's marker is proved to reach the file first (HF-17b), then the 11 hostile strings are swept through it.
//  - NOT_PRINTED: the field is proved absent from the file, and a tripwire fails if the report ever starts printing it, so it must be moved into
//    PRINTED and given the sweep. Currency is the one field whose absence is itself a rule: a currency that is not three letters is refused, and
//    the file must say so in words rather than print the raw text.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from '../../src/index.js';
import { reportMarkdown } from '../../src/report/report-md.js';
import { tsv, run, rep } from './redteam/gen.mjs';

const PRINTED = ['rule', 'firstDay', 'lastDay', 'units', 'orders', 'feeLine', 'sku', 'formula', 'confidence', 'doesNotProve', 'windowNote', 'marketplace'];
// 'kind' moved here (Dec 6 diagnosis): the markdown never prints a finding's kind (its table prints the step kind of a fee line, a different field), so it was listed as printed by mistake.
const NOT_PRINTED = ['currency', 'routeLabel', 'id', 'overlapsWith', 'kind'];
const FIELDS = [...PRINTED, ...NOT_PRINTED];
const HOSTILE = {
  newlineHeading: 'X\n# ZZINJ', newlineList: 'X\n- ZZINJ', html: '<img src=x onerror=ZZINJ>', link: '[a](http://evil.example/ZZINJ)',
  ticks: '`ZZINJ`', pipe: 'a|ZZINJ|b', emph: '**ZZINJ**', cr: 'X\rZZINJ', rtl: '\u202EZZINJ', nul: 'X\u0000ZZINJ', long: 'ZZINJ' + 'y'.repeat(5000),
};
const base = () => {
  const stepped = tsv(run([...rep(3, 5), ...rep(3.5, 5)], 'AAA', 0, 1), {});
  return runAudit({ settlements: [stepped] });
};
const AT = { generatedAt: '2026-01-01T00:00:00Z' };
const withField = (field, value) => { const r = JSON.parse(JSON.stringify(base())); r.findings[0][field] = value;
  // The host finding is made claimable for the rule field only (the other fields print in the held shape and stop printing when claimable): the rule code is printed only in the claimable pointer line, and the engine now holds this synthetic finding for review (no verified filing route for its store), so without this the rule sweep would pass vacuously.
  if (field === 'rule') { r.findings[0].claimState = 'claimable'; r.findings[0].claimable = true; }
  return r; };
const marker = (field) => 'ZZMARK' + field.replace(/[^a-z]/gi, '');

test('HF-17b every field this test calls printed is really printed (the sweep is not vacuous)', () => {
  const md0 = reportMarkdown(base(), AT);
  const missing = [];
  for (const field of PRINTED) {
    const md = reportMarkdown(withField(field, marker(field)), AT);
    if (!md.includes(marker(field))) missing.push(field);
  }
  assert.deepEqual(missing, [], 'a field listed as printed did not reach the file: the hostile sweep through it would prove nothing');
  // And each field it calls not printed really is not, in this finding's shape.
  const printedAnyway = NOT_PRINTED.filter((field) => reportMarkdown(withField(field, marker(field)), AT).includes(marker(field)));
  assert.deepEqual(printedAnyway, [], 'a field listed as not printed reached the file: move it into PRINTED and give it the hostile sweep');
  assert.ok(md0.length > 0);
  // The rule code is printed only in the claimable shape (the pointer line to the first claimable finding's evidence). In the held shape, which is what the engine gives this synthetic finding, it is not printed raw: the markdown names the rule by its label. One plain assertion keeps that held-shape rendering covered.
  { const held = JSON.parse(JSON.stringify(base())); held.findings[0].rule = marker('rule'); assert.equal(held.findings[0].claimState, 'needs_review'); assert.ok(!reportMarkdown(held, AT).includes(marker('rule')), 'a held finding printed its raw rule code'); }
});

test('HF-17 every printed field carries each hostile string without breaking the Markdown structure', () => {
  const out = base();
  assert.ok(out.findings.length >= 1, 'a real finding to host the hostile text');
  let cases = 0;
  const leaks = [];
  for (const field of PRINTED) {
    for (const [name, value] of Object.entries(HOSTILE)) {
      const r = withField(field, value);
      let md;
      try { md = reportMarkdown(r, AT); } catch (e) { leaks.push(`${field}/${name}: render threw ${e.message}`); continue; }
      cases += 1;
      const ownLine = md.split('\n').find((l) => /^\s*(#{1,6}|[-*+]|\d+\.|>|\|)\s*ZZINJ/.test(l) || /^ZZINJ/.test(l));
      if (ownLine && ['newlineHeading', 'newlineList', 'cr', 'nul'].includes(name)) leaks.push(`${field}/${name}: became its own Markdown line`);
      if (['html', 'link'].includes(name) && md.includes(value)) leaks.push(`${field}/${name}: raw string reached the file`);
      if (name === 'ticks' && md.includes(value)) leaks.push(`${field}/${name}: unescaped backticks`);
      if (name === 'rtl' && md.includes('\u202E')) leaks.push(`${field}/${name}: bidi override reached the file`);
      if (name === 'long' && md.includes('y'.repeat(2000))) leaks.push(`${field}/${name}: 5000-character string printed without a cap`);
    }
  }
  assert.equal(cases, PRINTED.length * Object.keys(HOSTILE).length, 'every printed field was really rendered');
  assert.deepEqual(leaks, [], 'no field let file text break the report');
});

test('HF-17c a field the report does not print still cannot leak, and a hostile currency is refused in words', () => {
  const leaks = [];
  let cases = 0;
  for (const field of NOT_PRINTED) {
    for (const [name, value] of Object.entries(HOSTILE)) {
      const md = reportMarkdown(withField(field, value), AT);
      cases += 1;
      if (md.includes(value)) leaks.push(`${field}/${name}: raw string reached the file`);
      if (name === 'rtl' && md.includes('\u202E')) leaks.push(`${field}/${name}: bidi override reached the file`);
      if (name === 'long' && md.includes('y'.repeat(2000))) leaks.push(`${field}/${name}: 5000-character string printed`);
    }
  }
  assert.equal(cases, NOT_PRINTED.length * Object.keys(HOSTILE).length, 'every unprinted field was really tried');
  assert.deepEqual(leaks, [], 'an unprinted field let file text into the report');
  // A currency that is not three letters is refused out loud, never printed: the finding's money line says why it has no figure.
  const md = reportMarkdown(withField('currency', HOSTILE.html), AT);
  assert.match(md, /not shown, because the finding carries a money figure whose currency is not a three-letter code/, 'the refusal is said in words');
  assert.ok(!md.includes(HOSTILE.html), 'the raw currency text never reaches the file');
});
