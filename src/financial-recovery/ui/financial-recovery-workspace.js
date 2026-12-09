import {
  createFinancialRecoveryTranslator,
  isRtlFinancialRecoveryLocale,
  normalizeFinancialRecoveryLocale,
} from '../i18n/index.js';
import {
  REVIEW_DECISION_ACTION,
  REVIEW_SUBJECT_TYPE,
} from '../review-decisions.js';
import {
  buildSessionExportBundle,
} from '../exports.js';
import {
  RECOVERY_WORKBENCH_TAG,
  defineRecoveryWorkbenchPanel,
} from './recovery-workbench-panel.js';

const TEMPLATE = document.createElement('template');

TEMPLATE.innerHTML = `
  <style>
    :host {
      color-scheme: light dark;
      display: block;
      min-height: 100%;
      --fr-bg: #f5f7f8;
      --fr-surface: #ffffff;
      --fr-surface-alt: #eef2f3;
      --fr-border: #d8e0e2;
      --fr-text: #142026;
      --fr-muted: #607078;
      --fr-primary: #0c6f68;
      --fr-primary-contrast: #ffffff;
      --fr-danger: #a43f45;
      --fr-warning: #916511;
      --fr-success: #2f7250;
      --fr-focus: #1c7ed6;
      --fr-shadow: 0 8px 24px rgba(20, 32, 38, 0.08);
      font: 400 14px/1.45 Inter, ui-sans-serif, system-ui, -apple-system,
        BlinkMacSystemFont, "Segoe UI", sans-serif;
      background: var(--fr-bg);
      color: var(--fr-text);
    }

    @media (prefers-color-scheme: dark) {
      :host {
        --fr-bg: #101719;
        --fr-surface: #172124;
        --fr-surface-alt: #202d31;
        --fr-border: #34464b;
        --fr-text: #eff5f6;
        --fr-muted: #a7b5b9;
        --fr-primary: #54bdb3;
        --fr-primary-contrast: #071311;
        --fr-danger: #f08d92;
        --fr-warning: #efc46d;
        --fr-success: #77c99c;
        --fr-focus: #74b9ff;
        --fr-shadow: none;
      }
    }

    * {
      box-sizing: border-box;
    }

    button,
    input,
    select,
    textarea {
      font: inherit;
    }

    button,
    select,
    input {
      min-height: 40px;
    }

    button {
      border: 1px solid var(--fr-border);
      border-radius: 8px;
      padding: 8px 12px;
      color: var(--fr-text);
      background: var(--fr-surface);
      cursor: pointer;
    }

    button:hover:not(:disabled) {
      border-color: var(--fr-primary);
    }

    button:focus-visible,
    input:focus-visible,
    select:focus-visible,
    textarea:focus-visible,
    [tabindex]:focus-visible {
      outline: 3px solid color-mix(in srgb, var(--fr-focus) 45%, transparent);
      outline-offset: 2px;
    }

    button:disabled {
      cursor: not-allowed;
      opacity: 0.55;
    }

    button.primary {
      border-color: var(--fr-primary);
      background: var(--fr-primary);
      color: var(--fr-primary-contrast);
      font-weight: 650;
    }

    button.danger {
      border-color: var(--fr-danger);
      color: var(--fr-danger);
    }

    .workspace {
      min-height: 100%;
      padding: 20px;
    }

    .topbar {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 20px;
      margin-bottom: 18px;
    }

    .title {
      margin: 0;
      font-size: clamp(22px, 3vw, 32px);
      line-height: 1.15;
      letter-spacing: -0.025em;
    }

    .subtitle {
      margin: 6px 0 0;
      color: var(--fr-muted);
    }

    .local-badge {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      white-space: nowrap;
      border: 1px solid color-mix(in srgb, var(--fr-success) 45%, var(--fr-border));
      border-radius: 999px;
      padding: 7px 11px;
      color: var(--fr-success);
      background: color-mix(in srgb, var(--fr-success) 8%, var(--fr-surface));
      font-weight: 650;
    }

    .local-badge::before {
      content: "";
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: currentColor;
    }

    .panel {
      border: 1px solid var(--fr-border);
      border-radius: 12px;
      background: var(--fr-surface);
      box-shadow: var(--fr-shadow);
    }

    .setup {
      display: grid;
      grid-template-columns: minmax(260px, 1fr) minmax(280px, 2fr);
      gap: 14px;
      padding: 16px;
      margin-bottom: 16px;
    }

    .field-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
    }

    label {
      display: grid;
      gap: 5px;
      color: var(--fr-muted);
      font-weight: 600;
    }

    input,
    select,
    textarea {
      width: 100%;
      border: 1px solid var(--fr-border);
      border-radius: 8px;
      padding: 8px 10px;
      color: var(--fr-text);
      background: var(--fr-surface);
    }

    textarea {
      min-height: 112px;
      resize: vertical;
    }

    .drop-zone {
      display: grid;
      min-height: 132px;
      place-items: center;
      border: 2px dashed var(--fr-border);
      border-radius: 10px;
      padding: 18px;
      text-align: center;
      color: var(--fr-muted);
      background: var(--fr-surface-alt);
    }

    .drop-zone.dragging {
      border-color: var(--fr-primary);
      background: color-mix(in srgb, var(--fr-primary) 8%, var(--fr-surface));
    }

    .drop-zone input {
      position: absolute;
      width: 1px;
      height: 1px;
      opacity: 0;
      pointer-events: none;
    }

    .setup-actions {
      display: flex;
      justify-content: flex-end;
      grid-column: 1 / -1;
      gap: 10px;
    }

    .stage-strip {
      display: grid;
      grid-template-columns: repeat(8, minmax(100px, 1fr));
      overflow-x: auto;
      gap: 8px;
      margin-bottom: 16px;
      padding-bottom: 3px;
    }

    .stage {
      min-width: 100px;
      border: 1px solid var(--fr-border);
      border-radius: 9px;
      padding: 9px;
      background: var(--fr-surface);
    }

    .stage strong {
      display: block;
      margin-bottom: 2px;
      font-size: 12px;
    }

    .stage span {
      color: var(--fr-muted);
      font-size: 11px;
    }

    .stage[data-state="PERFORMED"] {
      border-color: color-mix(in srgb, var(--fr-success) 50%, var(--fr-border));
    }

    .stage[data-state="PARTIAL"] {
      border-color: color-mix(in srgb, var(--fr-warning) 55%, var(--fr-border));
    }

    .stage[data-state="FAILED"] {
      border-color: color-mix(in srgb, var(--fr-danger) 55%, var(--fr-border));
    }

    .summary-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(150px, 1fr));
      gap: 12px;
      margin-bottom: 16px;
    }

    .metric {
      padding: 14px;
    }

    .metric-label {
      color: var(--fr-muted);
      font-size: 12px;
    }

    .metric-value {
      margin-top: 4px;
      font-size: 23px;
      font-weight: 720;
    }

    .notice {
      margin-bottom: 14px;
      border-inline-start: 4px solid var(--fr-warning);
      border-radius: 8px;
      padding: 11px 13px;
      background: color-mix(in srgb, var(--fr-warning) 9%, var(--fr-surface));
    }

    .tabs {
      display: flex;
      gap: 4px;
      overflow-x: auto;
      border-bottom: 1px solid var(--fr-border);
      padding: 0 8px;
      background: var(--fr-surface);
      border-radius: 12px 12px 0 0;
    }

    .tab {
      min-width: max-content;
      border: 0;
      border-bottom: 3px solid transparent;
      border-radius: 0;
      background: transparent;
    }

    .tab[aria-selected="true"] {
      border-bottom-color: var(--fr-primary);
      color: var(--fr-primary);
      font-weight: 700;
    }

    .tab-panel {
      min-height: 260px;
      padding: 16px;
    }

    .toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: end;
      gap: 10px;
      margin-bottom: 12px;
    }

    .toolbar label {
      min-width: 170px;
      flex: 1 1 170px;
    }

    .table-wrap {
      overflow: auto;
      max-height: 580px;
      border: 1px solid var(--fr-border);
      border-radius: 9px;
    }

    table {
      width: 100%;
      min-width: 760px;
      border-collapse: collapse;
      background: var(--fr-surface);
    }

    th,
    td {
      border-bottom: 1px solid var(--fr-border);
      padding: 10px;
      text-align: start;
      vertical-align: top;
    }

    th {
      position: sticky;
      top: 0;
      z-index: 1;
      color: var(--fr-muted);
      background: var(--fr-surface-alt);
      font-size: 12px;
    }

    tr:last-child td {
      border-bottom: 0;
    }

    .money {
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }

    .badge {
      display: inline-flex;
      border-radius: 999px;
      padding: 3px 8px;
      color: var(--fr-muted);
      background: var(--fr-surface-alt);
      font-size: 11px;
      font-weight: 700;
    }

    .badge[data-tone="danger"] {
      color: var(--fr-danger);
      background: color-mix(in srgb, var(--fr-danger) 10%, var(--fr-surface));
    }

    .badge[data-tone="warning"] {
      color: var(--fr-warning);
      background: color-mix(in srgb, var(--fr-warning) 10%, var(--fr-surface));
    }

    .badge[data-tone="success"] {
      color: var(--fr-success);
      background: color-mix(in srgb, var(--fr-success) 10%, var(--fr-surface));
    }

    .empty {
      display: grid;
      min-height: 180px;
      place-items: center;
      color: var(--fr-muted);
      text-align: center;
    }

    .card-list {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
      gap: 12px;
    }

    .card {
      border: 1px solid var(--fr-border);
      border-radius: 10px;
      padding: 13px;
      background: var(--fr-surface);
    }

    .card h3 {
      margin: 0 0 8px;
      font-size: 15px;
    }

    .card dl {
      display: grid;
      grid-template-columns: 1fr auto;
      gap: 6px 10px;
      margin: 0;
    }

    .card dt {
      color: var(--fr-muted);
    }

    .card dd {
      margin: 0;
      text-align: end;
      font-variant-numeric: tabular-nums;
    }

    .card-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 12px;
    }

    dialog {
      width: min(680px, calc(100vw - 32px));
      max-height: calc(100vh - 32px);
      overflow: auto;
      border: 1px solid var(--fr-border);
      border-radius: 12px;
      padding: 0;
      color: var(--fr-text);
      background: var(--fr-surface);
      box-shadow: 0 20px 70px rgba(0, 0, 0, 0.3);
    }

    dialog::backdrop {
      background: rgba(0, 0, 0, 0.55);
    }

    .dialog-header,
    .dialog-body,
    .dialog-footer {
      padding: 14px 16px;
    }

    .dialog-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-bottom: 1px solid var(--fr-border);
    }

    .dialog-header h2 {
      margin: 0;
      font-size: 18px;
    }

    .dialog-footer {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
      border-top: 1px solid var(--fr-border);
    }

    .evidence-list {
      display: grid;
      gap: 8px;
      margin: 0;
      padding: 0;
      list-style: none;
    }

    .evidence-list li {
      border: 1px solid var(--fr-border);
      border-radius: 8px;
      padding: 9px;
      overflow-wrap: anywhere;
    }

    .error {
      color: var(--fr-danger);
    }

    [hidden] {
      display: none !important;
    }

    @media (max-width: 900px) {
      .setup {
        grid-template-columns: 1fr;
      }

      .summary-grid {
        grid-template-columns: repeat(2, 1fr);
      }
    }

    @media (max-width: 560px) {
      .workspace {
        padding: 12px;
      }

      .topbar {
        display: grid;
      }

      .field-grid,
      .summary-grid {
        grid-template-columns: 1fr;
      }

      .setup-actions {
        justify-content: stretch;
      }

      .setup-actions button {
        flex: 1;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      *,
      *::before,
      *::after {
        scroll-behavior: auto !important;
        transition: none !important;
      }
    }
  </style>

  <main class="workspace">
    <header class="topbar">
      <div>
        <h1 class="title" data-i18n="workspace.title"></h1>
        <p class="subtitle" data-i18n="workspace.subtitle"></p>
      </div>
      <span class="local-badge" data-i18n="workspace.localOnly"></span>
    </header>

    <section class="panel setup" aria-labelledby="setup-title">
      <div class="field-grid">
        <label>
          <span data-i18n="workspace.asOfDate"></span>
          <input id="as-of-date" type="date" />
        </label>
        <label>
          <span data-i18n="workspace.periodId"></span>
          <input id="period-id" type="text" autocomplete="off" />
        </label>
      </div>

      <label class="drop-zone" id="drop-zone" tabindex="0">
        <input
          id="source-files"
          type="file"
          accept=".csv,.tsv,.xlsx"
          multiple
        />
        <span data-i18n="workspace.dropSources"></span>
        <strong id="file-count"></strong>
      </label>

      <div class="setup-actions">
        <button class="primary" id="run-session" type="button" data-i18n="workspace.runSession"></button>
      </div>
    </section>

    <section class="stage-strip" id="stage-strip" aria-label="Workflow"></section>

    <section class="summary-grid" id="summary-grid"></section>

    <div class="notice" id="truth-notice">
      <div data-i18n="workspace.potentialNotRecovered"></div>
      <div data-i18n="workspace.simulatedNotRealized"></div>
      <div data-i18n="workspace.timingNotLoss"></div>
    </div>

    <section class="panel">
      <nav class="tabs" id="tabs" role="tablist"></nav>
      <div class="tab-panel" id="tab-panel"></div>
    </section>

    <dialog id="detail-dialog" aria-labelledby="dialog-title">
      <div class="dialog-header">
        <h2 id="dialog-title"></h2>
        <button id="dialog-close" type="button" data-i18n="common.close"></button>
      </div>
      <div class="dialog-body" id="dialog-body"></div>
      <div class="dialog-footer" id="dialog-footer"></div>
    </dialog>

    <div id="live-region" class="sr-only" aria-live="polite"></div>
  </main>
`;

