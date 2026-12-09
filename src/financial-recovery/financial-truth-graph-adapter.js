// InvoiceGuard Financial Recovery & Working-Capital Intelligence
// Adapter boundary to the PR #18 Financial Truth Graph, detector registry,
// Financial Case Engine, Value Truth Ledger and ActionCenter.
//
// Interface assumption (could not be inspected in this environment):
// The PR #18 modules are injected by the server-side composition root. This
// adapter never imports them directly, never accepts caller-controlled
// authority flags, and fails closed when a required trusted dependency is
// absent. Every write-side call returns a draft that the trusted module must
// accept or reject; this adapter does not persist to the ledger itself.
//
// Financial truth invariants:
// - Graph identity aliases feed supplier grouping only; they are never used
//   for bank, payment or value-realization decisions.
// - Value ledger drafts carry the five separated buckets and economic keys to
//   prevent double counting across detectors, exceptions and cases.
// - Hashes prove integrity, not authenticity.
// - No caller-provided object can override the trusted dependencies after the
//   adapter is sealed.

import {
  assertScopeIsolation,
  normalizeScope,
  optionalText,
  RECONCILIATION_VALUE_STATE,
  stableRecoveryId,
} from './contracts.js';

export const GRAPH_ADAPTER_CAPABILITY =
  Object.freeze({
    READ_SUPPLIER_ALIASES:
      'READ_SUPPLIER_ALIASES',
    READ_LEAKAGE_FINDINGS:
      'READ_LEAKAGE_FINDINGS',
    READ_GRAPH_ENTITIES: 'READ_GRAPH_ENTITIES',
    READ_EVIDENCE_REGISTRY:
      'READ_EVIDENCE_REGISTRY',
    SUBMIT_CASE_LINK_DRAFT:
      'SUBMIT_CASE_LINK_DRAFT',
    SUBMIT_VALUE_LEDGER_DRAFT:
      'SUBMIT_VALUE_LEDGER_DRAFT',
    SUBMIT_ACTION_CENTER_DRAFT:
      'SUBMIT_ACTION_CENTER_DRAFT',
  });

const PROTECTED_LEDGER_STATES = new Set([
  RECONCILIATION_VALUE_STATE
    .SUPPLIER_ACCEPTED_CREDIT,
  RECONCILIATION_VALUE_STATE
    .CASH_RECOVERED_BANK_SUPPORTED,
  RECONCILIATION_VALUE_STATE
    .VERIFIED_PAYMENT_PREVENTED,
]);

function fail(code, detail = '') {
  const error = new Error(
    detail ? `${code}: ${detail}` : code,
  );
  error.code = code;
  throw error;
}

function safeArray(value) {
  return Array.isArray(value) ? value : [];
}

function deepFreeze(value) {
  if (
    !value ||
    typeof value !== 'object' ||
    Object.isFrozen(value)
  ) {
    return value;
  }

  for (const child of Object.values(value)) {
    deepFreeze(child);
  }

  return Object.freeze(value);
}

function isFunction(value) {
  return typeof value === 'function';
}

function requireDependency(
  dependencies,
  name,
  capability,
) {
  const dependency = dependencies[name];

  if (!dependency) {
    fail(
      'ERR_GRAPH_ADAPTER_TRUSTED_DEPENDENCY_MISSING',
      `${name} (${capability})`,
    );
  }

  return dependency;
}

function normalizeAliasRecord(raw) {
  const canonical =
    optionalText(raw?.canonicalSupplierKey) ||
    optionalText(raw?.canonicalId) ||
    optionalText(raw?.entityId);

  if (!canonical) return null;

  const aliasKeys = [
    ...safeArray(raw.aliasKeys),
    ...safeArray(raw.aliases).map((alias) =>
      typeof alias === 'string'
        ? alias
        : alias?.key || alias?.value,
    ),
  ]
    .map(optionalText)
    .filter(Boolean);

  return deepFreeze({
    canonicalSupplierKey: canonical,
    aliasKeys: [...new Set(aliasKeys)].sort(),
    confidence:
      typeof raw.confidence === 'number'
        ? raw.confidence
        : null,
    source: optionalText(raw.source) || 'FINANCIAL_TRUTH_GRAPH',
    authority:
      'GROUPING_ONLY_NOT_PAYMENT_OR_BANK_AUTHORITY',
  });
}

