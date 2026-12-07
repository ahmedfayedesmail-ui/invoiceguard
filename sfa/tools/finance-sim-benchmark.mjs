// The money engine against the simulation corpus, scored on the corpus's own fault ledger.
//
//   node tools/finance-sim-benchmark.mjs [--from 1] [--to 10000] [--every 1] [--overlays] [--json]
//
// SYNTHETIC ONLY. The corpus is gen/generate.js driven by sim/fleet.mjs: seeded seller/period cases, each carrying a
// ledger of the defects the generator planted, computed from the generator's own variables and never from engine output.
// This tool feeds the settlement files of each case to runFinancePipeline (the product's own entry point, source kind
// 'settlement') and scores what comes back against that ledger.
//
// The scoring is the point, so it is stated here rather than implied:
//   * a planted defect is FOUND only when a finding in one of the files it sits in carries a code that speaks to that
//     kind of defect (CHECKED_BY) and, where the code names an object, the object matches;
//   * a finding that asserts a defect and is not explained by a planted defect is a FALSE ALARM;
//   * a finding that says the source could not settle something is an ABSTENTION, counted apart, with the money it
//     leaves open;
//   * a planted defect with no such finding is MISSED, and every kind of defect carries either a check that catches it or
//     a sentence saying why no relationship among this source's money can show it (OUTSIDE).
// A kind with an empty CHECKED_BY is a hole in the engine until the sentence in OUTSIDE is true of the source.
import { generate } from '../gen/generate.js';
import { sellerCase } from '../sim/fleet.mjs';
import { runFinancePipeline, parseExactAmount } from '../src/process/finance/index.js';
import { parseSettlement } from '../src/ingest/settlement.js';
import { datasetFromSettlement } from '../src/process/finance/from-real-data.js';
import { reconcile } from '../src/process/finance/reconcile.js';
import { financialProcess } from '../src/process/finance/process-intelligence.js';
import { logFromSettlementText } from '../src/process/from-settlement.js';
import { agreedRateFindings } from '../src/process/finance/agreed-rate.js';
import { shuffleRows, dupFeeLines, truncateLast, badSummary, skuCaseSplit } from '../sim/overlays.mjs';

/* Findings that say "this source cannot settle it", not "this is wrong". They are counted as abstentions and never as
   defects or as false alarms: a reader who is told the bank leg is missing is being told the truth. */
export const ABSTENTION_CODES = Object.freeze(['SETTLEMENT_RELATION_NOT_CHECKABLE', 'PAYMENT_WITHOUT_ALLOCATION', 'ALLOCATION_SPLIT_NOT_STATED', 'ALLOCATION_TARGET_UNKNOWN', 'SETTLEMENT_LINE_UNKNOWN_ORDER', 'SETTLEMENT_INVOICE_UNKNOWN', 'DUPLICATE_OBJECT_ID_COLLAPSED', 'UNRECOGNISED_FIELD']);

/* Which of the engine's checks speaks to which planted defect. A kind missing here is one no relationship among this
   source's money can show, and OUTSIDE has to say why in a fact about the source. */
export const CHECKED_BY = Object.freeze({
  dup_line: ['SETTLEMENT_UNITS_CHARGED_EXCEED_ORDER'],
  fee_step: ['CHARGED_ABOVE_AGREED']
});

export const OUTSIDE = Object.freeze({
  fee_step: 'the report states the fulfilment fee it charged and never the fee it agreed, so a change of rate leaves every figure in the file adding up; the fee audit reads the same rows against a series and the Fee Preview, which is a different question from whether the money in the report is consistent with itself',
  referral_step: 'the report states the commission it charged and never the rate it agreed, so a change of rate leaves every figure in the file adding up',
  global: 'a fee change across every SKU is the same rate question as a single one: the report states what it charged, not what it agreed',
  surcharge: 'the report states the surcharge it charged; the rate it was agreed at lives in the seller\'s own input, which is not part of the report and is not in this dataset',
  other_lump: 'the report states the adjustment as its own line and its total includes it, so the money is conserved; nothing in the report says the adjustment was not owed',
  dim_inflate: 'the defect is a dimension in the Fee Preview disagreeing with the seller\'s declared dimensions, and no amount in the settlement report depends on it',
  dup_line: 'the report charges a per-unit fee twice for one order item; the same report states how many units the order bought, so this one is inside what the source shows'
});

