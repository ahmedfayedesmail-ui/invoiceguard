// InvoiceGuard Financial Truth Graph & Leakage Control Engine — Canonical Contracts & Exact Scaled-Integer Math
// Pure isomorphic ES2022+ (zero node:* imports, zero network calls, zero floating-point money/quantity arithmetic).

import { getCurrencyDecimals, normalizeCurrency } from '../platform/contracts.js';

export const FINANCIAL_TRUTH_ENGINE_VERSION = '1.0.0-financial-truth-graph-leakage-control';

export const QUANTITY_MICRO_SCALE = 1_000_000n;
export const BPS_SCALE = 10_000n;

export const TRUTH_SOURCE_CATEGORY = Object.freeze({
  SUPPLIER_MASTER: 'SUPPLIER_MASTER',
  PURCHASE_ORDERS: 'PURCHASE_ORDERS',
  RECEIPTS: 'RECEIPTS',
  SUPPLIER_INVOICES: 'SUPPLIER_INVOICES',
  CREDIT_NOTES: 'CREDIT_NOTES',
  APPROVAL_RECORDS: 'APPROVAL_RECORDS',
  AP_LEDGER: 'AP_LEDGER',
  PAYMENT_RUNS: 'PAYMENT_RUNS',
  BANK_STATEMENTS: 'BANK_STATEMENTS',
  GL_POSTINGS: 'GL_POSTINGS',
  UNKNOWN: 'UNKNOWN',
});

export const SOURCE_CATEGORY_METADATA = Object.freeze({
  [TRUTH_SOURCE_CATEGORY.SUPPLIER_MASTER]: {
    label: 'Supplier Master Data',
    optional: true,
    coverageRole: 'Vendor tax IDs, canonical IBANs, bank-change verification history & alias cluster evidence',
  },
  [TRUTH_SOURCE_CATEGORY.PURCHASE_ORDERS]: {
    label: 'Purchase Orders & PO Lines',
    optional: true,
    coverageRole: 'Authorized quantities, contracted unit prices, PO ceilings & receipt requirements',
  },
  [TRUTH_SOURCE_CATEGORY.RECEIPTS]: {
    label: 'Goods & Service Receipts',
    optional: true,
    coverageRole: '3-way match delivered quantities & acceptance timestamps',
  },
  [TRUTH_SOURCE_CATEGORY.SUPPLIER_INVOICES]: {
    label: 'Supplier Invoices & Invoice Lines',
    optional: true,
    coverageRole: 'Billed quantities, unit prices, surcharges, tax IDs, beneficiary IBANs & duplicate baseline',
  },
  [TRUTH_SOURCE_CATEGORY.CREDIT_NOTES]: {
    label: 'Vendor Credit Notes',
    optional: true,
    coverageRole: 'Credit memos adjusting open invoice balances or recoverable overpayments',
  },
  [TRUTH_SOURCE_CATEGORY.APPROVAL_RECORDS]: {
    label: 'Approval Records & Policy Matrix',
    optional: true,
    coverageRole: 'Approver authority ceilings, separation of duties, approval sequence & timestamps',
  },
  [TRUTH_SOURCE_CATEGORY.AP_LEDGER]: {
    label: 'Accounts Payable Subledger',
    optional: true,
    coverageRole: 'Open balances, clearing references, cross-source duplicate postings & credit offsets',
  },
  [TRUTH_SOURCE_CATEGORY.PAYMENT_RUNS]: {
    label: 'Payment Runs & Payment Transactions',
    optional: true,
    coverageRole: 'Payment instructions, allocations, partial/excess disbursements & orphan instructions',
  },
  [TRUTH_SOURCE_CATEGORY.BANK_STATEMENTS]: {
    label: 'Bank Statement Transactions',
    optional: true,
    coverageRole: 'Actual cash outflows, bank value dates, beneficiary IBAN checks & orphan bank wires',
  },
  [TRUTH_SOURCE_CATEGORY.GL_POSTINGS]: {
    label: 'General Ledger Postings',
    optional: true,
    coverageRole: 'Expense/accrual journal entries cross-checking AP liability & duplicate postings',
  },
});

