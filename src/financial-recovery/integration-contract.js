// InvoiceGuard Financial Recovery & Working-Capital Intelligence
// Explicit, documented integration contract for the PR #18 Financial Truth
// Graph, detector registry, Financial Case Engine, Value Truth Ledger,
// ActionCenter and evidence registry.
//
// WHY THIS FILE EXISTS
// The PR #18 modules were NOT inspected or executed in this environment. Rather
// than silently assuming method names and return shapes, this file declares the
// exact interface each dependency must satisfy, validates an injected candidate
// against that declaration at composition time, and produces a machine-readable
// capability report plus a human-readable list of unresolved assumptions.
//
// Nothing here calls a payment system, mutates an ERP or sends data. It only
// describes and verifies the shape of injected trusted dependencies and fails
// closed (reports the capability as unavailable) when a method is missing.

import { optionalText } from './contracts.js';

export const INTEGRATION_DEPENDENCY = Object.freeze({
  IDENTITY_RESOLVER: 'identityResolver',
  DETECTOR_REGISTRY: 'detectorRegistry',
  FINANCIAL_TRUTH_GRAPH: 'financialTruthGraph',
  EVIDENCE_REGISTRY: 'evidenceRegistry',
  FINANCIAL_CASE_ENGINE: 'financialCaseEngine',
  VALUE_TRUTH_LEDGER: 'valueTruthLedger',
  ACTION_CENTER: 'actionCenter',
  EVENT_SOURCE: 'eventSource',
});

// The authoritative interface specification. Each method entry documents the
// expected call signature and return shape as prose so Neon can confirm the
// real PR #18 exports match, adapt them, or inject an adapter.
export const PR18_INTERFACE_SPEC = Object.freeze({
  [INTEGRATION_DEPENDENCY.IDENTITY_RESOLVER]: Object.freeze({
    description:
      'Resolves supplier aliases/entities within one scope for grouping only.',
    methods: Object.freeze({
      listSupplierAliases: Object.freeze({
        required: true,
        signature:
          '({ scope }) => Promise<{ aliases: Array<{ canonicalSupplierKey: string, aliasKeys: string[], confidence?: number, source?: string }> }>',
        notes:
          'Used solely to group discrepancies and indicators. Never used for payment, bank or value realization authority.',
      }),
    }),
  }),
  [INTEGRATION_DEPENDENCY.DETECTOR_REGISTRY]: Object.freeze({
    description:
      'Exposes existing leakage findings so recovery opportunities can be deduplicated against detector output.',
    methods: Object.freeze({
      listFindings: Object.freeze({
        required: true,
        signature:
          '({ scope, supplierKey?, economicKeys? }) => Promise<{ findings: Array<{ findingId: string, economicKey?: string, currency?: string, amount?: { amountMinor: string, currency: string }, valueState?: string, caseId?: string, status?: string, evidence?: object[] }> }>',
        notes:
          'Read-only. Shared economic keys are linked, never re-counted in new value totals.',
      }),
    }),
  }),
  [INTEGRATION_DEPENDENCY.FINANCIAL_TRUTH_GRAPH]: Object.freeze({
    description:
      'Provides graph entities/edges for evidence enrichment within one scope.',
    methods: Object.freeze({
      getEntities: Object.freeze({
        required: false,
        signature:
          '({ scope, entityIds }) => Promise<{ entities: Array<{ entityId: string, scope?: object, type?: string }> }>',
        notes:
          'Optional enrichment. Absence lowers enrichment only, never blocks reconciliation.',
      }),
    }),
  }),
  [INTEGRATION_DEPENDENCY.EVIDENCE_REGISTRY]: Object.freeze({
    description:
      'Confirms that evidence content hashes are registered. Proves integrity, not authenticity.',
    methods: Object.freeze({
      getEntries: Object.freeze({
        required: false,
        signature:
          '({ scope, evidenceIds }) => Promise<{ entries: Array<{ evidenceId: string, sourceSha256?: string, sourceId?: string }> }>',
        notes:
          'Hash presence proves content integrity only. Source authenticity is never asserted.',
      }),
    }),
  }),
  [INTEGRATION_DEPENDENCY.FINANCIAL_CASE_ENGINE]: Object.freeze({
    description:
      'Accepts recovery case link drafts so recovery cases attach to existing financial cases.',
    methods: Object.freeze({
      acceptCaseLinkDraft: Object.freeze({
        required: false,
        signature:
          '(draft) => Promise<{ accepted: boolean, financialCaseId?: string, rejectionReason?: string }>',
        notes:
          'Write-side is draft-then-accept. This module never persists the case itself.',
      }),
    }),
  }),
  [INTEGRATION_DEPENDENCY.VALUE_TRUTH_LEDGER]: Object.freeze({
    description:
      'Holds the five separated value buckets. Accepts entry drafts and answers economic-key lookups to prevent double counting.',
    methods: Object.freeze({
      listEntriesByEconomicKey: Object.freeze({
        required: false,
        signature:
          '({ scope, economicKey }) => Promise<{ entries: Array<{ entryId: string, valueState: string, currency: string, sourceMovementId?: string, reversedByEntryId?: string }> }>',
        notes:
          'Required before submitting a ledger entry draft; absence forces fail-closed (no submission).',
      }),
      acceptEntryDraft: Object.freeze({
        required: false,
        signature:
          '(draft) => Promise<{ accepted: boolean, entryId?: string, rejectionReason?: string }>',
        notes:
          'Protected states (supplier accepted, cash recovered, payment prevented) require a source event id on the draft.',
      }),
    }),
  }),
  [INTEGRATION_DEPENDENCY.ACTION_CENTER]: Object.freeze({
    description:
      'Accepts human-governed task drafts. Never auto-executes a financial action.',
    methods: Object.freeze({
      acceptItemDraft: Object.freeze({
        required: false,
        signature:
          '(draft) => Promise<{ accepted: boolean, itemId?: string, rejectionReason?: string }>',
        notes:
          'Drafts are tasks for humans. No payment block, ERP mutation or transfer is implied.',
      }),
    }),
  }),
  [INTEGRATION_DEPENDENCY.EVENT_SOURCE]: Object.freeze({
    description:
      'OPTIONAL real event source for arriving imports/evidence. Only when present may the control engine describe itself as event-driven; otherwise it is explicitly run-on-demand.',
    methods: Object.freeze({
      subscribe: Object.freeze({
        required: false,
        signature:
          '({ scope }, listener: (event) => void) => () => void',
        notes:
          'Absence means NO real-time monitoring. The engine must not claim continuous monitoring without this.',
      }),
    }),
  }),
});

