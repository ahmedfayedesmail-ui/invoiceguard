// Findings in the platform contract shape (docs/platform/FINDINGS-CONTRACT.md, v1), built so a person
// who is not a finance specialist can act on them: what happened, the amount, the rows it came from,
// what to do. Those four parts are separate fields, so no caller can drop one by accident, and
// validateFinding refuses a finding that is missing any of them, carries jargon, or claims money its
// evidence cannot show.
//
// Two contract rules are enforced here, not left to callers:
//   - no finding without evidence rows and a calculation;
//   - money whose basis is a rate pack or an estimate can never be "claimable".
//
// Money is passed in as integer minor units and leaves as a decimal string, the contract's Money form.

import { formatMinor, normaliseCurrency, parseMinor, MoneyError } from './money.js';

export const SCHEMA = 'invoiceguard.analysis-result.v1';
export const STATUSES = Object.freeze(['claimable', 'needs_review', 'estimate_only', 'info']);
export const BASES = Object.freeze(['observed', 'computed_from_rate_pack', 'estimate']);
export const DIRECTIONS = Object.freeze(['owed_to_seller', 'owed_by_seller', 'unknown']);
export const CONFIDENCE = Object.freeze(['high', 'medium', 'low']);
export const OBJECT_TYPES = Object.freeze(['order', 'settlement', 'sku', 'adjustment', 'shipment']);

export class FindingError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'FindingError';
    this.code = code;
    this.details = details;
  }
}

