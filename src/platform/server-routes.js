// InvoiceGuard HTTP Platform Routes
// 1. Serves the zero-egress Local Platform UI (/local/platform) and isomorphic ES modules under LOCAL_CSP
//    (`connect-src 'none'; form-action 'none'`) with an instant DISABLE_PLATFORM_PAGE=1 kill-switch.
// 2. Exposes opt-in JSON API (/api/platform/analyze, /api/platform/capabilities) gated by ENABLE_PLATFORM_API=1.

import { readFileSync } from 'node:fs';
import { createDefaultRegistry } from './registry.js';
import { createTenantContext, PROCESSING_MODE } from './contracts.js';
import { runPlatformAnalysis } from './orchestrator.js';
import { SYNTHETIC_ENTERPRISE_SCENARIO } from './synthetic-scenarios.js';

const LOCAL_CSP =
  "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src blob: data:; connect-src 'none'; form-action 'none'; frame-src blob:; base-uri 'none'; frame-ancestors 'none'; object-src 'none'";

const STATIC_PLATFORM_FILES = Object.freeze({
  '/local/platform': ['../../public/local/platform.html', 'text/html; charset=utf-8'],
  '/local/platform/': ['../../public/local/platform.html', 'text/html; charset=utf-8'],
  '/local/platform/ui/app.js': ['../../public/local/platform.js', 'text/javascript; charset=utf-8'],
  '/local/process': ['../../public/local/process-workspace.html', 'text/html; charset=utf-8'],
  '/local/process/': ['../../public/local/process-workspace.html', 'text/html; charset=utf-8'],
  '/local/process/ui/app.js': ['../../public/local/process-workspace.js', 'text/javascript; charset=utf-8'],
  '/local/forensic': ['../../public/local/forensic-workspace.html', 'text/html; charset=utf-8'],
  '/local/forensic/': ['../../public/local/forensic-workspace.html', 'text/html; charset=utf-8'],
  '/local/forensic/ui/app.js': ['../../public/local/forensic-workspace.js', 'text/javascript; charset=utf-8'],
});

// Strict filename allowlist preventing arbitrary src/ traversal or exposing server-only files
export const ALLOWED_BROWSER_SRC_MODULES = new Set([
  'platform/contracts.js',
  'platform/registry.js',
  'platform/synthetic-scenarios.js',
  'platform/orchestrator.js',
  'evidence/provenance.js',
  'domain/canonical-model.js',
  'domain/identity-correlation.js',
  'data/profiler-mapper.js',
  'data/normalizer.js',
  'process-intelligence/discovery.js',
  'process-intelligence/variants-performance.js',
  'process-intelligence/conformance-simulation.js',
  'process-intelligence/contracts.js',
  'process-intelligence/index.js',
  'process-intelligence/adapters/data-readiness-adapter.js',
  'process-intelligence/discovery/oc-discovery.js',
  'process-intelligence/performance/timing-and-bottlenecks.js',
  'process-intelligence/conformance/declarative-conformance.js',
  'process-intelligence/diagnostics/driver-diagnostics.js',
  'process-intelligence/simulation/what-if-engine.js',
  'process-intelligence/recommendations/improvement-recommendations.js',
  'rules/rule-engine.js',
  'financial-intelligence/finding-model.js',
  'financial-intelligence/value-realization.js',
  'financial-intelligence/bank-evidence-ingestion.js',
  'financial-intelligence/engines/ar-revenue-engine.js',
  'financial-intelligence/engines/ap-procurement-engine.js',
  'financial-intelligence/adapters/es-late-payment-adapter.js',
  'financial-truth/contracts.js',
  'financial-truth/index.js',
  'financial-truth/ingestion/schema-discovery-mapper.js',
  'financial-truth/graph/truth-graph.js',
  'financial-truth/graph/reconstructor.js',
  'financial-truth/detectors/detector-utils.js',
  'financial-truth/detectors/duplicate-obligations.js',
  'financial-truth/detectors/commercial-discrepancies.js',
  'financial-truth/detectors/approval-control-failures.js',
  'financial-truth/detectors/payment-reconciliation-anomalies.js',
  'financial-truth/detectors/process-driven-leakage.js',
  'financial-truth/detectors/index.js',
  'financial-truth/cases/financial-case-engine.js',
  'financial-truth/ledger/financial-value-truth-ledger.js',
  'financial-truth/controls/pre-disbursement-engine.js',
  'financial-truth/workspaces/gestoria-workspace-manager.js',
  'financial-truth/scenarios/synthetic-forensic-datasets.js',
  'decision/prioritizer.js',
  'actions/action-center.js',
  'security/crypto-verifier.js',
  'ai/grounded-assistant.js',
  'loop/sha256.js',
  'loop/ledger.js',
]);

