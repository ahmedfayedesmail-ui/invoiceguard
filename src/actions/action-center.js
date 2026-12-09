// InvoiceGuard Action & Orchestration Layer — Human-Gated Workflow State Machine
// Prepares reversible interventions (payment holds, disputes, dossiers, policy changes)
// and strictly blocks autonomous external disbursements or legal filings without human approval.

import { FINANCIAL_VALUE_STATE } from '../platform/contracts.js';

export const ACTION_STATUS = Object.freeze({
  PROPOSED: 'PROPOSED',
  APPROVED_BY_HUMAN: 'APPROVED_BY_HUMAN',
  REJECTED_BY_HUMAN: 'REJECTED_BY_HUMAN',
  EXECUTED_LOCALLY: 'EXECUTED_LOCALLY',
});

export class ActionCenter {
  constructor(initialActions = []) {
    this.actions = new Map();
    for (const a of initialActions) this.actions.set(a.actionId, a);
  }

  syncFromDecisions(decisions = []) {
    for (const d of decisions) {
      if (d.sourceKind !== 'FINANCIAL_FINDING' && d.urgency === 'PROCESS_IMPROVEMENT') continue;
      const actionId = `ACT-${d.decisionId}`;
      if (this.actions.has(actionId)) continue;
      this.actions.set(actionId, {
        actionId,
        decisionId: d.decisionId,
        findingId: d.linkedFindingId,
        actionType: d.actionType,
        processDomain: d.processDomain,
        direction: d.direction,
        title: d.title,
        recommendedAction: d.recommendedAction,
        expectedImpactFormatted: d.expectedImpactFormatted,
        expectedImpactMinor: d.expectedImpactMinor,
        currency: d.currency,
        targetFinancialStateOnCompletion:
          d.direction === 'LOSS_PREVENTION'
            ? FINANCIAL_VALUE_STATE.PREVENTED_LOSS
            : FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
        status: ACTION_STATUS.PROPOSED,
        requiresHumanApproval: true,
        legalSignOffStatus: d.legalSignOffStatus || null,
        evidenceHash: d.evidenceHash,
        approvalAudit: null,
        createdAt: new Date().toISOString(),
        history: [{ ts: new Date().toISOString(), event: 'ACTION_PROPOSED' }],
      });
    }
    return this.list();
  }

  approveAction(actionId, { actorName, actorRole = 'FINANCE_CONTROLLER', rationale = '' } = {}) {
    const act = this.actions.get(actionId);
    if (!act) throw new Error(`ERR_UNKNOWN_ACTION("${actionId}")`);
    if (!actorName || !String(actorName).trim()) {
      throw new Error('ERR_HUMAN_APPROVER_IDENTITY_REQUIRED');
    }
    const ts = new Date().toISOString();
    act.status = ACTION_STATUS.APPROVED_BY_HUMAN;
    act.approvalAudit = {
      actorName: String(actorName).trim(),
      actorRole: String(actorRole).trim(),
      rationale: String(rationale || '').trim() || 'Reviewed supporting evidence envelope and approved.',
      approvedAt: ts,
    };
    act.history.push({ ts, event: 'APPROVED_BY_HUMAN', actorName: act.approvalAudit.actorName });
    return act;
  }

  rejectAction(actionId, { actorName, rationale = 'Marked false positive / waived by business owner' } = {}) {
    const act = this.actions.get(actionId);
    if (!act) throw new Error(`ERR_UNKNOWN_ACTION("${actionId}")`);
    if (!actorName || !String(actorName).trim()) {
      throw new Error('ERR_HUMAN_APPROVER_IDENTITY_REQUIRED');
    }
    const ts = new Date().toISOString();
    act.status = ACTION_STATUS.REJECTED_BY_HUMAN;
    act.approvalAudit = {
      actorName: String(actorName).trim(),
      rationale: String(rationale).trim(),
      rejectedAt: ts,
    };
    act.history.push({ ts, event: 'REJECTED_BY_HUMAN', actorName: act.approvalAudit.actorName });
    return act;
  }

  markExecuted(actionId, { actorName, executionRef = '' } = {}) {
    const act = this.actions.get(actionId);
    if (!act) throw new Error(`ERR_UNKNOWN_ACTION("${actionId}")`);
    if (act.status !== ACTION_STATUS.APPROVED_BY_HUMAN) {
      throw new Error('ERR_HUMAN_APPROVAL_REQUIRED_BEFORE_EXECUTION: Cannot execute unapproved action');
    }
    const ts = new Date().toISOString();
    act.status = ACTION_STATUS.EXECUTED_LOCALLY;
    act.executionRef = String(executionRef || 'LOCAL_DOSSIER_OR_HOLD_LOGGED');
    act.history.push({ ts, event: 'EXECUTED_LOCALLY', actorName: String(actorName || act.approvalAudit.actorName), executionRef: act.executionRef });
    return act;
  }

  list() {
    return [...this.actions.values()];
  }
}