export const TRUTH_NODE_TYPE = Object.freeze({
  LEGAL_ENTITY: 'LEGAL_ENTITY',
  SUPPLIER: 'SUPPLIER',
  SUPPLIER_ALIAS: 'SUPPLIER_ALIAS',
  CONTRACT: 'CONTRACT',
  PURCHASE_ORDER: 'PURCHASE_ORDER',
  PURCHASE_ORDER_LINE: 'PURCHASE_ORDER_LINE',
  RECEIPT: 'RECEIPT',
  INVOICE: 'INVOICE',
  INVOICE_LINE: 'INVOICE_LINE',
  CREDIT_NOTE: 'CREDIT_NOTE',
  APPROVAL: 'APPROVAL',
  LEDGER_ENTRY: 'LEDGER_ENTRY',
  PAYMENT_INSTRUCTION: 'PAYMENT_INSTRUCTION',
  PAYMENT_TRANSACTION: 'PAYMENT_TRANSACTION',
  BANK_STATEMENT_TRANSACTION: 'BANK_STATEMENT_TRANSACTION',
});

export const TRUTH_EDGE_TYPE = Object.freeze({
  HAS_ALIAS: 'HAS_ALIAS',
  CANDIDATE_ALIAS_OF: 'CANDIDATE_ALIAS_OF',
  OPERATES_UNDER_CONTRACT: 'OPERATES_UNDER_CONTRACT',
  ISSUED_TO_SUPPLIER: 'ISSUED_TO_SUPPLIER',
  HAS_PO_LINE: 'HAS_PO_LINE',
  FULFILLS_PO: 'FULFILLS_PO',
  FULFILLS_PO_LINE: 'FULFILLS_PO_LINE',
  BILLS_SUPPLIER: 'BILLS_SUPPLIER',
  HAS_INVOICE_LINE: 'HAS_INVOICE_LINE',
  MATCHES_PO: 'MATCHES_PO',
  MATCHES_PO_LINE: 'MATCHES_PO_LINE',
  MATCHES_RECEIPT: 'MATCHES_RECEIPT',
  CREDITS_INVOICE: 'CREDITS_INVOICE',
  APPROVES_DOCUMENT: 'APPROVES_DOCUMENT',
  POSTS_TO_AP_LEDGER: 'POSTS_TO_AP_LEDGER',
  POSTS_TO_GL: 'POSTS_TO_GL',
  INSTRUCTS_PAYMENT_FOR: 'INSTRUCTS_PAYMENT_FOR',
  EXECUTES_INSTRUCTION: 'EXECUTES_INSTRUCTION',
  SETTLES_OBLIGATION: 'SETTLES_OBLIGATION',
  RECONCILES_BANK_STATEMENT: 'RECONCILES_BANK_STATEMENT',
  POTENTIAL_DUPLICATE_OF: 'POTENTIAL_DUPLICATE_OF',
  CANDIDATE_MATCH_AMBIGUOUS: 'CANDIDATE_MATCH_AMBIGUOUS',
});

export const RESOLUTION_METHOD = Object.freeze({
  EXACT_PRIMARY_KEY: 'EXACT_PRIMARY_KEY',
  DETERMINISTIC_COMPOSITE_KEY: 'DETERMINISTIC_COMPOSITE_KEY',
  TAX_ID_EXACT: 'TAX_ID_EXACT',
  IBAN_BANK_ACCOUNT_EXACT: 'IBAN_BANK_ACCOUNT_EXACT',
  NORMALIZED_DOC_REF: 'NORMALIZED_DOC_REF',
  EXPLICIT_ALLOCATION_SPEC: 'EXPLICIT_ALLOCATION_SPEC',
  CANDIDATE_NAME_SIMILARITY: 'CANDIDATE_NAME_SIMILARITY',
  CANDIDATE_AMOUNT_WINDOW_CORRELATION: 'CANDIDATE_AMOUNT_WINDOW_CORRELATION',
  AMBIGUOUS_QUARANTINED: 'AMBIGUOUS_QUARANTINED',
});

