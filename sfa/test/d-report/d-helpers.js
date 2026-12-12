// Shared fixtures for the workstream D tests. Synthetic data only (gen/generate.js), and every
// expectation is derived from the generator's own fault ledger or from the source text, never
// from the engine's output.
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/engine.js';
import { parseCsv, parseCsvLine } from '../../src/report/csv.js';
import { SourceBook } from '../../src/report/sources.js';
import { resolveTotals } from '../../src/report/totals.js';

export const GEN_AT = '2026-11-29T05:00:00.000Z';

export const FAULTS = [
  { kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 },
  { kind: 'referral_step', sku: 'SYN-SKU-004', day: 25, rate: 25 },
  { kind: 'other_lump', day: 30, cents: 4250 },
  { kind: 'dup_line', sku: 'SYN-SKU-005', day: 10 },
  { kind: 'dim_inflate', sku: 'SYN-SKU-005', factor: 1.5 },
];

export function fixture(opts = {}) {
  // Route files (case text, submission) exist only for a store with a verified route (routes.js), so the default store here is Amazon.com; a test about another store passes its own marketplace.
  const g = generate({ seed: 41, periodDays: 56, faults: FAULTS, marketplace: 'Amazon.com (SYNTHETIC)', ...opts });
  const input = { settlements: g.files, feePreview: g.feePreview, declared: g.declared };
  if (opts.surcharge !== false) input.surcharge = { descPattern: 'Surcharge', ratePct: 3.5, startDate: '2026-09-01', source: 'synthetic input' };
  if (opts.claimWindow !== false) input.claimWindow = { days: 60, asOf: '2026-10-20', source: 'seller note' };
  const reportAll = runAudit(input);
  const sources = g.files.map((text, i) => ({ source: 'settlement', fileName: `settlement-${i + 1}.txt`, text }))
    .concat(g.feePreview ? [{ source: 'fee_preview', fileName: 'fee-preview.txt', text: g.feePreview }] : []);
  // S-12: the engine states D4's money net of a gap its own refs do not show and does not set
  // grossMoney on D4 the way it does on D1, so the export refuses it (see docs/ws/d/REQUESTS.md).
  // The full report stays available as `reportAll`; bundle tests use the exportable report, and one
  // test asserts the refusal on `reportAll` so the hole stays closed until the engine is fixed.
  // The engine's own currency totals still include D4, so the exportable report drops them and the
  // totals are derived from the findings it carries (the export says so with TOTALS_DERIVED).
  const findings = (reportAll.findings ?? []).filter((f) => f.rule !== 'D4');
  const derived = resolveTotals({ findings });
  const totalsByCurrency = Object.fromEntries(Object.entries(derived.byCurrency).map(([cur, b]) => [cur, b.claimable.minor / 100]));
  const report = { ...reportAll, findings, totalsByCurrency, totals: undefined };
  return { g, report, reportAll, sources, book: new SourceBook(sources), input };
}

/** Blocks of an evidence CSV: [{ header: string[], rows: string[][] }]. Blank line separates blocks. */
export function evidenceBlocks(text) {
  const blocks = [];
  let cur = null;
  for (const line of String(text).replace(/\r\n/g, '\n').split('\n')) {
    if (line === '') { cur = null; continue; }
    const cells = parseCsvLine(line);
    if (!cur) {
      // The last column, evidence_role, marks why a row is there; it is not a cell of the source file.
      const hasRole = cells[cells.length - 1] === 'evidence_role';
      cur = { header: hasRole ? cells.slice(0, -1) : cells, rows: [], roles: [], hasRole }; blocks.push(cur); continue;
    }
    if (cur.hasRole) { cur.roles.push(cells[cells.length - 1]); cur.rows.push(cells.slice(0, -1)); } else { cur.roles.push('cited'); cur.rows.push(cells); }
  }
  return blocks;
}

export function findingWith(report, rule) {
  const f = report.findings.find((x) => x.rule === rule);
  if (!f) throw new Error(`no ${rule} finding in this fixture: ${report.findings.map((x) => x.rule).join(',')}`);
  return f;
}
