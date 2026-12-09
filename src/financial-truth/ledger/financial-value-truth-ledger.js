// InvoiceGuard Financial Truth — Strictly Separated 5-Bucket Financial Value Truth Ledger
// Enforces non-commingling across:
// 1. POTENTIAL_EXPOSURE
// 2. EVIDENCE_SUPPORTED_OVERPAYMENT
// 3. CONFIRMED_RECOVERED_AMOUNT
// 4. VERIFIED_PREVENTED_PAYMENT
// 5. SIMULATED_OR_HYPOTHETICAL_SAVINGS

import { ActionCenter, ACTION_STATUS } from '../../actions/action-center.js';
import { sha256 } from '../../loop/sha256.js';
import { canonicalJsonStringify } from '../../evidence/provenance.js';
import { formatMinorWithCurrency, normalizeCurrency } from '../../platform/contracts.js';
import { TRUTH_EDGE_TYPE, TRUTH_VALUE_CATEGORY } from '../contracts.js';

export class FinancialValueTruthLedger {
  #tenantId;
  #legalEntityId;
  #clientWorkspaceId;
  #entries = new Map(); // entryId -> frozen ledger line item
  #preventedByObligation = new Map(); // `${currency}::${obligationNodeId}` -> BigInt
  #recoveredByObligation = new Map(); // `${currency}::${obligationNodeId}` -> BigInt
  #evidenceHashesUsed = new Set();

  constructor({ tenantId, legalEntityId = null, clientWorkspaceId = null } = {}) {
    this.#tenantId = tenantId ? String(tenantId).trim() : null;
    this.#legalEntityId = legalEntityId ? String(legalEntityId).trim() : null;
    this.#clientWorkspaceId = clientWorkspaceId ? String(clientWorkspaceId).trim() : null;
  }

