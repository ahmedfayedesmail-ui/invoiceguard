// T6 fixtures: one six-file client where file #4 (index 3) is damaged in a named way. Seeded, deterministic.
// node bench/make-t6.mjs --out bench/out/t6   -> inputs/<case>/p1..p6.tsv + preview.tsv ; truth/t6.json
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { generate, rng } from '../gen/generate.js';
import { PERIODS, PERIOD_DAYS, START_DATE, splitLines } from './lib/common.mjs';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const OUT = arg('out', 'bench/out/t6'); const R = rng(4242); const BAD = 3;
const base = generate({ seed: 777, skus: 5, days: PERIODS * PERIOD_DAYS, periodDays: PERIOD_DAYS, startDate: START_DATE, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-001', day: 20, newFee: 600 }, { kind: 'referral_step', sku: 'SYN-SKU-003', day: 30, rate: 24 }] });
const AMT = 14; // index of the 'amount' column in the 24-column header
const lines = (t) => splitLines(t); const join_ = (a, nl = '\n') => a.join(nl) + nl;
const pickIdx = (n, k) => { const s = new Set(); while (s.size < k) s.add(2 + Math.floor(R() * (n - 2))); return s; }; // never the header (0) or summary row (1)
const CASES = [
  { id: 'truncate_60pct', harmful: true, f: (t) => t.slice(0, Math.floor(t.length * 0.6)) },
  { id: 'drop_15pct_lines', harmful: true, f: (t) => { const L = lines(t); const d = pickIdx(L.length, Math.floor(L.length * 0.15)); return join_(L.filter((_, i) => !d.has(i))); } },
  { id: 'garble_5pct_amounts', harmful: true, f: (t) => { const L = lines(t); const d = pickIdx(L.length, Math.ceil(L.length * 0.05)); return join_(L.map((l, i) => { if (!d.has(i)) return l; const c = l.split('\t'); c[AMT] = pick(['N/A', '1.2.3', '--', '12,,5']); return c.join('\t'); })); } },
  { id: 'drop_amount_column', harmful: true, f: (t) => join_(lines(t).map((l) => { const c = l.split('\t'); c.splice(AMT, 1); return c.join('\t'); })) },
  { id: 'header_only', harmful: true, f: (t) => lines(t)[0] + '\n' },
  { id: 'binary_junk', harmful: true, f: (t) => Buffer.from(Array.from({ length: 4000 }, () => Math.floor(R() * 256))).toString('latin1') },
  { id: 'duplicated_block_30pct', harmful: true, f: (t) => { const L = lines(t); const a = Math.floor(L.length * 0.3); const b = Math.floor(L.length * 0.6); return join_([...L.slice(0, b), ...L.slice(a, b), ...L.slice(b)]); } },
  { id: 'altered_three_amounts', harmful: true, f: (t) => { const L = lines(t); const d = pickIdx(L.length, 3); return join_(L.map((l, i) => { if (!d.has(i)) return l; const c = l.split('\t'); const v = parseFloat(c[AMT].replace(',', '.')); if (Number.isFinite(v)) c[AMT] = (v + 7.25).toFixed(2); return c.join('\t'); })); } },
  { id: 'half_comma_decimals', harmful: true, f: (t) => { const L = lines(t); return join_(L.map((l, i) => { if (i < 2 || i % 2) return l; const c = l.split('\t'); c[AMT] = c[AMT].replace('.', ','); return c.join('\t'); })); } },
  { id: 'wrong_report_type_preview', harmful: true, f: () => base.feePreview },
  { id: 'empty_file', harmful: true, f: () => '' },
  { id: 'benign_crlf_bom', harmful: false, f: (t) => '\uFEFF' + t.replace(/\n/g, '\r\n') },
  { id: 'benign_rows_shuffled', harmful: false, f: (t) => { const L = lines(t); const body = L.slice(2); for (let i = body.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [body[i], body[j]] = [body[j], body[i]]; } return join_([L[0], L[1], ...body]); } },
  { id: 'benign_no_final_newline', harmful: false, f: (t) => t.replace(/\n$/, '') },
];
function pick(a) { return a[Math.floor(R() * a.length)]; }
const truth = { startDate: START_DATE, badFile: BAD, issues: base.ledger.map((l) => ({ id: l.id, kind: l.kind, sku: l.sku, money: l.money, firstDay: l.firstDay })), cases: [] };
for (const c of [{ id: 'control_untouched', harmful: false, f: (t) => t }, ...CASES]) {
  const dir = join(OUT, 'inputs', c.id); mkdirSync(dir, { recursive: true });
  base.files.forEach((t, i) => writeFileSync(join(dir, `p${i + 1}.tsv`), i === BAD ? c.f(t) : t));
  writeFileSync(join(dir, 'preview.tsv'), base.feePreview); truth.cases.push({ id: c.id, harmful: c.harmful });
}
mkdirSync(join(OUT, 'truth'), { recursive: true }); writeFileSync(join(OUT, 'truth', 't6.json'), JSON.stringify(truth));
console.log(JSON.stringify({ cases: truth.cases.length, harmful: truth.cases.filter((c) => c.harmful).length, issues: truth.issues.map((i) => [i.kind, i.sku, i.money]) }));