function isFunction(value) {
  return typeof value === 'function';
}

function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) {
    return value;
  }

  for (const child of Object.values(value)) {
    deepFreeze(child);
  }

  return Object.freeze(value);
}

const REJECTED_AUTHORITY_KEYS = new Set([
  'trusted',
  'isTrusted',
  'authority',
  'bypassVerification',
  'allowUnsafe',
  'forceAccept',
]);

function fail(code, detail = '') {
  const error = new Error(detail ? `${code}: ${detail}` : code);
  error.code = code;
  throw error;
}

// Validates an injected dependency bundle against PR18_INTERFACE_SPEC. Returns a
// report; it does NOT throw for missing optional methods (those degrade to
// unavailable). It DOES throw if a caller tries to smuggle a trust/authority
// override flag into the dependency bundle.
export function validateIntegrationDependencies(dependencies = {}) {
  if (!dependencies || typeof dependencies !== 'object') {
    fail('ERR_INTEGRATION_DEPENDENCIES_INVALID');
  }

  for (const key of Object.keys(dependencies)) {
    if (REJECTED_AUTHORITY_KEYS.has(key)) {
      fail('ERR_INTEGRATION_CALLER_AUTHORITY_FLAG_REJECTED', key);
    }
  }

  const perDependency = {};
  const unresolvedAssumptions = [];
  let requiredMissing = 0;

  for (const [dependencyName, spec] of Object.entries(PR18_INTERFACE_SPEC)) {
    const dependency = dependencies[dependencyName] || null;
    const methodReport = {};

    for (const [methodName, methodSpec] of Object.entries(spec.methods)) {
      const present = Boolean(dependency) && isFunction(dependency[methodName]);

      methodReport[methodName] = deepFreeze({
        present,
        required: methodSpec.required === true,
        signature: methodSpec.signature,
        notes: methodSpec.notes,
      });

      if (!present) {
        if (methodSpec.required) {
          requiredMissing += 1;
        }

        unresolvedAssumptions.push(
          `${dependencyName}.${methodName} is ${methodSpec.required ? 'REQUIRED' : 'optional'} but was not provided; expected ${methodSpec.signature}. ${methodSpec.notes}`,
        );
      }
    }

    perDependency[dependencyName] = deepFreeze({
      description: spec.description,
      injected: Boolean(dependency),
      methods: deepFreeze(methodReport),
    });
  }

  return deepFreeze({
    validatedAt: null,
    dependencies: deepFreeze(perDependency),
    requiredMethodsMissing: requiredMissing,
    allRequiredPresent: requiredMissing === 0,
    unresolvedAssumptions: Object.freeze(unresolvedAssumptions),
    eventSourceAvailable: Boolean(
      dependencies[INTEGRATION_DEPENDENCY.EVENT_SOURCE] &&
        isFunction(
          dependencies[INTEGRATION_DEPENDENCY.EVENT_SOURCE].subscribe,
        ),
    ),
    integrityNotice:
      'Evidence registry presence proves content integrity only, never source authenticity.',
    authorityNotice:
      'No caller-provided value grants trust. Server-side composition remains authoritative.',
  });
}

// Produces a stable, human-readable list of unresolved integration assumptions
// for the Neon verification stage.
export function describeUnresolvedIntegrationAssumptions(dependencies = {}) {
  const report = validateIntegrationDependencies(dependencies);

  return Object.freeze({
    allRequiredPresent: report.allRequiredPresent,
    eventSourceAvailable: report.eventSourceAvailable,
    assumptions: report.unresolvedAssumptions,
    guidance: Object.freeze([
      'Confirm each required method name and return shape against the real PR #18 exports.',
      'If a name differs, inject a thin adapter that conforms to PR18_INTERFACE_SPEC rather than editing this module.',
      'Without eventSource.subscribe, the continuous control engine must be run on demand and must not claim real-time monitoring.',
      'Value ledger submission is fail-closed: without listEntriesByEconomicKey, no entry draft is submitted.',
    ]),
  });
}

export function requireIntegrationMethod(dependencies, dependencyName, methodName) {
  const dependency = dependencies?.[dependencyName];

  if (!dependency || !isFunction(dependency[methodName])) {
    fail(
      'ERR_INTEGRATION_METHOD_UNAVAILABLE',
      `${dependencyName}.${methodName}`,
    );
  }

  return dependency[methodName].bind(dependency);
}
