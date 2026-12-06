// Client package (B5): the bundle the report layer already builds (findings, next steps, report, evidence, MANIFEST) plus the accountant's files:
// accounting CSVs, a client report (md + html), PACKAGE.txt (what grade this is) and PACKAGE-MANIFEST.txt (SHA-256 of every file, MANIFEST.txt included).
// Pure: no clock, no network, no storage. Grade 'excerpt' is built from an excerpt; grade 'full' only from whole files, and a re-drop is verified by hash first.
import { buildBundle } from '../report/bundle.js';
import { SourceBook } from '../report/sources.js';
import { sha256Hex } from '../report/sha256.js';
import { zipStore, readZip } from '../report/zip.js';
import { TOOL } from '../report/version.js';
import { excerptBook, verifyRedrop, validateExcerpt, makeExcerpt } from './excerpt.js';
import { accountingFindingsCsv, accountingTotalsCsv, LOCALES } from './accounting-csv.js';
import { clientReportModel, clientReportMarkdown, clientReportHtml, GRADE_TEXT } from './client-report.js';

const utf8 = (s) => new TextEncoder().encode(String(s));
export class PackageError extends Error { constructor(code, text, issues = []) { super(text); this.name = 'PackageError'; this.code = code; this.issues = issues; } }

const REF = /^[A-Za-z0-9_-]{1,24}$/; const PERIOD = /^[A-Za-z0-9][A-Za-z0-9 _.\/-]{0,23}$/;
const EXTRA = {
  'accounting-findings.csv': 'One row per finding for the accountant: amount in integer minor units and as a decimal, kind of amount, state, rows, evidence file. Estimates and listed amounts are in their own columns (uncounted_*). Nothing is summed across currencies.',
  'accounting-totals.csv': 'Per currency: claimable and its parts, needs review, estimate. The parts add up to claimable; the others are never added to it.',
  'client-report.md': 'A report to hand to the client, in plain text.',
  'client-report.html': 'The same report as one self-contained page with no script and no outside resource. Print it or save it as PDF from the browser.',
  'PACKAGE.txt': 'The package grade (excerpt or full), what it can and cannot support, and the client reference and period.',
  'PACKAGE-MANIFEST.txt': 'SHA-256 of every file in this package, MANIFEST.txt included.',
};

export const packageFileName = (clientRef, period, grade) => `sfa-package-${clientRef}-${String(period).replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${grade}.zip`;

/**
 * ctx: { generatedAt, grade: 'excerpt'|'full', clientRef, period, clientName?, preparedBy?, officeName?, locale?: 'plain'|'es', detailCap?,
 *        excerpt? (grade excerpt, or grade full with `dropped`), dropped?: [{text}] , sources?: [{source,fileName,text}] (grade full) }
 * Refuses: a client reference or period that is not a plain token (the file name never carries a client name), a full grade without whole files,
 * a re-drop that fails the SHA-256 check, an excerpt that fails validation, and anything the bundle's integrity check refuses.
 */