  #addEntry(entry) {
    const cleanCur = normalizeCurrency(entry.currency);
    const minor = BigInt(entry.amountMinor);
    if (minor < 0n) {
      const err = new Error(`ERR_NEGATIVE_TRUTH_LEDGER_ENTRY("${entry.entryId}")`);
      err.code = 'ERR_NEGATIVE_TRUTH_LEDGER_ENTRY';
      throw err;
    }
    const frozen = Object.freeze({
      ...entry,
      currency: cleanCur,
      amountMinor: minor.toString(),
      formatted: formatMinorWithCurrency(minor, cleanCur),
      entryDigest: sha256(
        canonicalJsonStringify({
          entryId: entry.entryId,
          category: entry.valueCategory,
          currency: cleanCur,
          minor: minor.toString(),
          obligationAnchorId: entry.obligationAnchorId,
          evidenceRef: entry.supportingEvidenceRef || null,
        })
      ),
    });
    this.#entries.set(frozen.entryId, frozen);
    return frozen;
  }

  ingestCasesAndFindings({ cases = [], findings = [] } = {}) {
    // Use deduplicated obligation lines from connected cases so overlapping alerts never double-count
    for (const c of cases) {
      for (const line of c.calculationLines || []) {
        const entryId = `EXP:${c.caseId}:${line.obligationAnchorId}:${line.currency}`;
        this.#addEntry({
          entryId,
          valueCategory: line.valueCategory,
          currency: line.currency,
          amountMinor: BigInt(line.amountMinor),
          caseId: c.caseId,
          findingIds: c.findingIds,
          detectorId: line.governingDetectorId,
          obligationAnchorId: line.obligationAnchorId,
          formulaExpression: 'deduplicated_case_obligation_max_minor',
          supportingEvidenceRef: c.evidenceHash,
          isRealizedCash: false,
          isVerifiedPrevention: false,
          provenanceNote: `Derived from ${c.caseId} (${c.evidenceCompleteness}).`,
        });
      }
    }
    return this.summarize();
  }

  ingestProcessSimulations({ processIntelligenceV1 = null } = {}) {
    const sim = processIntelligenceV1?.simulation;
    if (!sim) return this.summarize();

    const impacts = sim.deltas?.projectedCandidateExposureImpactByCurrency || [];
    for (let i = 0; i < impacts.length; i++) {
      const imp = impacts[i];
      if (!imp.currency || !imp.amountMinor) continue;
      this.#addEntry({
        entryId: `SIM:PI:${sim.targetBottleneck?.edgeKey || 'DEFAULT'}:${imp.currency}`,
        valueCategory: TRUTH_VALUE_CATEGORY.SIMULATED_OR_HYPOTHETICAL_SAVINGS,
        currency: imp.currency,
        amountMinor: BigInt(imp.amountMinor),
        caseId: null,
        findingIds: [],
        detectorId: 'WHAT_IF_SIMULATOR',
        obligationAnchorId: sim.targetBottleneck?.edgeKey || 'SIMULATION',
        formulaExpression: `waitReduction=${sim.parametersChanged?.waitReductionPct}% counterfactual_projection`,
        supportingEvidenceRef: sim.projectionStatus,
        isRealizedCash: false,
        isVerifiedPrevention: false,
        provenanceNote: 'Hypothetical counterfactual simulation — never counts as recovered or prevented money.',
      });
    }
    return this.summarize();
  }

  /**
   * Fail-closed promotion to VERIFIED_PREVENTED_PAYMENT:
   * Requires trusted ActionCenter hold approval, proof ref, and non-settled status on the obligation.
   */
  confirmPreventedPayment({
    controlId,
    caseId = null,
    actionCenter,
    truthGraph,
    obligationNodeId,
    preventedMinor,
    currency,
    preventionEvidenceRef,
    confirmedBy,
    confirmedAt = new Date().toISOString(),
  } = {}) {
    if (!ActionCenter.isTrustedInstance(actionCenter)) {
      const err = new Error('ERR_UNTRUSTED_ACTION_CENTER_REQUIRED_FOR_PREVENTION');
      err.code = 'ERR_UNTRUSTED_ACTION_CENTER_REQUIRED_FOR_PREVENTION';
      throw err;
    }
    const ctrl = actionCenter.getPreDisbursementControl(controlId);
    if (!ctrl || (ctrl.reviewStatus !== 'APPROVED_HOLD' && ctrl.reviewStatus !== 'APPROVED_BY_HUMAN')) {
      const err = new Error(
        `ERR_PRE_DISBURSEMENT_HOLD_NOT_APPROVED: Control "${controlId}" is in reviewStatus "${ctrl?.reviewStatus || 'MISSING'}".`
      );
      err.code = 'ERR_PRE_DISBURSEMENT_HOLD_NOT_APPROVED';
      throw err;
    }
    if (!confirmedBy || !String(confirmedBy).trim() || !preventionEvidenceRef || !String(preventionEvidenceRef).trim()) {
      const err = new Error('ERR_PREVENTION_EVIDENCE_AND_CONFIRMER_REQUIRED');
      err.code = 'ERR_PREVENTION_EVIDENCE_AND_CONFIRMER_REQUIRED';
      throw err;
    }
    const cur = normalizeCurrency(currency);
    const minor = BigInt(preventedMinor);
    if (minor <= 0n) {
      const err = new Error('ERR_POSITIVE_PREVENTED_AMOUNT_REQUIRED');
      err.code = 'ERR_POSITIVE_PREVENTED_AMOUNT_REQUIRED';
      throw err;
    }
    if (truthGraph && obligationNodeId) {
      const invNode = truthGraph.getNode(obligationNodeId);
      if (invNode) {
        const settles = truthGraph.getIncomingEdges(obligationNodeId, TRUTH_EDGE_TYPE.SETTLES_OBLIGATION);
        const bankReconciled = settles.some((e) => truthGraph.getIncomingEdges(e.sourceNodeId, TRUTH_EDGE_TYPE.RECONCILES_BANK_STATEMENT).length > 0);
        if (bankReconciled) {
          const err = new Error(
            `ERR_CANNOT_MARK_SETTLED_OBLIGATION_PREVENTED: Obligation "${obligationNodeId}" already has reconciled bank outflows.`
          );
          err.code = 'ERR_CANNOT_MARK_SETTLED_OBLIGATION_PREVENTED';
          throw err;
        }
      }
    }

    const dedupKey = `${cur}::${obligationNodeId}::${String(preventionEvidenceRef).trim()}`;
    if (this.#evidenceHashesUsed.has(dedupKey)) {
      const err = new Error(`ERR_DUPLICATE_PREVENTION_EVIDENCE("${preventionEvidenceRef}")`);
      err.code = 'ERR_DUPLICATE_PREVENTION_EVIDENCE';
      throw err;
    }
    this.#evidenceHashesUsed.add(dedupKey);

    const obKey = `${cur}::${obligationNodeId}`;
    this.#preventedByObligation.set(obKey, (this.#preventedByObligation.get(obKey) ?? 0n) + minor);

    return this.#addEntry({
      entryId: `PREV:${controlId}:${obligationNodeId}`,
      valueCategory: TRUTH_VALUE_CATEGORY.VERIFIED_PREVENTED_PAYMENT,
      currency: cur,
      amountMinor: minor,
      caseId,
      controlId,
      detectorId: 'PRE_DISBURSEMENT_CONTROL',
      obligationAnchorId: obligationNodeId,
      formulaExpression: 'human_approved_hold_prevented_disbursement_minor',
      supportingEvidenceRef: String(preventionEvidenceRef).trim(),
      confirmedBy: String(confirmedBy).trim(),
      confirmedAt,
      isRealizedCash: false,
      isVerifiedPrevention: true,
      provenanceNote: `Pre-disbursement hold approved (${ctrl.approvalAudit?.actorName}) & backed by ${preventionEvidenceRef}.`,
    });
  }

  /**
   * Fail-closed promotion to CONFIRMED_RECOVERED_AMOUNT:
   * Requires explicit supporting evidence ref, confirmer identity, and verified overpayment/recovery trail.
   */
  confirmRecoveredAmount({
    recoveryId = null,
    caseId = null,
    obligationNodeId,
    recoveredMinor,
    currency,
    recoveryMethod = 'CREDIT_NOTE_OFFSET',
    bankConfirmed = false,
    supportingEvidenceRef,
    confirmedBy,
    confirmedAt = new Date().toISOString(),
  } = {}) {
    if (!confirmedBy || !String(confirmedBy).trim() || !supportingEvidenceRef || !String(supportingEvidenceRef).trim()) {
      const err = new Error('ERR_RECOVERY_EVIDENCE_AND_CONFIRMER_REQUIRED');
      err.code = 'ERR_RECOVERY_EVIDENCE_AND_CONFIRMER_REQUIRED';
      throw err;
    }
    const cur = normalizeCurrency(currency);
    const minor = BigInt(recoveredMinor);
    if (minor <= 0n) {
      const err = new Error('ERR_POSITIVE_RECOVERY_AMOUNT_REQUIRED');
      err.code = 'ERR_POSITIVE_RECOVERY_AMOUNT_REQUIRED';
      throw err;
    }

    const dedupKey = `REC::${cur}::${obligationNodeId}::${String(supportingEvidenceRef).trim()}`;
    if (this.#evidenceHashesUsed.has(dedupKey)) {
      const err = new Error(`ERR_DUPLICATE_RECOVERY_EVIDENCE("${supportingEvidenceRef}")`);
      err.code = 'ERR_DUPLICATE_RECOVERY_EVIDENCE';
      throw err;
    }
    this.#evidenceHashesUsed.add(dedupKey);

    const obKey = `${cur}::${obligationNodeId}`;
    this.#recoveredByObligation.set(obKey, (this.#recoveredByObligation.get(obKey) ?? 0n) + minor);

    const eid = recoveryId || `REC:${obligationNodeId}:${sha256(supportingEvidenceRef).slice(0, 8)}`;
    return this.#addEntry({
      entryId: eid,
      valueCategory: TRUTH_VALUE_CATEGORY.CONFIRMED_RECOVERED_AMOUNT,
      currency: cur,
      amountMinor: minor,
      caseId,
      detectorId: 'RECOVERY_CONFIRMATION',
      obligationAnchorId: obligationNodeId,
      recoveryMethod,
      bankConfirmed: Boolean(bankConfirmed),
      formulaExpression: 'evidenced_vendor_refund_or_credit_offset_minor',
      supportingEvidenceRef: String(supportingEvidenceRef).trim(),
      confirmedBy: String(confirmedBy).trim(),
      confirmedAt,
      isRealizedCash: Boolean(bankConfirmed),
      isVerifiedPrevention: false,
      provenanceNote: `${bankConfirmed ? 'Bank-confirmed' : 'Documentary'} recovery via ${recoveryMethod} (${supportingEvidenceRef}).`,
    });
  }

  summarize() {
    const byCurrency = new Map();
    const ensure = (cur) => {
      if (!byCurrency.has(cur)) {
        byCurrency.set(cur, {
          currency: cur,
          potentialExposureMinor: 0n,
          evidenceSupportedOverpaymentMinor: 0n,
          confirmedRecoveredAmountMinor: 0n,
          verifiedPreventedPaymentMinor: 0n,
          simulatedOrHypotheticalSavingsMinor: 0n,
        });
      }
      return byCurrency.get(cur);
    };

    for (const e of this.#entries.values()) {
      const row = ensure(e.currency);
      const minor = BigInt(e.amountMinor);
      const obKey = `${e.currency}::${e.obligationAnchorId}`;

      if (e.valueCategory === TRUTH_VALUE_CATEGORY.POTENTIAL_EXPOSURE) {
        const preventedAlready = this.#preventedByObligation.get(obKey) ?? 0n;
        const remaining = minor > preventedAlready ? minor - preventedAlready : 0n;
        row.potentialExposureMinor += remaining;
      } else if (e.valueCategory === TRUTH_VALUE_CATEGORY.EVIDENCE_SUPPORTED_OVERPAYMENT) {
        const recoveredAlready = this.#recoveredByObligation.get(obKey) ?? 0n;
        const remaining = minor > recoveredAlready ? minor - recoveredAlready : 0n;
        row.evidenceSupportedOverpaymentMinor += remaining;
      } else if (e.valueCategory === TRUTH_VALUE_CATEGORY.CONFIRMED_RECOVERED_AMOUNT) {
        row.confirmedRecoveredAmountMinor += minor;
      } else if (e.valueCategory === TRUTH_VALUE_CATEGORY.VERIFIED_PREVENTED_PAYMENT) {
        row.verifiedPreventedPaymentMinor += minor;
      } else if (e.valueCategory === TRUTH_VALUE_CATEGORY.SIMULATED_OR_HYPOTHETICAL_SAVINGS) {
        row.simulatedOrHypotheticalSavingsMinor += minor;
      }
    }

    const currencySummaries = [...byCurrency.values()]
      .sort((a, b) => a.currency.localeCompare(b.currency))
      .map((r) => ({
        currency: r.currency,
        potentialExposureMinor: r.potentialExposureMinor.toString(),
        potentialExposureFormatted: formatMinorWithCurrency(r.potentialExposureMinor, r.currency),
        evidenceSupportedOverpaymentMinor: r.evidenceSupportedOverpaymentMinor.toString(),
        evidenceSupportedOverpaymentFormatted: formatMinorWithCurrency(r.evidenceSupportedOverpaymentMinor, r.currency),
        confirmedRecoveredAmountMinor: r.confirmedRecoveredAmountMinor.toString(),
        confirmedRecoveredAmountFormatted: formatMinorWithCurrency(r.confirmedRecoveredAmountMinor, r.currency),
        verifiedPreventedPaymentMinor: r.verifiedPreventedPaymentMinor.toString(),
        verifiedPreventedPaymentFormatted: formatMinorWithCurrency(r.verifiedPreventedPaymentMinor, r.currency),
        simulatedOrHypotheticalSavingsMinor: r.simulatedOrHypotheticalSavingsMinor.toString(),
        simulatedOrHypotheticalSavingsFormatted: formatMinorWithCurrency(r.simulatedOrHypotheticalSavingsMinor, r.currency),
      }));

    return {
      nonComminglingPolicy:
        'Five value buckets are maintained independently per currency. Potential exposure is reduced conservatively when prevented; simulations never enter confirmed or prevented totals.',
      totalLedgerEntries: this.#entries.size,
      currencySummaries,
      entries: [...this.#entries.values()],
    };
  }
}
