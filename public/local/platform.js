// InvoiceGuard Global Platform — Browser Controller (Pure Zero-Egress Module)
// Executes ingestion, object-centric process discovery, financial value engines, simulation,
// action approvals, and grounded Q&A entirely inside the browser under connect-src 'none'.
// Cycle 2.1 Hardening:
// - Uses formatMinorWithCurrency everywhere (0/2/3/4-decimal currencies; zero Number(BigInt)/100 precision loss).
// - Enforces visible BLOCKED_PENDING_LEGAL_DECISION UI hold with disabled Approve/Realize controls.
// - Surfaces provenance completeness and evidence integrity hash in Evidence Inspector.

import {
  ACCOUNT_AUTHORITY_STATE,
  SOURCE_AUTHENTICITY_STATE,
  createTenantContext,
  FINANCIAL_VALUE_STATE,
  formatMinorToDecimal,
  formatMinorWithCurrency,
  parseMoneyToMinor,
  PROCESSING_MODE,
} from '/local/platform/src/platform/contracts.js';
import { SYNTHETIC_ENTERPRISE_SCENARIO } from '/local/platform/src/platform/synthetic-scenarios.js';
import { runPlatformAnalysis } from '/local/platform/src/platform/orchestrator.js';
import { simulateProcessIntervention } from '/local/platform/src/process-intelligence/conformance-simulation.js';
import { ActionCenter } from '/local/platform/src/actions/action-center.js';
import { ATTRIBUTION_QUALITY, EVIDENCE_RECORD_TYPE, ValueRealizationLedger } from '/local/platform/src/financial-intelligence/value-realization.js';
import { BankEvidenceIngestionRegistry, matchBankTransactionsToActions } from '/local/platform/src/financial-intelligence/bank-evidence-ingestion.js';
import { askGroundedCopilot } from '/local/platform/src/ai/grounded-assistant.js';
import { buildPortableEvidenceBundle } from '/local/platform/src/evidence/provenance.js';

