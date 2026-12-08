// src/core/evidence.js
// The evidence envelope every intelligence output in the platform must use.
//
// Separations this file enforces:
//   valueClass      how the number was obtained: observed, calculated, estimated, predicted, user_confirmed
//   financialClass  what the number means commercially:
//                     detected_exposure     money that may be wrong, not yet confirmed
//                     confirmed_discrepancy money proven different from what the records should show
//                     estimated_saving      a modelled benefit, never money in hand
//                     realized_recovery     money actually received or avoided, proven by a verification record
//                     informational         no money attached
//
// An estimate can never become a recovery by inference. Only a stored verification with a measured
// amount and a measured-at instant can create a realized_recovery.
 
import { serialize as serializeMoney, isMoney, toDecimal } from './money.js';
 
export const VALUE_CLASSES = Object.freeze(['observed', 'calculated', 'estimated', 'predicted', 'user_confirmed']);
export const FINANCIAL_CLASSES = Object.freeze(['detected_exposure', 'confirmed_discrepancy', 'estimated_saving', 'realized_recovery', 'informational']);
export const DIRECTIONS = Object.freeze(['owed_to_us', 'owed_by_us', 'unknown']);
export const SEVERITIES = Object.freeze(['info', 'low', 'medium', 'high']);
export const FINDING_SCHEMA = 'invoiceguard.finding.v2';
 
export class EvidenceError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'EvidenceError';
    this.code = code;
    this.details = details;
  }
}
const fail = (code, message, details) => { throw new EvidenceError(code, message, details); };
 
function text(value, field) {
  if (typeof value !== 'string' || !value.trim()) fail('FIELD_MISSING', 'A finding needs ' + field + '.', { field });
  return value.trim();
}
 
function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) deepFreeze(value[key]);
  }
  return value;
}
 
/** One traceable source row. Without at least one of these, no finding exists. */
export function provenance(spec) {
  const s = spec ?? {};
  return deepFreeze({
    sourceSystem: text(s.sourceSystem, 'the system a piece of evidence came from'),
    sourceRef: text(s.sourceRef, 'the file or record an evidence row came from'),
    line: Number.isInteger(s.line) && s.line >= 0 ? s.line : null,
    excerpt: text(s.excerpt, 'the text of the evidence row'),
    observedAt: s.observedAt ? String(s.observedAt) : null,
    ingestRunId: s.ingestRunId ? String(s.ingestRunId) : null,
    recordHash: s.recordHash ? String(s.recordHash) : null
  });
}
 
export function createFinding(spec) {
  const s = spec ?? {};
  const id = text(s.id, 'a stable identifier');
  const kind = text(s.kind, 'a kind');
  const title = text(s.title, 'one plain sentence saying what happened');
  const action = text(s.action, 'one plain next step');
  const calculation = text(s.calculation, 'the arithmetic behind it');
 
  if (!VALUE_CLASSES.includes(s.valueClass)) fail('VALUE_CLASS_UNKNOWN', 'The value class must be one of ' + VALUE_CLASSES.join(', ') + '.', { valueClass: s.valueClass });
  if (!FINANCIAL_CLASSES.includes(s.financialClass)) fail('FINANCIAL_CLASS_UNKNOWN', 'The financial class must be one of ' + FINANCIAL_CLASSES.join(', ') + '.', { financialClass: s.financialClass });
  if (!SEVERITIES.includes(s.severity ?? 'medium')) fail('SEVERITY_UNKNOWN', 'The severity must be one of ' + SEVERITIES.join(', ') + '.');
  const direction = s.direction ?? 'unknown';
  if (!DIRECTIONS.includes(direction)) fail('DIRECTION_UNKNOWN', 'The direction must be one of ' + DIRECTIONS.join(', ') + '.');
 
  const confidence = s.confidence;
  if (typeof confidence !== 'number' || !(confidence >= 0 && confidence <= 1)) {
    fail('CONFIDENCE_INVALID', 'Confidence must be a number between 0 and 1.', { confidence: String(confidence) });
  }
  const confidenceMethod = text(s.confidenceMethod, 'how the confidence was decided');
 
  const evidence = Array.isArray(s.evidence) ? s.evidence : [];
  if (!evidence.length) fail('NO_EVIDENCE', 'No finding without evidence: "' + title + '" has no source rows.', { id });
 
  const limits = Array.isArray(s.limits) ? s.limits.map(String).filter((x) => x.trim()) : [];
  if (!limits.length) fail('NO_LIMITS', 'Every finding must say what it does not prove: "' + title + '" says nothing.', { id });
 
  if (s.amount !== null && s.amount !== undefined && !isMoney(s.amount)) {
    fail('AMOUNT_NOT_MONEY', 'The amount on "' + title + '" is not a money value.', { id });
  }
 
  // Class rules. These are the heart of the contract.
  if (['estimated', 'predicted'].includes(s.valueClass) && ['confirmed_discrepancy', 'realized_recovery'].includes(s.financialClass)) {
    fail('CLASS_CONFLICT',
      'A number that is ' + s.valueClass + ' cannot be reported as ' + s.financialClass + '.',
      { valueClass: s.valueClass, financialClass: s.financialClass });
  }
  if (s.financialClass === 'realized_recovery') {
    const v = s.verification;
    if (!v || !isMoney(v.measuredAmount) || !v.measuredAt || !v.method) {
      fail('RECOVERY_WITHOUT_MEASUREMENT',
        'A recovered amount needs a measured amount, a measured-at date and a method. Without them it stays an exposure.',
        { id });
    }
  }
  if (s.financialClass !== 'informational' && !s.amount) {
    fail('AMOUNT_REQUIRED', 'A finding with a financial class other than informational must carry an amount.', { id, financialClass: s.financialClass });
  }
 
  const finding = {
    schema: FINDING_SCHEMA,
    id,
    kind,
    title,
    action,
    severity: s.severity ?? 'medium',
    valueClass: s.valueClass,
    financialClass: s.financialClass,
    direction,
    confidence: { value: confidence, method: confidenceMethod },
    amount: s.amount ? serializeMoney(s.amount) : null,
    objects: (s.objects ?? []).map((o) => ({ type: String(o.type), id: String(o.id) })),
    events: (s.events ?? []).map((e) => ({ eventId: String(e.eventId), type: String(e.type), time: String(e.time) })),
    evidence: evidence.map((e) => (Object.isFrozen(e) && e.sourceSystem ? e : provenance(e))),
    calculation,
    assumptions: (s.assumptions ?? []).map(String),
    limits,
    verification: s.verification
      ? {
          measuredAmount: serializeMoney(s.verification.measuredAmount),
          measuredAt: String(s.verification.measuredAt),
          method: String(s.verification.method),
          recordedBy: s.verification.recordedBy ? String(s.verification.recordedBy) : null
        }
      : null,
    verificationPlan: s.verificationPlan
      ? { metric: String(s.verificationPlan.metric), baseline: String(s.verificationPlan.baseline), window: String(s.verificationPlan.window) }
      : null,
    tenantId: s.tenantId ? String(s.tenantId) : null,
    datasetId: s.datasetId ? String(s.datasetId) : null,
    freshness: s.freshness ?? null,
    status: s.status ?? 'open',
    createdAt: s.createdAt ?? new Date().toISOString()
  };
 
  return deepFreeze(finding);
}
 
