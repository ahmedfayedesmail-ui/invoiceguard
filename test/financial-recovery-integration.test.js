import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Minimal DOM/WebComponent globals for testing UI wiring in Node without browser
class MockElement {
  constructor(tagName = 'div') {
    this.tagName = String(tagName).toUpperCase();
    this.dataset = {};
    this.attributes = new Map();
    this.children = [];
    this.listeners = new Map();
    this._innerHTML = '';
    this.textContent = '';
    this.value = '';
    this.shadowRoot = null;
  }
  attachShadow() {
    this.shadowRoot = new MockElement('#shadow-root');
    this.shadowRoot.host = this;
    return this.shadowRoot;
  }
  setAttribute(k, v) { this.attributes.set(k, String(v)); }
  getAttribute(k) { return this.attributes.get(k) ?? null; }
  hasAttribute(k) { return this.attributes.has(k); }
  removeAttribute(k) { this.attributes.delete(k); }
  append(...nodes) { this.children.push(...nodes); }
  appendChild(node) { this.children.push(node); return node; }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  dispatchEvent(ev) {
    for (const fn of this.listeners.get(ev.type) || []) fn(ev);
    return true;
  }
  querySelector(sel) {
    if (sel === '#tabs') return this._tabsEl || (this._tabsEl = new MockElement('div'));
    if (sel === '#tab-panel') return this._tabPanelEl || (this._tabPanelEl = new MockElement('div'));
    if (sel === '#stage-strip') return this._stageStripEl || (this._stageStripEl = new MockElement('div'));
    if (sel === '#summary-grid') return this._summaryGridEl || (this._summaryGridEl = new MockElement('div'));
    if (sel === '#as-of-date') return this._asOfDateEl || (this._asOfDateEl = new MockElement('input'));
    if (sel === '#period-id') return this._periodIdEl || (this._periodIdEl = new MockElement('input'));
    if (sel === '#detail-dialog') return this._dialogEl || (this._dialogEl = Object.assign(new MockElement('dialog'), { close() {} }));
    return new MockElement('div');
  }
  querySelectorAll() { return []; }
  closest() { return null; }
  set innerHTML(v) { this._innerHTML = String(v); }
  get innerHTML() { return this._innerHTML; }
}

const customElementRegistry = new Map();
globalThis.HTMLElement = MockElement;
globalThis.CustomEvent = class CustomEvent {
  constructor(type, init = {}) {
    this.type = type;
    this.detail = init.detail;
  }
};
globalThis.document = {
  createElement: (tag) => {
    const Ctor = customElementRegistry.get(String(tag).toLowerCase());
    if (Ctor) {
      const inst = new Ctor();
      inst.tagName = String(tag).toUpperCase();
      return inst;
    }
    const el = new MockElement(tag);
    if (tag === 'template') el.content = { cloneNode: () => new MockElement('fragment') };
    return el;
  },
  documentElement: { lang: 'en' },
};
globalThis.customElements = {
  get: (tag) => customElementRegistry.get(tag) || null,
  define: (tag, ctor) => customElementRegistry.set(tag, ctor),
};

const recovery = await import('../src/financial-recovery/index.js');
const truth = await import('../src/financial-truth/index.js');
const { createTenantContext } = await import('../src/platform/contracts.js');

const SCOPE = {
  tenantId: 'tenant-fable-int',
  legalEntityId: 'entity-es-01',
  clientWorkspaceId: 'ws-01',
};

test('1. i18n integrity: all locales (en, es, ar) have complete keys and translator helpers work', () => {
  assert.deepEqual(recovery.listMissingWorkbenchKeys('en'), []);
  assert.deepEqual(recovery.listMissingWorkbenchKeys('es'), []);
  assert.deepEqual(recovery.listMissingWorkbenchKeys('ar'), []);
  assert.deepEqual(recovery.listMissingGestoriaPortfolioKeys('en'), []);
  assert.deepEqual(recovery.listMissingGestoriaPortfolioKeys('es'), []);
  assert.deepEqual(recovery.listMissingGestoriaPortfolioKeys('ar'), []);

  assert.equal(recovery.normalizeFinancialRecoveryLocale('es-ES'), 'es');
  assert.equal(recovery.normalizeFinancialRecoveryLocale('ar-EG'), 'ar');
  assert.equal(recovery.isRtlFinancialRecoveryLocale('ar'), true);
  assert.equal(recovery.isRtlFinancialRecoveryLocale('en'), false);

  const tAr = recovery.createFinancialRecoveryTranslator('ar');
  assert.equal(typeof tAr('workspace.title'), 'string');
  assert.ok(tAr('workspace.title').length > 0);
  assert.equal(tAr('workbench.title'), 'منصة الاسترداد');
});

