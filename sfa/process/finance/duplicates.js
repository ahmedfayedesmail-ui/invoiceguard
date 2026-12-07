// The same charge or the same payment recorded twice.
//
// The object-centric engine we ship keeps both copies of a movement and counts neither as a duplicate:
// two events that share an event id are silently kept, and two copies of one payment under different
// ids look like two payments. So this check runs before any total is published, and it never absorbs
// what it finds: every event stays in the output, the extra money is reported separately, and the
// seller is told what to do about it.
//
// Two shapes are detected, because they are different mistakes:
//   - one record id used twice (a re-import, a merged file): the same event id appears more than once;
//   - one movement recorded under two different ids (the same bank payment imported twice): matched on
//     the bank reference when there is one, then on the exact time, then (as a weaker signal) on the
//     same day with the same amount.
//
// Conventions (README.md lists them for the owner to confirm):
//   - A bank reference is treated as the identity of a movement: two events with the same reference are
//     the same movement whatever their ids say. Two different references are never merged.
//   - Amounts are compared exactly, in minor units. A one-unit difference is not a duplicate.
//   - "extra" means what would be counted twice if every copy were summed: (copies - 1) x amount.

import { normaliseCurrency, formatMinor, MoneyError } from './money.js';
import { createFinding, integrityIssue } from './findings.js';

export const RULES = {
  sameId: { id: 'FIN-DUP-01', version: '1', source: 'sfa/process/finance/README.md' },
  movement: { id: 'FIN-DUP-02', version: '1', source: 'sfa/process/finance/README.md' },
};

const KINDS = new Set(['charge', 'payment', 'refund', 'fee', 'adjustment']);
const dayOf = (t) => (typeof t === 'string' && t.length >= 10 ? t.slice(0, 10) : '');

function eventRecord(raw, index) {
  const id = String(raw?.id ?? '').trim();
  if (!id) throw new MoneyError('EVENT_NO_ID', 'A movement in row ' + (index + 1) + ' has no id, so two copies of it could not be told apart.');
  const kind = String(raw?.kind ?? '').trim();
  if (!KINDS.has(kind)) throw new MoneyError('EVENT_KIND_UNKNOWN', 'Movement ' + id + ' is of kind "' + kind + '", which is not one of ' + [...KINDS].join(', ') + '.');
  const currency = normaliseCurrency(raw?.currency);
  if (!Number.isSafeInteger(raw?.amountMinor)) throw new MoneyError('EVENT_AMOUNT_UNREADABLE', 'Movement ' + id + ' does not carry a whole number of minor units.');
  return {
    id, kind, currency, amountMinor: raw.amountMinor,
    occurredAt: typeof raw?.occurredAt === 'string' ? raw.occurredAt : '',
    externalRef: raw?.externalRef ? String(raw.externalRef) : null,
    bankTransactionId: raw?.bankTransactionId ? String(raw.bankTransactionId) : null,
    invoiceId: raw?.invoiceId ? String(raw.invoiceId) : null,
    orderId: raw?.orderId ? String(raw.orderId) : null,
    settlementId: raw?.settlementId ? String(raw.settlementId) : null,
    line: Number.isInteger(raw?.line) ? raw.line : index + 1,
    row: index + 1,
    source: raw?.source ? String(raw.source) : 'movements',
  };
}

const rowOf = (e) => ({ file: e.source, line: e.row, excerpt: [e.id, e.kind, e.occurredAt || 'no time', formatMinor(e.amountMinor, e.currency) + ' ' + e.currency, e.externalRef ? 'ref ' + e.externalRef : e.bankTransactionId ? 'bank ' + e.bankTransactionId : 'no reference'].join(' | ') });

function keyOf(e) {
  const base = e.kind + '|' + e.currency + '|' + e.amountMinor;
  if (e.externalRef) return { key: 'ref|' + base + '|' + e.externalRef, confidence: 'high', why: 'the same bank reference' };
  if (e.bankTransactionId) return { key: 'bank|' + base + '|' + e.bankTransactionId, confidence: 'high', why: 'the same bank transaction' };
  if (e.occurredAt) return { key: 'time|' + base + '|' + e.occurredAt, confidence: 'medium', why: 'the same amount at the same moment' };
  return { key: 'none|' + e.id, confidence: 'low', why: 'nothing to compare' };
}

function groupBy(list, keyFn) {
  const map = new Map();
  for (const item of list) { const k = keyFn(item); const arr = map.get(k) ?? []; arr.push(item); map.set(k, arr); }
  return map;
}

/**
 * findDuplicateMovements({ events, options }) -> { findings, problems, groups, kept, totals }
 * options.sameDay: also report same kind, amount, currency and day as a weaker signal (default true).
 */
