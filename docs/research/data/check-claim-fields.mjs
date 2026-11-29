// Checks the branchable fields in the claim data files. Run: node docs/research/data/check-claim-fields.mjs
import fs from 'node:fs';
const rd = (f) => JSON.parse(fs.readFileSync(new URL(f, import.meta.url), 'utf8'));
const bad = [];
const us = rd('./claim-checklists.json'), eu = rd('./eu-claim-checklists.json'), w = rd('./claim-windows-eu.json');
const TAGS = new Set([null, 'already_reimbursed', 'duplicate_fee_claim']);
const WS = new Set(['agreed', 'single_source', 'conflict', 'unassessed', 'no_window']);
for (const c of us.checklists) {
  if (!WS.has(c.windowStatus) || 'windowConflict' in c) bad.push(`us ${c.id} windowStatus`);
  for (const r of c.rejection) if (typeof r.text !== 'string' || !TAGS.has(r.tag) || typeof r.amazonDecides !== 'boolean') bad.push(`us ${c.id} rejection shape`);
}
eu.checklists.forEach((c, i) => {
  if (!WS.has(c.windowStatus)) bad.push(`eu ${i} windowStatus`);
  if ('windowConflict' in c) bad.push(`eu ${i} windowConflict must not exist`);
});
const byAnchor = {};
for (const c of w.candidates) {
  if (typeof c.anchorInSettlement !== 'boolean') bad.push(`candidate ${c.id} anchorInSettlement`);
  (byAnchor[c.anchor] ??= new Set()).add(c.anchorInSettlement);
}
for (const [a, s] of Object.entries(byAnchor)) if (s.size !== 1) bad.push(`anchor ${a} inconsistent`);
if ('anchorInSettlement' in w) bad.push('top-level anchorInSettlement must not exist');
if (bad.length) { console.error(bad.join('\n')); process.exit(1); }
console.log('claim fields OK');
// windowStatusReason is required everywhere windowStatus is.
import fs2 from 'node:fs';
const miss = [];
for (const c of us.checklists) if (!c.windowStatusReason) miss.push(`us ${c.id}`);
eu.checklists.forEach((c, i) => { if (!c.windowStatusReason) miss.push(`eu ${i}`); });
if (miss.length) { console.error('missing windowStatusReason: ' + miss.join(', ')); process.exit(1); }
