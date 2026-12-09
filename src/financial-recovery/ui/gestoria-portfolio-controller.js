// InvoiceGuard Financial Recovery & Working-Capital Intelligence
// Gestoría Portfolio controller.
//
// The controller obtains independently scoped client packages from an injected
// host, applies explicit authorization, builds firm-safe aggregates, and feeds
// those aggregates to the portfolio panel.
//
// It never exposes the underlying packages to the panel. It never pools source
// rows, supplier records or evidence. Export content is generated locally and
// passed to an injected host callback or downloaded as a local Blob.

import { normalizeScope, optionalText } from '../contracts.js';
import {
  buildGestoriaPeriodSignOffStatus,
  buildGestoriaPortfolioExport,
  buildGestoriaPortfolioSnapshot,
  buildGestoriaPortfolioTrend,
  buildGestoriaWorkloadDigest,
} from '../gestoria-portfolio-recovery.js';
import {
  PORTFOLIO_PANEL_EVENT,
} from './gestoria-portfolio-panel.js';

function fail(code, detail = '') {
  const error = new Error(detail ? `${code}: ${detail}` : code);

  error.code = code;
  throw error;
}

function safeArray(value) {
  return Array.isArray(value) ? value : [];
}

function normalizeIsoInstant(value, code) {
  const text = optionalText(value);

  if (!text) fail(code);

  const parsed = Date.parse(
    text.length === 10 ? `${text}T00:00:00.000Z` : text,
  );

  if (!Number.isFinite(parsed)) {
    fail(code, text);
  }

  return new Date(parsed).toISOString();
}

export class GestoriaPortfolioController {
  #panel;

  #firmScope;

  #principal;

  #authorizationCheck;

  #host;

  #clock;

  #listeners = [];

  #snapshotHistory = [];

