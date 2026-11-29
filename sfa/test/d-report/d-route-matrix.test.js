// Workstream D: route artefacts exist if and only if a verified route is on file for the store.
// Artefacts: the action, attach and claim_type cells, paste text, "What I am asking for" / "Attached" lines, case-text-N.txt,
// submission-N.csv, the Next step sentence, and every legend line that names a file. The store list is not written here: it is every
// marketplace code the report knows (engine/market.js), plus blank and unknown values, and the predicate is routes.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, GEN_AT } from './d-helpers.js';
import { buildBundle, readZip, parseCsv, bundleNames } from '../../src/report/index.js';
import { STORE_CODES as TLD } from '../../src/engine/market.js';
import { hasVerifiedRoute } from '../../src/report/routes.js';

const dec = (b) => new TextDecoder().decode(b);
const STORES = [
  ...Object.keys(TLD).map((tld) => ({ label: `Amazon.${tld}`, name: `Amazon.${tld} (SYNTHETIC)`, code: TLD[tld] })),
  { label: 'blank marketplace', name: '', code: '' },
  { label: 'unknown Amazon.xx', name: 'Amazon.xx (SYNTHETIC)', code: 'XX' },
  { label: 'not a store name', name: 'some other shop', code: '' },
];
// What each kind of artefact looks like in a finished bundle. These are the tool's own fixed words, read from the files it wrote.
const ROUTE_WORDS = [/Seller Support/, /What I am asking for:/, /What to ask for:/, /Attached:/, /^Attach:/m, /paste this into/i, /PASTE FROM THE NEXT LINE/];
const LEGEND = /case-text|submission-<n>|paste-ready/;

/** Every route artefact found in one bundle, as a list of strings. Empty means none. */
export function routeArtefacts(ents) {
  const out = [];
  for (const e of ents) {
    if (/^(case-text|submission)-\d+\.(txt|csv)$/.test(e.name)) out.push(`file ${e.name}`);
    const t = dec(e.bytes);
    if (e.name === 'MANIFEST.txt') continue;
    for (const re of ROUTE_WORDS) if (re.test(t)) out.push(`${e.name}: ${re}`);
    if (e.name === 'report.md') for (const l of t.split('\n')) if (LEGEND.test(l)) out.push(`report.md legend: ${l.slice(0, 80)}`);
    if (e.name === 'next-steps.csv') {
      const rows = parseCsv(t); const h = rows[0];
      for (const r of rows.slice(1)) for (const c of ['claim_type', 'attach', 'paste_text']) if (r[h.indexOf(c)]) out.push(`next-steps.csv ${c} is filled`);
    }
    if (e.name === 'findings.csv') {
      const rows = parseCsv(t); const h = rows[0];
      for (const r of rows.slice(1)) if (r[h.indexOf('next_step_attach')]) out.push('findings.csv next_step_attach is filled');
    }
    if (e.name === 'report.json') for (const f of JSON.parse(t).findings) {
      if (f.caseTextFile) out.push(`report.json caseTextFile ${f.caseTextFile}`);
      if (f.nextStep?.claimType || f.nextStep?.needs || f.nextStep?.paste || f.nextStep?.attach?.length || f.nextStep?.attachBySeller?.length) out.push('report.json nextStep carries a route');
    }
  }
  return out;
}

const build = async (name) => {
  const base = fixture({ marketplace: name });
  const ents = readZip((await buildBundle(base.report, { generatedAt: GEN_AT, sources: base.sources })).zip);
  return { base, ents };
};

for (const s of STORES) {
  test(`route artefacts are present exactly when the store is verified: ${s.label}`, async () => {
    const { base, ents } = await build(s.name);
    const verified = hasVerifiedRoute(s.code);
    const found = routeArtefacts(ents);
    if (verified) {
      assert.ok(found.length > 0, `${s.label} is verified but the bundle carries no route: the check would pass for the wrong reason`);
      assert.ok(ents.some((e) => /^case-text-\d+\.txt$/.test(e.name)));
    } else {
      assert.deepEqual(found, [], `${s.label} has no verified route but the bundle carries one`);
      // the legend lines name no file that was not written
      const md = dec(ents.find((e) => e.name === 'report.md').bytes);
      for (const l of md.split('\n')) for (const m of l.matchAll(/\b((?:case-text|submission)-[^\s,;:)]*)/g)) assert.ok(ents.some((e) => e.name === m[1]), `report.md names ${m[1]}, which was not produced`);
    }
    // the file list the bundle advertises is the file list it wrote
    assert.deepEqual(ents.map((e) => e.name), bundleNames(base.report, { book: base.book }));
  });
}

