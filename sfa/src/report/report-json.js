// report.json: the audit report itself, without any raw file text, plus the export annotations a
// reader needs to follow it (claim state, reason codes, normalised refs, next step, and how far
// each number could be rebuilt from the rows it cites).
import { titleText, keyOf } from './text.js';
import { blindSpotsOf } from './blindspots.js';
import { uncheckedSummary, keptUnchecked, detailCapOf } from './bounds.js';
import { exportView, rankInCurrency } from './view.js';
import { SourceBook, refsOf } from './sources.js';
import { directionOf, claimStateOf, reasonCodesOf } from './state.js';
import { resolveTotals, totalsForExport, refusedTotals } from './totals.js';
import { reproduceFinding, reproducibilityMinor } from './reproduce.js';
import { nextStep } from './next-step.js';
import { referenceOf } from './reference.js';
import { hasRouteFiles } from './claim-checklist.js';
import { limitsFor } from './limits.js';
import { referralStatement } from './referral.js';
import { partialInfo } from './partial.js';
import { TOOL } from './version.js';

export const EXPORT_FORMAT = 'sfa-report.v2';

export function reportJson(report, ctx = {}) {
  report = exportView(report, ctx.book ?? (ctx.sources ? new SourceBook(ctx.sources) : undefined), { generatedAt: ctx.generatedAt });
  const book = ctx.book ?? new SourceBook(ctx.sources ?? []);
  const resolved = ctx.totals ?? resolveTotals(report ?? {});
  const inCur = rankInCurrency(report?.findings ?? []);
  const cap = detailCapOf(ctx.detailCap);
  // A figure that is not a finite number (a string, a BigInt, NaN, Infinity) is not written into the JSON: the file is serialised, and a value
  // that cannot be serialised would crash the export instead of refusing one finding. moneyMinor stays null and the state says the figure is refused.
  const jsonFigure = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const findings = (report?.findings ?? []).map((f, i) => {
    const rank = i + 1;
    const state = claimStateOf(f);
    if (i >= cap) {
      // Past the detail cap: the exact figure, state and reasons, without the rows, limits and next-step text. findings.csv has the full row.
      const { moneyMinor, extraMoneyMinor } = reproducibilityMinor(f);
      const keep = {};
      // No engine id in this file: it is the report a client's tool reads (F1, PRODUCT-COMPLETION-MAP section 3.2, identity.js). The finding is
      // named by finding_key, the same stable opaque key findings.csv carries (text.js keyOf), so a tool can join Monday's package to Tuesday's
      // without either carrying the engine's own identifier. The raw id stays in the in-memory report, which no client receives.
      for (const k of ['rule', 'kind', 'sku', 'currency', 'marketplace', 'firstDay', 'lastDay', 'units', 'orders', 'confidence', 'money', 'extraMoney', 'refsTotal', 'overlapsWith']) if (f[k] !== undefined) keep[k] = f[k];
      if (f.id !== undefined) keep.finding_key = keyOf(f.id);
      return { ...keep, money: keep.money === undefined ? undefined : jsonFigure(keep.money), extraMoney: keep.extraMoney === undefined ? undefined : jsonFigure(keep.extraMoney), rank, reference: referenceOf(rank), title: titleText(f, rank), rankInCurrency: inCur[i], claimState: state, reasons: reasonCodesOf(f), moneyMinor, extraMoneyMinor, direction: directionOf(f), detailOmitted: true, evidenceFile: null, caseTextFile: null, detailNote: `Past the first ${cap} findings, this entry keeps the figure, state and reasons only. The row is complete in findings.csv.` };
    }
    const refs = refsOf(f, book);
    const { moneyMinor, extraMoneyMinor } = reproducibilityMinor(f);
    // No engine id anywhere in this file (F1): the finding is named by finding_key, and the ids it links to are translated to the same
    // kind of key, so a client's tool can follow a link without ever holding the engine's own identifier.
    const { id: _rawId, ...rest } = f;
    const asKey = (x) => (typeof x === 'string' && x.includes(':') ? keyOf(x) : x);
    return {
      ...rest,
      ...(f.linkedFees === undefined ? {} : { linkedFees: f.linkedFees.map(asKey) }),
      ...(f.overlapsWith === undefined ? {} : { overlapsWith: f.overlapsWith.map(asKey) }),
      ...(f.id === undefined ? {} : { finding_key: keyOf(f.id) }),
      money: f.money === undefined ? undefined : jsonFigure(f.money),
      extraMoney: f.extraMoney === undefined ? undefined : jsonFigure(f.extraMoney),
      rank,
      reference: referenceOf(rank),
      // The title is composed from file text (SKU, order id, a quoted description). It goes through the one sanitiser, like every other output.
      title: titleText(f, rank),
      // The pointer for the title sits here, not in the title: a title is fixed text, and anything in it that came from the file is a plain token or a numbered reference.
      titleNote: `Anything in the title that came from your file is a plain token or a numbered reference (SKU N, description N, order N). The original lines are in evidence-${rank}.csv.`,
      rankInCurrency: inCur[i],
      claimState: state,
      reasons: reasonCodesOf(f),
      moneyMinor,
      extraMoneyMinor,
      refs,
      evidenceFile: `evidence-${rank}.csv`,
      caseTextFile: hasRouteFiles(f) ? `case-text-${rank}.txt` : null, // null: no file is written for a store with no verified route
      direction: directionOf(f),
      referralStatement: referralStatement(f, f.marketplace),
      limits: limitsFor(f.rule, report?.params).map((l) => ({ id: l.id, text: l.text, check: l.check })),
      nextStep: nextStep(f, { rank, state, fileNames: ctx.fileNames ?? [], generatedAt: ctx.generatedAt, detailCap: ctx.detailCap }),
      reproducibility: reproduceFinding(f, { book, refs }),
    };
  });
  const kept = Array.isArray(report?.unchecked) ? keptUnchecked(report) : null;
  // The last pass over the whole file: any string in a field named id or findingId that is in the engine's grammar becomes the same
  // stable key (F1). Three places carry one: the finding itself, totals.excluded (which names the findings kept out of every total)
  // and integrity.issues (which names the finding an issue is about). A field called id that holds something else, such as a limit
  // code, is left alone because it is not in the grammar.
  const asKey = (v) => (typeof v === 'string' && /^[A-Z]{1,3}\d{1,3}:/.test(v) ? keyOf(v) : v);
  const scrub = (v) => (Array.isArray(v) ? v.map(scrub)
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, (k === 'id' || k === 'findingId') ? asKey(x) : scrub(x)]))
      : v);
  return scrub({
    ...(report ?? {}),
    schemaVersion: report?.schemaVersion ?? 2,
    exportFormat: EXPORT_FORMAT,
    tool: { name: TOOL.name, version: TOOL.version },
    generatedAt: ctx.generatedAt ?? null,
    inputs: ctx.inputs ?? [],
    findings,
    findingsDetailed: Math.min(cap, findings.length),
    findingsDetailOmitted: Math.max(0, findings.length - cap),
    // The engine's held list has one entry per SKU and rule. Counts and reasons below cover all of it; only the first entries per rule are kept in full.
    ...(kept ? { unchecked: kept, uncheckedSummary: uncheckedSummary(report), uncheckedTruncated: kept.length < report.unchecked.length } : {}),
    blindSpots: blindSpotsOf(report),
    // true when the engine sent a health.blindSpots array (possibly empty); false when it omitted the key. An empty list with false means "the engine did not say", never "nothing is missing".
    partialStatement: partialInfo(report, book).sentence ?? null,
    blindSpotsEngineListed: Array.isArray(report?.health?.blindSpots),
    totals: report?.ok === false ? refusedTotals(report) : totalsForExport(resolved),
    integrity: ctx.integrity ? { ok: ctx.integrity.ok, issues: ctx.integrity.issues } : null,
    exportNotes: [
      'Every finding is the engine finding plus claimState, reasons, normalised refs, nextStep, evidenceFile and reproducibility.',
      'Raw values from your files (sku, feeLine, desc, marketplace and the finding id) appear only as data fields, never inside a sentence, and the evidence file carries them as table cells. A title is a sentence: it carries a SKU, order or description only as a plain token or as a positional reference such as "SKU 3". Rows are identified by file name and 1-based line number.',
      'Any program or page that displays a data field must sanitise it on display: never as markup, a link, a spreadsheet cell or a file name.',
      'moneyMinor and extraMoneyMinor are integer minor units of that finding currency; totals are never added across currencies.',
    ],
  });
}
