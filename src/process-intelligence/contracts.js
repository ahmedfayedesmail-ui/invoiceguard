// InvoiceGuard Process Intelligence V1 — Canonical Contracts, Capability Truth Registry & Pure Math Helpers
// Strictly zero-egress isomorphic ESM (no Node built-ins, no network APIs, deterministic outputs).

import { OBJECT_TYPE, EVENT_TYPE } from '../domain/canonical-model.js';
import { formatMinorToDecimal, normalizeCurrency } from '../platform/contracts.js';

export const PROCESS_INTELLIGENCE_VERSION = '1.0.0-oc-process-intelligence';

export const CAPABILITY_TRUTH_STATUS = Object.freeze({
  IMPLEMENTED_IN_V1: 'IMPLEMENTED_IN_V1',
  PARTIAL_EXPERIMENTAL: 'PARTIAL_EXPERIMENTAL',
  DESIGNED_NOT_IMPLEMENTED: 'DESIGNED_NOT_IMPLEMENTED',
  BLOCKED_OR_GATED: 'BLOCKED_OR_GATED',
});

export const CONFORMANCE_RULE_ORIGIN = Object.freeze({
  USER_SPECIFIED_CONFIG: 'USER_SPECIFIED_CONFIG',
  DEFAULT_BEST_PRACTICE_TEMPLATE: 'DEFAULT_BEST_PRACTICE_TEMPLATE',
  INFERRED_HEURISTIC: 'INFERRED_HEURISTIC',
});

export const DEVIATION_VERDICT = Object.freeze({
  CONFORMANT: 'CONFORMANT',
  TRUE_VIOLATION: 'TRUE_VIOLATION',
  POSSIBLE_VIOLATION: 'POSSIBLE_VIOLATION',
  INSUFFICIENT_DATA: 'INSUFFICIENT_DATA',
});

export const DIAGNOSTIC_CLASSIFICATION = Object.freeze({
  DATA_ASSOCIATED_PATTERN: 'DATA_ASSOCIATED_PATTERN',
  CANDIDATE_DRIVER_OBSERVATIONAL: 'CANDIDATE_DRIVER_OBSERVATIONAL',
  INSUFFICIENT_SAMPLE: 'INSUFFICIENT_SAMPLE',
});

export const PERSPECTIVE_CATALOG = Object.freeze({
  O2C_INVOICE: Object.freeze({
    perspectiveId: 'O2C_INVOICE',
    leadObjectType: OBJECT_TYPE.INVOICE,
    domain: 'O2C',
    label: 'Customer Invoices (Order-to-Cash)',
    flatteningNote:
      'Flattened around INVOICE; invoices tied to multiple sales orders, deliveries, or split payments are disclosed in flatteningWarnings.',
  }),
  O2C_SALES_ORDER: Object.freeze({
    perspectiveId: 'O2C_SALES_ORDER',
    leadObjectType: OBJECT_TYPE.SALES_ORDER,
    domain: 'O2C',
    label: 'Sales Orders (End-to-End O2C)',
    flatteningNote:
      'Flattened around SALES_ORDER; split deliveries or consolidated billing multiply transitions when read purely per order.',
  }),
  P2P_SUPPLIER_INVOICE: Object.freeze({
    perspectiveId: 'P2P_SUPPLIER_INVOICE',
    leadObjectType: OBJECT_TYPE.SUPPLIER_INVOICE,
    domain: 'P2P',
    label: 'Supplier Invoices (Procure-to-Pay)',
    flatteningNote:
      'Flattened around SUPPLIER_INVOICE; multi-PO or multi-receipt 3-way match links are tracked explicitly.',
  }),
  P2P_PURCHASE_ORDER: Object.freeze({
    perspectiveId: 'P2P_PURCHASE_ORDER',
    leadObjectType: OBJECT_TYPE.PURCHASE_ORDER,
    domain: 'P2P',
    label: 'Purchase Orders (Procurement Lifecycle)',
    flatteningNote:
      'Flattened around PURCHASE_ORDER; partial receipts or staggered supplier invoices require object-centric interpretation.',
  }),
  PAYMENT_CASH: Object.freeze({
    perspectiveId: 'PAYMENT_CASH',
    leadObjectType: OBJECT_TYPE.PAYMENT,
    domain: 'CASH',
    label: 'Payments & Cash Settlement',
    flatteningNote:
      'Flattened around PAYMENT; batch remittances settling multiple invoices are disclosed to prevent double counting.',
  }),
  COUNTERPARTY: Object.freeze({
    perspectiveId: 'COUNTERPARTY',
    leadObjectType: 'COUNTERPARTY',
    domain: 'CROSS',
    label: 'Counterparties (Customers & Suppliers)',
    flatteningNote:
      'Composite counterparty perspective grouping CUSTOMER and SUPPLIER records; treat metrics as portfolio aggregates, not single-document cycles.',
  }),
});

