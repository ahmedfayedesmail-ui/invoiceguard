// Shared helpers for the property, fuzz, scenario and e2e layers. SYNTHETIC data only. No dependencies.
import { generate, rng } from '../../../gen/generate.js';
import { makeConfig } from '../../../tools/eval.mjs';
import { runAudit } from '../../../src/engine.js';

export { generate, rng, makeConfig, runAudit };
export const SUR = { descPattern: 'Surcharge', ratePct: 3.5, startDate: '2026-09-01', source: 'synthetic test input' };

/** Number of random cases per property. SFA_PROP_RUNS overrides it.
 * Two profiles, because a property test that cannot finish in the ordinary gate is a test everyone skips, and a skipped test is not a pass:
 *   - fast (default): 20 cases per property. invariants.test.js takes 25 s and reports 19 tests on this machine (one CPU); this is what the gate runs.
 *   - long: SFA_PROP_RUNS=150, the depth the properties were written for. Measured 58 s at 60 cases and 25 s at 20, so about 2.5 minutes end to end
 *     by that slope; run it as its own job, not inside the gate. */
export const RUNS = Math.max(1, Number(process.env.SFA_PROP_RUNS ?? 20));
export const FUZZ_RUNS = Math.max(1, Number(process.env.SFA_FUZZ_RUNS ?? 150));
/** Base seed so a failure can be replayed: SFA_SEED=123 node --test ... */
export const BASE_SEED = Number(process.env.SFA_SEED ?? 1000);

/** Estimate-type rules: their money (if any) is a guess from a preview or a seller input, never a proven amount. */
export const ESTIMATE_RULES = ['D4', 'D9'];
/** Rules whose spec says they never carry claimable money. */
export const NEVER_CLAIMABLE = ['D2', 'D3', 'D7', 'D8', 'D9'];

export function scenarioFor(seed) {
  const cfg = makeConfig(seed); const g = generate({ ...cfg, marketplace: 'Amazon.com (SYNTHETIC)' });
  const input = { settlements: g.files, feePreview: g.feePreview, declared: g.declared };
  if (cfg.faults.some((f) => f.kind === 'surcharge')) input.surcharge = SUR;
  return { cfg, g, input };
}

export const cents = (v) => Math.round(Number(v) * 100);
export const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** Walk any value and return the paths of NaN / Infinity numbers (JSON would hide them as null). */
export function badNumbers(v, path = '$', out = [], depth = 0) {
  if (depth > 12) return out;
  if (typeof v === 'number') { if (!Number.isFinite(v)) out.push(path); }
  else if (Array.isArray(v)) v.slice(0, 5000).forEach((x, i) => badNumbers(x, `${path}[${i}]`, out, depth + 1));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) badNumbers(x, `${path}.${k}`, out, depth + 1);
  return out;
}

/** Count lines of each input file the way the parser numbers them (1-based, split on \n). */
const OPEN_MODE = true;
const lineCount = (t) => String(t).split('\n').length;

/**
 * Invariants that must hold for ANY input. Returns a list of violation strings (empty = ok).
 * I1 result shape; I2 no NaN/Infinity; I3 totals are the sum of claimable parts; I4 a finding that is unreliable or unverified
 * is never claimable; I5 if the report is not reliable no file-backed claimable money exists from a bad file; I6 rules that never
 * carry claimable money never do; I7 every ref points at a file and line that exist; I8 claimable implies finite positive money
 * (D8/D7 excepted: they are not claimable); I9 not ok means no findings and no totals; I10 estimate rules never enter totals.
 */
