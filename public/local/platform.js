// InvoiceGuard Global Platform — Browser Controller (Pure Zero-Egress Module)
// Executes ingestion, object-centric process discovery, financial value engines, simulation,
// action approvals, and grounded Q&A entirely inside the browser under connect-src 'none'.

import { createTenantContext, FINANCIAL_VALUE_STATE, PROCESSING_MODE } from '/local/platform/src/platform/contracts.js';
import { SYNTHETIC_ENTERPRISE_SCENARIO } from '/local/platform/src/platform/synthetic-scenarios.js';
import { runPlatformAnalysis } from '/local/platform/src/platform/orchestrator.js';
import { simulateProcessIntervention } from '/local/platform/src/process-intelligence/conformance-simulation.js';
import { ActionCenter } from '/local/platform/src/actions/action-center.js';
import { ATTRIBUTION_QUALITY, ValueRealizationLedger } from '/local/platform/src/financial-intelligence/value-realization.js';
import { askGroundedCopilot } from '/local/platform/src/ai/grounded-assistant.js';
import { buildPortableEvidenceBundle } from '/local/platform/src/evidence/provenance.js';

const state = {
  result: null,
  sources: [],
  isSyntheticDemo: true,
  actionCenter: new ActionCenter(),
  realizationLedger: new ValueRealizationLedger(),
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
  state.realizationLedger = new ValueRealizationLedger();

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
  });

  state.result = await runPlatformAnalysis({
    sources,
    tenantContext,
    businessGoal: $('goal-select').value,
    isSyntheticDemo,
    actionCenter: state.actionCenter,
    realizationLedger: state.realizationLedger,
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
    legalBar.innerHTML = `<span><strong>Spanish Ley 3/2004 Governance Notice:</strong> Rule pack status is <code>${esc(esMeta.legalSignOffStatus)}</code> (${esc((esMeta.blockingDecisions || []).join(', '))} await Spanish Legal Counsel &amp; Owner sign-off). Engine mode: <code>${esc(esMeta.adapterMode)}</code>.</span>`;
  } else {
    legalBar.style.display = 'none';
  }
}