export const PROCESS_INTELLIGENCE_CAPABILITY_REGISTRY = Object.freeze([
  Object.freeze({
    capabilityId: 'PI-01-OC-EVENT-LOG',
    name: 'Object-Centric Financial Operations Graph & OCEL 2.0 Interop',
    status: CAPABILITY_TRUTH_STATUS.IMPLEMENTED_IN_V1,
    modulePath: 'src/domain/canonical-model.js',
    honestyNote: 'Supports local CSV/TSV normalization and lossless OCEL 2.0 JSON import/export in-browser.',
  }),
  Object.freeze({
    capabilityId: 'PI-02-OC-DFG-DISCOVERY',
    name: 'Object-Centric Process Discovery (OC-DFG, Convergence/Divergence, WIP & Motifs)',
    status: CAPABILITY_TRUTH_STATUS.IMPLEMENTED_IN_V1,
    modulePath: 'src/process-intelligence/discovery/oc-discovery.js',
    honestyNote: 'Direct-follows graph + M:N synchronization + loop/ping-pong motifs; does NOT mine Petri nets or BPMN process trees.',
  }),
  Object.freeze({
    capabilityId: 'PI-03-FLATTENING-DISCLOSURE',
    name: 'Perspective Flattening with Cardinality & Multi-Parent Warnings',
    status: CAPABILITY_TRUTH_STATUS.IMPLEMENTED_IN_V1,
    modulePath: 'src/process-intelligence/discovery/oc-discovery.js',
    honestyNote: 'Explicitly counts 1:N / M:N relation convergences and divergences rather than hiding distortion.',
  }),
  Object.freeze({
    capabilityId: 'PI-04-VARIANTS-BOTTLENECKS',
    name: 'Variant Explorer, Wait vs Processing Timing, WIP Aging & Bottleneck Cascades',
    status: CAPABILITY_TRUTH_STATUS.IMPLEMENTED_IN_V1,
    modulePath: 'src/process-intelligence/performance/timing-and-bottlenecks.js',
    honestyNote: 'Computes sample-aware median/P75/P90/P95; separates unknown/negative/date-only timestamps explicitly.',
  }),
  Object.freeze({
    capabilityId: 'PI-05-DECLARATIVE-CONFORMANCE',
    name: 'Declarative O2C & P2P Conformance w/ Rule Origin & Verdict Separation',
    status: CAPABILITY_TRUTH_STATUS.IMPLEMENTED_IN_V1,
    modulePath: 'src/process-intelligence/conformance/declarative-conformance.js',
    honestyNote: 'Evaluates declarative precedence and SLA templates; marks template-vs-user origin and unknown data honestly.',
  }),
  Object.freeze({
    capabilityId: 'PI-06-DRIVER-DIAGNOSTICS',
    name: 'Observational Driver Lift & Counterparty Fingerprint Diagnostics',
    status: CAPABILITY_TRUTH_STATUS.IMPLEMENTED_IN_V1,
    modulePath: 'src/process-intelligence/diagnostics/driver-diagnostics.js',
    honestyNote: 'Descriptive statistical associations with sample size and Wilson intervals; NOT causal inference.',
  }),
  Object.freeze({
    capabilityId: 'PI-07-WHAT-IF-SIMULATOR',
    name: 'Deterministic Counterfactual Bottleneck & Rework Simulator',
    status: CAPABILITY_TRUTH_STATUS.IMPLEMENTED_IN_V1,
    modulePath: 'src/process-intelligence/simulation/what-if-engine.js',
    honestyNote: 'Produces SIMULATED_PROJECTION_NOT_REALIZED_SAVING only; linear bottleneck scaling without queueing contention.',
  }),
  Object.freeze({
    capabilityId: 'PI-08-GOVERNED-RECOMMENDATIONS',
    name: 'Explainable Improvement Recommendations w/ Human-Gated ActionCenter Proposals',
    status: CAPABILITY_TRUTH_STATUS.IMPLEMENTED_IN_V1,
    modulePath: 'src/process-intelligence/recommendations/improvement-recommendations.js',
    honestyNote: 'Can create PROPOSED human-gated review items; never auto-executes or promotes simulated values to cash.',
  }),
  Object.freeze({
    capabilityId: 'PI-09-INDUCTIVE-MINER',
    name: 'Inductive Miner Process-Tree Cut Discovery',
    status: CAPABILITY_TRUTH_STATUS.DESIGNED_NOT_IMPLEMENTED,
    modulePath: 'src/process-intelligence/conformance/declarative-conformance.js#FormalAlignmentExtensionContract',
    honestyNote: 'Reserved formal contract only; V1 discovers OC-DFG graphs and structural motifs, not process trees.',
  }),
  Object.freeze({
    capabilityId: 'PI-10-PETRI-ALIGNMENT',
    name: 'A* Token-Replay & Optimal Petri-Net Conformance Alignment',
    status: CAPABILITY_TRUTH_STATUS.DESIGNED_NOT_IMPLEMENTED,
    modulePath: 'src/process-intelligence/conformance/declarative-conformance.js#FormalAlignmentExtensionContract',
    honestyNote: 'Reserved formal contract only; V1 uses deterministic declarative rules with explicit violation verdicts.',
  }),
  Object.freeze({
    capabilityId: 'PI-11-CAUSAL-INFERENCE',
    name: 'Quasi-Experimental / Doubly-Robust Causal Treatment Effect Estimation',
    status: CAPABILITY_TRUTH_STATUS.DESIGNED_NOT_IMPLEMENTED,
    modulePath: 'src/process-intelligence/diagnostics/driver-diagnostics.js',
    honestyNote: 'Deferred; all V1 driver findings remain labeled associational/observational only.',
  }),
  Object.freeze({
    capabilityId: 'PI-12-LIVE-ERP-CONNECTORS',
    name: 'Automated Live ERP / Bank Feed Ingestion Connectors',
    status: CAPABILITY_TRUTH_STATUS.DESIGNED_NOT_IMPLEMENTED,
    modulePath: 'src/data/profiler-mapper.js',
    honestyNote: 'Outside V1 zero-egress manual upload posture (local CSV/TSV and OCEL 2.0 files only).',
  }),
  Object.freeze({
    capabilityId: 'PI-13-CROSS-TENANT-BENCHMARKS',
    name: 'Cross-Tenant Network Benchmark Pooling',
    status: CAPABILITY_TRUTH_STATUS.BLOCKED_OR_GATED,
    modulePath: 'src/platform/server-routes.js',
    honestyNote: 'Blocked by architectural zero-egress (connect-src none) and strict tenant isolation boundaries.',
  }),
]);

