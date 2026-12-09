// InvoiceGuard Global Platform — Capability & Extension Registry
// Enables new connectors, legal/domain rule packs, process analyzers, financial engines,
// action adapters, and AI providers to register on the shared core without modifying orchestrators.

import { IMPLEMENTATION_STATUS } from './contracts.js';

export const CAPABILITY_CATEGORIES = Object.freeze({
  CONNECTORS: 'connectors',
  RULE_PACKS: 'rulePacks',
  PROCESS_ANALYZERS: 'processAnalyzers',
  VALUE_ENGINES: 'valueEngines',
  ACTION_ADAPTERS: 'actionAdapters',
  AI_PROVIDERS: 'aiProviders',
});

export class PlatformCapabilityRegistry {
  constructor() {
    this._stores = {
      [CAPABILITY_CATEGORIES.CONNECTORS]: new Map(),
      [CAPABILITY_CATEGORIES.RULE_PACKS]: new Map(),
      [CAPABILITY_CATEGORIES.PROCESS_ANALYZERS]: new Map(),
      [CAPABILITY_CATEGORIES.VALUE_ENGINES]: new Map(),
      [CAPABILITY_CATEGORIES.ACTION_ADAPTERS]: new Map(),
      [CAPABILITY_CATEGORIES.AI_PROVIDERS]: new Map(),
    };
  }

  register(category, descriptor) {
    if (!this._stores[category]) {
      throw new Error(`ERR_UNKNOWN_CAPABILITY_CATEGORY("${category}")`);
    }
    if (!descriptor || !descriptor.id || !descriptor.name) {
      throw new Error(`ERR_INVALID_CAPABILITY_DESCRIPTOR in ${category}`);
    }
    if (!Object.values(IMPLEMENTATION_STATUS).includes(descriptor.status)) {
      throw new Error(`ERR_INVALID_IMPLEMENTATION_STATUS("${descriptor.status}") for ${descriptor.id}`);
    }
    if (
      descriptor.status === IMPLEMENTATION_STATUS.IMPLEMENTED &&
      typeof descriptor.execute !== 'function' &&
      !descriptor.isDeclarativePack
    ) {
      throw new Error(`ERR_IMPLEMENTED_CAPABILITY_MISSING_EXECUTE("${descriptor.id}")`);
    }
    this._stores[category].set(descriptor.id, Object.freeze({ category, ...descriptor }));
    return this;
  }

  get(category, id) {
    return this._stores[category]?.get(id) ?? null;
  }

  list(category = null) {
    if (category) {
      return [...(this._stores[category]?.values() ?? [])].map(stripFn);
    }
    const all = {};
    for (const [cat, map] of Object.entries(this._stores)) {
      all[cat] = [...map.values()].map(stripFn);
    }
    return all;
  }

  getExecutable(category, filterFn = null) {
    const out = [];
    for (const item of this._stores[category]?.values() ?? []) {
      if (typeof item.execute === 'function' && (!filterFn || filterFn(item))) {
        out.push(item);
      }
    }
    return out;
  }
}

function stripFn(item) {
  const { execute: _ignored, ...rest } = item;
  return {
    ...rest,
    hasExecutableHook: typeof item.execute === 'function',
  };
}

