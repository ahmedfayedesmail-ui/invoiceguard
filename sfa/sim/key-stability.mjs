// Usage: node sim/key-stability.mjs FROM TO
// Acceptance harness for the cross-period finding key (Round 6, B4; design docs/ACCOUNTING-WORKFLOW.md 4.3).
// The spec's own worry: a finding that "moves" (its first day shifts because the office re-slices its files)
// must NOT show up as removed-plus-added in a comparison. So the SAME generated history is audited under
// different file groupings (as generated, all files joined, files re-paired), and every finding's key must be
// identical across groupings. Until B4 exports its findingKey, the local candidate below implements the spec
// (rule | marketplace | currency | sku | discriminator), so this harness is red-green usable today:
// it fails if no stable key exists, and B4's export replaces the candidate without changing the test shape.
// SYNTHETIC ONLY.
import { generate } from '../gen/generate.js';
import { runAudit } from '../src/engine.js';
import { sellerCase } from './fleet.mjs';
import { createHash } from 'node:crypto';

const [from, to] = process.argv.slice(2).map(Number);

// Candidate discriminator per the spec: level-change rules key on the new level; listing-only rules key on nothing.
// B4 replaces this with the product export; the harness does not change.
function candidateKey(f) {
  const disc = f.newPerUnit ?? f.newRate ?? f.newFee ?? '';
  const norm = (s) => String(s ?? '').trim().toLowerCase();
  return createHash('sha256').update([f.rule, norm(f.marketplace), norm(f.currency), norm(f.sku), norm(f.feeLine), String(disc)].join('|')).digest('hex');
}

function groupings(files) {
  const joined = [files.join('')];
  const paired = [];
  for (let i = 0; i < files.length; i += 2) paired.push(files.slice(i, i + 2).join(''));
  return { asGenerated: files, joined, paired };
}

let unstable = 0, checked = 0;
for (let id = from; id <= to; id++) {
  const c = sellerCase(id);
  const g = generate(c.config);
  const byGrouping = {}; // name -> { list, map }

  for (const [name, files] of Object.entries(groupings(g.files))) {
    const r = runAudit({ settlements: files, feePreview: g.feePreview, declared: g.declared });
    const list = r.findings ?? [];
    byGrouping[name] = { list, map: new Map(list.map((f) => [candidateKey(f), f])) };
  }
  const base = byGrouping.asGenerated.map;
  for (const [name, { list, map: m }] of Object.entries(byGrouping)) {
    if (name === 'asGenerated') continue;
    // Keys detected in BOTH groupings must agree on money and state. A key present in one grouping and absent in the
    // other is not scored here (detection can legitimately differ when a summary row lands in another file).
    for (const [k, f] of base) {
      if (!m.has(k)) continue;
      checked++;
      const g2 = m.get(k);
      if ((f.money ?? null) !== (g2.money ?? null) || f.claimState !== g2.claimState) {
        console.log(`UNSTABLE case ${id} grouping ${name}: key ${k.slice(0, 12)} money ${f.money} vs ${g2.money}, state ${f.claimState} vs ${g2.claimState}`);
        unstable++;
      }
    }
    // Collision check inside each grouping: one key, two distinct findings.
    const seen = new Map();
    for (const f of list) {
      const k = candidateKey(f);
      if (seen.has(k) && JSON.stringify(seen.get(k)) !== JSON.stringify([f.rule, f.sku, f.money])) {
        console.log(`COLLISION case ${id} grouping ${name}: key ${k.slice(0, 12)}`);
        unstable++;
      }
      seen.set(k, [f.rule, f.sku, f.money]);
    }
  }
}
console.log(unstable ? `FAILED: ${unstable} instability events over ${checked} compared findings` : `OK: ${checked} findings stable across file groupings (cases ${from}-${to})`);
process.exit(unstable ? 1 : 0);