export const AMBIGUITY_STATE = Object.freeze({
  RESOLVED_DETERMINISTIC: 'RESOLVED_DETERMINISTIC',
  CANDIDATE_CORRELATED: 'CANDIDATE_CORRELATED',
  AMBIGUOUS_UNRESOLVED: 'AMBIGUOUS_UNRESOLVED',
});

export const DETECTION_FAMILY = Object.freeze({
  DUPLICATE_AND_REPEATED_OBLIGATIONS: 'DUPLICATE_AND_REPEATED_OBLIGATIONS',
  COMMERCIAL_DISCREPANCIES: 'COMMERCIAL_DISCREPANCIES',
  APPROVAL_AND_CONTROL_FAILURES: 'APPROVAL_AND_CONTROL_FAILURES',
  PAYMENT_AND_RECONCILIATION_ANOMALIES: 'PAYMENT_AND_RECONCILIATION_ANOMALIES',
  PROCESS_DRIVEN_FINANCIAL_LEAKAGE: 'PROCESS_DRIVEN_FINANCIAL_LEAKAGE',
});

export const FINDING_SEVERITY = Object.freeze({
  CRITICAL: 'CRITICAL',
  HIGH: 'HIGH',
  MEDIUM: 'MEDIUM',
  LOW: 'LOW',
});

export const FINANCIAL_CASE_STATUS = Object.freeze({
  DETECTED: 'DETECTED',
  EVIDENCE_INCOMPLETE: 'EVIDENCE_INCOMPLETE',
  REVIEW_REQUIRED: 'REVIEW_REQUIRED',
  HUMAN_APPROVED: 'HUMAN_APPROVED',
  DISPUTED_OR_DISMISSED: 'DISPUTED_OR_DISMISSED',
  RESOLVED_WITH_SUPPORTING_EVIDENCE: 'RESOLVED_WITH_SUPPORTING_EVIDENCE',
});

export const TRUTH_VALUE_CATEGORY = Object.freeze({
  POTENTIAL_EXPOSURE: 'POTENTIAL_EXPOSURE',
  EVIDENCE_SUPPORTED_OVERPAYMENT: 'EVIDENCE_SUPPORTED_OVERPAYMENT',
  CONFIRMED_RECOVERED_AMOUNT: 'CONFIRMED_RECOVERED_AMOUNT',
  VERIFIED_PREVENTED_PAYMENT: 'VERIFIED_PREVENTED_PAYMENT',
  SIMULATED_OR_HYPOTHETICAL_SAVINGS: 'SIMULATED_OR_HYPOTHETICAL_SAVINGS',
});

export const PRE_DISBURSEMENT_OUTCOME = Object.freeze({
  HOLD_FOR_HUMAN_REVIEW: 'HOLD_FOR_HUMAN_REVIEW',
  ADDITIONAL_EVIDENCE_REQUIRED: 'ADDITIONAL_EVIDENCE_REQUIRED',
  APPROVAL_REVIEW_REQUIRED: 'APPROVAL_REVIEW_REQUIRED',
  NO_EXCEPTION_FOUND_IN_AVAILABLE_DATA: 'NO_EXCEPTION_FOUND_IN_AVAILABLE_DATA',
});

