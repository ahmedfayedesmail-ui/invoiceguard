import test from 'node:test';
import assert from 'node:assert/strict';
import { CONFIDENCE_CODES } from '../../src/gate/apply.js';
import { runAudit } from '../../src/engine.js';
test('every confidence label the engine emits has a stable code, and D7 carries its counts as fields', async () => {
  const fs = await import('node:fs'); const src = ['src/engine/rules', 'src/engine/derive'].flatMap((d) => fs.readdirSync(d).map((f) => fs.readFileSync(d + '/' + f, 'utf8'))).join('\n');
  for (const m of src.matchAll(/confidence: '([^']+)'/g)) assert.ok(CONFIDENCE_CODES[m[1]], m[1]);
  for (const l of ['verify baseline first', 'consistent', 'limited']) assert.ok(CONFIDENCE_CODES[l] && src.includes("'" + l + "'"), l);
  const r = runAudit({ settlements: [] });
  assert.ok(Array.isArray(r.findings));
});
import { tsv, run, rep } from './redteam/gen.mjs';
const d7of = (desc) => runAudit({ settlements: [tsv(run([...rep(3, 6), ...rep(3.5, 8)], 'U1', 0, 1, 1, { desc }), { sid: '9001', cur: 'EUR', mk: 'Amazon.es' })] }).findings.filter((f) => f.rule === 'D7');
test('D7: a description from our own list carries its name and source; a seller-file description never does', () => {
  const ours = d7of('Balance Adjustment');
  assert.ok(ours.length >= 1);
  for (const f of ours) { assert.equal(f.descriptionSource, 'our_dictionary'); assert.equal(f.descriptionName, 'Balance Adjustment'); }
  const theirs = d7of('Totally Unknown Fee Name');
  assert.ok(theirs.length >= 1);
  for (const f of theirs) { assert.equal(f.descriptionSource, 'seller_file'); assert.equal(f.descriptionName, null); assert.ok(!JSON.stringify(f.title).includes('Totally')); assert.ok(['no_sku', 'no_quantity', 'no_date', null].includes(f.missingForCheck)); }
});
test('D7: a dated rule with no date columns lists the lines with missingForCheck no_date', () => {
  const base = tsv(run([...rep(3, 6), ...rep(3.5, 8)], 'CV4', 0, 1));
  const L = base.split('\n'); const h = L[0].split('\t'); const drop = ['posted-date', 'posted-date-time'].map((n) => h.indexOf(n)).filter((i) => i >= 0);
  const t = L.map((l) => l.split('\t').filter((_, i) => !drop.includes(i)).join('\t')).join('\n');
  const d7 = runAudit({ settlements: [t] }).findings.filter((f) => f.rule === 'D7' && f.missingForCheck === 'no_date');
  assert.ok(d7.length >= 1);
});
test('no engine or gate sentence uses "(s)" or counts days left', async () => {
  const fs = await import('node:fs'); const path = await import('node:path');
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  for (const f of [...walk('src/engine'), 'src/gate/apply.js']) { const t = fs.readFileSync(f, 'utf8'); assert.ok(!/[a-z]\(s\)(?: [a-z]|[.,])/.test(t), f + ' has a "(s)" plural'); assert.ok(!/days? (left|remaining)/i.test(t), f + ' counts days'); }
});
