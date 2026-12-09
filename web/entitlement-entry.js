// Browser entry of the Phase 1 Entitlement Registry (Spanish Ley 3/2004 late-payment interest + €40 compensation).
// Same modules the tests run. Nothing here touches the network; the page CSP forbids it anyway (connect-src 'none').
// Kept in its own bundle: it never shares a module with the issuing code (invoice/repair/pipeline/db/vies/app).
export { ES_RULE_PACK, validateRulePack } from '../src/entitlement/rule-pack.js';
export { evaluateDatasetEntitlements, buildCanonicalInvoiceKey } from '../src/entitlement/engine.js';
export { aggregateOfficePortfolio, OFFICE_ANNUAL_THRESHOLD_CENTS } from '../src/entitlement/office-aggregator.js';
export { buildClaimDossierPackage } from '../src/entitlement/dossier.js';
export { parseAndMapEntitlementCsv, detectCsvMappingSuggestions, neutralizeCsvCell, detectFormulaInjection } from '../src/entitlement/csv-intake.js';
export { formatCentsToEur } from '../src/entitlement/rational.js';

// SYNTHETIC sample data. Fictitious companies and amounts, made up for demonstration only.
// Not customer data, not evidence of any real entitlement or recovery.
export const SAMPLE_INVOICES_CSV = [
  'office_id,end_client_id,invoice_id,invoice_number,invoice_issue_date,invoice_receipt_date,goods_or_service_receipt_date,debtor_id,debtor_type,transaction_type,applicable_law,currency,invoice_amount_cents,tax_amount_cents,performance_status,contractual_interest_status,due_date_source,debt_unit_ref',
  'OFF-DEMO-01,CLI-DEMO-A,S-001,DEMO-2026-001,2026-03-02,2026-03-02,2026-03-02,DEB-DEMO-1,PRIVATE_B2B,GOODS_DELIVERY,ES,EUR,1210000,210000,CREDITOR_PERFORMANCE_CONFIRMED,CONFIRMED_NO_AGREEMENT,NONE,S-001',
  'OFF-DEMO-01,CLI-DEMO-A,S-002,DEMO-2026-002,2026-04-15,2026-04-15,2026-04-15,DEB-DEMO-2,PRIVATE_B2B,SERVICES,ES,EUR,484000,84000,CREDITOR_PERFORMANCE_CONFIRMED,CONFIRMED_NO_AGREEMENT,NONE,S-002',
  'OFF-DEMO-01,CLI-DEMO-B,S-003,DEMO-2026-003,2026-02-10,2026-02-10,2026-02-10,DEB-DEMO-3,PRIVATE_B2B,GOODS_DELIVERY,ES,EUR,2420000,420000,CREDITOR_PERFORMANCE_CONFIRMED,CONFIRMED_NO_AGREEMENT,NONE,S-003',
  'OFF-DEMO-01,CLI-DEMO-B,S-004,DEMO-2026-004,2026-05-05,2026-05-05,2026-05-05,DEB-DEMO-4,CONSUMER,GOODS_DELIVERY,ES,EUR,60500,10500,CREDITOR_PERFORMANCE_CONFIRMED,CONFIRMED_NO_AGREEMENT,NONE,S-004',
  'OFF-DEMO-01,CLI-DEMO-C,S-005,DEMO-2026-005,2026-06-01,2026-06-01,2026-06-01,DEB-DEMO-5,PRIVATE_B2B,SERVICES,ES,EUR,363000,63000,CREDITOR_PERFORMANCE_NOT_CONFIRMED,CONFIRMED_NO_AGREEMENT,NONE,S-005',
  'OFF-DEMO-01,CLI-DEMO-C,S-006,DEMO-2026-006,2026-07-01,2026-07-01,2026-07-01,DEB-DEMO-6,PRIVATE_B2B,GOODS_DELIVERY,ES,EUR,968000,168000,CREDITOR_PERFORMANCE_CONFIRMED,CONFIRMED_NO_AGREEMENT,NONE,S-006',
].join('\n') + '\n';

export const SAMPLE_PAYMENTS_CSV = [
  'payment_event_id,invoice_reference,payment_amount_cents,payment_date,value_date,payment_currency,allocation_evidence,payment_source_reference',
  'PAY-D-001,S-001,1210000,2026-06-15,2026-06-15,EUR,EXPLICIT_INVOICE_REF,DEMO-BANK-001',
  'PAY-D-002,S-002,484000,2026-05-10,2026-05-10,EUR,EXPLICIT_INVOICE_REF,DEMO-BANK-002',
  'PAY-D-003,S-003,1000000,2026-05-11,2026-05-11,EUR,EXPLICIT_INVOICE_REF,DEMO-BANK-003',
  'PAY-D-004,S-003,1420000,2026-09-01,2026-09-01,EUR,EXPLICIT_INVOICE_REF,DEMO-BANK-004',
  'PAY-D-006,S-006,968000,2026-10-20,2026-10-20,EUR,EXPLICIT_INVOICE_REF,DEMO-BANK-006',
].join('\n') + '\n';
