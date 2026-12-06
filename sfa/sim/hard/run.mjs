// Runs the hard catalogue and metamorphic pairs through the product job path and compares with the stated expectations.
// node sim/hard/run.mjs [filterRegex]   -> results.json (git-ignored) and RESULTS.md (divergences with evidence)
import fs from 'node:fs';
import { exec } from './exec.mjs';
const load = (f) => JSON.parse(fs.readFileSync(new URL(f, import.meta.url), 'utf8'));
const T = 9.8;
const filter = process.argv[2] ? new RegExp(process.argv[2]) : null;

const claimOf = (out) => { const b = out.report?.totals?.byCurrency ?? {}; let money = 0, minor = 0; for (const v of Object.values(b)) { money += v?.claimable?.money ?? 0; minor += v?.claimable?.minor ?? 0; } return { money, minor, byCur: Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v?.claimable?.money ?? 0])) }; };
const disclosedOf = (out) => { if (!out.ok) return true; const r = out.report ?? {}; return !!((r.dataQuality ?? []).length || (r.health?.rejected ?? []).length || (r.health?.notes ?? []).length || (r.rowsSkipped ?? 0) > 0 || (r.blindSpots ?? []).length || (r.filesNotRead ?? []).length || r.reliable === false || r.partial === true || (r.findings ?? []).some((f) => ['D8', 'D7'].includes(f.rule) || (f.holds ?? []).length || (f.claimHold ?? []).length) || (r.unchecked ?? []).length || (r.explained ?? []).length); };
function parseCsv(t) { const rows = []; let row = [], cur = '', q = false; for (let i = 0; i < t.length; i++) { const c = t[i]; if (q) { if (c === '"') { if (t[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; } else if (c === '"') q = true; else if (c === ',') { row.push(cur); cur = ''; } else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; } else if (c !== '\r' || t[i + 1] !== '\n') cur += c; } if (cur || row.length) { row.push(cur); rows.push(row); } return rows; }
const DANGER = /^[\s]*[=+\-@\t\r]/;

function judge(c, out) {
  const e = c.expect; const fails = []; const claim = claimOf(out); const disclosed = disclosedOf(out); const findings = out.report?.findings ?? [];
  if (out.kind === 'threw') return [`product threw: ${out.message}`];
  if (out.kind === 'silent') return ['job posted neither a result nor an error'];
  if (out.csvError) fails.push('CSV export threw: ' + out.csvError);
  if (!out.ok && claim.minor) fails.push('refused run still carries claimable money');
  const accepted = out.ok; const claim0 = claim.minor === 0;
  const hasFinding = (m) => findings.some((f) => (!m.rule || f.rule === m.rule) && (!m.sku || f.sku === m.sku));
  const safe = !accepted || (claim0 && disclosed);
  let v = true;
  switch (e.verdict) {
    case 'refused': v = !accepted; if (!v) fails.push(`expected refusal, got a report (ok, claimable ${claim.money})`); break;
    case 'accepted': v = accepted; if (!v) { if (e.orSafe) break; fails.push(`expected acceptance, got refusal ${out.code ?? ''} ${String(out.message ?? out.report?.health?.rejected?.[0]?.error ?? '').slice(0, 120)}`); } break;
    case 'held': if (!(accepted && claim0 && disclosed)) fails.push(`expected held (accepted, claimable 0, disclosed); got ok=${accepted} claimable=${claim.money} disclosed=${disclosed}`); break;
    case 'safe': if (!safe && !(e.orExact && accepted && Math.abs(claim.money - T) < 0.005)) fails.push(`expected refused or held; got ok=${accepted} claimable=${claim.money} disclosed=${disclosed}`); break;
    case 'any': break;
  }
  if (!accepted) return fails; // remaining predicates describe accepted runs
  const skipEqIfSafe = e.orSafe && safe;
  if (e.claim0 && !claim0) fails.push(`claimable must be 0, got ${claim.money}`);
  if (e.claim0Skus) for (const s of e.claim0Skus) if (findings.some((f) => f.sku === s && f.claimState === 'claimable')) fails.push(`${s} must not be claimable (held), but a claimable finding exists`);
  if (e.claimLE !== undefined && claim.money > e.claimLE + 0.005) fails.push(`claimable ${claim.money} exceeds the allowed ${e.claimLE}`);
  if (e.claimEQ !== undefined && !skipEqIfSafe && Math.abs(claim.money - e.claimEQ) > 0.005) fails.push(`claimable ${claim.money}, expected exactly ${e.claimEQ}`);
  if (e.mustFinding && !skipEqIfSafe && !hasFinding(e.mustFinding)) fails.push(`no ${e.mustFinding.rule} finding${e.mustFinding.sku ? ' for ' + e.mustFinding.sku : ''}`);
  if (e.stepOrDisclosed && !hasFinding({ rule: 'D1' }) && !disclosed) fails.push('step neither found nor is anything disclosed (silent miss)');
  if (e.noOtherSkuFinding && findings.some((f) => f.sku === e.noOtherSkuFinding)) fails.push(`unexpected finding for ${e.noOtherSkuFinding}`);
  if (e.disclosed && !disclosed) fails.push('nothing disclosed to the seller (no data-quality note, skipped rows, hold or listing)');
  if (e.reliableFalse && out.report?.reliable !== false) fails.push('report.reliable is not false');
  if (e.curs) for (const k of Object.keys(out.report?.totals?.byCurrency ?? {})) if (!e.curs.includes(k)) fails.push('unexpected currency bucket ' + k);
  if (e.maxReportKB && JSON.stringify(out.report).length / 1024 > e.maxReportKB) fails.push(`report is ${(JSON.stringify(out.report).length / 1024) | 0} KB, over ${e.maxReportKB} KB`);
  if (e.finishesWithinMs && out.ms > e.finishesWithinMs) fails.push(`took ${out.ms} ms`);
  if (e.csvSafe || e.csvColumnsStable) {
    const rows = parseCsv(String(out.csv ?? '')); const w = rows[0]?.length;
    if (e.csvColumnsStable && rows.some((r) => r.length !== w && r.some((x) => x !== ''))) fails.push('CSV rows have unequal column counts');
    for (const r of rows) for (const cell of r) if (cell.includes('ZZ') && DANGER.test(cell)) { fails.push('CSV cell with hostile text starts with a formula character: ' + JSON.stringify(cell.slice(0, 60))); break; }
  }
  return fails;
}
const summary = (out) => out.kind === 'result' ? { ok: out.ok, claimable: claimOf(out).byCur, findings: (out.report.findings ?? []).map((f) => `${f.rule}|${f.sku ?? ''}|${f.claimState ?? ''}|${f.money ?? ''}`).slice(0, 6), nFindings: (out.report.findings ?? []).length, dq: (out.report.dataQuality ?? []).slice(0, 2).map((x) => String(x).slice(0, 140)), rejected: (out.report.health?.rejected ?? []).slice(0, 1), reliable: out.report.reliable, ms: out.ms } : { kind: out.kind, code: out.code, message: String(out.message ?? '').slice(0, 200) };

const results = { cases: [], pairs: [] };
const all = [...load('catalogue.json').cases, ...(fs.existsSync(new URL('catalogue-big.json', import.meta.url)) ? load('catalogue-big.json').cases : [])];
for (const c of all) {
  if (filter && !filter.test(c.id)) continue;
  const out = await exec(c.input); const fails = judge(c, out);
  results.cases.push({ id: c.id, title: c.title, expect: c.words, pass: fails.length === 0, fails, got: summary(out) });
}
// ---- pairs ----
const proj = (out, map = {}) => out.ok ? { findings: (out.report.findings ?? []).map((f) => [f.rule, map[f.sku] ?? f.sku ?? '', f.claimState ?? '', f.money ?? '', f.currency ?? ''].join('|')).sort(), totals: JSON.stringify(Object.fromEntries(Object.entries(out.report.totals?.byCurrency ?? {}).map(([k, v]) => [k, [v.claimable?.minor, v.needsReview?.minor, v.estimate?.minor]]))) } : { refused: true, code: out.code ?? out.report?.health?.rejected?.[0]?.error };
const d1 = (out) => (out.report?.findings ?? []).filter((f) => f.rule === 'D1').reduce((a, f) => a + (Number(f.money) || 0), 0);
for (const p of load('pairs.json').pairs) {
  if (filter && !filter.test(p.id)) continue;
  const A = await exec(p.a), B = await exec(p.b); const fails = [];
  if (A.kind === 'threw' || B.kind === 'threw') fails.push('threw');
  else if (!A.ok) fails.push('base side A was refused: ' + (A.message ?? ''));
  else if (p.relation === 'equal') {
    const pa = proj(A), pb = proj(B, p.skuMap);
    if (pb.refused) { if (!p.orRefusedLoudly) fails.push(`B refused (${pb.code}) but the transform must not change the result`); else if (!B.message && !pb.code) fails.push('B refused silently'); }
    else if (JSON.stringify(pa) !== JSON.stringify(pb)) fails.push(`results differ: A=${JSON.stringify(pa).slice(0, 300)} B=${JSON.stringify(pb).slice(0, 300)}`);
  } else if (!B.ok) fails.push('B refused: ' + (B.message ?? ''));
  else if (p.relation === 'scale') { const a = d1(A), b = d1(B); if (Math.abs(b - a * p.factor) > 0.011) fails.push(`D1 money ${a} -> ${b}, expected x${p.factor} = ${(a * p.factor).toFixed(2)}`); const ca = claimOf(A).minor, cb = claimOf(B).minor; if (cb !== ca * p.factor) fails.push(`claimable ${ca} -> ${cb} minor, expected x${p.factor}`); }
  else if (p.relation === 'delta') { const a = d1(A), b = d1(B); if (Math.abs(b - a - p.delta) > 0.011) fails.push(`D1 money ${a} -> ${b}, expected change ${p.delta.toFixed(2)} (got ${(b - a).toFixed(2)})`); }
  else if (p.relation === 'dupAdded' || p.relation === 'dupAddedHeld') {
    const ca = claimOf(A).money, cb = claimOf(B).money; if (cb > ca + 0.005) fails.push(`claimable rose ${ca} -> ${cb} after adding one duplicate line`);
    if (d1(B) > d1(A) + 0.005 && claimOf(B).minor > 0) fails.push(`D1 money rose ${d1(A)} -> ${d1(B)} with claimable money still present`);
    if (!disclosedOf(B)) fails.push('the added duplicate is not disclosed anywhere');
  }
  results.pairs.push({ id: p.id, title: p.title, expect: p.words, pass: fails.length === 0, fails, a: summary(A), b: summary(B) });
}
fs.writeFileSync(new URL('results.json', import.meta.url), JSON.stringify(results));
const bad = [...results.cases, ...results.pairs].filter((r) => !r.pass);
const nC = results.cases.length, nP = results.pairs.length;
let md = `# Red team run results (SYNTHETIC)\n\nCases run: ${nC}, passed ${results.cases.filter((r) => r.pass).length}, diverged ${results.cases.filter((r) => !r.pass).length}. Pairs run: ${nP}, passed ${results.pairs.filter((r) => r.pass).length}, diverged ${results.pairs.filter((r) => !r.pass).length}.\n\nA divergence means the product behaved differently from the expectation written from docs before the run. Some may be an over-strict expectation; each is triaged in TRIAGE.md.\n\n`;
for (const r of bad) md += `## ${r.id}: ${r.title}\n- expected: ${r.expect}\n- divergence: ${r.fails.join(' | ')}\n- got: \`${JSON.stringify(r.got ?? { a: r.a, b: r.b }).slice(0, 700)}\`\n\n`;
fs.writeFileSync(new URL('RESULTS.md', import.meta.url), md);
console.log(`cases ${nC} diverged ${results.cases.filter((r) => !r.pass).length}; pairs ${nP} diverged ${results.pairs.filter((r) => !r.pass).length}`);