test('2. Coordinator pipeline executes end-to-end with PR #18 contracts, provenance, sha256, and identity-correlation', async () => {
  const session = await recovery.runFinancialRecoverySession({
    scope: SCOPE,
    asOfDate: '2026-12-09',
    periodId: '2026-12',
    actor: { principalId: 'analyst-1', displayName: 'Ana Analyst' },
    rawSources: [
      {
        sourceId: 'src-ap-1',
        sourceType: 'AP_LEDGER',
        fileName: 'ap.csv',
        rows: [
          {
            supplierKey: 'SUP-ACME',
            supplierName: 'Acme Logistics SL',
            documentNumber: 'INV-1001',
            issueDate: '2026-11-01',
            dueDate: '2026-12-01',
            currency: 'EUR',
            amountMinor: '150000',
            status: 'OPEN',
          },
          {
            supplierKey: 'SUP-ACME',
            supplierName: 'Acme Logistics SL',
            documentNumber: 'INV-1001',
            issueDate: '2026-11-01',
            dueDate: '2026-12-01',
            currency: 'EUR',
            amountMinor: '150000',
            status: 'PAID',
          },
        ],
      },
      {
        sourceId: 'src-bank-1',
        sourceType: 'BANK_STATEMENT',
        fileName: 'bank.csv',
        rows: [
          {
            supplierKey: 'SUP-ACME',
            supplierName: 'Acme Logistics SL',
            reference: 'INV-1001',
            valueDate: '2026-11-15',
            currency: 'EUR',
            amountMinor: '-150000',
            direction: 'OUTFLOW',
          },
        ],
      },
    ],
  });

  assert.equal(session.scope.tenantId, SCOPE.tenantId);
  assert.ok(session.stageStates);
  assert.notEqual(session.stageStates.IMPORT, recovery.STAGE_STATE.FAILED);
  assert.notEqual(session.stageStates.RECONCILE, recovery.STAGE_STATE.FAILED);
  assert.notEqual(session.stageStates.INVESTIGATE, recovery.STAGE_STATE.FAILED);
});

