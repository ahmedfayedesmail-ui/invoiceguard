// InvoiceGuard Financial Recovery & Working-Capital Intelligence
// Gestoría Portfolio workspace integration.
//
// This adapter mounts the firm-level portfolio panel into an existing local
// workspace container without assuming the private implementation details of
// the previously delivered Gestoría workspace.
//
// The host supplies:
//   - a DOM container,
//   - a firm scope and principal,
//   - an explicit per-client authorization check,
//   - a listClientPackages callback returning already-isolated client packages.
//
// It returns both the panel and controller so the host can refresh, detach or
// feed previously persisted aggregate snapshots. No external navigation,
// network transport or client-data pooling is introduced here.

import {
  createGestoriaPortfolioPanel,
  defineGestoriaPortfolioPanel,
} from './gestoria-portfolio-panel.js';
import {
  createGestoriaPortfolioController,
} from './gestoria-portfolio-controller.js';

function fail(code, detail = '') {
  const error = new Error(detail ? `${code}: ${detail}` : code);

  error.code = code;
  throw error;
}

export function mountGestoriaPortfolioWorkspace({
  container,
  firmScope,
  principal,
  authorizationCheck,
  host = {},
  locale = 'en',
  snapshotHistory = [],
  refreshImmediately = false,
  clock = null,
} = {}) {
  if (!container || typeof container.append !== 'function') {
    fail('ERR_GESTORIA_PORTFOLIO_CONTAINER_REQUIRED');
  }

  defineGestoriaPortfolioPanel();

  const panel = createGestoriaPortfolioPanel({}, locale);
  const controller = createGestoriaPortfolioController({
    panel,
    firmScope,
    principal,
    authorizationCheck,
    host,
    clock,
  });

  controller.setSnapshotHistory(snapshotHistory);
  container.append(panel);

  const mounted = Object.freeze({
    panel,
    controller,
    refresh: (options) => controller.refresh(options),
    destroy: () => {
      controller.detach();
      panel.remove();
    },
  });

  if (refreshImmediately) {
    Promise.resolve(controller.refresh()).catch((error) => {
      if (typeof host.onError === 'function') {
        host.onError(error, 'GESTORIA_PORTFOLIO_INITIAL_REFRESH');
      }
    });
  }

  return mounted;
}
