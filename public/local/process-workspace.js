// InvoiceGuard Process Intelligence V1 — Zero-Egress Browser Controller
// Executes OC-DFG discovery, flattening disclosures, wait-vs-work performance, conformance,
// observational drivers, counterfactual simulations, and human-gated ActionCenter proposals
// strictly inside the browser under CSP connect-src 'none' (no network egress, no storage).

import {
  createTenantContext,
  formatMinorToDecimal,
  PROCESSING_MODE,
} from '/local/platform/src/platform/contracts.js';
import { SYNTHETIC_ENTERPRISE_SCENARIO } from '/local/platform/src/platform/synthetic-scenarios.js';
import { runPlatformAnalysis } from '/local/platform/src/platform/orchestrator.js';
import {
  DATASET_ROLES,
  FIELD_SYNONYMS,
  profileDataset,
} from '/local/platform/src/data/profiler-mapper.js';
import { fromOcel2, toOcel2 } from '/local/platform/src/domain/canonical-model.js';
import { ACTION_STATUS, ActionCenter } from '/local/platform/src/actions/action-center.js';
import { ValueRealizationLedger } from '/local/platform/src/financial-intelligence/value-realization.js';
import { BankEvidenceIngestionRegistry } from '/local/platform/src/financial-intelligence/bank-evidence-ingestion.js';
import {
  PERSPECTIVE_CATALOG,
  PROCESS_INTELLIGENCE_CAPABILITY_REGISTRY,
  runCounterfactualSimulationV1,
  runProcessIntelligenceV1,
  submitRecommendationToActionCenter,
} from '/local/platform/src/process-intelligence/index.js';

const state = {
  workspaceResult: null,
  liveGraph: null,
  pi: null,
  sources: [],
  profiles: [],
  artifacts: [],
  rejectedRows: [],
  findings: [],
  mappingOverrides: {},
  pendingSources: [],
  pendingProfiles: [],
  isSyntheticDemo: true,
  isOcelOnly: false,
  tenantContext: null,
  actionCenter: new ActionCenter(),
  evidenceRegistry: new BankEvidenceIngestionRegistry(),
  realizationLedger: new ValueRealizationLedger(),
  perspectiveId: 'O2C_INVOICE',
  filters: {
    dateFrom: '',
    dateTo: '',
    counterparty: '',
    currency: '',
  },
  slaTargets: {
    billingSlaDays: 5,
    apApprovalSlaDays: 8,
  },
  simParams: {
    targetEdgeKey: '',
    waitReductionPct: 50,
    reworkReductionPct: 40,
    hourlyLaborEur: 45,
  },
  selectedNodeActivity: null,
  selectedEdgeKey: null,
  selectedObjectId: null,
};

const $ = (id) => document.getElementById(id);

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function showError(msg) {
  const el = $('pi-error-banner');
  if (!msg) {
    el.style.display = 'none';
    el.textContent = '';
  } else {
    el.style.display = 'flex';
    el.innerHTML = `<span><strong>Process Workspace Guard:</strong> ${esc(msg)}</span>`;
  }
}

function downloadBlob(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function formatMoneyList(list = []) {
  if (!list.length) return '0.00 (no volume)';
  return list.map((m) => m.formatted).join(' | ');
}

function populateControlsFromData() {
  const pSelect = $('pi-perspective-select');
  pSelect.innerHTML = Object.values(PERSPECTIVE_CATALOG)
    .map(
      (p) =>
        `<option value="${esc(p.perspectiveId)}"${p.perspectiveId === state.perspectiveId ? ' selected' : ''}>${esc(p.label)}</option>`
    )
    .join('');

  if (!state.liveGraph) return;
  const cpSet = new Set();
  const curSet = new Set();
  for (const obj of state.liveGraph.objects.values()) {
    if (obj.attributes?.counterpartyName) cpSet.add(String(obj.attributes.counterpartyName));
    if (obj.money?.currency) curSet.add(String(obj.money.currency));
  }

  const cpSelect = $('pi-filter-counterparty');
  const prevCp = state.filters.counterparty;
  cpSelect.innerHTML =
    '<option value="">All Counterparties</option>' +
    [...cpSet]
      .sort()
      .map((c) => `<option value="${esc(c)}"${c === prevCp ? ' selected' : ''}>${esc(c)}</option>`)
      .join('');

  const curSelect = $('pi-filter-currency');
  const prevCur = state.filters.currency;
  curSelect.innerHTML =
    '<option value="">All Currencies</option>' +
    [...curSet]
      .sort()
      .map((c) => `<option value="${esc(c)}"${c === prevCur ? ' selected' : ''}>${esc(c)}</option>`)
      .join('');
}

function recomputeProcessSlice() {
  if (!state.liveGraph) return;
  showError(null);
  const billingSla = Number($('pi-billing-sla').value || 5);
  const apSla = Number($('pi-ap-sla').value || 8);
  state.slaTargets = { billingSlaDays: billingSla, apApprovalSlaDays: apSla };

  state.pi = runProcessIntelligenceV1({
    graph: state.liveGraph,
    artifacts: state.artifacts,
    profiles: state.profiles,
    rejectedRows: state.rejectedRows,
    mappingOverrides: state.mappingOverrides,
    findings: state.findings,
    valueRealization: state.realizationLedger.summarize(),
    tenantContext: state.tenantContext,
    perspectiveId: state.perspectiveId,
    filters: {
      dateFrom: state.filters.dateFrom || null,
      dateTo: state.filters.dateTo || null,
      counterparty: state.filters.counterparty || null,
      currency: state.filters.currency || null,
    },
    slaTargets: state.slaTargets,
    simulationOptions: {
      targetEdgeKey: state.simParams.targetEdgeKey || null,
      waitReductionPct: state.simParams.waitReductionPct,
      reworkReductionPct: state.simParams.reworkReductionPct,
      hourlyLaborRateMinor: BigInt(Math.round(Number(state.simParams.hourlyLaborEur || 45) * 100)),
    },
  });

  if (!state.simParams.targetEdgeKey && state.pi?.performance?.bottlenecks?.[0]) {
    state.simParams.targetEdgeKey = state.pi.performance.bottlenecks[0].edgeKey;
  }
  const traces = state.pi?.perspectiveProjection?.traces || [];
  if (traces.length && (!state.selectedObjectId || !traces.some((t) => t.objectId === state.selectedObjectId))) {
    state.selectedObjectId = traces[0].objectId;
  }
  renderAll();
}

async function runCsvPipeline({ sources, mappingOverrides = {}, isSyntheticDemo, tenantDefaults }) {
  showError(null);
  state.sources = sources;
  state.mappingOverrides = mappingOverrides;
  state.isSyntheticDemo = isSyntheticDemo;
  state.isOcelOnly = false;
  state.actionCenter = new ActionCenter();
  state.evidenceRegistry = new BankEvidenceIngestionRegistry();
  state.realizationLedger = new ValueRealizationLedger();

  const tenantContext = createTenantContext({
    tenantId: tenantDefaults.tenantId || 'LOCAL_PROCESS_OFFICE',
    legalEntityId: tenantDefaults.legalEntityId || 'LOCAL_ENTITY',
    jurisdiction: tenantDefaults.jurisdiction || 'ES',
    baseCurrency: tenantDefaults.baseCurrency || 'EUR',
    processingMode: PROCESSING_MODE.LOCAL_ZERO_EGRESS,
    consentGranted: true,
    externalAiAuthorized: false,
    decimalProfile: tenantDefaults.decimalProfile || 'AUTO',
    dateOrder: tenantDefaults.dateOrder || 'ISO',
    observationCutoffDate: tenantDefaults.observationCutoffDate || new Date().toISOString().slice(0, 10),
    authorizedBankAccounts: tenantDefaults.authorizedBankAccounts || null,
  });
  state.tenantContext = tenantContext;

  const billingSla = Number($('pi-billing-sla').value || 5);
  const apSla = Number($('pi-ap-sla').value || 8);
  state.slaTargets = { billingSlaDays: billingSla, apApprovalSlaDays: apSla };

  const res = await runPlatformAnalysis({
    sources,
    mappingOverrides,
    tenantContext,
    businessGoal: 'ELIMINATE_APPROVAL_BOTTLENECKS',
    isSyntheticDemo,
    actionCenter: state.actionCenter,
    realizationLedger: state.realizationLedger,
    evidenceRegistry: state.evidenceRegistry,
    processPerspectiveId: state.perspectiveId,
    processSlaTargets: state.slaTargets,
  });

  state.workspaceResult = res;
  state.liveGraph = res._liveGraph;
  state.profiles = res.dataQuality.profiles || [];
  state.artifacts = sources.map((s) => ({ sourceId: s.sourceId, filename: s.filename }));
  state.rejectedRows = res.dataQuality.rejectedRows || [];
  state.findings = res.financialIntelligence.findings || [];
  state.pi = res.processIntelligenceV1;
  state.selectedNodeActivity = null;
  state.selectedEdgeKey = null;
  state.simParams.targetEdgeKey = state.pi?.performance?.bottlenecks?.[0]?.edgeKey || '';
  state.selectedObjectId = state.pi?.perspectiveProjection?.traces?.[0]?.objectId || null;

  populateControlsFromData();
  renderAll();
}

function runOcel2LocalPipeline({ filename, rawText }) {
  showError(null);
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    showError(`Invalid OCEL 2.0 JSON in "${filename}": ${err.message}`);
    return;
  }
  const tenantContext = createTenantContext({
    tenantId: 'LOCAL_OCEL2_WORKSPACE',
    legalEntityId: 'OCEL2_LOG',
    jurisdiction: 'GLOBAL',
    baseCurrency: 'EUR',
    processingMode: PROCESSING_MODE.LOCAL_ZERO_EGRESS,
    consentGranted: true,
    externalAiAuthorized: false,
  });

  const graph = fromOcel2(parsed, tenantContext);
  state.isSyntheticDemo = false;
  state.isOcelOnly = true;
  state.tenantContext = tenantContext;
  state.actionCenter = new ActionCenter();
  state.evidenceRegistry = new BankEvidenceIngestionRegistry();
  state.realizationLedger = new ValueRealizationLedger();
  state.liveGraph = graph;
  state.profiles = [];
  state.artifacts = [{ sourceId: 'ocel2_upload', filename }];
  state.rejectedRows = [];
  state.findings = [];
  state.workspaceResult = null;
  state.selectedNodeActivity = null;
  state.selectedEdgeKey = null;

  // Auto-select perspective matching loaded OCEL object types
  const invCount = graph.getObjectsByType('INVOICE').length;
  const supInvCount = graph.getObjectsByType('SUPPLIER_INVOICE').length;
  state.perspectiveId = supInvCount > invCount ? 'P2P_SUPPLIER_INVOICE' : 'O2C_INVOICE';

  populateControlsFromData();
  recomputeProcessSlice();
}