export const DEFERRED_IMMUNE_SYSTEM_PROPOSALS = Object.freeze([
  Object.freeze({
    proposalId: 'PROP-IMMUNE-01',
    title: 'Bidirectional ERP Payment-Run Webhook Circuit Breaker',
    scopeStatus: 'OUTSIDE_CURRENT_MISSION_PROPOSED_ONLY',
    rationale: 'Would allow external ERP payment-batch webhooks to query PreDisbursementControl decisions synchronously; intentionally not built in local zero-egress build.',
  }),
  Object.freeze({
    proposalId: 'PROP-IMMUNE-02',
    title: 'Hardware-Backed WebAuthn Multi-Signature Treasury Hold Release',
    scopeStatus: 'OUTSIDE_CURRENT_MISSION_PROPOSED_ONLY',
    rationale: 'Requires server-side FIDO2 verification ceremony outside client-side file-forensic mode.',
  }),
  Object.freeze({
    proposalId: 'PROP-IMMUNE-03',
    title: 'Real-Time Open-Banking Confirmation-of-Payee IBAN Ownership Check',
    scopeStatus: 'OUTSIDE_CURRENT_MISSION_PROPOSED_ONLY',
    rationale: 'Requires outbound bank/PSD2 network integration explicitly prohibited under local connect-src none posture.',
  }),
]);

/**
 * Exact scaled integer parser for decimal quantities (scale = 1_000_000n micro-units).
 * Zero binary floating-point multiplication or rounding.
 */
export function parseQuantityToMicro(raw, decimalProfile = 'AUTO') {
  if (typeof raw === 'bigint') return raw * QUANTITY_MICRO_SCALE;
  if (typeof raw === 'number') {
    if (!Number.isSafeInteger(raw)) {
      const err = new Error(`ERR_UNSAFE_FLOAT_QUANTITY_INPUT("${raw}")`);
      err.code = 'ERR_UNSAFE_FLOAT_QUANTITY_INPUT';
      throw err;
    }
    return BigInt(raw) * QUANTITY_MICRO_SCALE;
  }
  const s = String(raw ?? '').trim().replace(/\s+/g, '');
  if (!s) return null;

  let sign = 1n;
  let body = s;
  if (body.startsWith('-')) {
    sign = -1n;
    body = body.slice(1);
  } else if (body.startsWith('+')) {
    body = body.slice(1);
  }

  let normalized = null;
  if (decimalProfile === 'SPANISH_COMMA' || decimalProfile === 'EUROPEAN_COMMA') {
    if (/^\d{1,3}(?:\.\d{3})+(?:,\d{1,6})?$/.test(body)) {
      normalized = body.replace(/\./g, '').replace(',', '.');
    } else if (/^\d+(?:,\d{1,6})?$/.test(body)) {
      normalized = body.replace(',', '.');
    }
  } else if (/^\d+(?:\.\d{1,6})?$/.test(body)) {
    normalized = body;
  } else if (decimalProfile === 'AUTO') {
    if (/^\d{1,3}(?:,\d{3})+(?:\.\d{1,6})?$/.test(body)) {
      normalized = body.replace(/,/g, '');
    } else if (/^\d{1,3}(?:\.\d{3})+(?:,\d{1,6})?$/.test(body)) {
      normalized = body.replace(/\./g, '').replace(',', '.');
    } else if (/^\d+(?:,\d{1,6})?$/.test(body)) {
      normalized = body.replace(',', '.');
    }
  }

  if (normalized === null) {
    const err = new Error(`ERR_INVALID_QUANTITY_FORMAT("${raw}")`);
    err.code = 'ERR_INVALID_QUANTITY_FORMAT';
    throw err;
  }

  const [wholePart, fracRaw = ''] = normalized.split('.');
  const fracPadded = (fracRaw + '000000').slice(0, 6);
  return sign * (BigInt(wholePart) * QUANTITY_MICRO_SCALE + BigInt(fracPadded));
}

export function formatMicroQuantity(microBigInt) {
  const v = BigInt(microBigInt ?? 0n);
  const neg = v < 0n;
  const abs = neg ? -v : v;
  const whole = abs / QUANTITY_MICRO_SCALE;
  const frac = (abs % QUANTITY_MICRO_SCALE).toString().padStart(6, '0').replace(/0+$/, '');
  return `${neg ? '-' : ''}${whole.toString()}${frac ? `.${frac}` : ''}`;
}

/**
 * Exact scaled integer product: qty (10^-6 units) * unitPrice (10^-decimals minor) -> minor units (half-up).
 */