export const EVENT_PROCESSING_WORK_HINT_MIN = Object.freeze({
  [EVENT_TYPE.SALES_ORDER_CREATED.code]: 8,
  [EVENT_TYPE.DELIVERY_CONFIRMED.code]: 12,
  [EVENT_TYPE.CUSTOMER_ACCEPTANCE.code]: 6,
  [EVENT_TYPE.INVOICE_ISSUED.code]: 5,
  [EVENT_TYPE.INVOICE_RECEIVED_BY_CUSTOMER.code]: 2,
  [EVENT_TYPE.PAYMENT_RECEIVED.code]: 4,
  [EVENT_TYPE.CREDIT_NOTE_ISSUED.code]: 18,
  [EVENT_TYPE.PAYMENT_REVERSED.code]: 25,
  [EVENT_TYPE.DISPUTE_OPENED.code]: 35,
  [EVENT_TYPE.PO_CREATED.code]: 15,
  [EVENT_TYPE.GOODS_RECEIVED.code]: 12,
  [EVENT_TYPE.SUPPLIER_INVOICE_RECEIVED.code]: 10,
  [EVENT_TYPE.INVOICE_BLOCKED.code]: 20,
  [EVENT_TYPE.INVOICE_REWORK_EDITED.code]: 30,
  [EVENT_TYPE.INVOICE_APPROVED.code]: 6,
  [EVENT_TYPE.PAYMENT_RELEASED.code]: 5,
});

export function addMoneyToBucket(map, moneyOrMinor, currencyOverride = null) {
  if (!moneyOrMinor && moneyOrMinor !== 0n && moneyOrMinor !== 0) return;
  let minor = null;
  let currency = currencyOverride;
  if (typeof moneyOrMinor === 'bigint' || typeof moneyOrMinor === 'number' || typeof moneyOrMinor === 'string') {
    minor = BigInt(moneyOrMinor);
  } else if (typeof moneyOrMinor === 'object') {
    currency = currencyOverride || moneyOrMinor.currency;
    minor = moneyOrMinor.grossMinor ?? moneyOrMinor.netMinor ?? moneyOrMinor.amountMinor ?? null;
  }
  if (minor === null || minor === undefined || !currency) return;
  const c = normalizeCurrency(currency);
  map.set(c, (map.get(c) ?? 0n) + BigInt(minor));
}