function renderBanner() {
  const pill = $('pi-mode-pill');
  const banner = $('pi-mode-banner');
  const verPill = $('pi-version-pill');
  if (state.pi?.version) verPill.textContent = `V1 (${state.pi.engineDurationMs ?? 0}ms)`;

  if (state.isSyntheticDemo) {
    pill.textContent = 'Mode: Synthetic Demo Data';
    pill.className = 'pill warn';
    banner.className = 'banner demo';
    banner.innerHTML =
      '<span><strong>SYNTHETIC DEMO SCENARIO ACTIVE (Iberia Industrial S.L.):</strong> Synthetic multi-object O2C + P2P dataset for demonstration &mdash; <strong>NOT customer evidence or realized cash</strong>. Upload local CSV/TSV or OCEL 2.0 JSON with consent to analyze your files.</span>';
  } else if (state.isOcelOnly) {
    pill.textContent = 'Mode: Local OCEL 2.0 JSON';
    pill.className = 'pill safe';
    banner.className = 'banner local';
    banner.innerHTML = `<span><strong>LOCAL OCEL 2.0 LOG LOADED IN-BROWSER:</strong> ${esc(state.liveGraph?.objects.size ?? 0)} objects &amp; ${esc(state.liveGraph?.events.size ?? 0)} events parsed locally with zero upload and zero browser storage.</span>`;
  } else {
    pill.textContent = 'Mode: Local Consented CSV/TSV';
    pill.className = 'pill safe';
    banner.className = 'banner local';
    banner.innerHTML = `<span><strong>LOCAL CONSENTED FILES ANALYZED:</strong> Processed ${esc(state.workspaceResult?.dataQuality?.totalInputRows ?? 0)} rows across ${esc(state.sources.length)} local file(s) with zero network egress.</span>`;
  }
}

function renderMappingReviewCard() {
  const card = $('pi-mapping-card');
  if (!state.pendingProfiles.length) {
    card.style.display = 'none';
    return;
  }
  card.style.display = 'block';
  const roleOptions = Object.values(DATASET_ROLES);
  const canonicalFieldOptions = ['', ...Object.keys(FIELD_SYNONYMS)];

  $('pi-mapping-body').innerHTML = state.pendingProfiles
    .map((p) => {
      const roleSelect = `<select data-map-role="${esc(p.sourceId)}">${roleOptions
        .map((r) => `<option value="${esc(r)}"${r === p.datasetRole ? ' selected' : ''}>${esc(r)}</option>`)
        .join('')}</select>`;

      const rowsHtml = (p.mappingProposals || [])
        .map((m) => {
          const selectHtml = `<select data-map-src="${esc(p.sourceId)}" data-map-col="${esc(m.sourceColumn)}">${canonicalFieldOptions
            .map(
              (cf) =>
                `<option value="${esc(cf)}"${cf === (m.canonicalField || '') ? ' selected' : ''}>${esc(cf || '(Ignore Column)')}</option>`
            )
            .join('')}</select>`;
          return `<tr>
            <td class="mono">${esc(m.sourceColumn)}</td>
            <td>${selectHtml}</td>
            <td><span class="tag ${m.status === 'AUTO_MAPPED' ? 'good' : 'warn'}">${esc(m.status)}</span></td>
          </tr>`;
        })
        .join('');

      return `<div style="margin-bottom:14px;padding:10px;border:1px solid var(--border);border-radius:8px;">
        <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:8px;">
          <strong>File: ${esc(p.filename)}</strong>
          <span class="muted">${esc(p.rowCount)} rows | Delimiter "${esc(p.delimiter)}" | Suggested Date: ${esc(p.dateConventionSuggestion)} | Suggested Decimal: ${esc(p.decimalConventionSuggestion)}</span>
          <label class="muted">Dataset Role: ${roleSelect}</label>
        </div>
        <table><thead><tr><th>Source Header</th><th>Mapped Canonical Field</th><th>Status</th></tr></thead><tbody>${rowsHtml}</tbody></table>
      </div>`;
    })
    .join('');
}

