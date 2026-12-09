// Deterministic Phase 1 Entitlement Engine Benchmark (SYNTHETIC DATA ONLY — NOT CUSTOMER EVIDENCE).
// Evaluates 50 synthetic accounting offices x 12 end-clients x 20 invoices = 12,000 invoices across 2024H1-2026H2 BOE rates.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { ES_RULE_PACK } from '../src/entitlement/rule-pack.js';
import { evaluateDatasetEntitlements } from '../src/entitlement/engine.js';
import { aggregateOfficePortfolio } from '../src/entitlement/office-aggregator.js';
import { parseAndMapEntitlementCsv } from '../src/entitlement/csv-intake.js';
import { buildClaimDossierPackage } from '../src/entitlement/dossier.js';
import { addUtcDays } from '../src/entitlement/dates.js';
import { sha256 } from '../src/loop/sha256.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function createRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function buildSyntheticCsvSuite(officeCount, clientsPerOffice, invoicesPerClient, seedBase = 20261209) {
  const rng = createRng(seedBase);
  const invRows = [
    'office_id,end_client_id,invoice_id,invoice_number,invoice_issue_date,invoice_receipt_date,goods_or_service_receipt_date,debtor_id,debtor_type,transaction_type,applicable_law,currency,invoice_amount_cents,tax_amount_cents,performance_status,contractual_interest_status,due_date_source,debt_unit_ref',
  ];
  const payRows = [
    'payment_event_id,invoice_reference,payment_amount_cents,payment_date,value_date,payment_currency,allocation_evidence,payment_source_reference',
  ];
  const adjRows = [
    'adjustment_id,adjustment_kind,invoice_reference,adjustment_amount,adjustment_date,adjustment_reason,adjustment_source_reference',
  ];

  let totalPayCount = 0;
  let totalAdjCount = 0;

  for (let o = 1; o <= officeCount; o++) {
    const officeId = `OFF-BENCH-${String(o).padStart(2, '0')}`;
    for (let c = 1; c <= clientsPerOffice; c++) {
      const clientId = `${officeId}-CLI-${String(c).padStart(2, '0')}`;
      for (let i = 1; i <= invoicesPerClient; i++) {
        const invId = `B-${o}-${c}-${i}`;
        const dayOffset = Math.floor(rng() * 880); // 2024-01-15 through mid-2026
        const receipt = addUtcDays('2024-01-15', dayOffset);
        const netCents = 40000 + Math.floor(rng() * 600000);
        const vatCents = Math.floor((netCents * 21) / 100);
        const grossCents = netCents + vatCents;
        const mod = i % 10;

        let debtorType = 'PRIVATE_B2B';
        let perfStatus = 'CREDITOR_PERFORMANCE_CONFIRMED';
        if (mod === 9) debtorType = 'CONSUMER';
        else if (mod === 8) perfStatus = 'CREDITOR_PERFORMANCE_NOT_CONFIRMED';

        invRows.push(
          `${officeId},${clientId},${invId},F-${invId},${receipt},${receipt},${receipt},DEB-${c}-${i % 5},${debtorType},GOODS_DELIVERY,ES,EUR,${grossCents},${vatCents},${perfStatus},CONFIRMED_NO_AGREEMENT,NONE,${invId}`
        );

        if (mod <= 2) {
          // Timely full payment
          const pDate = addUtcDays(receipt, 20);
          totalPayCount++;
          payRows.push(`PAY-${totalPayCount},${invId},${grossCents},${pDate},${pDate},EUR,EXPLICIT_INVOICE_REF,BK-${totalPayCount}`);
        } else if (mod <= 5) {
          // Two partial late payments spanning periods
          const p1 = addUtcDays(receipt, 60);
          const p2 = addUtcDays(receipt, 125);
          const part1 = Math.floor(grossCents / 2);
          const part2 = grossCents - part1;
          totalPayCount++;
          payRows.push(`PAY-${totalPayCount},${invId},${part1},${p1},${p1},EUR,EXPLICIT_INVOICE_REF,BK-${totalPayCount}`);
          totalPayCount++;
          payRows.push(`PAY-${totalPayCount},${invId},${part2},${p2},${p2},EUR,EXPLICIT_INVOICE_REF,BK-${totalPayCount}`);
        } else if (mod === 6) {
          // Ex nunc commercial rebate + late final balance
          const adjDate = addUtcDays(receipt, 55);
          const rebateCents = 5000;
          totalAdjCount++;
          adjRows.push(`CN-${totalAdjCount},CREDIT_NOTE,${invId},50.00,${adjDate},VOLUME_REBATE_AGREED,CNREF-${totalAdjCount}`);
        }
        // mod === 7 stays unpaid through cutoff
      }
    }
  }

  return {
    invoicesCsv: invRows.join('\n') + '\n',
    paymentsCsv: payRows.join('\n') + '\n',
    adjustmentsCsv: adjRows.join('\n') + '\n',
  };
}