export async function buildClientPackage(report, ctx = {}) {
  const { generatedAt } = ctx;
  if (!generatedAt || Number.isNaN(Date.parse(generatedAt))) throw new PackageError('NO_GENERATED_AT', 'a package needs an ISO generatedAt; nothing here reads the clock.');
  if (!REF.test(String(ctx.clientRef ?? ''))) throw new PackageError('BAD_CLIENT_REF', 'the client reference must be 1 to 24 letters, digits, "_" or "-". Use an id, not a name: it goes into the file name.');
  if (!PERIOD.test(String(ctx.period ?? ''))) throw new PackageError('BAD_PERIOD', 'the period label must be 1 to 24 characters: letters, digits, space, "_", ".", "/" or "-".');
  if (ctx.grade !== 'excerpt' && ctx.grade !== 'full') throw new PackageError('BAD_GRADE', 'grade must be "excerpt" or "full".');
  const locale = ctx.locale ?? 'plain'; if (!LOCALES[locale]) throw new PackageError('BAD_LOCALE', 'locale must be "plain" or "es".');

  let book; let excerptReproduction;
  if (ctx.grade === 'excerpt') {
    if (!ctx.excerpt) throw new PackageError('NO_EXCERPT', 'an excerpt-grade package needs an excerpt.');
    try { validateExcerpt(ctx.excerpt); } catch (e) { throw new PackageError('BAD_EXCERPT', e.message); }
    book = excerptBook(ctx.excerpt); excerptReproduction = ctx.excerpt.reproduction;
  } else if (ctx.excerpt && ctx.dropped) {
    const r = await verifyRedrop(ctx.excerpt, ctx.dropped);
    if (!r.ok) throw new PackageError('REDROP_REFUSED', `the dropped files do not match the excerpt: ${r.issues.map((i) => i.text).join(' ')}`, r.issues);
    book = r.book;
  } else if (ctx.sources) {
    book = new SourceBook(ctx.sources);
  } else throw new PackageError('NO_WHOLE_FILES', 'a full-grade package needs the whole files: pass the dropped files together with the excerpt (they are checked by SHA-256), or the sources.');
  if (ctx.grade === 'full' && book.entries.some((e) => e.excerpt)) throw new PackageError('NO_WHOLE_FILES', 'a full-grade package cannot be built from an excerpt.');

  const meta = { clientRef: ctx.clientRef, period: String(ctx.period), grade: ctx.grade, clientName: ctx.clientName, preparedBy: ctx.preparedBy, officeName: ctx.officeName };
  const bundle = await buildBundle(report, { generatedAt, book, detailCap: ctx.detailCap, excerptReproduction });
  const cap = ctx.detailCap;
  const csvOpts = { book, generatedAt, meta, locale };
  const named = [];
  const add = (name, text) => named.push({ name, bytes: utf8(text) });
  const csvMeta = (ext) => ({ ...csvOpts, ...ext });
  add('accounting-findings.csv', accountingFindingsCsv(report, csvMeta({ reproduction: bundle.integrity.reproduction, detailCap: cap })));
  add('accounting-totals.csv', accountingTotalsCsv(report, csvMeta({})));
  const allNames = [...bundle.files.map((f) => ({ name: f.name, what: f.what })), ...Object.entries(EXTRA).map(([name, what]) => ({ name, what }))].filter((f) => f.name !== 'MANIFEST.txt');
  const model = clientReportModel(report, { book, generatedAt, meta, files: [...allNames, { name: 'MANIFEST.txt', what: 'SHA-256 of every report file and of every file the audit read.' }], inputs: bundle.inputs, detailCap: cap, totals: bundle.totals });
  add('client-report.md', clientReportMarkdown(model));
  add('client-report.html', clientReportHtml(model));
  const L = [`${TOOL.name} ${TOOL.version} - client package`, `client reference: ${ctx.clientRef}`, `period: ${meta.period}`, `package grade: ${ctx.grade}`, `generatedAt: ${generatedAt}`, '', GRADE_TEXT[ctx.grade], ''];
  if (ctx.grade === 'excerpt') L.push('To make a full-grade package, load the original files again. They are accepted only when each one has the SHA-256 listed in MANIFEST.txt under FILES YOU UPLOADED.', '');
  L.push('The package does not contain a sign-off. The client reference is an id typed by the office; this tool does not know who the client is.', 'All figures are arithmetic on rows in the listed files. They do not show that Amazon owes anything and nothing has been filed.');
  add('PACKAGE.txt', L.join('\n') + '\n');

  const all = [...bundle.files.map((f) => ({ name: f.name, bytes: f.bytes })), { name: 'MANIFEST.txt', bytes: utf8(bundle.manifest) }, ...named];
  const order = ['PACKAGE.txt', 'client-report.html', 'client-report.md', 'accounting-findings.csv', 'accounting-totals.csv', 'findings.csv', 'next-steps.csv', 'report.md', 'report.json'];
  const rank = (n) => { const i = order.indexOf(n); return i >= 0 ? i : n === 'MANIFEST.txt' ? 1000 : 100; };
  all.sort((a, b) => rank(a.name) - rank(b.name) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const hashed = []; for (const f of all) hashed.push({ ...f, sha256: await sha256Hex(f.bytes) });
  const pm = [`${TOOL.name} ${TOOL.version} - package manifest`, `grade: ${ctx.grade}`, `generatedAt: ${generatedAt}`, '', 'SHA-256 OF EVERY FILE IN THIS PACKAGE (PACKAGE-MANIFEST.txt is not listed: it is this file)', ...hashed.map((f) => `  ${f.sha256}  ${String(f.bytes.length).padStart(8)}  ${f.name}`), '', 'The hashes catch accidents and partial edits. Anyone who can edit a file and this manifest together can make them agree.'].join('\n') + '\n';
  const entries = [...hashed.map((f) => ({ name: f.name, bytes: f.bytes })), { name: 'PACKAGE-MANIFEST.txt', bytes: utf8(pm) }];
  const zip = zipStore(entries, { date: new Date(generatedAt) });
  const back = readZip(zip); const want = new Map(hashed.map((f) => [f.name, f.sha256]));
  if (back.length !== entries.length) throw new Error('the package does not read back with the same number of files');
  for (const e of back) { if (e.name === 'PACKAGE-MANIFEST.txt') { if (new TextDecoder().decode(e.bytes) !== pm) throw new Error('PACKAGE-MANIFEST.txt does not read back unchanged'); continue; } if (want.get(e.name) !== await sha256Hex(e.bytes)) throw new Error(`${e.name} does not read back with its recorded hash`); }
  return { zip, fileName: packageFileName(ctx.clientRef, meta.period, ctx.grade), files: hashed, manifest: pm, grade: ctx.grade, bundle, model, generatedAt };
}

/**
 * The few-step path for an accountant: the audit has just run on the whole files in memory. One call gives the full-grade package to send now and the
 * excerpt (plain JSON) to keep in the workspace. Nothing else is needed: no file is read twice and no grade is chosen by hand.
 */
export async function prepareClientPackage(report, { sources, generatedAt, clientRef, period, ...rest }) {
  const book = new SourceBook(sources);
  const excerpt = await makeExcerpt(report, book, { generatedAt });
  const full = await buildClientPackage(report, { ...rest, generatedAt, clientRef, period, grade: 'full', sources });
  return { full, excerpt, excerptJson: JSON.stringify(excerpt) };
}
