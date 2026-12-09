// InvoiceGuard Financial Recovery & Working-Capital Intelligence
// Recovery Workbench UI panel (zero-egress, local-first).
//
// WHAT THIS PANEL SHOWS
//   1. Priorities      - the prioritized recovery work queue with its factors.
//   2. Evidence        - the evidence-readiness board: what is claim-ready, what
//                        is missing, which supplied deadlines are urgent.
//   3. Communications  - supplier communication DRAFTS, previewed in full, with
//                        an explicit human-review gate before copy/download.
//   4. Control digest  - the latest continuous-control run, its deltas and
//                        recurring patterns.
//
// HARD UI RULES
// - No network. This file contains no fetch, XMLHttpRequest, WebSocket, beacon,
//   image pixel, dynamic import of a remote URL or form submission. Export is a
//   local Blob download only.
// - No sending. The panel can copy or download a draft and can ask the host to
//   RECORD that a human sent it manually. It never transmits anything.
// - No innerHTML with record data. Every value is written with textContent, so
//   imported supplier text cannot inject markup.
// - Fail closed on scope. If any supplied record belongs to a different tenant,
//   client or legal entity, the panel renders an isolation error and shows no
//   financial data.
// - No invented status. Integration health and monitoring mode are rendered
//   exactly as reported by the engines, including "unverified" and
//   "run on demand, no real-time monitoring".

import { assertScopeIsolation, normalizeScope } from '../contracts.js';
import { formatExactMoney } from '../supplier-communication-templates.js';
import {
  isRtlWorkbenchLocale,
  normalizeWorkbenchLocale,
  translateWorkbench,
} from '../i18n/recovery-workbench-keys.js';

export const RECOVERY_WORKBENCH_TAG = 'invoiceguard-recovery-workbench';

export const RECOVERY_WORKBENCH_VIEW = Object.freeze({
  PRIORITIES: 'PRIORITIES',
  EVIDENCE: 'EVIDENCE',
  COMMUNICATIONS: 'COMMUNICATIONS',
  CONTROL_DIGEST: 'CONTROL_DIGEST',
});

export const RECOVERY_WORKBENCH_EVENT = Object.freeze({
  VIEW_CHANGED: 'recovery-workbench:view-changed',
  LOCALE_CHANGED: 'recovery-workbench:locale-changed',
  REFRESH_REQUESTED: 'recovery-workbench:refresh-requested',
  DRAFT_REQUESTED: 'recovery-workbench:draft-requested',
  DRAFT_REVIEW_CONFIRMED: 'recovery-workbench:draft-review-confirmed',
  DRAFT_EXPORTED_LOCALLY: 'recovery-workbench:draft-exported-locally',
  MANUAL_SEND_RECORD_REQUESTED: 'recovery-workbench:manual-send-record-requested',
  CONTROL_REVIEW_REQUESTED: 'recovery-workbench:control-review-requested',
  EVIDENCE_REQUEST_RAISED: 'recovery-workbench:evidence-request-raised',
  WORK_ITEM_SELECTED: 'recovery-workbench:work-item-selected',
});

const BAND_TONE = Object.freeze({
  DO_FIRST: 'tone-critical',
  DO_NEXT: 'tone-high',
  EVIDENCE_FIRST: 'tone-medium',
  WATCH: 'tone-low',
});

const READINESS_TONE = Object.freeze({
  CLAIM_READY: 'tone-ok',
  NEARLY_READY: 'tone-high',
  NEEDS_EVIDENCE: 'tone-medium',
  INSUFFICIENT: 'tone-critical',
});

const DEADLINE_TONE = Object.freeze({
  LAPSED: 'tone-critical',
  URGENT: 'tone-critical',
  APPROACHING: 'tone-high',
  COMFORTABLE: 'tone-ok',
  UNKNOWN: 'tone-low',
});

const SEVERITY_TONE = Object.freeze({
  CRITICAL: 'tone-critical',
  HIGH: 'tone-high',
  MEDIUM: 'tone-medium',
  LOW: 'tone-low',
  INFORMATIONAL: 'tone-low',
});

const ASSERTION_TONE = Object.freeze({
  CONFIRMED_FACT_OUR_RECORDS: 'tone-ok',
  UNRESOLVED_DISCREPANCY: 'tone-high',
  REQUESTED_CLARIFICATION: 'tone-medium',
});