/** Only a proven discrepancy or a measured recovery may be claimed, and only from a validated dataset. */
export function isClaimable(finding, { datasetValidated = false } = {}) {
  if (!datasetValidated) return false;
  if (!['confirmed_discrepancy', 'realized_recovery'].includes(finding.financialClass)) return false;
  return ['observed', 'calculated', 'user_confirmed'].includes(finding.valueClass);
}
 
/** Totals a product screen may show, kept apart so no screen can add them together. */
export function summariseFindings(findings, { datasetValidated = false } = {}) {
  const buckets = { detected_exposure: new Map(), confirmed_discrepancy: new Map(), estimated_saving: new Map(), realized_recovery: new Map() };
  for (const f of findings) {
    if (!f.amount || !buckets[f.financialClass]) continue;
    const map = buckets[f.financialClass];
    const current = map.get(f.amount.currency) ?? 0n;
    map.set(f.amount.currency, current + BigInt(f.amount.minor));
  }
  const render = (map) => [...map.entries()].sort().map(([currency, minor]) => ({ currency, minor: minor.toString() }));
  return {
    counts: {
      total: findings.length,
      high: findings.filter((f) => f.severity === 'high').length,
      claimable: findings.filter((f) => isClaimable(f, { datasetValidated })).length
    },
    detectedExposure: render(buckets.detected_exposure),
    confirmedDiscrepancy: render(buckets.confirmed_discrepancy),
    estimatedSaving: render(buckets.estimated_saving),
    realizedRecovery: render(buckets.realized_recovery),
    statement: 'Exposure, confirmed difference, estimated saving and recovered money are four different things and are never added together.'
  };
}
 
const SEVERITY_RANK = { high: 3, medium: 2, low: 1, info: 0 };
const CLASS_RANK = { confirmed_discrepancy: 4, detected_exposure: 3, realized_recovery: 2, estimated_saving: 1, informational: 0 };
 
export function sortFindings(list) {
  return [...list].sort((a, b) => {
    const s = (SEVERITY_RANK[b.severity] ?? 0) - (SEVERITY_RANK[a.severity] ?? 0);
    if (s) return s;
    const c = (CLASS_RANK[b.financialClass] ?? 0) - (CLASS_RANK[a.financialClass] ?? 0);
    if (c) return c;
    const am = a.amount ? BigInt(a.amount.minor) : 0n;
    const bm = b.amount ? BigInt(b.amount.minor) : 0n;
    if (am !== bm) return bm > am ? 1 : -1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}
 
/** Adapter so the existing v1.3 screens can display a v2 finding without a rewrite. */
export function toLegacyFindingShape(finding) {
  const status =
    finding.financialClass === 'confirmed_discrepancy' ? 'needs_review'
      : finding.financialClass === 'estimated_saving' ? 'estimate_only'
        : finding.financialClass === 'informational' ? 'info' : 'needs_review';
  return {
    id: finding.id,
    kind: finding.kind,
    title: finding.title,
    action: finding.action,
    status,
    money: finding.amount
      ? { amount: finding.amount.decimal, currency: finding.amount.currency, direction: finding.direction === 'owed_to_us' ? 'owed_to_seller' : finding.direction === 'owed_by_us' ? 'owed_by_seller' : 'unknown', basis: finding.valueClass === 'observed' ? 'observed' : 'estimate' }
      : { amount: '0', currency: 'EUR', direction: 'unknown', basis: 'estimate' },
    objects: finding.objects,
    events: finding.events,
    evidence: {
      rows: finding.evidence.map((e) => ({ file: e.sourceRef, line: e.line ?? 0, excerpt: e.excerpt })),
      rule: { id: finding.kind, version: '2' },
      calculation: finding.calculation,
      confidence: finding.confidence.value >= 0.8 ? 'high' : finding.confidence.value >= 0.5 ? 'medium' : 'low',
      limits: finding.limits
    }
  };
}
 
export { toDecimal };