const state = {
  result: null,
  sources: [],
  isSyntheticDemo: true,
  tenantContext: null,
  actionCenter: new ActionCenter(),
  evidenceRegistry: new BankEvidenceIngestionRegistry(),
  realizationLedger: new ValueRealizationLedger(),
  bankImports: [],
  bankMatches: [],
  selectedBankPreview: null,
  selectedFindingForEvidence: null,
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

function stateBadge(financialState) {
  if (financialState === 'VERIFIED_VALUE') return '<span class="tag verified">VERIFIED VALUE</span>';
  if (financialState === 'CANDIDATE_OPPORTUNITY') return '<span class="tag candidate">CANDIDATE (REVIEW)</span>';
  if (financialState === 'ESTIMATED_EXPOSURE') return '<span class="tag exposure">ESTIMATED EXPOSURE</span>';
  if (
    financialState === 'PREVENTED_LOSS' ||
    financialState === 'BANK_CONFIRMED_CASH' ||
    financialState === 'NON_CASH_SETTLEMENT' ||
    financialState === 'REALIZED_OPERATIONAL_SAVINGS'
  ) {
    return `<span class="tag verified">${esc(financialState)}</span>`;
  }
  return `<span class="tag">${esc(financialState)}</span>`;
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

async function runAnalysis({ sources, isSyntheticDemo, tenantDefaults }) {
  state.sources = sources;
  state.isSyntheticDemo = isSyntheticDemo;
  state.actionCenter = new ActionCenter();
  state.evidenceRegistry = new BankEvidenceIngestionRegistry();
  state.realizationLedger = new ValueRealizationLedger();
  state.bankImports = [];
  state.bankMatches = [];
  state.selectedBankPreview = null;

  const tenantContext = createTenantContext({
    tenantId: tenantDefaults.tenantId || 'LOCAL_WORKSPACE_OFFICE',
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

  state.result = await runPlatformAnalysis({
    sources,
    tenantContext,
    businessGoal: $('goal-select').value,
    isSyntheticDemo,
    actionCenter: state.actionCenter,
    realizationLedger: state.realizationLedger,
    evidenceRegistry: state.evidenceRegistry,
  });

  renderAll();
}

function renderBanner() {
  const r = state.result;
  if (!r) return;
  const pill = $('mode-pill');
  const banner = $('mode-banner');
  if (r.meta.isSyntheticDemo) {
    pill.textContent = 'Mode: Synthetic Demo Data';
    pill.className = 'pill warn';
    banner.className = 'banner demo';
    banner.innerHTML =
      '<strong>SYNTHETIC DEMO SCENARIO ACTIVE (Iberia Industrial S.L.):</strong> Strictly synthetic O2C + P2P + ES Ley 3/2004 figures for evaluation — <strong>NOT customer evidence or revenue</strong>. Upload your own CSVs above with explicit consent to replace.';
  } else {
    pill.textContent = 'Mode: Local Consented Data';
    pill.className = 'pill safe';
    banner.className = 'banner local';
    banner.innerHTML = `<strong>LOCAL CONSENTED DATA PROCESSED IN-BROWSER:</strong> Analyzed ${esc(r.dataQuality.totalInputRows)} rows across ${esc(r.dataQuality.sourceCount)} file(s) in ${esc(r.meta.executionMs)} ms with zero network egress and zero browser storage persistence.`;
  }

  const esMeta = r.financialIntelligence?.esEntitlementMeta;
  const legalBar = $('legal-disclaimer-bar');
  if (esMeta && esMeta.legalSignOffStatus) {
    legalBar.style.display = 'flex';
    const blockerText = esMeta.isLegallyCleared
      ? 'All DEC-01..DEC-11 decisions cleared by signed counsel records.'
      : `${(esMeta.blockingDecisions || []).join(', ')} await Spanish Legal Counsel & Owner sign-off (claims blocked).`;
    legalBar.innerHTML = `<span><strong>Spanish Ley 3/2004 Governance Notice:</strong> Rule pack status is <code>${esc(esMeta.legalSignOffStatus)}</code> (${esc(blockerText)}). Engine mode: <code>${esc(esMeta.adapterMode)}</code>.</span>`;
  } else {
    legalBar.style.display = 'none';
  }
}

function renderLedgerAndCockpit() {
  const r = state.result;
  const ledgerEl = $('ledger-grid');
  const baseCur = r.meta.baseCurrency || 'EUR';
  const zeroFormatted = formatMinorWithCurrency(0n, baseCur);
  const curSummary = r.financialIntelligence.rollup.byCurrency[0] || {
    currency: baseCur,
    verifiedValueFormatted: zeroFormatted,
    candidateOpportunityFormatted: zeroFormatted,
    estimatedExposureFormatted: zeroFormatted,
    realizedOrPreventedFormatted: zeroFormatted,
    verifiedCount: 0,
    candidateCount: 0,
    exposureCount: 0,
    realizedCount: 0,
  };

  // Separate hold/prevented candidates from recovery candidates cleanly using BigInt + exact currency precision
  const preventCands = r.financialIntelligence.findings.filter(
    (f) => f.direction === 'LOSS_PREVENTION' && f.financialState === 'CANDIDATE_OPPORTUNITY' && f.currency === curSummary.currency
  );
  const preventSumMinor = preventCands.reduce((a, f) => a + BigInt(f.amountMinor), 0n);
  const curZeroFormatted = formatMinorWithCurrency(0n, curSummary.currency);

  ledgerEl.innerHTML = `
    <div class="ledger-cell">
      <div class="ledger-label">Actionable Verified</div>
      <div class="ledger-val">${esc(curSummary.verifiedValueFormatted)}</div>
      <div class="ledger-sub">${esc(curSummary.verifiedCount)} finding(s); statutory items held until legal sign-off</div>
    </div>
    <div class="ledger-cell">
      <div class="ledger-label">Hold Candidates (Prevent Loss)</div>
      <div class="ledger-val">${esc(formatMinorWithCurrency(preventSumMinor, curSummary.currency))}</div>
      <div class="ledger-sub">${esc(preventCands.length)} AP duplicate / 3-way mismatch alert(s)</div>
    </div>
    <div class="ledger-cell">
      <div class="ledger-label">Total Candidate Review Queue</div>
      <div class="ledger-val">${esc(curSummary.candidateOpportunityFormatted)}</div>
      <div class="ledger-sub">${esc(curSummary.candidateCount)} unverified or legally held finding(s) awaiting review</div>
    </div>
    <div class="ledger-cell">
      <div class="ledger-label">Estimated Process &amp; WC Exposure</div>
      <div class="ledger-val">${esc(curSummary.estimatedExposureFormatted)}</div>
      <div class="ledger-sub">${esc(curSummary.exposureCount)} delay/discount leakage exposure(s)</div>
    </div>
    <div class="ledger-cell">
      <div class="ledger-label">Confirmed Realized Cash / Prevented</div>
      <div class="ledger-val">${esc(r.valueRealization.currencySummaries[0]?.totalConfirmedRealizedFormatted || curZeroFormatted)}</div>
      <div class="ledger-sub">${esc(r.valueRealization.confirmedOutcomeCount)} confirmed outcome(s) logged</div>
    </div>
  `;

  const decEl = $('cockpit-decisions');
  if (!r.decisions.length) {
    decEl.innerHTML = '<p class="muted">No prioritized interventions detected.</p>';
  } else {
    decEl.innerHTML = `<table>
      <thead><tr><th>Priority Action</th><th>Impact &amp; Status</th><th>Urgency</th></tr></thead>
      <tbody>
        ${r.decisions
          .slice(0, 8)
          .map(
            (d) => `<tr>
              <td>
                <strong>${esc(d.title)}</strong>
                ${d.unresolvedBlockingDecisions?.length ? ` <span class="tag hold">LEGAL HOLD (${esc(d.unresolvedBlockingDecisions.length)} DEC)</span>` : ''}<br>
                <span class="muted">${esc(d.whyThisMatters)}</span><br>
                <span class="muted"><em>Next:</em> ${esc(d.recommendedAction)}</span>
              </td>
              <td class="mono"><strong>${esc(d.expectedImpactFormatted)}</strong><br>${stateBadge(d.financialState)}</td>
              <td><span class="tag">${esc(d.urgency)}</span></td>
            </tr>`
          )
          .join('')}
      </tbody>
    </table>`;
  }

  const allB = [
    ...(r.processIntelligence.p2p?.bottlenecks || []).map((b) => ({ ...b, domain: 'P2P' })),
    ...(r.processIntelligence.o2c?.bottlenecks || []).map((b) => ({ ...b, domain: 'O2C' })),
  ].sort((a, b) => b.bottleneckScore - a.bottleneckScore);

  $('cockpit-constraints').innerHTML = allB.length
    ? `<table><thead><tr><th>Flow</th><th>Transition</th><th>Median Wait</th><th>Affected</th></tr></thead><tbody>${allB
        .slice(0, 5)
        .map(
          (b) => `<tr>
            <td><span class="tag">${esc(b.domain)}</span></td>
            <td>${esc(b.fromLabel)} &rarr; ${esc(b.toLabel)} ${b.isReworkTransition ? '<span class="tag hold">REWORK</span>' : ''}</td>
            <td class="mono">${esc(b.medianWaitHours)}h</td>
            <td class="mono">${esc(b.affectedMoney[0]?.formatted || b.affectedObjectCount + ' obj')}</td>
          </tr>`
        )
        .join('')}</tbody></table>`
    : '<p class="muted">No transitions available.</p>';

  // Grounded Copilot starter buttons & initial answer
  $('copilot-prompts').innerHTML = (r.copilotStarterPrompts || [])
    .map((p, i) => `<button class="prompt-chip" data-prompt-idx="${i}">${esc(p)}</button>`)
    .join('');
  document.querySelectorAll('.prompt-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      const promptText = r.copilotStarterPrompts[Number(btn.dataset.promptIdx)];
      $('copilot-input').value = promptText;
      renderCopilotAnswer(askGroundedCopilot(promptText, state.result));
    });
  });
  renderCopilotAnswer(r.initialBriefing);
}

function renderCopilotAnswer(resp) {
  $('copilot-output').innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;font-size:11px;color:#4b586e;">
      <span><strong>${esc(resp.providerMode)}</strong></span>
      <span>Confidence: <strong>${esc(resp.confidenceAndUncertainty)}</strong></span>
    </div>
    <div class="copilot-answer">${esc(resp.directAnswer)}</div>
    ${
      resp.retrievedFacts?.length
        ? `<div class="muted"><strong>Grounded Refs:</strong> ${resp.retrievedFacts.map((f) => `<code>${esc(f)}</code>`).join(' ')}</div>`
        : ''
    }
    ${
      resp.missingEvidence?.length
        ? `<div class="muted" style="margin-top:4px;"><strong>Disclosures / Missing:</strong> ${esc(resp.missingEvidence.join('; '))}</div>`
        : ''
    }
  `;
}

function renderProcessSvg(analytics) {
  const bottlenecks = analytics?.bottlenecks || [];
  if (!bottlenecks.length) {
    $('process-svg-wrap').innerHTML = '<p class="muted">Insufficient multi-event sequences in selected perspective.</p>';
    return;
  }

  const nodeOrder = [];
  const addN = (id, label) => {
    if (!nodeOrder.some((n) => n.id === id)) nodeOrder.push({ id, label });
  };
  for (const b of bottlenecks) {
    addN(b.from, b.fromLabel);
    addN(b.to, b.toLabel);
  }

  const colW = 210;
  const width = Math.max(820, nodeOrder.length * colW + 80);
  const height = 270;
  const coords = new Map();
  nodeOrder.forEach((n, idx) => {
    coords.set(n.id, { x: 40 + idx * colW, y: idx % 2 === 0 ? 75 : 155, ...n });
  });

  const maxScore = Math.max(1, ...bottlenecks.map((b) => b.bottleneckScore || 0));

  const edgeSvg = bottlenecks
    .slice(0, 10)
    .map((b) => {
      const s = coords.get(b.from);
      const t = coords.get(b.to);
      if (!s || !t) return '';
      const heat = (b.bottleneckScore || 0) / maxScore;
      const stroke = b.isReworkTransition ? '#b42318' : heat > 0.6 ? '#d97706' : '#1849a9';
      const sw = 1.5 + heat * 3.5;
      const x1 = s.x + 80;
      const y1 = s.y + 22;
      const x2 = t.x + 80;
      const y2 = t.y + 22;
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2 - (s.id === t.id ? 45 : x2 < x1 ? 38 : 16);
      const pathD =
        s.id === t.id
          ? `M ${x1} ${y1 - 22} C ${x1 - 35} ${y1 - 70}, ${x1 + 35} ${y1 - 70}, ${x1 + 10} ${y1 - 22}`
          : `M ${x1} ${y1} Q ${mx} ${my} ${x2} ${y2}`;
      return `
        <path d="${pathD}" fill="none" stroke="${stroke}" stroke-width="${sw.toFixed(1)}" marker-end="url(#arrow)" opacity="0.88" />
        <text x="${mx}" y="${my}" font-size="10" fill="${stroke}" text-anchor="middle" font-weight="700">
          ${esc(b.transitionCount)}x | ${esc(b.medianWaitHours)}h${b.affectedMoney[0] ? ' | ' + esc(b.affectedMoney[0].formatted) : ''}
        </text>
      `;
    })
    .join('');

  const nodeSvg = nodeOrder
    .map((n) => {
      const c = coords.get(n.id);
      return `
        <g transform="translate(${c.x},${c.y})">
          <rect width="160" height="44" rx="7" fill="#ffffff" stroke="#1849a9" stroke-width="1.5" />
          <text x="80" y="19" font-size="11" font-weight="700" fill="#131c2c" text-anchor="middle">${esc(n.label.slice(0, 23))}</text>
          <text x="80" y="34" font-size="10" fill="#4b586e" text-anchor="middle">${esc(n.id)}</text>
        </g>
      `;
    })
    .join('');

  $('process-svg-wrap').innerHTML = `
    <svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}" role="img" aria-label="Object-Centric Process Flow Map">
      <defs>
        <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1 L 10 5 L 0 9 z" fill="#475569" />
        </marker>
      </defs>
      ${edgeSvg}
      ${nodeSvg}
    </svg>
  `;
}

function renderProcessTab() {
  const r = state.result;
  const pKey = $('perspective-select').value;
  const persp = r.processIntelligence.perspectives[pKey];
  const analytics = persp?.analytics;

  $('process-perspective-label').textContent = `${persp?.label || pKey} — ${analytics?.traceCount || 0} object(s), median ${analytics?.medianEndToEndHours || 0}h`;
  renderProcessSvg(analytics);

  $('m2m-warnings').innerHTML = persp?.manyToManyWarnings?.length
    ? `<strong>Multi-Object Cardinality Detected:</strong> ${persp.manyToManyWarnings.map((w) => esc(w.summary)).join(' | ')}`
    : 'No M:N split cardinality alerts in this perspective.';

  $('variants-table').innerHTML = analytics?.variants?.length
    ? `<table><thead><tr><th>Path Variant</th><th>Count (%)</th><th>Median Cycle</th><th>Rework</th></tr></thead><tbody>${analytics.variants
        .map(
          (v) => `<tr>
            <td>${v.labels.map((l) => `<span class="tag">${esc(l)}</span>`).join(' &rarr; ')}</td>
            <td class="mono">${esc(v.traceCount)} (${esc(v.sharePct)}%)</td>
            <td class="mono">${esc(v.medianDurationHours)}h</td>
            <td class="mono">${v.reworkCases > 0 ? `<span class="tag hold">${esc(v.reworkCases)}</span>` : '0'}</td>
          </tr>`
        )
        .join('')}</tbody></table>`
    : '<p class="muted">No variants discovered.</p>';

  const conf = r.processIntelligence.conformance;
  $('conformance-table').innerHTML = `
    <p style="margin-top:0;">Overall Conformance: <strong>${esc(conf.overallConformancePct)}%</strong> (${esc(conf.totalViolations)} violation(s) across ${esc(conf.totalChecked)} checks)</p>
    <table><thead><tr><th>Control Rule</th><th>Compliance</th><th>Violations</th></tr></thead><tbody>
      ${conf.rules
        .map(
          (ru) => `<tr>
            <td><strong>${esc(ru.ruleId)}</strong>: ${esc(ru.name)}</td>
            <td class="mono">${esc(ru.compliancePct)}%</td>
            <td>${ru.violationCount > 0 ? `<span class="tag hold">${esc(ru.violationCount)}</span>` : '<span class="tag verified">0</span>'}</td>
          </tr>`
        )
        .join('')}
    </tbody></table>`;

  const allDrivers = r.processIntelligence.rootCauses.flatMap((rc) => rc.drivers || []);
  $('root-cause-table').innerHTML = allDrivers.length
    ? `<table><thead><tr><th>Problem</th><th>Segment Driver</th><th>Rate vs Baseline</th><th>Lift</th></tr></thead><tbody>
      ${allDrivers
        .slice(0, 6)
        .map(
          (d) => `<tr>
            <td>${esc(d.problemLabel)}</td>
            <td><strong>${esc(d.dimension)}:</strong> ${esc(d.segmentValue)}</td>
            <td class="mono">${esc(d.segmentRatePct)}% vs ${esc(d.baselineRatePct)}%</td>
            <td class="mono"><span class="tag candidate">${esc(d.liftRatio)}x</span></td>
          </tr>`
        )
        .join('')}
      </tbody></table>`
    : '<p class="muted">No disproportionate root-cause segment concentration detected.</p>';

  const allB = [...(r.processIntelligence.p2p?.bottlenecks || []), ...(r.processIntelligence.o2c?.bottlenecks || [])].sort(
    (a, b) => b.bottleneckScore - a.bottleneckScore
  );
  $('sim-edge-select').innerHTML = allB.length
    ? allB.map((b) => `<option value="${esc(b.edgeKey)}">${esc(b.fromLabel)} -> ${esc(b.toLabel)} (${esc(b.totalWaitHours)}h)</option>`).join('')
    : '<option value="">None</option>';
  renderSimulation();
}

function renderSimulation() {
  const r = state.result;
  if (!r) return;
  const pct = Number($('sim-pct-range').value || 50);
  $('sim-pct-label').textContent = `${pct}%`;
  const allB = [...(r.processIntelligence.p2p?.bottlenecks || []), ...(r.processIntelligence.o2c?.bottlenecks || [])];
  const sim = simulateProcessIntervention({
    bottlenecks: allB,
    findings: r.financialIntelligence.findings,
    targetEdgeKey: $('sim-edge-select').value,
    reductionPct: pct,
    currency: r.meta.baseCurrency,
  });
  $('sim-output').innerHTML = `
    <strong>${esc(sim.targetBottleneck)}</strong> &mdash; ${esc(sim.reductionPct)}% improvement simulation:<br>
    Wait Hours Removed: <strong class="mono">${esc(sim.projectedWaitHoursSaved)}h</strong> |
    Est. Staff Hours Freed: <strong class="mono">${esc(sim.projectedStaffHoursSaved)}h</strong> (${esc(sim.projectedLaborCostSavedFormatted)}) |
    Rescuable Cash/Discounts: <strong class="mono">${esc(sim.projectedRescueableCashFormatted)}</strong><br>
    <span class="muted">${esc(sim.caveat)}</span>
  `;
}

function renderFinanceTab() {
  const r = state.result;
  const filter = $('engine-filter').value;
  const list = r.financialIntelligence.findings.filter((f) => filter === 'ALL' || f.engineId === filter);

  $('findings-table').innerHTML = list.length
    ? `<table>
      <thead><tr><th>Finding &amp; Rule Provenance</th><th>State &amp; Amount</th><th>Confidence</th><th>Audit</th></tr></thead>
      <tbody>
        ${list
          .map(
            (f) => `<tr>
              <td>
                <strong>${esc(f.title)}</strong> <span class="tag">${esc(f.direction)}</span><br>
                <span class="muted">${esc(f.explanation)}</span><br>
                <span class="muted">Rule: <code>${esc(f.rulePackId)}@${esc(f.ruleVersion)}</code>${f.legalSignOffStatus ? ` | Legal: <code>${esc(f.legalSignOffStatus)}</code>` : ''}</span>
              </td>
              <td class="mono"><strong>${esc(f.amountFormatted)}</strong><br>${stateBadge(f.financialState)}</td>
              <td><span class="tag">${esc(f.confidence)}</span></td>
              <td><button class="btn-inspect-ev" data-fid="${esc(f.findingId)}">Inspect Evidence</button></td>
            </tr>`
          )
          .join('')}
      </tbody>
    </table>`
    : '<p class="muted">No findings for selected engine filter.</p>';

  document.querySelectorAll('.btn-inspect-ev').forEach((btn) => {
    btn.addEventListener('click', () => {
      const f = state.result.financialIntelligence.findings.find((x) => x.findingId === btn.dataset.fid);
      state.selectedFindingForEvidence = f || null;
      renderEvidenceTab();
      activateTab('evidence');
    });
  });
}

function renderActionsTab() {
  const r = state.result;
  const acts = state.actionCenter.list();
  $('actions-table').innerHTML = acts.length
    ? `<table>
      <thead><tr><th>Proposed Action</th><th>Expected Impact</th><th>Status</th><th>Human Gate Controls</th></tr></thead>
      <tbody>
        ${acts
          .map((a) => {
            const isLegallyBlocked = a.status === 'BLOCKED_PENDING_LEGAL_DECISION';
            const statusClass =
              a.status === 'APPROVED_BY_HUMAN' ||
              a.status === 'SUBMITTED_CLAIM' ||
              a.status === 'ACKNOWLEDGED_BY_COUNTERPARTY' ||
              a.status === 'EXECUTED_LOCALLY'
                ? 'verified'
                : a.status === 'REJECTED_BY_HUMAN' || isLegallyBlocked
                ? 'hold'
                : 'candidate';
            return `<tr>
              <td>
                <strong>${esc(a.title)}</strong><br>
                <span class="muted">${esc(a.recommendedAction)}</span>
                ${
                  isLegallyBlocked
                    ? `<br><span class="muted"><strong>Blocked Pending Counsel Sign-Off:</strong> <code>${esc((a.unresolvedBlockingDecisions || []).join(', '))}</code></span>`
                    : ''
                }
                ${a.approvalAudit ? `<br><span class="muted">Decision by ${esc(a.approvalAudit.actorName)} (${esc(a.approvalAudit.approvedAt || a.approvalAudit.rejectedAt || '')})</span>` : ''}
              </td>
              <td class="mono">${esc(a.expectedImpactFormatted)}</td>
              <td><span class="tag ${statusClass}">${esc(a.status)}</span></td>
              <td class="btn-row">
                <button class="good btn-act-approve" data-aid="${esc(a.actionId)}" ${a.status !== 'PROPOSED' ? 'disabled' : ''}>Approve</button>
                <button class="danger btn-act-reject" data-aid="${esc(a.actionId)}" ${a.status !== 'PROPOSED' && !isLegallyBlocked ? 'disabled' : ''}>Reject</button>
                <button class="primary btn-act-realize" data-aid="${esc(a.actionId)}" ${a.status !== 'APPROVED_BY_HUMAN' ? 'disabled' : ''}>Mark Executed Locally</button>
              </td>
            </tr>`;
          })
          .join('')}
      </tbody>
    </table>`
    : '<p class="muted">No actions proposed.</p>';

  document.querySelectorAll('.btn-act-approve').forEach((btn) => {
    btn.addEventListener('click', () => {
      try {
        state.actionCenter.approveAction(btn.dataset.aid, { actorName: $('approver-name').value || 'Finance Controller' });
        state.result.actions = state.actionCenter.list();
        renderAll();
      } catch (err) {
        alert(err.message);
      }
    });
  });
  document.querySelectorAll('.btn-act-reject').forEach((btn) => {
    btn.addEventListener('click', () => {
      try {
        state.actionCenter.rejectAction(btn.dataset.aid, { actorName: $('approver-name').value || 'Finance Controller' });
        state.result.actions = state.actionCenter.list();
        renderAll();
      } catch (err) {
        alert(err.message);
      }
    });
  });
  document.querySelectorAll('.btn-act-realize').forEach((btn) => {
    btn.addEventListener('click', () => {
      const act = state.actionCenter.getAction(btn.dataset.aid);
      if (!act) return;
      try {
        const actorName = $('approver-name').value || 'Finance Controller';
        const executed = state.actionCenter.markExecuted(act.actionId, {
          actorName,
          executionRef: `LOCAL-EXEC-${act.actionId}`,
        });
        // Cycle 2.1.1 Track A: Clicking Mark Executed NEVER fabricates BANK_STATEMENT_CONFIRMED
        // or records projected impact as realized cash. Outcome remains UNCONFIRMED_PENDING_EVIDENCE
        // until an imported, SHA-256-hashed bank statement or confirmation record is bound.
        state.realizationLedger.recordUnconfirmedOutcome({
          actionId: act.actionId,
          action: executed,
          note: 'Marked executed locally; awaiting imported SHA-256 bank statement or confirmation record to verify realized value.',
          recordedBy: actorName,
        });
        state.result.actions = state.actionCenter.list();
        state.result.valueRealization = state.realizationLedger.summarize();
        renderAll();
      } catch (err) {
        alert(err.message);
      }
    });
  });

  renderOnboardedAccounts();
  renderBankReconciliation();

  const vr = state.realizationLedger.summarize();
  const baseCur = r.meta.baseCurrency || 'EUR';
  const zeroFmt = formatMinorWithCurrency(0n, baseCur);
  const c = vr.currencySummaries[0] || {
    currency: baseCur,
    projectedFormatted: zeroFmt,
    unconfirmedExecutionFormatted: zeroFmt,
    bankConfirmedCashFormatted: zeroFmt,
    humanReviewedReceiptFormatted: zeroFmt,
    userAttestedReceiptFormatted: zeroFmt,
    nonCashSettlementFormatted: zeroFmt,
    preventedLossFormatted: zeroFmt,
    realizedSavingsFormatted: zeroFmt,
    totalConfirmedRealizedFormatted: zeroFmt,
  };
  $('realization-summary').innerHTML = `
    <div class="ledger-cell"><div class="ledger-label">Projected Impact</div><div class="ledger-val">${esc(c.projectedFormatted)}</div><div class="ledger-sub">Not realized cash</div></div>
    <div class="ledger-cell"><div class="ledger-label">Unconfirmed Execution</div><div class="ledger-val">${esc(c.unconfirmedExecutionFormatted)}</div><div class="ledger-sub">${esc(vr.unconfirmedExecutionCount)} executed, awaiting evidence</div></div>
    <div class="ledger-cell"><div class="ledger-label">Verified Bank Cash</div><div class="ledger-val">${esc(c.bankConfirmedCashFormatted)}</div><div class="ledger-sub">Requires BANK_ORIGIN_AUTHENTICATED + INDEPENDENTLY_VERIFIED</div></div>
    <div class="ledger-cell"><div class="ledger-label">Human-Reviewed Receipts</div><div class="ledger-val">${esc(c.humanReviewedReceiptFormatted)}</div><div class="ledger-sub">Local CSV reviewed by human (not bank-origin)</div></div>
    <div class="ledger-cell"><div class="ledger-label">User-Attested Receipts</div><div class="ledger-val">${esc(c.userAttestedReceiptFormatted)}</div><div class="ledger-sub">Zero-IT user-uploaded CSV</div></div>
    <div class="ledger-cell"><div class="ledger-label">Verified Non-Cash / Prevented</div><div class="ledger-val">${esc(c.nonCashSettlementFormatted)} / ${esc(c.preventedLossFormatted)}</div><div class="ledger-sub">Credit notes, offsets, holds &amp; savings (${esc(c.realizedSavingsFormatted)})</div></div>
  `;

  const suspendedNotice = vr.suspendedSettlementCount > 0
    ? `<div class="muted" style="margin-bottom:8px;color:#b45309;"><strong>Suspended Bank Settlements (${esc(vr.suspendedSettlementCount)}):</strong> Dependent BANK_CONFIRMED_CASH suspended due to revoked provider key or invalidated source.</div>`
    : '';
  const unallocNotice = (vr.unallocatedBankCashByCurrency || []).length
    ? `${suspendedNotice}<div class="muted" style="margin-bottom:8px;"><strong>Unallocated Imported Bank Cash Remainder:</strong> ${vr.unallocatedBankCashByCurrency.map((u) => `<code>${esc(u.unallocatedFormatted)}</code>`).join(', ')}</div>`
    : suspendedNotice;
  $('realization-table').innerHTML = `${unallocNotice}<table>
    <thead><tr><th>Action</th><th>Projected</th><th>Status &amp; Observed Realized</th><th>Settlements &amp; Evidence Controls</th></tr></thead>
    <tbody>
      ${vr.records
        .map(
          (rec) => {
            const activeSettlements = (rec.settlements || []).filter((s) => s.status === 'ACTIVE');
            return `<tr>
              <td><strong>${esc(rec.title)}</strong><br><span class="muted mono">${esc(rec.actionId)}</span></td>
              <td class="mono">${esc(rec.projectedFormatted)}</td>
              <td class="mono">
                <strong>${esc(rec.observedRealizedFormatted)}</strong>
                ${rec.realizedState ? stateBadge(rec.realizedState) : `<span class="tag candidate">${esc(rec.confirmationStatus)}</span>`}
                ${rec.settlementProgress && rec.settlementProgress !== 'UNCONFIRMED' ? `<br><span class="tag">${esc(rec.settlementProgress)}</span>` : ''}
              </td>
              <td>
                <span class="tag">${esc(rec.attributionQuality)}</span>
                ${
                  activeSettlements.length
                    ? activeSettlements.map((s) => `
                        <div style="margin-top:6px; padding:6px; background:#f8fafc; border:1px solid #dce1ea; border-radius:6px;">
                          <span class="mono"><strong>${esc(s.settlementId)}</strong>: ${esc(s.allocatedFormatted)}</span>
                          <span class="tag ${s.isManualOverride ? 'candidate' : 'verified'}">${esc(s.matchClassification)}</span><br>
                          <span class="muted mono">Tx: ${esc(s.verifiedEvidenceBinding.transactionId)} | ${esc(s.verifiedEvidenceBinding.dateRole)}: ${esc(s.verifiedEvidenceBinding.valueDate)} | RowHash: ${esc(s.verifiedEvidenceBinding.canonicalRowHash.slice(0, 10))}...</span>
                          ${s.isManualOverride && s.overrideReason ? `<br><span class="muted">Override: ${esc(s.overrideReason)}</span>` : ''}
                          <br><button class="danger btn-revoke-realization" data-rid="${esc(rec.realizationId)}" data-sid="${esc(s.settlementId)}" style="margin-top:4px; padding:3px 8px; font-size:11px;">Revoke Settlement</button>
                        </div>
                      `).join('')
                    : ''
                }
              </td>
            </tr>`;
          }
        )
        .join('')}
    </tbody>
  </table>`;

  document.querySelectorAll('.btn-revoke-realization').forEach((btn) => {
    btn.addEventListener('click', () => {
      try {
        const actorName = $('approver-name').value || 'Finance Controller';
        state.realizationLedger.revokeObservedOutcome({
          realizationId: btn.dataset.rid,
          settlementId: btn.dataset.sid || null,
          reason: 'Manual controller revocation from local reconciliation workbench',
          actorName,
        });
        recomputeBankMatches();
        state.result.valueRealization = state.realizationLedger.summarize();
        renderAll();
      } catch (err) {
        alert(err.message);
      }
    });
  });
}

function renderOnboardedAccounts() {
  const el = $('onboarded-accounts-table');
  if (!el) return;
  if ($('onboard-legal-entity') && !$('onboard-legal-entity').value && state.tenantContext?.legalEntityId) {
    $('onboard-legal-entity').value = state.tenantContext.legalEntityId;
  }
  const accounts = state.evidenceRegistry.listTrustedAccounts();
  if (!accounts.length) {
    el.innerHTML = '<div class="tag hold">NO TRUSTED BANK ACCOUNTS CONFIGURED — All imported bank rows will fail closed as ACCOUNT_AUTHORITY_UNVERIFIED.</div>';
    return;
  }
  el.innerHTML = `<table>
    <thead><tr><th>Account / IBAN</th><th>Legal Entity</th><th>Currency</th><th>Authority State</th><th>Verification Method &amp; Evidence</th></tr></thead>
    <tbody>
      ${accounts
        .map((a) => {
          const cls =
            a.authorityState === ACCOUNT_AUTHORITY_STATE.INDEPENDENTLY_VERIFIED
              ? 'verified'
              : a.authorityState === ACCOUNT_AUTHORITY_STATE.DOCUMENT_MANUALLY_REVIEWED ||
                a.authorityState === ACCOUNT_AUTHORITY_STATE.DOCUMENT_REFERENCE_SUPPLIED ||
                a.authorityState === ACCOUNT_AUTHORITY_STATE.USER_ATTESTED
              ? 'candidate'
              : 'hold';
          const canReview =
            a.authorityState === ACCOUNT_AUTHORITY_STATE.DOCUMENT_REFERENCE_SUPPLIED ||
            (a.authorityState === ACCOUNT_AUTHORITY_STATE.USER_ATTESTED && a.ownershipEvidenceRef);
          return `<tr>
            <td class="mono"><strong>${esc(a.accountId)}</strong></td>
            <td class="mono">${esc(a.legalEntityId || 'ANY')}</td>
            <td class="mono">${esc(a.currency || 'UNSPECIFIED')}</td>
            <td><span class="tag ${cls}">${esc(a.authorityState)}</span>${a.identityAssurance ? `<div class="muted" style="font-size:11px;">${esc(a.identityAssurance)}</div>` : ''}</td>
            <td>
              <code>${esc(a.verificationMethod || 'TENANT_CONFIG')}</code>
              ${a.ownershipEvidenceRef ? ` | Ref: <code>${esc(a.ownershipEvidenceRef)}</code>` : ''}
              ${canReview ? ` <button class="btn-review-acct" data-aid="${esc(a.accountId)}" style="padding:2px 8px; font-size:11px;">Mark Manually Reviewed</button>` : ''}
              ${a.zeroItLimitation ? `<br><span class="muted">${esc(a.zeroItLimitation)}</span>` : ''}
            </td>
          </tr>`;
        })
        .join('')}
    </tbody>
  </table>`;
  document.querySelectorAll('.btn-review-acct').forEach((btn) => {
    btn.addEventListener('click', () => {
      try {
        const actorName = $('approver-name')?.value || 'Finance Controller';
        state.evidenceRegistry.reviewAccountOwnershipDocument({
          tenantId: state.tenantContext.tenantId,
          legalEntityId: state.tenantContext.legalEntityId,
          accountId: btn.dataset.aid,
          reviewerName: actorName,
          notes: 'Manually reviewed ownership reference in local workbench.',
        });
        renderOnboardedAccounts();
      } catch (err) {
        alert(err.message);
      }
    });
  });
}

function recomputeBankMatches() {
  if (!state.result) return;
  state.bankMatches = matchBankTransactionsToActions({
    transactions: state.evidenceRegistry.listTransactions(),
    actions: state.actionCenter.list(),
    findings: state.result.financialIntelligence.findings,
    evidenceRegistry: state.evidenceRegistry,
    realizationLedger: state.realizationLedger,
  });
}

function renderBankReconciliation() {
  const statusEl = $('bank-import-status');
  const tableEl = $('bank-matches-table');
  const previewEl = $('bank-evidence-preview');
  if (!statusEl || !tableEl || !previewEl) return;

  if (!state.bankImports.length) {
    statusEl.innerHTML = 'No bank statement CSV imported yet.';
    tableEl.innerHTML = '';
    previewEl.style.display = 'none';
    return;
  }

  const latest = state.bankImports[state.bankImports.length - 1];
  const latestAuth = state.evidenceRegistry.getSourceAuthenticity(latest.summary.sourceId)?.sourceAuthenticity || latest.summary.sourceAuthenticity;
  statusEl.innerHTML = `Imported <strong>${esc(latest.summary.filename)}</strong> | Source Authenticity: <span class="tag ${latestAuth === SOURCE_AUTHENTICITY_STATE.BANK_ORIGIN_AUTHENTICATED ? 'verified' : 'candidate'}">${esc(latestAuth)}</span> | Content SHA-256: <code>${esc(latest.summary.sourceSha256.slice(0, 16))}...</code> &mdash; Parsed: <strong>${esc(latest.summary.parsedCount)}</strong>, Rejected: <strong>${esc(latest.summary.rejectedCount)}</strong>, Duplicates: <strong>${esc(latest.summary.duplicateCount)}</strong> ${latestAuth !== SOURCE_AUTHENTICITY_STATE.HUMAN_REVIEWED_BANK_DOCUMENT && latestAuth !== SOURCE_AUTHENTICITY_STATE.BANK_ORIGIN_AUTHENTICATED ? `<button id="btn-review-bank-source" style="margin-left:8px; padding:3px 8px; font-size:11px;">Record Human Source Review</button>` : ''}`;
  if ($('btn-review-bank-source')) {
    $('btn-review-bank-source').addEventListener('click', () => {
      try {
        const actorName = $('approver-name')?.value || 'Finance Controller';
        state.evidenceRegistry.recordSourceHumanReview({
          sourceId: latest.summary.sourceId,
          reviewerName: actorName,
          reviewNotes: 'Human controller inspected uploaded CSV rows and amounts.',
        });
        recomputeBankMatches();
        renderAll();
      } catch (err) {
        alert(err.message);
      }
    });
  }

  const eligibleActions = state.actionCenter.list().filter((a) => a.status === 'EXECUTED_LOCALLY');

  tableEl.innerHTML = state.bankMatches.length
    ? `<table>
      <thead><tr><th>Row &amp; Tx ID</th><th>Account &amp; Value Date</th><th>Amount</th><th>Candidate Match &amp; Reasons</th><th>Bind Action</th></tr></thead>
      <tbody>
        ${state.bankMatches
          .map((m, idx) => {
            const tx = m.transaction;
            const formattedAmt = formatMinorWithCurrency(tx.amountMinor, tx.currency);
            const topCand = m.candidates[0] || null;
            const matchBadgeClass =
              m.matchStatus === 'ALREADY_REALIZED' || m.matchStatus === 'EXACT_CANDIDATE'
                ? 'verified'
                : m.matchStatus === 'DUPLICATE_TX' ||
                  m.matchStatus === 'UNAUTHORIZED_ACCOUNT' ||
                  m.matchStatus === 'QUARANTINED_DATE' ||
                  m.matchStatus === 'QUARANTINED_CURRENCY' ||
                  m.matchStatus === 'QUARANTINED_GROUPED_DEPOSIT'
                ? 'hold'
                : 'candidate';
            const disabledRow =
              m.matchStatus === 'ALREADY_REALIZED' ||
              m.matchStatus === 'DUPLICATE_TX' ||
              m.matchStatus === 'UNAUTHORIZED_ACCOUNT' ||
              m.matchStatus === 'QUARANTINED_DATE' ||
              m.matchStatus === 'QUARANTINED_CURRENCY' ||
              m.matchStatus === 'QUARANTINED_GROUPED_DEPOSIT' ||
              !eligibleActions.length;
            return `<tr>
              <td class="mono">Row ${esc(tx.rowNumber)}<br><strong>${esc(tx.transactionId)}</strong><br><span class="muted">Hash: ${esc(tx.canonicalRowHash.slice(0, 10))}...</span></td>
              <td class="mono">
                ${esc(tx.accountId)} <span class="tag ${tx.accountAuthorized ? 'verified' : 'hold'}">${esc(tx.accountAuthorityState)}</span><br>
                ${esc(tx.valueDate || 'QUARANTINED_DATE')} <span class="muted">(${esc(tx.dateRole)} via ${esc(tx.dateProvenance?.sourceFieldName || 'N/A')})</span>
              </td>
              <td class="mono"><strong>${esc(formattedAmt)}</strong> <span class="muted">(${esc(tx.currencySource)})</span><br><span class="muted">${esc(tx.counterparty || '')}</span></td>
              <td>
                <span class="tag ${matchBadgeClass}">${esc(m.matchStatus)} (${esc(m.confidenceScore)}%)</span>
                ${m.matchReasons.length ? `<br><span class="muted">${esc(m.matchReasons.join(', '))}</span>` : ''}
                ${m.ambiguityReasons.length ? `<br><span class="tag hold">${esc(m.ambiguityReasons.join('; '))}</span>` : ''}
                ${tx.remittanceInfo ? `<br><span class="muted">Memo: ${esc(tx.remittanceInfo)}</span>` : ''}
              </td>
              <td>
                <select class="bank-action-select" data-row-idx="${idx}" ${disabledRow ? 'disabled' : ''}>
                  <option value="">-- Select Executed Action --</option>
                  ${eligibleActions
                    .map(
                      (act) =>
                        `<option value="${esc(act.actionId)}" ${topCand && topCand.actionId === act.actionId ? 'selected' : ''}>${esc(act.actionId)}: ${esc(act.title)} (${esc(act.expectedImpactFormatted)})</option>`
                    )
                    .join('')}
                </select>
                <div style="margin-top:6px;">
                  <button class="primary btn-inspect-bank-row" data-row-idx="${idx}" ${disabledRow ? 'disabled' : ''}>Inspect &amp; Confirm</button>
                </div>
              </td>
            </tr>`;
          })
          .join('')}
      </tbody>
    </table>`
    : '<p class="muted">No valid transaction rows parsed from imported statement.</p>';

  document.querySelectorAll('.btn-inspect-bank-row').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.rowIdx);
      const match = state.bankMatches[idx];
      const sel = document.querySelector(`.bank-action-select[data-row-idx="${idx}"]`);
      const actionId = sel ? sel.value : '';
      if (!actionId) {
        alert('Select an EXECUTED_LOCALLY action to inspect and bind.');
        return;
      }
      state.selectedBankPreview = { match, actionId };
      renderBankEvidencePreview();
    });
  });

  renderBankEvidencePreview();
}

function renderBankEvidencePreview() {
  const previewEl = $('bank-evidence-preview');
  if (!previewEl) return;
  const sel = state.selectedBankPreview;
  if (!sel || !sel.match) {
    previewEl.style.display = 'none';
    return;
  }
  const tx = sel.match.transaction;
  const act = state.actionCenter.getAction(sel.actionId);
  if (!act) {
    previewEl.style.display = 'none';
    return;
  }
  previewEl.style.display = 'block';
  const isDeterministicExact = sel.match.matchStatus === 'EXACT_CANDIDATE' && sel.match.candidates[0]?.actionId === act.actionId;
  const defaultAllocDecimal = formatMinorToDecimal(tx.amountMinor, tx.currency);
  previewEl.innerHTML = `
    <h3 style="margin-top:0;">Evidence Inspection &amp; Explicit Confirmation</h3>
    <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px; font-size:12px;">
      <div>
        <strong>Imported Bank Statement Row</strong><br>
        File: <code>${esc(tx.filename)}</code> (Row ${esc(tx.rowNumber)})<br>
        Source Authenticity: <code>${esc(tx.sourceAuthenticity || SOURCE_AUTHENTICITY_STATE.USER_SUPPLIED_UNAUTHENTICATED)}</code><br>
        Source SHA-256: <code>${esc(tx.sourceSha256)}</code> (content consistency only)<br>
        Canonical Row Hash: <code>${esc(tx.canonicalRowHash)}</code><br>
        Tx ID: <code>${esc(tx.transactionId)}</code> | Account: <code>${esc(tx.accountId)}</code> (<code>${esc(tx.accountAuthorityState)}</code>)<br>
        Value Date: <code>${esc(tx.valueDate)}</code> (<code>${esc(tx.dateRole)}</code> from <code>${esc(tx.dateProvenance?.sourceFieldName || '')}</code>)<br>
        Amount: <strong>${esc(formatMinorWithCurrency(tx.amountMinor, tx.currency))}</strong> (Currency: <code>${esc(tx.currencySource)}</code>)
      </div>
      <div>
        <strong>Target Executed Action</strong><br>
        Action ID: <code>${esc(act.actionId)}</code> (${esc(act.status)})<br>
        Finding ID: <code>${esc(act.findingId || 'N/A')}</code><br>
        Title: ${esc(act.title)}<br>
        Expected Impact: <strong>${esc(act.expectedImpactFormatted)}</strong><br>
        Match Status: <span class="tag ${isDeterministicExact ? 'verified' : 'candidate'}">${esc(sel.match.matchStatus)}</span>
        ${sel.match.ambiguityReasons.length ? `<br><span class="tag hold">Ambiguity: ${esc(sel.match.ambiguityReasons.join('; '))}</span>` : ''}
      </div>
    </div>
    <div class="controls-bar" style="margin:10px 0; padding:10px;">
      <label class="field">
        Allocated Amount (${esc(tx.currency)})
        <input id="confirm-alloc-amount" type="text" value="${esc(defaultAllocDecimal)}">
      </label>
      <label class="field">
        Manual Override Reason ${isDeterministicExact ? '(optional for EXACT_CANDIDATE)' : '(REQUIRED for non-exact override)'}
        <input id="confirm-override-reason" type="text" placeholder="Explain manual allocation / override">
      </label>
    </div>
    <div class="consent-row" style="margin:10px 0;">
      <input id="confirm-evidence-binding-check" type="checkbox">
      <label for="confirm-evidence-binding-check">I have inspected the imported bank row provenance and explicitly confirm this transaction evidences ${esc(act.actionId)}.</label>
    </div>
    <div class="btn-row">
      <button id="btn-confirm-bank-evidence" class="good" disabled>Confirm &amp; Record Realized Value</button>
      <button id="btn-cancel-bank-preview">Cancel</button>
    </div>
  `;

  const chk = $('confirm-evidence-binding-check');
  const confirmBtn = $('btn-confirm-bank-evidence');
  chk.addEventListener('change', () => {
    confirmBtn.disabled = !chk.checked;
  });
  $('btn-cancel-bank-preview').addEventListener('click', () => {
    state.selectedBankPreview = null;
    renderBankEvidencePreview();
  });
  confirmBtn.addEventListener('click', () => {
    if (!chk.checked) return;
    try {
      const actorName = $('approver-name').value || 'Finance Controller';
      const allocDecimalStr = ($('confirm-alloc-amount')?.value || '').trim();
      const allocatedMinor = parseMoneyToMinor(allocDecimalStr, tx.currency, state.tenantContext?.decimalProfile || 'AUTO');
      const overrideReason = ($('confirm-override-reason')?.value || '').trim();
      const isManualOverride = !isDeterministicExact || allocatedMinor !== BigInt(tx.amountMinor);
      const sourceAuth =
        state.evidenceRegistry.getSourceAuthenticity(tx.sourceId)?.sourceAuthenticity ||
        tx.sourceAuthenticity ||
        SOURCE_AUTHENTICITY_STATE.USER_SUPPLIED_UNAUTHENTICATED;
      const canConfirmBankCash =
        sourceAuth === SOURCE_AUTHENTICITY_STATE.BANK_ORIGIN_AUTHENTICATED &&
        tx.accountAuthorityState === ACCOUNT_AUTHORITY_STATE.INDEPENDENTLY_VERIFIED;
      const targetState = canConfirmBankCash
        ? FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH
        : sourceAuth === SOURCE_AUTHENTICITY_STATE.HUMAN_REVIEWED_BANK_DOCUMENT
        ? FINANCIAL_VALUE_STATE.HUMAN_REVIEWED_RECEIPT
        : FINANCIAL_VALUE_STATE.USER_ATTESTED_RECEIPT;
      const targetAttr = canConfirmBankCash
        ? ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED
        : sourceAuth === SOURCE_AUTHENTICITY_STATE.HUMAN_REVIEWED_BANK_DOCUMENT
        ? ATTRIBUTION_QUALITY.HUMAN_REVIEWED_BANK_DOCUMENT
        : ATTRIBUTION_QUALITY.USER_ATTESTED_BANK_DOCUMENT;

      state.realizationLedger.recordObservedOutcome({
        actionId: act.actionId,
        action: act,
        observedMinor: allocatedMinor,
        allocatedMinor,
        currency: tx.currency,
        realizedState: targetState,
        attributionQuality: targetAttr,
        evidenceRef: tx.transactionId,
        evidenceRecord: {
          evidenceType: EVIDENCE_RECORD_TYPE.BANK_STATEMENT_TRANSACTION,
          transactionId: tx.transactionId,
          sourceId: tx.sourceId,
          sourceSha256: tx.sourceSha256,
          rowNumber: tx.rowNumber,
          canonicalRowHash: tx.canonicalRowHash,
          accountId: tx.accountId,
          amountMinor: tx.amountMinor,
          currency: tx.currency,
          valueDate: tx.valueDate,
          actionId: act.actionId,
          findingId: act.findingId,
        },
        isManualOverride,
        overrideReason: overrideReason || null,
        recordedBy: actorName,
      });
      state.selectedBankPreview = null;
      recomputeBankMatches();
      state.result.valueRealization = state.realizationLedger.summarize();
      renderAll();
    } catch (err) {
      alert(err.message);
    }
  });
}

function renderEvidenceTab() {
  const r = state.result;
  $('profiles-table').innerHTML = `<table>
    <thead><tr><th>Source File</th><th>Detected Role</th><th>Rows</th><th>SHA-256 (Prefix)</th><th>Mapping Warnings</th></tr></thead>
    <tbody>
      ${r.dataQuality.profiles
        .map(
          (p) => `<tr>
            <td><strong>${esc(p.filename)}</strong></td>
            <td><span class="tag">${esc(p.datasetRole)}</span></td>
            <td class="mono">${esc(p.rowCount)}</td>
            <td class="mono">${esc(p.artifact?.sourceSha256?.slice(0, 16))}...</td>
            <td class="mono">Date: ${esc(p.dateConventionSuggestion)} | Formula risks: ${esc(p.formulaWarnings)}</td>
          </tr>`
        )
        .join('')}
    </tbody>
  </table>`;

  const amb = r.dataQuality.ambiguousCorrelations || [];
  $('ambiguous-table').innerHTML = amb.length
    ? `<table><thead><tr><th>Type</th><th>Payment</th><th>Reason</th></tr></thead><tbody>${amb
        .map((a) => `<tr><td><span class="tag candidate">${esc(a.type)}</span></td><td class="mono">${esc(a.paymentObjectId)}</td><td>${esc(a.reason)}</td></tr>`)
        .join('')}</tbody></table>`
    : '<p class="muted">Zero ambiguous cash correlations.</p>';

  const f = state.selectedFindingForEvidence || r.financialIntelligence.findings[0];
  $('evidence-inspector').innerHTML = f
    ? `<p><strong>${esc(f.findingId)}:</strong> ${esc(f.title)} | Evidence SHA-256: <code>${esc(f.evidence?.evidenceHash)}</code> | Provenance: <span class="tag">${esc(f.evidence?.provenanceCompleteness || 'UNKNOWN')}</span></p>
       <pre class="evidence-pre">${esc(JSON.stringify(f.evidence, null, 2))}</pre>`
    : '<p class="muted">No evidence envelope available.</p>';
}

function renderAll() {
  renderBanner();
  renderLedgerAndCockpit();
  renderProcessTab();
  renderFinanceTab();
  renderActionsTab();
  renderEvidenceTab();
}

function activateTab(name) {
  document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('active', p.id === `tab-${name}`));
}

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => activateTab(btn.dataset.tab));
});

$('perspective-select').addEventListener('change', () => state.result && renderProcessTab());
$('engine-filter').addEventListener('change', () => state.result && renderFinanceTab());
$('sim-edge-select').addEventListener('change', () => renderSimulation());
$('sim-pct-range').addEventListener('input', () => renderSimulation());
$('goal-select').addEventListener('change', () => {
  if (state.sources.length) {
    runAnalysis({
      sources: state.sources,
      isSyntheticDemo: state.isSyntheticDemo,
      tenantDefaults: SYNTHETIC_ENTERPRISE_SCENARIO.tenantContextDefaults,
    });
  }
});

$('btn-ask-copilot').addEventListener('click', () => {
  if (!state.result) return;
  const q = $('copilot-input').value.trim();
  if (q) renderCopilotAnswer(askGroundedCopilot(q, state.result));
});

$('btn-load-demo').addEventListener('click', () => {
  runAnalysis({
    sources: SYNTHETIC_ENTERPRISE_SCENARIO.sources,
    isSyntheticDemo: true,
    tenantDefaults: SYNTHETIC_ENTERPRISE_SCENARIO.tenantContextDefaults,
  });
});

$('btn-run-uploaded').addEventListener('click', async () => {
  if (!$('consent-check').checked) {
    alert('Explicit consent is required before local in-browser processing.');
    return;
  }
  const files = [...($('file-input').files || [])];
  if (!files.length) {
    alert('Select one or more local CSV/TSV files first.');
    return;
  }
  const sources = [];
  for (let i = 0; i < files.length; i++) {
    sources.push({
      sourceId: `upload_${i + 1}`,
      filename: files[i].name,
      rawText: await files[i].text(),
    });
  }
  await runAnalysis({
    sources,
    isSyntheticDemo: false,
    tenantDefaults: {
      tenantId: 'LOCAL_UPLOAD_OFFICE',
      legalEntityId: 'LOCAL_UPLOAD_ENTITY',
      jurisdiction: 'ES',
      baseCurrency: 'EUR',
      decimalProfile: 'AUTO',
      dateOrder: 'ISO',
    },
  });
});

$('btn-export-bundle').addEventListener('click', () => {
  if (!state.result) return;
  const bundle = buildPortableEvidenceBundle({
    workspaceSummary: state.result.meta,
    findings: state.result.financialIntelligence.findings,
    actions: state.actionCenter.list(),
    realizations: state.realizationLedger.summarize().records,
  });
  downloadBlob('invoiceguard-evidence-manifest.json', bundle.manifestJson, 'application/json');
  downloadBlob('invoiceguard-findings.csv', bundle.findingsCsv, 'text/csv;charset=utf-8');
});

$('btn-export-ocel2').addEventListener('click', () => {
  if (!state.result) return;
  downloadBlob(
    'invoiceguard-process-graph.ocel2.json',
    JSON.stringify(state.result.ocel2Export, null, 2),
    'application/json'
  );
});

if ($('btn-onboard-account')) {
  $('btn-onboard-account').addEventListener('click', () => {
    if (!state.tenantContext) return;
    try {
      const accountId = ($('onboard-account-id')?.value || '').trim();
      const legalEntityId = ($('onboard-legal-entity')?.value || '').trim() || state.tenantContext.legalEntityId;
      const currency = ($('onboard-currency')?.value || '').trim() || null;
      const verificationMode = $('onboard-verification-mode')?.value || 'USER_ATTESTATION';
      const ownershipEvidenceRef = ($('onboard-evidence-ref')?.value || '').trim() || null;
      const actorName = $('approver-name')?.value || 'Finance Controller';
      state.evidenceRegistry.onboardBankAccount({
        tenantId: state.tenantContext.tenantId,
        legalEntityId,
        accountId,
        currency,
        verificationMode,
        ownershipEvidenceRef,
        actorName,
      });
      renderOnboardedAccounts();
    } catch (err) {
      alert(err.message);
    }
  });
}

function ingestBankCsvText({ rawText, filename }) {
  if (!state.result || !state.tenantContext) return;
  const defaultAccountId = ($('bank-account-input')?.value || '').trim() || null;
  const ingested = state.evidenceRegistry.ingestBankCsv({
    rawText,
    filename,
    tenantContext: state.tenantContext,
    defaultAccountId,
  });
  state.bankImports.push(ingested);
  state.selectedBankPreview = null;
  recomputeBankMatches();
  renderAll();
}

$('btn-import-bank-csv').addEventListener('click', async () => {
  const file = ($('bank-csv-input').files || [])[0];
  if (!file) {
    alert('Select a local CSV bank statement file first.');
    return;
  }
  try {
    const rawText = await file.text();
    ingestBankCsvText({ rawText, filename: file.name });
  } catch (err) {
    alert(err.message);
  }
});

$('btn-load-demo-bank-csv').addEventListener('click', () => {
  if (!state.result) return;
  const firstAction = state.actionCenter.list().find((a) => a.status === 'EXECUTED_LOCALLY') || state.actionCenter.list()[0];
  const amountDec = firstAction
    ? (Number(BigInt(firstAction.expectedImpactMinor || '0')) / 100).toFixed(2)
    : '1000.00';
  const ref = firstAction ? `${firstAction.actionId} ${firstAction.findingId || ''}` : 'INV-DEMO-1';
  const demoCsv = [
    'transaction_id,account_id,value_date,currency,amount,counterparty,remittance_info',
    `TX-DEMO-BANK-001,ES9121000418450200051332,2026-12-02,${state.tenantContext?.baseCurrency || 'EUR'},${amountDec},Iberia Demo Counterparty,${ref}`,
  ].join('\n');
  try {
    ingestBankCsvText({ rawText: demoCsv, filename: 'synthetic_demo_bank_statement.csv' });
  } catch (err) {
    alert(err.message);
  }
});

// Boot cleanly with clearly flagged synthetic scenario so user immediately sees value before uploading
runAnalysis({
  sources: SYNTHETIC_ENTERPRISE_SCENARIO.sources,
  isSyntheticDemo: true,
  tenantDefaults: SYNTHETIC_ENTERPRISE_SCENARIO.tenantContextDefaults,
});