export function multiplyMicroQtyByUnitPriceMinor(qtyMicro, unitPriceMinor) {
  const prod = BigInt(qtyMicro) * BigInt(unitPriceMinor);
  if (prod >= 0n) {
    return (prod + 500_000n) / QUANTITY_MICRO_SCALE;
  }
  return -((-prod + 500_000n) / QUANTITY_MICRO_SCALE);
}

/**
 * Computes ratio in integer basis points (10000 bps = 100%).
 */
export function ratioBpsBigInt(numeratorBigInt, denominatorBigInt) {
  const den = BigInt(denominatorBigInt);
  if (den === 0n) return 0n;
  return (BigInt(numeratorBigInt) * BPS_SCALE) / den;
}

export function normalizeTaxIdentifier(raw) {
  const clean = String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  return clean || null;
}

export function normalizeIban(raw) {
  const clean = String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (!clean || clean.length < 10) return null;
  return clean;
}

const VENDOR_LEGAL_SUFFIXES = new Set([
  'SL', 'SLU', 'SA', 'SAU', 'SC', 'SLL', 'SCP',
  'GMBH', 'AG', 'KG', 'UG', 'OHG',
  'LTD', 'LIMITED', 'PLC', 'LLP', 'INC', 'LLC', 'CORP', 'CO', 'COMPANY',
  'SAS', 'SARL', 'EURL', 'SNC', 'BV', 'NV', 'SPA', 'SRL', 'AB', 'AS', 'OY',
]);

export function normalizeVendorStem(rawName) {
  const cleaned = String(rawName ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .trim();
  if (!cleaned) return '';
  const tokens = cleaned
    .split(/\s+/)
    .filter((t) => t && !VENDOR_LEGAL_SUFFIXES.has(t));
  return (tokens.length ? tokens : cleaned.split(/\s+/)).join(' ');
}

export function damerauLevenshteinDistance(aRaw, bRaw) {
  const a = String(aRaw ?? '');
  const b = String(bRaw ?? '');
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
    }
  }
  return dp[m][n];
}

export function similarityBps(aRaw, bRaw) {
  const a = String(aRaw ?? '').trim();
  const b = String(bRaw ?? '').trim();
  if (!a && !b) return 10000;
  if (!a || !b) return 0;
  const maxLen = Math.max(a.length, b.length);
  const dist = damerauLevenshteinDistance(a, b);
  return Number((BigInt(Math.max(0, maxLen - dist)) * 10000n) / BigInt(maxLen));
}

function ocrCanonicalForm(raw) {
  return String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1')
    .replace(/S/g, '5')
    .replace(/B/g, '8')
    .replace(/Z/g, '2');
}

export function isNearTransposedDocNumber(refA, refB) {
  const rawA = String(refA ?? '').trim().toUpperCase();
  const rawB = String(refB ?? '').trim().toUpperCase();
  const compactA = rawA.replace(/[^A-Z0-9]/g, '');
  const compactB = rawB.replace(/[^A-Z0-9]/g, '');
  if (!compactA || !compactB || compactA === compactB) return false;
  if (ocrCanonicalForm(compactA) === ocrCanonicalForm(compactB)) {
    return { match: true, mechanism: 'OCR_CONFUSABLE_EQUIVALENCE' };
  }
  if (compactA.length >= 4 && compactB.length >= 4) {
    const dist = damerauLevenshteinDistance(compactA, compactB);
    if (dist > 0 && dist <= 2) {
      return { match: true, mechanism: `DAMERAU_LEVENSHTEIN_${dist}` };
    }
  }
  return { match: false, mechanism: null };
}

export function addMoneyMinorToMap(bucketMap, currency, amountMinor) {
  if (!currency || amountMinor === null || amountMinor === undefined) return;
  const c = normalizeCurrency(currency);
  bucketMap.set(c, (bucketMap.get(c) ?? 0n) + BigInt(amountMinor));
}

export function validateMoneyCurrencyDecimals(currency) {
  return getCurrencyDecimals(currency);
}