export function createDefaultRegistry(dependencies = {}) {
  const registry = new PlatformCapabilityRegistry();

  // Connectors
  registry
    .register(CAPABILITY_CATEGORIES.CONNECTORS, {
      id: 'delimited-file-upload',
      name: 'Local CSV/TSV Auto-Profiler & Mapper',
      status: IMPLEMENTATION_STATUS.IMPLEMENTED,
      isDeclarativePack: true,
      supportedFormats: ['csv', 'tsv', 'txt'],
      supportedObjectTypes: [
        'SALES_ORDER',
        'DELIVERY',
        'INVOICE',
        'CREDIT_NOTE',
        'PAYMENT',
        'PURCHASE_ORDER',
        'GOODS_RECEIPT',
        'SUPPLIER_INVOICE',
        'CONTRACT',
      ],
      notes: 'Zero-egress in-browser/Node delimited parser with multilingual schema heuristics.',
    })
    .register(CAPABILITY_CATEGORIES.CONNECTORS, {
      id: 'ocel2-json-interchange',
      name: 'OCEL 2.0 JSON Graph Importer & Exporter',
      status: IMPLEMENTATION_STATUS.IMPLEMENTED,
      isDeclarativePack: true,
      supportedFormats: ['ocel2.json'],
      supportedObjectTypes: ['*'],
      notes: 'Lossless round-trip bridge with the open Object-Centric Event Log 2.0 schema.',
    })
    .register(CAPABILITY_CATEGORIES.CONNECTORS, {
      id: 'erp-rest-connector-contract',
      name: 'Read-Only ERP OAuth/REST Sync (Odoo, Holded, a3innuva, SAP, Exact)',
      status: IMPLEMENTATION_STATUS.DESIGNED_NOT_IMPLEMENTED,
      supportedObjectTypes: ['*'],
      contractSpec: {
        authModes: ['OAUTH2_READ_ONLY', 'API_TOKEN_VAULT'],
        incrementalWatermark: 'updatedAt',
        rateLimitBackoff: 'exponential-jitter',
      },
      notes: 'Adapter contract specified; external OAuth/REST clients deferred to post-foundation cycle.',
    })
    .register(CAPABILITY_CATEGORIES.CONNECTORS, {
      id: 'e-invoicing-fiscal-feeds',
      name: 'Structured E-Invoicing Ingest (ES VeriFactu/Crea y Crece, IT FatturaPA, PL KSeF FA(3))',
      status: IMPLEMENTATION_STATUS.DESIGNED_NOT_IMPLEMENTED,
      supportedFormats: ['xml', 'json'],
      supportedObjectTypes: ['INVOICE', 'SUPPLIER_INVOICE', 'CREDIT_NOTE'],
      notes: 'Existing repo has PL FA(3) builder & IT FatturaPA sample XSD check only; ingestion adapter deferred.',
    });

  // Process Analyzers
  registry
    .register(CAPABILITY_CATEGORIES.PROCESS_ANALYZERS, {
      id: 'oc-dfg-discovery',
      name: 'Object-Centric Directly-Follows Graph & Multi-Object Synchronization',
      status: IMPLEMENTATION_STATUS.IMPLEMENTED,
      execute: dependencies.discoverObjectCentricProcess,
      isDeclarativePack: !dependencies.discoverObjectCentricProcess,
      supportedObjectTypes: ['*'],
    })
    .register(CAPABILITY_CATEGORIES.PROCESS_ANALYZERS, {
      id: 'variants-bottlenecks-root-cause',
      name: 'Variant Clustering, Wait-Time Bottlenecks, Rework & Dimensional Root-Cause Lift',
      status: IMPLEMENTATION_STATUS.IMPLEMENTED,
      execute: dependencies.analyzeVariantsAndBottlenecks,
      isDeclarativePack: !dependencies.analyzeVariantsAndBottlenecks,
      supportedObjectTypes: ['*'],
    })
    .register(CAPABILITY_CATEGORIES.PROCESS_ANALYZERS, {
      id: 'declarative-conformance-whatif',
      name: 'Declarative Policy Conformance & Bottleneck What-If Simulator',
      status: IMPLEMENTATION_STATUS.IMPLEMENTED,
      execute: dependencies.checkDeclarativeConformance,
      isDeclarativePack: !dependencies.checkDeclarativeConformance,
      supportedObjectTypes: ['INVOICE', 'SUPPLIER_INVOICE', 'PURCHASE_ORDER', 'SALES_ORDER'],
    })
    .register(CAPABILITY_CATEGORIES.PROCESS_ANALYZERS, {
      id: 'inductive-miner-petri-alignment',
      name: 'Inductive Process Tree Discovery & Optimal Petri-Net Conformance Alignment',
      status: IMPLEMENTATION_STATUS.DESIGNED_NOT_IMPLEMENTED,
      supportedObjectTypes: ['*'],
      contractSpec: { input: 'ObjectCentricGraph', output: 'PetriNetModelWithAlignmentDeviations' },
    });

  // Financial Value Engines
  if (Array.isArray(dependencies.valueEngines)) {
    for (const engine of dependencies.valueEngines) {
      registry.register(CAPABILITY_CATEGORIES.VALUE_ENGINES, engine);
    }
  }
  registry
    .register(CAPABILITY_CATEGORIES.VALUE_ENGINES, {
      id: 'es-art80-bad-debt-vat-recovery',
      name: 'Spain AEAT Bad-Debt VAT Recovery (Ley 37/1992 Art. 80.Cuatro LIVA)',
      status: IMPLEMENTATION_STATUS.DESIGNED_NOT_IMPLEMENTED,
      jurisdiction: 'ES',
      priorityOrder: 'SECOND_AFTER_LEY_3_2004',
      supportedObjectTypes: ['INVOICE', 'CREDIT_NOTE', 'PAYMENT'],
      notes: 'Explicitly separated from Phase 1 Ley 3/2004; requires legal lock & Modelo 952/303 workflow.',
    })
    .register(CAPABILITY_CATEGORIES.VALUE_ENGINES, {
      id: 'contract-sla-indexation-engine',
      name: 'Contract SLA Credits, Indexation & Volume Rebate Recovery',
      status: IMPLEMENTATION_STATUS.DESIGNED_NOT_IMPLEMENTED,
      supportedObjectTypes: ['CONTRACT', 'INVOICE', 'DELIVERY'],
    });

  // Action Adapters
  registry
    .register(CAPABILITY_CATEGORIES.ACTION_ADAPTERS, {
      id: 'human-approved-claim-and-hold-actions',
      name: 'Human-Gated Action Center (Payment Holds, Supplier Disputes, Claim Dossiers, Process Fixes)',
      status: IMPLEMENTATION_STATUS.IMPLEMENTED,
      isDeclarativePack: true,
      supportedObjectTypes: ['*'],
    })
    .register(CAPABILITY_CATEGORIES.ACTION_ADAPTERS, {
      id: 'erp-webhook-payment-block',
      name: 'Live ERP Payment Block / Invoice Hold Webhook Adapter',
      status: IMPLEMENTATION_STATUS.DESIGNED_NOT_IMPLEMENTED,
      supportedObjectTypes: ['SUPPLIER_INVOICE'],
      notes: 'Requires explicit approval policy, idempotency token, and dry-run rollback plan.',
    });

  // AI Providers
  registry
    .register(CAPABILITY_CATEGORIES.AI_PROVIDERS, {
      id: 'local-deterministic-copilot',
      name: 'Local Grounded Copilot (Deterministic NLP Query & Citation Synthesizer, Zero External Egress)',
      status: IMPLEMENTATION_STATUS.IMPLEMENTED,
      execute: dependencies.askGroundedCopilot,
      isDeclarativePack: !dependencies.askGroundedCopilot,
      supportedObjectTypes: ['*'],
    })
    .register(CAPABILITY_CATEGORIES.AI_PROVIDERS, {
      id: 'external-llm-provider-adapter',
      name: 'Opt-In External LLM Narrative & Contract Clause Extraction Adapter',
      status: IMPLEMENTATION_STATUS.DESIGNED_NOT_IMPLEMENTED,
      supportedObjectTypes: ['CONTRACT', 'INVOICE'],
      notes: 'Blocked by default (EXTERNAL_AI_DISABLED_BY_DEFAULT); never executes financial math.',
    });

  return registry;
}
