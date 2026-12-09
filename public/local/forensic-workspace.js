// InvoiceGuard Financial Truth Graph & Leakage Control — Zero-Egress Browser Controller
// Executes multi-client isolated file ingestion, 10-category schema discovery/confirmation,
// 2-stage truth graph reconstruction, 5-family leakage detection, connected case management,
// strict 5-bucket value truth tracking, pre-disbursement control governance & forensic exports
// completely inside browser memory under CSP connect-src 'none'.

import {
  formatMinorToDecimal,
  parseMoneyToMinor,
} from '/local/platform/src/platform/contracts.js';
import {
  CONTROL_REVIEW_DECISION,
} from '/local/platform/src/actions/action-center.js';
import {
  buildForensicExportPackage,
  DEFERRED_IMMUNE_SYSTEM_PROPOSALS,
  DETECTION_FAMILY,
  FINANCIAL_CASE_STATUS,
  GestoriaForensicWorkspaceManager,
  runFinancialTruthAndControlPipeline,
  SYNTHETIC_GESTORIA_FORENSIC_PORTFOLIO,
  TRUTH_SOURCE_CATEGORY,
} from '/local/platform/src/financial-truth/index.js';
import {
  FORENSIC_CANONICAL_FIELDS,
} from '/local/platform/src/financial-truth/ingestion/schema-discovery-mapper.js';

