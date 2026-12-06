// A3: fee-type analysis with provenance down to the source row.
//
// The question a person actually asks about a fee figure is "which fees is this made of, and where in my file does each part come from". This module
// answers exactly that, from the findings the engine already produced, and it answers it in a way that can be checked: every figure here is the sum of
// the findings listed under it, every finding carries the file and line references it was built from, and a figure that is held is never inside a total.
//
// Three rules this file exists to enforce, not to describe:
// - The three kinds of figure the report already keeps apart stay apart here too: money we can point to and claim, money that needs a person to decide
//   first, and an estimate. They are never summed into one number, and each is checked against the report's own total for that kind.
// - Money is never added across currencies. Each currency has its own list and its own totals, and a currency the file does not state is listed as
//   unknown, never folded into a stated one.
// - A held figure is shown with the reason it is held, and the entry says it is in no total.
import { claimStateOf, filingStateOf } from './state.js';
import { ruleWords } from '../engine/derive/coverage.js';
import { figureFor } from './figure.js';
import { fromMinor, moneyText, UNSAFE_TOTAL_TEXT, normCurrency } from './money.js';
/** A figure as words: the unavailable sentence when it keeps no exact number, never a bare currency code. */
const fmt = (minor, cur) => (minor == null ? UNSAFE_TOTAL_TEXT : moneyText(minor, cur));
/** True when the two exact figures differ, or when either is unavailable. An unavailable figure never agrees with anything. */
const differ = (r, b) => r == null || b == null || r !== b;
/** Sum of exact minor figures, or null as soon as any is unavailable or the running sum leaves the safe range. */
const sumNullable = (list) => { let t = 0; for (const x of list) { if (x == null || !Number.isSafeInteger(t + x)) return null; t += x; } return t; };

// The state names the report already uses, mapped to the kind of figure a person sees. Everything not listed here is held: shown, never counted.
// Claimable money is split by what the report's own filing state says, because only money that is READY can be phrased as money a person can claim.
// Held claimable money and claimable money with no stated route stay inside the report's claimable total, and here they are their own kinds.
const KIND_OF = { claimable: 'claimable', needs_review: 'review', estimate_only: 'estimate' };
const KINDS = ['claimable', 'claimableHeld', 'claimableNoRoute', 'claimablePastWindow', 'review', 'estimate'];
const CLAIM_SIDES = ['claimable', 'claimableHeld', 'claimableNoRoute', 'claimablePastWindow'];
const kindOf = (f, state) => {
  const k = KIND_OF[state] ?? 'held';
  if (k !== 'claimable') return k;
  const fs = filingStateOf(f);
  // A finding with no filing state is not ready: nothing says it can be filed (same rule as totals.js).
  return fs === 'ready' ? 'claimable' : fs === 'held' ? 'claimableHeld' : fs === 'past_window' ? 'claimablePastWindow' : 'claimableNoRoute';
};

/** The fee type a finding belongs to, in the person's terms: the fee description the file states, or the rule's own subject when it names none. */
// The finding's fee or field id: the identity component the export carries so a reader can tell which fee a row is about without
// reading a title sentence. Exported because findings.csv and next-steps.csv both need it and it must be one definition.
export const feeTypeOf = (f) => String(f?.feeLine ?? f?.amountDescription ?? f?.desc ?? '').trim() || (f?.rule ? `rule ${f.rule}` : 'unstated fee');

/** The same fee type in the words a person reads: the description the file itself states when it states one, otherwise the rule's
 *  own label from RULE_LABELS. feeTypeOf stays the machine identity (findings.csv carries it), so the client text and the machine
 *  column can never disagree about which fee a figure belongs to. */
const feeWording = (f) => String(f?.descriptionLabel ?? f?.feeLine ?? f?.amountDescription ?? f?.desc ?? '').trim();
export const feeWordsFor = (f) => feeWording(f) || ruleWords(f?.rule ?? null);
/** The same words, or null when the finding states no fee at all. Used where naming the money would mean inventing a name for it. */
export const feeWordsOrNull = (f) => feeWording(f) || null;

/** The rows a list names, deduplicated: { file, line } only, in the order given. Both must be whole numbers as written (D5, peer review): a file of '0'
 *  or a line of 1.5 is not a row, and '0' would print as "file 01" once the reader adds one. A ref that is not a row is left out, never coerced. */
