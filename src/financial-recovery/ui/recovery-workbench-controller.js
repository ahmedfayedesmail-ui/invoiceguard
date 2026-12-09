// InvoiceGuard Financial Recovery & Working-Capital Intelligence
// Recovery Workbench controller: the only place where panel events are turned
// into engine calls.
//
// The panel is deliberately dumb: it renders what it is given and emits intent
// events. This controller owns the wiring:
//   DRAFT_REQUESTED               -> build a supplier communication draft
//   MANUAL_SEND_RECORD_REQUESTED  -> append a lifecycle case event (record only)
//   CONTROL_REVIEW_REQUESTED      -> record a control review decision
//   EVIDENCE_REQUEST_RAISED       -> append an evidence-request case event
//   REFRESH_REQUESTED             -> ask the host to recompute and re-feed data
//
// Nothing here sends a message, moves money, or writes to an ERP. Case events
// are appended through the already-delivered append-only lifecycle module, so
// optimistic concurrency, evidence rules and protected value states still apply.
//
// All host callbacks are injected. A missing callback disables that action and
// is reported, rather than being faked.

import { assertScopeIsolation, normalizeScope, optionalText } from '../contracts.js';
import {
  buildContinuousControlDigest,
  buildSupplierCommunicationForOpportunity,
} from '../supplier-communication-templates.js';
import { decideControlFindingReview } from '../continuous-control-engine.js';
import { RECOVERY_WORKBENCH_EVENT } from './recovery-workbench-panel.js';

function fail(code, detail = '') {
  const error = new Error(detail ? `${code}: ${detail}` : code);
  error.code = code;
  throw error;
}

function safeArray(value) {
  return Array.isArray(value) ? value : [];
}

function nowIso(clock) {
  return typeof clock === 'function'
    ? clock()
    : new Date().toISOString();
}

export class RecoveryWorkbenchController {
  #panel;

  #scope;

  #host;

  #actor;

  #clock;

  #listeners = [];