function renderOverviewTab() {
  const el = $('tab-overview');
  const pi = state.pi;
  if (!pi || !pi.readiness) {
    el.innerHTML = '<div class="card">No data loaded.</div>';
    return;
  }
  const r = pi.readiness;
  const p = pi.performance;
  const c = pi.conformance;
  const cycleQ = p?.cycleTimeSemantics?.allCasesQuantilesHours || {};

  const readinessClass = r.overallStatus === 'READY' ? 'good' : r.overallStatus === 'PARTIAL_WITH_GAPS' ? 'warn' : 'danger';

  const gapRows = (r.gaps || []).length
    ? r.gaps
        .map(
          (g) => `<tr>
            <td><span class="tag ${g.severity === 'CRITICAL' || g.severity === 'HIGH' ? 'danger' : 'warn'}">${esc(g.severity)}</span></td>
            <td><strong>${esc(g.title)}</strong><div class="muted">${esc(g.detail)}</div></td>
            <td class="mono">${esc(g.affectedCount)}</td>
            <td class="muted">${esc(g.remediation)}</td>
          </tr>`
        )
        .join('')
    : '<tr><td colspan="4" class="muted">Zero structural data readiness gaps detected in active slice.</td></tr>';

  const mappingRows = (r.mappingStatus || []).length
    ? r.mappingStatus
        .map(
          (m) => `<tr>
            <td class="mono">${esc(m.fileName)}</td>
            <td><span class="tag info">${esc(m.detectedRole)}</span></td>
            <td class="mono">${esc(m.rowCount)}</td>
            <td class="mono">${esc(m.dateConvention)} / ${esc(m.decimalConvention)}</td>
            <td class="mono">${esc(m.mappedFieldsCount)} mapped (${esc(m.unmappedHeaders.length)} unmapped)</td>
            <td><span class="tag ${m.mappingConfirmed ? 'good' : 'warn'}">${m.mappingConfirmed ? 'CONFIRMED' : 'PENDING'}</span></td>
          </tr>`
        )
        .join('')
    : '<tr><td colspan="6" class="muted">Direct OCEL 2.0 graph input (no CSV column mapping required).</td></tr>';

  el.innerHTML = `
    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">Cases in Perspective</div>
        <div class="kpi-val">${esc(p?.totalCases ?? 0)}</div>
        <div class="kpi-sub">${esc(p?.completedCount ?? 0)} completed &bull; ${esc(p?.openWipCount ?? 0)} open WIP</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Median / P90 Cycle Time</div>
        <div class="kpi-val">${cycleQ.median !== null && cycleQ.median !== undefined ? `${esc(cycleQ.median)}h` : 'N/A'}</div>
        <div class="kpi-sub">P90: ${cycleQ.p90 !== null && cycleQ.p90 !== undefined ? `${esc(cycleQ.p90)}h` : 'N/A'} (${esc(cycleQ.reliabilityNote || '')})</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Rework Rate &amp; Touches</div>
        <div class="kpi-val">${esc(p?.reworkSummary?.reworkRatePct ?? 0)}%</div>
        <div class="kpi-sub">${esc(p?.reworkSummary?.totalReworkTouches ?? 0)} touches (~${esc(p?.reworkSummary?.estimatedReworkTouchHours ?? 0)}h est.)</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Declarative Compliance</div>
        <div class="kpi-val">${c?.overallCompliancePct !== null && c?.overallCompliancePct !== undefined ? `${esc(c.overallCompliancePct)}%` : 'N/A'}</div>
        <div class="kpi-sub">${esc(c?.totalTrueViolations ?? 0)} true violations &bull; ${esc(c?.totalInsufficientData ?? 0)} insufficient data</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Data Readiness Score</div>
        <div class="kpi-val">${esc(r.readinessScorePct)} / 100</div>
        <div class="kpi-sub"><span class="tag ${readinessClass}">${esc(r.overallStatus)}</span></div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Linked Financial Context</div>
        <div class="kpi-val">${esc(p?.financialContext?.linkedFindingCount ?? 0)} findings</div>
        <div class="kpi-sub">Candidate: ${esc(formatMoneyList(p?.financialContext?.candidateOrExposureByCurrency))}</div>
      </div>
    </div>

    <div class="grid-2">
      <div class="card">
        <h2><span>Data Readiness &amp; 4-Clock Provenance Disclosures</span><span class="tag ${readinessClass}">${esc(r.overallStatus)}</span></h2>
        <p class="muted">
          Exact timestamps: <strong>${esc(r.clockQuality.exactPct)}%</strong> (${esc(r.clockQuality.exactCount)}) &bull;
          Date-only UTC: <strong>${esc(r.clockQuality.dateOnlyPct)}%</strong> (${esc(r.clockQuality.dateOnlyCount)}) &bull;
          Derived milestones: <strong>${esc(r.clockQuality.syntheticPct)}%</strong> (${esc(r.clockQuality.syntheticCount)}) &bull;
          Ambiguous correlations quarantined: <strong>${esc(r.counts.ambiguousCorrelations)}</strong> &bull;
          Negative backward intervals: <strong>${esc(r.dateSemantics.negativeTransitionCount)}</strong>
        </p>
        <table>
          <thead><tr><th>Severity</th><th>Gap &amp; Explanation</th><th>Count</th><th>Remediation</th></tr></thead>
          <tbody>${gapRows}</tbody>
        </table>
      </div>
      <div class="card">
        <h2><span>Financial Integrity Separation &amp; Perspective Info</span><span class="tag info">${esc(pi.perspectiveId)}</span></h2>
        <p class="muted">${esc(pi.perspectiveProjection?.flatteningDisclosure?.flatteningNote)}</p>
        <table>
          <thead><tr><th>Financial Tier</th><th>Per-Currency Total</th><th>Rule / Guardrail</th></tr></thead>
          <tbody>
            <tr>
              <td><span class="tag warn">Candidate / Exposure</span></td>
              <td class="mono">${esc(formatMoneyList(p?.financialContext?.candidateOrExposureByCurrency))}</td>
              <td class="muted">Potentially recoverable; awaits verification / resolution.</td>
            </tr>
            <tr>
              <td><span class="tag good">Verified / Prevented</span></td>
              <td class="mono">${esc(formatMoneyList(p?.financialContext?.verifiedOrPreventedByCurrency))}</td>
              <td class="muted">Verified under rule pack; not yet bank-confirmed cash.</td>
            </tr>
            <tr>
              <td><span class="tag sim">Simulated What-If</span></td>
              <td class="mono">${esc(pi.simulation?.deltas?.projectedLaborCapacityValueFormatted || '0.00 EUR')} (capacity)</td>
              <td class="muted">SIMULATED_PROJECTION_NOT_REALIZED_SAVING.</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <div class="card">
      <h2><span>Source Table Profiling &amp; Mapping Summary</span><span class="muted">${esc(r.counts.objects)} objects &bull; ${esc(r.counts.events)} events &bull; ${esc(r.counts.relations)} relations</span></h2>
      <table>
        <thead><tr><th>Source File</th><th>Detected Role</th><th>Rows</th><th>Date / Decimal</th><th>Mapped Fields</th><th>Status</th></tr></thead>
        <tbody>${mappingRows}</tbody>
      </table>
    </div>
  `;
}

function buildProcessMapSvg(ocDiscovery) {
  const nodes = ocDiscovery?.nodes || [];
  const edges = ocDiscovery?.edges || [];
  if (!nodes.length) {
    return '<div class="muted">No activities in active filter slice to draw OC-DFG map.</div>';
  }

  const phases = ['ORDERING', 'FULFILLMENT', 'BILLING', 'APPROVAL', 'SETTLEMENT', 'EXCEPTION', 'OTHER'];
  const colWidth = 148;
  const startX = 24;
  const byPhase = new Map();
  for (const ph of phases) byPhase.set(ph, []);
  for (const n of nodes) {
    const key = byPhase.has(n.phase) ? n.phase : 'OTHER';
    byPhase.get(key).push(n);
  }
  const activePhases = phases.filter((ph) => byPhase.get(ph).length > 0);
  const maxPerCol = Math.max(1, ...activePhases.map((ph) => byPhase.get(ph).length));
  const svgW = Math.max(880, activePhases.length * colWidth + 60);
  const svgH = Math.max(300, maxPerCol * 95 + 75);

  const pos = new Map();
  activePhases.forEach((ph, cIdx) => {
    const list = byPhase.get(ph);
    list.forEach((n, rIdx) => {
      pos.set(n.activity, {
        x: startX + cIdx * colWidth,
        y: 44 + rIdx * 92,
        w: 126,
        h: 58,
        node: n,
      });
    });
  });

  const phaseHeaders = activePhases
    .map((ph, idx) => `<text x="${startX + idx * colWidth + 63}" y="22" text-anchor="middle" font-size="10" font-weight="700" fill="#64748b">${esc(ph)}</text>`)
    .join('');

  const topEdges = edges.slice(0, 36);
  const maxFreq = Math.max(1, ...topEdges.map((e) => e.transitionCount));
  const edgePaths = topEdges
    .map((e) => {
      const p0 = pos.get(e.from);
      const p1 = pos.get(e.to);
      if (!p0 || !p1) return '';
      const isSelected = state.selectedEdgeKey === e.edgeKey;
      const strokeW = Math.max(1.5, Math.min(6, 1 + (e.transitionCount / maxFreq) * 5));
      const color = isSelected
        ? '#1d4ed8'
        : e.isSelfLoop || e.to.includes('BLOCKED') || e.to.includes('REWORK') || e.to.includes('REVERSED')
          ? '#b91c1c'
          : e.medianWaitHours >= 48
            ? '#d97706'
            : '#475569';

      if (e.from === e.to) {
        const cx = p0.x + p0.w / 2;
        const cy = p0.y;
        return `<path data-edge-key="${esc(e.edgeKey)}" style="cursor:pointer" d="M ${cx - 20} ${cy} C ${cx - 25} ${cy - 34}, ${cx + 25} ${cy - 34}, ${cx + 20} ${cy}" fill="none" stroke="${color}" stroke-width="${strokeW}" marker-end="url(#pi-arrow)" />`;
      }
      const x0 = p0.x + p0.w / 2;
      const y0 = p0.y + p0.h / 2;
      const x1 = p1.x + p1.w / 2;
      const y1 = p1.y + p1.h / 2;
      const curveOffset = p0.x >= p1.x ? -38 : 16;
      const mx = (x0 + x1) / 2;
      const my = (y0 + y1) / 2 + curveOffset;
      return `<g data-edge-key="${esc(e.edgeKey)}" style="cursor:pointer">
        <path d="M ${x0} ${y0} Q ${mx} ${my} ${x1} ${y1}" fill="none" stroke="${color}" stroke-width="${strokeW}" opacity="0.82" marker-end="url(#pi-arrow)" />
        <title>${esc(e.fromLabel)} -> ${esc(e.toLabel)} (${esc(e.objectType)}): ${esc(e.transitionCount)} transitions, median wait ${esc(e.medianWaitHours)}h</title>
      </g>`;
    })
    .join('');

  const nodeBoxes = [...pos.entries()]
    .map(([act, p]) => {
      const n = p.node;
      const isSelected = state.selectedNodeActivity === act;
      const fill = act.includes('BLOCKED') || act.includes('REVERSED') || act.includes('DISPUTE')
        ? '#fef2f2'
        : isSelected
          ? '#dbeafe'
          : '#ffffff';
      const border = isSelected ? '#1d4ed8' : act.includes('BLOCKED') || act.includes('REVERSED') ? '#fca5a5' : '#94a3b8';
      const shortLabel = n.label.length > 22 ? `${n.label.slice(0, 20)}...` : n.label;
      return `<g data-node-activity="${esc(act)}" style="cursor:pointer">
        <rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" rx="7" fill="${fill}" stroke="${border}" stroke-width="${isSelected ? 2.2 : 1.3}" />
        <text x="${p.x + p.w / 2}" y="${p.y + 19}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#0f172a">${esc(shortLabel)}</text>
        <text x="${p.x + p.w / 2}" y="${p.y + 34}" text-anchor="middle" font-size="9.5" fill="#475569">${esc(n.uniqueObjectCount)} obj &bull; ${esc(n.eventCount)} evt</text>
        <text x="${p.x + p.w / 2}" y="${p.y + 48}" text-anchor="middle" font-size="9" fill="#047857">${n.openWipHereCount ? `WIP: ${esc(n.openWipHereCount)}` : esc(n.objectTypes.slice(0, 2).join('+'))}</text>
      </g>`;
    })
    .join('');

  return `<svg viewBox="0 0 ${svgW} ${svgH}" width="100%" height="${svgH}">
    <defs>
      <marker id="pi-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M 0 1 L 10 5 L 0 9 z" fill="#475569" />
      </marker>
    </defs>
    ${phaseHeaders}
    ${edgePaths}
    ${nodeBoxes}
  </svg>`;
}

