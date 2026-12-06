// findings.csv: one row per finding, in the report's own order (the engine sorts by money), with
// the claim state, the reason codes, the next step and the rows cited. Totals are separate rows at
// the end and live in their own three columns, so an estimate can never sit in a claimable column.
import { exportView, rankInCurrency } from './view.js';
import { clean, csvRow, keyOf, titleText, nounFor } from './text.js';
import { KNOWN } from '../dictionary.js';
import { claimStateOf, reasonCodesOf, STATE_TEXT, reasonText, filingStateOf, filingBlockersOf } from './state.js';
import { resolveTotals } from './totals.js';
import { formatMinor, toMinor, isUnsafeBucket, UNSAFE_TOTAL_TEXT } from './money.js';
import { figureFor } from './figure.js';
import { nextStep } from './next-step.js';
import { refsOf } from './sources.js';
import { referenceOf } from './reference.js';
import { partialInfo } from './partial.js';
import { feeTypeOf } from './fee-types.js';

// The columns that carry an amount the file stated. Only these keep the bytes a number was written with; every other column
// neutralises a leading =, +, -, @, tab or CR so file text can never start a formula (parent ruling, 11:36 PM).
export const AMOUNT_COLUMNS = new Set(['money', 'money_minor', 'extra_money', 'extra_money_minor', 'total_claimable', 'total_needs_review', 'total_estimate', 'part_of_claimable']);
const AMOUNT_FLAGS = (header) => header.map((h) => AMOUNT_COLUMNS.has(h));
export const FINDINGS_HEADER = [
  'rank', 'finding_id', 'finding_key', 'rule', 'kind', 'field_id', 'claim_state', 'filing_state', 'route_status', 'route_label', 'filing_blockers', 'state_meaning', 'reason_codes', 'currency',
  'money', 'money_minor', 'extra_money', 'extra_money_minor', 'units', 'orders', 'sku',
  'first_posted_date', 'last_posted_date', 'confidence', 'title', 'formula', 'what_this_does_not_prove',
  'next_step', 'next_step_attach', 'next_step_deadline', 'rows_cited', 'rows_total', 'rows_truncated',
  'file_data_quality', 'total_claimable', 'total_needs_review', 'total_estimate', 'part_of_claimable', 'rank_in_currency',
];

// The amount cells read figure.js, the one place that decides what a finding's figure is. There is no second opinion here: a figure that
// figure.js refuses prints no amount and says why in state_meaning, and a figure with no stated currency prints the amount with the words
// report.md uses, never a bare number beside a currency label that is not there.
const noCurrencyText = (major) => `${formatMinor(toMinor(major, null), null)} (no currency stated)`;
const cellOf = (fig) => (fig.currency == null ? { text: noCurrencyText(fig.major), minor: '' } : { text: formatMinor(fig.minor, fig.currency), minor: String(fig.minor) });