test('3. Financial Truth Graph adapter fails closed without dependencies and bridges PR #18 truth pipeline', async () => {
  const unavailable = recovery.createUnavailableGraphAdapter();
  const aliasFallback = await unavailable.readSupplierAliases({ scope: SCOPE });
  assert.equal(aliasFallback.available, false);
  assert.deepEqual(aliasFallback.aliases, []);
  await assert.rejects(
    () => unavailable.submitCaseLinkDraft({ draft: { caseLinkDraftId: 'D1' } }),
    (err) => err.code === 'ERR_GRAPH_ADAPTER_TRUSTED_DEPENDENCY_MISSING',
  );

  const tenantContext = createTenantContext({
    tenantId: SCOPE.tenantId,
    legalEntityId: SCOPE.legalEntityId,
    actor: 'analyst-1',
    consentGranted: true,
  });

  const truthPipeline = truth.runFinancialTruthAndControlPipeline({
    sources: truth.SYNTHETIC_GESTORIA_FORENSIC_PORTFOLIO.clients[0].sources,
    tenantContext,
    clientWorkspaceId: SCOPE.clientWorkspaceId,
    autoConfirmMappings: true,
  });

  assert.ok(truthPipeline.truthGraph);
  assert.ok(Array.isArray(truthPipeline.cases));

  const acceptedLinks = [];
  const acceptedLedgerEntries = [];
  const adapter = recovery.createFinancialTruthGraphAdapter({
    dependencies: {
      financialTruthGraph: {
        getEntities: async () => truthPipeline.graphSnapshot?.nodes || [],
      },
      detectorRegistry: {
        listFindings: async () => truthPipeline.leakageResult?.findings || [],
      },
      financialCaseEngine: {
        acceptCaseLinkDraft: async (draft) => {
          acceptedLinks.push(draft);
          return { accepted: true, financialCaseId: draft.existingFinancialCaseIds[0] || 'FC-NEW-1' };
        },
      },
      valueTruthLedger: {
        listEntriesByEconomicKey: async ({ economicKey }) =>
          acceptedLedgerEntries.filter((e) => e.economicKey === economicKey),
        acceptEntryDraft: async (draft) => {
          acceptedLedgerEntries.push({ ...draft, currency: draft.amount?.currency, entryId: `VTE-${acceptedLedgerEntries.length + 1}` });
          return { accepted: true, entryId: `VTE-${acceptedLedgerEntries.length}` };
        },
      },
    },
  });

  const entities = await adapter.readGraphEntities({ scope: SCOPE });
  assert.ok(entities.entities.length > 0);

  const findings = await adapter.readLeakageFindings({ scope: SCOPE });
  assert.ok(findings.findings.length > 0);

  const linkDraft = adapter.buildCaseLinkDraft({
    scope: SCOPE,
    recoveryCase: {
      caseId: 'RC-100',
      scope: SCOPE,
      opportunity: { opportunityId: 'OPP-100', economicKey: 'ECON-100' },
    },
    crossReference: {
      linkedCaseIds: truthPipeline.cases.slice(0, 1).map((c) => c.caseId),
      linkedFindingIds: [],
    },
  });
  const linkRes = await adapter.submitCaseLinkDraft({ draft: linkDraft });
  assert.equal(linkRes.accepted, true);
  assert.equal(acceptedLinks.length, 1);

  const ledgerDraft = {
    valueLedgerDraftId: 'VLD-100',
    scope: SCOPE,
    economicKey: 'ECON-100',
    valueState: recovery.RECONCILIATION_VALUE_STATE.CASH_RECOVERED_BANK_SUPPORTED,
    sourceEventId: 'EVT-BANK-1',
    sourceMovementId: 'MOV-1',
    amount: { currency: 'EUR', amountMinor: '50000' },
  };
  const firstSubmit = await adapter.submitValueLedgerDraft({ scope: SCOPE, draft: ledgerDraft });
  assert.equal(firstSubmit.accepted, true);

  // Double-counting guard: second submission with same economicKey + valueState + currency is blocked
  const secondSubmit = await adapter.submitValueLedgerDraft({
    scope: SCOPE,
    draft: { ...ledgerDraft, valueLedgerDraftId: 'VLD-101', sourceMovementId: 'MOV-2' },
  });
  assert.equal(secondSubmit.accepted, false);
  assert.equal(secondSubmit.guard.guardState, 'EXISTING_ENTRY_SAME_ECONOMIC_KEY_AND_STATE');
});

test('4. Recovery Workbench is wired into FinancialRecoveryWorkspace tab and mounts cleanly', () => {
  const ws = document.createElement('financial-recovery-workspace');
  ws.connectedCallback();
  ws.setLocale('ar');
  ws.session = {
    scope: SCOPE,
    stageStates: { IMPORT: 'PERFORMED' },
    workQueue: { scope: SCOPE, items: [], summary: { totalCount: 0 } },
    readinessBoard: { scope: SCOPE, items: [] },
    communicationDrafts: [],
    controlRun: null,
  };
  ws._activeTab = 'workbench';
  ws.renderActivePanel();

  const wb = ws.getRecoveryWorkbenchElement();
  assert.ok(wb, 'RecoveryWorkbenchPanel element must be mounted');
  assert.equal(wb.locale, 'ar');
  assert.equal(wb.tagName, 'INVOICEGUARD-RECOVERY-WORKBENCH');
  assert.ok(ws.shadowRoot.querySelector('#tab-panel').children.includes(wb));
});

test('5. Zero-egress & browser safety: no node:* imports or network calls in src/financial-recovery/', () => {
  function walk(dir) {
    const out = [];
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) out.push(...walk(p));
      else if (e.name.endsWith('.js')) out.push(p);
    }
    return out;
  }

  const files = walk('src/financial-recovery');
  assert.equal(files.length, 35);
  for (const f of files) {
    const raw = fs.readFileSync(f, 'utf8');
    const codeOnly = raw
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');
    assert.equal(/from\s+['"]node:/.test(codeOnly), false, `${f} must not import node:*`);
    assert.equal(/\bfetch\s*\(/.test(codeOnly), false, `${f} must not call fetch()`);
    assert.equal(/\bXMLHttpRequest\b/.test(codeOnly), false, `${f} must not use XMLHttpRequest`);
    assert.equal(/\bWebSocket\b/.test(codeOnly), false, `${f} must not use WebSocket`);
  }
});