test('the loudest case: a blank or unrecognisable marketplace prints no action for a store we cannot identify', async () => {
  for (const name of ['', 'Amazon.xx (SYNTHETIC)', 'not a store']) {
    const { ents } = await build(name);
    const ns = dec(ents.find((e) => e.name === 'next-steps.csv').bytes);
    assert.ok(!/Seller Support/.test(ns), `an action is printed for the marketplace "${name}"`);
    assert.deepEqual(routeArtefacts(ents), []);
  }
});

test('route_status says unstated on every finding of an unverified store, beside empty route columns', async () => {
  let checked = 0;
  for (const s of STORES.filter((x) => !hasVerifiedRoute(x.code))) {
    const { ents } = await build(s.name);
    const rows = parseCsv(dec(ents.find((e) => e.name === 'findings.csv').bytes)); const h = rows[0];
    for (const r of rows.slice(1).filter((x) => /^\d+$/.test(x[h.indexOf('rank')] ?? ''))) {
      assert.equal(r[h.indexOf('route_status')], 'unstated', `${s.label}: route_status ${r[h.indexOf('route_status')]} on a store with no verified route`);
      assert.equal(r[h.indexOf('next_step_attach')], '', `${s.label}: route_status beside a filled attach column`);
      checked++;
    }
  }
  assert.ok(checked > 20, 'vacuous: too few rows checked');
});

test('the check bites: a planted route sentence or file on an unverified store is found', async () => {
  const { ents } = await build('Amazon.nl (SYNTHETIC)');
  assert.deepEqual(routeArtefacts(ents), []);
  const enc = (s) => new TextEncoder().encode(s);
  const planted = ents.map((e) => (e.name === 'next-steps.csv' ? { ...e, bytes: enc(dec(e.bytes) + '\nAsk Seller Support to correct the fee.') } : e));
  assert.ok(routeArtefacts(planted).some((x) => /Seller Support/.test(x)), 'a planted action sentence was not found');
  assert.ok(routeArtefacts([...ents, { name: 'case-text-1.txt', bytes: enc('x') }]).some((x) => /case-text-1/.test(x)), 'a planted case-text file was not found');
  const md = ents.find((e) => e.name === 'report.md');
  assert.ok(routeArtefacts(ents.map((e) => (e === md ? { ...e, bytes: enc(dec(e.bytes) + '\n- case-text-<n>.txt is paste-ready text.') } : e))).some((x) => /legend/.test(x)), 'a planted legend line was not found');
});

test('an unverified store reads "Route not checked for this store" everywhere and never "No route found" or "no documented way"', async () => {
  let rows = 0;
  for (const s of STORES.filter((x) => !hasVerifiedRoute(x.code))) {
    const { ents } = await build(s.name);
    for (const e of ents) {
      const t = dec(e.bytes);
      assert.ok(!/No route found|documented way to claim|could not find a documented/.test(t), `${s.label} ${e.name} uses the wording of a route that was looked for and not found`);
    }
    const f = parseCsv(dec(ents.find((e) => e.name === 'findings.csv').bytes)); const h = f[0];
    for (const r of f.slice(1).filter((x) => /^\d+$/.test(x[h.indexOf('rank')] ?? ''))) { assert.equal(r[h.indexOf('route_label')], 'Route not checked for this store', s.label); rows++; }
  }
  assert.ok(rows > 20, 'vacuous');
});

test('a store with a code but no verified route says we have not verified how to file on it (BE, IE); a named store the tool cannot map (.eg, .xx) says the marketplace your files name; only a blank one says "could not tell"', async () => {
  const { claimChecklist, nextStep } = await import('../../src/report/index.js');
  const f = (marketplace) => ({ id: 'x', rule: 'D3', marketplace, money: 11, currency: 'EUR', claimable: true, firstDay: '2026-08-01', refs: [], refsTotal: 0 });
  for (const [m, want] of [['Amazon.com.be', /on the BE marketplace/], ['Amazon.ie', /on the IE marketplace/], ['Amazon.eg', /on the marketplace your files name/], ['Amazon.com.eg', /on the marketplace your files name/], ['Amazon.xx (SYNTHETIC)', /on the marketplace your files name/]]) {
    const c = claimChecklist(f(m)); const n = nextStep(f(m), { rank: 1 });
    assert.equal(c.loaded, false, `${m}: a checklist loaded`);
    assert.deepEqual(n.attach, [], `${m}: an attach list`); assert.equal(n.paste, '', `${m}: paste text`);
    for (const t of [c.note, n.checklist?.note ?? '']) assert.ok(!/could not tell which marketplace/.test(t), `${m}: ${t}`);
    assert.match(c.note, /We have not verified how to file this/, m); assert.match(c.note, want, m);
    assert.ok(!c.note.includes(m.split(' ')[0]), `${m}: the raw name came through`);
  }
  assert.match(claimChecklist(f('')).note, /could not tell which marketplace/);
});
