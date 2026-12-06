// Client wording for the process view. No internal terms. Says what happened to the orders and how much of the file the view covers.
import { SYNTHETIC_LABEL } from './event-log.js';
import { amountText } from '../report/money.js';
const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
const money = (cents, cur) => `${cur} ${amountText(cents / 100, cur)}`;
const list = (a) => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
const stepsText = (steps) => steps.map((st) => (st.length > 1 ? list(st) + ' (together)' : st[0])).join(', then ');
const pct = (x) => `${Math.round(x * 100)}%`;

/** coverageSentence(counts) -> one sentence on how many lines of the file are in this view and why the others are not. counts come from logFromSettlementText. */
export function coverageSentence(c) {
  const placed = c.events;
  const parts = [];
  if (c.noOrderNumber) parts.push(n(c.noOrderNumber, 'line has no order number', 'lines have no order number'));
  if (c.noReadableDate) parts.push(n(c.noReadableDate, 'line has no readable date', 'lines have no readable date'));
  if (c.linesNotRead) parts.push(n(c.linesNotRead, 'line could not be read at all', 'lines could not be read at all'));
  const total = placed + c.noOrderNumber + c.noReadableDate + c.linesNotRead + c.duplicatesCollapsed;
  const head = `This view uses ${placed} of the ${n(total, 'money line', 'money lines')} in your file.`;
  const dup = c.duplicatesCollapsed ? ` ${n(c.duplicatesCollapsed, 'line was an exact repeat that the settlement total showed was counted once', 'lines were exact repeats that the settlement total showed were counted once')}.` : '';
  return (parts.length ? `${head} The rest are left out of it: ${parts.join(', ')}.` : head) + dup;
}

/** describeVariants(result, { top = 5 }) -> array of sentences for a person. Synthetic data always opens with the sample label. */
export function describeVariants(r, { top = 5 } = {}) {
  if (!r.ok) return ['This history could not be built because the data is not in a usable shape.'];
  const out = [];
  if (r.synthetic) out.push(r.label ?? SYNTHETIC_LABEL);
  if (r.cases === 0) { out.push('There are no orders with a readable date in this data, so there is no order history to show.'); return out; }
  const k = r.variants.length;
  out.push(k === 1 ? (r.cases === 1 ? 'There is 1 order, so there is one set of steps.' : `All ${r.cases} orders went through the same steps.`) : `Your ${n(r.cases, 'order', 'orders')} went through ${k} different sets of steps.`);
  r.variants.slice(0, top).forEach((v, i) => {
    const cur = Object.keys(v.moneyByCurrency).sort().map((c) => money(v.moneyByCurrency[c], c));
    const m = cur.length ? ` The lines on these orders add up to ${cur.join(' and ')}.` : '';
    const u = v.unknownCurrencyEvents ? ` ${n(v.unknownCurrencyEvents, 'line has', 'lines have')} no readable currency and ${v.unknownCurrencyEvents === 1 ? 'is' : 'are'} not in that amount.` : '';
    out.push(`${i === 0 ? 'Most common' : 'Next'}: ${n(v.cases, 'order', 'orders')} (${pct(v.share)}) had these steps: ${stepsText(v.steps)}.${m}${u}`);
  });
  if (k > top) { const rest = r.variants.slice(top).reduce((a, v) => a + v.cases, 0); out.push(`${n(rest, 'more order', 'more orders')} followed ${n(k - top, 'other set of steps', 'other sets of steps')}, not listed here.`); }
  return out;
}

/** The ONE place a count of a unit is written: "1 minute", "2 minutes". Every duration in a sentence goes through it. */
export const unit = (k, word) => n(k, word, word + 's');
/** A wait in words. Day-only waits are exact to about a day. Never "1 minutes", never "0 hours". */
export const dur = (ms, prec) => {
  if (prec === 'day') { const d = Math.round(ms / DAYMS); return d <= 0 ? 'under a day' : unit(d, 'day'); }
  const m = ms / 60000; if (m < 1) return 'less than a minute'; if (m < 90) return unit(Math.round(m), 'minute');
  const h = m / 60; if (h < 48) return unit(Math.round(h), 'hour'); return unit(Math.round(h / 24), 'day');
};
const DAYMS = 86400000;
const where = (e) => `line ${e.line}${e.settlementId ? ' of settlement ' + e.settlementId : ''}`;

