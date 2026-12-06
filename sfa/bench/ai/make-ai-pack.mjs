// node bench/ai/make-ai-pack.mjs [--set bench/out/shared] [--t6 bench/out/t6] [--out bench/out/ai]
// Builds the fixed file pack for the general-AI arm (main runs the fixed prompt x3). Pack = F01..Fnn.tsv ; key.json stays with the scorer.
// Selection is deterministic: first 8 clean-client files, first 10 issue-onset files spread over classes, 3 corruption cases + untouched control.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const SET = arg('set', 'bench/out/shared'); const T6 = arg('t6', 'bench/out/t6'); const OUT = arg('out', 'bench/out/ai');
const truth = JSON.parse(readFileSync(join(SET, 'truth/truth.json'), 'utf8')); const man = JSON.parse(readFileSync(join(SET, 'inputs/manifest.json'), 'utf8'));
const file = (cid, mk, p) => man.clients.find((c) => c.id === cid).markets.find((m) => m.market === mk).files[p];
const sel = []; const perClass = {};
for (const [cid, c] of Object.entries(truth.clients)) for (const i of c.issues) { perClass[i.class] ??= 0; if (perClass[i.class] < 3 && sel.length < 10 && !sel.some((s) => s.client === cid)) { perClass[i.class]++; sel.push({ kind: 't1', client: cid, market: i.market, period: i.onsetPeriod }); } }
let nClean = 0; for (const [cid, c] of Object.entries(truth.clients)) if (c.kind === 'clean' && nClean < 8) { nClean++; sel.push({ kind: 't8', client: cid, market: c.markets[0], period: 2 }); }
for (const cs of ['control_untouched', 'truncate_60pct', 'altered_three_amounts', 'drop_15pct_lines']) sel.push({ kind: 't6', case: cs });
// deterministic shuffle so file order does not reveal the kind
let s = 99991; const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
for (let i = sel.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [sel[i], sel[j]] = [sel[j], sel[i]]; }
mkdirSync(join(OUT, 'pack'), { recursive: true }); const key = {};
sel.forEach((x, n) => { const id = 'F' + String(n + 1).padStart(2, '0'); const path = x.kind === 't6' ? join(T6, 'inputs', x.case, 'p4.tsv') : join(SET, 'inputs', file(x.client, x.market, x.period)); writeFileSync(join(OUT, 'pack', id + '.tsv'), readFileSync(path)); key[id] = x; });
writeFileSync(join(OUT, 'key.json'), JSON.stringify(key)); console.log(sel.length, 'files', JSON.stringify(sel.reduce((a, x) => (a[x.kind] = (a[x.kind] || 0) + 1, a), {})));