function normalizeLeakageFinding(raw, scope) {
  if (!raw?.findingId && !raw?.id) return null;

  if (raw.scope) {
    assertScopeIsolation(
      scope,
      raw.scope,
      `leakage finding ${raw.findingId || raw.id}`,
    );
  }

  return deepFreeze({
    findingId: raw.findingId || raw.id,
    detectorId: optionalText(raw.detectorId),
    family: optionalText(raw.family),
    supplierKey:
      optionalText(raw.supplierKey) ||
      optionalText(raw.supplierIdentity?.key),
    currency:
      optionalText(raw.currency) ||
      optionalText(raw.amount?.currency),
    amountMinor:
      raw.amount?.amountMinor !== undefined
        ? String(raw.amount.amountMinor)
        : raw.amountMinor !== undefined
          ? String(raw.amountMinor)
          : null,
    economicKey:
      optionalText(raw.economicKey) ||
      optionalText(raw.obligationKey),
    valueState:
      optionalText(raw.valueState) ||
      RECONCILIATION_VALUE_STATE.POTENTIAL_EXPOSURE,
    evidence: Object.freeze(safeArray(raw.evidence)),
    caseId: optionalText(raw.caseId),
    status: optionalText(raw.status),
    authority:
      'EXISTING_DETECTOR_FINDING_READ_ONLY',
  });
}

function normalizeEvidenceRegistryEntry(raw) {
  if (!raw?.evidenceId && !raw?.id) return null;

  return deepFreeze({
    evidenceId: raw.evidenceId || raw.id,
    sourceId: optionalText(raw.sourceId),
    sourceSha256:
      optionalText(raw.sourceSha256) ||
      optionalText(raw.sha256),
    filename: optionalText(raw.filename),
    sourceKind: optionalText(raw.sourceKind),
    registeredAt: optionalText(raw.registeredAt),
    integrityHashPresent: Boolean(
      optionalText(raw.sourceSha256) ||
        optionalText(raw.sha256),
    ),
    authenticityVerified: false,
    authenticityNotice:
      'Registry presence and hash prove content integrity only, never source authenticity.',
  });
}

function validateDependencies(dependencies) {
  if (
    !dependencies ||
    typeof dependencies !== 'object'
  ) {
    fail('ERR_GRAPH_ADAPTER_DEPENDENCIES_REQUIRED');
  }

  const checks = [
    ['identityResolver', 'listSupplierAliases'],
    ['detectorRegistry', 'listFindings'],
    ['financialTruthGraph', 'getEntities'],
    ['evidenceRegistry', 'getEntries'],
    ['financialCaseEngine', 'acceptCaseLinkDraft'],
    ['valueTruthLedger', 'listEntriesByEconomicKey'],
    ['valueTruthLedger', 'acceptEntryDraft'],
    ['actionCenter', 'acceptItemDraft'],
  ];

  const capabilities = new Set();

  for (const [name, method] of checks) {
    const dependency = dependencies[name];

    if (
      dependency &&
      isFunction(dependency[method])
    ) {
      capabilities.add(`${name}.${method}`);
    }
  }

  for (const key of Object.keys(dependencies)) {
    if (
      key === 'trusted' ||
      key === 'isTrusted' ||
      key === 'authority' ||
      key === 'bypassVerification'
    ) {
      fail(
        'ERR_GRAPH_ADAPTER_CALLER_AUTHORITY_FLAG_REJECTED',
        key,
      );
    }
  }

  return Object.freeze(capabilities);
}