export const OPEN_CODES = ['I7', 'I7b', 'I10']; // violated today by known engine bugs, see test/harness/bugs.json (B1, B2). Checked in *.open.test.js, not in the main layer.
export function invariants(report, input, { open = false } = {}) {
  const all = invariantsAll(report, input);
  return all.filter((x) => (OPEN_CODES.includes(x.split(' ')[0]) ? open : !open));
}
function invariantsAll(report, input) {
  const v = [];
  if (!report || typeof report !== 'object') return ['I1 report is not an object'];
  if (typeof report.ok !== 'boolean') v.push('I1 ok is not boolean');
  if (!Array.isArray(report.findings)) { v.push('I1 findings is not an array'); return v; }
  const nb = badNumbers(report); if (nb.length) v.push('I2 non-finite numbers at ' + nb.slice(0, 5).join(', '));
  const files = Array.isArray(input?.settlements) ? input.settlements : input?.settlement ? [input.settlement] : [];
  const sums = {};
  for (const f of report.findings) {
    const tag = `${f.id}`;
    if (f.claimable && (f.unreliable || f.unverified)) v.push(`I4 ${tag} claimable but unreliable/unverified`);
    if (f.claimable && !report.ok) v.push(`I9 ${tag} claimable on a not-ok report`);
    if (NEVER_CLAIMABLE.includes(f.rule) && f.claimable) v.push(`I6 ${tag} rule ${f.rule} is claimable`);
    if (f.claimable && !(isNum(f.money) && f.money > 0)) v.push(`I8 ${tag} claimable without a finite positive money (${f.money})`);
    if (f.claimable && ESTIMATE_RULES.includes(f.rule)) v.push(`I10 ${tag} estimate rule ${f.rule} is claimable`);
    if (f.claimable && /estimate/i.test(String(f.confidence ?? ''))) v.push(`I10 ${tag} labelled "${f.confidence}" but claimable`);
    if (f.claimable && isNum(f.money)) sums[f.currency] = (sums[f.currency] ?? 0) + f.money;
    if (f.claimable && !(Array.isArray(f.refs) && f.refs.length)) v.push(`I7 ${tag} claimable without any evidence row`);
    const multi = (f.refsFiles?.length ?? 0) > 1; const c7 = multi ? 'I7' : 'I7s'; // multi-file findings are covered by the open bug B2
    for (const r of f.refs ?? []) {
      
      if (!Number.isInteger(r.file) || r.file < 0 || r.file >= files.length) { v.push(`${c7} ${tag} ref to missing file ${r.file}`); break; }
      if (!Number.isInteger(r.line) || r.line < 3 || r.line > lineCount(files[r.file])) { v.push(`${c7} ${tag} ref to missing line ${r.file}:${r.line}`); break; }
    }
    if (f.sku && f.refs?.length) { const bad = f.refs.filter((r) => { const l = String(files[r.file] ?? '').split('\n')[r.line - 1] ?? ''; return !l.includes(f.sku); }); if (bad.length) v.push(`${c7 === 'I7' ? 'I7b' : 'I7bs'} ${tag} ${bad.length} of ${f.refs.length} refs do not point at a row for ${f.sku}`); }
    if (f.refsTotal != null && f.refs && !f.refsTruncated && f.refsTotal !== f.refs.length) v.push(`${c7} ${tag} refsTotal ${f.refsTotal} != refs ${f.refs.length}`);
  }
  const t = report.totalsByCurrency ?? {};
  for (const cur of new Set([...Object.keys(sums), ...Object.keys(t)])) {
    const want = sums[cur] ?? 0; const got = t[cur] ?? 0;
    if (Math.abs(want - got) > 0.01 * Math.max(1, report.findings.length)) v.push(`I3 total ${cur} ${got} != sum of claimable parts ${want.toFixed(2)}`);
  }
  if (!report.ok && (report.findings.length || Object.keys(t).length)) v.push('I9 not ok but findings or totals present');
  if (report.ok && report.reliable === false) {
    // a held report may still show claimable money only from files that are reliable and verified
    for (const f of report.findings) if (f.claimable && (!f.refs || !f.refs.length)) v.push(`I5 ${f.id} claimable in a held report without rows`);
  }
  return v;
}

/** Split a settlement file into header, summary rows and data rows (tab separated). */
export function splitFile(text) {
  const lines = String(text).split('\n'); const trailing = lines[lines.length - 1] === '' ? [''] : [];
  const body = trailing.length ? lines.slice(0, -1) : lines; return { header: body[0], rest: body.slice(1), trailing };
}
const join = (header, rest) => [header, ...rest].join('\n') + '\n';

