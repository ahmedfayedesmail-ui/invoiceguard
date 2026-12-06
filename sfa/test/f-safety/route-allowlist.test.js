// S9: a store is "verified" only when the route registry says so (routeStatus loaded), never by being absent from a deny-list.
// Every unverified, blank or unknown marketplace must print no action, no claim type, no attach list, no "asking for / Attached" text,
// and no instruction to attach the uploaded settlement file. Amazon.com (loaded) is the control and must still print them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/engine.js';
import * as R from '../../src/report/index.js';
import { csvRows } from './helpers.js';

const g = generate({ seed: 41, periodDays: 56, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }] });
const T = (f) => new TextDecoder().decode(f.bytes);
async function bundleFor(dom) {
  const files = g.files.map((t) => t.replace(/Amazon\.es/g, dom));
  const r = runAudit({ settlements: files, feePreview: g.feePreview.replace(/Amazon\.es/g, dom), declared: g.declared });
  const b = await R.buildBundle(r, { book: new R.SourceBook(files.map((text, i) => ({ source: 'settlement', fileName: 'settlement-' + (i + 1) + '.txt', text }))), generatedAt: '2026-11-29T05:00:00.000Z' });
  return b;
}
const cols = (b, name) => { const rows = csvRows(T(b.files.find((f) => f.name === name))); const H = rows[0]; return rows.slice(1).map((r) => Object.fromEntries(H.map((h, i) => [h, r[i]]))); };
const ATTACH_SENTENCE = /What I am asking for:|Attached: /;
const FULL_FILE = /your uploaded file \d+|MANIFEST\.txt/;

test('S9 control: the researched store (Amazon.com) does print the action and attach list, so the checks below can fail', async () => {
  const b = await bundleFor('Amazon.com'); const ns = cols(b, 'next-steps.csv');
  assert.ok(ns.some((r) => r.action && !/not verified/i.test(r.action)), 'control: no action printed for .com');
  assert.ok(ns.some((r) => FULL_FILE.test(r.attach)), 'control: no attach column for .com');
});
for (const [label, dom] of [['ES', 'Amazon.es'], ['DE', 'Amazon.de'], ['IT', 'Amazon.it'], ['FR', 'Amazon.fr'], ['UK', 'Amazon.co.uk'], ['NL', 'Amazon.nl'], ['SE', 'Amazon.se'], ['PL', 'Amazon.pl'], ['BE', 'Amazon.com.be'], ['IE', 'Amazon.ie'], ['blank', ''], ['unknown string', 'Zorbmart-Unknown']]) {
  test(`S9 ${label}: an unverified marketplace prints no action, no claim type, no attach list, no asking/attached text`, async () => {
    const b = await bundleFor(dom); const ns = cols(b, 'next-steps.csv'); const fc = cols(b, 'findings.csv');
    assert.ok(ns.length > 0, 'sanity: the audit produced next steps');
    for (const r of ns) {
      assert.ok(!r.attach, `${label}: attach column is not empty: ${r.attach}`);
      assert.ok(!r.claim_type, `${label}: claim_type printed: ${r.claim_type}`);
      assert.ok(!ATTACH_SENTENCE.test(r.paste_text), `${label}: paste_text asks or attaches`);
      assert.ok(/not verified|no filing step|cannot|not been verified|unverified|not ready to file|no documented filing route/i.test(r.action), `${label}: action is a route instruction: ${r.action}`);
    }
    for (const r of fc) for (const k of Object.keys(r)) if (/attach/.test(k)) assert.ok(!r[k], `${label}: findings.csv ${k} not empty`);
    for (const f of b.files) {
      if (/^(evidence|submission)-/.test(f.name) && /^submission/.test(f.name)) assert.fail(`${label}: ${f.name} generated for an unverified store`);
      if (/^(case-text-|report\.md|next-steps|findings)/.test(f.name)) { const t = T(f); assert.ok(!ATTACH_SENTENCE.test(t), `${label}: ${f.name} has asking/attached text`); assert.ok(!/your uploaded file \d+ \(listed in MANIFEST/.test(t), `${label}: ${f.name} tells the seller to attach the uploaded file`); }
    }
  });
}

// S9b: the guard must hold per rule, by construction, and an absent marketplace must select the restrictive branch.
import { nextStep } from '../../src/report/next-step.js';
import { read } from './helpers.js';
const ACTION_RULES = [...read('src/report/next-step.js').match(/const ACTIONS = \{[\s\S]*?\n\};/)[0].matchAll(/^  (D\d+):/gm)].map((m) => m[1]);
const step = (rule, mk) => nextStep({ rule, sku: 'SKU1', marketplace: mk, money: 1, currency: 'EUR', claimState: 'claimable', firstDay: '2026-01-01' }, { rank: 1, state: 'claimable', fileNames: ['a.txt'], marketplace: mk });
const printsRoute = (o) => !!o.claimType || o.attach.length > 0 || /What I am asking for:|Attached: /.test(o.paste) || !/not verified|no filing step/i.test(o.action);
test('S9b sanity: every rule with an action is covered, and the researched store prints for each (control)', () => {
  assert.ok(ACTION_RULES.length >= 9, 'rules found: ' + ACTION_RULES.join(','));
  for (const rule of ACTION_RULES) assert.ok(printsRoute(step(rule, 'US')), `control: ${rule} prints nothing for the researched store`);
});
for (const mk of ['ES', 'DE', 'IT', 'FR', 'UK', 'NL', 'SE', 'PL', 'BE', 'IE', 'XX', 'ZZZ', 'bad value!', '']) {
  test(`S9b every rule prints nothing for the unverified or unknown marketplace "${mk}"`, () => {
    for (const rule of ACTION_RULES) assert.ok(!printsRoute(step(rule, mk)), `${rule} prints a route for "${mk}"`);
  });
}
test('S9b fail closed: with no marketplace at all (undefined, null, empty) no rule prints a route, on any path', () => {
  for (const mk of [undefined, null, '']) for (const rule of ACTION_RULES) assert.ok(!printsRoute(step(rule, mk)), `${rule} prints a route when the marketplace is ${JSON.stringify(mk)}`);
  for (const rule of ACTION_RULES) { const o = nextStep({ rule, sku: 'SKU1', money: 1, currency: 'EUR', claimState: 'claimable' }, { rank: 1, state: 'claimable', fileNames: ['a.txt'] }); assert.ok(!printsRoute(o), `${rule} prints a route when no marketplace input exists`); }
});