const rowsOf = (list) => { const out = []; const seen = new Set(); for (const r of list ?? []) { if (!r || !Number.isInteger(r.file) || r.file < 0 || !Number.isInteger(r.line)) continue; const k = `${r.file}:${r.line}`; if (seen.has(k)) continue; seen.add(k); out.push({ file: r.file, line: r.line }); } return out; };

// A finding's figure, its currency and its minor units come from figure.js (figureFor), the same function totals.js reads. There is no second definition here.

/** One cell of the report's own totals in minor units, or null when the report does not carry it. A missing cell is never read as zero. */
const cellMinor = (t) => {
  if (t == null) return null;
  if (typeof t === 'number') return Number.isSafeInteger(t) ? t : null; // 499.6 is not a count of minor units, so it agrees with nothing
  if (typeof t !== 'object' || t.unsafe === true) return null;
  return Number.isSafeInteger(t.minor) ? t.minor : null;
};
/** The report's cell exists but states no exact number: flagged unsafe, or a minor that is not a safe integer. Different from a cell that is missing. */
const cellUnavailable = (t) => typeof t === 'number' ? !Number.isSafeInteger(t) : t != null && typeof t === 'object' && (t.unsafe === true || (t.minor != null && !Number.isSafeInteger(t.minor)));
/** Where the report keeps each kind. The claimable kinds come from the report's filing split; the claimable total must equal their sum. */
const reportRaw = (totals, cur, kind) => {
  const c = totals?.byCurrency?.[cur];
  if (!c) return null;
  if (kind === 'review') return c.needsReview;
  if (kind === 'estimate') return c.estimate;
  if (kind === 'claimable') return c.filing?.ready;
  if (kind === 'claimableHeld') return c.filing?.held;
  if (kind === 'claimableNoRoute') return c.filing?.noRoute;
  if (kind === 'claimablePastWindow') return c.filing?.pastWindow;
  return null;
};
const reportCell = (totals, cur, kind) => cellMinor(reportRaw(totals, cur, kind));
const says = (raw, cur) => (cellUnavailable(raw) ? 'an unavailable figure (it exceeds the exact numeric range)' : raw == null || cellMinor(raw) == null ? 'nothing for this' : moneyText(cellMinor(raw), cur));

/**
 * feeTypeBreakdown({ findings, totals }) -> {
 *   currencies: [{ currency, kinds: { claimable: [entry], review: [entry], estimate: [entry] }, held: [entry], types: [entry] }],
 *   unknownCurrency: same shape for figures whose currency the file does not state,
 *   totalsByCurrency: { EUR: { claimable: minor, review: minor, estimate: minor } } built from the entries, one figure per kind,
 *   checks: { everyFigureHasSourceRow, kindsNeverMixed, listedKindsAddUpToTheirTotals, heldExcluded, reportTotalsAgree, singleCurrencyPerFigure, nothingRefused }
 * }
 * The checks are computed, not asserted: a caller that renders this can show them, and a test can fail on them.
 */