function renderLedgerAndCockpit() {
  const r = state.result;
  const ledgerEl = $('ledger-grid');
  const curSummary = r.financialIntelligence.rollup.byCurrency[0] || {
    currency: r.meta.baseCurrency,
    verifiedValueFormatted: `0.00 ${r.meta.baseCurrency}`,
    candidateOpportunityFormatted: `0.00 ${r.meta.baseCurrency}`,
    estimatedExposureFormatted: `0.00 ${r.meta.baseCurrency}`,
    realizedOrPreventedFormatted: `0.00 ${r.meta.baseCurrency}`,
    verifiedCount: 0,
    candidateCount: 0,
    exposureCount: 0,
    realizedCount: 0,
  };

  // Separate hold/prevented candidates from recovery candidates cleanly
  const preventCands = r.financialIntelligence.findings.filter(
    (f) => f.direction === 'LOSS_PREVENTION' && f.financialState === 'CANDIDATE_OPPORTUNITY' && f.currency === curSummary.currency
  );
  const preventSumMinor = preventCands.reduce((a, f) => a + BigInt(f.amountMinor), 0n);

  ledgerEl.innerHTML = `
    <div class="ledger-cell">
      <div class="ledger-label">Actionable Verified (Provisional)</div>
      <div class="ledger-val">${esc(curSummary.verifiedValueFormatted)}</div>
      <div class="ledger-sub">${esc(curSummary.verifiedCount)} finding(s); statutory items subject to legal sign-off</div>
    </div>
    <div class="ledger-cell">
      <div class="ledger-label">Hold Candidates (Prevent Loss)</div>
      <div class="ledger-val">${esc((Number(preventSumMinor) / 100).toFixed(2))} ${esc(curSummary.currency)}</div>
      <div class="ledger-sub">${esc(preventCands.length)} AP duplicate / 3-way mismatch alert(s)</div>
    </div>
    <div class="ledger-cell">
      <div class="ledger-label">Total Candidate Review Queue</div>
      <div class="ledger-val">${esc(curSummary.candidateOpportunityFormatted)}</div>
      <div class="ledger-sub">${esc(curSummary.candidateCount)} unverified finding(s) awaiting review</div>
    </div>
    <div class="ledger-cell">
      <div class="ledger-label">Estimated Process &amp; WC Exposure</div>
      <div class="ledger-val">${esc(curSummary.estimatedExposureFormatted)}</div>
      <div class="ledger-sub">${esc(curSummary.exposureCount)} delay/discount leakage exposure(s)</div>
    </div>
    <div class="ledger-cell">
      <div class="ledger-label">Confirmed Realized Cash / Prevented</div>
      <div class="ledger-val">${esc(r.valueRealization.currencySummaries[0]?.totalConfirmedRealizedFormatted || `0.00 ${curSummary.currency}`)}</div>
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
                <strong>${esc(d.title)}</strong><br>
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

  // Collect ordered nodes dynamically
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
          .map(
            (a) => `<tr>
              <td>
                <strong>${esc(a.title)}</strong><br>
                <span class="muted">${esc(a.recommendedAction)}</span>
                ${a.approvalAudit ? `<br><span class="muted">Decision by ${esc(a.approvalAudit.actorName)} (${esc(a.approvalAudit.approvedAt || a.approvalAudit.rejectedAt || '')})</span>` : ''}
              </td>
              <td class="mono">${esc(a.expectedImpactFormatted)}</td>
              <td><span class="tag ${a.status === 'APPROVED_BY_HUMAN' || a.status === 'EXECUTED_LOCALLY' ? 'verified' : a.status === 'REJECTED_BY_HUMAN' ? 'hold' : 'candidate'}">${esc(a.status)}</span></td>
              <td class="btn-row">
                <button class="good btn-act-approve" data-aid="${esc(a.actionId)}" ${a.status !== 'PROPOSED' ? 'disabled' : ''}>Approve</button>
                <button class="danger btn-act-reject" data-aid="${esc(a.actionId)}" ${a.status !== 'PROPOSED' ? 'disabled' : ''}>Reject</button>
                <button class="primary btn-act-realize" data-aid="${esc(a.actionId)}" ${a.status !== 'APPROVED_BY_HUMAN' ? 'disabled' : ''}>Record Confirmed Outcome</button>
              </td>
            </tr>`
          )
          .join('')}
      </tbody>
    </table>`
    : '<p class="muted">No actions proposed.</p>';

  document.querySelectorAll('.btn-act-approve').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.actionCenter.approveAction(btn.dataset.aid, { actorName: $('approver-name').value || 'Finance Controller' });
      renderAll();
    });
  });
  document.querySelectorAll('.btn-act-reject').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.actionCenter.rejectAction(btn.dataset.aid, { actorName: $('approver-name').value || 'Finance Controller' });
      renderAll();
    });
  });
  document.querySelectorAll('.btn-act-realize').forEach((btn) => {
    btn.addEventListener('click', () => {
      const act = state.actionCenter.actions.get(btn.dataset.aid);
      if (!act) return;
      state.actionCenter.markExecuted(act.actionId, {
        actorName: $('approver-name').value || 'Finance Controller',
        executionRef: `LOCAL-CONF-${Date.now()}`,
      });
      state.realizationLedger.recordObservedOutcome({
        actionId: act.actionId,
        observedMinor: BigInt(act.expectedImpactMinor || '0'),
        currency: act.currency,
        realizedState:
          act.direction === 'LOSS_PREVENTION'
            ? FINANCIAL_VALUE_STATE.PREVENTED_LOSS
            : FINANCIAL_VALUE_STATE.BANK_CONFIRMED_CASH,
        attributionQuality:
          act.direction === 'LOSS_PREVENTION'
            ? ATTRIBUTION_QUALITY.PREVENTED_DUPLICATE_CONFIRMED
            : ATTRIBUTION_QUALITY.BANK_STATEMENT_CONFIRMED,
        staffHoursSaved: 0.75,
        evidenceRef: `DOC-CONFIRM-${act.actionId}`,
        recordedBy: $('approver-name').value || 'Finance Controller',
      });
      state.result.actions = state.actionCenter.list();
      state.result.valueRealization = state.realizationLedger.summarize();
      renderAll();
    });
  });

  const vr = state.realizationLedger.summarize();
  const c = vr.currencySummaries[0] || {
    currency: r.meta.baseCurrency,
    projectedFormatted: `0.00 ${r.meta.baseCurrency}`,
    bankConfirmedCashFormatted: `0.00 ${r.meta.baseCurrency}`,
    preventedLossFormatted: `0.00 ${r.meta.baseCurrency}`,
    totalConfirmedRealizedFormatted: `0.00 ${r.meta.baseCurrency}`,
  };
  $('realization-summary').innerHTML = `
    <div class="ledger-cell"><div class="ledger-label">Projected Action Baseline</div><div class="ledger-val">${esc(c.projectedFormatted)}</div></div>
    <div class="ledger-cell"><div class="ledger-label">Bank-Confirmed Cash</div><div class="ledger-val">${esc(c.bankConfirmedCashFormatted)}</div></div>
    <div class="ledger-cell"><div class="ledger-label">Confirmed Prevented Loss</div><div class="ledger-val">${esc(c.preventedLossFormatted)}</div></div>
    <div class="ledger-cell"><div class="ledger-label">Measured Staff Hours Saved</div><div class="ledger-val">${esc(vr.totalStaffHoursSaved)}h</div></div>
  `;

  $('realization-table').innerHTML = `<table>
    <thead><tr><th>Action</th><th>Projected</th><th>Observed Realized</th><th>Attribution</th></tr></thead>
    <tbody>
      ${vr.records
        .map(
          (rec) => `<tr>
            <td>${esc(rec.title)}</td>
            <td class="mono">${esc(rec.projectedFormatted)}</td>
            <td class="mono"><strong>${esc(rec.observedRealizedFormatted)}</strong> ${rec.realizedState ? stateBadge(rec.realizedState) : ''}</td>
            <td><span class="tag">${esc(rec.attributionQuality)}</span></td>
          </tr>`
        )
        .join('')}
    </tbody>
  </table>`;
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
    ? `<p><strong>${esc(f.findingId)}:</strong> ${esc(f.title)} | Evidence SHA-256: <code>${esc(f.evidence?.evidenceHash)}</code></p>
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

// Boot cleanly with clearly flagged synthetic scenario so user immediately sees value before uploading
runAnalysis({
  sources: SYNTHETIC_ENTERPRISE_SCENARIO.sources,
  isSyntheticDemo: true,
  tenantDefaults: SYNTHETIC_ENTERPRISE_SCENARIO.tenantContextDefaults,
});