export const PLANTED_KINDS = ['fee_step', 'referral_step', 'global', 'surcharge', 'other_lump', 'dup_line', 'dim_inflate'];

/* The overlay transforms the fleet already defines, applied to the generated files. The finance layer's own questions are
   the ones that change the money: a total that does not add up, a line added without the total moving, a file cut short,
   the same files imported twice, and the order of rows. */
export function overlayFiles(files, overlay, seed) {
  if (overlay === 'shuffle') return shuffleRows(files, seed);
  if (overlay === 'dupLinesInjected') return dupFeeLines(files);
  if (overlay === 'truncatedTail') return truncateLast(files);
  if (overlay === 'badSummary') return badSummary(files);
  if (overlay === 'skuCaseSplit') return skuCaseSplit(files);
  if (overlay === 'dupImport') return [...files, ...files];
  return files;
}

/* What each of the fleet's overlay transforms does to the money, and which finding it must therefore produce. An overlay
   is not the generator's fault ledger: it is a hard case the fleet already declares a truth for in sim/fleet.mjs, and the
   finance layer either says the same thing about the money or it does not. */
export const OVERLAY_EXPECTED = Object.freeze({
  none: { codes: [], why: 'nothing was changed, so the money has to be consistent with itself' },
  shuffle: { codes: [], why: 'the rows are in another order, so the money has to be consistent with itself' },
  split: { codes: [], why: 'the same rows in shorter periods' },
  dupImport: { codes: ['DUPLICATE_OBJECT_ID_COLLAPSED'], why: 'the same file twice is one settlement seen twice, and no money is invented' },
  badSummary: { codes: ['SETTLEMENT_LINES_NOT_TOTAL'], why: 'a stated total that does not add up is exactly what the line check is for' },
  truncatedTail: { codes: ['SETTLEMENT_LINES_NOT_TOTAL', 'SETTLEMENT_INVOICES_PLUS_CHARGES_NOT_TOTAL'], why: 'a file cut in the middle no longer adds up to the total it states' },
  dupLinesInjected: { codes: ['SETTLEMENT_LINES_NOT_TOTAL', 'SETTLEMENT_UNITS_CHARGED_EXCEED_ORDER'], why: 'a fee line added twice breaks the total and charges more units than the order states' },
  noPreview: { codes: [], why: 'the Fee Preview is not part of this dataset, so the money is the same' },
  previewOtherStore: { codes: [], why: 'the Fee Preview is not part of this dataset, so the money is the same' },
  previewAgrees: { codes: [], why: 'the Fee Preview is not part of this dataset, so the money is the same' },
  skuCaseSplit: { codes: [], why: 'two SKUs that differ only by case are two SKUs, and the money still has to add up' }
});

const emptyTally = () => Object.fromEntries(PLANTED_KINDS.map((k) => [k, { planted: 0, found: 0, missed: 0 }]));

