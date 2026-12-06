// The bundle: every export file, the MANIFEST that hashes them, and the store-only ZIP that holds
// them. Deterministic given (report, sources, generatedAt): nothing here reads the clock, the
// network or the file system. A fatal integrity problem stops the build instead of shipping a
// package that cannot be traced.
import { BUNDLE_BUDGET_BYTES, ExportBudgetError, detailCapOf } from './bounds.js';
import { exportView } from './view.js';
import { SourceBook, refsOf } from './sources.js';
import { preflight, ExportIntegrityError } from './integrity.js';
import { findingsCsv } from './findings-csv.js';
import { nextStepsCsv } from './next-steps-csv.js';
import { reportMarkdown } from './report-md.js';
import { reportJson } from './report-json.js';
import { evidenceCsv, caseText } from './evidence.js';
import { submissionCsv } from './submission.js';
import { claimStateOf } from './state.js';
import { skuText } from './text.js';
import { nextStep } from './next-step.js';
import { manifestText } from './manifest.js';
import { sha256Hex } from './sha256.js';
import { zipStore, readZip } from './zip.js';
import { TOOL } from './version.js';
import { hasRouteFiles } from './claim-checklist.js';
export { hasRouteFiles };

const utf8 = (s) => new TextEncoder().encode(String(s));

const WHAT = {
  'findings.csv': 'Every finding: state, reason codes, the figure in its own currency, the rows cited and the next step. Totals sit in their own columns at the end.',
  'next-steps.csv': 'One row per finding: its state, what blocks it, and the deadline if a sourced window exists.',
  'report.md': 'The same numbers in reading order, with the limits of each finding next to it.',
  'report.json': 'The audit report plus export annotations, for a program or an accountant\'s tool.',
  'MANIFEST.txt': 'SHA-256 of every file here and of every file you uploaded.',
};

/** A submission checklist file exists only for a finding with a loaded route. A one-row file of blank columns is not written. */
// Behaviour: a finding held for missing evidence (the gate put claimHold reasons on it) gets no filing file.
export const heldForEvidence = (f) => Array.isArray(f?.claimHold) && f.claimHold.length > 0;
export const hasSubmission = (f) => f?.routeStatus === 'loaded' && hasRouteFiles(f);

export function bundleNames(report, opts = {}) {
  // The same view the bundle is built from: the same order, and routeStatus set where it is set for every other output.
  const list = exportView(report, opts.book ?? null, {}).findings ?? [];
  const out = ['findings.csv', 'next-steps.csv', 'report.md', 'report.json'];
  const cap = detailCapOf(opts.detailCap);
  // A filing file is written only for a finding that is claimable: paste-ready claim text on a needs-review or held finding would read as
  // if the claim were proven.
  list.slice(0, cap).forEach((f, k) => { const i = k + 1; out.push(`evidence-${i}.csv`); if (hasRouteFiles(f) && !heldForEvidence(f)) out.push(`case-text-${i}.txt`); if (hasSubmission(f) && !heldForEvidence(f)) out.push(`submission-${i}.csv`); });
  out.push('MANIFEST.txt');
  return out;
}