export function feeTypeBreakdown({ findings = [], totals = null } = {}) {
  const byCurrency = new Map();
  const refused = [];
  const bucket = (cur) => { const k = cur || ''; if (!byCurrency.has(k)) byCurrency.set(k, new Map()); return byCurrency.get(k); };
  for (const f of findings) {
    if (f == null) continue;
    const state = claimStateOf(f);
    let kind = kindOf(f, state);
        // A listing-only entry (no figure by design) is not a fee total: it is listed, with no money, and it never enters a sum.
    const fg = figureFor(f, state);
    if (fg.status === 'refused') {
      // A refused figure makes its currency's kind total unavailable (parent ruling, 11:20 PM): a total that reads as complete while a figure
      // was refused is a confident wrong answer, and the breakdown and the report's own totals must never say two different things about the
      // same money. The kind is the one the finding's own state puts it in; other kinds and other currencies are untouched. A refused figure
      // whose currency cannot be read is listed and counted nowhere.
      const rc = normCurrency(f.currency) ?? (typeof fg.currency === 'string' ? fg.currency : null);
      refused.push({ id: f.id ?? null, why: fg.why, currency: rc, kind });
      continue;
    }
    // No figure of the kind this state counts: totals.js counts nothing and lists it as excluded, so here it is listed with no figure and never as a counted kind with a zero.
    const noFigure = fg.status === 'none' && kind !== 'held';
    if (noFigure) kind = 'held';
    const minor = fg.status === 'ok' && fg.minor != null ? fg.minor : null;
    const curKey = fg.status === 'ok' ? (fg.currency ?? '') : (normCurrency(f.currency) ?? '');
    const types = bucket(curKey);
    const key = `${kind}\u0000${feeTypeOf(f)}`;
    const entry = types.get(key) ?? { feeLine: feeTypeOf(f), feeWords: feeWordsFor(f), kind, state, minor: 0, money: 0, count: 0, refs: [], baselineRefs: [], refsTotal: 0, heldBecause: [], inTotals: kind !== 'held', inClaimableNumber: kind === 'claimable', seenStates: new Set(), seenCurrencies: new Set() };
    entry.count += 1;
    if (fg.status === 'ok') entry.figured = true;
    entry.seenStates.add(state);
    entry.seenCurrencies.add(curKey);
    // The rows that make the figure, and, apart from them, the rows that show the old price. They answer different questions and are never one list.
    for (const r of rowsOf(f.refs)) { if (!entry.refs.some((x) => x.file === r.file && x.line === r.line)) entry.refs.push(r); }
    for (const r of rowsOf(f.baselineRefs)) { if (!entry.baselineRefs.some((x) => x.file === r.file && x.line === r.line)) entry.baselineRefs.push(r); }
    entry.refsTotal = entry.refs.length;
    if (minor != null) { if (entry.minor == null || !Number.isSafeInteger(entry.minor + minor)) { entry.minor = null; entry.money = null; } else { entry.minor += minor; entry.money = fromMinor(entry.minor, fg.currency); } }
    if (kind === 'held') {
      const why = noFigure ? 'no amount could be worked out for it from the files' : String(f.holds?.[0]?.text ?? f.holdReason ?? f.confidence ?? 'held for review');
      if (!entry.heldBecause.includes(why)) entry.heldBecause.push(why);
    }
    types.set(key, entry);
  }
  const shape = (k) => {
    const types = [...(byCurrency.get(k)?.values() ?? [])].sort((a, b) => Math.abs(b.minor) - Math.abs(a.minor) || a.feeLine.localeCompare(b.feeLine));
    const kinds = Object.fromEntries(KINDS.map((k) => [k, []]));
    for (const t of types) if (kinds[t.kind]) kinds[t.kind].push(t);
    const held = types.filter((t) => t.kind === 'held');
    return { currency: k || null, types, kinds, held };
  };
  const keys = [...byCurrency.keys()];
  const stated = keys.filter((k) => k !== '');
  const currencies = stated.map(shape);
  const unknownCurrency = keys.includes('') ? shape('') : null;
  const sumOf = (list) => sumNullable(list.map((t) => t.minor));
  const totalsByCurrency = {};
  for (const c of currencies) totalsByCurrency[c.currency] = Object.fromEntries(KINDS.map((k) => [k, sumOf(c.kinds[k])]));
  // A kind total in a currency where a figure was refused keeps no number. The readable entries under it stay listed; they are not totalled.
  const refusedKinds = {}; // currency -> Set(kind) made unavailable by a refusal, so the sentence can say which cause it is
  for (const r of refused) {
    if (!r.currency || !totalsByCurrency[r.currency] || !(r.kind in totalsByCurrency[r.currency])) continue;
    totalsByCurrency[r.currency][r.kind] = null;
    (refusedKinds[r.currency] ??= new Set()).add(r.kind);
  }
  // Every entry, including the ones whose currency the file does not state: money with no currency still has to name the rows it came from.
  const allTypes = [...currencies.flatMap((c) => c.types), ...(unknownCurrency ? unknownCurrency.types : [])];
  return {
    currencies,
    unknownCurrency,
    refused,
    totalsByCurrency,
    // Currencies whose kind totals a refused figure kept out of the sum: { EUR: ['claimable'] }. Read by the sentence, never summed.
    refusedKinds: Object.fromEntries(Object.entries(refusedKinds).map(([k, v]) => [k, [...v]])),
    checks: {
      // Every fee type that carries money names at least one row in the file it came from.
      everyFigureHasSourceRow: allTypes.filter((t) => t.figured).every((t) => t.refs.length > 0),
      // No entry mixes two kinds of figure, and no entry mixes two states: one entry is one fee type in one kind.
      kindsNeverMixed: allTypes.every((t) => t.kind === 'held' || t.seenStates.size === 1),
      // Each kind's total is exactly the sum of the entries listed under it, checked against the same figure summed straight from the findings.
      // Two sides with no figure were not compared: that is null, never true (parent ruling, 11:20 PM). A reassurance is allowed only where
      // figures were really compared, so a check that reads true on nothing would be a claim with no work behind it.
      // D8 (peer review): this check is a KIND-MAPPING check and its name now says so. It adds up the same findings' figures again through the same
      // figureFor and compares that with the kind totals built from those findings, so a bug inside figureFor cancels on both sides and cannot fail
      // it. It catches a finding filed under the wrong kind; it does not prove any figure right. reportTotalsAgree compares against the report's own
      // cells, and reproduce compares a figure against its cited rows: those are the figure checks, this is not one.
      listedKindsAddUpToTheirTotals: (() => {
        let compared = 0;
        for (const c of currencies) for (const kind of KINDS) {
          const listed = totalsByCurrency[c.currency][kind];
          const fromFindings = sumNullable(findings.filter((f) => f != null && kindOf(f, claimStateOf(f)) === kind)
            .map((f) => figureFor(f, claimStateOf(f))).filter((g) => g.status === 'ok' && g.currency === c.currency).map((g) => g.minor));
          if (fromFindings == null || listed == null) continue; // nothing to compare on one side or the other: not compared
          compared += 1;
          if (differ(fromFindings, listed)) return false; // a real disagreement, said out loud
        }
        return compared ? true : null; // no comparison at all: null, never true
      })(),
      // Nothing held reaches a total: no held entry is in a total.
      heldExcluded: allTypes.every((t) => t.kind === 'held' ? t.inTotals === false : t.inTotals === true),
      // The breakdown agrees with the report: for every currency and every kind the breakdown's figure equals the report's own cell for it, and the
      // report's claimable total equals the sum of the four claimable kinds. A cell the report does not carry is NOT agreement: it is false. With no
      // totals at all the check cannot be made and is null, never true.
      reportTotalsAgree: (() => {
        if (totals == null) return null;
        if (!totals.byCurrency || typeof totals.byCurrency !== 'object') return false;
        const inReport = Object.keys(totals.byCurrency).filter((k) => ['claimable', 'needsReview', 'estimate'].some((n) => cellMinor(totals.byCurrency[k]?.[n]) != null || cellUnavailable(totals.byCurrency[k]?.[n])));
        // Nothing on either side: nothing was compared, so the check cannot say yes.
        if (!currencies.length && !inReport.length) return null;
        for (const cur of inReport) if (!totalsByCurrency[cur] && ['claimable', 'needsReview', 'estimate'].some((k) => cellUnavailable(totals.byCurrency[cur][k]) || (cellMinor(totals.byCurrency[cur][k]) ?? 0) !== 0)) return false;
        return currencies.every((c) => {
          // The report lists no entry for a currency in which nothing is counted (every figure there is held). That is the report saying "nothing counted",
          // so it agrees only with a breakdown that counts nothing in that currency. An entry that exists but lacks a cell is still not agreement.
          if (!totals.byCurrency[c.currency]) return KINDS.every((k) => totalsByCurrency[c.currency][k] === 0);
          for (const kind of KINDS) { const r = reportCell(totals, c.currency, kind); if (differ(r, totalsByCurrency[c.currency][kind])) return false; }
          const claimable = cellMinor(totals.byCurrency?.[c.currency]?.claimable);
          return claimable != null && !differ(claimable, sumNullable(CLAIM_SIDES.map((k) => totalsByCurrency[c.currency][k])));
        });
      })(),
      // No figure spans two currencies: every entry's rows come from the currency of the list it is under.
      // No finding was refused for carrying data that is not a valid amount or currency.
      nothingRefused: refused.length === 0,
      singleCurrencyPerFigure: currencies.every((c) => c.types.every((t) => t.seenCurrencies.size === 1 && t.seenCurrencies.has(c.currency))),
    },
  };
}