  #state = {
    session: null,
    workQueue: null,
    readinessBoard: null,
    communicationDrafts: [],
    controlRun: null,
    controlHistory: [],
    recurrence: null,
    actionDrafts: [],
    integrationReport: null,
    cases: [],
  };

  #journal = [];

  constructor({ panel, scope, actor, host = {}, clock = null } = {}) {
    if (!panel || typeof panel.setData !== 'function') {
      fail('ERR_WORKBENCH_CONTROLLER_PANEL_REQUIRED');
    }

    if (!optionalText(actor?.principalId)) {
      fail('ERR_WORKBENCH_CONTROLLER_ACTOR_REQUIRED');
    }

    this.#panel = panel;
    this.#scope = normalizeScope(scope);
    this.#actor = Object.freeze({
      principalId: optionalText(actor.principalId),
      displayName: optionalText(actor.displayName),
    });
    this.#host = host;
    this.#clock = clock;
  }

  get journal() {
    return Object.freeze([...this.#journal]);
  }

  get capabilities() {
    return Object.freeze({
      canPrepareDrafts: true,
      canRecordManualSend: typeof this.#host.appendCaseEvent === 'function',
      canRecordControlReview:
        typeof this.#host.recordControlReviewDecision === 'function',
      canRequestEvidence: typeof this.#host.appendCaseEvent === 'function',
      canRefresh: typeof this.#host.recompute === 'function',
      unavailable: Object.freeze(
        [
          typeof this.#host.appendCaseEvent === 'function'
            ? null
            : 'host.appendCaseEvent (manual-send and evidence-request recording disabled)',
          typeof this.#host.recordControlReviewDecision === 'function'
            ? null
            : 'host.recordControlReviewDecision (control review persistence disabled)',
          typeof this.#host.recompute === 'function'
            ? null
            : 'host.recompute (refresh disabled)',
          typeof this.#host.findOpportunity === 'function'
            ? null
            : 'host.findOpportunity (draft preparation disabled)',
        ].filter(Boolean),
      ),
    });
  }

  attach() {
    this.detach();

    const bind = (type, handler) => {
      const listener = (event) => {
        try {
          handler.call(this, event.detail || {});
        } catch (error) {
          this.#record('ERROR', {
            type,
            code: error?.code || 'ERR_UNKNOWN',
            message: error?.message || String(error),
          });

          if (typeof this.#host.onError === 'function') {
            this.#host.onError(error, type);
          }
        }
      };

      this.#panel.addEventListener(type, listener);
      this.#listeners.push([type, listener]);
    };

    bind(RECOVERY_WORKBENCH_EVENT.DRAFT_REQUESTED, this.#onDraftRequested);
    bind(
      RECOVERY_WORKBENCH_EVENT.MANUAL_SEND_RECORD_REQUESTED,
      this.#onManualSendRecordRequested,
    );
    bind(
      RECOVERY_WORKBENCH_EVENT.CONTROL_REVIEW_REQUESTED,
      this.#onControlReviewRequested,
    );
    bind(
      RECOVERY_WORKBENCH_EVENT.EVIDENCE_REQUEST_RAISED,
      this.#onEvidenceRequestRaised,
    );
    bind(RECOVERY_WORKBENCH_EVENT.REFRESH_REQUESTED, this.#onRefreshRequested);
    bind(RECOVERY_WORKBENCH_EVENT.DRAFT_EXPORTED_LOCALLY, this.#onDraftExported);
    bind(
      RECOVERY_WORKBENCH_EVENT.DRAFT_REVIEW_CONFIRMED,
      this.#onDraftReviewConfirmed,
    );

    return this;
  }

  detach() {
    for (const [type, listener] of this.#listeners) {
      this.#panel.removeEventListener(type, listener);
    }

    this.#listeners = [];

    return this;
  }

  // Feeds engine output into the panel. Every record is scope-checked before it
  // reaches the UI, and again inside the panel.
  setEngineState(partial = {}) {
    const next = { ...this.#state, ...partial };

    for (const [label, record] of [
      ['session', next.session],
      ['workQueue', next.workQueue],
      ['readinessBoard', next.readinessBoard],
      ['controlRun', next.controlRun],
      ['recurrence', next.recurrence],
    ]) {
      if (record?.scope) {
        assertScopeIsolation(this.#scope, record.scope, label);
      }
    }

    this.#state = next;
    this.#push();

    return this;
  }

  #push() {
    this.#panel.setData({
      scope: this.#scope,
      session: this.#state.session,
      workQueue: this.#state.workQueue,
      readinessBoard: this.#state.readinessBoard,
      communicationDrafts: this.#state.communicationDrafts,
      controlRun: this.#state.controlRun,
      recurrence: this.#state.recurrence,
      actionDrafts: this.#state.actionDrafts,
      integrationReport:
        this.#state.integrationReport ||
        this.#state.controlRun?.integrationReport ||
        null,
    });
  }

  #record(kind, detail) {
    this.#journal.push(
      Object.freeze({
        kind,
        at: nowIso(this.#clock),
        actorPrincipalId: this.#actor.principalId,
        detail: Object.freeze({ ...detail }),
      }),
    );
  }

  #onDraftRequested({ opportunityId, locale, supplierKey }) {
    if (typeof this.#host.findOpportunity !== 'function') {
      fail('ERR_WORKBENCH_HOST_FIND_OPPORTUNITY_UNAVAILABLE');
    }

    const opportunity = this.#host.findOpportunity({
      scope: this.#scope,
      opportunityId,
    });

    if (!opportunity) {
      fail('ERR_WORKBENCH_OPPORTUNITY_NOT_FOUND', String(opportunityId));
    }

    const draft = buildSupplierCommunicationForOpportunity({
      scope: this.#scope,
      locale,
      opportunity,
      supplierName:
        typeof this.#host.resolveSupplierName === 'function'
          ? this.#host.resolveSupplierName({
              scope: this.#scope,
              supplierKey: supplierKey || opportunity.supplierKey,
            })
          : null,
      preparedAt: nowIso(this.#clock),
      actor: this.#actor,
    });

    this.#state = {
      ...this.#state,
      communicationDrafts: [
        draft,
        ...this.#state.communicationDrafts.filter(
          (existing) => existing.communicationDraftId !== draft.communicationDraftId,
        ),
      ],
    };

    this.#record('DRAFT_PREPARED', {
      communicationDraftId: draft.communicationDraftId,
      kind: draft.kind,
      opportunityId,
      transmitted: false,
    });

    this.#push();

    if (typeof this.#host.onDraftPrepared === 'function') {
      this.#host.onDraftPrepared(draft);
    }

    return draft;
  }

  #onManualSendRecordRequested({ communicationDraftId, note }) {
    if (typeof this.#host.appendCaseEvent !== 'function') {
      fail('ERR_WORKBENCH_HOST_APPEND_CASE_EVENT_UNAVAILABLE');
    }

    const draft = this.#state.communicationDrafts.find(
      (candidate) => candidate.communicationDraftId === communicationDraftId,
    );

    if (!draft) {
      fail('ERR_WORKBENCH_DRAFT_NOT_FOUND', String(communicationDraftId));
    }

    if (draft.direction === 'INTERNAL_DOCUMENT') {
      fail('ERR_WORKBENCH_INTERNAL_DOCUMENT_CANNOT_BE_SUPPLIER_SENT');
    }

    const result = this.#host.appendCaseEvent({
      scope: this.#scope,
      eventType: 'RECORD_MANUAL_SUPPLIER_QUERY_SENT',
      communicationDraftId,
      supplierKey: draft.supplierKey,
      actor: this.#actor,
      occurredAt: nowIso(this.#clock),
      rationale: optionalText(note) || 'Recorded manual supplier contact.',
    });

    this.#record('MANUAL_SEND_RECORDED', {
      communicationDraftId,
      accepted: result?.accepted !== false,
      note: 'The platform did not transmit anything; a person sent it.',
    });

    return result;
  }

  #onControlReviewRequested({ controlRunId, signature, reviewState }) {
    const run = this.#state.controlRun;

    if (!run || run.controlRunId !== controlRunId) {
      fail('ERR_WORKBENCH_CONTROL_RUN_MISMATCH', String(controlRunId));
    }

    const decision = decideControlFindingReview({
      scope: this.#scope,
      run,
      signature,
      reviewState,
      actor: this.#actor,
      occurredAt: nowIso(this.#clock),
      rationale: 'Reviewer decision recorded from the recovery workbench.',
    });

    this.#record('CONTROL_REVIEW_DECIDED', {
      controlRunId,
      signature,
      reviewState,
    });

    if (typeof this.#host.recordControlReviewDecision === 'function') {
      this.#host.recordControlReviewDecision(decision);
    }

    return decision;
  }

  #onEvidenceRequestRaised({ opportunityId, missingRequirements }) {
    if (typeof this.#host.appendCaseEvent !== 'function') {
      fail('ERR_WORKBENCH_HOST_APPEND_CASE_EVENT_UNAVAILABLE');
    }

    const requirements = safeArray(missingRequirements).join(', ');
    const result = this.#host.appendCaseEvent({
      scope: this.#scope,
      eventType: 'REQUEST_MISSING_EVIDENCE',
      opportunityId,
      actor: this.#actor,
      occurredAt: nowIso(this.#clock),
      rationale: requirements
        ? `Missing evidence requested: ${requirements}.`
        : 'Missing evidence requested.',
    });

    this.#record('EVIDENCE_REQUESTED', { opportunityId, requirements });

    return result;
  }

  #onRefreshRequested(detail) {
    if (typeof this.#host.recompute !== 'function') {
      fail('ERR_WORKBENCH_HOST_RECOMPUTE_UNAVAILABLE');
    }

    this.#record('REFRESH_REQUESTED', { view: detail?.requestedView || null });

    const result = this.#host.recompute({ scope: this.#scope, ...detail });

    if (result && typeof result.then === 'function') {
      return result.then((state) => {
        if (state) this.setEngineState(state);

        return state;
      });
    }

    if (result) {
      this.setEngineState(result);
    }

    return result;
  }

  #onDraftExported({ communicationDraftId, method }) {
    this.#record('DRAFT_EXPORTED_LOCALLY', {
      communicationDraftId,
      method,
      transmitted: false,
    });
  }

  #onDraftReviewConfirmed({ communicationDraftId }) {
    this.#record('DRAFT_HUMAN_REVIEW_CONFIRMED', { communicationDraftId });
  }

  // Builds the internal control digest document for the current run. Internal
  // only; the panel refuses to offer it as a supplier send.
  buildControlDigest(locale = 'en') {
    if (!this.#state.controlRun) {
      fail('ERR_WORKBENCH_NO_CONTROL_RUN');
    }

    const digest = buildContinuousControlDigest({
      scope: this.#scope,
      locale,
      run: this.#state.controlRun,
      recurrence: this.#state.recurrence,
      actionDrafts: this.#state.actionDrafts,
      preparedAt: nowIso(this.#clock),
      actor: this.#actor,
    });

    this.#state = {
      ...this.#state,
      communicationDrafts: [
        digest,
        ...this.#state.communicationDrafts.filter(
          (existing) => existing.communicationDraftId !== digest.communicationDraftId,
        ),
      ],
    };

    this.#record('CONTROL_DIGEST_BUILT', {
      communicationDraftId: digest.communicationDraftId,
      controlRunId: this.#state.controlRun.controlRunId,
    });

    this.#push();

    return digest;
  }
}

export function createRecoveryWorkbenchController(options) {
  return new RecoveryWorkbenchController(options).attach();
}