export function createFinancialTruthGraphAdapter({
  dependencies,
} = {}) {
  const available = validateDependencies(dependencies);
  const sealed = Object.freeze({ ...dependencies });

  function has(name, method) {
    return available.has(`${name}.${method}`);
  }

  function capabilityList() {
    return Object.freeze({
      [GRAPH_ADAPTER_CAPABILITY.READ_SUPPLIER_ALIASES]:
        has('identityResolver', 'listSupplierAliases'),
      [GRAPH_ADAPTER_CAPABILITY.READ_LEAKAGE_FINDINGS]:
        has('detectorRegistry', 'listFindings'),
      [GRAPH_ADAPTER_CAPABILITY.READ_GRAPH_ENTITIES]:
        has('financialTruthGraph', 'getEntities'),
      [GRAPH_ADAPTER_CAPABILITY.READ_EVIDENCE_REGISTRY]:
        has('evidenceRegistry', 'getEntries'),
      [GRAPH_ADAPTER_CAPABILITY.SUBMIT_CASE_LINK_DRAFT]:
        has('financialCaseEngine', 'acceptCaseLinkDraft'),
      [GRAPH_ADAPTER_CAPABILITY.SUBMIT_VALUE_LEDGER_DRAFT]:
        has('valueTruthLedger', 'acceptEntryDraft') &&
        has('valueTruthLedger', 'listEntriesByEconomicKey'),
      [GRAPH_ADAPTER_CAPABILITY.SUBMIT_ACTION_CENTER_DRAFT]:
        has('actionCenter', 'acceptItemDraft'),
    });
  }

  async function readSupplierAliases({ scope } = {}) {
    const normalizedScope = normalizeScope(scope);

    if (!has('identityResolver', 'listSupplierAliases')) {
      return Object.freeze({
        aliases: Object.freeze([]),
        available: false,
        limitation:
          'Identity resolver is not available; supplier alias grouping is disabled.',
      });
    }

    const result = await sealed.identityResolver.listSupplierAliases(
      { scope: normalizedScope },
    );

    return Object.freeze({
      aliases: Object.freeze(
        safeArray(result?.aliases || result)
          .map(normalizeAliasRecord)
          .filter(Boolean),
      ),
      available: true,
      limitation:
        'Aliases are used for grouping only and never for payment, bank or value realization decisions.',
    });
  }

  async function readLeakageFindings({
    scope,
    supplierKey = null,
    economicKeys = null,
  } = {}) {
    const normalizedScope = normalizeScope(scope);

    if (!has('detectorRegistry', 'listFindings')) {
      return Object.freeze({
        findings: Object.freeze([]),
        available: false,
        limitation:
          'Detector registry is not available; existing leakage findings could not be cross-referenced.',
      });
    }

    const result = await sealed.detectorRegistry.listFindings({
      scope: normalizedScope,
      supplierKey,
    });
    const wanted = economicKeys
      ? new Set(economicKeys)
      : null;

    return Object.freeze({
      findings: Object.freeze(
        safeArray(result?.findings || result)
          .map((raw) =>
            normalizeLeakageFinding(raw, normalizedScope),
          )
          .filter(
            (finding) =>
              finding &&
              (!wanted ||
                (finding.economicKey &&
                  wanted.has(finding.economicKey))),
          ),
      ),
      available: true,
      limitation: null,
    });
  }

  async function readGraphEntities({
    scope,
    entityIds = [],
  } = {}) {
    const normalizedScope = normalizeScope(scope);

    if (!has('financialTruthGraph', 'getEntities')) {
      return Object.freeze({
        entities: Object.freeze([]),
        available: false,
        limitation:
          'Financial Truth Graph is not available; graph entity enrichment skipped.',
      });
    }

    const result = await sealed.financialTruthGraph.getEntities({
      scope: normalizedScope,
      entityIds: [...new Set(safeArray(entityIds))],
    });

    for (const entity of safeArray(
      result?.entities || result,
    )) {
      if (entity?.scope) {
        assertScopeIsolation(
          normalizedScope,
          entity.scope,
          `graph entity ${entity.entityId || entity.id}`,
        );
      }
    }

    return Object.freeze({
      entities: Object.freeze(
        safeArray(result?.entities || result),
      ),
      available: true,
      limitation: null,
    });
  }

  async function readEvidenceRegistry({
    scope,
    evidenceIds = [],
  } = {}) {
    const normalizedScope = normalizeScope(scope);

    if (!has('evidenceRegistry', 'getEntries')) {
      return Object.freeze({
        entries: Object.freeze([]),
        available: false,
        limitation:
          'Evidence registry is not available; integrity hashes could not be confirmed.',
      });
    }

    const result = await sealed.evidenceRegistry.getEntries({
      scope: normalizedScope,
      evidenceIds: [...new Set(safeArray(evidenceIds))],
    });

    return Object.freeze({
      entries: Object.freeze(
        safeArray(Array.isArray(result) ? result : result?.entries)
          .map(normalizeEvidenceRegistryEntry)
          .filter(Boolean),
      ),
      available: true,
      limitation: null,
    });
  }

  function crossReferenceOpportunities({
    scope,
    opportunities = [],
    findings = [],
  } = {}) {
    const normalizedScope = normalizeScope(scope);
    const findingsByEconomicKey = new Map();

    for (const finding of safeArray(findings)) {
      if (!finding?.economicKey) continue;

      if (!findingsByEconomicKey.has(finding.economicKey)) {
        findingsByEconomicKey.set(finding.economicKey, []);
      }

      findingsByEconomicKey
        .get(finding.economicKey)
        .push(finding);
    }

    return Object.freeze(
      safeArray(opportunities).map((opportunity) => {
        if (opportunity?.scope) {
          assertScopeIsolation(
            normalizedScope,
            opportunity.scope,
            `opportunity ${opportunity.opportunityId}`,
          );
        }

        const linked =
          findingsByEconomicKey.get(
            opportunity.economicKey,
          ) || [];
        const sameCurrencyLinked = linked.filter(
          (finding) =>
            !finding.currency ||
            finding.currency === opportunity.currency,
        );

        return deepFreeze({
          opportunityId: opportunity.opportunityId,
          economicKey: opportunity.economicKey || null,
          linkedFindingIds: sameCurrencyLinked
            .map((finding) => finding.findingId)
            .sort(),
          linkedCaseIds: [
            ...new Set(
              sameCurrencyLinked
                .map((finding) => finding.caseId)
                .filter(Boolean),
            ),
          ].sort(),
          doubleCountGuard:
            sameCurrencyLinked.length > 0
              ? 'SHARED_ECONOMIC_KEY_WITH_EXISTING_FINDING_COUNT_ONCE'
              : 'NO_EXISTING_FINDING_FOR_ECONOMIC_KEY',
          totalsPolicy:
            sameCurrencyLinked.length > 0
              ? 'EXCLUDE_FROM_NEW_VALUE_TOTALS_LINK_TO_EXISTING'
              : 'INCLUDE_PER_OPPORTUNITY_VALUE_STATE',
        });
      }),
    );
  }

  function buildCaseLinkDraft({
    scope,
    recoveryCase,
    crossReference,
  } = {}) {
    const normalizedScope = normalizeScope(scope);

    if (!recoveryCase?.caseId) {
      fail('ERR_GRAPH_ADAPTER_RECOVERY_CASE_REQUIRED');
    }

    assertScopeIsolation(
      normalizedScope,
      recoveryCase.scope,
      `recovery case ${recoveryCase.caseId}`,
    );

    return deepFreeze({
      caseLinkDraftId: stableRecoveryId('RCASELINK', {
        scope: normalizedScope,
        caseId: recoveryCase.caseId,
        linkedCaseIds: safeArray(
          crossReference?.linkedCaseIds,
        ),
        linkedFindingIds: safeArray(
          crossReference?.linkedFindingIds,
        ),
      }),
      scope: normalizedScope,
      recoveryCaseId: recoveryCase.caseId,
      opportunityId:
        recoveryCase.opportunity?.opportunityId || null,
      economicKey:
        recoveryCase.opportunity?.economicKey || null,
      existingFinancialCaseIds: Object.freeze(
        safeArray(crossReference?.linkedCaseIds),
      ),
      existingFindingIds: Object.freeze(
        safeArray(crossReference?.linkedFindingIds),
      ),
      linkMode:
        safeArray(crossReference?.linkedCaseIds).length > 0
          ? 'ATTACH_TO_EXISTING_FINANCIAL_CASE'
          : 'REGISTER_NEW_FINANCIAL_CASE_REFERENCE',
      draftState: 'REQUIRES_TRUSTED_CASE_ENGINE_ACCEPTANCE',
      limitations: Object.freeze([
        'This draft does not create or mutate a financial case until the trusted case engine accepts it.',
        'Shared economic keys are linked, never duplicated, to prevent double counting.',
      ]),
    });
  }

  async function submitCaseLinkDraft({ draft } = {}) {
    if (!draft?.caseLinkDraftId) {
      fail('ERR_GRAPH_ADAPTER_CASE_LINK_DRAFT_REQUIRED');
    }

    if (!has('financialCaseEngine', 'acceptCaseLinkDraft')) {
      fail(
        'ERR_GRAPH_ADAPTER_TRUSTED_DEPENDENCY_MISSING',
        'financialCaseEngine.acceptCaseLinkDraft',
      );
    }

    const result = await sealed.financialCaseEngine.acceptCaseLinkDraft(
      draft,
    );

    return deepFreeze({
      caseLinkDraftId: draft.caseLinkDraftId,
      accepted: result?.accepted === true,
      financialCaseId:
        optionalText(result?.financialCaseId) || null,
      rejectionReason:
        optionalText(result?.rejectionReason) || null,
    });
  }

  async function guardValueLedgerDraft({
    scope,
    draft,
  } = {}) {
    const normalizedScope = normalizeScope(scope);

    if (!draft?.valueLedgerDraftId) {
      fail('ERR_GRAPH_ADAPTER_VALUE_LEDGER_DRAFT_REQUIRED');
    }

    assertScopeIsolation(
      normalizedScope,
      draft.scope,
      `value ledger draft ${draft.valueLedgerDraftId}`,
    );

    if (
      PROTECTED_LEDGER_STATES.has(draft.valueState) &&
      !optionalText(draft.sourceEventId)
    ) {
      fail(
        'ERR_GRAPH_ADAPTER_PROTECTED_VALUE_STATE_REQUIRES_SOURCE_EVENT',
        draft.valueState,
      );
    }

    if (!has('valueTruthLedger', 'listEntriesByEconomicKey')) {
      return deepFreeze({
        draft,
        guardState: 'LEDGER_UNAVAILABLE_FAIL_CLOSED',
        submittable: false,
        existingEntryIds: Object.freeze([]),
        reason:
          'The value truth ledger could not be queried, so double counting cannot be excluded.',
      });
    }

    const existing = await sealed.valueTruthLedger.listEntriesByEconomicKey(
      {
        scope: normalizedScope,
        economicKey: draft.economicKey,
      },
    );
    const conflicting = safeArray(
      Array.isArray(existing) ? existing : existing?.entries,
    ).filter(
      (entry) =>
        entry?.valueState === draft.valueState &&
        entry?.currency === draft.amount?.currency &&
        entry?.sourceMovementId !== draft.sourceMovementId &&
        !entry?.reversedByEntryId,
    );

    return deepFreeze({
      draft,
      guardState:
        conflicting.length > 0
          ? 'EXISTING_ENTRY_SAME_ECONOMIC_KEY_AND_STATE'
          : 'NO_CONFLICT',
      submittable: conflicting.length === 0,
      existingEntryIds: Object.freeze(
        conflicting
          .map((entry) => entry.entryId || entry.id)
          .filter(Boolean)
          .sort(),
      ),
      reason:
        conflicting.length > 0
          ? 'An active ledger entry already holds this economic key in the same value state and currency; submit a supersession instead.'
          : null,
    });
  }

  async function submitValueLedgerDraft({
    scope,
    draft,
  } = {}) {
    const guard = await guardValueLedgerDraft({ scope, draft });

    if (!guard.submittable) {
      return deepFreeze({
        valueLedgerDraftId: draft.valueLedgerDraftId,
        accepted: false,
        guard,
      });
    }

    if (!has('valueTruthLedger', 'acceptEntryDraft')) {
      fail(
        'ERR_GRAPH_ADAPTER_TRUSTED_DEPENDENCY_MISSING',
        'valueTruthLedger.acceptEntryDraft',
      );
    }

    const result = await sealed.valueTruthLedger.acceptEntryDraft(
      guard.draft,
    );

    return deepFreeze({
      valueLedgerDraftId: draft.valueLedgerDraftId,
      accepted: result?.accepted === true,
      entryId: optionalText(result?.entryId) || null,
      rejectionReason:
        optionalText(result?.rejectionReason) || null,
      guard,
    });
  }

  async function submitActionCenterDraft({
    scope,
    draft,
  } = {}) {
    const normalizedScope = normalizeScope(scope);

    if (!draft?.actionDraftId) {
      fail('ERR_GRAPH_ADAPTER_ACTION_DRAFT_REQUIRED');
    }

    assertScopeIsolation(
      normalizedScope,
      draft.scope,
      `action draft ${draft.actionDraftId}`,
    );

    if (!has('actionCenter', 'acceptItemDraft')) {
      fail(
        'ERR_GRAPH_ADAPTER_TRUSTED_DEPENDENCY_MISSING',
        'actionCenter.acceptItemDraft',
      );
    }

    const result = await sealed.actionCenter.acceptItemDraft(draft);

    return deepFreeze({
      actionDraftId: draft.actionDraftId,
      accepted: result?.accepted === true,
      actionCenterItemId:
        optionalText(result?.itemId) || null,
      rejectionReason:
        optionalText(result?.rejectionReason) || null,
    });
  }

  return Object.freeze({
    capabilities: capabilityList(),
    readSupplierAliases,
    readLeakageFindings,
    readGraphEntities,
    readEvidenceRegistry,
    crossReferenceOpportunities,
    buildCaseLinkDraft,
    submitCaseLinkDraft,
    guardValueLedgerDraft,
    submitValueLedgerDraft,
    submitActionCenterDraft,
  });
}

export function createUnavailableGraphAdapter() {
  return createFinancialTruthGraphAdapter({
    dependencies: {},
  });
}