/** describeAnalysis(a, { top = 3 }) -> sentences. Opens with the sample label for synthetic data. Says what the time and the lines are, never that money was lost. */
export function describeAnalysis(a, { top = 3 } = {}) {
  if (!a.ok) return ['This analysis could not be built because the data is not in a usable shape.'];
  const out = []; if (a.synthetic) out.push(a.label ?? SYNTHETIC_LABEL);
  const mixedAll = a.mixed ?? [];
  if (!a.bottlenecks.length && !a.rework.length && !mixedAll.length) { out.push((a.waitsChecked ?? 0) > 0 ? 'We found no step that waits much longer than the others, and no charge that was repeated on a different day.' : `There are too few orders on any one step to compare waits (we need at least ${a.params?.minCases ?? 5} orders on a step), so we could not check for slow steps. We found no charge that was repeated on a different day.`); return out; }
  a.bottlenecks.slice(0, top).forEach((b, i) => {
    const approx = b.precision === 'day' ? ' Your file only gives dates without a time of day, so waits are only exact to about a day.' : '';
    out.push(`${i === 0 ? 'Longest wait' : 'Also slow'}: between "${b.from}" and "${b.to}" the usual wait is ${dur(b.medianMs, b.precision)}, about ${Math.round(b.timesUsual)} times longer than a usual step (${dur(b.usualMs, b.precision)}). This is ${n(b.cases, 'order', 'orders')} and ${Math.round(b.shareOfWaiting * 100)}% of all the waiting.${approx}`);
  });
  if (a.bottlenecks.length > top) out.push(`${a.bottlenecks.length - top} more slow steps are not listed here.`);
  mixedAll.slice(0, top).forEach((m) => {
    const e = m.evidence[0]; const first = e ? ` For example order ${e.caseId} waited ${dur(e.waitMs, m.precision)}, ${where(e)}.` : '';
    const approx = m.precision === 'day' ? ' Your file only gives dates, so waits are only exact to about a day.' : '';
    out.push(`Uneven wait: between "${m.from}" and "${m.to}" most orders move on in about ${dur(m.usualMs, m.precision)}, but ${m.slowCases} of ${m.cases} orders waited much longer, up to ${dur(m.slowestMs, m.precision)}. These orders show the same steps as the quick ones, so your file cannot say what makes them slow, and the time for this step is not one number. Do not read the usual wait here as true for those ${m.slowCases} orders.${first}${approx}`);
  });
  if (mixedAll.length > top) out.push(`${mixedAll.length - top} more uneven steps are not listed here.`);
  a.rework.slice(0, top).forEach((r, i) => {
    const cur = Object.keys(r.moneyByCurrency).sort().map((c) => money(r.moneyByCurrency[c], c));
    const m = cur.length ? ` The repeated lines add up to ${cur.join(' and ')}.` : '';
    const u = r.unknownCurrencyLines ? ` ${n(r.unknownCurrencyLines, 'repeated line has', 'repeated lines have')} no readable currency and ${r.unknownCurrencyLines === 1 ? 'is' : 'are'} not in that amount.` : '';
    const sm = r.sameMomentRepeats ? ` ${n(r.sameMomentRepeats, 'repeat was', 'repeats were')} at the very same moment as the line before it, so the order of those cannot be told apart from the file.` : '';
    const e = r.evidence[0]; const first = e ? ` For example order ${e.caseId}, ${where(e.lines[0])}.` : '';
    out.push(`${i === 0 ? 'Repeated' : 'Also repeated'}: "${r.activity}" happened more than once in ${n(r.cases, 'order', 'orders')}.${sm}${m}${u}${first}`);
  });
  if (a.rework.length > top) out.push(`${a.rework.length - top} more repeated steps are not listed here.`);
  return out;
}