/** The words a person reads for each kind. Only a READY figure is phrased as money a person can claim; held and no-route money is said to be neither. */
export const KIND_WORD = {
  claimable: 'ready to claim',
  claimableHeld: 'held before it can be filed, not money you can claim yet',
  claimableNoRoute: 'no claim route stated, not money you can claim yet',
  claimablePastWindow: 'past the claim window, not money you can claim',
  review: 'needs a decision first',
  estimate: 'estimate, never counted',
  held: 'held, in no total',
};

/** One line a person reads for a currency: what is ready, what is held or has no route, what needs a decision, what is an estimate. Never one mixed number. */
export function feeTypeSentence(block) {
  if (!block) return null;
  const parts = [];
  const n = (list) => (list.length === 1 ? 'one fee type' : `${list.length} fee types`);
  const SAY = { claimable: 'ready to claim', claimableHeld: 'held before it can be filed', claimableNoRoute: 'with no claim route stated', claimablePastWindow: 'past the claim window', review: 'that needs a decision first', estimate: 'estimated' };
  for (const c of block.currencies) {
    const t = block.totalsByCurrency[c.currency];
    const said = [];
    for (const k of KINDS) if (c.kinds[k].length) {
      // A total kept out of the sum by a refused figure says so in words: the readable figures are listed and not totalled, so the line can
      // never be read as a complete number.
      if (t[k] == null && block.refusedKinds?.[c.currency]?.includes(k)) said.push(`${n(c.kinds[k])} ${SAY[k]}, listed and not totalled because a figure in this currency was refused`);
      else said.push(`${n(c.kinds[k])} ${SAY[k]}, ${fmt(t[k], c.currency)}`);
    }
    if (!said.length) said.push('no fee type is counted yet');
    const held = c.held.length ? `; ${n(c.held)} held and in none of those numbers` : '';
    parts.push(`${c.currency}: ${said.join('; ')}${held}`);
  }
  if (block.unknownCurrency) parts.push(`no currency stated: ${n(block.unknownCurrency.types)}, listed and never added to a stated currency`);
  if (block.refused?.length) { const k = block.refused.length; parts.push(`${k} ${k === 1 ? 'finding was' : 'findings were'} left out because ${k === 1 ? 'its' : 'their'} money figure or currency is not valid data`); }
  return parts.length ? `Fees by type: ${parts.join('. ')}.` : null;
}

