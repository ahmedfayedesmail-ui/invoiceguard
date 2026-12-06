// Sorts every logged miss by whether the file held enough evidence for the rule: rows before the change (baseline) and rows from the change on (run), counted on the same SKU and fee line. Defaults: minBase 3, minRun 3 (src/engine/shared.js).
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { generate } from '../gen/generate.js';
import { sellerCase } from './fleet.mjs';
const isoDay = (x) => { const s = String(x || '').trim(); let m; if ((m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s))) return `${m[1]}-${m[2]}-${m[3]}`; if ((m = /^(\d{2})[./](\d{2})[./](\d{4})/.exec(s))) return `${m[3]}-${m[2]}-${m[1]}`; return null; };
const dir = new URL('./out/', import.meta.url); const miss = [];
for (const f of readdirSync(dir).filter((x) => x.startsWith('viol-'))) for (const l of readFileSync(new URL(f, dir), 'utf8').split('\n').filter(Boolean)) { const v = JSON.parse(l); if (v.kind === 'missed') miss.push(v); }
const byCase = new Map(); for (const m of miss) { if (!byCase.has(m.id)) byCase.set(m.id, []); byCase.get(m.id).push(m); }
const out = []; const tally = {};
for (const [id, list] of byCase) {
  const c = sellerCase(id); const g = generate(c.config);
  const parsed = g.files.map((t) => { const L = t.split('\n'); const h = L[0].split('\t'); return { L, i: (n) => h.indexOf(n) }; });
  for (const m of list) {
    const [rule, , lid] = [m.info.split(' ')[0], 0, m.info.split(' ').slice(1).join(' ')];
    const led = g.ledger.find((l) => l.id === lid); let cls = 'no_ledger_entry', pre = null, post = null;
    if (led) {
      const first = led.rows[0]; const P = parsed[first.file]; const row = P.L[first.line - 1].split('\t');
      const desc = row[P.i('amount-description')], sku = led.sku ?? row[P.i('sku')];
      pre = 0; post = 0;
      for (const Q of parsed) for (const ln of Q.L.slice(1)) { const r = ln.split('\t'); if (r[Q.i('sku')] !== sku || r[Q.i('amount-description')] !== desc || r[Q.i('transaction-type')] !== 'Order') continue; const d = isoDay(r[Q.i('posted-date')]); if (!d) continue; if (d < led.firstDay) pre++; else post++; }
      cls = pre < 3 ? 'insufficient_baseline_rows(<3)' : post < 3 ? 'insufficient_run_rows(<3)' : 'unexplained_by_counts';
    }
    const key = `${rule}|${m.overlay === 'previewAgrees' && rule === 'D4' ? 'preview_agrees_hold' : cls}`; tally[key] = (tally[key] || 0) + 1;
    out.push({ id, rule, lid, overlay: m.overlay, cls, pre, post });
  }
}
writeFileSync(new URL('./out/classified.json', import.meta.url), JSON.stringify(out));
console.log(JSON.stringify(tally, null, 1));