// Words that mean nothing to a seller and hide what happened. Kept short on purpose: a word that a
// seller can read in a sentence without a glossary is allowed.
const JARGON = [
  'allocate', 'allocated', 'allocating', 'allocation', 'reconcile', 'reconciled', 'reconciliation',
  'variance', 'discrepancy', 'anomaly', 'ledger', 'subledger', 'journal entry', 'idempotent',
  'deduplicate', 'deduplicated', 'deduplication', 'fingerprint', 'canonical', 'object-centric',
  'ocel', 'event log', 'minor unit', 'payload', 'schema', 'json', 'null', 'undefined', 'nan',
  'api', 'endpoint', 'tuple', 'enum', 'serialise', 'serialize', 'serialised', 'serialized',
  'referential integrity', 'foreign key', 'upsert', 'boolean',
];
const JARGON_RES = JARGON.map((w) => ({ w, re: new RegExp('\\b' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i') }));
const CODE_RES = /[A-Z]{3,}[_-][A-Z0-9]/;

export function jargonIn(text) {
  return JARGON_RES.filter(({ re }) => re.test(String(text ?? ''))).map(({ w }) => w);
}

function fail(code, message, details) { throw new FindingError(code, message, details); }

/** Deterministic 32-bit hash (FNV-1a). Only used to make a stable finding id; never for security. */
export function stableHash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

function moneyOf(spec) {
  const currency = normaliseCurrency(spec.currency);
  const minor = spec.amountMinor;
  if (minor != null && !Number.isSafeInteger(minor)) fail('MONEY_NOT_INTEGER', 'A finding amount must be whole minor units, got ' + JSON.stringify(minor) + '.');
  return {
    amount: formatMinor(minor ?? 0, currency),
    currency,
    direction: spec.direction ?? 'unknown',
    basis: spec.basis ?? 'observed',
  };
}

/**
 * Build one contract finding.
 * spec: { rule:{id,version,source?}, kind, title, action, status, currency, amountMinor, direction,
 *         basis, objects:[{type,id}], events:[{eventId,type,time,objectIds,amountMinor?}],
 *         rows:[{file,line,excerpt}], calculation, confidence, limits:[], claimable?:boolean }
 */
export function createFinding(spec) {
  const s = spec ?? {};
  const rule = { id: String(s.rule?.id ?? ''), version: String(s.rule?.version ?? '1') };
  if (s.rule?.source) rule.source = String(s.rule.source);
  if (!rule.id) fail('RULE_MISSING', 'Every finding names the rule that produced it.');
  const objects = (s.objects ?? []).map((o) => ({ type: String(o.type), id: String(o.id) }));
  for (const o of objects) if (!OBJECT_TYPES.includes(o.type)) fail('OBJECT_TYPE_UNKNOWN', 'Object type "' + o.type + '" is not one of ' + OBJECT_TYPES.join(', ') + '. A financial object the contract cannot name belongs in events, and the contract needs widening (report it).', { type: o.type });
  const events = (s.events ?? []).map((e) => {
    const out = { eventId: String(e.eventId), type: String(e.type), time: String(e.time ?? ''), objectIds: (e.objectIds ?? []).map(String) };
    if (e.amountMinor != null) out.amount = formatMinor(e.amountMinor, e.currency ?? s.currency);
    return out;
  });
  const rows = (s.rows ?? []).map((r) => ({ file: String(r.file ?? ''), line: Number(r.line ?? 0), excerpt: String(r.excerpt ?? '') }));
  const money = moneyOf(s);
  const idSeed = [rule.id, rule.version, s.kind ?? '', ...objects.map((o) => o.type + ':' + o.id), ...events.map((e) => e.eventId), s.idSeed ? String(s.idSeed) : ''].join('|');
  const finding = {
    id: s.id ?? rule.id.toLowerCase() + '-' + stableHash(idSeed),
    kind: String(s.kind ?? ''),
    title: String(s.title ?? ''),
    action: String(s.action ?? ''),
    status: s.status ?? 'needs_review',
    money,
    objects,
    events,
    evidence: {
      rows,
      rule,
      calculation: String(s.calculation ?? ''),
      confidence: s.confidence ?? 'high',
      limits: (s.limits ?? []).map(String),
    },
  };
  validateFinding(finding);
  return finding;
}

/** Every contract rule that can be checked without the rest of the envelope. Throws FindingError. */
export function validateFinding(f) {
  if (!f || typeof f !== 'object') fail('FINDING_MISSING', 'No finding to check.');
  if (!STATUSES.includes(f.status)) fail('STATUS_UNKNOWN', 'Status "' + f.status + '" is not in the contract.', { status: f.status });
  if (!BASES.includes(f.money?.basis)) fail('BASIS_UNKNOWN', 'Money basis "' + f.money?.basis + '" is not in the contract.');
  if (!DIRECTIONS.includes(f.money?.direction)) fail('DIRECTION_UNKNOWN', 'Money direction "' + f.money?.direction + '" is not in the contract.');
  if (!CONFIDENCE.includes(f.evidence?.confidence)) fail('CONFIDENCE_UNKNOWN', 'Confidence "' + f.evidence?.confidence + '" is not in the contract.');
  try { parseMinor(String(f.money.amount), f.money.currency); } catch (e) { fail('MONEY_NOT_DECIMAL_STRING', 'The finding amount must be a plain decimal string in its currency, got ' + JSON.stringify(f.money.amount) + '.', { cause: e.code }); }
  // The contract's hard rule: money from a rate pack or an estimate is never claimable.
  if (f.money.basis !== 'observed' && f.status === 'claimable') fail('CLAIM_FROM_ESTIMATE', 'A finding whose money comes from ' + f.money.basis.replace(/_/g, ' ') + ' cannot be claimable.');
  if (!f.evidence || !Array.isArray(f.evidence.rows) || f.evidence.rows.length === 0) fail('NO_EVIDENCE_ROWS', 'No finding without evidence rows: "' + f.title + '" has none.');
  for (const r of f.evidence.rows) {
    if (!r || typeof r.file !== 'string' || !r.file) fail('EVIDENCE_ROW_NO_FILE', 'An evidence row does not say which document it is from.');
    if (!Number.isInteger(r.line) || r.line < 0) fail('EVIDENCE_ROW_NO_LINE', 'An evidence row does not say which row of ' + r.file + ' it is.');
    if (typeof r.excerpt !== 'string' || !r.excerpt.trim()) fail('EVIDENCE_ROW_NO_TEXT', 'An evidence row for ' + r.file + ' line ' + r.line + ' carries no text.');
  }
  if (!f.evidence.rule || !f.evidence.rule.id || !f.evidence.rule.version) fail('RULE_MISSING', 'The finding does not say which rule produced it.');
  if (!f.evidence.calculation || !f.evidence.calculation.trim()) fail('NO_CALCULATION', 'No finding without a calculation: "' + f.title + '" has none.');
  if (!Array.isArray(f.objects) || !Array.isArray(f.events)) fail('OBJECTS_MISSING', 'The finding does not say which records are involved.');
  if (f.objects.length === 0 && f.events.length === 0) fail('NOTHING_INVOLVED', 'The finding does not name any record it is about.');
  // Explainable to a non-specialist, in this order: what happened, the amount, the rows, what to do.
  if (!f.title || !f.title.trim()) fail('TITLE_MISSING', 'The finding has no plain sentence saying what happened.');
  if (!/[.!?]$/.test(f.title)) fail('TITLE_NOT_SENTENCE', 'The title must be one plain sentence: "' + f.title + '".');
  if (/\.\s+\S/.test(f.title)) fail('TITLE_MORE_THAN_ONE_SENTENCE', 'The title must be one sentence: "' + f.title + '".');
  if (CODE_RES.test(f.title)) fail('TITLE_HAS_CODE', 'The title carries a code, which a seller cannot read: "' + f.title + '".');
  if (!f.action || !f.action.trim()) fail('ACTION_MISSING', 'A finding a seller cannot act on is not finished: "' + f.title + '" has no next step.');
  if (/\d/.test(f.action)) fail('ACTION_HAS_NUMBER', 'The next step must not carry numbers (the amount is its own field): "' + f.action + '".');
  if (!/[.!?]$/.test(f.action)) fail('ACTION_NOT_SENTENCE', 'The next step must be one plain sentence: "' + f.action + '".');
  const jargon = [...jargonIn(f.title), ...jargonIn(f.action)];
  if (jargon.length) fail('JARGON', 'Plain language only: "' + jargon.join(', ') + '" in "' + (jargonIn(f.title).length ? f.title : f.action) + '".', { jargon });
  // A claim must know which way the money goes; a flag (a duplicate, a missing reference) need not.
  if (f.status === 'claimable' && f.money.direction === 'unknown') fail('CLAIM_NO_DIRECTION', 'A claimable finding must say whether the money is owed to the seller or by the seller: "' + f.title + '".');
  return true;
}

/**
 * The limit every finding carries when it comes from a dataset these rules were not validated on.
 * Kept as a constant so the envelope, the findings and the page all say the same sentence.
 */
export const REAL_DATA_LIMIT = 'These rules have been checked against generated data only, so treat this amount as something to check, not a claim.';

/**
 * The same finding, labelled as coming from data we have not validated these rules against: the limit
 * is added to its evidence and it can never be claimable. Used on every finding from a seller's own
 * report, so the checks still run there and nothing claims accuracy we have not earned.
 */
export function unclaimable(f) {
  const out = {
    ...f,
    status: f.status === 'claimable' ? 'needs_review' : f.status,
    evidence: { ...f.evidence, limits: [...(f.evidence?.limits ?? []), REAL_DATA_LIMIT] },
  };
  validateFinding(out);
  return out;
}

/** The four parts, in the order the seller needs them. */
export function explainFinding(f) {
  return {
    whatHappened: f.title,
    amount: f.money.amount + ' ' + f.money.currency,
    documents: f.evidence.rows.map((r) => r.file + ', row ' + r.line + ': ' + r.excerpt),
    whatToDo: f.action,
  };
}

export function renderFinding(f) {
  const e = explainFinding(f);
  const lines = ['What happened: ' + e.whatHappened, 'Amount: ' + e.amount];
  for (const d of e.documents) lines.push('Document: ' + d);
  lines.push('What to do: ' + e.whatToDo);
  return lines.join('\n');
}

const STATUS_RANK = { claimable: 4, needs_review: 3, estimate_only: 2, info: 1 };
/** Money first within a status, then the stable id: the list a seller reads top-down. */
export function sortFindings(list) {
  return [...list].sort((a, b) => {
    const s = (STATUS_RANK[b.status] ?? 0) - (STATUS_RANK[a.status] ?? 0);
    if (s) return s;
    const am = Number(String(a.money.amount).replace(/[^0-9.-]/g, ''));
    const bm = Number(String(b.money.amount).replace(/[^0-9.-]/g, ''));
    if (am !== bm) return bm - am;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

/** One integrity problem, in the contract's shape. */
export function integrityIssue(spec) {
  const s = spec ?? {};
  const severity = s.severity === 'blocking' ? 'blocking' : 'warning';
  const handling = ['refused', 'flagged_and_excluded', 'flagged_and_kept'].includes(s.handling) ? s.handling : 'flagged_and_kept';
  if (!s.code) throw new FindingError('INTEGRITY_NO_CODE', 'An integrity issue needs a code.');
  if (!s.message || !String(s.message).trim()) throw new FindingError('INTEGRITY_NO_MESSAGE', 'An integrity issue must say in plain words what happened.');
  if (jargonIn(s.message).length) throw new FindingError('JARGON', 'Plain language only in an integrity message: "' + s.message + '".');
  return { code: String(s.code), severity, message: String(s.message), ids: (s.ids ?? []).map(String), handling };
}

export { MoneyError };