export async function buildBundle(report, ctx = {}) {
  if (!ctx.generatedAt) throw new Error('buildBundle needs ctx.generatedAt: exports never read the clock.');
  const generatedAt = String(ctx.generatedAt);
  if (Number.isNaN(Date.parse(generatedAt))) throw new Error('ctx.generatedAt must be an ISO date-time string.');
  const book = ctx.book ?? new SourceBook(ctx.sources ?? []);
  // The export view comes first: preflight's per-finding ranks and reproduction records must number the
  // findings exactly as the export does (the view groups by currency), or a multi-currency bundle would
  // pin one finding's reproduction record onto another finding's row.
  report = exportView(report, book, { generatedAt });
  const pre = preflight(report, book, { generatedAt, requireGeneratedAt: true, excerptReproduction: ctx.excerptReproduction });
  if (!pre.ok) throw new ExportIntegrityError(pre.issues);

  const findings = report?.findings ?? [];
  const totals = pre.totals;
  const fileNames = book.all().map((e) => e.fileName);
  const inputs = [];
  for (const e of book.all()) inputs.push({ source: e.source, file: e.index, fileName: e.fileName, bytes: e.originalBytes ?? e.bytes, lines: e.lines.length, sha256: e.originalSha256 ?? await sha256Hex(utf8(e.text)) });

  const built = new Map();
  const budget = Number.isInteger(ctx.budgetBytes) && ctx.budgetBytes > 0 ? ctx.budgetBytes : BUNDLE_BUDGET_BYTES;
  let builtBytes = 0;
  const push = (name, text, what) => {
    const bytes = utf8(text); builtBytes += bytes.length;
    if (builtBytes > budget) throw new ExportBudgetError({ budget, bytes: builtBytes, files: built.size + 1, findings: findings.length });
    built.set(name, { name, bytes, what });
  };
  const whatFor = (name) => {
    if (name === 'next-steps.csv' && findings.some((f) => hasRouteFiles(f) && !heldForEvidence(f))) return `${WHAT[name].slice(0, -1)}. For a store with a verified route, also what to ask for, what to attach and paste-ready text.`;
    if (WHAT[name]) return WHAT[name];
    const sm = /^submission-(\d+)\.csv$/.exec(name);
    if (sm) return `The claim checklist for finding ${sm[1]}: what the published requirements ask for, what this bundle already holds, and what you must supply, each cited to its source.`;
    const m = /^(evidence|case-text)-(\d+)\.(csv|txt)$/.exec(name);
    if (!m) return '';
    const f = findings[Number(m[2]) - 1];
    const label = f ? `${f.rule}${f.sku ? `, ${skuText(f.sku, m[2])}` : ''}` : '';
    return m[1] === 'evidence' ? `The original lines finding ${m[2]} is built from (${label}), quoted cell for cell.` : `Paste-ready text for finding ${m[2]}, with its formula, rows and limits.`;
  };

  const cap0 = detailCapOf(ctx.detailCap);
  push('findings.csv', findingsCsv(report, { detailCap: cap0, totals, fileNames, book, generatedAt }), WHAT['findings.csv']);
  push('next-steps.csv', nextStepsCsv(report, { detailCap: cap0, fileNames, book, generatedAt }), WHAT['next-steps.csv']);
  const cap = detailCapOf(ctx.detailCap);
  findings.slice(0, cap).forEach((f, i) => {
    const rank = i + 1;
    const state = claimStateOf(f);
    const refs = refsOf(f, book);
    const next = nextStep(f, { rank, state, fileNames, asOf: ctx.asOf, generatedAt, detailCap: cap });
    push(`evidence-${rank}.csv`, evidenceCsv(f, book, { refs }), `The original lines finding ${rank} is built from (${f.rule}${f.sku ? `, ${skuText(f.sku, rank)}` : ''}), quoted cell for cell.`);
    if (hasRouteFiles(f) && !heldForEvidence(f)) push(`case-text-${rank}.txt`, caseText(report, f, book, { rank, refs, state, nextStep: next }), `Paste-ready text for finding ${rank}, with its formula, rows and limits.`);
    if (hasSubmission(f) && !heldForEvidence(f)) push(`submission-${rank}.csv`, submissionCsv(f, { rank, asOf: ctx.asOf, book }), `What Amazon's published requirements ask for on finding ${rank}: present, missing, and what no seller file can produce, each cited to the pack it came from.`);
  });

  const described = bundleNames(report, { book, detailCap: cap }).map((name) => ({ name, what: whatFor(name) }));
  push('report.md', reportMarkdown(report, { detailCap: cap, generatedAt, tool: TOOL.name, version: TOOL.version, fileNames, totals, book, files: described, reproduction: pre.reproduction, totalsSource: totals.gate ? 'the gate' : 'built from the findings for this bundle (no gate totals in the report)' }), WHAT['report.md']);
  push('report.json', JSON.stringify(reportJson(report, { detailCap: cap, book, totals, generatedAt, inputs, integrity: pre, fileNames }), null, 2) + '\n', WHAT['report.json']);

  const order = bundleNames(report, { book, detailCap: cap });
  const files = order.map((n) => built.get(n)).filter(Boolean);
  if (files.length !== built.size) throw new Error('the bundle built a file that bundleNames does not list');

  const hashed = [];
  for (const f of files) hashed.push({ ...f, sha256: await sha256Hex(f.bytes) });
  const manifest = manifestText({ generatedAt, report, files: hashed, inputs, integrity: pre, totals });
  const entries = [...hashed.map((f) => ({ name: f.name, bytes: f.bytes })), { name: 'MANIFEST.txt', bytes: utf8(manifest) }];
  const zip = zipStore(entries, { date: new Date(generatedAt) });

  // Read the archive back and check every entry against the hash that was written into the MANIFEST.
  const back = readZip(zip);
  const want = new Map(hashed.map((f) => [f.name, f.sha256]));
  if (back.length !== entries.length) throw new Error(`the bundle has ${entries.length} entries but reads back ${back.length}`);
  for (const e of back) {
    if (e.name === 'MANIFEST.txt') { if (new TextDecoder().decode(e.bytes) !== manifest) throw new Error('MANIFEST.txt does not read back unchanged'); continue; }
    const h = await sha256Hex(e.bytes);
    if (want.get(e.name) !== h) throw new Error(`${e.name} does not read back with the hash written in MANIFEST.txt`);
  }

  return { files: hashed, manifest, zip, integrity: pre, totals, inputs, generatedAt, tool: TOOL };
}