export function findingsCsv(report, opts = {}) {
  report = exportView(report, opts.book, { generatedAt: opts.generatedAt });
  const findings = Array.isArray(report?.findings) ? report.findings : [];
  const resolved = opts.totals ?? resolveTotals(report ?? {});
  const dq = (report?.dataQuality ?? []).join(' | ') || 'no data-quality problems detected (this does not mean the file is complete)';
  const pInfo = partialInfo(report, opts.book);
  const out = [csvRow(FINDINGS_HEADER, AMOUNT_FLAGS(FINDINGS_HEADER))];
  const inCur = rankInCurrency(findings);
  findings.forEach((f, i) => {
    const rank = i + 1;
    const state = claimStateOf(f);
    const reasons = reasonCodesOf(f);
    const next = nextStep(f, { rank, state, fileNames: opts.fileNames ?? [], generatedAt: opts.generatedAt, detailCap: opts.detailCap });
    // A figure held because the lines may be repeats prints no amount (the counted repeat may be the whole figure); the reason code and next step say why.
    const dupHeld = (f.holds ?? []).some((h) => h.dupLines || h.nearDupLines);
    const fig = figureFor(f, state);
    const refused = fig.status === 'refused';
    const usable = fig.status === 'ok';
    const money = !dupHeld && usable && fig.source === 'money' ? cellOf(fig) : { text: '', minor: '' };
    const extra = usable && fig.source === 'extraMoney' ? cellOf(fig) : { text: '', minor: '' };
    const figureWords = refused ? `The figure is not shown: ${fig.why}.` : (usable && fig.currency == null ? 'The file states no currency for this figure, so it is in no total.' : '');
    out.push(csvRow(FINDINGS_HEADER.map((h) => ({
      rank,
      rank_in_currency: inCur[i],
      // finding_id is the client's label ('finding 3', a position); finding_key is the machine key, a salted hash of the finding's
      // identity (text.js keyOf), so a reader can map a row to a finding without the internal id ever being rendered.
      finding_id: referenceOf(rank),
      finding_key: keyOf(f.id),
      rule: f.rule ?? '',
      kind: f.kind ?? '',
      field_id: feeTypeOf(f), // the identity's fee/field component, a data column: the no-codes rule applies to prose surfaces, not to this
      claim_state: state,
      filing_state: filingStateOf(f) ?? '',
      route_status: f.routeStatus ?? '',
      route_label: f.routeLabel ?? '',
      filing_blockers: filingBlockersOf(f).map((b) => b.code).join('; '),
      state_meaning: [STATE_TEXT[state] ?? '', figureWords].filter(Boolean).join(' '),
      reason_codes: reasonText(reasons),
      currency: f.currency ?? '',
      money: money.text,
      money_minor: money.minor,
      extra_money: extra.text,
      extra_money_minor: extra.minor,
      units: f.units ?? '',
      orders: f.orders ?? '',
      sku: f.sku ?? '',
      first_posted_date: f.firstDay ?? '',
      last_posted_date: f.lastDay ?? '',
      confidence: f.confidence ?? '',
      title: titleText(f, rank, 300, KNOWN),
      formula: f.formula ?? '',
      what_this_does_not_prove: f.doesNotProve ?? '',
      next_step: next.action,
      next_step_attach: next.attach.join('; '),
      next_step_deadline: next.deadlineText,
      rows_cited: (f.refs ?? []).length,
      rows_total: f.refsTotal ?? (f.refs ?? []).length,
      rows_truncated: f.refsTruncated ? 'yes' : 'no',
      file_data_quality: dq,
      total_claimable: '',
      total_needs_review: '',
      total_estimate: '',
      part_of_claimable: '',
    })[h]), AMOUNT_FLAGS(FINDINGS_HEADER)));
  });

  for (const [cur, b] of Object.entries(resolved.byCurrency)) {
    for (const [bucket, col] of [['claimable', 'total_claimable'], ['needsReview', 'total_needs_review'], ['estimate', 'total_estimate']]) {
      // One figure per state per currency. A state with no money and no findings has no row, so a column never carries repeated zeros to add up.
      if (bucket !== 'claimable' && !b[bucket].minor && !b[bucket].count) continue;
      const row = Object.fromEntries(FINDINGS_HEADER.map((h) => [h, '']));
      row.finding_id = `TOTAL_${bucket.toUpperCase()}`;
      row.rule = 'TOTAL';
      row.kind = bucket;
      row.claim_state = bucket === 'needsReview' ? 'needs_review' : bucket;
      row.currency = cur;
      // Fail closed (NS): an unavailable total keeps its amount cells empty and says so in words, never a blank or a zero.
      row[col] = isUnsafeBucket(b[bucket]) ? '' : formatMinor(b[bucket].minor, cur);
      row.title = (isUnsafeBucket(b[bucket]) ? `${UNSAFE_TOTAL_TEXT}, in ${cur} (${b[bucket].count} ${nounFor(b[bucket].count, 'finding')}). ` : '') + (bucket === 'claimable'
        ? `Total of findings with money we can point to in your files, in ${cur} (${b[bucket].count} ${nounFor(b[bucket].count, 'finding')})`
        : bucket === 'needsReview'
          ? `Total of findings that need a person to decide first, in ${cur} (${b[bucket].count} ${nounFor(b[bucket].count, 'finding')}); never added to the money we can point to in your files`
          : `Total of estimates in ${cur} (${b[bucket].count} ${nounFor(b[bucket].count, 'finding')}); never added to the money we can point to in your files`);
      if (pInfo.partial) row.title += ' | ' + pInfo.sentence;
      row.formula = 'Integer minor units, one currency at a time. Amounts are never added across currencies.';
      row.file_data_quality = dq;
      out.push(csvRow(FINDINGS_HEADER.map((h) => row[h]), AMOUNT_FLAGS(FINDINGS_HEADER)));
      if (bucket === 'claimable' && b.filing?.ready && b.filing.held && b.filing.noRoute && b.filing.pastWindow) {
        // ready, held and no-route are three separate figures; none is added into another.
        for (const [part, label] of [['ready', 'the figure you can ask Amazon about'], ['held', 'held until a seller action; not added to ready'], ['noRoute', 'found, with no claim route stated; not added to ready'], ['pastWindow', 'past the window you entered; not added to ready']]) {
          const r = Object.fromEntries(FINDINGS_HEADER.map((h) => [h, '']));
          r.finding_id = `TOTAL_${part === 'noRoute' ? 'NO_ROUTE' : part === 'pastWindow' ? 'PAST_WINDOW' : part.toUpperCase()}`; r.rule = 'TOTAL'; r.kind = part; r.claim_state = 'claimable'; r.currency = cur;
          if (!b.filing[part].minor && !b.filing[part].count && !isUnsafeBucket(b.filing[part])) continue;
          // The parts of the claimable total sit in their own column, never in total_claimable: summing total_claimable counts the money once.
          r.part_of_claimable = isUnsafeBucket(b.filing[part]) ? '' : formatMinor(b.filing[part].minor, cur);
          r.title = `${isUnsafeBucket(b.filing[part]) ? UNSAFE_TOTAL_TEXT + '. ' : ''}Part of the total above (money we can point to in your files): ${label} in ${cur} (${b.filing[part].count} ${nounFor(b.filing[part].count, 'finding')}). Not added to it.${pInfo.partial ? ' | ' + pInfo.sentence : ''}`;
          r.formula = 'Integer minor units, one currency at a time. Amounts are never added across currencies.';
          r.file_data_quality = dq;
          out.push(csvRow(FINDINGS_HEADER.map((h) => r[h]), AMOUNT_FLAGS(FINDINGS_HEADER)));
        }
      }
    }
  }
  for (const x of resolved.excluded) {
    const row = Object.fromEntries(FINDINGS_HEADER.map((h) => [h, '']));
    // The client reference, the same label every other row carries, never the engine's id (F1).
    row.finding_id = `EXCLUDED:${referenceOf(x.rank) || 'a finding'}`;
    row.rule = 'EXCLUDED';
    row.kind = x.state;
    row.claim_state = x.state;
    row.currency = x.currency ?? '';
    row.money = x.minor == null ? '' : formatMinor(x.minor, x.currency);
    row.title = `Figure kept out of every total: ${x.why}`;
    out.push(csvRow(FINDINGS_HEADER.map((h) => row[h]), AMOUNT_FLAGS(FINDINGS_HEADER)));
  }

  const note = Object.fromEntries(FINDINGS_HEADER.map((h) => [h, '']));
  note.rule = 'NOTE';
  note.title = 'Read the file_data_quality column before using any number in this file';
  note.formula = clean(resolved.note ?? '', 500);
  note.what_this_does_not_prove = 'Arithmetic on rows in your own file. It is not the view Amazon takes of those charges.';
  if (pInfo.partial) note.formula = (note.formula ? note.formula + ' ' : '') + pInfo.sentence;
  note.file_data_quality = dq;
  out.push(csvRow(FINDINGS_HEADER.map((h) => note[h]), AMOUNT_FLAGS(FINDINGS_HEADER)));
  return out.join('\n') + '\n';
}