function score(caseRun) {
  const { id, overlay, files, ledger, fileFindings, fileAmounts, fileRelations } = caseRun;
  const caseFindings = caseRun.caseFindings || [];
  const t = { case: id, overlay, files: files.length, planted: 0, found: 0, missed: 0, falseAlarms: 0, abstainingFiles: 0, abstainingMinor: 0, closedFiles: 0, refusedFiles: 0, byKind: emptyTally(), falseAlarmList: [], missedList: [] };
  const used = new Set();
  for (const entry of ledger) {
    if (PLANTED_KINDS.indexOf(entry.kind) === -1) continue;
    t.planted++; t.byKind[entry.kind].planted++;
    const codes = CHECKED_BY[entry.kind] || [];
    const where = new Set((entry.rows || []).map((r) => r.file));
    let hit = null;
    for (const fi of where) {
      for (const f of fileFindings[fi] || []) {
        if (codes.indexOf(f.code) === -1) continue;
        const subject = f.subject || {};
        if (entry.sku && subject.sku && subject.sku !== entry.sku) continue;
        hit = { file: fi, code: f.code, subject: subject };
        used.add(fi + '|' + f.code + '|' + JSON.stringify(subject));
        break;
      }
      if (hit) break;
    }
    if (hit) { t.found++; t.byKind[entry.kind].found++; } else { t.missed++; t.byKind[entry.kind].missed++; t.missedList.push({ kind: entry.kind, sku: entry.sku, day: entry.firstDay, money: entry.money }); }
  }
  const explained = new Set();
  for (const entry of ledger) {
    const codes = CHECKED_BY[entry.kind] || [];
    if (!codes.length) continue;
    for (const fi of new Set((entry.rows || []).map((r) => r.file))) {
      for (const f of fileFindings[fi] || []) {
        if (codes.indexOf(f.code) === -1) continue;
        if (entry.sku && f.subject && f.subject.sku && f.subject.sku !== entry.sku) continue;
        explained.add(fi + '|' + f.code + '|' + ((f.subject && f.subject.sku) || ''));
      }
    }
  }
  for (let fi = 0; fi < files.length; fi++) {
    if (fileRelations[fi] === 'refused') { t.refusedFiles++; continue; }
    const findings = fileFindings[fi] || [];
    const abstain = findings.filter((f) => ABSTENTION_CODES.indexOf(f.code) !== -1);
    const asserting = findings.filter((f) => ABSTENTION_CODES.indexOf(f.code) === -1);
    if (abstain.length) { t.abstainingFiles++; t.abstainingMinor += fileAmounts[fi] || 0; }
    if (fileRelations[fi] === 'closes') t.closedFiles++;
    for (const f of asserting) {
      if (explained.has(fi + '|' + f.code + '|' + ((f.subject && f.subject.sku) || ''))) continue;
      t.falseAlarms++;
      if (t.falseAlarmList.length < 5) t.falseAlarmList.push({ case: id, file: fi, code: f.code, message: f.message });
    }
  }
  /* In overlay mode the case carries one of the fleet's hard cases, whose truth is declared in sim/fleet.mjs rather than
     in the generator's fault ledger. The question is only whether the finance layer says the same thing about the money. */
  if (overlay !== 'none') {
    const expect = OVERLAY_EXPECTED[overlay] || { codes: [] };
    const all = [];
    for (const fs of fileFindings) for (const f of fs) all.push(f);
    for (const code of caseFindings) all.push({ code: code, subject: { caseLevel: true } });
    const asserting = all.filter((f) => ABSTENTION_CODES.indexOf(f.code) === -1);
    /* An overlay that only moves rows around, or that touches a file the money layer never reads, must leave the defect
       findings exactly as the ledger explains them: the test is that nothing is claimed that no planted defect explains.
       An overlay that breaks the money must produce the named finding. */
    const missing = expect.codes.length === 0 ? [] : (all.some((f) => expect.codes.indexOf(f.code) !== -1) ? [] : expect.codes.slice());
    const unexplained = expect.codes.length ? 0 : t.falseAlarms;
    t.expectation = { codes: expect.codes.slice(), why: expect.why, missing: missing, unexplained: unexplained, asExpected: missing.length === 0 && unexplained === 0 };
  }
  return t;
}

function pipelineRun(text, agreement) {
  return runFinancePipeline({ kind: 'settlement', text: text, origin: 'synthetic', fileName: 'sim', agreement: agreement });
}

