// Usage: node sim/run.mjs FROM TO [budgetSec]  -> sim/out/chunk-FROM-TO.json (+ violations ndjson). Real pipeline: generate -> runAudit -> buildBundle. SYNTHETIC ONLY.
import { generate } from '../gen/generate.js';
import { runAudit } from '../src/engine.js';
import { buildBundle } from '../src/report/index.js';
import { score, merge } from '../tools/eval-lib.js';
import { eligible } from '../tools/eval.mjs';
import { sellerCase } from './fleet.mjs';
import { shuffleRows, otherStorePreview, agreesPreview, skuCaseSplit, dupFeeLines, truncateLast, badSummary } from './overlays.mjs';
import { mkdirSync, writeFileSync, appendFileSync, existsSync, readFileSync } from 'node:fs';
const [from, to, budget = 100] = process.argv.slice(2).map(Number); const t0 = Date.now();
mkdirSync(new URL('./out/', import.meta.url), { recursive: true }); const OUT = new URL(`./out/chunk-${from}-${to}.json`, import.meta.url);
const S = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : { from, to, done: 0, cases: 0, rows: 0, bytes: 0, ms: { gen: 0, engine: 0, bundle: 0 }, byOverlay: {}, bySize: {}, viol: {}, rules: {}, peakRssMB: 0, exact: { d1: 0, d1n: 0 }, claimableCases: 0, claimableMinor: 0, skippedErrors: [] };
const inc = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; };
const sig = (r) => JSON.stringify(r.findings.map((f) => [f.id, f.claimState, f.money ?? null, f.extraMoney ?? null]).sort());
const claimMinor = (r) => Math.round(r.findings.filter((f) => f.claimable).reduce((a, f) => a + (f.money || 0) * 100, 0));
const US = (s) => /\.com$/i.test(s);
const VIOL = new URL(`./out/viol-${from}-${to}.ndjson`, import.meta.url);
const CLEAN = new Set(['none', 'shuffle', 'split', 'previewAgrees']);
for (let id = from + S.done; id <= to; id++) {
  if ((Date.now() - t0) / 1000 > budget) break;
  const c = sellerCase(id); const v = (kind, info) => { inc(S.viol, kind); inc(S.byOverlay[c.overlay].viol, kind); appendFileSync(VIOL, JSON.stringify({ id, overlay: c.overlay, profile: c.profile, kind, info }) + '\n'); };
  S.byOverlay[c.overlay] ??= { cases: 0, viol: {} }; S.bySize[c.profile.size] ??= { cases: 0, rows: 0 };
  try {
    let t = Date.now(); let cfg = c.config; if (c.overlay === 'split') cfg = { ...cfg, periodDays: Math.max(7, Math.floor(cfg.periodDays / 2)) };
    const g = generate(cfg); S.ms.gen += Date.now() - t;
    let files = g.files, prev = g.feePreview; const base = { files, prev };
    if (c.overlay === 'shuffle') files = shuffleRows(files, id); if (c.overlay === 'dupImport') files = [...files, ...files];
    if (c.overlay === 'noPreview') prev = undefined; if (c.overlay === 'previewOtherStore') prev = otherStorePreview(prev, c.profile.store); if (c.overlay === 'previewAgrees') prev = agreesPreview(prev);
    if (c.overlay === 'skuCaseSplit') files = skuCaseSplit(files); if (c.overlay === 'dupLinesInjected') files = dupFeeLines(files); if (c.overlay === 'truncatedTail') files = truncateLast(files); if (c.overlay === 'badSummary') files = badSummary(files);
    const rows = files.reduce((a, f) => a + f.split('\n').length - 2, 0), bytes = files.reduce((a, f) => a + f.length, 0);
    const sur = cfg.faults.find((f) => f.kind === 'surcharge'); const input = { settlements: files, feePreview: prev ?? undefined, declared: g.declared, surcharge: sur ? { descPattern: 'Surcharge', ratePct: 3.5, startDate: '2026-01-01', source: 'synthetic input' } : undefined };
    t = Date.now(); const r = runAudit(input); S.ms.engine += Date.now() - t;
    S.cases++; S.rows += rows; S.bytes += bytes; S.byOverlay[c.overlay].cases++; S.bySize[c.profile.size].cases++; S.bySize[c.profile.size].rows += rows;
    // A. claimable safety, judged from generator facts only
    const ledgerFee = new Map(g.ledger.filter((l) => l.kind === 'fee_step').map((l) => [l.sku, l]));
    const claimables = r.findings.filter((f) => f.claimable); const filesOf = (f) => new Set([...(f.refs || []).map((x) => x.file), ...(f.refsFiles || [])]);
    if (claimables.length) { S.claimableCases++; S.claimableMinor += claimMinor(r); }
    for (const f of claimables) {
      const l = ledgerFee.get(f.sku);
      if (!US(c.profile.store)) v('claimable_on_store_without_route', f.id);
      else if (c.overlay === 'badSummary' ? filesOf(f).has(0) : ['noPreview', 'previewOtherStore', 'previewAgrees'].includes(c.overlay)) v('claimable_without_valid_cover:' + c.overlay, f.id);
      else if (c.overlay === 'truncatedTail' && filesOf(f).has(files.length - 1)) v('claimable_from_truncated_file', f.id);
      else if (['truncatedTail', 'badSummary'].includes(c.overlay) && false) {} else if (f.rule !== 'D1' || !l) v('claimable_not_in_ground_truth', f.id + ' ' + f.rule);
      else if ((f.money ?? 0) > l.money + 0.011 + (c.overlay === 'dupLinesInjected' ? 0 : 0)) v('claimable_overstated', `${f.id} ${f.money} > ${l.money}`);
    }
    // B. detection scored on clean overlays only (hard overlays are for safety, not recall)
    if (CLEAN.has(c.overlay)) {
      const full = g.ledger; const gs = { ...g, ledger: full.filter((l) => eligible(l, g)) }; const s = score(r, gs, 1, 0.02, 0, false);
      for (const k of ['tp', 'fp', 'fn']) for (const [rule, n] of Object.entries(s[k])) { S.rules[rule] ??= { tp: 0, fp: 0, fn: 0 }; S.rules[rule][k] += n; }
      for (const x of s.fnList) appendFileSync(VIOL, JSON.stringify({ id, overlay: c.overlay, profile: c.profile, kind: 'missed', info: x }) + '\n');
      for (const x of s.fpList) appendFileSync(VIOL, JSON.stringify({ id, overlay: c.overlay, profile: c.profile, kind: 'false_positive', info: x }) + '\n');
      for (const l of gs.ledger.filter((x) => x.kind === 'fee_step')) { const f = r.findings.find((x) => x.rule === 'D1' && x.sku === l.sku); if (f) { S.exact.d1n++; if (Math.abs((f.money ?? 0) - l.money) <= 0.0051) S.exact.d1++; else v('amount_differs_from_ledger', `${f.id} ${f.money} vs ${l.money}`); } }
    }
    // C. metamorphic and stability
    const needBase = ['shuffle', 'split', 'dupImport', 'dupLinesInjected'].includes(c.overlay);
    if (needBase) {
      const b = runAudit({ ...input, settlements: base.files, feePreview: base.prev ?? undefined });
      if (c.overlay === 'shuffle' || c.overlay === 'split') { if (sig(b) !== sig(r)) v('metamorphic_result_changed', c.overlay); }
      else { if (claimMinor(r) > claimMinor(b)) v('duplicate_input_raised_claimable', `${claimMinor(b)} -> ${claimMinor(r)}`); for (const f of r.findings) { const o = b.findings.find((x) => x.id === f.id); const fm = f.money ?? f.extraMoney ?? 0, om = o ? (o.money ?? o.extraMoney ?? 0) : 0; if (o && fm > om + 0.011 && f.rule !== 'D8' && f.rule !== 'D7') v(f.claimState === 'needs_review' ? 'duplicate_input_raised_amount_held_in_review' : 'duplicate_input_raised_amount', `${f.id} ${f.claimState} ${om} -> ${fm}`); } }
    }
    if (id % 5 === 0 && sig(runAudit(input)) !== sig(r)) v('unstable_rerun', '');
    // D. totals tie-out and exports
    for (const [cur, t2] of Object.entries(r.totals?.byCurrency || {})) { const m = Math.round(r.findings.filter((f) => f.claimable && f.currency === cur).reduce((a, f) => a + (f.money || 0) * 100, 0)); if (m !== t2.claimable.minor) v('claimable_total_mismatch', `${cur} ${m} vs ${t2.claimable.minor}`); }
    if (id % 4 === 0 || claimables.length) { t = Date.now(); const b = await buildBundle(r, { generatedAt: '2026-12-01T00:00:00Z', sources: files.map((tx, i) => ({ source: 'settlement', fileName: `s${i + 1}.txt`, text: tx })) }); S.ms.bundle += Date.now() - t; const names = (b.names ?? []).concat(b.zip ? [] : []); const nf = (names || []).filter((n) => /^case-text-|^submission-/.test(n)).length; if (b.names && !claimables.length && nf) v('filing_file_without_claimable', String(nf)); }
    S.peakRssMB = Math.max(S.peakRssMB, Math.round(process.memoryUsage().rss / 1048576));
  } catch (e) { S.skippedErrors.push({ id, overlay: c.overlay, e: String(e?.message ?? e).slice(0, 160) }); inc(S.viol, 'pipeline_exception'); }
  S.done = id - from + 1; if (S.done % 50 === 0) writeFileSync(OUT, JSON.stringify(S));
}
writeFileSync(OUT, JSON.stringify(S));
console.log(JSON.stringify({ done: S.done, cases: S.cases, rows: S.rows, viol: S.viol, secs: Math.round((Date.now() - t0) / 1000) }));