const STYLES = `
  :host {
    display: block;
    font-family: inherit;
    color: var(--ig-fg, #1b2330);
    background: var(--ig-bg, #ffffff);
    --ig-border: var(--ig-border-color, #d9e0ea);
    --ig-muted: var(--ig-muted-color, #5b6878);
    --ig-critical: #b3261e;
    --ig-high: #a1540b;
    --ig-medium: #6b5a12;
    --ig-ok: #1c6b45;
    --ig-low: #44536a;
  }
  * { box-sizing: border-box; }
  .root { display: flex; flex-direction: column; gap: 12px; padding: 12px; }
  .row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .spacer { flex: 1 1 auto; }
  h2 { font-size: 1.05rem; margin: 0; }
  h3 { font-size: 0.95rem; margin: 12px 0 4px; }
  h4 { font-size: 0.85rem; margin: 8px 0 4px; color: var(--ig-muted); }
  p { margin: 4px 0; }
  .muted { color: var(--ig-muted); font-size: 0.82rem; }
  .banner {
    border: 1px solid var(--ig-border);
    border-inline-start-width: 4px;
    border-radius: 6px;
    padding: 8px 10px;
    font-size: 0.82rem;
    background: #f7f9fc;
  }
  .banner.warn { border-inline-start-color: var(--ig-high); }
  .banner.error { border-inline-start-color: var(--ig-critical); }
  .banner.info { border-inline-start-color: var(--ig-low); }
  .banner.ok { border-inline-start-color: var(--ig-ok); }
  .banner ul { margin: 6px 0 0; padding-inline-start: 18px; }
  nav[role="tablist"] { display: flex; flex-wrap: wrap; gap: 4px; border-bottom: 1px solid var(--ig-border); }
  button {
    font: inherit;
    cursor: pointer;
    border: 1px solid var(--ig-border);
    background: #fff;
    border-radius: 6px;
    padding: 5px 10px;
  }
  button[disabled] { cursor: not-allowed; opacity: 0.55; }
  button[role="tab"] { border: none; border-bottom: 2px solid transparent; border-radius: 0; padding: 7px 12px; }
  button[role="tab"][aria-selected="true"] { border-bottom-color: currentColor; font-weight: 600; }
  table { width: 100%; border-collapse: collapse; font-size: 0.82rem; }
  caption { text-align: start; font-size: 0.8rem; color: var(--ig-muted); padding-bottom: 4px; }
  th, td { border-bottom: 1px solid var(--ig-border); padding: 6px 8px; text-align: start; vertical-align: top; }
  th { font-weight: 600; background: #f7f9fc; position: sticky; top: 0; }
  td.num { text-align: end; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .chip {
    display: inline-block;
    border: 1px solid currentColor;
    border-radius: 999px;
    padding: 1px 8px;
    font-size: 0.72rem;
    white-space: nowrap;
  }
  .tone-critical { color: var(--ig-critical); }
  .tone-high { color: var(--ig-high); }
  .tone-medium { color: var(--ig-medium); }
  .tone-ok { color: var(--ig-ok); }
  .tone-low { color: var(--ig-low); }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 8px; }
  .card { border: 1px solid var(--ig-border); border-radius: 8px; padding: 10px; }
  .card .value { font-size: 1.15rem; font-variant-numeric: tabular-nums; }
  .split { display: grid; grid-template-columns: minmax(200px, 1fr) minmax(280px, 2fr); gap: 12px; }
  @media (max-width: 760px) { .split { grid-template-columns: 1fr; } }
  ul.list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
  ul.list li { border: 1px solid var(--ig-border); border-radius: 6px; padding: 6px 8px; font-size: 0.82rem; }
  ul.list li button { width: 100%; text-align: start; border: none; padding: 0; background: none; }
  ul.list li[aria-current="true"] { border-color: currentColor; font-weight: 600; }
  pre.draft {
    white-space: pre-wrap;
    word-break: break-word;
    background: #f7f9fc;
    border: 1px solid var(--ig-border);
    border-radius: 6px;
    padding: 10px;
    font-size: 0.8rem;
    max-height: 420px;
    overflow: auto;
  }
  label.review { display: flex; gap: 8px; align-items: flex-start; font-size: 0.82rem; }
  .empty { padding: 14px; text-align: center; color: var(--ig-muted); font-size: 0.85rem; }
  details > summary { cursor: pointer; font-size: 0.8rem; color: var(--ig-muted); }
`;

function element(tag, properties = {}, children = []) {
  const node = document.createElement(tag);

  for (const [key, value] of Object.entries(properties)) {
    if (value === null || value === undefined) continue;

    if (key === 'class') {
      node.className = String(value);
    } else if (key === 'text') {
      node.textContent = String(value);
    } else if (key === 'dataset') {
      for (const [dataKey, dataValue] of Object.entries(value)) {
        if (dataValue === null || dataValue === undefined) continue;
        node.dataset[dataKey] = String(dataValue);
      }
    } else if (key.startsWith('aria') || key === 'role' || key === 'dir' || key === 'lang') {
      node.setAttribute(
        key === 'role' || key === 'dir' || key === 'lang'
          ? key
          : key.replace(/^aria([A-Z])/, (match, letter) => `aria-${letter.toLowerCase()}`),
        String(value),
      );
    } else if (key === 'disabled' || key === 'checked') {
      node[key] = Boolean(value);
    } else {
      node.setAttribute(key, String(value));
    }
  }

  for (const child of children) {
    if (child === null || child === undefined) continue;
    node.append(typeof child === 'string' ? document.createTextNode(child) : child);
  }

  return node;
}

function chip(text, tone) {
  return element('span', { class: `chip ${tone || 'tone-low'}`, text: String(text ?? '—') });
}

function safeArray(value) {
  return Array.isArray(value) ? value : [];
}

function shortId(value) {
  const text = String(value ?? '');

  return text.length > 18 ? `${text.slice(0, 15)}…` : text || '—';
}

function dateOnly(value) {
  const text = String(value ?? '');

  return text ? text.slice(0, 10) : '—';
}

export class RecoveryWorkbenchPanel extends HTMLElement {
  #shadow;