/* The same file through the same functions the pipeline calls, in the same order, so a mutated module can be handed in.
   This is the path the mutation harness uses; the table in the report comes from runFinancePipeline, and the two are
   compared on every file so a mutation cannot be caught by a difference between the two paths instead of by the defect. */
const cmpStr = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
function directRun(text, injected, agreement) {
  const take = (key, real) => (injected && injected[key] ? injected[key] : real);
  const parsed = parseSettlement(text);
  if (!parsed.ok) return { refused: true, findings: [], amountMinor: 0, relation: 'refused' };
  const built = take('datasetFromSettlement', datasetFromSettlement)(parsed);
  if (!built.dataset) return { refused: true, findings: [], amountMinor: 0, relation: 'refused' };
  const result = take('reconcile', reconcile)(built.dataset);
  const findings = result.findings.map((f) => Object.assign({ severity: 'error', source: 'reconcile' }, f));
  const log = logFromSettlementText(text, { origin: 'synthetic' });
  if (log.ok) {
    const pi = take('financialProcess', financialProcess)({ parsed: parsed, events: log.log.events, settlements: built.settlements, invoices: built.dataset.invoices });
    for (const f of pi.findings) findings.push(Object.assign({ severity: 'error', source: 'process' }, f));
  }
  if (agreement) {
    const ag = take('agreedRateFindings', agreedRateFindings)({ parsed: parsed, feePreviewText: agreement.feePreviewText, store: agreement.store });
    for (const f of ag.findings) findings.push(Object.assign({ severity: 'error', source: 'agreed' }, f));
  }
  findings.sort((a, b) => cmpStr(a.code, b.code) || cmpStr(JSON.stringify(a.subject), JSON.stringify(b.subject)));
  const amountMinor = built.dataset.settlements.reduce((n, s) => n + (Number.isSafeInteger(s.totalMinor) ? s.totalMinor : 0), 0);
  const rel = result.settlements.map((s) => s.relation);
  return { refused: false, findings, amountMinor, relation: rel.some((r) => String(r).startsWith('closes')) ? 'closes' : (rel[0] || 'not stated') };
}

