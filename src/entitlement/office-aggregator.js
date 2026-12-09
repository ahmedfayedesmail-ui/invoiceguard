// Multi-client Accounting Office (Gestoría) Portfolio Aggregator with strict office isolation & 10 separated metrics.

import { diffUtcDays } from './dates.js';

export const OFFICE_ANNUAL_THRESHOLD_CENTS = 50000n; // €500.00 owner-defined economic validation threshold

export function aggregateOfficePortfolio(engineOutput, options = {}) {
  const results = Array.isArray(engineOutput?.invoice_results) ? engineOutput.invoice_results : [];
  const obsWindow = options.observation_window || { start: '2026-01-01', end: '2026-12-31', complete_12m: true };
  const complete12m = Boolean(obsWindow.complete_12m);
  const windowDays = obsWindow.start && obsWindow.end ? Math.max(1, diffUtcDays(obsWindow.start, obsWindow.end) + 1) : 365;
  const proposedSubscriptionCents =
    options.proposed_annual_subscription_cents !== undefined && options.proposed_annual_subscription_cents !== null
      ? BigInt(options.proposed_annual_subscription_cents)
      : null;

  const byOffice = new Map();

  for (const r of results) {
    const offId = r.office_id || 'OFF-UNKNOWN';
    if (!byOffice.has(offId)) {
      byOffice.set(offId, {
        office_id: offId,
        clients: new Map(),
        verified_interest_cents: 0n,
        verified_fixed_compensation_cents: 0n,
        verified_entitlement_cents: 0n,
        potential_entitlement_cents: 0n,
        convention_dependent_delta_cents: 0n,
        submitted_claim_cents: 0n,
        acknowledged_debt_cents: 0n,
        bank_confirmed_recovered_cash_cents: 0n,
        non_cash_settlement_cents: 0n,
        waived_for_relationship_cents: 0n,
        disputed_rejected_cents: 0n,
        counts: {
          total_unique_invoices: 0,
          verified: 0,
          potential_review_or_insufficient: 0,
          out_of_scope: 0,
          blocked: 0,
          invalid_input: 0,
          timely_or_not_due: 0,
          limitation_advisory_flagged: 0,
        },
      });
    }

    const off = byOffice.get(offId);
    const cliId = r.end_client_id || 'CLI-UNKNOWN';
    if (!off.clients.has(cliId)) {
      off.clients.set(cliId, {
        end_client_id: cliId,
        invoice_count: 0,
        verified_interest_cents: 0n,
        verified_fixed_compensation_cents: 0n,
        verified_entitlement_cents: 0n,
        potential_entitlement_cents: 0n,
        bank_confirmed_recovered_cash_cents: 0n,
        non_cash_settlement_cents: 0n,
      });
    }
    const cli = off.clients.get(cliId);

    const mv = r.monetary_values;
    const fc = r.fixed_compensation;
    const st = r.classification.financial_state;
    const op = r.classification.operational_status;

    off.counts.total_unique_invoices++;
    cli.invoice_count++;

    if (st === 'VERIFIED') off.counts.verified++;
    else if (st === 'POTENTIAL') off.counts.potential_review_or_insufficient++;
    else if (op === 'OUT_OF_SCOPE') off.counts.out_of_scope++;
    else if (op === 'CALCULATION_BLOCKED') off.counts.blocked++;
    else if (op === 'INVALID_INPUT') off.counts.invalid_input++;
    else off.counts.timely_or_not_due++;

    if (r.limitation_notice) off.counts.limitation_advisory_flagged++;

    off.verified_interest_cents += mv.verified_interest_cents;
    off.verified_fixed_compensation_cents += fc.verified_fixed_compensation_cents;
    off.verified_entitlement_cents += mv.total_verified_entitlement_cents;
    off.potential_entitlement_cents += mv.total_potential_entitlement_cents;
    off.bank_confirmed_recovered_cash_cents += mv.bank_cash_recovered_cents;
    off.non_cash_settlement_cents += mv.non_cash_settlement_cents;

    if (r.convention_sensitivity) {
      const d365 = r.convention_sensitivity.delta_365_fixed_cents || 0n;
      const d1173 = r.convention_sensitivity.delta_art_1173_cents || 0n;
      const absMax = (d365 < 0n ? -d365 : d365) + (d1173 < 0n ? -d1173 : d1173);
      off.convention_dependent_delta_cents += absMax;
    }

    const totalEnt = mv.total_verified_entitlement_cents + mv.total_potential_entitlement_cents;
    if (r.lifecycle_status === 'SUBMITTED_CLAIM') off.submitted_claim_cents += totalEnt;
    else if (r.lifecycle_status === 'ACKNOWLEDGED_DEBT') off.acknowledged_debt_cents += totalEnt;
    else if (r.lifecycle_status === 'WAIVED_FOR_RELATIONSHIP') off.waived_for_relationship_cents += totalEnt;
    else if (r.lifecycle_status === 'DISPUTED_REJECTED') off.disputed_rejected_cents += totalEnt;

    cli.verified_interest_cents += mv.verified_interest_cents;
    cli.verified_fixed_compensation_cents += fc.verified_fixed_compensation_cents;
    cli.verified_entitlement_cents += mv.total_verified_entitlement_cents;
    cli.potential_entitlement_cents += mv.total_potential_entitlement_cents;
    cli.bank_confirmed_recovered_cash_cents += mv.bank_cash_recovered_cents;
    cli.non_cash_settlement_cents += mv.non_cash_settlement_cents;
  }

  const offices = [];
  for (const off of byOffice.values()) {
    const clientSubtotals = {};
    let reconciledSum = 0n;
    const clientList = [];
    for (const cli of off.clients.values()) {
      clientSubtotals[cli.end_client_id] = cli.verified_entitlement_cents;
      reconciledSum += cli.verified_entitlement_cents;
      clientList.push(cli);
    }

    const observedAnnualVerifiedCents = complete12m ? off.verified_entitlement_cents : null;
    const annualizedEstimateCents = !complete12m
      ? (off.verified_entitlement_cents * 365n) / BigInt(windowDays)
      : off.verified_entitlement_cents;
    const thresholdMet = complete12m ? off.verified_entitlement_cents >= OFFICE_ANNUAL_THRESHOLD_CENTS : false;

    const timing = options.timing_breakdown || null;
    const measuredTimeSavings = timing
      ? {
          file_preparation_ms: Number(timing.file_preparation_ms || 0),
          file_selection_load_ms: Number(timing.file_selection_load_ms || 0),
          data_mapping_ms: Number(timing.data_mapping_ms || 0),
          engine_processing_ms: Number(timing.engine_processing_ms ?? engineOutput?.engine_processing_ms ?? 0),
          human_review_ms: Number(timing.human_review_ms || 0),
          claim_dossier_prep_ms: Number(timing.claim_dossier_prep_ms || 0),
          END_TO_END_TIME_TO_REVIEW_READY_ENTITLEMENT_MS:
            Number(timing.file_preparation_ms || 0) +
            Number(timing.file_selection_load_ms || 0) +
            Number(timing.data_mapping_ms || 0) +
            Number(timing.engine_processing_ms ?? engineOutput?.engine_processing_ms ?? 0) +
            Number(timing.human_review_ms || 0) +
            Number(timing.claim_dossier_prep_ms || 0),
          target_threshold_ms: 240000,
          target_classification: 'UNVERIFIED_PERFORMANCE_TARGET_TO_MEASURE',
        }
      : {
          engine_processing_ms: Number(engineOutput?.engine_processing_ms || 0),
          target_threshold_ms: 240000,
          target_classification: 'UNVERIFIED_PERFORMANCE_TARGET_TO_MEASURE',
        };

    offices.push({
      office_id: off.office_id,
      observation_window: { ...obsWindow, complete_12m: complete12m, days: windowDays },
      end_client_count: off.clients.size,
      clients: clientList,
      client_subtotals_cents: clientSubtotals,
      reconciliation_ok: reconciledSum === off.verified_entitlement_cents,
      verified_interest_cents: off.verified_interest_cents,
      verified_fixed_compensation_cents: off.verified_fixed_compensation_cents,
      verified_entitlement_cents: off.verified_entitlement_cents,
      observed_partial_period_verified_cents: complete12m ? null : off.verified_entitlement_cents,
      observed_annual_verified_cents: observedAnnualVerifiedCents,
      annualized_estimate_cents: complete12m ? null : annualizedEstimateCents,
      annualized_estimate_label: complete12m ? null : 'ESTIMATE_ONLY_DO_NOT_TREAT_AS_VERIFIED_ANNUAL',
      threshold_500_eur_cents: OFFICE_ANNUAL_THRESHOLD_CENTS,
      threshold_500_eur_evaluated: complete12m,
      threshold_500_eur_met: thresholdMet,
      potential_entitlement_cents: off.potential_entitlement_cents,
      convention_dependent_delta_cents: off.convention_dependent_delta_cents,
      submitted_claim_cents: off.submitted_claim_cents,
      acknowledged_debt_cents: off.acknowledged_debt_cents,
      bank_confirmed_recovered_cash_cents: off.bank_confirmed_recovered_cash_cents,
      non_cash_settlement_cents: off.non_cash_settlement_cents,
      waived_for_relationship_cents: off.waived_for_relationship_cents,
      disputed_rejected_cents: off.disputed_rejected_cents,
      measured_time_savings: measuredTimeSavings,
      proposed_annual_subscription_cents: proposedSubscriptionCents,
      coverage_ratio_string:
        proposedSubscriptionCents && proposedSubscriptionCents > 0n
          ? `${(Number(off.verified_entitlement_cents) / Number(proposedSubscriptionCents)).toFixed(2)}x`
          : null,
      counts: off.counts,
    });
  }

  return {
    cross_office_merge_forbidden: true,
    offices_by_id: Object.fromEntries(offices.map((o) => [o.office_id, o])),
    offices,
  };
}