  #state = {
    portfolioSnapshot: null,
    workloadDigest: null,
    periodSignOffStatus: null,
    trend: null,
  };

  #journal = [];

  constructor({
    panel,
    firmScope,
    principal,
    authorizationCheck,
    host = {},
    clock = null,
  } = {}) {
    if (!panel || typeof panel.setData !== 'function') {
      fail('ERR_PORTFOLIO_CONTROLLER_PANEL_REQUIRED');
    }

    const principalId = optionalText(principal?.principalId);

    if (!principalId) {
      fail('ERR_PORTFOLIO_CONTROLLER_PRINCIPAL_REQUIRED');
    }

    if (typeof authorizationCheck !== 'function') {
      fail('ERR_PORTFOLIO_CONTROLLER_AUTHORIZATION_CHECK_REQUIRED');
    }

    this.#panel = panel;
    this.#firmScope = normalizeScope(firmScope);
    this.#principal = Object.freeze({
      principalId,
      displayName: optionalText(principal.displayName),
    });
    this.#authorizationCheck = authorizationCheck;
    this.#host = host;
    this.#clock = clock;
  }

  get state() {
    return Object.freeze({ ...this.#state });
  }

  get journal() {
    return Object.freeze([...this.#journal]);
  }

  get capabilities() {
    return Object.freeze({
      canRefresh: typeof this.#host.listClientPackages === 'function',
      canOpenClient: typeof this.#host.openClientWorkspace === 'function',
      canDeliverExport: typeof this.#host.onExportReady === 'function',
      unavailable: Object.freeze(
        [
          typeof this.#host.listClientPackages === 'function'
            ? null
            : 'host.listClientPackages',
          typeof this.#host.openClientWorkspace === 'function'
            ? null
            : 'host.openClientWorkspace',
        ].filter(Boolean),
      ),
    });
  }

  attach() {
    this.detach();

    this.#bind(PORTFOLIO_PANEL_EVENT.REFRESH, this.#onRefresh);
    this.#bind(PORTFOLIO_PANEL_EVENT.CLIENT_OPENED, this.#onClientOpened);
    this.#bind(
      PORTFOLIO_PANEL_EVENT.EXPORT_REQUESTED,
      this.#onExportRequested,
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

  setSnapshotHistory(snapshots = []) {
    this.#snapshotHistory = safeArray(snapshots).filter(
      (snapshot) =>
        snapshot?.portfolioSnapshotId &&
        snapshot?.firmScope?.tenantId === this.#firmScope.tenantId,
    );

    if (this.#state.portfolioSnapshot) {
      this.#rebuildTrend();
      this.#push();
    }

    return this;
  }

  async refresh({ asOfDate = null } = {}) {
    if (typeof this.#host.listClientPackages !== 'function') {
      fail('ERR_PORTFOLIO_HOST_LIST_CLIENT_PACKAGES_UNAVAILABLE');
    }

    const at = normalizeIsoInstant(
      asOfDate || this.#now(),
      'ERR_PORTFOLIO_CONTROLLER_AS_OF_DATE_INVALID',
    );
    const packageResult = this.#host.listClientPackages({
      firmScope: this.#firmScope,
      principal: this.#principal,
      asOfDate: at,
    });
    const clientPackages =
      packageResult && typeof packageResult.then === 'function'
        ? await packageResult
        : packageResult;

    if (!Array.isArray(clientPackages)) {
      fail('ERR_PORTFOLIO_HOST_CLIENT_PACKAGES_INVALID');
    }

    const portfolioSnapshot = buildGestoriaPortfolioSnapshot({
      firmScope: this.#firmScope,
      asOfDate: at,
      principal: this.#principal,
      clientPackages,
      authorizationCheck: this.#authorizationCheck,
    });
    const workloadDigest = buildGestoriaWorkloadDigest({
      portfolioSnapshot,
    });
    const periodSignOffStatus = buildGestoriaPeriodSignOffStatus({
      portfolioSnapshot,
    });

    this.#snapshotHistory = [
      ...this.#snapshotHistory.filter(
        (snapshot) =>
          snapshot.portfolioSnapshotId !==
          portfolioSnapshot.portfolioSnapshotId,
      ),
      portfolioSnapshot,
    ].sort((left, right) => left.asOfDate.localeCompare(right.asOfDate));

    this.#state = {
      portfolioSnapshot,
      workloadDigest,
      periodSignOffStatus,
      trend: buildGestoriaPortfolioTrend({
        firmScope: this.#firmScope,
        snapshots: this.#snapshotHistory,
      }),
    };

    this.#record('PORTFOLIO_REFRESHED', {
      portfolioSnapshotId: portfolioSnapshot.portfolioSnapshotId,
      clientCount: portfolioSnapshot.clientCount,
      authorizedClientCount: portfolioSnapshot.authorizedClientCount,
      unauthorizedClientCount: portfolioSnapshot.unauthorizedClientCount,
    });
    this.#push();

    if (typeof this.#host.onSnapshotBuilt === 'function') {
      this.#host.onSnapshotBuilt(portfolioSnapshot);
    }

    return this.state;
  }

  setPreparedState({
    portfolioSnapshot,
    workloadDigest = null,
    periodSignOffStatus = null,
    trend = null,
  } = {}) {
    if (!portfolioSnapshot?.portfolioSnapshotId) {
      fail('ERR_PORTFOLIO_CONTROLLER_SNAPSHOT_REQUIRED');
    }

    if (
      portfolioSnapshot.firmScope?.tenantId !== this.#firmScope.tenantId
    ) {
      fail('ERR_PORTFOLIO_CONTROLLER_TENANT_MISMATCH');
    }

    for (const record of [workloadDigest, periodSignOffStatus, trend]) {
      if (
        record?.firmScope?.tenantId &&
        record.firmScope.tenantId !== this.#firmScope.tenantId
      ) {
        fail('ERR_PORTFOLIO_CONTROLLER_TENANT_MISMATCH');
      }
    }

    this.#state = {
      portfolioSnapshot,
      workloadDigest:
        workloadDigest ||
        buildGestoriaWorkloadDigest({ portfolioSnapshot }),
      periodSignOffStatus:
        periodSignOffStatus ||
        buildGestoriaPeriodSignOffStatus({ portfolioSnapshot }),
      trend:
        trend ||
        buildGestoriaPortfolioTrend({
          firmScope: this.#firmScope,
          snapshots: [...this.#snapshotHistory, portfolioSnapshot],
        }),
    };

    this.#push();

    return this;
  }

  buildExport(format = 'JSON') {
    if (!this.#state.portfolioSnapshot) {
      fail('ERR_PORTFOLIO_CONTROLLER_SNAPSHOT_REQUIRED');
    }

    return buildGestoriaPortfolioExport({
      portfolioSnapshot: this.#state.portfolioSnapshot,
      workloadDigest: this.#state.workloadDigest,
      periodSignOffStatus: this.#state.periodSignOffStatus,
      trend: this.#state.trend,
      format,
    });
  }

  #bind(type, handler) {
    const listener = (event) => {
      Promise.resolve()
        .then(() => handler.call(this, event.detail || {}))
        .catch((error) => {
          this.#record('ERROR', {
            eventType: type,
            code: error?.code || 'ERR_UNKNOWN',
            message: error?.message || String(error),
          });

          if (typeof this.#host.onError === 'function') {
            this.#host.onError(error, type);
          }
        });
    };

    this.#panel.addEventListener(type, listener);
    this.#listeners.push([type, listener]);
  }

  #now() {
    const value =
      typeof this.#clock === 'function'
        ? this.#clock()
        : new Date().toISOString();

    return normalizeIsoInstant(
      value,
      'ERR_PORTFOLIO_CONTROLLER_CLOCK_INVALID',
    );
  }

  #record(kind, detail) {
    this.#journal.push(
      Object.freeze({
        kind,
        occurredAt: this.#now(),
        actorPrincipalId: this.#principal.principalId,
        detail: Object.freeze({ ...detail }),
      }),
    );
  }

  #push() {
    this.#panel.setData({
      firmScope: this.#firmScope,
      portfolioSnapshot: this.#state.portfolioSnapshot,
      workloadDigest: this.#state.workloadDigest,
      periodSignOffStatus: this.#state.periodSignOffStatus,
      trend: this.#state.trend,
    });
  }

  #rebuildTrend() {
    this.#state = {
      ...this.#state,
      trend: buildGestoriaPortfolioTrend({
        firmScope: this.#firmScope,
        snapshots: [
          ...this.#snapshotHistory,
          this.#state.portfolioSnapshot,
        ],
      }),
    };
  }

  async #onRefresh() {
    return this.refresh();
  }

  #onClientOpened({ clientId }) {
    const summary =
      this.#state.portfolioSnapshot?.clientSummaries?.find(
        (candidate) => candidate.clientId === clientId,
      ) || null;

    if (!summary || summary.authorized !== true) {
      fail('ERR_PORTFOLIO_CLIENT_NOT_AUTHORIZED', String(clientId));
    }

    if (typeof this.#host.openClientWorkspace !== 'function') {
      fail('ERR_PORTFOLIO_HOST_OPEN_CLIENT_UNAVAILABLE');
    }

    this.#record('CLIENT_WORKSPACE_OPEN_REQUESTED', { clientId });

    return this.#host.openClientWorkspace({
      firmScope: this.#firmScope,
      clientId,
      principal: this.#principal,
    });
  }

  #onExportRequested({ portfolioSnapshotId, format }) {
    if (
      !this.#state.portfolioSnapshot ||
      this.#state.portfolioSnapshot.portfolioSnapshotId !==
        portfolioSnapshotId
    ) {
      fail('ERR_PORTFOLIO_EXPORT_SNAPSHOT_MISMATCH');
    }

    const exportFile = this.buildExport(format);

    this.#record('PORTFOLIO_EXPORT_BUILT_LOCALLY', {
      portfolioSnapshotId,
      format: exportFile.format,
      transmitted: false,
    });

    if (typeof this.#host.onExportReady === 'function') {
      this.#host.onExportReady(exportFile);

      return exportFile;
    }

    this.#downloadLocally(exportFile);

    return exportFile;
  }

  #downloadLocally(exportFile) {
    if (
      typeof document === 'undefined' ||
      typeof URL === 'undefined' ||
      typeof Blob === 'undefined'
    ) {
      fail('ERR_PORTFOLIO_LOCAL_DOWNLOAD_UNAVAILABLE');
    }

    const blob = new Blob([exportFile.content], {
      type:
        exportFile.format === 'JSON'
          ? 'application/json;charset=utf-8'
          : 'text/plain;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');

    anchor.href = url;
    anchor.download = exportFile.filename;
    anchor.rel = 'noopener';
    anchor.style.display = 'none';
    document.body.append(anchor);
    anchor.click();
    anchor.remove();

    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

export function createGestoriaPortfolioController(options) {
  return new GestoriaPortfolioController(options).attach();
}