export function runSimBenchmark(options = {}) {
  const from = Number.isInteger(options.from) ? options.from : 1;
  const to = Number.isInteger(options.to) ? options.to : 10000;
  const every = Number.isInteger(options.every) && options.every > 0 ? options.every : 1;
  const useOverlay = options.overlays === true;
  const injected = options.injected || null;
  const direct = options.direct === true || !!injected;
  const totals = { cases: 0, files: 0, abstentionReasons: new Map(), lines: 0, planted: 0, found: 0, missed: 0, falseAlarms: 0, abstainingFiles: 0, abstainingMinor: 0, closedFiles: 0, refusedFiles: 0, byKind: emptyTally(), mismatches: [] };
  const cases = [];
  for (let id = from; id <= to; id += every) {
    const c = sellerCase(id);
    const g = generate(c.config);
    const files = useOverlay ? overlayFiles(g.files, c.overlay, id) : g.files;
    const fileFindings = []; const fileAmounts = []; const fileRelations = []; const pipelineRuns = [];
    const agreement = g.feePreview ? { feePreviewText: g.feePreview } : null;
    let lines = 0;
    for (const text of files) {
      lines += Math.max(0, text.split('\n').length - 2);
      /* With a module handed in (the mutation harness), the run is the direct one, because runFinancePipeline imports its
         own modules and a mutated one would never be reached. Without it, the run is the product's own entry point. */
      const d = (direct || injected) ? directRun(text, injected, agreement) : null;
      if (injected) {
        fileFindings.push(d.findings);
        fileAmounts.push(d.amountMinor);
        fileRelations.push(d.relation);
        continue;
      }
      const r = pipelineRun(text, agreement);
      pipelineRuns.push(r);
      const findings = r.findings || [];
      const amountMinor = (r.dataset && Array.isArray(r.dataset.settlements)) ? r.dataset.settlements.reduce((n, s) => n + (Number.isSafeInteger(s.totalMinor) ? s.totalMinor : 0), 0) : 0;
      const rel = r.reconcile && Array.isArray(r.reconcile.settlements) ? r.reconcile.settlements.map((s) => s.relation) : [];
      for (const sentence of r.notEstablished || []) {
        const key = String(sentence).replace(/^line [0-9]+ /, 'line N ').replace(/^settlement [^ ]+ /, 'settlement X ').replace(/[0-9]+/g, 'N');
        totals.abstentionReasons.set(key, (totals.abstentionReasons.get(key) || 0) + 1);
      }
      fileFindings.push(findings);
      fileAmounts.push(amountMinor);
      fileRelations.push(r.status === 'refused' ? 'refused' : (rel.some((x) => String(x).startsWith('closes')) ? 'closes' : (rel[0] || 'not stated')));
      if (d) {
        const same = JSON.stringify(d.findings.map((f) => [f.code, f.subject])) === JSON.stringify(findings.map((f) => [f.code, f.subject]));
        if (!same && totals.mismatches.length < 10) totals.mismatches.push({ case: id, pipeline: findings.map((f) => f.code), direct: d.findings.map((f) => f.code) });
      }
    }
    const datasets = [];
    for (const r of pipelineRuns) if (r && r.dataset) datasets.push(r.dataset);
    let caseFindings = [];
    if (datasets.length > 1) {
      const merged = { currency: datasets[0].currency, invoices: [], payments: [], settlements: [], payouts: [], bankTransactions: [] };
      for (const d of datasets) {
        merged.invoices.push(...(d.invoices || []));
        merged.settlements.push(...(d.settlements || []));
      }
      caseFindings = (runFinancePipeline({ kind: 'dataset', dataset: merged, origin: 'synthetic', label: 'case-' + id }).findings || []).map((f) => f.code);
    }
    const t = score({ id, overlay: useOverlay ? c.overlay : 'none', files, ledger: g.ledger, fileFindings, fileAmounts, fileRelations, caseFindings });
    cases.push(t);
    totals.cases++; totals.files += t.files; totals.lines += lines;
    totals.planted += t.planted; totals.found += t.found; totals.missed += t.missed; totals.falseAlarms += t.falseAlarms;
    totals.abstainingFiles += t.abstainingFiles; totals.abstainingMinor += t.abstainingMinor; totals.closedFiles += t.closedFiles; totals.refusedFiles += t.refusedFiles;
    for (const k of PLANTED_KINDS) { totals.byKind[k].planted += t.byKind[k].planted; totals.byKind[k].found += t.byKind[k].found; totals.byKind[k].missed += t.byKind[k].missed; }
  }
  return { totals, cases };
}

