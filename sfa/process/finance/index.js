// The finance checks: partial payment allocation, settlement reconciliation, duplicate movements,
// dangling references, net revenue per order, and findings a seller can act on.
//
// Everything here is pure and runs on integer minor units. The entry point for a full run is
// auditFinances(dataset); the individual checks are exported for the lanes that need one of them.

export { auditFinances, datasetUnreadable } from './audit.js';
export { allocatePayments } from './allocation.js';
export { reconcileSettlement, DIFFERENCE_CODES } from './reconcile.js';
export { findDuplicateMovements } from './duplicates.js';
export { findDanglingReferences } from './dangling.js';
export { computeNetRevenue, classifyRow, minorFromMajorNumber } from './net-revenue.js';
export { createFinding, validateFinding, explainFinding, renderFinding, sortFindings, integrityIssue, unclaimable, REAL_DATA_LIMIT, SCHEMA, STATUSES, BASES, DIRECTIONS, CONFIDENCE } from './findings.js';
export { parseMinor, formatMinor, addMinor, sumMinor, allocateMinor, exponentFor, normaliseCurrency, isMinor, MoneyError } from './money.js';
export { generateDataset, generateSettlementFile, rng } from './synthetic.js';
export { sha256Hex } from './hash.js';