  #data = {
    scope: null,
    session: null,
    workQueue: null,
    readinessBoard: null,
    communicationDrafts: [],
    controlRun: null,
    recurrence: null,
    actionDrafts: [],
    integrationReport: null,
  };

  #locale = 'en';

  #view = RECOVERY_WORKBENCH_VIEW.PRIORITIES;

  #selectedDraftId = null;

  #reviewConfirmedDraftIds = new Set();

  #scopeError = null;

  #objectUrls = new Set();

  constructor() {
    super();
    this.#shadow = this.attachShadow({ mode: 'open' });
  }

  connectedCallback() {
    if (!this.hasAttribute('role')) {
      this.setAttribute('role', 'region');
    }

    this.#render();
  }

  disconnectedCallback() {
    for (const url of this.#objectUrls) {
      URL.revokeObjectURL(url);
    }

    this.#objectUrls.clear();
  }

  get locale() {
    return this.#locale;
  }

  set locale(value) {
    this.#locale = normalizeWorkbenchLocale(value);
    this.#render();
  }

  get view() {
    return this.#view;
  }

  set view(value) {
    if (Object.values(RECOVERY_WORKBENCH_VIEW).includes(value)) {
      this.#view = value;
      this.#render();
    }
  }

  // Single entry point for host data. Every record is scope-checked here; a
  // mismatch replaces the whole view with an isolation error.
  setData(data = {}) {
    const next = {
      scope: data.scope ?? this.#data.scope,
      session: data.session ?? null,
      workQueue: data.workQueue ?? null,
      readinessBoard: data.readinessBoard ?? null,
      communicationDrafts: safeArray(data.communicationDrafts),
      controlRun: data.controlRun ?? null,
      recurrence: data.recurrence ?? null,
      actionDrafts: safeArray(data.actionDrafts),
      integrationReport: data.integrationReport ?? null,
    };

    this.#scopeError = null;

    try {
      const scope = normalizeScope(next.scope);

      const checks = [
        ['session', next.session],
        ['workQueue', next.workQueue],
        ['readinessBoard', next.readinessBoard],
        ['controlRun', next.controlRun],
        ['recurrence', next.recurrence],
        ...next.communicationDrafts.map((draft) => ['communicationDraft', draft]),
        ...next.actionDrafts.map((draft) => ['actionDraft', draft]),
      ];

      for (const [label, record] of checks) {
        if (record?.scope) {
          assertScopeIsolation(scope, record.scope, label);
        }
      }

      next.scope = scope;
    } catch (error) {
      this.#scopeError = error?.message || 'ERR_SCOPE_ISOLATION';
    }

    this.#data = next;

    if (
      this.#selectedDraftId &&
      !next.communicationDrafts.some(
        (draft) => draft.communicationDraftId === this.#selectedDraftId,
      )
    ) {
      this.#selectedDraftId = null;
    }

    if (!this.#selectedDraftId && next.communicationDrafts.length > 0) {
      this.#selectedDraftId = next.communicationDrafts[0].communicationDraftId;
    }

    this.#render();
  }

  #t(key, variables) {
    return translateWorkbench(this.#locale, key, variables);
  }

  #emit(type, detail) {
    this.dispatchEvent(
      new CustomEvent(type, { detail, bubbles: true, composed: true }),
    );
  }

  #render() {
    const shadow = this.#shadow;

    shadow.textContent = '';
    shadow.append(element('style', { text: STYLES }));

    const rtl = isRtlWorkbenchLocale(this.#locale);
    const root = element('div', {
      class: 'root',
      dir: rtl ? 'rtl' : 'ltr',
      lang: this.#locale,
    });

    root.append(this.#renderHeader());

    if (this.#scopeError) {
      root.append(
        element('div', { class: 'banner error' }, [
          element('strong', { text: this.#t('workbench.scopeErrorTitle') }),
          element('p', { class: 'muted', text: this.#t('workbench.scopeErrorBody') }),
          element('p', { class: 'muted', text: this.#scopeError }),
        ]),
      );
      shadow.append(root);

      return;
    }

    for (const banner of this.#renderStatusBanners()) {
      root.append(banner);
    }

    root.append(this.#renderTabs());
    root.append(this.#renderActiveView());
    shadow.append(root);
  }

  #renderHeader() {
    const scope = this.#data.scope;
    const header = element('div', { class: 'row' });

    header.append(
      element('div', {}, [
        element('h2', { text: this.#t('workbench.title') }),
        element('p', {
          class: 'muted',
          text: scope
            ? this.#t('workbench.scopeLine', {
                tenant: scope.tenantId ?? '—',
                client: scope.clientId ?? '—',
                entity: scope.legalEntityId ?? '—',
              })
            : this.#t('workbench.noScope'),
        }),
        element('p', {
          class: 'muted',
          text: this.#t('workbench.asOfLine', {
            date: dateOnly(
              this.#data.readinessBoard?.asOfDate ||
                this.#data.session?.asOfDate ||
                this.#data.controlRun?.asOfDate,
            ),
          }),
        }),
      ]),
    );

    header.append(element('div', { class: 'spacer' }));

    const localeGroup = element('div', {
      class: 'row',
      role: 'group',
      ariaLabel: this.#t('workbench.languageGroup'),
    });

    for (const locale of ['en', 'es', 'ar']) {
      const button = element('button', {
        type: 'button',
        text: this.#t(`workbench.language.${locale}`),
        ariaPressed: this.#locale === locale ? 'true' : 'false',
      });

      button.addEventListener('click', () => {
        this.#locale = locale;
        this.#emit(RECOVERY_WORKBENCH_EVENT.LOCALE_CHANGED, { locale });
        this.#render();
      });

      localeGroup.append(button);
    }

    header.append(localeGroup);

    const refresh = element('button', {
      type: 'button',
      text: this.#t('workbench.refresh'),
    });

    refresh.addEventListener('click', () => {
      this.#emit(RECOVERY_WORKBENCH_EVENT.REFRESH_REQUESTED, {
        scope: this.#data.scope,
        requestedView: this.#view,
      });
    });

    header.append(refresh);

    return header;
  }

  #renderStatusBanners() {
    const banners = [];
    const report = this.#data.integrationReport || this.#data.controlRun?.integrationReport;

    banners.push(
      element('div', { class: 'banner info' }, [
        element('strong', { text: this.#t('workbench.draftOnlyTitle') }),
        element('p', { class: 'muted', text: this.#t('workbench.draftOnlyBody') }),
      ]),
    );

    const monitoringMode = this.#data.controlRun?.monitoringMode || null;

    if (monitoringMode) {
      const eventDriven = monitoringMode === 'EVENT_DRIVEN_REAL_SOURCE';

      banners.push(
        element('div', { class: `banner ${eventDriven ? 'ok' : 'warn'}` }, [
          element('strong', { text: this.#t('workbench.monitoringTitle') }),
          element('p', {
            class: 'muted',
            text: eventDriven
              ? this.#t('workbench.monitoringEventDriven')
              : this.#t('workbench.monitoringOnDemand'),
          }),
          element('p', { class: 'muted', text: monitoringMode }),
        ]),
      );
    }

    if (report) {
      const unresolved = safeArray(report.unresolvedAssumptions);
      const allPresent = report.allRequiredPresent === true;
      const banner = element('div', { class: `banner ${allPresent ? 'ok' : 'warn'}` }, [
        element('strong', { text: this.#t('workbench.integrationTitle') }),
        element('p', {
          class: 'muted',
          text: allPresent
            ? this.#t('workbench.integrationRequiredPresent')
            : this.#t('workbench.integrationRequiredMissing', {
                count: report.requiredMethodsMissing ?? 0,
              }),
        }),
        element('p', { class: 'muted', text: this.#t('workbench.integrationUnverified') }),
      ]);

      if (unresolved.length > 0) {
        const details = element('details');

        details.append(
          element('summary', {
            text: this.#t('workbench.integrationAssumptions', {
              count: unresolved.length,
            }),
          }),
        );

        const list = element('ul');

        for (const assumption of unresolved) {
          list.append(element('li', { text: String(assumption) }));
        }

        details.append(list);
        banner.append(details);
      }

      banners.push(banner);
    }

    return banners;
  }

  #renderTabs() {
    const nav = element('nav', {
      role: 'tablist',
      ariaLabel: this.#t('workbench.title'),
    });

    const tabs = [
      [RECOVERY_WORKBENCH_VIEW.PRIORITIES, 'workbench.tab.priorities', this.#data.workQueue?.itemCount ?? 0],
      [RECOVERY_WORKBENCH_VIEW.EVIDENCE, 'workbench.tab.evidence', safeArray(this.#data.readinessBoard?.assessments).length],
      [RECOVERY_WORKBENCH_VIEW.COMMUNICATIONS, 'workbench.tab.communications', this.#data.communicationDrafts.length],
      [RECOVERY_WORKBENCH_VIEW.CONTROL_DIGEST, 'workbench.tab.controlDigest', this.#data.controlRun ? safeArray(this.#data.controlRun.results).length : 0],
    ];

    for (const [view, key, count] of tabs) {
      const selected = this.#view === view;
      const button = element('button', {
        type: 'button',
        role: 'tab',
        ariaSelected: selected ? 'true' : 'false',
        text: `${this.#t(key)} (${count})`,
      });

      button.addEventListener('click', () => {
        this.#view = view;
        this.#emit(RECOVERY_WORKBENCH_EVENT.VIEW_CHANGED, { view });
        this.#render();
      });

      nav.append(button);
    }

    return nav;
  }

  #renderActiveView() {
    const container = element('div', { role: 'tabpanel' });

    switch (this.#view) {
      case RECOVERY_WORKBENCH_VIEW.EVIDENCE:
        container.append(this.#renderEvidenceView());
        break;
      case RECOVERY_WORKBENCH_VIEW.COMMUNICATIONS:
        container.append(this.#renderCommunicationsView());
        break;
      case RECOVERY_WORKBENCH_VIEW.CONTROL_DIGEST:
        container.append(this.#renderControlDigestView());
        break;
      case RECOVERY_WORKBENCH_VIEW.PRIORITIES:
      default:
        container.append(this.#renderPrioritiesView());
        break;
    }

    return container;
  }

  #emptyState(key) {
    return element('div', { class: 'empty', text: this.#t(key) });
  }

  #renderPrioritiesView() {
    const queue = this.#data.workQueue;
    const wrapper = element('section');

    if (!queue || safeArray(queue.items).length === 0) {
      wrapper.append(this.#emptyState('workbench.empty.priorities'));

      return wrapper;
    }

    const cards = element('div', { class: 'grid' });

    for (const total of safeArray(queue.totalsByBandAndCurrency)) {
      cards.append(
        element('div', { class: 'card' }, [
          chip(this.#t(`workbench.band.${total.priorityBand}`), BAND_TONE[total.priorityBand]),
          element('div', {
            class: 'value',
            text: formatExactMoney(total.potentialAmount, this.#locale),
          }),
          element('div', {
            class: 'muted',
            text: this.#t('workbench.itemsCount', { count: total.itemCount }),
          }),
        ]),
      );
    }

    wrapper.append(cards);
    wrapper.append(
      element('p', { class: 'muted', text: this.#t('workbench.potentialNotice') }),
    );

    const table = element('table');

    table.append(element('caption', { text: this.#t('workbench.priorities.caption') }));

    const headRow = element('tr');

    for (const key of [
      'workbench.col.band',
      'workbench.col.type',
      'workbench.col.supplier',
      'workbench.col.amount',
      'workbench.col.readiness',
      'workbench.col.deadline',
      'workbench.col.score',
      'workbench.col.nextStep',
      'workbench.col.actions',
    ]) {
      headRow.append(element('th', { scope: 'col', text: this.#t(key) }));
    }

    table.append(element('thead', {}, [headRow]));

    const body = element('tbody');

    for (const item of safeArray(queue.items)) {
      const row = element('tr');

      row.append(
        element('td', {}, [
          chip(this.#t(`workbench.band.${item.priorityBand}`), BAND_TONE[item.priorityBand]),
        ]),
      );
      row.append(element('td', { text: String(item.type ?? '—') }));
      row.append(element('td', { text: String(item.supplierKey ?? '—') }));
      row.append(
        element('td', {
          class: 'num',
          text: item.amount ? formatExactMoney(item.amount, this.#locale) : '—',
        }),
      );
      row.append(
        element('td', {}, [
          chip(
            this.#t(`workbench.readiness.${item.readinessLevel}`),
            READINESS_TONE[item.readinessLevel],
          ),
        ]),
      );
      row.append(
        element('td', {}, [
          chip(
            item.deadlineDaysRemaining === null || item.deadlineDaysRemaining === undefined
              ? this.#t(`workbench.deadline.${item.deadlineState}`)
              : this.#t('workbench.deadlineDays', {
                  state: this.#t(`workbench.deadline.${item.deadlineState}`),
                  days: item.deadlineDaysRemaining,
                }),
            DEADLINE_TONE[item.deadlineState],
          ),
        ]),
      );

      const scoreCell = element('td', { class: 'num' }, [
        element('span', { text: String(item.orderingScore) }),
      ]);
      const factors = element('details');

      factors.append(element('summary', { text: this.#t('workbench.factors') }));

      const factorList = element('ul', { class: 'list' });

      for (const [factor, points] of Object.entries(item.orderingFactors || {})) {
        factorList.append(
          element('li', {
            text: `${this.#t(`workbench.factor.${factor}`)}: ${points}`,
          }),
        );
      }

      factorList.append(
        element('li', {
          class: 'muted',
          text: this.#t('workbench.factorNotice'),
        }),
      );
      factors.append(factorList);
      scoreCell.append(factors);
      row.append(scoreCell);

      row.append(element('td', { text: String(item.suggestedNextStep ?? '—') }));

      const actions = element('td');
      const draftButton = element('button', {
        type: 'button',
        text: this.#t('workbench.action.prepareDraft'),
        disabled:
          item.priorityBand === 'EVIDENCE_FIRST' ||
          item.readinessLevel === 'INSUFFICIENT',
      });

      draftButton.addEventListener('click', () => {
        this.#emit(RECOVERY_WORKBENCH_EVENT.DRAFT_REQUESTED, {
          scope: this.#data.scope,
          opportunityId: item.opportunityId,
          supplierKey: item.supplierKey,
          locale: this.#locale,
          workItemId: item.workItemId,
        });
      });

      actions.append(draftButton);

      const evidenceButton = element('button', {
        type: 'button',
        text: this.#t('workbench.action.requestEvidence'),
      });

      evidenceButton.addEventListener('click', () => {
        this.#emit(RECOVERY_WORKBENCH_EVENT.EVIDENCE_REQUEST_RAISED, {
          scope: this.#data.scope,
          opportunityId: item.opportunityId,
          missingRequirements: item.missingRequirements,
        });
      });

      actions.append(evidenceButton);
      row.append(actions);

      row.addEventListener('click', () => {
        this.#emit(RECOVERY_WORKBENCH_EVENT.WORK_ITEM_SELECTED, {
          workItemId: item.workItemId,
          opportunityId: item.opportunityId,
        });
      });

      body.append(row);
    }

    table.append(body);
    wrapper.append(table);

    if (queue.truncated === true) {
      wrapper.append(
        element('p', { class: 'muted', text: this.#t('workbench.truncated') }),
      );
    }

    for (const limitation of safeArray(queue.limitations)) {
      wrapper.append(element('p', { class: 'muted', text: String(limitation) }));
    }

    return wrapper;
  }

  #renderEvidenceView() {
    const board = this.#data.readinessBoard;
    const wrapper = element('section');

    if (!board || safeArray(board.assessments).length === 0) {
      wrapper.append(this.#emptyState('workbench.empty.evidence'));

      return wrapper;
    }

    const cards = element('div', { class: 'grid' });

    for (const [level, count] of Object.entries(board.levelCounts || {})) {
      cards.append(
        element('div', { class: 'card' }, [
          chip(this.#t(`workbench.readiness.${level}`), READINESS_TONE[level]),
          element('div', { class: 'value', text: String(count) }),
        ]),
      );
    }

    for (const amount of safeArray(board.claimReadyValueByCurrency)) {
      cards.append(
        element('div', { class: 'card' }, [
          element('div', { class: 'muted', text: this.#t('workbench.claimReadyValue') }),
          element('div', { class: 'value', text: formatExactMoney(amount, this.#locale) }),
        ]),
      );
    }

    wrapper.append(cards);
    wrapper.append(
      element('p', { class: 'muted', text: this.#t('workbench.claimReadyNotice') }),
    );

    const urgent = safeArray(board.urgentDeadlineItems);

    if (urgent.length > 0) {
      wrapper.append(element('h3', { text: this.#t('workbench.urgentDeadlines') }));

      const list = element('ul', { class: 'list' });

      for (const item of urgent) {
        list.append(
          element('li', {}, [
            chip(
              this.#t(`workbench.deadline.${item.deadlineState}`),
              DEADLINE_TONE[item.deadlineState],
            ),
            document.createTextNode(' '),
            element('span', {
              text: `${item.type ?? '—'} · ${item.supplierKey ?? '—'} · ${
                item.amount ? formatExactMoney(item.amount, this.#locale) : '—'
              } · ${dateOnly(item.deadlineDate)}`,
            }),
          ]),
        );
      }

      wrapper.append(list);
    }

    const table = element('table');

    table.append(element('caption', { text: this.#t('workbench.evidence.caption') }));

    const headRow = element('tr');

    for (const key of [
      'workbench.col.type',
      'workbench.col.supplier',
      'workbench.col.amount',
      'workbench.col.readiness',
      'workbench.col.requirements',
      'workbench.col.missing',
      'workbench.col.deadline',
    ]) {
      headRow.append(element('th', { scope: 'col', text: this.#t(key) }));
    }

    table.append(element('thead', {}, [headRow]));

    const body = element('tbody');

    for (const assessment of safeArray(board.assessments)) {
      const row = element('tr');

      row.append(element('td', { text: String(assessment.type ?? '—') }));
      row.append(element('td', { text: String(assessment.supplierKey ?? '—') }));
      row.append(
        element('td', {
          class: 'num',
          text: assessment.amount
            ? formatExactMoney(assessment.amount, this.#locale)
            : '—',
        }),
      );
      row.append(
        element('td', {}, [
          chip(
            this.#t(`workbench.readiness.${assessment.readinessLevel}`),
            READINESS_TONE[assessment.readinessLevel],
          ),
        ]),
      );
      row.append(
        element('td', {
          class: 'num',
          text: `${assessment.satisfiedRequirementCount}/${assessment.totalRequirementCount}`,
        }),
      );

      const missingCell = element('td');

      for (const requirement of safeArray(assessment.missingRequirements)) {
        missingCell.append(
          chip(this.#t(`workbench.requirement.${requirement}`), 'tone-medium'),
        );
        missingCell.append(document.createTextNode(' '));
      }

      if (safeArray(assessment.missingRequirements).length === 0) {
        missingCell.append(chip(this.#t('workbench.none'), 'tone-ok'));
      }

      row.append(missingCell);
      row.append(
        element('td', {}, [
          chip(
            this.#t(`workbench.deadline.${assessment.deadlineState}`),
            DEADLINE_TONE[assessment.deadlineState],
          ),
        ]),
      );

      body.append(row);
    }

    table.append(body);
    wrapper.append(table);

    for (const limitation of safeArray(board.limitations)) {
      wrapper.append(element('p', { class: 'muted', text: String(limitation) }));
    }

    return wrapper;
  }

  #renderCommunicationsView() {
    const drafts = this.#data.communicationDrafts;
    const wrapper = element('section');

    if (drafts.length === 0) {
      wrapper.append(this.#emptyState('workbench.empty.communications'));

      return wrapper;
    }

    const split = element('div', { class: 'split' });
    const list = element('ul', {
      class: 'list',
      role: 'listbox',
      ariaLabel: this.#t('workbench.tab.communications'),
    });

    for (const draft of drafts) {
      const selected = draft.communicationDraftId === this.#selectedDraftId;
      const item = element('li', { ariaCurrent: selected ? 'true' : 'false' });
      const button = element('button', { type: 'button' }, [
        element('div', { text: this.#t(`workbench.kind.${draft.kind}`) }),
        element('div', { class: 'muted', text: String(draft.subject ?? '') }),
        element('div', {
          class: 'muted',
          text: `${draft.supplierKey ?? this.#t('workbench.internal')} · ${draft.locale} · ${dateOnly(
            draft.preparedAt,
          )}`,
        }),
      ]);

      button.addEventListener('click', () => {
        this.#selectedDraftId = draft.communicationDraftId;
        this.#render();
      });

      item.append(button);
      list.append(item);
    }

    split.append(list);
    split.append(this.#renderDraftDetail());
    wrapper.append(split);

    return wrapper;
  }

  #renderDraftDetail() {
    const draft = this.#data.communicationDrafts.find(
      (candidate) => candidate.communicationDraftId === this.#selectedDraftId,
    );
    const panel = element('div');

    if (!draft) {
      panel.append(this.#emptyState('workbench.empty.draftSelection'));

      return panel;
    }

    panel.append(element('h3', { text: String(draft.subject ?? '') }));

    const meta = element('div', { class: 'row' }, [
      chip(this.#t(`workbench.kind.${draft.kind}`), 'tone-low'),
      chip(this.#t('workbench.statusDraft'), 'tone-high'),
      chip(this.#t('workbench.notSent'), 'tone-critical'),
      chip(draft.locale, 'tone-low'),
    ]);

    panel.append(meta);

    const counts = draft.assertionCounts || {};
    const countsRow = element('div', { class: 'row' }, [
      chip(
        `${this.#t('workbench.assertion.CONFIRMED_FACT_OUR_RECORDS')}: ${
          counts.confirmedFacts ?? 0
        }`,
        ASSERTION_TONE.CONFIRMED_FACT_OUR_RECORDS,
      ),
      chip(
        `${this.#t('workbench.assertion.UNRESOLVED_DISCREPANCY')}: ${
          counts.unresolvedDiscrepancies ?? 0
        }`,
        ASSERTION_TONE.UNRESOLVED_DISCREPANCY,
      ),
      chip(
        `${this.#t('workbench.assertion.REQUESTED_CLARIFICATION')}: ${
          counts.requestedClarifications ?? 0
        }`,
        ASSERTION_TONE.REQUESTED_CLARIFICATION,
      ),
    ]);

    panel.append(countsRow);

    const preview = element('pre', {
      class: 'draft',
      dir: draft.textDirection === 'rtl' ? 'rtl' : 'ltr',
      lang: draft.locale,
      text: String(draft.bodyText ?? ''),
      tabindex: '0',
      ariaLabel: this.#t('workbench.draftPreview'),
    });

    panel.append(preview);

    const evidence = safeArray(draft.evidenceReferences);

    if (evidence.length > 0) {
      const details = element('details');

      details.append(
        element('summary', {
          text: this.#t('workbench.evidenceAppendix', { count: evidence.length }),
        }),
      );

      const evidenceList = element('ul', { class: 'list' });

      for (const reference of evidence) {
        evidenceList.append(
          element('li', {
            text: [
              reference.filename || reference.sourceId || reference.evidenceId || '—',
              reference.rowNumber === null || reference.rowNumber === undefined
                ? null
                : `#${reference.rowNumber}`,
              reference.sourceSha256 ? `sha256 ${shortId(reference.sourceSha256)}` : null,
            ]
              .filter(Boolean)
              .join(' · '),
          }),
        );
      }

      evidenceList.append(
        element('li', { class: 'muted', text: this.#t('workbench.integrityNotice') }),
      );
      details.append(evidenceList);
      panel.append(details);
    }

    const reviewed = this.#reviewConfirmedDraftIds.has(draft.communicationDraftId);
    const checkbox = element('input', { type: 'checkbox', checked: reviewed });

    checkbox.addEventListener('change', () => {
      if (checkbox.checked) {
        this.#reviewConfirmedDraftIds.add(draft.communicationDraftId);
        this.#emit(RECOVERY_WORKBENCH_EVENT.DRAFT_REVIEW_CONFIRMED, {
          communicationDraftId: draft.communicationDraftId,
          locale: draft.locale,
        });
      } else {
        this.#reviewConfirmedDraftIds.delete(draft.communicationDraftId);
      }

      this.#render();
    });

    panel.append(
      element('label', { class: 'review' }, [
        checkbox,
        element('span', { text: this.#t('workbench.reviewGate') }),
      ]),
    );

    const actions = element('div', { class: 'row' });

    const copyButton = element('button', {
      type: 'button',
      text: this.#t('workbench.action.copy'),
      disabled: !reviewed,
    });

    copyButton.addEventListener('click', async () => {
      const text = String(draft.bodyText ?? '');

      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
        } else {
          const area = document.createElement('textarea');

          area.value = text;
          this.#shadow.append(area);
          area.select();
          document.execCommand('copy');
          area.remove();
        }

        this.#emit(RECOVERY_WORKBENCH_EVENT.DRAFT_EXPORTED_LOCALLY, {
          communicationDraftId: draft.communicationDraftId,
          method: 'CLIPBOARD',
          transmitted: false,
        });
      } catch (error) {
        panel.append(
          element('p', {
            class: 'muted',
            text: this.#t('workbench.copyFailed', { reason: String(error?.message || '') }),
          }),
        );
      }
    });

    actions.append(copyButton);

    const downloadButton = element('button', {
      type: 'button',
      text: this.#t('workbench.action.download'),
      disabled: !reviewed,
    });

    downloadButton.addEventListener('click', () => {
      const blob = new Blob([String(draft.bodyText ?? '')], {
        type: 'text/plain;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);

      this.#objectUrls.add(url);

      const anchor = element('a', {
        href: url,
        download: `${String(draft.kind).toLowerCase()}-${draft.communicationDraftId}.txt`,
      });

      this.#shadow.append(anchor);
      anchor.click();
      anchor.remove();

      this.#emit(RECOVERY_WORKBENCH_EVENT.DRAFT_EXPORTED_LOCALLY, {
        communicationDraftId: draft.communicationDraftId,
        method: 'LOCAL_FILE',
        transmitted: false,
      });
    });

    actions.append(downloadButton);

    const manualSendButton = element('button', {
      type: 'button',
      text: this.#t('workbench.action.recordManualSend'),
      disabled: !reviewed || draft.direction === 'INTERNAL_DOCUMENT',
    });

    manualSendButton.addEventListener('click', () => {
      this.#emit(RECOVERY_WORKBENCH_EVENT.MANUAL_SEND_RECORD_REQUESTED, {
        scope: this.#data.scope,
        communicationDraftId: draft.communicationDraftId,
        supplierKey: draft.supplierKey,
        kind: draft.kind,
        note: this.#t('workbench.manualSendNote'),
      });
    });

    actions.append(manualSendButton);
    panel.append(actions);
    panel.append(
      element('p', { class: 'muted', text: this.#t('workbench.manualSendExplainer') }),
    );

    for (const limitation of safeArray(draft.limitations)) {
      panel.append(element('p', { class: 'muted', text: String(limitation) }));
    }

    return panel;
  }

  #renderControlDigestView() {
    const run = this.#data.controlRun;
    const wrapper = element('section');

    if (!run) {
      wrapper.append(this.#emptyState('workbench.empty.controlDigest'));

      return wrapper;
    }

    const cards = element('div', { class: 'grid' }, [
      element('div', { class: 'card' }, [
        element('div', { class: 'muted', text: this.#t('workbench.digest.new') }),
        element('div', { class: 'value', text: String(run.newFindingCount ?? 0) }),
      ]),
      element('div', { class: 'card' }, [
        element('div', { class: 'muted', text: this.#t('workbench.digest.changed') }),
        element('div', { class: 'value', text: String(run.changedFindingCount ?? 0) }),
      ]),
      element('div', { class: 'card' }, [
        element('div', { class: 'muted', text: this.#t('workbench.digest.cleared') }),
        element('div', { class: 'value', text: String(run.clearedFindingCount ?? 0) }),
      ]),
      element('div', { class: 'card' }, [
        element('div', { class: 'muted', text: this.#t('workbench.digest.openHigh') }),
        element('div', { class: 'value', text: String(run.openHighSeverityCount ?? 0) }),
      ]),
    ]);

    wrapper.append(cards);
    wrapper.append(
      element('p', {
        class: 'muted',
        text: this.#t('workbench.digest.runLine', {
          run: shortId(run.controlRunId),
          at: dateOnly(run.occurredAt),
          trigger: run.trigger,
        }),
      }),
    );

    const table = element('table');

    table.append(element('caption', { text: this.#t('workbench.digest.caption') }));

    const headRow = element('tr');

    for (const key of [
      'workbench.col.state',
      'workbench.col.severity',
      'workbench.col.domain',
      'workbench.col.supplier',
      'workbench.col.amount',
      'workbench.col.description',
      'workbench.col.review',
    ]) {
      headRow.append(element('th', { scope: 'col', text: this.#t(key) }));
    }

    table.append(element('thead', {}, [headRow]));

    const body = element('tbody');

    for (const result of safeArray(run.results)) {
      const finding = result.finding || {};
      const row = element('tr');

      row.append(
        element('td', {}, [
          chip(this.#t(`workbench.findingState.${result.findingState}`), 'tone-low'),
        ]),
      );
      row.append(
        element('td', {}, [chip(finding.severity, SEVERITY_TONE[finding.severity])]),
      );
      row.append(element('td', { text: String(finding.domain ?? '—') }));
      row.append(element('td', { text: String(finding.supplierKey ?? '—') }));
      row.append(
        element('td', {
          class: 'num',
          text: finding.amount ? formatExactMoney(finding.amount, this.#locale) : '—',
        }),
      );

      const descriptionCell = element('td', {
        text: String(finding.description ?? '—'),
      });

      if (finding.nextAction) {
        descriptionCell.append(
          element('div', { class: 'muted', text: String(finding.nextAction) }),
        );
      }

      row.append(descriptionCell);

      const reviewCell = element('td');
      const select = element('select');

      for (const state of [
        'UNREVIEWED',
        'ACKNOWLEDGED',
        'UNDER_REVIEW',
        'ACCEPTED_RISK',
        'RESOLVED',
      ]) {
        const option = element('option', {
          value: state,
          text: this.#t(`workbench.reviewState.${state}`),
        });

        if (result.reviewState === state) {
          option.selected = true;
        }

        select.append(option);
      }

      select.addEventListener('change', () => {
        this.#emit(RECOVERY_WORKBENCH_EVENT.CONTROL_REVIEW_REQUESTED, {
          scope: this.#data.scope,
          controlRunId: run.controlRunId,
          signature: finding.signature,
          reviewState: select.value,
          previousReviewState: result.reviewState,
        });
      });

      reviewCell.append(select);
      row.append(reviewCell);
      body.append(row);
    }

    table.append(body);
    wrapper.append(table);

    const recurring = safeArray(this.#data.recurrence?.recurringControls);

    if (recurring.length > 0) {
      wrapper.append(element('h3', { text: this.#t('workbench.digest.recurring') }));

      const list = element('ul', { class: 'list' });

      for (const entry of recurring) {
        list.append(
          element('li', {
            text: `${entry.domain} · ${entry.supplierKey ?? '—'} · ${this.#t(
              'workbench.digest.recurringLine',
              {
                count: entry.runCount,
                first: dateOnly(entry.firstSeenAt),
                last: dateOnly(entry.lastSeenAt),
              },
            )}`,
          }),
        );
      }

      wrapper.append(list);
    }

    const actionDrafts = safeArray(this.#data.actionDrafts);

    if (actionDrafts.length > 0) {
      wrapper.append(element('h3', { text: this.#t('workbench.digest.actions') }));

      const list = element('ul', { class: 'list' });

      for (const draft of actionDrafts) {
        list.append(
          element('li', {}, [
            element('div', { text: String(draft.title ?? '—') }),
            element('div', { class: 'muted', text: String(draft.nextAction ?? '') }),
            chip(this.#t('workbench.actionDraftOnly'), 'tone-medium'),
          ]),
        );
      }

      wrapper.append(list);
    }

    for (const limitation of safeArray(run.limitations)) {
      wrapper.append(element('p', { class: 'muted', text: String(limitation) }));
    }

    return wrapper;
  }
}

export function defineRecoveryWorkbenchPanel(tagName = RECOVERY_WORKBENCH_TAG) {
  if (typeof customElements === 'undefined') {
    return null;
  }

  if (!customElements.get(tagName)) {
    customElements.define(tagName, RecoveryWorkbenchPanel);
  }

  return tagName;
}

export function createRecoveryWorkbenchPanel(data = {}, locale = 'en') {
  defineRecoveryWorkbenchPanel();

  const node = document.createElement(RECOVERY_WORKBENCH_TAG);

  node.locale = locale;
  node.setData(data);

  return node;
}