const state = {
  manager: null,
  activeClientId: null,
  isSyntheticDemo: true,
  selectedTxId: null,
  selectedCaseId: null,
  familyFilter: 'ALL',
  severityFilter: 'ALL',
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
  const el = $('ftg-error-banner');
  if (!msg) {
    el.style.display = 'none';
    el.textContent = '';
  } else {
    el.style.display = 'flex';
    el.innerHTML = `<span><strong>Guardrail / Validation Message:</strong> ${esc(msg)}</span>`;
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

function fmtMoneyBucketList(list = []) {
  if (!list || !list.length) return '0.00 (none)';
  return list.map((x) => x.formatted).join(' | ');
}

function activeWorkspace() {
  if (!state.manager || !state.activeClientId) return null;
  return state.manager.getClientWorkspace(state.activeClientId);
}

function switchTab(tabName) {
  document.querySelectorAll('.tab-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === tabName);
  });
  document.querySelectorAll('.panel').forEach((p) => {
    p.classList.toggle('active', p.id === `tab-${tabName}`);
  });
}

function initSyntheticPortfolio() {
  showError(null);
  const mgr = new GestoriaForensicWorkspaceManager({
    firmId: SYNTHETIC_GESTORIA_FORENSIC_PORTFOLIO.portfolioId,
    firmName: SYNTHETIC_GESTORIA_FORENSIC_PORTFOLIO.gestoriaFirmName,
  });

  for (const client of SYNTHETIC_GESTORIA_FORENSIC_PORTFOLIO.clients) {
    mgr.createClientWorkspace({
      clientWorkspaceId: client.clientWorkspaceId,
      clientName: client.clientName,
      legalEntityId: client.legalEntityId,
      jurisdiction: client.jurisdiction,
      baseCurrency: client.baseCurrency,
      consentGranted: true,
    });
    mgr.importClientSources(client.clientWorkspaceId, client.sources);
    mgr.confirmAndRunClientAnalysis(client.clientWorkspaceId, {
      confirmedBy: 'Synthetic Demo Initializer',
      runPipelineFn: runFinancialTruthAndControlPipeline,
    });
  }

  state.manager = mgr;
  state.isSyntheticDemo = true;
  state.activeClientId = SYNTHETIC_GESTORIA_FORENSIC_PORTFOLIO.clients[0].clientWorkspaceId;
  const ws = activeWorkspace();
  state.selectedTxId = ws?.lastPipelineResult?.graphSnapshot?.economicTransactions?.[0]?.economicTransactionId || null;
  state.selectedCaseId = ws?.cases?.[0]?.caseId || null;
  renderAll();
}

function renderClientSelectorAndBanner() {
  const pill = $('ftg-mode-pill');
  const clientPill = $('ftg-client-pill');
  const banner = $('ftg-mode-banner');
  const sel = $('ftg-client-select');

  if (!state.manager) return;
  const overview = state.manager.getSanitizedPortfolioOverview();
  const ws = activeWorkspace();

  sel.innerHTML = overview.clients
    .map(
      (c) =>
        `<option value="${esc(c.clientWorkspaceId)}"${c.clientWorkspaceId === state.activeClientId ? ' selected' : ''}>${esc(c.clientName)} (${esc(c.coveragePct)}% coverage, ${esc(c.openCaseCount)} cases)</option>`
    )
    .join('');

  clientPill.textContent = ws ? `Active Client: ${ws.clientName}` : 'Client: None';

  if (state.isSyntheticDemo) {
    pill.textContent = 'Mode: Synthetic Gestoría Demo';
    pill.className = 'pill warn';
    banner.className = 'banner demo';
    banner.innerHTML =
      '<span><strong>SYNTHETIC FORENSIC DEMO (NOT REAL CUSTOMER DATA):</strong> Includes <em>Iberia Manufactura S.L.</em> (10/10 categories) and <em>Levante Logistica S.A.</em> (partial exports showing honest missing-evidence coverage gaps). Upload client files above with explicit consent to isolate real engagements.</span>';
  } else {
    pill.textContent = 'Mode: Local Consented Client';
    pill.className = 'pill safe';
    banner.className = 'banner local';
    banner.innerHTML = `<span><strong>LOCAL ISOLATED FORENSIC WORKSPACE:</strong> Firm <strong>${esc(overview.firmName)}</strong> managing <strong>${esc(overview.totalClients)}</strong> isolated client container(s) strictly inside browser memory. Zero server uploads.</span>`;
  }
}

function renderPortfolioTab() {
  const el = $('tab-portfolio');
  if (!state.manager) return;
  const ov = state.manager.getSanitizedPortfolioOverview();
  const pt = ov.portfolioTotalsSeparatedByCurrencyAndCategory;

  const clientRows = ov.clients
    .map((c) => {
      const eurRow = (c.currencySummaries || []).find((x) => x.currency === 'EUR') || c.currencySummaries?.[0];
      return `<tr>
        <td><strong>${esc(c.clientName)}</strong><div class="muted mono">${esc(c.clientWorkspaceId)} (${esc(c.jurisdiction)})</div></td>
        <td><span class="tag ${c.auditStatus === 'ANALYZED_HIGH_COVERAGE' ? 'good' : 'warn'}">${esc(c.auditStatus)}</span></td>
        <td class="mono">${esc(c.coveragePct)}%</td>
        <td class="mono">${esc(c.totalFindings)} / ${esc(c.openCaseCount)}</td>
        <td class="mono">${c.holdControlCount > 0 ? `<span class="tag hold">${esc(c.holdControlCount)} holds</span>` : '0'}</td>
        <td class="mono">${eurRow ? esc(eurRow.potentialExposureFormatted) : '0.00'}</td>
        <td class="mono">${eurRow ? esc(eurRow.evidenceSupportedOverpaymentFormatted) : '0.00'}</td>
        <td class="mono">${eurRow ? esc(eurRow.verifiedPreventedPaymentFormatted) : '0.00'}</td>
        <td><button class="primary sm" data-switch-client="${esc(c.clientWorkspaceId)}">Investigate Client</button></td>
      </tr>`;
    })
    .join('');

  el.innerHTML = `
    <div class="banner local" style="margin-bottom:12px;">
      <span><strong>Firm Portfolio Isolation Guarantee:</strong> ${esc(ov.crossClientIsolationPolicy)} &mdash; Summarizes audit health across clients without mixing supplier records, IBANs, or findings between engagements.</span>
    </div>
    <div class="value-grid">
      <div class="val-card"><div class="val-label">Portfolio Potential Exposure</div><div class="val-amount">${esc(fmtMoneyBucketList(pt.potentialExposure))}</div><div class="val-sub">Deduplicated across client anchors</div></div>
      <div class="val-card"><div class="val-label">Evidenced Overpayment</div><div class="val-amount">${esc(fmtMoneyBucketList(pt.evidenceSupportedOverpayment))}</div><div class="val-sub">Bank/settlement-backed excess</div></div>
      <div class="val-card"><div class="val-label">Confirmed Recovered</div><div class="val-amount">${esc(fmtMoneyBucketList(pt.confirmedRecoveredAmount))}</div><div class="val-sub">Requires proof ref + confirmer</div></div>
      <div class="val-card"><div class="val-label">Verified Prevented Holds</div><div class="val-amount">${esc(fmtMoneyBucketList(pt.verifiedPreventedPayment))}</div><div class="val-sub">Human-approved holds w/ proof</div></div>
      <div class="val-card"><div class="val-label">Simulated / Hypothetical</div><div class="val-amount">${esc(fmtMoneyBucketList(pt.simulatedOrHypotheticalSavings))}</div><div class="val-sub">Process scenario only (non-cash)</div></div>
    </div>
    <div class="card">
      <h2><span>Gestor&iacute;a / Accounting Practice Client Workspaces (${esc(ov.totalClients)})</span><span class="tag info">${esc(ov.firmName)}</span></h2>
      <table>
        <thead><tr><th>Isolated Client</th><th>Audit Status</th><th>10-Cat Coverage</th><th>Findings / Cases</th><th>Payment Holds</th><th>Potential Exposure</th><th>Overpayment</th><th>Prevented</th><th>Action</th></tr></thead>
        <tbody>${clientRows}</tbody>
      </table>
    </div>
  `;
}

function renderImportAndMapTab() {
  const el = $('tab-importmap');
  const ws = activeWorkspace();
  if (!ws) {
    el.innerHTML = '<div class="card">Select or create a client workspace first.</div>';
    return;
  }

  const session = ws.confirmedMappingSession || ws.discoverySession;
  if (!session) {
    el.innerHTML = '<div class="card">No files imported in this isolated client workspace yet. Select local CSV/TSV files above and click "1. Import & Discover Schemas".</div>';
    return;
  }

  const cov = session.coverageMatrix || { categories: [], presentCount: 0, totalCategories: 10, coveragePct: 0 };
  const covRows = cov.categories
    .map(
      (c) => `<tr>
        <td><strong>${esc(c.label)}</strong><div class="muted mono">${esc(c.category)}</div></td>
        <td><span class="tag ${c.present ? 'good' : 'warn'}">${c.present ? 'PRESENT' : 'MISSING'}</span></td>
        <td class="mono">${esc(c.rowCount)} rows (${esc(c.sourceCount)} file)</td>
        <td class="muted">${c.present ? esc(c.coverageRole) : esc(c.missingImpact)}</td>
      </tr>`
    )
    .join('');

  const allCats = Object.values(TRUTH_SOURCE_CATEGORY);
  const allFields = ['', ...FORENSIC_CANONICAL_FIELDS];
  const discSources = ws.discoverySession?.sources || [];

  const fileCards = discSources
    .map((src) => {
      const existingConf = ws.confirmedMappingSession?.sources?.find((x) => x.sourceId === src.sourceId);
      const activeCat = existingConf?.confirmedCategory || src.proposedCategory;
      const activeDate = existingConf?.dateOrder || src.dateOrderSuggestion;
      const activeDec = existingConf?.decimalProfile || src.decimalProfileSuggestion;

      const catSelect = `<select data-ftg-cat="${esc(src.sourceId)}">${allCats
        .map((c) => `<option value="${esc(c)}"${c === activeCat ? ' selected' : ''}>${esc(c)}</option>`)
        .join('')}</select>`;
      const dateSelect = `<select data-ftg-date="${esc(src.sourceId)}">${['ISO', 'DMY', 'MDY']
        .map((d) => `<option value="${esc(d)}"${d === activeDate ? ' selected' : ''}>${esc(d)}</option>`)
        .join('')}</select>`;
      const decSelect = `<select data-ftg-dec="${esc(src.sourceId)}">${['STRICT_ISO_DOT', 'SPANISH_COMMA', 'AUTO']
        .map((d) => `<option value="${esc(d)}"${d === activeDec ? ' selected' : ''}>${esc(d)}</option>`)
        .join('')}</select>`;

      const colRows = (src.columnProposals || [])
        .map((cp) => {
          const curMapped = existingConf
            ? (existingConf.confirmedColumns?.[cp.sourceHeader] || '')
            : (cp.proposedCanonicalField || '');
          const fieldSel = `<select data-ftg-col-src="${esc(src.sourceId)}" data-ftg-col-hdr="${esc(cp.sourceHeader)}">${allFields
            .map((f) => `<option value="${esc(f)}"${f === curMapped ? ' selected' : ''}>${esc(f || '(Ignore Column)')}</option>`)
            .join('')}</select>`;
          return `<tr>
            <td class="mono">${esc(cp.sourceHeader)}</td>
            <td>${fieldSel}</td>
            <td class="muted mono">${esc((cp.samples || []).join(' | '))}</td>
            <td><span class="tag ${curMapped ? 'good' : 'warn'}">${curMapped ? esc(cp.status) : 'UNMAPPED'}</span></td>
          </tr>`;
        })
        .join('');

      return `<div class="case-box">
        <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-bottom:8px;">
          <strong>${esc(src.filename)} (${esc(src.rowCount)} rows &bull; SHA-256 ${esc(src.artifact.sourceSha256.slice(0, 12))}...)</strong>
          <div class="btn-row">
            <label class="muted">Role: ${catSelect}</label>
            <label class="muted">Date: ${dateSelect}</label>
            <label class="muted">Decimal: ${decSelect}</label>
          </div>
        </div>
        <table><thead><tr><th>Source Column</th><th>Mapped Canonical Field</th><th>Raw Sample Values</th><th>Status</th></tr></thead><tbody>${colRows}</tbody></table>
      </div>`;
    })
    .join('');

  el.innerHTML = `
    <div class="card">
      <h2>
        <span>Source Coverage Matrix (${esc(cov.presentCount)}/${esc(cov.totalCategories)} Categories Present &mdash; ${esc(cov.coveragePct)}%)</span>
        <span class="tag ${session.isConfirmed ? 'good' : 'warn'}">${session.isConfirmed ? `CONFIRMED (${esc(session.mappingVersion)})` : 'AWAITING USER CONFIRMATION'}</span>
      </h2>
      <p class="muted">InvoiceGuard does NOT require all 10 source tables. Missing categories explicitly limit verification confidence rather than fabricating relationships.</p>
      <table>
        <thead><tr><th>Source Category</th><th>Status</th><th>Volume</th><th>Audit Role / Missing Impact</th></tr></thead>
        <tbody>${covRows}</tbody>
      </table>
    </div>
    <div class="card">
      <h2>
        <span>Schema Mapping Review &amp; Explicit Confirmation</span>
        <div class="btn-row">
          <label class="muted">Confirmed By: <input id="ftg-mapper-name" type="text" value="Lead Accountant" style="width:160px;"></label>
          <button id="ftg-btn-confirm-reconstruct" class="good">2. Confirm Mappings &amp; Reconstruct Truth Graph</button>
        </div>
      </h2>
      ${fileCards}
    </div>
  `;
}

function buildTransactionGraphSvg(tx, snapshot) {
  if (!tx || !snapshot) return '<p class="muted">Select an economic transaction cluster below to inspect its relationship graph.</p>';
  const txNodeSet = new Set(tx.nodeIds || []);
  // Include connected SUPPLIER / ALIAS / CONTRACT neighbors
  for (const e of snapshot.edges || []) {
    if (txNodeSet.has(e.sourceNodeId)) txNodeSet.add(e.targetNodeId);
    if (txNodeSet.has(e.targetNodeId)) txNodeSet.add(e.sourceNodeId);
  }
  const nodes = (snapshot.nodes || []).filter((n) => txNodeSet.has(n.nodeId)).slice(0, 26);
  const nodeIdSet = new Set(nodes.map((n) => n.nodeId));
  const edges = (snapshot.edges || []).filter((e) => nodeIdSet.has(e.sourceNodeId) && nodeIdSet.has(e.targetNodeId));

  const cols = [
    ['CONTRACT', 'SUPPLIER', 'SUPPLIER_ALIAS'],
    ['PURCHASE_ORDER', 'PURCHASE_ORDER_LINE', 'RECEIPT'],
    ['INVOICE', 'INVOICE_LINE', 'CREDIT_NOTE'],
    ['APPROVAL', 'LEDGER_ENTRY'],
    ['PAYMENT_INSTRUCTION', 'PAYMENT_TRANSACTION', 'BANK_STATEMENT_TRANSACTION'],
  ];
  const byCol = [[], [], [], [], []];
  for (const n of nodes) {
    let idx = cols.findIndex((c) => c.includes(n.nodeType));
    if (idx < 0) idx = 2;
    byCol[idx].push(n);
  }
  const maxRows = Math.max(1, ...byCol.map((c) => c.length));
  const svgW = 1040;
  const svgH = Math.max(300, maxRows * 74 + 60);
  const pos = new Map();

  const headers = ['1. Party & Contract', '2. Commitment & Receipt', '3. Billing & Credit', '4. Approval & Ledger', '5. Payment & Bank'];
  const headerSvg = headers
    .map((h, ci) => `<text x="${30 + ci * 202 + 86}" y="22" text-anchor="middle" font-size="10.5" font-weight="700" fill="#475569">${esc(h)}</text>`)
    .join('');

  byCol.forEach((list, ci) => {
    list.forEach((n, ri) => {
      pos.set(n.nodeId, { x: 24 + ci * 202, y: 40 + ri * 70, w: 174, h: 52, n });
    });
  });

  const edgeSvg = edges
    .map((e) => {
      const p0 = pos.get(e.sourceNodeId);
      const p1 = pos.get(e.targetNodeId);
      if (!p0 || !p1) return '';
      const x0 = p0.x + p0.w / 2;
      const y0 = p0.y + p0.h / 2;
      const x1 = p1.x + p1.w / 2;
      const y1 = p1.y + p1.h / 2;
      const isRisk =
        e.edgeType === 'POTENTIAL_DUPLICATE_OF' ||
        e.edgeType === 'CANDIDATE_MATCH_AMBIGUOUS' ||
        e.ambiguityState === 'AMBIGUOUS_UNRESOLVED';
      const isCand = e.ambiguityState === 'CANDIDATE_CORRELATED';
      const stroke = isRisk ? '#b91c1c' : isCand ? '#b45309' : '#475569';
      const dash = isCand || isRisk ? ' stroke-dasharray="4 3"' : '';
      return `<line x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}" stroke="${stroke}" stroke-width="1.6"${dash} opacity="0.85"><title>${esc(e.edgeType)} [${esc(e.resolutionMethod)}]: ${esc(e.matchingEvidence)}</title></line>`;
    })
    .join('');

  const nodeSvg = [...pos.values()]
    .map(({ x, y, w, h, n }) => {
      const fill = n.nodeType === 'INVOICE' ? '#eff6ff' : n.nodeType === 'BANK_STATEMENT_TRANSACTION' ? '#ecfdf5' : n.nodeType === 'CREDIT_NOTE' ? '#fffbeb' : '#ffffff';
      const stroke = n.nodeType === 'INVOICE' ? '#1d4ed8' : n.nodeType === 'BANK_STATEMENT_TRANSACTION' ? '#047857' : '#94a3b8';
      const amtStr = n.money?.grossMinor && n.money?.currency
        ? `${formatMinorToDecimal(n.money.grossMinor, n.money.currency)} ${n.money.currency}`
        : n.nodeType;
      return `<g>
        <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="${fill}" stroke="${stroke}" stroke-width="1.2" />
        <text x="${x + w / 2}" y="${y + 18}" text-anchor="middle" font-size="10" font-weight="700" fill="#0f172a">${esc(n.nodeType)}</text>
        <text x="${x + w / 2}" y="${y + 33}" text-anchor="middle" font-size="10" fill="#334155">${esc(String(n.externalRef).slice(0, 22))}</text>
        <text x="${x + w / 2}" y="${y + 46}" text-anchor="middle" font-size="9" fill="#047857">${esc(amtStr)}</text>
      </g>`;
    })
    .join('');

  return `<svg viewBox="0 0 ${svgW} ${svgH}" width="100%" height="${svgH}">${headerSvg}${edgeSvg}${nodeSvg}</svg>`;
}

function renderGraphTab() {
  const el = $('tab-graph');
  const pr = activeWorkspace()?.lastPipelineResult;
  if (!pr) {
    el.innerHTML = '<div class="card">Confirm mappings first to reconstruct the Financial Truth Graph.</div>';
    return;
  }
  const snap = pr.graphSnapshot;
  const s = snap.summary;
  const txs = snap.economicTransactions || [];
  const selectedTx = txs.find((t) => t.economicTransactionId === state.selectedTxId) || txs[0] || null;

  const txRows = txs
    .map(
      (t) => `<tr>
        <td class="mono"><button class="sm ${selectedTx?.economicTransactionId === t.economicTransactionId ? 'primary' : ''}" data-ftg-select-tx="${esc(t.economicTransactionId)}">${esc(t.economicTransactionId)}</button></td>
        <td><strong>${esc(t.primaryRef)}</strong><div class="muted">${esc(t.supplierName || 'Vendor Unspecified')}</div></td>
        <td class="mono">${esc(t.nodeCount)} nodes</td>
        <td class="mono">${esc(fmtMoneyBucketList(t.invoicedByCurrency))}</td>
        <td class="mono">${esc(fmtMoneyBucketList(t.paidTxByCurrency))}</td>
        <td class="mono">${esc(fmtMoneyBucketList(t.bankSettledByCurrency))}</td>
        <td>${t.hasCrossCurrencyAnomaly ? '<span class="tag critical">Cross-Currency Anomaly</span>' : `<span class="tag info">${esc(t.currencies.join(', ') || 'NONE')}</span>`}</td>
      </tr>`
    )
    .join('');

  const ambRows = (snap.ambiguousMatches || [])
    .map(
      (a) => `<tr>
        <td><span class="tag warn">${esc(a.ambiguityType)}</span></td>
        <td class="mono">${esc(a.sourceNodeId)}</td>
        <td class="mono">${esc((a.candidateNodeIds || []).join(', '))}</td>
        <td>${esc(a.reason)}</td>
      </tr>`
    )
    .join('') || '<tr><td colspan="4" class="muted">Zero ambiguous collisions quarantined.</td></tr>';

  el.innerHTML = `
    <div class="value-grid">
      <div class="val-card"><div class="val-label">Normalized Graph Nodes</div><div class="val-amount">${esc(s.totalNodes)}</div><div class="val-sub">${esc(Object.keys(s.nodeCountsByType).length)} node types active</div></div>
      <div class="val-card"><div class="val-label">Verified Relationships</div><div class="val-amount">${esc(s.totalEdges)}</div><div class="val-sub">Preserves resolution method &amp; confidence</div></div>
      <div class="val-card"><div class="val-label">Economic Transactions</div><div class="val-amount">${esc(s.totalEconomicTransactions)}</div><div class="val-sub">Connected P2P-to-Bank chains</div></div>
      <div class="val-card"><div class="val-label">Ambiguous Quarantined</div><div class="val-amount">${esc(s.ambiguousMatchesCount)}</div><div class="val-sub">Never forced without allocation evidence</div></div>
      <div class="val-card"><div class="val-label">Rejected Source Rows</div><div class="val-amount">${esc(s.rejectedRecordsCount)}</div><div class="val-sub">Invalid dates/money quarantined cleanly</div></div>
    </div>
    <div class="card">
      <h2><span>Economic Transaction Truth Map: ${selectedTx ? esc(selectedTx.economicTransactionId) : 'None'}</span><span class="muted">Red dashed = duplicate/ambiguous; Amber dashed = candidate correlation</span></h2>
      <div class="svg-wrap">${buildTransactionGraphSvg(selectedTx, snap)}</div>
    </div>
    <div class="grid-2">
      <div class="card">
        <h2><span>Reconstructed Economic Transactions (${esc(txs.length)})</span></h2>
        <table>
          <thead><tr><th>Cluster</th><th>Primary Ref &amp; Supplier</th><th>Nodes</th><th>Invoiced</th><th>Payment Tx</th><th>Bank Settled</th><th>Currency</th></tr></thead>
          <tbody>${txRows}</tbody>
        </table>
      </div>
      <div class="card">
        <h2><span>Quarantined Ambiguous Matches (${esc(snap.ambiguousMatches.length)})</span></h2>
        <table><thead><tr><th>Type</th><th>Source Node</th><th>Candidates</th><th>Quarantine Reason</th></tr></thead><tbody>${ambRows}</tbody></table>
      </div>
    </div>
  `;
}

function renderDiscoverTab() {
  const el = $('tab-discover');
  const pr = activeWorkspace()?.lastPipelineResult;
  if (!pr) {
    el.innerHTML = '<div class="card">Confirm mappings to run multi-family financial leakage detectors.</div>';
    return;
  }
  const lr = pr.leakageResult;
  const famOpts = ['ALL', ...Object.values(DETECTION_FAMILY)];
  const sevOpts = ['ALL', 'CRITICAL', 'HIGH', 'MEDIUM', 'LOW'];

  const filtered = (lr.findings || []).filter(
    (f) =>
      (state.familyFilter === 'ALL' || f.detectionFamily === state.familyFilter) &&
      (state.severityFilter === 'ALL' || f.severity === state.severityFilter)
  );

  const rows = filtered
    .map(
      (f) => `<tr>
        <td class="mono"><strong>${esc(f.detectorId)}</strong><div><span class="tag ${f.severity.toLowerCase()}">${esc(f.severity)}</span></div></td>
        <td><strong>${esc(f.title)}</strong><div class="muted">${esc(f.explanation)}</div><div class="muted" style="margin-top:4px;"><em>Coverage/Limits:</em> ${esc((f.dataCoverageLimitations || []).join('; ') || 'Full required categories present')} &bull; <em>Mode:</em> ${esc(f.epistemicMode)}</div></td>
        <td class="mono">${esc(f.exposure.formatted)}<div><span class="tag">${esc(f.exposure.valueCategory)}</span></div></td>
        <td><span class="tag info">${esc(f.confidence)}</span><div class="muted mono" style="margin-top:4px;">SHA:${esc(f.evidenceReferences.evidenceHash.slice(0, 10))}...</div></td>
        <td><span class="tag ${f.preDisbursementSignal === 'HOLD_FOR_HUMAN_REVIEW' ? 'hold' : 'warn'}">${esc(f.preDisbursementSignal)}</span></td>
      </tr>`
    )
    .join('') || '<tr><td colspan="5" class="muted">No findings match active filters.</td></tr>';

  const pi = pr.processIntelligenceV1;
  el.innerHTML = `
    <div class="card">
      <h2>
        <span>Integrated Process Intelligence V1 Summary</span>
        <a href="/local/process" class="pill nav">Inspect Deep Process Mining (/local/process) &rarr;</a>
      </h2>
      <p class="muted">
        Traces: <strong>${esc(pi?.performance?.totalCases ?? 0)}</strong> &bull;
        Variants: <strong>${esc(pi?.performance?.variantCount ?? 0)}</strong> &bull;
        Rework Rate: <strong>${esc(pi?.performance?.reworkSummary?.reworkRatePct ?? 0)}%</strong> &bull;
        Declarative Compliance: <strong>${pi?.conformance?.overallCompliancePct ?? 'N/A'}%</strong> &bull;
        Readiness: <strong>${esc(pi?.readiness?.readinessScorePct ?? 0)}/100</strong>
      </p>
    </div>
    <div class="card">
      <h2>
        <span>5-Family Leakage Intelligence Findings (${esc(filtered.length)} of ${esc(lr.totalFindings)})</span>
        <div class="btn-row">
          <select id="ftg-filter-family">${famOpts.map((o) => `<option value="${esc(o)}"${o === state.familyFilter ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>
          <select id="ftg-filter-severity">${sevOpts.map((o) => `<option value="${esc(o)}"${o === state.severityFilter ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>
        </div>
      </h2>
      <table>
        <thead><tr><th>Detector / Severity</th><th>Finding Explanation, Limitations &amp; Epistemic Basis</th><th>Exposure &amp; Bucket</th><th>Confidence &amp; Evidence</th><th>Control Signal</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
}

function renderCasesTab() {
  const el = $('tab-cases');
  const ws = activeWorkspace();
  if (!ws || !ws.lastPipelineResult) {
    el.innerHTML = '<div class="card">No reconstructed cases yet.</div>';
    return;
  }
  const cases = ws.cases || [];
  const selected = cases.find((c) => c.caseId === state.selectedCaseId) || cases[0] || null;

  const caseRows = cases
    .map(
      (c) => `<tr>
        <td class="mono"><button class="sm ${selected?.caseId === c.caseId ? 'primary' : ''}" data-ftg-select-case="${esc(c.caseId)}">${esc(c.caseId)}</button></td>
        <td><span class="tag ${c.severity.toLowerCase()}">${esc(c.severity)}</span></td>
        <td><strong>${esc(c.title)}</strong><div class="muted">${esc(c.detectorIds.join(', '))}</div></td>
        <td><span class="tag ${c.status === 'HUMAN_APPROVED' || c.status === 'RESOLVED_WITH_SUPPORTING_EVIDENCE' ? 'good' : 'warn'}">${esc(c.status)}</span></td>
        <td class="mono">${esc(fmtMoneyBucketList(c.potentialExposureByCurrency))}</td>
        <td class="mono">${esc(fmtMoneyBucketList(c.evidenceSupportedOverpaymentByCurrency))}</td>
      </tr>`
    )
    .join('');

  let detailHtml = '<p class="muted">Select a financial case above to inspect its 7 forensic dimensions and evidence records.</p>';
  if (selected) {
    const inv = selected.caseInvestigation;
    const recRows = (inv.supportingRecords || [])
      .slice(0, 12)
      .map(
        (r) => `<tr>
          <td class="mono">${esc(r.sourceFilename)} (Row ${esc(r.rowNumber)})</td>
          <td class="mono">${esc(r.nodeType)}: ${esc(r.externalRef)}</td>
          <td class="muted mono">${esc(Object.entries(r.fieldReferences || {}).slice(0, 4).map(([k, v]) => `${k}=${v.rawValue}`).join(', '))}</td>
          <td class="mono">${esc(String(r.sourceSha256 || '').slice(0, 12))}...</td>
        </tr>`
      )
      .join('');

    detailHtml = `
      <div class="banner demo" style="margin-bottom:10px;">
        <span><strong>Non-Accusatory Forensic Notice:</strong> ${esc(selected.nonAccusatoryFrame)} &bull; Evidence Hash: <span class="mono">${esc(selected.evidenceHash)}</span></span>
      </div>
      <div class="grid-eq">
        <div>
          <p><strong>1. What Happened:</strong> ${esc(inv.whatHappened)}</p>
          <p><strong>2. Economic Transaction:</strong> ${esc(inv.economicTransactionInvolved)}</p>
          <p><strong>4. Missing Evidence / Coverage Gaps:</strong> ${esc(inv.missingEvidence.join('; '))}</p>
        </div>
        <div>
          <p><strong>5. Deduplicated Potential Exposure:</strong> ${esc(fmtMoneyBucketList(inv.potentialFinancialExposure.potentialExposureByCurrency))}</p>
          <p><strong>5b. Evidenced Overpayment:</strong> ${esc(fmtMoneyBucketList(inv.potentialFinancialExposure.evidenceSupportedOverpaymentByCurrency))}</p>
          <p><strong>6. Confidence:</strong> <span class="tag info">${esc(inv.confidenceLevel)}</span> (${esc(selected.evidenceCompleteness)})</p>
          <p><strong>7. Recommended Next Step:</strong> ${esc(inv.recommendedNextStep)}</p>
        </div>
      </div>
      <h3>Case Lifecycle Review Action</h3>
      <div class="bar" style="margin-top:6px;">
        <label class="field">Target Status<select id="ftg-case-target-status">${Object.values(FINANCIAL_CASE_STATUS).map((s) => `<option value="${esc(s)}"${s === 'HUMAN_APPROVED' ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select></label>
        <label class="field">Reviewer Name<input id="ftg-case-actor" type="text" value="Senior Audit Partner"></label>
        <label class="field">Supporting Evidence Ref (required to Resolve)<input id="ftg-case-evref" type="text" placeholder="e.g. VENDOR-CREDIT-2026-99"></label>
        <label class="field">Review Rationale<input id="ftg-case-rationale" type="text" value="Verified supporting records in local forensic file bundle."></label>
        <button class="good" data-ftg-transition-case="${esc(selected.caseId)}">Apply Case Transition</button>
      </div>
      <h3>3. Supporting Raw Source Records &amp; SHA-256 Lineage (${esc(inv.supportingRecordsCount)} records)</h3>
      <table><thead><tr><th>File &amp; Row</th><th>Graph Node</th><th>Raw Field Snapshot</th><th>Content SHA-256</th></tr></thead><tbody>${recRows}</tbody></table>
    `;
  }

  el.innerHTML = `
    <div class="card">
      <h2><span>Prioritized Connected Financial Cases (${esc(cases.length)})</span><span class="tag info">Deduplicated per Obligation Anchor</span></h2>
      <table>
        <thead><tr><th>Case ID</th><th>Severity</th><th>Title &amp; Detectors</th><th>Lifecycle Status</th><th>Potential Exposure</th><th>Evidenced Overpayment</th></tr></thead>
        <tbody>${caseRows}</tbody>
      </table>
    </div>
    <div class="card">
      <h2><span>Case Forensic Dossier: ${selected ? esc(selected.caseId) : ''}</span></h2>
      ${detailHtml}
    </div>
  `;
}

function renderLedgerTab() {
  const el = $('tab-ledger');
  const ws = activeWorkspace();
  if (!ws || !ws.valueTruthSummary) {
    el.innerHTML = '<div class="card">No Financial Value Truth ledger active yet.</div>';
    return;
  }
  const vt = ws.valueTruthSummary;
  const approvedHolds = (ws.preDisbursementControls || []).filter(
    (c) => c.reviewStatus === 'APPROVED_HOLD' || c.reviewStatus === 'APPROVED_BY_HUMAN'
  );
  const cases = ws.cases || [];

  const curRows = (vt.currencySummaries || [])
    .map(
      (r) => `<tr>
        <td class="mono"><strong>${esc(r.currency)}</strong></td>
        <td class="mono">${esc(r.potentialExposureFormatted)}</td>
        <td class="mono">${esc(r.evidenceSupportedOverpaymentFormatted)}</td>
        <td class="mono">${esc(r.confirmedRecoveredAmountFormatted)}</td>
        <td class="mono">${esc(r.verifiedPreventedPaymentFormatted)}</td>
        <td class="mono">${esc(r.simulatedOrHypotheticalSavingsFormatted)}</td>
      </tr>`
    )
    .join('') || '<tr><td colspan="6" class="muted">Zero quantified currency buckets.</td></tr>';

  const entryRows = (vt.entries || [])
    .map(
      (e) => `<tr>
        <td class="mono">${esc(e.entryId)}</td>
        <td><span class="tag ${e.valueCategory === 'VERIFIED_PREVENTED_PAYMENT' || e.valueCategory === 'CONFIRMED_RECOVERED_AMOUNT' ? 'good' : e.valueCategory === 'SIMULATED_OR_HYPOTHETICAL_SAVINGS' ? 'sim' : 'warn'}">${esc(e.valueCategory)}</span></td>
        <td class="mono">${esc(e.formatted)}</td>
        <td class="mono">${esc(e.formulaExpression)}</td>
        <td class="muted">${esc(e.provenanceNote)}</td>
      </tr>`
    )
    .join('');

  el.innerHTML = `
    <div class="card">
      <h2><span>Strict 5-Bucket Financial Value Truth Ledger</span><span class="tag good">Zero Cross-Bucket / Cross-Currency Mixing</span></h2>
      <p class="muted">${esc(vt.nonComminglingPolicy)}</p>
      <table>
        <thead><tr><th>Currency</th><th>1. Potential Exposure</th><th>2. Evidenced Overpayment</th><th>3. Confirmed Recovered</th><th>4. Verified Prevented</th><th>5. Simulated / Hypothetical</th></tr></thead>
        <tbody>${curRows}</tbody>
      </table>
    </div>
    <div class="grid-eq">
      <div class="card">
        <h2><span>Confirm Verified Prevented Payment (Fail-Closed)</span></h2>
        <p class="muted">Requires a pre-disbursement control with human-approved HOLD status, proof ref, and zero settled bank wire on that obligation.</p>
        <div class="bar" style="grid-template-columns:1fr;">
          <label class="field">Approved Hold Control
            <select id="ftg-prev-ctrl">${approvedHolds.length ? approvedHolds.map((c) => `<option value="${esc(c.controlId)}" data-ob="${esc(c.targetInvoiceNodeId)}" data-cur="${esc(c.currency)}" data-minor="${esc(c.grossPayableMinor)}">${esc(c.controlId)} (${esc(c.grossPayableFormatted)})</option>`).join('') : '<option value="">(Approve a HOLD in Tab 7 first)</option>'}</select>
          </label>
          <label class="field">Prevention Evidence Ref<input id="ftg-prev-evref" type="text" value="ERP-PAYMENT-BLOCK-LOG-2026-10"></label>
          <label class="field">Confirmed By<input id="ftg-prev-actor" type="text" value="Treasury Controller"></label>
          <button id="ftg-btn-confirm-prev" class="good"${approvedHolds.length ? '' : ' disabled'}>Record Verified Prevented Payment</button>
        </div>
      </div>
      <div class="card">
        <h2><span>Confirm Overpayment Recovery (Fail-Closed)</span></h2>
        <p class="muted">Requires explicit refund/credit offset proof reference and confirmer identity.</p>
        <div class="bar" style="grid-template-columns:1fr;">
          <label class="field">Target Financial Case
            <select id="ftg-rec-case">${cases.map((c) => `<option value="${esc(c.caseId)}">${esc(c.caseId)}: ${esc(c.counterpartyName || c.title.slice(0, 32))}</option>`).join('')}</select>
          </label>
          <label class="field">Recovered Amount (Decimal e.g. 1200.00)<input id="ftg-rec-amt" type="text" value="1200.00"></label>
          <label class="field">Currency<input id="ftg-rec-cur" type="text" value="${esc(ws.tenantContext.baseCurrency || 'EUR')}"></label>
          <label class="field">Supporting Recovery Evidence Ref<input id="ftg-rec-evref" type="text" value="BANK-CREDIT-MEMO-2026-88"></label>
          <label class="field">Confirmed By<input id="ftg-rec-actor" type="text" value="AR/AP Reconciliation Lead"></label>
          <button id="ftg-btn-confirm-rec" class="primary"${cases.length ? '' : ' disabled'}>Record Confirmed Recovery</button>
        </div>
      </div>
    </div>
    <div class="card">
      <h2><span>Traceable Ledger Line Items (${esc(vt.totalLedgerEntries)})</span></h2>
      <table>
        <thead><tr><th>Entry ID</th><th>Value Truth Bucket</th><th>Amount</th><th>Formula</th><th>Provenance</th></tr></thead>
        <tbody>${entryRows}</tbody>
      </table>
    </div>
  `;
}

function renderControlsTab() {
  const el = $('tab-controls');
  const ws = activeWorkspace();
  if (!ws || !ws.lastPipelineResult) {
    el.innerHTML = '<div class="card">Reconstruct client truth graph to evaluate pending disbursements.</div>';
    return;
  }
  const controls = ws.preDisbursementControls || [];
  const rows = controls
    .map((c) => {
      const tagCls =
        c.recommendedOutcome === 'HOLD_FOR_HUMAN_REVIEW'
          ? 'hold'
          : c.recommendedOutcome === 'APPROVAL_REVIEW_REQUIRED'
            ? 'high'
            : c.recommendedOutcome === 'ADDITIONAL_EVIDENCE_REQUIRED'
              ? 'warn'
              : 'good';
      return `<tr>
        <td class="mono"><strong>${esc(c.controlId)}</strong><div class="muted">${esc(c.targetInvoiceRef)}</div></td>
        <td><strong>${esc(c.supplierName || 'Vendor')}</strong><div class="mono">${esc(c.grossPayableFormatted)}</div></td>
        <td><span class="tag ${tagCls}">${esc(c.recommendedOutcome)}</span><div style="margin-top:4px;"><span class="tag">${esc(c.reviewStatus)}</span></div></td>
        <td>${esc(c.reasoning)}${c.missingCoverageCategories?.length ? `<div class="muted"><em>Missing categories:</em> ${esc(c.missingCoverageCategories.join(', '))}</div>` : ''}</td>
        <td>
          <div class="btn-row">
            <button class="danger sm" data-ftg-ctrl-id="${esc(c.controlId)}" data-ftg-ctrl-dec="${esc(CONTROL_REVIEW_DECISION.APPROVE_HOLD)}">Approve Hold</button>
            <button class="warn sm" data-ftg-ctrl-id="${esc(c.controlId)}" data-ftg-ctrl-dec="${esc(CONTROL_REVIEW_DECISION.REQUEST_EVIDENCE)}">Req Evidence</button>
            <button class="sm" data-ftg-ctrl-id="${esc(c.controlId)}" data-ftg-ctrl-dec="${esc(CONTROL_REVIEW_DECISION.RELEASE_WITH_JUSTIFICATION)}">Release</button>
          </div>
        </td>
      </tr>`;
    })
    .join('') || '<tr><td colspan="5" class="muted">Zero unsettled invoices / pending instructions in this client dataset.</td></tr>';

  el.innerHTML = `
    <div class="card">
      <h2>
        <span>Pre-Disbursement Control Decision Gate (${esc(controls.length)} pending obligation checks)</span>
        <label class="muted">Treasury Reviewer: <input id="ftg-ctrl-actor" type="text" value="Treasury Director" style="width:170px;"></label>
      </h2>
      <p class="muted"><strong>External Execution Boundary:</strong> Controls operate through ActionCenter governance and human sign-off only &mdash; InvoiceGuard never initiates bank transfers or blocks external ERP payment runs autonomously.</p>
      <table>
        <thead><tr><th>Control &amp; Invoice</th><th>Supplier &amp; Open Payable</th><th>Recommended Outcome &amp; Review State</th><th>Reasoning &amp; Coverage Notes</th><th>Human Governance Action</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
}

function renderExportTab() {
  const el = $('tab-export');
  const ws = activeWorkspace();
  const pr = ws?.lastPipelineResult;
  const deferredRows = DEFERRED_IMMUNE_SYSTEM_PROPOSALS.map(
    (p) => `<tr><td class="mono">${esc(p.proposalId)}</td><td><strong>${esc(p.title)}</strong><div class="muted">${esc(p.rationale)}</div></td><td><span class="tag warn">${esc(p.scopeStatus)}</span></td></tr>`
  ).join('');

  el.innerHTML = `
    <div class="card">
      <h2><span>Client-Isolated Forensic Export Package</span><span class="tag safe">${ws ? esc(ws.clientName) : ''}</span></h2>
      <p class="muted">Exports contain spreadsheet formula-neutralized CSV registers and a SHA-256 content-hashed JSON forensic dossier scoped strictly to the active client workspace.</p>
      <div class="btn-row">
        <button id="ftg-dl-cases-csv" class="primary"${pr ? '' : ' disabled'}>Download Case Register (.csv)</button>
        <button id="ftg-dl-controls-csv" class="primary"${pr ? '' : ' disabled'}>Download Pre-Disbursement Controls (.csv)</button>
        <button id="ftg-dl-dossier-json" class="good"${pr ? '' : ' disabled'}>Download Forensic Dossier (.json)</button>
      </div>
    </div>
    <div class="card">
      <h2><span>Deferred Autonomous Immune-System Proposals (Explicitly Unimplemented Boundaries)</span></h2>
      <table><thead><tr><th>ID</th><th>Proposal &amp; Rationale</th><th>Boundary Status</th></tr></thead><tbody>${deferredRows}</tbody></table>
    </div>
  `;
}

function renderAll() {
  renderClientSelectorAndBanner();
  renderPortfolioTab();
  renderImportAndMapTab();
  renderGraphTab();
  renderDiscoverTab();
  renderCasesTab();
  renderLedgerTab();
  renderControlsTab();
  renderExportTab();
}

function wireEvents() {
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  $('ftg-client-select').addEventListener('change', (e) => {
    state.activeClientId = e.target.value;
    const ws = activeWorkspace();
    state.selectedTxId = ws?.lastPipelineResult?.graphSnapshot?.economicTransactions?.[0]?.economicTransactionId || null;
    state.selectedCaseId = ws?.cases?.[0]?.caseId || null;
    renderAll();
  });

  $('ftg-btn-create-client').addEventListener('click', () => {
    showError(null);
    const name = $('ftg-new-client-name').value.trim();
    if (!name) {
      showError('Enter a name for the new isolated client workspace.');
      return;
    }
    const cid = `CLIENT_${name.toUpperCase().replace(/[^A-Z0-9]+/g, '_').slice(0, 24)}_${Date.now().toString(36).slice(-4)}`;
    state.manager.createClientWorkspace({
      clientWorkspaceId: cid,
      clientName: name,
      legalEntityId: cid,
      jurisdiction: 'ES',
      baseCurrency: 'EUR',
      consentGranted: true,
    });
    state.isSyntheticDemo = false;
    state.activeClientId = cid;
    $('ftg-new-client-name').value = '';
    renderAll();
    switchTab('importmap');
  });

  $('ftg-btn-load-demo').addEventListener('click', () => {
    initSyntheticPortfolio();
    switchTab('portfolio');
  });

  $('ftg-btn-import-discover').addEventListener('click', async () => {
    showError(null);
    const files = [...($('ftg-file-input').files || [])];
    if (!files.length) {
      showError('Select one or more local CSV/TSV client exports first.');
      return;
    }
    if (!$('ftg-consent-check').checked) {
      showError('Explicit customer consent checkbox is required before reading local files.');
      return;
    }
    const sources = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      sources.push({
        sourceId: `up_${i + 1}_${f.name.replace(/[^a-zA-Z0-9_]/g, '_')}`,
        filename: f.name,
        rawText: await f.text(),
      });
    }
    state.isSyntheticDemo = false;
    state.manager.importClientSources(state.activeClientId, sources);
    renderAll();
    switchTab('importmap');
  });

  document.addEventListener('click', (ev) => {
    const sw = ev.target.closest('[data-switch-client]');
    if (sw) {
      state.activeClientId = sw.dataset.switchClient;
      const ws = activeWorkspace();
      state.selectedTxId = ws?.lastPipelineResult?.graphSnapshot?.economicTransactions?.[0]?.economicTransactionId || null;
      state.selectedCaseId = ws?.cases?.[0]?.caseId || null;
      renderAll();
      switchTab('graph');
      return;
    }

    if (ev.target.id === 'ftg-btn-confirm-reconstruct') {
      showError(null);
      const userOverrides = {};
      document.querySelectorAll('[data-ftg-cat]').forEach((el) => {
        const sid = el.dataset.ftgCat;
        userOverrides[sid] = userOverrides[sid] || { columnMappings: {} };
        userOverrides[sid].category = el.value;
      });
      document.querySelectorAll('[data-ftg-date]').forEach((el) => {
        const sid = el.dataset.ftgDate;
        userOverrides[sid] = userOverrides[sid] || { columnMappings: {} };
        userOverrides[sid].dateOrder = el.value;
      });
      document.querySelectorAll('[data-ftg-dec]').forEach((el) => {
        const sid = el.dataset.ftgDec;
        userOverrides[sid] = userOverrides[sid] || { columnMappings: {} };
        userOverrides[sid].decimalProfile = el.value;
      });
      document.querySelectorAll('[data-ftg-col-src]').forEach((el) => {
        const sid = el.dataset.ftgColSrc;
        const hdr = el.dataset.ftgColHdr;
        userOverrides[sid] = userOverrides[sid] || { columnMappings: {} };
        userOverrides[sid].columnMappings[hdr] = el.value || null;
      });

      const confirmedBy = $('ftg-mapper-name')?.value?.trim() || 'Lead Accountant';
      const pr = state.manager.confirmAndRunClientAnalysis(state.activeClientId, {
        userMappingOverrides: userOverrides,
        confirmedBy,
        runPipelineFn: runFinancialTruthAndControlPipeline,
      });
      state.selectedTxId = pr.graphSnapshot.economicTransactions?.[0]?.economicTransactionId || null;
      state.selectedCaseId = pr.cases?.[0]?.caseId || null;
      renderAll();
      switchTab('graph');
      return;
    }

    const txBtn = ev.target.closest('[data-ftg-select-tx]');
    if (txBtn) {
      state.selectedTxId = txBtn.dataset.ftgSelectTx;
      renderGraphTab();
      return;
    }

    const caseBtn = ev.target.closest('[data-ftg-select-case]');
    if (caseBtn) {
      state.selectedCaseId = caseBtn.dataset.ftgSelectCase;
      renderCasesTab();
      return;
    }

    const transBtn = ev.target.closest('[data-ftg-transition-case]');
    if (transBtn) {
      showError(null);
      try {
        state.manager.transitionClientCase(state.activeClientId, transBtn.dataset.ftgTransitionCase, {
          targetStatus: $('ftg-case-target-status').value,
          actorName: $('ftg-case-actor').value,
          rationale: $('ftg-case-rationale').value,
          supportingEvidenceRef: $('ftg-case-evref').value || null,
        });
        renderAll();
      } catch (err) {
        showError(err.message);
      }
      return;
    }

    const ctrlBtn = ev.target.closest('[data-ftg-ctrl-id]');
    if (ctrlBtn) {
      showError(null);
      try {
        state.manager.reviewClientControl(state.activeClientId, ctrlBtn.dataset.ftgCtrlId, {
          decision: ctrlBtn.dataset.ftgCtrlDec,
          actorName: $('ftg-ctrl-actor')?.value || 'Treasury Director',
          rationale: 'Reviewed in Financial Truth Pre-Disbursement Gate.',
        });
        renderAll();
      } catch (err) {
        showError(err.message);
      }
      return;
    }

    if (ev.target.id === 'ftg-btn-confirm-prev') {
      showError(null);
      try {
        const sel = $('ftg-prev-ctrl');
        const opt = sel.options[sel.selectedIndex];
        state.manager.confirmClientPreventedPayment(state.activeClientId, {
          controlId: opt.value,
          obligationNodeId: opt.dataset.ob,
          currency: opt.dataset.cur,
          preventedMinor: BigInt(opt.dataset.minor || '0'),
          preventionEvidenceRef: $('ftg-prev-evref').value,
          confirmedBy: $('ftg-prev-actor').value,
        });
        renderAll();
      } catch (err) {
        showError(err.message);
      }
      return;
    }

    if (ev.target.id === 'ftg-btn-confirm-rec') {
      showError(null);
      try {
        const cur = $('ftg-rec-cur').value.trim().toUpperCase();
        const minor = parseMoneyToMinor($('ftg-rec-amt').value, cur, 'AUTO');
        state.manager.confirmClientRecoveredAmount(state.activeClientId, {
          caseId: $('ftg-rec-case').value,
          obligationNodeId: $('ftg-rec-case').value,
          recoveredMinor: minor,
          currency: cur,
          supportingEvidenceRef: $('ftg-rec-evref').value,
          confirmedBy: $('ftg-rec-actor').value,
        });
        renderAll();
      } catch (err) {
        showError(err.message);
      }
      return;
    }

    if (ev.target.id === 'ftg-dl-cases-csv' || ev.target.id === 'ftg-dl-controls-csv' || ev.target.id === 'ftg-dl-dossier-json') {
      const ws = activeWorkspace();
      const pkg = buildForensicExportPackage({
        pipelineResult: ws?.lastPipelineResult,
        clientWorkspaceId: state.activeClientId,
      });
      if (!pkg) return;
      if (ev.target.id === 'ftg-dl-cases-csv') {
        downloadBlob(`${state.activeClientId}-cases.csv`, pkg.caseCsv, 'text/csv;charset=utf-8');
      } else if (ev.target.id === 'ftg-dl-controls-csv') {
        downloadBlob(`${state.activeClientId}-pre-disbursement-controls.csv`, pkg.controlsCsv, 'text/csv;charset=utf-8');
      } else {
        downloadBlob(`${state.activeClientId}-forensic-dossier.json`, pkg.dossierJson, 'application/json');
      }
    }
  });

  document.addEventListener('change', (ev) => {
    if (ev.target.id === 'ftg-filter-family') {
      state.familyFilter = ev.target.value;
      renderDiscoverTab();
    } else if (ev.target.id === 'ftg-filter-severity') {
      state.severityFilter = ev.target.value;
      renderDiscoverTab();
    }
  });
}

wireEvents();
initSyntheticPortfolio();