const KIND_SAY = { claimable: 'ready to claim', claimableHeld: 'held before it can be filed', claimableNoRoute: 'with no claim route stated', claimablePastWindow: 'past the claim window', review: 'needing a decision', estimate: 'estimates' };
/**
 * Where the breakdown and the report's own totals say different things: [{ currency, kind, breakdownMinor, reportMinor|null, text }].
 * Empty when they agree or when no totals were given. The report prints these INSTEAD of the figures whenever checks.reportTotalsAgree is false:
 * a figure whose agreement check failed is never printed as if it had passed.
 */
export function feeTypeMismatches(block, totals) {
  if (!block || totals == null) return [];
  const out = [];
  const say = (cur, kind, b, r) => out.push({ currency: cur, kind, breakdownMinor: b, reportMinor: r, text: `${cur}, ${KIND_SAY[kind] ?? kind}: the fee-type figures add up to ${fmt(b, cur)}, but the report's own total says ${says(reportRaw(totals, cur, kind), cur)}.` });
  for (const c of block.currencies) {
    if (!totals.byCurrency?.[c.currency]) { for (const k of KINDS) if (block.totalsByCurrency[c.currency][k] !== 0) say(c.currency, k, block.totalsByCurrency[c.currency][k], null); continue; }
    for (const kind of KINDS) { const r = reportCell(totals, c.currency, kind); const b = block.totalsByCurrency[c.currency][kind];
      // Both sides unavailable: no figure on either side to differ, so nothing is said. One side unavailable is a real mismatch.
      if (r == null && b == null) continue;
      if (differ(r, b)) say(c.currency, kind, b, r); }
    { const raw = totals.byCurrency[c.currency]?.claimable; const cl = cellMinor(raw); const sum = sumNullable(CLAIM_SIDES.map((k) => block.totalsByCurrency[c.currency][k])); if (!(cl == null && sum == null) && differ(cl, sum)) out.push({ currency: c.currency, kind: 'claimableTotal', breakdownMinor: sum, reportMinor: cl, text: `${c.currency}, all claimable money together: the fee-type figures add up to ${fmt(sum, c.currency)}, but the report's own claimable total says ${says(raw, c.currency)}.` }); }
  }
  for (const cur of Object.keys(totals.byCurrency ?? {})) if (!block.totalsByCurrency[cur]) for (const kind of KINDS) { const raw = reportRaw(totals, cur, kind); const r = cellMinor(raw); if ((r != null && r !== 0) || cellUnavailable(raw)) say(cur, kind, 0, r); }
  return out;
}