function readJsonBody(req, limitBytes = 2000000) {
  return new Promise((resolve, reject) => {
    let raw = '';
    let oversized = false;
    req.on('data', (chunk) => {
      if (oversized) return;
      raw += chunk;
      if (raw.length > limitBytes) {
        oversized = true;
        raw = '';
      }
    });
    req.on('end', () => {
      if (oversized) {
        const err = new Error('Payload exceeds 2 MB platform limit');
        err.status = 413;
        return reject(err);
      }
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        const err = new Error('Invalid JSON payload');
        err.status = 400;
        reject(err);
      }
    });
    req.on('error', () => reject(new Error('Request stream error')));
  });
}

function sendJson(res, status, payload) {
  if (res.headersSent || res.writableEnded) return;
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(JSON.stringify(payload));
}

export async function handlePlatformRoutes(req, res, _url, pathname, env = process.env) {
  // Local zero-egress UI & module serving
  if (req.method === 'GET' && STATIC_PLATFORM_FILES[pathname]) {
    if (env.DISABLE_PLATFORM_PAGE === '1') return false;
    const [relPath, contentType] = STATIC_PLATFORM_FILES[pathname];
    const body = readFileSync(new URL(relPath, import.meta.url));
    res.writeHead(200, {
      'content-type': contentType,
      'content-security-policy': LOCAL_CSP,
      'cache-control': 'no-cache',
      'x-content-type-options': 'nosniff',
    });
    res.end(body);
    return true;
  }

  if (req.method === 'GET' && pathname.startsWith('/local/platform/src/')) {
    if (env.DISABLE_PLATFORM_PAGE === '1') return false;
    const modRel = pathname.slice('/local/platform/src/'.length);
    if (!ALLOWED_BROWSER_SRC_MODULES.has(modRel)) return false;
    const body = readFileSync(new URL(`../${modRel}`, import.meta.url));
    res.writeHead(200, {
      'content-type': 'text/javascript; charset=utf-8',
      'content-security-policy': LOCAL_CSP,
      'cache-control': 'no-cache',
      'x-content-type-options': 'nosniff',
    });
    res.end(body);
    return true;
  }

  // Opt-in server API mode (explicitly disabled unless ENABLE_PLATFORM_API=1)
  if (pathname.startsWith('/api/platform/')) {
    if (env.ENABLE_PLATFORM_API !== '1') {
      sendJson(res, 404, { error: 'Platform server API is disabled; use zero-egress /local/platform or enable ENABLE_PLATFORM_API=1.' });
      return true;
    }

    if (req.method === 'GET' && pathname === '/api/platform/capabilities') {
      const reg = createDefaultRegistry();
      sendJson(res, 200, {
        capabilities: reg.list(),
        syntheticScenarioId: SYNTHETIC_ENTERPRISE_SCENARIO.scenarioId,
      });
      return true;
    }

    if (req.method === 'POST' && pathname === '/api/platform/analyze') {
      try {
        const body = await readJsonBody(req);
        if (body.trustedProvisioningBoundary !== undefined || body.authorizedBankAccounts !== undefined) {
          const err = new Error(
            'ERR_CALLER_TRUSTED_PROVISIONING_FORBIDDEN: Client API requests cannot declare trustedProvisioningBoundary or authorizedBankAccounts.'
          );
          err.code = 'ERR_CALLER_TRUSTED_PROVISIONING_FORBIDDEN';
          err.status = 400;
          throw err;
        }
        const tenantContext = createTenantContext({
          tenantId: body.tenantId || 'API_TENANT',
          legalEntityId: body.legalEntityId || null,
          jurisdiction: body.jurisdiction || 'ES',
          baseCurrency: body.baseCurrency || 'EUR',
          processingMode: PROCESSING_MODE.PRIVATE_TENANT_SERVER,
          consentGranted: body.consentGranted === true,
          externalAiAuthorized: false,
          observationCutoffDate: body.observationCutoffDate || undefined,
        });
        const sources = Array.isArray(body.sources) ? body.sources : [];
        const result = await runPlatformAnalysis({
          sources,
          tenantContext,
          mappingOverrides: body.mappingOverrides || {},
          businessGoal: body.businessGoal || 'RECOVER_CASH_AND_PREVENT_LEAKAGE',
        });
        // Strip heavy raw traces if compact mode requested
        sendJson(res, 200, result);
      } catch (err) {
        sendJson(res, err.status || (err.code?.startsWith('ERR_') ? 400 : 500), {
          error: err.message,
          code: err.code || 'PLATFORM_API_ERROR',
        });
      }
      return true;
    }
  }

  return false;
}