const STAGES = Object.freeze([
  'IMPORT',
  'MAP',
  'RECONCILE',
  'INVESTIGATE',
  'RECOVER',
  'OPTIMIZE',
  'REVIEW',
  'EXPORT',
]);

const TABS = Object.freeze([
  ['queue', 'workspace.queue'],
  ['workbench', 'workbench.title'],
  ['opportunities', 'workspace.opportunities'],
  ['calendar', 'workspace.calendar'],
  ['scenarios', 'workspace.scenarios'],
  ['suppliers', 'workspace.supplierIntelligence'],
  ['cases', 'workspace.cases'],
  ['exports', 'workspace.exports'],
]);

function safeArray(value) {
  return Array.isArray(value) ? value : [];
}

function text(value) {
  return value === null || value === undefined
    ? ''
    : String(value);
}

function escapeHtml(value) {
  return text(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function formatMinor(amount, locale) {
  if (!amount?.currency) return '—';

  const minor = BigInt(amount.amountMinor);
  const negative = minor < 0n;
  const absolute = negative ? -minor : minor;
  const major = absolute / 100n;
  const fraction = Number(absolute % 100n) / 100;
  const numeric = Number(major) + fraction;
  const safeLocale =
    locale === 'ar'
      ? 'ar'
      : locale === 'es'
        ? 'es-ES'
        : 'en';

  if (
    Number.isSafeInteger(Number(major)) &&
    Number.isFinite(numeric)
  ) {
    try {
      return new Intl.NumberFormat(safeLocale, {
        style: 'currency',
        currency: amount.currency,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(negative ? -numeric : numeric);
    } catch {
      // Unknown currency codes are rendered without Intl currency semantics.
    }
  }

  return `${negative ? '-' : ''}${major.toString()}.${String(
    absolute % 100n,
  ).padStart(2, '0')} ${amount.currency}`;
}

function toneForState(state) {
  const normalized = text(state).toUpperCase();

  if (
    normalized.includes('FAILED') ||
    normalized.includes('CRITICAL') ||
    normalized.includes('SHORTFALL') ||
    normalized.includes('REJECTED')
  ) {
    return 'danger';
  }

  if (
    normalized.includes('PARTIAL') ||
    normalized.includes('HIGH') ||
    normalized.includes('AMBIGUOUS') ||
    normalized.includes('REQUESTED') ||
    normalized.includes('BREACH')
  ) {
    return 'warning';
  }

  if (
    normalized.includes('PERFORMED') ||
    normalized.includes('CONFIRMED') ||
    normalized.includes('COVERED') ||
    normalized.includes('SIGNED_OFF')
  ) {
    return 'success';
  }

  return 'neutral';
}

function downloadText(filename, content, type = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');

  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export class FinancialRecoveryWorkspace extends HTMLElement {
  constructor() {
    super();

    this.attachShadow({ mode: 'open' });
    this.shadowRoot.append(TEMPLATE.content.cloneNode(true));

    this._locale = 'en';
    this._t = createFinancialRecoveryTranslator('en');
    this._session = null;
    this._cases = [];
    this._files = [];
    this._activeTab = 'queue';
    this._filters = {
      supplierKey: '',
      currency: '',
      state: '',
    };
    this._busy = false;
    this._runSession = null;
    this._recordDecision = null;
    this._openCase = null;
    this._createExport = null;
    this._bound = false;
    this._workbenchEl = null;
    this._workbenchData = null;
  }

  set workbenchData(value) {
    this._workbenchData = value && typeof value === 'object' ? value : null;
    if (this._activeTab === 'workbench') {
      this.renderActivePanel();
    }
  }

  getRecoveryWorkbenchElement() {
    return this._workbenchEl;
  }

  connectedCallback() {
    if (!this._bound) {
      this.bindEvents();
      this._bound = true;
    }

    const locale =
      this.getAttribute('locale') ||
      document.documentElement.lang ||
      'en';

    this.setLocale(locale);

    if (!this.shadowRoot.querySelector('#as-of-date').value) {
      this.shadowRoot.querySelector('#as-of-date').value =
        new Date().toISOString().slice(0, 10);
    }

    this.render();
  }

  set adapters(value) {
    const adapters =
      value && typeof value === 'object' ? value : {};

    this._runSession =
      typeof adapters.runSession === 'function'
        ? adapters.runSession
        : null;
    this._recordDecision =
      typeof adapters.recordDecision === 'function'
        ? adapters.recordDecision
        : null;
    this._openCase =
      typeof adapters.openCase === 'function'
        ? adapters.openCase
        : null;
    this._createExport =
      typeof adapters.createExport === 'function'
        ? adapters.createExport
        : null;

    this.render();
  }

  get adapters() {
    return Object.freeze({
      runSession: this._runSession,
      recordDecision: this._recordDecision,
      openCase: this._openCase,
      createExport: this._createExport,
    });
  }

  set session(value) {
    this._session = value || null;
    this.render();
  }

  get session() {
    return this._session;
  }

  set cases(value) {
    this._cases = safeArray(value);
    this.render();
  }

  get cases() {
    return Object.freeze([...this._cases]);
  }

  setLocale(locale) {
    this._locale =
      normalizeFinancialRecoveryLocale(locale);
    this._t =
      createFinancialRecoveryTranslator(
        this._locale,
      );
    this.setAttribute('lang', this._locale);
    this.setAttribute(
      'dir',
      isRtlFinancialRecoveryLocale(this._locale)
        ? 'rtl'
        : 'ltr',
    );
    this.applyTranslations();
    this.render();
  }

  bindEvents() {
    const root = this.shadowRoot;
    const fileInput =
      root.querySelector('#source-files');
    const dropZone =
      root.querySelector('#drop-zone');

    fileInput.addEventListener('change', () => {
      this.setFiles(fileInput.files);
    });

    dropZone.addEventListener('keydown', (event) => {
      if (
        event.key === 'Enter' ||
        event.key === ' '
      ) {
        event.preventDefault();
        fileInput.click();
      }
    });

    for (const eventName of [
      'dragenter',
      'dragover',
    ]) {
      dropZone.addEventListener(
        eventName,
        (event) => {
          event.preventDefault();
          dropZone.classList.add('dragging');
        },
      );
    }

    for (const eventName of [
      'dragleave',
      'drop',
    ]) {
      dropZone.addEventListener(
        eventName,
        (event) => {
          event.preventDefault();
          dropZone.classList.remove('dragging');
        },
      );
    }

    dropZone.addEventListener('drop', (event) => {
      this.setFiles(event.dataTransfer?.files);
    });

    root
      .querySelector('#run-session')
      .addEventListener('click', () =>
        this.handleRunSession(),
      );
    root
      .querySelector('#dialog-close')
      .addEventListener('click', () =>
        root.querySelector('#detail-dialog').close(),
      );

    root
      .querySelector('#tabs')
      .addEventListener('click', (event) => {
        const button = event.target.closest(
          '[data-tab]',
        );

        if (!button) return;

        this._activeTab = button.dataset.tab;
        this.renderTabs();
        this.renderActivePanel();
      });

    root
      .querySelector('#tab-panel')
      .addEventListener('change', (event) => {
        const filter = event.target.dataset.filter;

        if (!filter) return;

        this._filters[filter] = event.target.value;
        this.renderActivePanel();
      });

    root
      .querySelector('#tab-panel')
      .addEventListener('click', (event) => {
        const action = event.target.closest(
          '[data-action]',
        );

        if (!action) return;

        this.handlePanelAction(
          action.dataset.action,
          action.dataset.id,
        );
      });
  }

  applyTranslations() {
    for (const node of this.shadowRoot.querySelectorAll(
      '[data-i18n]',
    )) {
      node.textContent = this._t(
        node.dataset.i18n,
      );
    }
  }

  setFiles(fileList) {
    const allowed = new Set([
      'csv',
      'tsv',
      'xlsx',
    ]);

    this._files = [...(fileList || [])].filter(
      (file) => {
        const extension = file.name
          .split('.')
          .pop()
          .toLowerCase();

        return allowed.has(extension);
      },
    );

    this.shadowRoot.querySelector(
      '#file-count',
    ).textContent = this._files.length
      ? `${this._files.length} ${this._t(
          'workspace.sourceCount',
        ).toLowerCase()}`
      : '';
  }

  async handleRunSession() {
    if (!this._runSession || this._busy) return;

    const asOfDate =
      this.shadowRoot.querySelector(
        '#as-of-date',
      ).value;
    const periodId =
      this.shadowRoot
        .querySelector('#period-id')
        .value.trim();

    this.setBusy(true);

    try {
      this._session = await this._runSession({
        files: Object.freeze([...this._files]),
        asOfDate,
        periodId: periodId || null,
      });

      this.dispatchEvent(
        new CustomEvent(
          'financial-recovery-session',
          {
            detail: { session: this._session },
            bubbles: true,
            composed: true,
          },
        ),
      );
      this.announce(
        this._t('stageState.PERFORMED'),
      );
    } catch (error) {
      this.announce(
        error?.message ||
          this._t('error.generic'),
      );
    } finally {
      this.setBusy(false);
      this.render();
    }
  }

  setBusy(busy) {
    this._busy = busy;
    const button =
      this.shadowRoot.querySelector(
        '#run-session',
      );

    button.disabled = busy || !this._runSession;
    button.textContent = busy
      ? this._t('common.loading')
      : this._t('workspace.runSession');
    this.setAttribute(
      'aria-busy',
      busy ? 'true' : 'false',
    );
  }

  announce(message) {
    this.shadowRoot.querySelector(
      '#live-region',
    ).textContent = text(message);
  }

  render() {
    if (!this.isConnected) return;

    this.applyTranslations();
    this.setBusy(this._busy);
    this.renderStages();
    this.renderSummary();
    this.renderTabs();
    this.renderActivePanel();
  }

  renderStages() {
    const stateByStage =
      this._session?.stageStates || {};
    const strip =
      this.shadowRoot.querySelector(
        '#stage-strip',
      );

    strip.innerHTML = STAGES.map((stage) => {
      const state =
        stateByStage[stage] || 'NOT_STARTED';

      return `
        <div class="stage" data-state="${escapeHtml(state)}">
          <strong>${escapeHtml(this._t(`stage.${stage}`))}</strong>
          <span>${escapeHtml(
            this._t(`stageState.${state}`) ===
              `stageState.${state}`
              ? state
              : this._t(`stageState.${state}`),
          )}</span>
        </div>
      `;
    }).join('');
  }

  renderSummary() {
    const summary =
      this.shadowRoot.querySelector(
        '#summary-grid',
      );
    const metrics = [
      [
        'workspace.sourceCount',
        this._files.length,
      ],
      [
        'workspace.reviewItemCount',
        safeArray(this._session?.reviewQueue)
          .length,
      ],
      [
        'workspace.blockingItemCount',
        this._session?.signOffStatus
          ?.blockingItemCount || 0,
      ],
      [
        'workspace.opportunityCount',
        safeArray(
          this._session?.recoveryAnalysis
            ?.opportunities,
        ).length,
      ],
    ];

    summary.innerHTML = metrics
      .map(
        ([key, value]) => `
          <article class="panel metric">
            <div class="metric-label">${escapeHtml(this._t(key))}</div>
            <div class="metric-value">${escapeHtml(value)}</div>
          </article>
        `,
      )
      .join('');
  }

  renderTabs() {
    const container =
      this.shadowRoot.querySelector('#tabs');

    container.innerHTML = TABS.map(
      ([id, label]) => `
        <button
          class="tab"
          type="button"
          role="tab"
          data-tab="${id}"
          aria-selected="${this._activeTab === id}"
        >${escapeHtml(this._t(label))}</button>
      `,
    ).join('');
  }

  renderActivePanel() {
    const panel =
      this.shadowRoot.querySelector(
        '#tab-panel',
      );

    if (!this._session) {
      panel.innerHTML = `<div class="empty">${escapeHtml(
        this._t('workspace.noSession'),
      )}</div>`;

      return;
    }

    switch (this._activeTab) {
      case 'queue':
        panel.innerHTML = this.renderQueue();
        break;
      case 'workbench':
        this.renderRecoveryWorkbench(panel);
        break;
      case 'opportunities':
        panel.innerHTML =
          this.renderOpportunities();
        break;
      case 'calendar':
        panel.innerHTML =
          this.renderCalendar();
        break;
      case 'scenarios':
        panel.innerHTML =
          this.renderScenarios();
        break;
      case 'suppliers':
        panel.innerHTML =
          this.renderSuppliers();
        break;
      case 'cases':
        panel.innerHTML = this.renderCases();
        break;
      case 'exports':
        panel.innerHTML = this.renderExports();
        break;
      default:
        panel.innerHTML = '';
    }
  }

  renderRecoveryWorkbench(panel) {
    defineRecoveryWorkbenchPanel();
    if (!this._workbenchEl) {
      this._workbenchEl = document.createElement(RECOVERY_WORKBENCH_TAG);
    }
    this._workbenchEl.locale = this._locale;
    const wb = this._workbenchData || {};
    this._workbenchEl.setData({
      scope: wb.scope || this._session?.scope,
      session: wb.session ?? this._session,
      workQueue: wb.workQueue ?? this._session?.workQueue ?? null,
      readinessBoard: wb.readinessBoard ?? this._session?.readinessBoard ?? null,
      communicationDrafts: wb.communicationDrafts ?? this._session?.communicationDrafts ?? [],
      controlRun: wb.controlRun ?? this._session?.controlRun ?? null,
      recurrence: wb.recurrence ?? this._session?.recurrence ?? null,
      actionDrafts: wb.actionDrafts ?? this._session?.actionDrafts ?? [],
      integrationReport: wb.integrationReport ?? this._session?.integrationReport ?? null,
    });
    panel.innerHTML = '';
    panel.append(this._workbenchEl);
  }

  filterToolbar(records) {
    const suppliers = [
      ...new Set(
        records
          .map(
            (record) =>
              record.supplierKey ||
              record.subject?.supplierKey,
          )
          .filter(Boolean),
      ),
    ].sort();
    const currencies = [
      ...new Set(
        records
          .map((record) => record.currency)
          .filter(Boolean),
      ),
    ].sort();
    const states = [
      ...new Set(
        records
          .map(
            (record) =>
              record.reviewState ||
              record.valueState ||
              record.status,
          )
          .filter(Boolean),
      ),
    ].sort();

    const options = (values, selected) =>
      values
        .map(
          (value) =>
            `<option value="${escapeHtml(value)}" ${
              selected === value ? 'selected' : ''
            }>${escapeHtml(value)}</option>`,
        )
        .join('');

    return `
      <div class="toolbar">
        <label>
          ${escapeHtml(this._t('workspace.supplier'))}
          <select data-filter="supplierKey">
            <option value="">${escapeHtml(this._t('workspace.allSuppliers'))}</option>
            ${options(suppliers, this._filters.supplierKey)}
          </select>
        </label>
        <label>
          ${escapeHtml(this._t('workspace.currency'))}
          <select data-filter="currency">
            <option value="">${escapeHtml(this._t('workspace.allCurrencies'))}</option>
            ${options(currencies, this._filters.currency)}
          </select>
        </label>
        <label>
          ${escapeHtml(this._t('workspace.status'))}
          <select data-filter="state">
            <option value="">${escapeHtml(this._t('workspace.allStates'))}</option>
            ${options(states, this._filters.state)}
          </select>
        </label>
      </div>
    `;
  }

  applyFilters(records) {
    return records.filter((record) => {
      const supplierKey =
        record.supplierKey ||
        record.subject?.supplierKey ||
        '';
      const state =
        record.reviewState ||
        record.valueState ||
        record.status ||
        '';

      return (
        (!this._filters.supplierKey ||
          supplierKey ===
            this._filters.supplierKey) &&
        (!this._filters.currency ||
          record.currency ===
            this._filters.currency) &&
        (!this._filters.state ||
          state === this._filters.state)
      );
    });
  }

  renderQueue() {
    const records = safeArray(
      this._session.reviewQueue,
    );
    const filtered =
      this.applyFilters(records);

    if (records.length === 0) {
      return `<div class="empty">${escapeHtml(this._t('workspace.noItems'))}</div>`;
    }

    return `
      ${this.filterToolbar(records)}
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>${escapeHtml(this._t('workspace.priority'))}</th>
              <th>${escapeHtml(this._t('workspace.supplier'))}</th>
              <th>${escapeHtml(this._t('workspace.classification'))}</th>
              <th>${escapeHtml(this._t('workspace.amount'))}</th>
              <th>${escapeHtml(this._t('workspace.status'))}</th>
              <th>${escapeHtml(this._t('workspace.action'))}</th>
            </tr>
          </thead>
          <tbody>
            ${filtered
              .map(
                (item) => `
                  <tr>
                    <td><span class="badge" data-tone="${toneForState(
                      item.priority,
                    )}">${escapeHtml(
                      this._t(`priority.${item.priority}`),
                    )}</span></td>
                    <td>${escapeHtml(item.supplierKey || '—')}</td>
                    <td>${escapeHtml(item.classification || '—')}</td>
                    <td class="money">${escapeHtml(
                      formatMinor(item.amount, this._locale),
                    )}</td>
                    <td>${escapeHtml(
                      this._t(`reviewState.${item.reviewState}`),
                    )}</td>
                    <td>
                      <button type="button" data-action="review" data-id="${escapeHtml(
                        item.queueItemId,
                      )}">${escapeHtml(this._t('workspace.openReview'))}</button>
                    </td>
                  </tr>
                `,
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  renderOpportunities() {
    const records = safeArray(
      this._session.recoveryAnalysis
        ?.opportunities,
    );
    const filtered =
      this.applyFilters(records);

    if (records.length === 0) {
      return `<div class="empty">${escapeHtml(this._t('workspace.noItems'))}</div>`;
    }

    return `
      ${this.filterToolbar(records)}
      <div class="card-list">
        ${filtered
          .map(
            (opportunity) => `
              <article class="card">
                <h3>${escapeHtml(opportunity.type || opportunity.opportunityId)}</h3>
                <dl>
                  <dt>${escapeHtml(this._t('workspace.supplier'))}</dt>
                  <dd>${escapeHtml(opportunity.supplierKey || '—')}</dd>
                  <dt>${escapeHtml(this._t('workspace.amount'))}</dt>
                  <dd class="money">${escapeHtml(
                    formatMinor(opportunity.amount, this._locale),
                  )}</dd>
                  <dt>${escapeHtml(this._t('workspace.status'))}</dt>
                  <dd>${escapeHtml(
                    this._t(`valueState.${opportunity.valueState}`),
                  )}</dd>
                </dl>
                <div class="card-actions">
                  <button type="button" data-action="evidence" data-id="${escapeHtml(
                    opportunity.opportunityId,
                  )}">${escapeHtml(this._t('workspace.openEvidence'))}</button>
                  <button
                    type="button"
                    data-action="open-case"
                    data-id="${escapeHtml(opportunity.opportunityId)}"
                    ${this._openCase ? '' : 'disabled'}
                  >${escapeHtml(this._t('workspace.openCase'))}</button>
                </div>
              </article>
            `,
          )
          .join('')}
      </div>
    `;
  }

  renderCalendar() {
    const records = safeArray(
      this._session.paymentCalendar?.items,
    );
    const filtered =
      this.applyFilters(records);

    if (records.length === 0) {
      return `<div class="empty">${escapeHtml(this._t('workspace.noItems'))}</div>`;
    }

    return `
      ${this.filterToolbar(records)}
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>${escapeHtml(this._t('workspace.dueDate'))}</th>
              <th>${escapeHtml(this._t('workspace.supplier'))}</th>
              <th>${escapeHtml(this._t('workspace.reference'))}</th>
              <th>${escapeHtml(this._t('workspace.amount'))}</th>
              <th>${escapeHtml(this._t('discount.net'))}</th>
              <th>${escapeHtml(this._t('workspace.status'))}</th>
            </tr>
          </thead>
          <tbody>
            ${filtered
              .map(
                (item) => `
                  <tr>
                    <td>${escapeHtml(item.dueDate || '—')}</td>
                    <td>${escapeHtml(item.supplierKey || '—')}</td>
                    <td>${escapeHtml(item.reference || '—')}</td>
                    <td class="money">${escapeHtml(
                      formatMinor(item.openAmount, this._locale),
                    )}</td>
                    <td class="money">${escapeHtml(
                      formatMinor(item.bestDiscountNetBenefit, this._locale),
                    )}</td>
                    <td><span class="badge" data-tone="${
                      item.disputed || item.recoveryHold
                        ? 'warning'
                        : 'neutral'
                    }">${escapeHtml(item.timingBucket)}</span></td>
                  </tr>
                `,
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  renderScenarios() {
    const scenarios = safeArray(
      this._session.scenarioAnalysis
        ?.scenarios,
    );

    if (scenarios.length === 0) {
      return `<div class="empty">${escapeHtml(
        this._t('workspace.cashNotModelled'),
      )}</div>`;
    }

    return `
      <div class="notice">${escapeHtml(
        this._t('scenario.simulationOnly'),
      )}</div>
      <div class="card-list">
        ${scenarios
          .map(
            (scenario) => `
              <article class="card">
                <h3>${escapeHtml(
                  this.scenarioLabel(scenario.scenarioType),
                )}</h3>
                <dl>
                  ${safeArray(scenario.currencySummaries)
                    .map(
                      (summary) => `
                        <dt>${escapeHtml(
                          `${this._t('scenario.outflow')} (${summary.currency})`,
                        )}</dt>
                        <dd class="money">${escapeHtml(
                          formatMinor(summary.projectedOutflow, this._locale),
                        )}</dd>
                        <dt>${escapeHtml(this._t('discount.net'))}</dt>
                        <dd class="money">${escapeHtml(
                          formatMinor(
                            summary.simulatedDiscountBenefit,
                            this._locale,
                          ),
                        )}</dd>
                      `,
                    )
                    .join('')}
                  <dt>${escapeHtml(this._t('workspace.status'))}</dt>
                  <dd><span class="badge" data-tone="${toneForState(
                    scenario.liquidity?.coverageState,
                  )}">${escapeHtml(
                    scenario.liquidity?.coverageState ||
                      this._t('scenario.notModelled'),
                  )}</span></dd>
                </dl>
              </article>
            `,
          )
          .join('')}
      </div>
    `;
  }

  scenarioLabel(type) {
    const keys = {
      AP_OUTFLOW_BASELINE: 'scenario.baseline',
      PAY_ON_DUE_DATE: 'scenario.dueDate',
      CAPTURE_ELIGIBLE_DISCOUNTS:
        'scenario.discount',
      DEFER_WITHIN_TERMS: 'scenario.defer',
      REVIEW_AND_HOLD_DISPUTED:
        'scenario.reviewHold',
      CUSTOM_PLANNED_PAYMENTS:
        'scenario.custom',
    };

    return this._t(keys[type] || type);
  }

  renderSuppliers() {
    const suppliers = safeArray(
      this._session.supplierPortfolio
        ?.suppliers,
    );

    if (suppliers.length === 0) {
      return `<div class="empty">${escapeHtml(this._t('workspace.noItems'))}</div>`;
    }

    return `
      <div class="notice">${escapeHtml(
        this._t('supplier.noCompositeScore'),
      )}</div>
      <div class="card-list">
        ${suppliers
          .map(
            (supplier) => `
              <article class="card">
                <h3>${escapeHtml(supplier.supplierKey)}</h3>
                <dl>
                  <dt>${escapeHtml(this._t('workspace.reviewItemCount'))}</dt>
                  <dd>${escapeHtml(supplier.unresolvedCount)}</dd>
                  <dt>${escapeHtml(this._t('workspace.opportunityCount'))}</dt>
                  <dd>${escapeHtml(supplier.recurringPatternCount)}</dd>
                  <dt>${escapeHtml(this._t('supplier.evidenceStrength'))}</dt>
                  <dd>${escapeHtml(supplier.reportableIndicatorCount)}</dd>
                </dl>
                <div class="card-actions">
                  <button type="button" data-action="supplier" data-id="${escapeHtml(
                    supplier.supplierProfileId,
                  )}">${escapeHtml(this._t('workspace.openEvidence'))}</button>
                </div>
              </article>
            `,
          )
          .join('')}
      </div>
    `;
  }

  renderCases() {
    if (this._cases.length === 0) {
      return `<div class="empty">${escapeHtml(this._t('workspace.noItems'))}</div>`;
    }

    return `
      <div class="card-list">
        ${this._cases
          .map((caseRecord) => {
            const projection =
              caseRecord.currentProjection ||
              caseRecord;

            return `
              <article class="card">
                <h3>${escapeHtml(caseRecord.title || projection.caseId)}</h3>
                <dl>
                  <dt>${escapeHtml(this._t('workspace.supplier'))}</dt>
                  <dd>${escapeHtml(projection.supplierKey || '—')}</dd>
                  <dt>${escapeHtml(this._t('workspace.status'))}</dt>
                  <dd>${escapeHtml(projection.status || '—')}</dd>
                  <dt>${escapeHtml(this._t('case.requested'))}</dt>
                  <dd class="money">${escapeHtml(
                    formatMinor(
                      projection.caseFinancialTruth?.requestedFromSupplier,
                      this._locale,
                    ),
                  )}</dd>
                  <dt>${escapeHtml(this._t('case.accepted'))}</dt>
                  <dd class="money">${escapeHtml(
                    formatMinor(
                      projection.caseFinancialTruth?.supplierAcceptedCredit,
                      this._locale,
                    ),
                  )}</dd>
                  <dt>${escapeHtml(this._t('case.recovered'))}</dt>
                  <dd class="money">${escapeHtml(
                    formatMinor(
                      projection.caseFinancialTruth?.cashRecoveredBankSupported,
                      this._locale,
                    ),
                  )}</dd>
                </dl>
                <div class="card-actions">
                  <button type="button" data-action="case" data-id="${escapeHtml(
                    projection.caseId,
                  )}">${escapeHtml(this._t('case.events'))}</button>
                </div>
              </article>
            `;
          })
          .join('')}
      </div>
    `;
  }

  renderExports() {
    return `
      <div class="card">
        <h3>${escapeHtml(this._t('workspace.exports'))}</h3>
        <p>${escapeHtml(this._t('export.localOnly'))}</p>
        <div class="card-actions">
          <button
            class="primary"
            type="button"
            data-action="export"
            data-id="${escapeHtml(this._session.sessionId)}"
          >${escapeHtml(this._t('workspace.exportBundle'))}</button>
        </div>
      </div>
    `;
  }

  handlePanelAction(action, id) {
    if (action === 'review') {
      this.openReviewDialog(id);
    } else if (action === 'evidence') {
      this.openOpportunityEvidence(id);
    } else if (action === 'open-case') {
      this.handleOpenCase(id);
    } else if (action === 'supplier') {
      this.openSupplierDialog(id);
    } else if (action === 'case') {
      this.openCaseDialog(id);
    } else if (action === 'export') {
      this.handleExport();
    }
  }

  openDialog(title, body, footer = '') {
    const dialog =
      this.shadowRoot.querySelector(
        '#detail-dialog',
      );

    this.shadowRoot.querySelector(
      '#dialog-title',
    ).textContent = title;
    this.shadowRoot.querySelector(
      '#dialog-body',
    ).innerHTML = body;
    this.shadowRoot.querySelector(
      '#dialog-footer',
    ).innerHTML = footer;

    dialog.showModal();
  }

  openReviewDialog(queueItemId) {
    const item = safeArray(
      this._session.reviewQueue,
    ).find(
      (candidate) =>
        candidate.queueItemId === queueItemId,
    );

    if (!item) return;

    const actions =
      item.subject.subjectType ===
      REVIEW_SUBJECT_TYPE.RECONCILIATION_MATCH
        ? [
            [
              REVIEW_DECISION_ACTION.CONFIRM_MATCH,
              'review.confirmMatch',
            ],
            [
              REVIEW_DECISION_ACTION.REJECT_MATCH,
              'review.rejectMatch',
            ],
            [
              REVIEW_DECISION_ACTION.KEEP_AMBIGUOUS,
              'review.keepAmbiguous',
            ],
          ]
        : item.subject.subjectType ===
            REVIEW_SUBJECT_TYPE
              .RECOVERY_OPPORTUNITY
          ? [
              [
                REVIEW_DECISION_ACTION
                  .APPROVE_RECOVERY_ACTION,
                'review.approveRecovery',
              ],
              [
                REVIEW_DECISION_ACTION
                  .REJECT_RECOVERY_ACTION,
                'review.rejectRecovery',
              ],
              [
                REVIEW_DECISION_ACTION
                  .REQUEST_EVIDENCE,
                'review.requestEvidence',
              ],
            ]
          : [
              [
                REVIEW_DECISION_ACTION
                  .ACCEPT_EXCEPTION,
                'review.acceptException',
              ],
              [
                REVIEW_DECISION_ACTION
                  .REJECT_EXCEPTION,
                'review.rejectException',
              ],
              [
                REVIEW_DECISION_ACTION
                  .REQUEST_EVIDENCE,
                'review.requestEvidence',
              ],
              [
                REVIEW_DECISION_ACTION
                  .REQUEST_INTERNAL_REVIEW,
                'review.internalReview',
              ],
              [
                REVIEW_DECISION_ACTION
                  .DEFER_DECISION,
                'review.defer',
              ],
              [
                REVIEW_DECISION_ACTION
                  .RESOLVE_NO_FINANCIAL_IMPACT,
                'review.noFinancialImpact',
              ],
            ];

    const body = `
      <dl>
        <dt>${escapeHtml(this._t('workspace.classification'))}</dt>
        <dd>${escapeHtml(item.classification || '—')}</dd>
        <dt>${escapeHtml(this._t('workspace.amount'))}</dt>
        <dd>${escapeHtml(formatMinor(item.amount, this._locale))}</dd>
        <dt>${escapeHtml(this._t('workspace.status'))}</dt>
        <dd>${escapeHtml(this._t(`reviewState.${item.reviewState}`))}</dd>
      </dl>
      <label>
        ${escapeHtml(this._t('common.rationale'))}
        <textarea id="decision-rationale"></textarea>
      </label>
      <div id="decision-error" class="error" role="alert"></div>
    `;
    const footer = `
      ${actions
        .map(
          ([decisionAction, label]) => `
            <button
              type="button"
              data-decision-action="${escapeHtml(decisionAction)}"
              ${this._recordDecision ? '' : 'disabled'}
            >${escapeHtml(this._t(label))}</button>
          `,
        )
        .join('')}
    `;

    this.openDialog(
      this._t('review.title'),
      body,
      footer,
    );

    this.shadowRoot
      .querySelector('#dialog-footer')
      .querySelectorAll(
        '[data-decision-action]',
      )
      .forEach((button) => {
        button.addEventListener(
          'click',
          () =>
            this.submitDecision(
              item,
              button.dataset.decisionAction,
            ),
        );
      });
  }

  async submitDecision(item, action) {
    const rationale =
      this.shadowRoot
        .querySelector('#decision-rationale')
        .value.trim();
    const errorNode =
      this.shadowRoot.querySelector(
        '#decision-error',
      );

    if (!rationale) {
      errorNode.textContent = this._t(
        'review.requiresRationale',
      );

      return;
    }

    if (!this._recordDecision) return;

    try {
      const result =
        await this._recordDecision({
          subject: item.subject,
          action,
          rationale,
          expectedSubjectRevision:
            item.subjectRevision,
        });

      this.dispatchEvent(
        new CustomEvent(
          'financial-recovery-review-decision',
          {
            detail: result,
            bubbles: true,
            composed: true,
          },
        ),
      );
      this.shadowRoot
        .querySelector('#detail-dialog')
        .close();
      this.announce(
        this._t('review.savedLocally'),
      );
    } catch (error) {
      errorNode.textContent =
        error?.code ===
        'ERR_REVIEW_CONCURRENT_MODIFICATION'
          ? this._t('review.concurrentChange')
          : error?.message ||
            this._t('error.generic');
    }
  }

  openOpportunityEvidence(opportunityId) {
    const opportunity = safeArray(
      this._session.recoveryAnalysis
        ?.opportunities,
    ).find(
      (candidate) =>
        candidate.opportunityId ===
        opportunityId,
    );

    if (!opportunity) return;

    const evidence = safeArray(
      opportunity.evidence,
    );

    this.openDialog(
      opportunity.type || opportunityId,
      `
        <p><strong>${escapeHtml(
          this._t(`valueState.${opportunity.valueState}`),
        )}</strong></p>
        <p class="money">${escapeHtml(
          formatMinor(opportunity.amount, this._locale),
        )}</p>
        <ul class="evidence-list">
          ${
            evidence.length > 0
              ? evidence
                  .map(
                    (reference) => `
                      <li>
                        <strong>${escapeHtml(
                          reference.filename ||
                            reference.sourceId ||
                            reference.evidenceId ||
                            'Evidence',
                        )}</strong>
                        <div>${escapeHtml(
                          reference.rowNumber !== null &&
                            reference.rowNumber !== undefined
                            ? `row ${reference.rowNumber}`
                            : '',
                        )}</div>
                        <div>${escapeHtml(
                          reference.sourceSha256
                            ? `sha256:${reference.sourceSha256}`
                            : '',
                        )}</div>
                      </li>
                    `,
                  )
                  .join('')
              : `<li>${escapeHtml(this._t('common.none'))}</li>`
          }
        </ul>
        <h3>${escapeHtml(this._t('workspace.limitations'))}</h3>
        <ul>
          ${safeArray(opportunity.limitations)
            .map(
              (limitation) =>
                `<li>${escapeHtml(limitation)}</li>`,
            )
            .join('')}
        </ul>
      `,
    );
  }

  async handleOpenCase(opportunityId) {
    if (!this._openCase) return;

    const opportunity = safeArray(
      this._session.recoveryAnalysis
        ?.opportunities,
    ).find(
      (candidate) =>
        candidate.opportunityId ===
        opportunityId,
    );

    if (!opportunity) return;

    try {
      const caseRecord =
        await this._openCase({ opportunity });

      this._cases = [
        ...this._cases.filter(
          (item) =>
            item.caseId !== caseRecord.caseId,
        ),
        caseRecord,
      ];
      this.dispatchEvent(
        new CustomEvent(
          'financial-recovery-case-opened',
          {
            detail: { caseRecord },
            bubbles: true,
            composed: true,
          },
        ),
      );
      this.renderActivePanel();
    } catch (error) {
      this.announce(
        error?.message ||
          this._t('error.generic'),
      );
    }
  }

  openSupplierDialog(profileId) {
    const profile = safeArray(
      this._session.supplierPortfolio
        ?.profiles,
    ).find(
      (candidate) =>
        candidate.supplierProfileId === profileId,
    );

    if (!profile) return;

    this.openDialog(
      profile.supplierKey,
      `
        <div class="notice">${escapeHtml(
          this._t('supplier.neutralNotice'),
        )}</div>
        <div class="card-list">
          ${safeArray(profile.indicators)
            .map(
              (indicator) => `
                <article class="card">
                  <h3>${escapeHtml(
                    this.indicatorLabel(indicator.indicator),
                  )}</h3>
                  <dl>
                    <dt>${escapeHtml(this._t('supplier.sampleSize'))}</dt>
                    <dd>${escapeHtml(indicator.sampleSize ?? 0)}</dd>
                    <dt>${escapeHtml(this._t('supplier.evidenceStrength'))}</dt>
                    <dd>${escapeHtml(indicator.evidenceStrength || '—')}</dd>
                    ${
                      indicator.point !== null &&
                      indicator.point !== undefined
                        ? `
                          <dt>${escapeHtml(this._t('supplier.interval'))}</dt>
                          <dd>${escapeHtml(
                            `${Math.round(
                              indicator.confidenceInterval95.lower * 100,
                            )}%–${Math.round(
                              indicator.confidenceInterval95.upper * 100,
                            )}%`,
                          )}</dd>
                        `
                        : ''
                    }
                  </dl>
                </article>
              `,
            )
            .join('')}
        </div>
      `,
    );
  }

  indicatorLabel(indicator) {
    const labels = {
      STATEMENT_LINE_AGREEMENT:
        'supplier.statementAgreement',
      PAYMENT_TIMELINESS:
        'supplier.paymentTimeliness',
      CREDIT_NOTE_FOLLOW_THROUGH:
        'supplier.creditFollowThrough',
      DUPLICATE_OBLIGATION_FREQUENCY:
        'supplier.duplicateFrequency',
      UNRESOLVED_ITEM_AGING:
        'supplier.unresolvedAging',
      PRICE_VARIANCE_TREND:
        'supplier.priceVariance',
      QUANTITY_VARIANCE_TREND:
        'supplier.quantityVariance',
      RECOVERY_RESPONSIVENESS:
        'supplier.recoveryResponsiveness',
    };

    return this._t(labels[indicator] || indicator);
  }

  openCaseDialog(caseId) {
    const caseRecord = this._cases.find(
      (candidate) =>
        candidate.caseId === caseId ||
        candidate.currentProjection?.caseId ===
          caseId,
    );

    if (!caseRecord) return;

    this.openDialog(
      caseRecord.title ||
        this._t('case.title'),
      `
        <ol class="evidence-list">
          ${safeArray(caseRecord.events)
            .map(
              (event) => `
                <li>
                  <strong>${escapeHtml(event.eventType)}</strong>
                  <div>${escapeHtml(event.occurredAt)}</div>
                  <div>${escapeHtml(event.rationale)}</div>
                </li>
              `,
            )
            .join('')}
        </ol>
      `,
    );
  }

  async handleExport() {
    try {
      const bundle = this._createExport
        ? await this._createExport({
            session: this._session,
            locale: this._locale,
          })
        : buildSessionExportBundle({
            scope: this._session.scope,
            session: this._session,
            translate: this._t,
          });

      for (const file of safeArray(
        bundle.files,
      )) {
        const mime =
          file.format === 'JSON'
            ? 'application/json;charset=utf-8'
            : file.format === 'CSV'
              ? 'text/csv;charset=utf-8'
              : 'text/plain;charset=utf-8';

        downloadText(
          file.filename,
          file.content,
          mime,
        );
      }

      this.dispatchEvent(
        new CustomEvent(
          'financial-recovery-export',
          {
            detail: {
              exportBundleId:
                bundle.exportBundleId,
            },
            bubbles: true,
            composed: true,
          },
        ),
      );
    } catch (error) {
      this.announce(
        error?.message ||
          this._t('error.export'),
      );
    }
  }
}

if (
  typeof customElements !== 'undefined' &&
  !customElements.get(
    'financial-recovery-workspace',
  )
) {
  customElements.define(
    'financial-recovery-workspace',
    FinancialRecoveryWorkspace,
  );
}