function runBench() {
  // 1. Representative single-office benchmark (240 invoices across 12 clients)
  const singleCsv = buildSyntheticCsvSuite(1, 12, 20, 1001);
  const tS1 = performance.now();
  const singleIntake = parseAndMapEntitlementCsv({
    invoicesCsvText: singleCsv.invoicesCsv,
    paymentsCsvText: singleCsv.paymentsCsv,
    adjustmentsCsvText: singleCsv.adjustmentsCsv,
    options: {
      consent_granted: true,
      office_id: 'OFF-BENCH-01',
      calculation_cutoff_date: '2026-11-30',
      observation_window: { start: '2026-01-01', end: '2026-12-31', complete_12m: true },
      complete_12m: true,
    },
  });
  const tS2 = performance.now();
  const singleEngine = evaluateDatasetEntitlements(singleIntake.dataset, ES_RULE_PACK);
  const tS3 = performance.now();
  const singleAgg = aggregateOfficePortfolio(singleEngine, { observation_window: singleIntake.dataset.observation_window });
  const tS4 = performance.now();
  const singleDossier = buildClaimDossierPackage({
    engineOutput: singleEngine,
    officeAggregation: singleAgg,
    options: { humanReviewConfirmed: true, office_id: 'OFF-BENCH-01' },
  });
  const tS5 = performance.now();

  // 2. Multi-office scale benchmark: 50 offices x 12 clients x 20 invoices = 12,000 invoices
  const scaleCsv = buildSyntheticCsvSuite(50, 12, 20, 20261209);
  const memBefore = process.memoryUsage().heapUsed;
  const tM1 = performance.now();
  const scaleIntake = parseAndMapEntitlementCsv({
    invoicesCsvText: scaleCsv.invoicesCsv,
    paymentsCsvText: scaleCsv.paymentsCsv,
    adjustmentsCsvText: scaleCsv.adjustmentsCsv,
    options: {
      consent_granted: true,
      office_id: 'OFF-BENCH-01',
      calculation_cutoff_date: '2026-11-30',
      observation_window: { start: '2026-01-01', end: '2026-12-31', complete_12m: true },
      complete_12m: true,
    },
  });
  const tM2 = performance.now();
  const scaleEngine = evaluateDatasetEntitlements(scaleIntake.dataset, ES_RULE_PACK);
  const tM3 = performance.now();
  const scaleAgg = aggregateOfficePortfolio(scaleEngine, { observation_window: scaleIntake.dataset.observation_window });
  const tM4 = performance.now();
  const memAfter = process.memoryUsage().heapUsed;

  // Deterministic portfolio digest
  const portfolioDigest = sha256(
    scaleAgg.offices
      .map((o) => `${o.office_id}:${o.verified_entitlement_cents}:${o.potential_entitlement_cents}:${o.reconciliation_ok}`)
      .join('|')
  );

  let verifiedSum = 0n;
  let potentialSum = 0n;
  let verifiedCount = 0;
  let potentialCount = 0;
  let outOfScopeCount = 0;
  let timelyCount = 0;
  let officesMeetingThreshold = 0;

  for (const o of scaleAgg.offices) {
    verifiedSum += o.verified_entitlement_cents;
    potentialSum += o.potential_entitlement_cents;
    verifiedCount += o.counts.verified;
    potentialCount += o.counts.potential_review_or_insufficient;
    outOfScopeCount += o.counts.out_of_scope;
    timelyCount += o.counts.timely_or_not_due;
    if (o.threshold_500_eur_met) officesMeetingThreshold++;
  }

  const allReconciled = scaleAgg.offices.every((o) => o.reconciliation_ok === true);
  const engineMs = Math.round((tM3 - tM2) * 100) / 100;
  const totalPipelineMs = Math.round((tM4 - tM1) * 100) / 100;

  const result = {
    benchmark_id: 'PHASE1_ES_LEY_3_2004_BENCHMARK_V1',
    data_provenance: 'SYNTHETIC_FIXTURE_ONLY_NOT_REAL_CUSTOMER_EVIDENCE',
    rule_pack_version: ES_RULE_PACK.rule_pack_version,
    phase_status: 'BLOCKED_PENDING_LEGAL_DECISION',
    customer_validation_status: 'ZERO_EXTERNAL_CUSTOMERS_TESTED',
    single_office_representative_run: {
      offices: 1,
      end_clients: 12,
      invoices: singleEngine.invoice_results.length,
      csv_intake_ms: Math.round((tS2 - tS1) * 100) / 100,
      engine_ms: Math.round((tS3 - tS2) * 100) / 100,
      aggregation_ms: Math.round((tS4 - tS3) * 100) / 100,
      dossier_zip_pdf_ms: Math.round((tS5 - tS4) * 100) / 100,
      total_software_ms: Math.round((tS5 - tS1) * 100) / 100,
      human_prep_and_review_ms: null,
      note_on_4min_target: 'Software execution is only part of END_TO_END_TIME_TO_REVIEW_READY_ENTITLEMENT; manual CSV export & human review remain to be timed with real Gestorías.',
      dossier_zip_bytes: singleDossier.zip_bytes.length,
      manifest_sha256: singleDossier.manifest_sha256,
    },
    scale_benchmark_12k: {
      offices: scaleAgg.offices.length,
      end_clients_total: scaleAgg.offices.reduce((acc, o) => acc + o.end_client_count, 0),
      unique_invoices: scaleEngine.invoice_results.length,
      payments_parsed: scaleIntake.dataset.payments.length,
      adjustments_parsed: scaleIntake.dataset.adjustments.length,
      csv_intake_ms: Math.round((tM2 - tM1) * 100) / 100,
      engine_ms: engineMs,
      aggregation_ms: Math.round((tM4 - tM3) * 100) / 100,
      total_pipeline_ms: totalPipelineMs,
      engine_throughput_invoices_per_sec: Math.round((scaleEngine.invoice_results.length / ((tM3 - tM2) / 1000)) * 10) / 10,
      end_to_end_pipeline_invoices_per_sec: Math.round((scaleEngine.invoice_results.length / ((tM4 - tM1) / 1000)) * 10) / 10,
      heap_delta_mb: Math.round(((memAfter - memBefore) / (1024 * 1024)) * 100) / 100,
      all_offices_client_reconciliation_ok: allReconciled,
      classification_counts: {
        verified: verifiedCount,
        potential_review: potentialCount,
        out_of_scope: outOfScopeCount,
        timely_or_not_due: timelyCount,
      },
      synthetic_verified_entitlement_cents: verifiedSum.toString(),
      synthetic_potential_entitlement_cents: potentialSum.toString(),
      synthetic_bank_cash_recovered_cents: '0',
      synthetic_offices_meeting_500_eur_12m_threshold: officesMeetingThreshold,
      deterministic_portfolio_sha256: portfolioDigest,
    },
  };

  const outPath = join(root, 'mission/benchmarks/phase1_benchmark_results.json');
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2));
}

runBench();