export function findDuplicateMovements({ events = [], options = {} } = {}) {
  const sameDay = options.sameDay !== false;
  const findings = [];
  const problems = [];
  const records = [];
  events.forEach((raw, i) => {
    try { records.push(eventRecord(raw, i)); }
    catch (e) { problems.push(integrityIssue({ code: e.code ?? 'EVENT_UNREADABLE', severity: 'warning', message: 'One movement could not be read and is left out of the totals: ' + e.message, ids: [], handling: 'flagged_and_excluded' })); }
  });

  const groups = [];
  const claimed = new Set();

  // 1. One record id used more than once.
  for (const [id, list] of groupBy(records, (e) => e.id)) {
    if (list.length < 2) continue;
    for (const e of list) claimed.add(e);
    const currency = list[0].currency;
    const amount = list[0].amountMinor;
    const sameAmount = list.every((e) => e.amountMinor === amount && e.currency === currency);
    const extra = sameAmount ? amount * (list.length - 1) : list.slice(1).reduce((a, e) => a + e.amountMinor, 0);
    groups.push({ key: 'id:' + id, confidence: 'high', why: 'one record id used more than once', events: list });
    findings.push(createFinding({
      rule: RULES.sameId, kind: 'duplicate_event_id',
      title: 'The same record appears twice in the data.',
      action: 'Keep one copy, delete the others from the file you upload, then run the check again.',
      status: 'needs_review', currency, amountMinor: extra, direction: 'unknown', basis: 'observed',
      objects: [], events: list.map((e) => ({ eventId: e.id, type: e.kind, time: e.occurredAt, objectIds: [e.invoiceId ?? e.orderId ?? ''].filter(Boolean), amountMinor: e.amountMinor })),
      rows: list.map(rowOf),
      calculation: list.length + ' rows share the id ' + id + (sameAmount ? ' and each carries ' + formatMinor(amount, currency) + ' ' + currency + ', so ' + formatMinor(extra, currency) + ' ' + currency + ' would be counted twice' : ', and their amounts differ'),
      confidence: 'high',
      limits: ['This does not say which copy is the true one; it shows that the data contains the same record more than once.'],
    }));
    problems.push(integrityIssue({
      code: 'DUPLICATE_EVENT_ID', severity: 'warning', handling: 'flagged_and_kept',
      message: 'Rows ' + list.map((e) => e.row).join(' and ') + ' share one record id. Both were kept and both are counted, and the extra amount is reported as its own finding.',
      ids: [id],
    }));
  }

  // 2. One movement under different ids. One representative per id takes part, so a record that is
  // already reported as duplicated under its own id is not counted a second time here.
  const reps = [];
  for (const [, list] of groupBy(records, (e) => e.id)) reps.push(list[0]);
  const byKey = groupBy(reps, (e) => keyOf(e).key);
  for (const [, list] of byKey) {
    if (list.length < 2) continue;
    const first = keyOf(list[0]);
    if (first.key.startsWith('none|')) continue;
    for (const e of list) claimed.add(e);
    groups.push({ key: first.key, confidence: first.confidence, why: first.why, events: list });
    findings.push(movementFinding(list, first.confidence, first.why, first.confidence === 'high' ? 'high' : 'medium'));
  }

  // 3. The weaker same-day signal, only for movements nothing else has matched.
  if (sameDay) {
    const rest = reps.filter((e) => !claimed.has(e) && !e.externalRef && !e.bankTransactionId && dayOf(e.occurredAt));
    for (const [, list] of groupBy(rest, (e) => e.kind + '|' + e.currency + '|' + e.amountMinor + '|' + dayOf(e.occurredAt))) {
      if (list.length < 2) continue;
      for (const e of list) claimed.add(e);
      groups.push({ key: 'day|' + list[0].kind + '|' + list[0].currency + '|' + list[0].amountMinor + '|' + dayOf(list[0].occurredAt), confidence: 'low', why: 'the same amount on the same day', events: list });
      findings.push(movementFinding(list, 'low', 'the same amount on the same day', 'low'));
    }
  }

  // The ids that are extra copies of a movement already counted (never the first one). A caller that
  // builds a paid total can leave these out by id, which is how a total stops counting money twice
  // without the record disappearing from the data.
  const excludedIds = [...new Set(groups.filter((g) => /^(ref|bank|time|day)\|/.test(g.key)).flatMap((g) => g.events.slice(1).map((e) => e.id)))];

  const totals = {};
  for (const e of records) { const t = (totals[e.currency] ??= { countedMinor: 0, extraMinor: 0, events: 0 }); t.countedMinor += e.amountMinor; t.events += 1; }
  for (const g of groups) {
    const amount = g.events[0].amountMinor;
    const extra = g.events.length > 1 ? amount * (g.events.length - 1) : 0;
    const t = (totals[g.events[0].currency] ??= { countedMinor: 0, extraMinor: 0, events: 0 });
    t.extraMinor += extra;
  }

  return { findings, problems, groups, kept: records, excludedIds, totals, duplicates: groups.length > 0 };
}

function movementFinding(list, confidence, why, evidenceConfidence) {
  const first = list[0];
  const amount = first.amountMinor;
  const extra = amount * (list.length - 1);
  const currency = first.currency;
  const label = first.kind === 'payment' ? 'payment' : first.kind === 'refund' ? 'refund' : first.kind === 'fee' ? 'fee' : 'charge';
  return createFinding({
    rule: RULES.movement, kind: 'duplicate_movement',
    title: 'The same ' + label + ' is recorded more than once.',
    action: 'Compare the copies with your bank statement, keep the real one and remove the rest before you use any total.',
    status: 'needs_review', currency, amountMinor: extra, direction: 'unknown', basis: 'observed',
    objects: [], events: list.map((e) => ({ eventId: e.id, type: e.kind, time: e.occurredAt, objectIds: [e.invoiceId ?? e.orderId ?? ''].filter(Boolean), amountMinor: e.amountMinor })),
    rows: list.map(rowOf),
    calculation: list.length + ' rows match on ' + why + ' at ' + formatMinor(amount, currency) + ' ' + currency + ' each, so ' + formatMinor(extra, currency) + ' ' + currency + ' would be counted twice',
    confidence: evidenceConfidence,
    limits: [confidence === 'high'
      ? 'This does not prove the second copy is the mistake; it shows two records that describe one movement.'
      : 'Without a bank reference this is a strong hint, not proof: two genuine movements can share an amount and a moment.'],
  });
}