/** Lossy / hostile mutations that keep the file's own stated total untouched. Each takes (text, R) and returns new text. */
export const MUTATIONS = {
  truncateBytes: (t, R) => t.slice(0, Math.floor(t.length * (0.1 + 0.8 * R()))),
  truncateLines: (t, R) => { const { header, rest } = splitFile(t); return join(header, rest.slice(0, 1 + Math.floor((rest.length - 1) * R()))); },
  dropLines: (t, R) => { const { header, rest } = splitFile(t); return join(header, rest.filter((l, i) => i === 0 || R() > 0.15)); },
  duplicateLines: (t, R) => { const { header, rest } = splitFile(t); const out = []; for (const [i, l] of rest.entries()) { out.push(l); if (i > 0 && R() < 0.1) out.push(l); } return join(header, out); },
  blankCells: (t, R) => { const { header, rest } = splitFile(t); return join(header, rest.map((l, i) => (i === 0 ? l : l.split('\t').map((c) => (R() < 0.04 ? '' : c)).join('\t')))); },
  garbleAmounts: (t, R) => { const { header, rest } = splitFile(t); const ai = header.split('\t').indexOf('amount'); const junk = ['abc', '--5', '1e999', 'NaN', '∞', '1,2,3', '٣٫٥', '9'.repeat(40), ' ', '-0']; return join(header, rest.map((l, i) => { if (i === 0) return l; const c = l.split('\t'); if (c[ai] !== '' && R() < 0.05) c[ai] = junk[Math.floor(R() * junk.length)]; return c.join('\t'); })); },
  garbleDates: (t, R) => { const { header, rest } = splitFile(t); const di = header.split('\t').indexOf('posted-date'); const junk = ['', '31/31/2026', '0000-00-00', '9999-99-99', '1900-01-01', '2026-13-45', 'yesterday', '01.02.03']; return join(header, rest.map((l, i) => { if (i === 0) return l; const c = l.split('\t'); if (R() < 0.05) c[di] = junk[Math.floor(R() * junk.length)]; return c.join('\t'); })); },
  shuffleRows: (t, R) => { const { header, rest } = splitFile(t); const a = rest.slice(1); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return join(header, [rest[0], ...a]); },
  shortLines: (t, R) => { const { header, rest } = splitFile(t); return join(header, rest.map((l, i) => (i > 0 && R() < 0.05 ? l.split('\t').slice(0, 5 + Math.floor(R() * 10)).join('\t') : l))); },
  dropColumn: (t, R) => { const { header, rest } = splitFile(t); const h = header.split('\t'); const ok = h.map((c, i) => i).filter((i) => !['transaction-type', 'order-id'].includes(h[i])); /* those two columns: open bug B5 */ const k = ok[Math.floor(R() * ok.length)]; const cut = (l) => l.split('\t').filter((_, i) => i !== k).join('\t'); return join(cut(header), rest.map(cut)); },
  crlfAndBom: (t) => '\uFEFF' + t.replace(/\n/g, '\r\n'),
  hugeCell: (t, R) => { const { header, rest } = splitFile(t); if (rest.length < 2) return t; const i = 1 + Math.floor(R() * (rest.length - 1)); const c = rest[i].split('\t'); c[21] = 'X'.repeat(200000); rest[i] = c.join('\t'); return join(header, rest); },
  nullBytes: (t, R) => { const p = Math.floor(R() * t.length); return t.slice(0, p) + '\u0000\u0000' + t.slice(p); },
  controlChars: (t, R) => t.replace(/SYN-SKU-00\d/g, (m) => (R() < 0.1 ? m + '\u202E\u0007' : m)),
};
export const MUTATION_NAMES = Object.keys(MUTATIONS);

/** Random text that is not a settlement file at all. */
export function randomJunk(R) {
  const kinds = [
    () => '', () => '\n\n\n', () => '\t\t\t\n\t\t', () => 'settlement-id\n', () => '<?xml version="1.0"?><AmazonEnvelope/>',
    () => Array.from({ length: 1 + Math.floor(R() * 400) }, () => String.fromCharCode(Math.floor(R() * 65536))).join(''),
    () => Array.from({ length: 50 }, () => Array.from({ length: 24 }, () => Math.floor(R() * 1e6)).join('\t')).join('\n'),
    () => '"'.repeat(1 + Math.floor(R() * 9999)),
    () => 'settlement-id\ttotal-amount\tamount\n' + 'x\t1\t1\n'.repeat(5000),
    () => '\uFFFE' + 'a\u0000b\u0000'.repeat(100), () => JSON.stringify({ a: [1, 2, { b: null }] }), () => '=cmd|calc!A1\t@SUM(1)\n'.repeat(20),
  ];
  return kinds[Math.floor(R() * kinds.length)]();
}

/** Run fn and return {value, ms, error}. The engine is synchronous, so a true hang is caught by the runner's timeout; ms catches slowness. */
export function timed(fn) { const t0 = performance.now(); try { const value = fn(); return { value, ms: performance.now() - t0 }; } catch (error) { return { error, ms: performance.now() - t0 }; } }
