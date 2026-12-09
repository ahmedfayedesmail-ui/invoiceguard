// InvoiceGuard Financial Recovery & Working-Capital Intelligence
// Gestoría Portfolio UI panel.
//
// Reads aggregates produced by gestoria-portfolio-recovery.js. The panel has no
// network calls, uses textContent for every imported value, and renders
// unauthorized clients as counts only.
//
// Events emitted:
//   portfolio-panel:view-changed     - active tab changed
//   portfolio-panel:client-opened    - user requested to open a client workspace
//   portfolio-panel:refresh          - host should recompute the snapshot
//   portfolio-panel:export-requested - host should produce an export file

import { normalizeScope } from '../contracts.js';
import { formatExactMoney } from '../supplier-communication-templates.js';
import {
  isRtlPortfolioLocale,
  normalizePortfolioLocale,
  translatePortfolio,
} from '../i18n/gestoria-portfolio-keys.js';

export const GESTORIA_PORTFOLIO_TAG = 'invoiceguard-gestoria-portfolio';

export const PORTFOLIO_PANEL_VIEW = Object.freeze({
  OVERVIEW: 'OVERVIEW',
  CLIENTS: 'CLIENTS',
  WORKLOAD: 'WORKLOAD',
  SIGN_OFF: 'SIGN_OFF',
  TREND: 'TREND',
  EXPORT: 'EXPORT',
});

export const PORTFOLIO_PANEL_EVENT = Object.freeze({
  VIEW_CHANGED: 'portfolio-panel:view-changed',
  CLIENT_OPENED: 'portfolio-panel:client-opened',
  REFRESH: 'portfolio-panel:refresh',
  EXPORT_REQUESTED: 'portfolio-panel:export-requested',
  LOCALE_CHANGED: 'portfolio-panel:locale-changed',
});

const STATUS_TONE = Object.freeze({
  UNAUTHORIZED: 'tone-low',
  NO_SESSION: 'tone-low',
  IN_PROGRESS: 'tone-ok',
  REVIEW_PENDING: 'tone-high',
  SIGNED_OFF: 'tone-ok',
  REOPENED: 'tone-medium',
  STALE: 'tone-critical',
});

const URGENCY_TONE = Object.freeze({
  URGENT_LAPSED: 'tone-critical',
  URGENT_NOW: 'tone-critical',
  APPROACHING: 'tone-high',
  COMFORTABLE: 'tone-ok',
  UNKNOWN: 'tone-low',
});

const STYLES = `
  :host { display: block; color: var(--ig-fg, #1b2330); background: var(--ig-bg, #fff); }
  * { box-sizing: border-box; }
  .root { display: flex; flex-direction: column; gap: 12px; padding: 12px; }
  .row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .spacer { flex: 1 1 auto; }
  h2 { font-size: 1.05rem; margin: 0; }
  h3 { font-size: 0.95rem; margin: 12px 0 4px; }
  .muted { color: var(--ig-muted-color, #5b6878); font-size: 0.82rem; }
  .banner { border: 1px solid var(--ig-border-color, #d9e0ea); border-inline-start-width: 4px; border-radius: 6px; padding: 8px 10px; font-size: 0.82rem; background: #f7f9fc; }
  .banner.info { border-inline-start-color: #44536a; }
  .banner.warn { border-inline-start-color: #a1540b; }
  nav[role="tablist"] { display: flex; flex-wrap: wrap; gap: 4px; border-bottom: 1px solid var(--ig-border-color, #d9e0ea); }
  button { font: inherit; cursor: pointer; border: 1px solid var(--ig-border-color, #d9e0ea); background: #fff; border-radius: 6px; padding: 5px 10px; }
  button[role="tab"] { border: none; border-bottom: 2px solid transparent; border-radius: 0; padding: 7px 12px; }
  button[role="tab"][aria-selected="true"] { border-bottom-color: currentColor; font-weight: 600; }
  button[disabled] { opacity: 0.55; cursor: not-allowed; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 8px; }
  .card { border: 1px solid var(--ig-border-color, #d9e0ea); border-radius: 8px; padding: 10px; }
  .card .value { font-size: 1.15rem; font-variant-numeric: tabular-nums; }
  table { width: 100%; border-collapse: collapse; font-size: 0.82rem; }
  caption { text-align: start; font-size: 0.8rem; color: var(--ig-muted-color, #5b6878); padding-bottom: 4px; }
  th, td { border-bottom: 1px solid var(--ig-border-color, #d9e0ea); padding: 6px 8px; text-align: start; vertical-align: top; }
  th { font-weight: 600; background: #f7f9fc; position: sticky; top: 0; }
  td.num { text-align: end; font-variant-numeric: tabular-nums; }
  .chip { display: inline-block; border: 1px solid currentColor; border-radius: 999px; padding: 1px 8px; font-size: 0.72rem; white-space: nowrap; }
  .tone-critical { color: #b3261e; }
  .tone-high { color: #a1540b; }
  .tone-medium { color: #6b5a12; }
  .tone-ok { color: #1c6b45; }
  .tone-low { color: #44536a; }
  .empty { padding: 14px; text-align: center; color: var(--ig-muted-color, #5b6878); font-size: 0.85rem; }
`;