function renderMapTab() {
  const el = $('tab-map');
  const oc = state.pi?.ocDiscovery;
  const proj = state.pi?.perspectiveProjection;
  if (!oc) {
    el.innerHTML = '<div class="card">No graph discovered.</div>';
    return;
  }

  let inspectorHtml = '<p class="muted">Click any activity node or directed transition edge on the SVG map above to inspect sample-aware quantiles and drill down to affected objects.</p>';
  if (state.selectedEdgeKey) {
    const e = oc.edges.find((x) => x.edgeKey === state.selectedEdgeKey);
    if (e) {
      const q = e.waitQuantilesHours || {};
      const links = (e.sampleObjectIds || [])
        .map((oid) => `<button class="sm" data-jump-object="${esc(oid)}">${esc(oid)}</button>`)
        .join(' ');
      inspectorHtml = `
        <h3>Selected Edge: ${esc(e.fromLabel)} &rarr; ${esc(e.toLabel)} <span class="tag info">${esc(e.objectType)}</span></h3>
        <p>Transitions: <strong>${esc(e.transitionCount)}</strong> (${esc(e.uniqueObjectCount)} unique objects) &bull;
        Median: <strong>${esc(e.medianWaitHours)}h</strong> &bull; P75: <strong>${esc(e.p75WaitHours)}h</strong> &bull; P90: <strong>${esc(e.p90WaitHours)}h</strong> &bull; Total: <strong>${esc(e.totalWaitHours)}h</strong></p>
        <p class="muted">Sample note: ${esc(q.reliabilityNote || '')} &bull; Unknown/Neg/DateOnly: ${esc(e.unknownDurationCount)}/${esc(e.negativeDurationCount)}/${esc(e.dateOnlyCoarseCount)} &bull; Volume: ${esc(formatMoneyList(e.moneyVolume))}</p>
        <div class="btn-row">${links}</div>
      `;
    }
  } else if (state.selectedNodeActivity) {
    const n = oc.nodes.find((x) => x.activity === state.selectedNodeActivity);
    if (n) {
      const links = (n.sampleObjectIds || [])
        .map((oid) => `<button class="sm" data-jump-object="${esc(oid)}">${esc(oid)}</button>`)
        .join(' ');
      inspectorHtml = `
        <h3>Selected Activity: ${esc(n.label)} <span class="tag">${esc(n.activity)}</span></h3>
        <p>Events: <strong>${esc(n.eventCount)}</strong> &bull; Unique objects: <strong>${esc(n.uniqueObjectCount)}</strong> &bull; Open WIP stopped here: <strong>${esc(n.openWipHereCount)}</strong> &bull; Types: ${esc(n.objectTypes.join(', '))}</p>
        <p class="muted">Money Volume: ${esc(formatMoneyList(n.moneyVolume))}</p>
        <div class="btn-row">${links}</div>
      `;
    }
  }

  const fd = proj?.flatteningDisclosure || {};
  const cd = oc.convergenceDivergence || {};

  const convRows = (cd.convergenceHotspots || []).slice(0, 12)
    .map(
      (c) => `<tr>
        <td class="mono">${esc(c.eventId)}</td>
        <td>${esc(c.eventLabel)}</td>
        <td class="mono">${esc(c.objectTypes.join(' + '))}</td>
        <td class="mono">${esc(c.linkedObjectCount)}</td>
        <td class="mono">${esc(c.eventTime)}</td>
      </tr>`
    )
    .join('') || '<tr><td colspan="5" class="muted">No multi-object convergence events detected.</td></tr>';

  const divRows = (cd.divergenceHotspots || []).slice(0, 12)
    .map(
      (d) => `<tr>
        <td class="mono"><button class="sm" data-jump-object="${esc(d.objectId)}">${esc(d.externalRef)}</button></td>
        <td>${esc(d.objectType)} &rarr; ${esc(d.linkedObjectType)}</td>
        <td class="mono">${esc(d.qualifier)}</td>
        <td class="mono">${esc(d.linkedCount)}</td>
      </tr>`
    )
    .join('') || '<tr><td colspan="4" class="muted">No 1:N document divergence splits detected.</td></tr>';

  el.innerHTML = `
    <div class="card">
      <h2>
        <span>Multi-Object Process Map (OC-DFG)</span>
        <span class="tag ${fd.riskLevel === 'NONE' ? 'good' : 'warn'}">Flattening M:N Risk: ${esc(fd.riskLevel || 'NONE')} (${esc(fd.affectedM2MObjectsCount || 0)} objects)</span>
      </h2>
      <p class="muted">${esc(fd.flatteningNote)} Red edges mark rework/exceptions; amber edges mark &ge;48h median waits. Click nodes/edges to drill down.</p>
      <div class="svg-wrap">${buildProcessMapSvg(oc)}</div>
    </div>
    <div class="card">
      <h2><span>Interactive Node / Edge Drill-Down</span></h2>
      ${inspectorHtml}
    </div>
    <div class="grid-eq">
      <div class="card">
        <h2><span>M:N Convergence Hotspots (${esc(cd.convergenceCount ?? 0)})</span></h2>
        <table><thead><tr><th>Event</th><th>Activity</th><th>Joined Types</th><th>Objects</th><th>Timestamp</th></tr></thead><tbody>${convRows}</tbody></table>
      </div>
      <div class="card">
        <h2><span>1:N Divergence Splits (${esc(cd.divergenceCount ?? 0)})</span></h2>
        <table><thead><tr><th>Source Object</th><th>Split Link</th><th>Qualifier</th><th>Children</th></tr></thead><tbody>${divRows}</tbody></table>
      </div>
    </div>
  `;
}