export function serializeMoneyBucket(map) {
  const out = [];
  for (const [currency, minor] of [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    out.push({
      currency,
      amountMinor: minor.toString(),
      formatted: `${formatMinorToDecimal(minor, currency)} ${currency}`,
    });
  }
  return out;
}

export function cloneMoneyBucket(map) {
  const copy = new Map();
  for (const [k, v] of map.entries()) copy.set(k, v);
  return copy;
}

export function formatSerializedMoneySummary(serializedList = []) {
  if (!serializedList.length) return '0.00 (no monetary volume recorded)';
  if (serializedList.length === 1) return serializedList[0].formatted;
  // Never cross-currency sum; display each currency independently.
  return serializedList.map((m) => m.formatted).join(' | ');
}

/**
 * Sample-aware quantiles via sorted linear interpolation.
 * Explicitly reports whether median (n >= 3), p90 (n >= 10), p95 (n >= 20) are statistically informative.
 */
export function computeQuantilesSampleAware(values = []) {
  const nums = (values || [])
    .map((v) => Number(v))
    .filter((v) => Number.isFinite(v))
    .sort((a, b) => a - b);
  const count = nums.length;
  if (count === 0) {
    return {
      count: 0,
      min: null,
      p25: null,
      median: null,
      p75: null,
      p90: null,
      p95: null,
      max: null,
      mean: null,
      stddev: null,
      iqr: null,
      isReliableMedian: false,
      isReliableP90: false,
      isReliableP95: false,
      reliabilityNote: 'NO_VALID_SAMPLES',
    };
  }

  const quantile = (q) => {
    const pos = (count - 1) * q;
    const base = Math.floor(pos);
    const rest = pos - base;
    if (base + 1 < count) {
      return Number((nums[base] + rest * (nums[base + 1] - nums[base])).toFixed(2));
    }
    return Number(nums[base].toFixed(2));
  };

  const sum = nums.reduce((a, b) => a + b, 0);
  const mean = sum / count;
  const variance = count > 1
    ? nums.reduce((acc, v) => acc + (v - mean) ** 2, 0) / (count - 1)
    : 0;
  const p25 = quantile(0.25);
  const p75 = quantile(0.75);

  const reliabilityFlags = [];
  if (count < 3) reliabilityFlags.push('LOW_SAMPLE_N_LT_3');
  if (count < 10) reliabilityFlags.push('P90_THIN_SAMPLE_N_LT_10');
  if (count < 20) reliabilityFlags.push('P95_THIN_SAMPLE_N_LT_20');

  return {
    count,
    min: Number(nums[0].toFixed(2)),
    p25,
    median: quantile(0.5),
    p75,
    p90: quantile(0.9),
    p95: quantile(0.95),
    max: Number(nums[count - 1].toFixed(2)),
    mean: Number(mean.toFixed(2)),
    stddev: Number(Math.sqrt(variance).toFixed(2)),
    iqr: Number((p75 - p25).toFixed(2)),
    isReliableMedian: count >= 3,
    isReliableP90: count >= 10,
    isReliableP95: count >= 20,
    reliabilityNote: reliabilityFlags.length ? reliabilityFlags.join(', ') : 'SAMPLE_SUFFICIENT',
  };
}

/**
 * Wilson score 95% confidence interval for proportions (used for violation/delay rate uncertainty).
 */
export function wilsonScoreInterval95(successes, total) {
  const n = Number(total);
  const k = Number(successes);
  if (!Number.isFinite(n) || n <= 0) {
    return { ratePct: null, lowerPct: null, upperPct: null, widthPct: null };
  }
  const p = Math.max(0, Math.min(1, k / n));
  const z = 1.96;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p) + z2 / (4 * n)) / n)) / denom;
  const lower = Math.max(0, center - half) * 100;
  const upper = Math.min(1, center + half) * 100;
  return {
    ratePct: Number((p * 100).toFixed(1)),
    lowerPct: Number(lower.toFixed(1)),
    upperPct: Number(upper.toFixed(1)),
    widthPct: Number((upper - lower).toFixed(1)),
  };
}

export function deterministicSha16(input) {
  // Pure synchronous FNV-1a double-width 64-bit hex digest so browser zero-egress modules stay sync & crisp.
  const str = typeof input === 'string' ? input : JSON.stringify(input);
  let h1 = 0xcbf29ce484222325n;
  let h2 = 0x84222325cbf29ce4n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (let i = 0; i < str.length; i++) {
    const ch = BigInt(str.charCodeAt(i));
    h1 = ((h1 ^ ch) * prime) & mask;
    h2 = ((h2 ^ (ch + BigInt(i))) * prime) & mask;
  }
  return `${h1.toString(16).padStart(16, '0')}${h2.toString(16).padStart(16, '0')}`;
}