const cmpStr2 = null;
const arg = (name, dflt) => { const i = process.argv.indexOf('--' + name); return i === -1 ? dflt : (process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : true); };
if (process.argv[1] && process.argv[1].endsWith('finance-sim-benchmark.mjs')) {
  const opts = { from: Number(arg('from', 1)), to: Number(arg('to', 10000)), every: Number(arg('every', 1)), overlays: arg('overlays', false) === true };
  const t0 = Date.now();
  const { totals, cases } = runSimBenchmark(opts);
  const money = (m) => (m / 100).toFixed(2);
  if (arg('json', false) === true) { console.log(JSON.stringify(Object.assign({}, totals, { abstentionReasons: Object.fromEntries(totals.abstentionReasons) }), null, 1)); process.exit(0); }
  const range = 'cases ' + opts.from + '..' + opts.to + (opts.every > 1 ? ' step ' + opts.every : '');
  console.log('SYNTHETIC ONLY. The simulation corpus (' + range + ', ' + (opts.overlays ? 'with the fleet overlay each case carries' : 'plain, no overlay') + ') through runFinancePipeline, source kind settlement.');
  console.log('');
  console.log('seller-period files      ' + totals.files + ' in ' + totals.cases + ' cases, ' + totals.lines + ' lines');
  console.log('planted defects          ' + totals.planted);
  console.log('found (true positives)   ' + totals.found);
  console.log('missed                   ' + totals.missed);
  console.log('false alarms             ' + totals.falseAlarms);
  console.log('files that abstained     ' + totals.abstainingFiles + ' of ' + totals.files + ', leaving ' + money(totals.abstainingMinor) + ' minor-unit-sum left open');
  console.log('files whose settlement closes (invoices + charges = stated total) ' + totals.closedFiles + ' of ' + totals.files);
  console.log('files the reader refused ' + totals.refusedFiles);
  console.log('');
  console.log('kind'.padEnd(16) + 'planted'.padStart(9) + 'found'.padStart(7) + 'missed'.padStart(8) + '  check');
  for (const k of PLANTED_KINDS) {
    const b = totals.byKind[k];
    const codes = CHECKED_BY[k] || [];
    console.log(k.padEnd(16) + String(b.planted).padStart(9) + String(b.found).padStart(7) + String(b.missed).padStart(8) + '  ' + (codes.length ? codes.join(',') : 'none: ' + OUTSIDE[k]));
  }
  if (totals.mismatches.length) { console.log(''); console.log('PIPELINE AND DIRECT PATHS DISAGREE on ' + totals.mismatches.length + ' file(s): ' + JSON.stringify(totals.mismatches)); }
  const fa = cases.flatMap((c) => c.falseAlarmList).slice(0, 10);
  if (fa.length) { console.log(''); console.log('false alarms:'); for (const f of fa) console.log('  case ' + f.case + ' file ' + f.file + ' ' + f.code + ': ' + f.message); }
  if (opts.overlays) {
    const byOverlay = new Map();
    for (const c of cases) {
      if (!c.expectation) continue;
      const k = c.overlay;
      if (!byOverlay.has(k)) byOverlay.set(k, { cases: 0, files: 0, asExpected: 0, missing: new Map(), unexpected: new Map(), codes: new Map(), why: c.expectation.why });
      const b = byOverlay.get(k); b.cases++; b.files += c.files;
      if (c.expectation.asExpected) b.asExpected++;
      for (const m of c.expectation.missing) b.missing.set(m, (b.missing.get(m) || 0) + 1);
      if (c.expectation.unexplained) b.unexpected.set('findings no planted defect explains', (b.unexpected.get('findings no planted defect explains') || 0) + c.expectation.unexplained);
    }
    console.log('');
    console.log('overlay'.padEnd(18) + 'cases'.padStart(6) + 'files'.padStart(7) + 'as expected'.padStart(13) + '  what the money has to show');
    for (const [k, b] of [...byOverlay].sort((a, c) => cmpStr(a[0], c[0]))) {
      console.log(k.padEnd(18) + String(b.cases).padStart(6) + String(b.files).padStart(7) + String(b.asExpected).padStart(13) + '  ' + b.why + (b.missing.size ? ' | missing ' + [...b.missing].map(([c2, n]) => c2 + ' x' + n).join(', ') : '') + (b.unexpected.size ? ' | unexpected ' + [...b.unexpected].map(([c2, n]) => c2 + ' x' + n).join(', ') : ''));
    }
  }
  if (totals.abstentionReasons.size) {
    console.log('');
    console.log('why files abstained, by sentence (the count is files, not lines):');
    for (const [k, n] of [...totals.abstentionReasons].sort((a, b) => b[1] - a[1]).slice(0, 8)) console.log('  ' + String(n).padStart(6) + '  ' + k.slice(0, 150));
  }
  console.log('');
  console.log('elapsed ' + (Date.now() - t0) + ' ms');
}
