// src/platform/truth-api.js
// HTTP handlers for the financial truth engine.
// Every route is seller-scoped. The engine result is never shared across tenants.

import { runFinancialTruth } from '../truth/engine.js';
import { migrateTruth, saveRun, listRuns, listFindings, getFinding, recordVerification, assertTenantOwns } from '../truth/store.js';
import { hasPlatformPermission, resolvePlatformContext } from './access.js';
import { fromDecimal } from '../core/money.js';

export { migrateTruth };

const REQUIRED_PERMISSIONS = {
  'POST /api/platform/truth/analyze': 'dataset:analyze',
  'GET /api/platform/truth/runs': 'data:read',
  'GET /api/platform/truth/findings': 'data:read',
  'GET /api/platform/truth/finding': 'data:read',
  'POST /api/platform/truth/verify': 'dataset:analyze'
};

function json(res, code, body) {
  res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

function fail(res, code, message) { json(res, code, { error: message }); }

/** Register truth routes onto the existing app's request dispatcher. */
export function registerTruthRoutes(router) {
  // POST /api/platform/truth/analyze
  // Accepts: { documents: {...}, sourceSystem?, locale?, includeDetail?, sellerId? }
  // Security: NEVER trust client-supplied datasetValidated; always server-side false.
  router.post('/api/platform/truth/analyze', async (req, res, ctx) => {
    const { db, user, body, query } = ctx;
    const requestedSellerId = body?.sellerId ?? query?.sellerId ?? null;
    const platform = resolvePlatformContext(db, user, requestedSellerId);
    if (!platform || !hasPlatformPermission(platform.role, 'dataset:analyze')) return fail(res, 403, 'Permission required: dataset:analyze.');

    const input = {
      runId: 'run-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8),
      sourceSystem: String(body?.sourceSystem ?? platform.seller.name ?? 'upload'),
      documents: body?.documents ?? {},
      now: new Date().toISOString()
    };

    let result;
    try {
      result = await runFinancialTruth(input, {
        datasetValidated: false,
        locale: ['en', 'es', 'ar'].includes(body?.locale) ? body.locale : 'en',
        includeDetail: body?.includeDetail === true
      });
    } catch (error) {
      return fail(res, error.status ?? 500, error.message);
    }

    try {
      saveRun(db, platform.seller.id, result);
    } catch (persistErr) {
      return json(res, 500, { error: 'Failed to persist financial truth run: ' + persistErr.message, code: 'PERSISTENCE_FAILED', persisted: false });
    }

    json(res, 200, { ...result, persisted: true });
  });

  // GET /api/platform/truth/runs?limit=20&offset=0
  router.get('/api/platform/truth/runs', (req, res, ctx) => {
    const { db, user, query } = ctx;
    const platform = resolvePlatformContext(db, user, query?.sellerId ?? null);
    if (!platform || !hasPlatformPermission(platform.role, 'data:read')) return fail(res, 403, 'Permission required: data:read.');
    const limit = Math.min(100, Math.max(1, Number(query.limit ?? 20) || 20));
    const offset = Math.max(0, Number(query.offset ?? 0) || 0);
    json(res, 200, { runs: listRuns(db, platform.seller.id, { limit, offset }) });
  });

  // GET /api/platform/truth/findings?runId=&financialClass=&severity=&status=&limit=&offset=
  router.get('/api/platform/truth/findings', (req, res, ctx) => {
    const { db, user, query } = ctx;
    const platform = resolvePlatformContext(db, user, query?.sellerId ?? null);
    if (!platform || !hasPlatformPermission(platform.role, 'data:read')) return fail(res, 403, 'Permission required: data:read.');
    json(res, 200, { findings: listFindings(db, platform.seller.id, { runId: query.runId, financialClass: query.financialClass, severity: query.severity, status: query.status, limit: Math.min(200, Number(query.limit ?? 100) || 100), offset: Math.max(0, Number(query.offset ?? 0) || 0) }) });
  });

  // GET /api/platform/truth/finding?id=&runId=
  router.get('/api/platform/truth/finding', (req, res, ctx) => {
    const { db, user, query } = ctx;
    const platform = resolvePlatformContext(db, user, query?.sellerId ?? null);
    if (!platform || !hasPlatformPermission(platform.role, 'data:read')) return fail(res, 403, 'Permission required: data:read.');
    if (!query.id || !query.runId) return fail(res, 400, 'id and runId are required.');
    try { assertTenantOwns(db, platform.seller.id, query.id, query.runId); } catch (err) { return fail(res, err.status ?? 403, err.message); }
    const finding = getFinding(db, platform.seller.id, query.id, query.runId);
    if (!finding) return fail(res, 404, 'Finding not found.');
    json(res, 200, finding);
  });

  // POST /api/platform/truth/verify — record a measured recovery
  // Body: { findingId, runId, measuredAmountDecimal, measuredAmountCurrency, measuredAt, method, notes? }
  router.post('/api/platform/truth/verify', async (req, res, ctx) => {
    const { db, user, body, query } = ctx;
    const platform = resolvePlatformContext(db, user, body?.sellerId ?? query?.sellerId ?? null);
    if (!platform || !hasPlatformPermission(platform.role, 'dataset:analyze')) return fail(res, 403, 'Permission required: dataset:analyze.');
    const { findingId, runId, measuredAmountDecimal, measuredAmountCurrency, measuredAt, method, notes } = body ?? {};
    if (!findingId || !runId || !measuredAmountDecimal || !measuredAmountCurrency || !measuredAt || !method) {
      return fail(res, 400, 'findingId, runId, measuredAmountDecimal, measuredAmountCurrency, measuredAt and method are required.');
    }
    let measuredAmount;
    try {
      measuredAmount = fromDecimal(String(measuredAmountDecimal), measuredAmountCurrency);
    } catch (err) {
      return fail(res, 400, 'measuredAmountDecimal: ' + err.message);
    }

    try { assertTenantOwns(db, platform.seller.id, findingId, runId); } catch (err) { return fail(res, err.status ?? 403, err.message); }
    try {
      const result = recordVerification(db, { findingId, runId, sellerId: platform.seller.id, measuredAmount, measuredAt, method, recordedBy: user.id, notes });
      json(res, 200, result);
    } catch (err) { fail(res, err.status ?? 500, err.message); }
  });
}
