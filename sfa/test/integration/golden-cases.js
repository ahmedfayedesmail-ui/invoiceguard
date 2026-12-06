// Golden-master cases (SYNTHETIC). Owned by Integration. Shared by tools/golden.mjs and golden.test.js.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/engine.js';
import { findingsCsv, reportMarkdown, evidencePack } from '../../src/export.js';

const PACK = { id: 'syn-pack', label: 'SYNTHETIC test pack, not Amazon values', source: 'synthetic test fixture', reviewedOn: '2026-11-01', expiresOn: '2027-01-01', currency: 'EUR', marketplacePattern: 'amazon\\.es',
  tiers: [{ name: 'SYN Small', maxLongestCm: 30, maxMedianCm: 20, maxShortestCm: 10, maxWeightKg: 0.6, fee: 2.5 }, { name: 'SYN Standard', maxLongestCm: 60, maxMedianCm: 40, maxShortestCm: 30, maxWeightKg: 2, fee: 3.5 }, { name: 'SYN Large', maxLongestCm: 120, maxMedianCm: 60, maxShortestCm: 60, maxWeightKg: 20, fee: 6 }] };
const SUR = { descPattern: 'Surcharge', ratePct: 3.5, startDate: '2026-09-01', source: 'synthetic input' };
const WIN = { days: 90, asOf: '2026-11-20', source: 'synthetic input' };
const FAULTS = [
  [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }, { kind: 'referral_step', sku: 'SYN-SKU-004', day: 25, rate: 25 }, { kind: 'other_lump', day: 30, cents: 4250 }, { kind: 'dim_inflate', sku: 'SYN-SKU-005', factor: 2 }],
  [{ kind: 'global_step', day: 21, pct: 12 }],
  [{ kind: 'dup_line', sku: 'SYN-SKU-001', day: 10 }, { kind: 'legit_band', sku: 'SYN-SKU-001', day: 25, newPrice: 3990, rate: 8 }],
  [{ kind: 'surcharge', day: 15, inputRatePct: 3.5, chargedRatePct: 4.1 }],
  [{ kind: 'dim_inflate', sku: 'SYN-SKU-002', factor: 2 }],
  [],
];
export function cases() {
  const out = [];
  const corpus = JSON.parse(readFileSync(new URL('../../corpus/regression-v1.json', import.meta.url), 'utf8'));
  for (const c of corpus.cases) out.push({ name: `corpus-${c.seed}`, texts: c.input.settlements, input: c.input });
  FAULTS.forEach((faults, i) => {
    for (const seed of [3, 11]) {
      const g = generate({ seed: seed + i * 100, refundRate: i === 2 ? 0.1 : 0, faults, ...(i === 5 ? { locale: 'comma', dateFormat: 'dotted', bom: true, crlf: true } : {}) });
      const input = { settlements: g.files, feePreview: g.feePreview ?? undefined, declared: g.declared };
      if (i === 4) input.rulePack = PACK;
      if (i === 3) input.surcharge = SUR;
      if (i === 0) input.claimWindow = WIN;
      out.push({ name: `gen-${i}-${seed}`, texts: g.files, input });
    }
  });
  // Held findings: a US D1 with no Fee Preview is held for review, and the same run with a covering Fee Preview is claimable.
  { const g = generate({ seed: 41, periodDays: 56, faults: FAULTS[0].slice(0, 1), marketplace: 'Amazon.com (SYNTHETIC)' });
    out.push({ name: 'held-d1-us-no-fee-preview', texts: g.files, input: { settlements: g.files } });
    out.push({ name: 'released-d1-us-fee-preview', texts: g.files, input: { settlements: g.files, feePreview: g.feePreview } }); }
  return out;
}
const sha = (s) => createHash('sha256').update(s).digest('hex');
export function digest(c) {
  const report = runAudit(c.input);
  const evidence = report.ok ? report.findings.map((f) => { const p = evidencePack(report, f, c.texts); return p.csv + '\u0001' + p.text; }).join('\u0002') : '';
  return { report: sha(JSON.stringify(report)), csv: sha(report.ok ? findingsCsv(report) : ''), md: sha(report.ok ? reportMarkdown(report) : ''), evidence: sha(evidence), findings: report.ok ? report.findings.length : -1 };
}
/** Structural facts for the v2 baseline: money and claim state per finding WITHOUT ids, the totals, and what the report text
 * contains (line count, the money strings, the CSV row count). Wording is free to change; money and the presence of every
 * figure are not. Ids are deliberately absent: the D7 id form changed on purpose and an id is not a money fact. */
export function baselineFacts(c) {
  const r = runAudit(c.input);
  if (!r.ok) return { ok: false };
  const md = reportMarkdown(r), csv = findingsCsv(r);
  const money = [...new Set((md.match(/[-\u2212]?\d[\d.,\u00a0 ]*\s?(?:EUR|USD|GBP)/g) || []).map((x) => x.replace(/\u00a0/g, ' ').trim()))].sort();
  const key = (f) => JSON.stringify([f.rule, f.state, f.money, f.extra, f.cur]);
  return {
    ok: true,
    n: r.findings.length,
    figures: r.findings.map((f) => ({ rule: f.rule, state: f.claimState ?? null, claimable: f.claimable ?? null, money: f.money ?? null, extra: f.extraMoney ?? null, cur: f.currency ?? null })).sort((a, b) => (key(a) < key(b) ? -1 : 1)),
    totalsByCurrency: r.totalsByCurrency ?? null,
    md: { lines: md.split('\n').length, money },
    csv: { rows: csv.split('\n').filter((l) => l.trim() !== '').length },
  };
}
/** Figures only: every finding's state and money (money, extraMoney, currency) and the totals. No wording. Recorded from the original a01f98d4 tarball, so a wording regeneration of golden.json cannot hide a money change. */
export function figures(c) {
  const r = runAudit(c.input);
  if (!r.ok) return { ok: false };
  const fs = r.findings.map((f) => ({ id: f.id, rule: f.rule, state: f.claimState, claimable: f.claimable, money: f.money ?? null, extra: f.extraMoney ?? null, cur: f.currency ?? null })).sort((a, b) => (a.id < b.id ? -1 : 1));
  return { ok: true, n: fs.length, findings: fs, totalsByCurrency: r.totalsByCurrency, byCurrency: r.totals?.byCurrency };
}