function renderVariantsTab() {
  const el = $('tab-variants');
  const p = state.pi?.performance;
  if (!p) {
    el.innerHTML = '<div class="card">No variants available.</div>';
    return;
  }

  const rows = (p.variants || [])
    .map((v) => {
      const q = v.durationQuantilesHours || {};
      const pills = v.labels
        .map((l) => `<span class="tag ${l.includes('Block') || l.includes('Rework') || l.includes('Reversed') || l.includes('Dispute') ? 'danger' : ''}">${esc(l)}</span>`)
        .join(' &rarr; ');
      const jumpBtns = (v.sampleObjectIds || [])
        .slice(0, 4)
        .map((id) => `<button class="sm" data-jump-object="${esc(id)}">${esc(id)}</button>`)
        .join(' ');
      return `<tr>
        <td class="mono"><strong>${esc(v.variantId)}</strong>${v.isBenchmarkCandidate ? '<div><span class="tag good">Benchmark Candidate</span></div>' : ''}</td>
        <td>${pills}</td>
        <td class="mono">${esc(v.caseCount)} (${esc(v.sharePct)}%)</td>
        <td class="mono">${esc(v.completionRatePct)}%</td>
        <td class="mono">${v.hasRework ? `<span class="tag danger">${esc(v.reworkRatePct)}%</span>` : '0%'}</td>
        <td class="mono">Med: ${q.median ?? 'N/A'}h<br><span class="muted">P90: ${q.p90 ?? 'N/A'}h</span></td>
        <td class="mono">${esc(formatMoneyList(v.moneyVolume))}</td>
        <td>${jumpBtns}</td>
      </tr>`;
    })
    .join('');

  el.innerHTML = `
    <div class="card">
      <h2>
        <span>Process Variants Explorer (${esc(p.variantCount)} distinct paths across ${esc(p.totalCases)} cases)</span>
        <span class="muted">Perspective: ${esc(p.perspectiveId)}</span>
      </h2>
      <table>
        <thead><tr><th>Variant</th><th>Execution Sequence</th><th>Cases (%)</th><th>Completed</th><th>Rework</th><th>Duration (Median / P90)</th><th>Volume</th><th>Inspect Case</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
}

function renderBottlenecksTab() {
  const el = $('tab-bottlenecks');
  const p = state.pi?.performance;
  if (!p) {
    el.innerHTML = '<div class="card">No performance metrics available.</div>';
    return;
  }

  const bRows = (p.bottlenecks || [])
    .map((b) => {
      const q = b.waitQuantilesHours || {};
      return `<tr>
        <td><strong>${esc(b.fromLabel)}</strong> &rarr; <strong>${esc(b.toLabel)}</strong><div class="muted">${esc(b.objectType)} &bull; ${b.isReworkTransition ? '<span class="tag danger">Rework Edge</span>' : 'Standard Flow'}</div></td>
        <td class="mono">${esc(b.transitionCount)} (${esc(b.affectedCaseCount)} cases)</td>
        <td class="mono"><strong>${esc(b.medianWaitHours)}h</strong> / ${esc(b.p90WaitHours)}h<div class="muted">${esc(q.reliabilityNote || '')}</div></td>
        <td class="mono">${esc(b.totalWaitHours)}h</td>
        <td class="mono">${esc(formatMoneyList(b.affectedMoney))}</td>
        <td class="mono">${esc(b.severityScore)}</td>
      </tr>`;
    })
    .join('');

  const cRows = (p.cascades || [])
    .map(
      (c) => `<tr>
        <td><strong>${esc(c.title)}</strong><div class="muted">${esc(c.upstreamStage)} &rArr; ${esc(c.downstreamStage)}</div></td>
        <td class="mono">n=${esc(c.sampleSize)} (${esc(c.coOccurringCases)} affected)<br>${c.pearsonR !== null && c.pearsonR !== undefined ? `r=${esc(c.pearsonR)}` : esc(c.correlationStatus || '')}</td>
        <td>${esc(c.comparisonNote)}<div class="muted">${esc(c.epistemicLabel)}</div></td>
        <td class="mono">${esc(formatMoneyList(c.affectedMoney))}</td>
      </tr>`
    )
    .join('') || '<tr><td colspan="4" class="muted">No cross-object cascades detected.</td></tr>';

  const hRows = (p.handoffs || [])
    .map(
      (h) => `<tr>
        <td>${esc(h.fromRole)} &rarr; ${esc(h.toRole)}</td>
        <td class="mono">${esc(h.handoffCount)} (${esc(h.affectedCaseCount)} cases)</td>
        <td class="mono">${esc(h.waitQuantilesHours?.median ?? 'N/A')}h med / ${esc(h.waitQuantilesHours?.p90 ?? 'N/A')}h P90</td>
      </tr>`
    )
    .join('') || '<tr><td colspan="3" class="muted">No cross-department handoffs detected.</td></tr>';

  const wRows = (p.wipAging?.buckets || [])
    .map(
      (w) => `<tr>
        <td>${esc(w.label)}</td>
        <td class="mono">${esc(w.count)}</td>
        <td class="mono">${esc(formatMoneyList(w.moneyVolume))}</td>
      </tr>`
    )
    .join('');

  const tRows = (p.throughputByMonth || [])
    .map(
      (m) => `<tr>
        <td class="mono">${esc(m.period)}</td>
        <td class="mono">${esc(m.casesStarted)}</td>
        <td class="mono">${esc(m.casesCompleted)}</td>
        <td class="mono">${esc(m.openWipRemaining)}</td>
        <td class="mono">${esc(m.reworkCases)}</td>
        <td class="mono">${esc(formatMoneyList(m.moneyVolume))}</td>
      </tr>`
    )
    .join('');

  el.innerHTML = `
    <div class="card">
      <h2><span>Wait-Time &amp; Queue Bottlenecks</span><span class="tag info">Calendar Wait vs Work Separated</span></h2>
      <p class="muted">${esc(p.cycleTimeSemantics?.workEffortEstimate?.disclosure)} Baseline active effort estimate: <strong>${esc(p.cycleTimeSemantics?.workEffortEstimate?.totalEstimatedActiveHours)}h</strong> across observed activities.</p>
      <table>
        <thead><tr><th>Transition</th><th>Frequency</th><th>Median / P90 Wait</th><th>Total Wait</th><th>Affected Volume</th><th>Severity</th></tr></thead>
        <tbody>${bRows}</tbody>
      </table>
    </div>
    <div class="card">
      <h2><span>Innovation 1: Cross-Object Bottleneck Cascades</span><span class="tag warn">ASSOCIATIONAL_NOT_CAUSAL</span></h2>
      <table>
        <thead><tr><th>Cascade Pattern</th><th>Sample / r</th><th>Cohort Observation</th><th>Exposure Volume</th></tr></thead>
        <tbody>${cRows}</tbody>
      </table>
    </div>
    <div class="grid-eq">
      <div class="card">
        <h2><span>Cross-Role / Department Handoffs</span></h2>
        <table><thead><tr><th>Handoff Boundary</th><th>Count</th><th>Wait (Median / P90)</th></tr></thead><tbody>${hRows}</tbody></table>
      </div>
      <div class="card">
        <h2><span>Open WIP Aging (Cutoff ${esc(p.wipAging?.referenceCutoffDate)})</span></h2>
        <table><thead><tr><th>Age Bucket</th><th>Open Cases</th><th>Open Volume</th></tr></thead><tbody>${wRows}</tbody></table>
      </div>
    </div>
    <div class="card">
      <h2><span>Monthly Arrival &amp; Completion Throughput</span></h2>
      <table><thead><tr><th>Month</th><th>Started</th><th>Completed</th><th>Still Open</th><th>Rework Cases</th><th>Volume</th></tr></thead><tbody>${tRows}</tbody></table>
    </div>
  `;
}

function renderConformanceTab() {
  const el = $('tab-conformance');
  const conf = state.pi?.conformance;
  if (!conf) {
    el.innerHTML = '<div class="card">No conformance results available.</div>';
    return;
  }

  const rows = (conf.rules || [])
    .map((r) => {
      const originTag =
        r.ruleOrigin === 'USER_SPECIFIED_CONFIG'
          ? '<span class="tag info">USER_SPECIFIED_CONFIG</span>'
          : '<span class="tag">DEFAULT_TEMPLATE</span>';
      const devs = (r.deviations || [])
        .slice(0, 6)
        .map((d) => `<li><span class="tag ${d.verdict === 'TRUE_VIOLATION' ? 'danger' : 'warn'}">${esc(d.verdict)}</span> <button class="sm" data-jump-object="${esc(d.objectId)}">${esc(d.externalRef)}</button> &mdash; ${esc(d.detail)}</li>`)
        .join('');
      return `<tr>
        <td class="mono"><strong>${esc(r.ruleId)}</strong><div>${originTag}</div></td>
        <td><strong>${esc(r.name)}</strong><div class="muted">${esc(r.thresholdDescription)}</div>${devs ? `<ul style="margin:6px 0 0;padding-left:16px;font-size:11.5px;">${devs}</ul>` : ''}</td>
        <td class="mono">${esc(r.evaluableCount)}<div class="muted">${esc(r.insufficientDataCount)} insuff. data</div></td>
        <td class="mono">${r.compliancePct !== null ? `${esc(r.compliancePct)}%` : 'N/A'}</td>
        <td class="mono"><span class="tag ${r.trueViolationCount > 0 ? 'danger' : 'good'}">${esc(r.trueViolationCount)} true</span> / ${esc(r.possibleViolationCount)} possible</td>
        <td class="mono">${esc(formatMoneyList(r.trueViolationMoney))}</td>
      </tr>`;
    })
    .join('');

  el.innerHTML = `
    <div class="card">
      <h2>
        <span>Declarative Conformance Checks (Overall Compliance: ${conf.overallCompliancePct !== null ? `${esc(conf.overallCompliancePct)}%` : 'N/A'})</span>
        <span class="tag warn">${esc(conf.totalInsufficientData)} INSUFFICIENT_DATA isolated</span>
      </h2>
      <p class="muted">${esc(conf.methodologyNote)}</p>
      <table>
        <thead><tr><th>Rule &amp; Origin</th><th>Definition &amp; Sample Deviations</th><th>Evaluable</th><th>Compliance</th><th>Violations (True / Possible)</th><th>True-Violation Volume</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    <div class="card">
      <h2><span>Reserved Cycle 2 Formal Alignment Boundary</span><span class="tag">${esc(conf.formalAlignmentContract?.status)}</span></h2>
      <p class="muted">${esc(conf.formalAlignmentContract?.honestyDisclosure)}</p>
    </div>
  `;
}

function renderDriversTab() {
  const el = $('tab-drivers');
  const drv = state.pi?.diagnostics;
  const fps = state.pi?.performance?.counterpartyFingerprints || [];
  if (!drv) {
    el.innerHTML = '<div class="card">No diagnostics available.</div>';
    return;
  }

  const drvRows = (drv.candidateDrivers || [])
    .map(
      (d) => `<tr>
        <td><span class="tag ${d.classification === 'CANDIDATE_DRIVER_OBSERVATIONAL' ? 'warn' : 'info'}">${esc(d.classification)}</span><div class="muted">${esc(d.epistemicLabel)}</div></td>
        <td><strong>${esc(d.factorLabel)}</strong> &rArr; ${esc(d.outcomeLabel)}</td>
        <td class="mono">${esc(d.exposedOutcomeCount)}/${esc(d.exposedCohortSize)} (${esc(d.exposedRatePct)}%)<div class="muted">95% CI ${esc(d.exposedWilson95CI)}</div></td>
        <td class="mono">${esc(d.comparisonOutcomeCount)}/${esc(d.comparisonCohortSize)} (${esc(d.baselineRatePct)}%)</td>
        <td class="mono">${d.liftRatio ? `${esc(d.liftRatio)}x` : 'N/A'} (${d.rateDiffPctPoints >= 0 ? '+' : ''}${esc(d.rateDiffPctPoints)}pp)</td>
      </tr>`
    )
    .join('') || '<tr><td colspan="5" class="muted">No observational factors met minimum sample size threshold (n >= 3 per cohort).</td></tr>';

  const supRows = (drv.insufficientSampleChecks || [])
    .slice(0, 6)
    .map((s) => `<li><span class="tag">SUPPRESSED (n&lt;${esc(s.minRequiredCohortSize)})</span> ${esc(s.factorLabel)} &rArr; ${esc(s.outcomeLabel)}: ${esc(s.explanation)}</li>`)
    .join('');

  const fpRows = fps
    .map(
      (f) => `<tr>
        <td><strong>${esc(f.counterpartyName)}</strong><div class="muted">${f.behavioralTags.map((t) => `<span class="tag">${esc(t)}</span>`).join(' ')}</div></td>
        <td class="mono">${esc(f.caseCount)} <div class="muted">${esc(f.sampleAdequacy)}</div></td>
        <td class="mono">${f.cycleTimeQuantilesHours?.median ?? 'N/A'}h med</td>
        <td class="mono">${esc(f.lateOrOverdueRatePct)}%</td>
        <td class="mono">${esc(f.reworkRatePct)}%</td>
        <td class="mono">${esc(formatMoneyList(f.totalVolume))}</td>
      </tr>`
    )
    .join('') || '<tr><td colspan="6" class="muted">No counterparty fingerprints available.</td></tr>';

  el.innerHTML = `
    <div class="card">
      <h2><span>Observational Cohort Drivers &amp; Uncertainty</span><span class="tag warn">CORRELATION IS NOT CAUSATION</span></h2>
      <p class="muted">${esc(drv.epistemicDisclosure)}</p>
      <table>
        <thead><tr><th>Classification</th><th>Factor &rarr; Outcome</th><th>Exposed Rate (Wilson 95% CI)</th><th>Baseline Rate</th><th>Lift / Delta</th></tr></thead>
        <tbody>${drvRows}</tbody>
      </table>
      ${supRows ? `<h3>Suppressed Low-Sample Checks</h3><ul class="muted">${supRows}</ul>` : ''}
    </div>
    <div class="card">
      <h2><span>Innovation 2: Counterparty &amp; Process Fingerprints</span><span class="muted">Descriptive behavioral patterns</span></h2>
      <table>
        <thead><tr><th>Counterparty &amp; Pattern Tags</th><th>Cases</th><th>Cycle Median</th><th>Late / Overdue Rate</th><th>Rework Rate</th><th>Volume</th></tr></thead>
        <tbody>${fpRows}</tbody>
      </table>
    </div>
  `;
}

function renderSimulationTab() {
  const el = $('tab-simulation');
  const perf = state.pi?.performance;
  const bottlenecks = perf?.bottlenecks || [];
  const sim = runCounterfactualSimulationV1({
    performance: perf,
    findings: state.findings,
    targetEdgeKey: state.simParams.targetEdgeKey,
    waitReductionPct: state.simParams.waitReductionPct,
    reworkReductionPct: state.simParams.reworkReductionPct,
    hourlyLaborRateMinor: BigInt(Math.round(Number(state.simParams.hourlyLaborEur || 45) * 100)),
    defaultCurrency: state.tenantContext?.baseCurrency || 'EUR',
  });
  const recs = state.pi?.recommendations || [];
  const actions = state.actionCenter.list();
  const realSummary = state.realizationLedger.summarize();

  const bOptions = bottlenecks
    .map(
      (b) =>
        `<option value="${esc(b.edgeKey)}"${b.edgeKey === (sim.targetBottleneck?.edgeKey || '') ? ' selected' : ''}>${esc(b.fromLabel)} -> ${esc(b.toLabel)} (${esc(b.totalWaitHours)}h wait)</option>`
    )
    .join('');

  const recCards = recs
    .map((r, idx) => {
      const actionId = `ACT-DEC-${r.recommendationId}`;
      const existingAct = actions.find((a) => a.actionId === actionId);
      return `<div class="rec-card">
        <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;">
          <strong>#${esc(r.priorityRank)} ${esc(r.title)}</strong>
          <div>
            <span class="tag info">${esc(r.category)}</span>
            <span class="tag ${r.confidenceLevel === 'HIGH' ? 'good' : 'warn'}">Confidence: ${esc(r.confidenceLevel)}</span>
            <span class="tag">${esc(r.governanceState)}</span>
          </div>
        </div>
        <div class="rec-grid">
          <div><strong>Target Area:</strong> <span class="mono">${esc(r.targetProcessArea)}</span></div>
          <div><strong>Effort / Owner:</strong> ${esc(r.implementationEffort)} &bull; ${esc(r.ownerRole)}</div>
          <div><strong>Affected Cases:</strong> ${esc(r.affectedCaseCount)}</div>
        </div>
        <p style="margin:6px 0;font-size:12.5px;"><strong>Triggering Evidence:</strong> ${esc(r.triggeringEvidenceSummary)}</p>
        <p style="margin:6px 0;font-size:12.5px;"><strong>Expected Operational Effect:</strong> ${esc(r.expectedOperationalEffect)}</p>
        <p style="margin:6px 0;font-size:12.5px;"><strong>Financial Relevance:</strong> ${esc(r.expectedFinancialRelevance.summaryFormatted)}</p>
        <p style="margin:6px 0;font-size:12px;" class="muted"><strong>Next Human Step:</strong> ${esc(r.suggestedNextHumanStep)} | Evidence Hash: <span class="mono">${esc(r.evidenceHash)}</span></p>
        <div class="btn-row" style="margin-top:8px;">
          <button class="primary sm" data-propose-rec="${esc(idx)}"${existingAct ? ' disabled' : ''}>${existingAct ? `Proposed (${esc(existingAct.status)})` : 'Propose to Action Center (Human Review)'}</button>
        </div>
      </div>`;
    })
    .join('');

  const actionRows = actions
    .filter((a) => String(a.decisionId || '').startsWith('DEC-REC-') || a.actionId.startsWith('ACT-'))
    .slice(0, 12)
    .map((a) => {
      const canDecide = a.status === ACTION_STATUS.PROPOSED;
      return `<tr>
        <td class="mono">${esc(a.actionId)}</td>
        <td><strong>${esc(a.title)}</strong><div class="muted">${esc(a.expectedImpactFormatted)}</div></td>
        <td><span class="tag ${a.status === 'APPROVED_BY_HUMAN' ? 'good' : a.status === 'BLOCKED_PENDING_LEGAL_DECISION' || a.status === 'REJECTED_BY_HUMAN' ? 'danger' : 'warn'}">${esc(a.status)}</span></td>
        <td>
          ${canDecide ? `<div class="btn-row"><button class="good sm" data-approve-action="${esc(a.actionId)}">Approve</button><button class="danger sm" data-reject-action="${esc(a.actionId)}">Reject</button></div>` : `<span class="muted">${esc(a.approvalAudit?.actorName || 'Closed/Blocked')}</span>`}
        </td>
      </tr>`;
    })
    .join('') || '<tr><td colspan="4" class="muted">No actions in queue yet.</td></tr>';

  el.innerHTML = `
    <div class="banner sim">
      <span><strong>SIMULATION STATUS: ${esc(sim.projectionStatus)}</strong> &mdash; Counterfactuals do NOT generate realized cash savings or affect verified entitlements.</span>
    </div>
    <div class="card">
      <h2><span>Counterfactual What-If Simulator</span></h2>
      <div class="controls-bar" style="margin-bottom:10px;">
        <label class="field">Target Bottleneck Edge<select id="pi-sim-edge">${bOptions}</select></label>
        <label class="field">Wait Reduction (%): <span id="pi-sim-wait-lbl">${esc(state.simParams.waitReductionPct)}%</span>
          <input id="pi-sim-wait" type="range" min="0" max="90" value="${esc(state.simParams.waitReductionPct)}">
        </label>
        <label class="field">Rework Reduction (%): <span id="pi-sim-rework-lbl">${esc(state.simParams.reworkReductionPct)}%</span>
          <input id="pi-sim-rework" type="range" min="0" max="90" value="${esc(state.simParams.reworkReductionPct)}">
        </label>
        <label class="field">Labor Assumption (${esc(state.tenantContext?.baseCurrency || 'EUR')}/hr)
          <input id="pi-sim-labor" type="number" min="10" max="500" value="${esc(state.simParams.hourlyLaborEur)}">
        </label>
      </div>
      <div class="kpi-grid">
        <div class="kpi-card"><div class="kpi-label">Observed Baseline Wait</div><div class="kpi-val">${esc(sim.baseline.targetTransitionWaitHours)}h</div><div class="kpi-sub">Across target bottleneck</div></div>
        <div class="kpi-card"><div class="kpi-label">Simulated Wait Saved</div><div class="kpi-val">${esc(sim.deltas.projectedWaitHoursSaved)}h</div><div class="kpi-sub">Case median: ${sim.baseline.baselineCaseMedianCycleHours ?? 'N/A'}h &rarr; ${sim.deltas.projectedCaseMedianCycleHoursAfter ?? 'N/A'}h</div></div>
        <div class="kpi-card"><div class="kpi-label">Simulated Capacity Release</div><div class="kpi-val">${esc(sim.deltas.projectedStaffHoursSaved)}h</div><div class="kpi-sub">${esc(sim.deltas.projectedLaborCapacityValueFormatted)} (internal capacity only)</div></div>
        <div class="kpi-card"><div class="kpi-label">Candidate Exposure Impact</div><div class="kpi-val" style="font-size:15px;">${esc(formatMoneyList(sim.deltas.projectedCandidateExposureImpactByCurrency))}</div><div class="kpi-sub">Non-cash modeled scenario impact</div></div>
      </div>
      <div class="grid-eq">
        <div>
          <h3>Quantities Held Fixed in Counterfactual</h3>
          <ul class="muted">${sim.quantitiesHeldFixed.map((q) => `<li>${esc(q)}</li>`).join('')}</ul>
        </div>
        <div>
          <h3>Sensitivity Presets (25% / 50% / 75%)</h3>
          <table><thead><tr><th>Reduction</th><th>Wait Saved</th><th>Staff Hours</th><th>Capacity Value (Non-Cash)</th></tr></thead>
          <tbody>${sim.sensitivityPresets.map((s) => `<tr><td class="mono">${esc(s.waitReductionPct)}%</td><td class="mono">${esc(s.projectedWaitHoursSaved)}h</td><td class="mono">${esc(s.projectedStaffHoursSaved)}h</td><td class="mono">${esc(s.projectedLaborCapacityValue)}</td></tr>`).join('')}</tbody></table>
        </div>
      </div>
    </div>

    <div class="card">
      <h2><span>Explainable Improvement Recommendations (${esc(recs.length)})</span><span class="tag info">Human Approval Required</span></h2>
      ${recCards || '<p class="muted">No improvement recommendations generated on active slice.</p>'}
    </div>

    <div class="card">
      <h2>
        <span>Human-Gated Action Center Queue</span>
        <label class="muted">Approver Name: <input id="pi-approver-name" type="text" value="Operations Controller" style="width:180px;"></label>
      </h2>
      <table>
        <thead><tr><th>Action ID</th><th>Proposal &amp; Impact Disclosure</th><th>Status</th><th>Decision</th></tr></thead>
        <tbody>${actionRows}</tbody>
      </table>
      <p class="muted" style="margin-top:8px;">
        <strong>Realization Ledger Separation Check:</strong> Bank-Confirmed Cash =
        <span class="mono">${esc(realSummary.currencySummaries?.[0] ? `${formatMinorToDecimal(realSummary.currencySummaries[0].bankConfirmedCashMinor, realSummary.currencySummaries[0].currency)} ${realSummary.currencySummaries[0].currency}` : '0.00 EUR')}</span>
        (proposing or simulating process improvements never inflates verified entitlements or bank-confirmed cash).
      </p>
    </div>
  `;
}

function renderEvidenceTab() {
  const el = $('tab-evidence');
  const traces = state.pi?.perspectiveProjection?.traces || [];
  const capReg = state.pi?.capabilityTruthRegistry || PROCESS_INTELLIGENCE_CAPABILITY_REGISTRY;

  const selectedTrace = traces.find((t) => t.objectId === state.selectedObjectId) || traces[0] || null;
  const traceOptions = traces
    .map(
      (t) =>
        `<option value="${esc(t.objectId)}"${selectedTrace && t.objectId === selectedTrace.objectId ? ' selected' : ''}>${esc(t.externalRef)} (${esc(t.objectType)} &bull; ${esc(t.events.length)} events)</option>`
    )
    .join('');

  let traceDetailHtml = '<p class="muted">Select an object instance to view its event clocks and lineage.</p>';
  if (selectedTrace) {
    const evtRows = selectedTrace.events
      .map(
        (e) => `<tr>
          <td class="mono">${esc(e.eventTime)}</td>
          <td><strong>${esc(e.eventLabel || e.eventType)}</strong></td>
          <td><span class="tag ${e.timePrecision === 'SYNTHETIC_MILESTONE' ? 'warn' : 'info'}">${esc(e.timePrecision)}</span></td>
          <td class="mono">${esc(e.eventId)}</td>
          <td class="mono">${esc(e.lineage?.artifactId || 'OCEL2')}</td>
        </tr>`
      )
      .join('');
    traceDetailHtml = `
      <p><strong>${esc(selectedTrace.externalRef)}</strong> (<span class="mono">${esc(selectedTrace.objectId)}</span>) &bull;
      Counterparty: <strong>${esc(selectedTrace.counterpartyName || 'N/A')}</strong> &bull;
      Completed: <strong>${selectedTrace.isCompleted ? 'Yes' : 'Open WIP'}</strong> &bull;
      Rework touches: <strong>${esc(selectedTrace.reworkTouches)}</strong> &bull;
      Related IDs: <span class="mono">${esc(selectedTrace.linkedObjectIds.join(', ') || 'None')}</span></p>
      <table>
        <thead><tr><th>Timestamp</th><th>Event</th><th>Clock Precision</th><th>Event ID</th><th>Source Provenance</th></tr></thead>
        <tbody>${evtRows}</tbody>
      </table>
    `;
  }

  const capRows = capReg
    .map((c) => {
      const cls = c.status === 'IMPLEMENTED_IN_V1' ? 'good' : c.status === 'BLOCKED_OR_GATED' ? 'danger' : 'warn';
      return `<tr>
        <td class="mono">${esc(c.capabilityId)}</td>
        <td><strong>${esc(c.name)}</strong><div class="muted">${esc(c.honestyNote)}</div></td>
        <td><span class="tag ${cls}">${esc(c.status)}</span></td>
        <td class="mono">${esc(c.modulePath)}</td>
      </tr>`;
    })
    .join('');

  el.innerHTML = `
    <div class="card">
      <h2>
        <span>Object Timeline &amp; Provenance Inspector</span>
        <select id="pi-trace-select">${traceOptions}</select>
      </h2>
      ${traceDetailHtml}
    </div>
    <div class="card">
      <h2><span>Live Process Intelligence V1 Capability Truth Registry</span><span class="tag good">Zero Capability Inflation</span></h2>
      <table>
        <thead><tr><th>ID</th><th>Capability &amp; Honesty Disclosure</th><th>Status</th><th>Module Reference</th></tr></thead>
        <tbody>${capRows}</tbody>
      </table>
    </div>
  `;
}

function renderAll() {
  renderBanner();
  renderOverviewTab();
  renderMapTab();
  renderVariantsTab();
  renderBottlenecksTab();
  renderConformanceTab();
  renderDriversTab();
  renderSimulationTab();
  renderEvidenceTab();
}

function switchTab(tabName) {
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  document.querySelectorAll('.panel').forEach((panel) => {
    panel.classList.toggle('active', panel.id === `tab-${tabName}`);
  });
}

function wireEvents() {
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  $('pi-perspective-select').addEventListener('change', (e) => {
    state.perspectiveId = e.target.value;
    state.selectedNodeActivity = null;
    state.selectedEdgeKey = null;
    recomputeProcessSlice();
  });

  $('pi-billing-sla').addEventListener('change', recomputeProcessSlice);
  $('pi-ap-sla').addEventListener('change', recomputeProcessSlice);

  $('pi-btn-apply-filters').addEventListener('click', () => {
    state.filters = {
      dateFrom: $('pi-filter-from').value,
      dateTo: $('pi-filter-to').value,
      counterparty: $('pi-filter-counterparty').value,
      currency: $('pi-filter-currency').value,
    };
    recomputeProcessSlice();
  });

  $('pi-btn-clear-filters').addEventListener('click', () => {
    $('pi-filter-from').value = '';
    $('pi-filter-to').value = '';
    $('pi-filter-counterparty').value = '';
    $('pi-filter-currency').value = '';
    state.filters = { dateFrom: '', dateTo: '', counterparty: '', currency: '' };
    recomputeProcessSlice();
  });

  $('pi-btn-export-ocel2').addEventListener('click', () => {
    if (!state.liveGraph) return;
    const payload = JSON.stringify(toOcel2(state.liveGraph), null, 2);
    downloadBlob(`invoiceguard-ocel2-${Date.now()}.json`, payload, 'application/json');
  });

  $('pi-btn-load-demo').addEventListener('click', () => {
    state.pendingSources = [];
    state.pendingProfiles = [];
    renderMappingReviewCard();
    runCsvPipeline({
      sources: SYNTHETIC_ENTERPRISE_SCENARIO.sources,
      isSyntheticDemo: true,
      tenantDefaults: SYNTHETIC_ENTERPRISE_SCENARIO.tenantContextDefaults,
    });
  });

  $('pi-btn-analyze-files').addEventListener('click', async () => {
    showError(null);
    const files = [...($('pi-file-input').files || [])];
    if (!files.length) {
      showError('Select one or more local CSV, TSV, TXT, or OCEL 2.0 JSON files first.');
      return;
    }
    if (!$('pi-consent-check').checked) {
      showError('Explicit consent checkbox must be ticked before reading or processing local customer files.');
      return;
    }

    const jsonFiles = files.filter((f) => f.name.toLowerCase().endsWith('.json'));
    const tableFiles = files.filter((f) => !f.name.toLowerCase().endsWith('.json'));

    if (jsonFiles.length > 0 && tableFiles.length === 0) {
      const rawText = await jsonFiles[0].text();
      state.pendingSources = [];
      state.pendingProfiles = [];
      renderMappingReviewCard();
      runOcel2LocalPipeline({ filename: jsonFiles[0].name, rawText });
      return;
    }

    const sources = [];
    const profiles = [];
    for (let i = 0; i < tableFiles.length; i++) {
      const f = tableFiles[i];
      const rawText = await f.text();
      const sourceId = `local_${i + 1}_${f.name.replace(/[^a-zA-Z0-9_]/g, '_')}`;
      sources.push({ sourceId, filename: f.name, rawText });
      profiles.push(
        profileDataset({
          sourceId,
          filename: f.name,
          rawText,
          tenantId: 'LOCAL_PROCESS_OFFICE',
          consentGranted: true,
        })
      );
    }
    state.pendingSources = sources;
    state.pendingProfiles = profiles;
    renderMappingReviewCard();
  });

  $('pi-btn-cancel-mapping').addEventListener('click', () => {
    state.pendingSources = [];
    state.pendingProfiles = [];
    renderMappingReviewCard();
  });

  $('pi-btn-confirm-mapping').addEventListener('click', () => {
    if (!state.pendingSources.length) return;
    const overrides = {};
    const finalSources = state.pendingSources.map((s) => ({ ...s }));
    document.querySelectorAll('[data-map-role]').forEach((sel) => {
      const sid = sel.dataset.mapRole;
      const src = finalSources.find((x) => x.sourceId === sid);
      if (src) src.role = sel.value;
      overrides[sid] = overrides[sid] || {};
      overrides[sid].__role = sel.value;
      overrides[sid].__confirmed = true;
    });
    document.querySelectorAll('[data-map-src]').forEach((sel) => {
      const sid = sel.dataset.mapSrc;
      const col = sel.dataset.mapCol;
      overrides[sid] = overrides[sid] || {};
      if (sel.value) overrides[sid][col] = sel.value;
    });

    const sourcesToRun = finalSources;
    state.pendingSources = [];
    state.pendingProfiles = [];
    renderMappingReviewCard();

    runCsvPipeline({
      sources: sourcesToRun,
      mappingOverrides: overrides,
      isSyntheticDemo: false,
      tenantDefaults: {
        tenantId: 'LOCAL_CONSENTED_OFFICE',
        legalEntityId: 'LOCAL_CONSENTED_ENTITY',
        jurisdiction: 'ES',
        baseCurrency: 'EUR',
      },
    });
  });

  // Delegated interactive handlers across tabs
  document.addEventListener('click', (ev) => {
    const nodeEl = ev.target.closest('[data-node-activity]');
    if (nodeEl) {
      state.selectedNodeActivity = nodeEl.dataset.nodeActivity;
      state.selectedEdgeKey = null;
      renderMapTab();
      return;
    }
    const edgeEl = ev.target.closest('[data-edge-key]');
    if (edgeEl) {
      state.selectedEdgeKey = edgeEl.dataset.edgeKey;
      state.selectedNodeActivity = null;
      renderMapTab();
      return;
    }
    const jumpEl = ev.target.closest('[data-jump-object]');
    if (jumpEl) {
      state.selectedObjectId = jumpEl.dataset.jumpObject;
      renderEvidenceTab();
      switchTab('evidence');
      return;
    }
    const propEl = ev.target.closest('[data-propose-rec]');
    if (propEl) {
      const idx = Number(propEl.dataset.proposeRec);
      const rec = state.pi?.recommendations?.[idx];
      if (rec) {
        submitRecommendationToActionCenter({
          recommendation: rec,
          actionCenter: state.actionCenter,
          tenantContext: state.tenantContext,
        });
        renderSimulationTab();
      }
      return;
    }
    const appEl = ev.target.closest('[data-approve-action]');
    if (appEl) {
      const actorName = $('pi-approver-name')?.value?.trim() || 'Operations Controller';
      state.actionCenter.approveAction(appEl.dataset.approveAction, {
        actorName,
        actorRole: 'FINANCE_CONTROLLER',
        rationale: 'Reviewed in Process Intelligence V1 workspace.',
      });
      renderSimulationTab();
      return;
    }
    const rejEl = ev.target.closest('[data-reject-action]');
    if (rejEl) {
      const actorName = $('pi-approver-name')?.value?.trim() || 'Operations Controller';
      state.actionCenter.rejectAction(rejEl.dataset.rejectAction, {
        actorName,
        rationale: 'Dismissed in Process Intelligence V1 workspace.',
      });
      renderSimulationTab();
    }
  });

  document.addEventListener('input', (ev) => {
    if (ev.target.id === 'pi-sim-wait') {
      state.simParams.waitReductionPct = Number(ev.target.value);
      renderSimulationTab();
    } else if (ev.target.id === 'pi-sim-rework') {
      state.simParams.reworkReductionPct = Number(ev.target.value);
      renderSimulationTab();
    }
  });

  document.addEventListener('change', (ev) => {
    if (ev.target.id === 'pi-sim-edge') {
      state.simParams.targetEdgeKey = ev.target.value;
      renderSimulationTab();
    } else if (ev.target.id === 'pi-sim-labor') {
      state.simParams.hourlyLaborEur = Number(ev.target.value || 45);
      renderSimulationTab();
    } else if (ev.target.id === 'pi-trace-select') {
      state.selectedObjectId = ev.target.value;
      renderEvidenceTab();
    }
  });
}

// Initialize cleanly with synthetic demo scenario
wireEvents();
runCsvPipeline({
  sources: SYNTHETIC_ENTERPRISE_SCENARIO.sources,
  isSyntheticDemo: true,
  tenantDefaults: SYNTHETIC_ENTERPRISE_SCENARIO.tenantContextDefaults,
});