function safeArray(value) {
  return Array.isArray(value) ? value : [];
}

function element(tag, props = {}, children = []) {
  const node = document.createElement(tag);

  for (const [key, value] of Object.entries(props)) {
    if (value === null || value === undefined) continue;

    if (key === 'class') node.className = String(value);
    else if (key === 'text') node.textContent = String(value);
    else if (key === 'disabled' || key === 'checked') node[key] = Boolean(value);
    else if (key === 'role' || key === 'dir' || key === 'lang')
      node.setAttribute(key, String(value));
    else if (key.startsWith('aria'))
      node.setAttribute(
        key.replace(/^aria([A-Z])/, (match, letter) => `aria-${letter.toLowerCase()}`),
        String(value),
      );
    else node.setAttribute(key, String(value));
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

function dateOnly(value) {
  const text = String(value ?? '');

  return text ? text.slice(0, 10) : '—';
}

export class GestoriaPortfolioPanel extends HTMLElement {
  #shadow;

  #firmScope = null;

  #snapshot = null;

  #workloadDigest = null;

  #periodSignOffStatus = null;

  #trend = null;

  #locale = 'en';

  #view = PORTFOLIO_PANEL_VIEW.OVERVIEW;

  #scopeError = null;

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

  get locale() {
    return this.#locale;
  }

  set locale(value) {
    this.#locale = normalizePortfolioLocale(value);
    this.#render();
  }

  get view() {
    return this.#view;
  }

  set view(value) {
    if (Object.values(PORTFOLIO_PANEL_VIEW).includes(value)) {
      this.#view = value;
      this.#render();
    }
  }

  setData({
    firmScope,
    portfolioSnapshot = null,
    workloadDigest = null,
    periodSignOffStatus = null,
    trend = null,
  } = {}) {
    this.#scopeError = null;

    try {
      const firm = normalizeScope(firmScope);

      if (portfolioSnapshot?.firmScope?.tenantId) {
        if (portfolioSnapshot.firmScope.tenantId !== firm.tenantId) {
          throw new Error('ERR_PORTFOLIO_PANEL_TENANT_MISMATCH');
        }
      }

      for (const [label, record] of [
        ['workloadDigest', workloadDigest],
        ['periodSignOffStatus', periodSignOffStatus],
        ['trend', trend],
      ]) {
        if (record?.firmScope?.tenantId && record.firmScope.tenantId !== firm.tenantId) {
          throw new Error(`ERR_PORTFOLIO_PANEL_TENANT_MISMATCH_${label}`);
        }
      }

      this.#firmScope = firm;
    } catch (error) {
      this.#scopeError = error?.message || 'ERR_SCOPE';
    }

    this.#snapshot = portfolioSnapshot;
    this.#workloadDigest = workloadDigest;
    this.#periodSignOffStatus = periodSignOffStatus;
    this.#trend = trend;
    this.#render();
  }

  #t(key, variables) {
    return translatePortfolio(this.#locale, key, variables);
  }

  #emit(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  #render() {
    const shadow = this.#shadow;

    shadow.textContent = '';
    shadow.append(element('style', { text: STYLES }));

    const root = element('div', {
      class: 'root',
      dir: isRtlPortfolioLocale(this.#locale) ? 'rtl' : 'ltr',
      lang: this.#locale,
    });

    root.append(this.#renderHeader());

    if (this.#scopeError) {
      root.append(
        element('div', { class: 'banner warn' }, [
          element('strong', {
            text: this.#t('portfolio.scopeErrorTitle'),
          }),
          element('p', { class: 'muted', text: this.#scopeError }),
        ]),
      );
      shadow.append(root);

      return;
    }

    root.append(
      element('div', { class: 'banner info' }, [
        element('strong', { text: this.#t('portfolio.scopeIsolation') }),
      ]),
    );

    if (this.#snapshot?.unauthorizedClientCount > 0) {
      root.append(
        element('div', { class: 'banner warn' }, [
          element('span', {
            text: this.#t('portfolio.unauthorizedHidden', {
              count: this.#snapshot.unauthorizedClientCount,
            }),
          }),
        ]),
      );
    }

    root.append(this.#renderTabs());
    root.append(this.#renderActiveView());
    shadow.append(root);
  }

  #renderHeader() {
    const header = element('div', { class: 'row' });

    header.append(
      element('div', {}, [
        element('h2', { text: this.#t('portfolio.title') }),
        element('p', {
          class: 'muted',
          text: this.#firmScope
            ? this.#t('portfolio.firmLine', { tenant: this.#firmScope.tenantId })
            : '',
        }),
        this.#snapshot
          ? element('p', {
              class: 'muted',
              text: this.#t('portfolio.asOf', { date: dateOnly(this.#snapshot.asOfDate) }),
            })
          : null,
        this.#snapshot?.preparedByPrincipalId
          ? element('p', {
              class: 'muted',
              text: this.#t('portfolio.preparedBy', {
                principal: this.#snapshot.preparedByPrincipalId,
              }),
            })
          : null,
      ]),
    );
    header.append(element('div', { class: 'spacer' }));

    const localeGroup = element('div', { class: 'row' });

    for (const locale of ['en', 'es', 'ar']) {
      const button = element('button', {
        type: 'button',
        text: locale.toUpperCase(),
        ariaPressed: this.#locale === locale ? 'true' : 'false',
      });

      button.addEventListener('click', () => {
        this.#locale = locale;
        this.#emit(PORTFOLIO_PANEL_EVENT.LOCALE_CHANGED, { locale });
        this.#render();
      });

      localeGroup.append(button);
    }

    header.append(localeGroup);

    const refresh = element('button', {
      type: 'button',
      text: this.#t('portfolio.refresh'),
    });

    refresh.addEventListener('click', () => {
      this.#emit(PORTFOLIO_PANEL_EVENT.REFRESH, { firmScope: this.#firmScope });
    });

    header.append(refresh);

    return header;
  }

  #renderTabs() {
    const nav = element('nav', { role: 'tablist', ariaLabel: this.#t('portfolio.title') });

    const tabs = [
      [PORTFOLIO_PANEL_VIEW.OVERVIEW, 'portfolio.tab.overview'],
      [PORTFOLIO_PANEL_VIEW.CLIENTS, 'portfolio.tab.clients'],
      [PORTFOLIO_PANEL_VIEW.WORKLOAD, 'portfolio.tab.workload'],
      [PORTFOLIO_PANEL_VIEW.SIGN_OFF, 'portfolio.tab.signOff'],
      [PORTFOLIO_PANEL_VIEW.TREND, 'portfolio.tab.trend'],
      [PORTFOLIO_PANEL_VIEW.EXPORT, 'portfolio.tab.export'],
    ];

    for (const [view, key] of tabs) {
      const button = element('button', {
        type: 'button',
        role: 'tab',
        ariaSelected: this.#view === view ? 'true' : 'false',
        text: this.#t(key),
      });

      button.addEventListener('click', () => {
        this.#view = view;
        this.#emit(PORTFOLIO_PANEL_EVENT.VIEW_CHANGED, { view });
        this.#render();
      });

      nav.append(button);
    }

    return nav;
  }

  #renderActiveView() {
    const container = element('div', { role: 'tabpanel' });

    switch (this.#view) {
      case PORTFOLIO_PANEL_VIEW.CLIENTS:
        container.append(this.#renderClientsView());
        break;
      case PORTFOLIO_PANEL_VIEW.WORKLOAD:
        container.append(this.#renderWorkloadView());
        break;
      case PORTFOLIO_PANEL_VIEW.SIGN_OFF:
        container.append(this.#renderSignOffView());
        break;
      case PORTFOLIO_PANEL_VIEW.TREND:
        container.append(this.#renderTrendView());
        break;
      case PORTFOLIO_PANEL_VIEW.EXPORT:
        container.append(this.#renderExportView());
        break;
      case PORTFOLIO_PANEL_VIEW.OVERVIEW:
      default:
        container.append(this.#renderOverviewView());
        break;
    }

    return container;
  }

  #emptyState(key) {
    return element('div', { class: 'empty', text: this.#t(key) });
  }

  #renderOverviewView() {
    const wrapper = element('section');

    if (!this.#snapshot) {
      wrapper.append(this.#emptyState('portfolio.empty.clients'));

      return wrapper;
    }

    const snapshot = this.#snapshot;
    const workload = snapshot.workload;
    const coverage = snapshot.portfolioCoverage.averageClaimReadyPercentageByCount;

    const cards = element('div', { class: 'grid' }, [
      this.#kpi('portfolio.kpi.clients', snapshot.clientCount),
      this.#kpi('portfolio.kpi.authorized', snapshot.authorizedClientCount),
      this.#kpi('portfolio.kpi.unauthorized', snapshot.unauthorizedClientCount),
      this.#kpi('portfolio.kpi.workItems', workload.workItemCount),
      this.#kpi('portfolio.kpi.openCases', workload.openCases),
      this.#kpi('portfolio.kpi.openFindings', workload.openControlFindings),
      this.#kpi('portfolio.kpi.highSeverity', workload.highSeverityOpenControlFindings),
      this.#kpi('portfolio.kpi.pendingDrafts', workload.pendingCommunicationDrafts),
      this.#kpi(
        'portfolio.kpi.coverage',
        coverage === null ? '—' : `${coverage}%`,
      ),
    ]);

    wrapper.append(cards);
    wrapper.append(element('h3', { text: this.#t('portfolio.values.heading') }));

    if (safeArray(snapshot.valueCategoryTotals).length === 0) {
      wrapper.append(this.#emptyState('portfolio.empty.clients'));
    } else {
      const table = element('table');
      const headRow = element('tr');

      for (const key of [
        'portfolio.values.heading',
        'portfolio.col.workItems',
      ]) {
        // single header line not needed; use value-specific headers below
        void key;
      }

      const head = element('tr');

      head.append(element('th', { text: this.#t('portfolio.values.heading') }));
      head.append(element('th', { class: 'num', text: this.#t('portfolio.col.workItems') }));
      table.append(element('thead', {}, [head]));

      const body = element('tbody');

      for (const entry of snapshot.valueCategoryTotals) {
        const row = element('tr');

        row.append(
          element('td', {}, [
            chip(
              this.#t(`portfolio.values.category.${entry.category}`),
              entry.category === 'POTENTIAL_EXPOSURE' ? 'tone-high' : 'tone-ok',
            ),
            document.createTextNode(' '),
            element('span', { text: formatExactMoney(entry.amount, this.#locale) }),
          ]),
        );
        row.append(element('td', { class: 'num', text: String(entry.itemCount) }));
        body.append(row);
      }

      table.append(body);
      wrapper.append(table);
    }

    wrapper.append(
      element('p', { class: 'muted', text: this.#t('portfolio.values.notice') }),
    );

    for (const limitation of safeArray(snapshot.limitations)) {
      wrapper.append(element('p', { class: 'muted', text: String(limitation) }));
    }

    return wrapper;
  }

  #kpi(key, value) {
    return element('div', { class: 'card' }, [
      element('div', { class: 'muted', text: this.#t(key) }),
      element('div', { class: 'value', text: String(value ?? '—') }),
    ]);
  }

  #renderClientsView() {
    const wrapper = element('section');
    const summaries = safeArray(this.#snapshot?.clientSummaries);

    if (summaries.length === 0) {
      wrapper.append(this.#emptyState('portfolio.empty.clients'));

      return wrapper;
    }

    const table = element('table');

    table.append(
      element('caption', { text: this.#t('portfolio.clients.caption') }),
    );

    const head = element('tr');

    for (const key of [
      'portfolio.col.client',
      'portfolio.col.status',
      'portfolio.col.urgency',
      'portfolio.col.coverage',
      'portfolio.col.workItems',
      'portfolio.col.cases',
      'portfolio.col.findings',
      'portfolio.col.drafts',
      'portfolio.col.lastActivity',
      'portfolio.col.signOff',
    ]) {
      head.append(element('th', { scope: 'col', text: this.#t(key) }));
    }

    table.append(element('thead', {}, [head]));

    const body = element('tbody');

    for (const summary of summaries) {
      const row = element('tr');

      if (!summary.authorized) {
        row.append(
          element('td', {
            text: this.#t('portfolio.status.UNAUTHORIZED'),
          }),
        );
        row.append(
          element('td', {}, [
            chip(
              this.#t('portfolio.status.UNAUTHORIZED'),
              STATUS_TONE.UNAUTHORIZED,
            ),
          ]),
        );

        for (let index = 0; index < 8; index += 1) {
          row.append(element('td', { text: '—' }));
        }

        body.append(row);
        continue;
      }

      const clientButton = element('button', {
        type: 'button',
        text: summary.displayName || summary.clientId,
      });

      clientButton.addEventListener('click', () => {
        this.#emit(PORTFOLIO_PANEL_EVENT.CLIENT_OPENED, {
          firmScope: this.#firmScope,
          clientId: summary.clientId,
          disclosedScope: summary.disclosedScope,
        });
      });

      row.append(element('td', {}, [clientButton]));
      row.append(
        element('td', {}, [
          chip(
            this.#t(`portfolio.status.${summary.status}`),
            STATUS_TONE[summary.status],
          ),
        ]),
      );
      row.append(
        element('td', {}, [
          chip(
            this.#t(`portfolio.urgency.${summary.urgency}`),
            URGENCY_TONE[summary.urgency],
          ),
        ]),
      );
      row.append(
        element('td', {
          class: 'num',
          text:
            summary.coverage.coveragePercentageByCount === null
              ? '—'
              : `${summary.coverage.coveragePercentageByCount}%`,
        }),
      );
      row.append(
        element('td', {
          class: 'num',
          text: String(summary.workload.workItemCount),
        }),
      );
      row.append(
        element('td', {
          class: 'num',
          text: String(summary.workload.openCases),
        }),
      );
      row.append(
        element('td', {
          class: 'num',
          text: String(summary.workload.openControlFindings),
        }),
      );
      row.append(
        element('td', {
          class: 'num',
          text: String(summary.workload.pendingCommunicationDrafts),
        }),
      );
      row.append(
        element('td', {
          text: dateOnly(summary.asOfDate),
        }),
      );
      row.append(
        element('td', {
          text: summary.periodSignOff.status
            ? this.#t(`portfolio.status.${summary.periodSignOff.status}`)
            : '—',
        }),
      );

      body.append(row);
    }

    table.append(body);
    wrapper.append(table);

    return wrapper;
  }

  #renderWorkloadView() {
    const wrapper = element('section');
    const rows = safeArray(this.#workloadDigest?.rankedClients);

    if (rows.length === 0) {
      wrapper.append(this.#emptyState('portfolio.empty.workload'));

      return wrapper;
    }

    const table = element('table');

    table.append(
      element('caption', { text: this.#t('portfolio.workload.caption') }),
    );

    const head = element('tr');

    for (const key of [
      'portfolio.col.client',
      'portfolio.col.status',
      'portfolio.col.urgency',
      'portfolio.workload.score',
      'portfolio.workload.doFirst',
      'portfolio.col.cases',
      'portfolio.kpi.highSeverity',
      'portfolio.col.drafts',
    ]) {
      head.append(element('th', { scope: 'col', text: this.#t(key) }));
    }

    table.append(element('thead', {}, [head]));

    const body = element('tbody');

    for (const rowData of rows) {
      const row = element('tr');
      const clientButton = element('button', {
        type: 'button',
        text: rowData.displayName || rowData.clientId,
      });

      clientButton.addEventListener('click', () => {
        this.#emit(PORTFOLIO_PANEL_EVENT.CLIENT_OPENED, {
          firmScope: this.#firmScope,
          clientId: rowData.clientId,
        });
      });

      row.append(element('td', {}, [clientButton]));
      row.append(
        element('td', {}, [
          chip(
            this.#t(`portfolio.status.${rowData.status}`),
            STATUS_TONE[rowData.status],
          ),
        ]),
      );
      row.append(
        element('td', {}, [
          chip(
            this.#t(`portfolio.urgency.${rowData.urgency}`),
            URGENCY_TONE[rowData.urgency],
          ),
        ]),
      );
      row.append(
        element('td', {
          class: 'num',
          text: String(rowData.workloadScore),
        }),
      );
      row.append(
        element('td', {
          class: 'num',
          text: String(rowData.doFirstCount),
        }),
      );
      row.append(
        element('td', {
          class: 'num',
          text: String(rowData.openCases),
        }),
      );
      row.append(
        element('td', {
          class: 'num',
          text: String(rowData.highSeverityOpen),
        }),
      );
      row.append(
        element('td', {
          class: 'num',
          text: String(rowData.pendingDrafts),
        }),
      );

      body.append(row);
    }

    table.append(body);
    wrapper.append(table);
    wrapper.append(
      element('p', {
        class: 'muted',
        text: this.#t('portfolio.workload.notice'),
      }),
    );

    if (this.#workloadDigest.truncated > 0) {
      wrapper.append(
        element('p', {
          class: 'muted',
          text: `+${this.#workloadDigest.truncated}`,
        }),
      );
    }

    return wrapper;
  }

  #renderSignOffView() {
    const wrapper = element('section');
    const rows = safeArray(this.#periodSignOffStatus?.rows);

    if (rows.length === 0) {
      wrapper.append(this.#emptyState('portfolio.empty.signOff'));

      return wrapper;
    }

    const table = element('table');

    table.append(
      element('caption', { text: this.#t('portfolio.signOff.caption') }),
    );

    const head = element('tr');

    for (const key of [
      'portfolio.col.client',
      'portfolio.col.signOff',
      'portfolio.col.status',
      'portfolio.signOff.signedAt',
      'portfolio.signOff.signedBy',
      'portfolio.signOff.reopenedAt',
      'portfolio.signOff.overdue',
    ]) {
      head.append(element('th', { scope: 'col', text: this.#t(key) }));
    }

    table.append(element('thead', {}, [head]));

    const body = element('tbody');

    for (const rowData of rows) {
      const row = element('tr');
      const clientButton = element('button', {
        type: 'button',
        text: rowData.displayName || rowData.clientId,
      });

      clientButton.addEventListener('click', () => {
        this.#emit(PORTFOLIO_PANEL_EVENT.CLIENT_OPENED, {
          firmScope: this.#firmScope,
          clientId: rowData.clientId,
        });
      });

      row.append(element('td', {}, [clientButton]));
      row.append(element('td', { text: rowData.periodLabel || '—' }));
      row.append(
        element('td', {}, [
          chip(
            this.#t(`portfolio.status.${rowData.status}`),
            STATUS_TONE[rowData.status],
          ),
        ]),
      );
      row.append(element('td', { text: dateOnly(rowData.signedOffAt) }));
      row.append(
        element('td', {
          text: rowData.signedOffByPrincipalId || '—',
        }),
      );
      row.append(element('td', { text: dateOnly(rowData.reopenedAt) }));
      row.append(
        element('td', {}, [
          rowData.overdueFlag
            ? chip(this.#t('portfolio.signOff.overdue'), 'tone-critical')
            : chip(this.#t('portfolio.signOff.notOverdue'), 'tone-ok'),
        ]),
      );

      body.append(row);
    }

    table.append(body);
    wrapper.append(table);
    wrapper.append(
      element('p', {
        class: 'muted',
        text: this.#t('portfolio.signOff.notice'),
      }),
    );

    for (const limitation of safeArray(
      this.#periodSignOffStatus?.limitations,
    )) {
      wrapper.append(
        element('p', { class: 'muted', text: String(limitation) }),
      );
    }

    return wrapper;
  }

  #renderTrendView() {
    const wrapper = element('section');
    const trend = this.#trend;

    if (!trend || safeArray(trend.points).length === 0) {
      wrapper.append(this.#emptyState('portfolio.empty.trend'));

      return wrapper;
    }

    wrapper.append(
      element('h3', { text: this.#t('portfolio.trend.heading') }),
    );
    wrapper.append(
      element('p', {
        class: 'muted',
        text: this.#t('portfolio.trend.window', {
          start: dateOnly(trend.windowStart),
          end: dateOnly(trend.windowEnd),
          count: trend.windowCount,
        }),
      }),
    );

    const deltas = trend.deltas || {};
    const cards = element('div', { class: 'grid' }, [
      this.#deltaCard(
        'portfolio.trend.change.workItems',
        deltas.workItemCountChange,
      ),
      this.#deltaCard(
        'portfolio.trend.change.cases',
        deltas.openCasesChange,
      ),
      this.#deltaCard(
        'portfolio.trend.change.findings',
        deltas.openControlFindingsChange,
      ),
      this.#deltaCard(
        'portfolio.trend.change.highSeverity',
        deltas.highSeverityChange,
      ),
      this.#deltaCard(
        'portfolio.trend.change.coverage',
        deltas.coverageChange,
      ),
    ]);

    wrapper.append(cards);

    const table = element('table');
    const head = element('tr');

    for (const key of [
      'portfolio.trend.date',
      'portfolio.kpi.authorized',
      'portfolio.kpi.workItems',
      'portfolio.kpi.openCases',
      'portfolio.kpi.openFindings',
      'portfolio.kpi.highSeverity',
      'portfolio.kpi.coverage',
    ]) {
      head.append(element('th', { scope: 'col', text: this.#t(key) }));
    }

    table.append(element('thead', {}, [head]));

    const body = element('tbody');

    for (const point of safeArray(trend.points)) {
      const row = element('tr');

      row.append(element('td', { text: dateOnly(point.asOfDate) }));
      row.append(
        element('td', {
          class: 'num',
          text: String(point.authorizedClientCount),
        }),
      );
      row.append(
        element('td', {
          class: 'num',
          text: String(point.workItemCount),
        }),
      );
      row.append(
        element('td', {
          class: 'num',
          text: String(point.openCases),
        }),
      );
      row.append(
        element('td', {
          class: 'num',
          text: String(point.openControlFindings),
        }),
      );
      row.append(
        element('td', {
          class: 'num',
          text: String(point.highSeverityOpenControlFindings),
        }),
      );
      row.append(
        element('td', {
          class: 'num',
          text:
            point.averageClaimReadyPercentageByCount === null
              ? '—'
              : `${point.averageClaimReadyPercentageByCount}%`,
        }),
      );

      body.append(row);
    }

    table.append(body);
    wrapper.append(table);

    if (safeArray(trend.insights).length > 0) {
      const list = element('ul');

      for (const insight of trend.insights) {
        list.append(element('li', { text: String(insight) }));
      }

      wrapper.append(list);
    }

    wrapper.append(
      element('p', {
        class: 'muted',
        text: this.#t('portfolio.trend.notice'),
      }),
    );

    for (const limitation of safeArray(trend.limitations)) {
      wrapper.append(
        element('p', { class: 'muted', text: String(limitation) }),
      );
    }

    return wrapper;
  }

  #deltaCard(key, value) {
    const tone =
      value === null || value === undefined
        ? 'tone-low'
        : value > 0
          ? 'tone-high'
          : value < 0
            ? 'tone-ok'
            : 'tone-low';

    return element('div', { class: 'card' }, [
      element('div', { class: 'muted', text: this.#t(key) }),
      element('div', {
        class: `value ${tone}`,
        text:
          value === null || value === undefined
            ? '—'
            : value > 0
              ? `+${value}`
              : String(value),
      }),
    ]);
  }

  #renderExportView() {
    const wrapper = element('section');

    wrapper.append(
      element('h3', { text: this.#t('portfolio.export.heading') }),
    );
    wrapper.append(
      element('p', {
        class: 'muted',
        text: this.#t('portfolio.export.notice'),
      }),
    );

    const actions = element('div', { class: 'row' });

    const jsonButton = element('button', {
      type: 'button',
      text: this.#t('portfolio.export.formatJson'),
      disabled: !this.#snapshot,
    });

    jsonButton.addEventListener('click', () => {
      this.#emit(PORTFOLIO_PANEL_EVENT.EXPORT_REQUESTED, {
        firmScope: this.#firmScope,
        portfolioSnapshotId: this.#snapshot?.portfolioSnapshotId,
        format: 'JSON',
      });
    });

    actions.append(jsonButton);

    const textButton = element('button', {
      type: 'button',
      text: this.#t('portfolio.export.formatText'),
      disabled: !this.#snapshot,
    });

    textButton.addEventListener('click', () => {
      this.#emit(PORTFOLIO_PANEL_EVENT.EXPORT_REQUESTED, {
        firmScope: this.#firmScope,
        portfolioSnapshotId: this.#snapshot?.portfolioSnapshotId,
        format: 'TEXT',
      });
    });

    actions.append(textButton);
    wrapper.append(actions);

    for (const limitation of safeArray(this.#snapshot?.limitations)) {
      wrapper.append(
        element('p', { class: 'muted', text: String(limitation) }),
      );
    }

    return wrapper;
  }
}

export function defineGestoriaPortfolioPanel(
  tagName = GESTORIA_PORTFOLIO_TAG,
) {
  if (typeof customElements === 'undefined') return null;

  if (!customElements.get(tagName)) {
    customElements.define(tagName, GestoriaPortfolioPanel);
  }

  return tagName;
}

export function createGestoriaPortfolioPanel(
  data = {},
  locale = 'en',
) {
  defineGestoriaPortfolioPanel();

  const node = document.createElement(GESTORIA_PORTFOLIO_TAG);

  node.locale = locale;
  node.setData(data);

  return node;
}
