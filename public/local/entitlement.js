import {
  ES_RULE_PACK,
  validateRulePack,
  evaluateDatasetEntitlements,
  aggregateOfficePortfolio,
  buildClaimDossierPackage,
  parseAndMapEntitlementCsv,
  formatCentsToEur,
  SAMPLE_INVOICES_CSV,
  SAMPLE_PAYMENTS_CSV,
} from '/local/entitlement-engine.js';

const $ = (s) => document.querySelector(s);
const el = (tag, props = {}, ...kids) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null) continue;
    if (k === 'class') node.className = v;
    else if (k === 'hidden') node.hidden = Boolean(v);
    else node.setAttribute(k, String(v));
  }
  for (const x of kids.flat()) {
    if (x !== null && x !== undefined) {
      node.append(x.nodeType ? x : document.createTextNode(String(x)));
    }
  }
  return node;
};

// Network counter: browser resource log minus initial page assets.
const baseline = new Set(performance.getEntriesByType('resource').map((r) => r.name));
$('#loaded').textContent = 'Assets loaded at start: ' + [...baseline].map((u) => new URL(u).pathname).join(', ');
const tickNet = () => {
  const n = performance.getEntriesByType('resource').filter((r) => !baseline.has(r.name) && !r.name.startsWith('blob:') && !r.name.startsWith('data:')).length;
  $('#netcount').textContent = String(n);
  window.__netAfterLoad = n;
};
try {
  new PerformanceObserver(tickNet).observe({ type: 'resource', buffered: false });
} catch {
  // Fallback timer below refreshes the counter periodically.
}
setInterval(tickNet, 800);
tickNet();

let currentInvoicesText = '';
let currentPaymentsText = '';
let currentAdjustmentsText = '';
let currentInvoicesName = 'UPLOADED_INVOICES.csv';
let lastRunState = null;

function setStatus(msg, isError = false) {
  const p = $('#status-msg');
  p.textContent = msg;
  p.className = isError ? 'small err' : 'small mut';
}

function readUploadedFile(inputEl, setter, label) {
  inputEl.addEventListener('change', async () => {
    const f = inputEl.files?.[0];
    if (!f) {
      setter('', '');
      return;
    }
    const text = await f.text();
    setter(text, f.name);
    setStatus(`Loaded local file (${label}): ${f.name} (${f.size} bytes).`);
    tickNet();
  });
}

readUploadedFile($('#invoices-file'), (t, n) => {
  currentInvoicesText = t;
  currentInvoicesName = n || 'UPLOADED_INVOICES.csv';
}, 'Invoices');
readUploadedFile($('#payments-file'), (t) => { currentPaymentsText = t; }, 'Payments');
readUploadedFile($('#adjustments-file'), (t) => { currentAdjustmentsText = t; }, 'Adjustments');

$('#load-sample-btn').addEventListener('click', () => {
  currentInvoicesText = SAMPLE_INVOICES_CSV;
  currentPaymentsText = SAMPLE_PAYMENTS_CSV;
  currentAdjustmentsText = '';
  currentInvoicesName = 'SYNTHETIC_DEMO_INVOICES.csv';
  setStatus('Loaded SYNTHETIC demo CSVs (fictitious companies and amounts only). Check consent box and click Evaluate.');
  tickNet();
});

function kpiCard(label, value, badgeText = null, badgeClass = 'badge') {
  const children = [el('span', { class: 'lbl' }, label), el('span', { class: 'val' }, value)];
  if (badgeText) children.push(el('span', { class: badgeClass }, badgeText));
  return el('div', { class: 'kpi' }, ...children);
}

function renderTimingPanel(offSummary) {
  const panel = $('#timing-panel');
  const t = offSummary?.measured_time_savings;
  if (!t) {
    panel.hidden = true;
    return;
  }
  panel.hidden = false;
  panel.replaceChildren(
    el('h2', {}, '3. Operational Time-to-Value Measurement (All 6 Stages Separated)'),
    el('p', { class: 'small mut' }, `Target classification: ${t.target_classification} (reference ceiling: ${t.target_threshold_ms} ms / 4 min target — measured, never pre-promised).`),
    el('div', { class: 'kgrid' },
      kpiCard('File preparation (user input)', `${t.file_preparation_ms ?? 0} ms`),
      kpiCard('File selection & load', `${t.file_selection_load_ms ?? 0} ms`),
      kpiCard('Data mapping & parse', `${t.data_mapping_ms ?? 0} ms`),
      kpiCard('Engine calculation', `${t.engine_processing_ms ?? 0} ms`),
      kpiCard('Human review elapsed', `${t.human_review_ms ?? 0} ms`),
      kpiCard('Claim dossier assembly', `${t.claim_dossier_prep_ms ?? 0} ms`),
      kpiCard('End-to-end review-ready total', `${t.END_TO_END_TIME_TO_REVIEW_READY_ENTITLEMENT_MS ?? t.engine_processing_ms ?? 0} ms`, 'E2E Metric', 'badge b-info')
    )
  );
}

function renderIntakePanel(intake) {
  const sec = $('#intake-summary');
  sec.hidden = false;
  const invCols = Object.keys(intake.invoices_detected_columns || {}).join(', ') || 'none';
  const payCols = Object.keys(intake.payments_detected_columns || {}).join(', ') || 'none';
  sec.replaceChildren(
    el('h2', {}, '2. Intake Provenance, Mapping & Input Hygiene'),
    el('div', { class: 'kgrid' },
      kpiCard('Input SHA-256', intake.input_sha256.slice(0, 20) + '...'),
      kpiCard('Formula payloads neutralized', String(intake.formula_injection_neutralized_count)),
      kpiCard('CSV parse warnings', String(intake.csv_parse_errors.length))
    ),
    el('p', { class: 'small mono', style: 'margin-top:8px' }, `Detected invoice columns: ${invCols}`),
    el('p', { class: 'small mono' }, `Detected payment columns: ${payCols}`)
  );
}

function renderOfficeSummary(agg) {
  const sec = $('#office-summary');
  sec.hidden = false;
  const kids = [
    el('h2', {}, '4. Accounting-Office Portfolio Aggregation & 10 Separated Financial Metrics'),
    el('p', { class: 'small mut' }, 'Cross-office mixing is disabled. Potential, verified, submitted, bank-recovered cash, non-cash settlement, and convention deltas are strictly separated.'),
  ];
  for (const o of agg.offices) {
    const thresholdNote = o.threshold_500_eur_evaluated
      ? (o.threshold_500_eur_met ? 'MET (>= EUR 500.00 / 12m)' : 'NOT MET (< EUR 500.00 / 12m)')
      : `NOT EVALUATED (<12m window: ${o.observation_window.days}d). Annualized Est: EUR ${formatCentsToEur(o.annualized_estimate_cents)} [${o.annualized_estimate_label}]`;

    const clientRows = o.clients.map((c) => el('tr', {},
      el('td', {}, c.end_client_id),
      el('td', {}, String(c.invoice_count)),
      el('td', {}, `EUR ${formatCentsToEur(c.verified_interest_cents)}`),
      el('td', {}, `EUR ${formatCentsToEur(c.verified_fixed_compensation_cents)}`),
      el('td', {}, `EUR ${formatCentsToEur(c.verified_entitlement_cents)}`),
      el('td', {}, `EUR ${formatCentsToEur(c.potential_entitlement_cents)}`),
      el('td', {}, `EUR ${formatCentsToEur(c.bank_confirmed_recovered_cash_cents)}`)
    ));

    kids.push(
      el('div', { class: 'card', style: 'margin:10px 0;background:#fcfdfe' },
        el('h3', { style: 'margin:0 0 8px' }, `Office: ${o.office_id} `,
          el('span', { class: o.reconciliation_ok ? 'badge b-ok' : 'badge b-bad' }, o.reconciliation_ok ? 'Client Reconciliation OK' : 'Reconciliation Mismatch')
        ),
        el('div', { class: 'kgrid' },
          kpiCard('Verified Entitlement (EUR)', formatCentsToEur(o.verified_entitlement_cents),
            `Int ${formatCentsToEur(o.verified_interest_cents)} + Fixed ${formatCentsToEur(o.verified_fixed_compensation_cents)}`, 'badge b-ok'),
          kpiCard('Potential Entitlement (EUR)', formatCentsToEur(o.potential_entitlement_cents), 'Needs Evidence / Review', 'badge b-warn'),
          kpiCard('Convention Delta (EUR)', formatCentsToEur(o.convention_dependent_delta_cents), 'DEC-* Sensitivity'),
          kpiCard('Submitted Claim (EUR)', formatCentsToEur(o.submitted_claim_cents)),
          kpiCard('Acknowledged Debt (EUR)', formatCentsToEur(o.acknowledged_debt_cents)),
          kpiCard('Bank Cash Recovered (EUR)', formatCentsToEur(o.bank_confirmed_recovered_cash_cents), 'Bank Evidence Only'),
          kpiCard('Non-Cash Settlement (EUR)', formatCentsToEur(o.non_cash_settlement_cents), 'Credit Note / Offset'),
          kpiCard('Waived / Disputed (EUR)', `${formatCentsToEur(o.waived_for_relationship_cents)} / ${formatCentsToEur(o.disputed_rejected_cents)}`)
        ),
        el('p', { class: 'small', style: 'margin-top:10px' },
          el('b', {}, 'EUR 500 Annual Office Threshold: '), thresholdNote,
          ` | Unique invoices: ${o.counts.total_unique_invoices} (Verified: ${o.counts.verified}, Potential/Review: ${o.counts.potential_review_or_insufficient}, Out of Scope: ${o.counts.out_of_scope}, Blocked: ${o.counts.blocked}, Timely: ${o.counts.timely_or_not_due})`
        ),
        el('div', { class: 'scrollx' },
          el('table', {},
            el('thead', {}, el('tr', {},
              el('th', {}, 'End-Client ID'), el('th', {}, 'Invoices'), el('th', {}, 'Verified Interest'),
              el('th', {}, 'Verified EUR 40 Fixed'), el('th', {}, 'Verified Total'), el('th', {}, 'Potential Total'), el('th', {}, 'Bank Cash Recovered')
            )),
            el('tbody', {}, ...clientRows)
          )
        )
      )
    );
  }
  sec.replaceChildren(...kids);
}

function badgeForResult(r) {
  const st = r.classification.financial_state;
  const op = r.classification.operational_status;
  if (st === 'VERIFIED') return el('span', { class: 'badge b-ok' }, `VERIFIED / ${op}`);
  if (st === 'POTENTIAL') return el('span', { class: 'badge b-warn' }, `POTENTIAL / ${op}`);
  return el('span', { class: 'badge b-bad' }, `NONE / ${op}`);
}

function renderResultsTable(engineOutput) {
  const sec = $('#results-section');
  const wrap = $('#results-table');
  sec.hidden = false;
  const rows = engineOutput.invoice_results.map((r) => {
    const mv = r.monetary_values;
    const rateRefs = [...new Set(r.interest_periods.map((p) => `${p.annual_rate_pct}% (${p.rate_publication_ref})`))].join(', ') || '-';
    const adv = r.limitation_notice ? 'GT_1095D_ADVISORY' : 'NONE';
    return el('tr', {},
      el('td', { class: 'mono' }, `${r.invoice_id} (${r.invoice_number})`),
      el('td', {}, r.end_client_id),
      el('td', {}, badgeForResult(r)),
      el('td', { class: 'mono' }, `${r.due_date.date || '-'} [${r.due_date.source}]`),
      el('td', {}, `EUR ${formatCentsToEur(mv.total_verified_entitlement_cents)}`),
      el('td', {}, `EUR ${formatCentsToEur(mv.total_potential_entitlement_cents)}`),
      el('td', { class: 'mono' }, `${mv.exact_total_eur_6dp} (${mv.exact_total_fraction})`),
      el('td', { class: 'small' }, rateRefs),
      el('td', { class: 'small' }, adv),
      el('td', { class: 'mono' }, r.reason_codes.join(', ')),
      el('td', { class: 'mono' }, r.evidence_record.calculation_hash.slice(0, 14) + '...')
    );
  });
  wrap.replaceChildren(
    el('table', {},
      el('thead', {}, el('tr', {},
        el('th', {}, 'Invoice'), el('th', {}, 'Client'), el('th', {}, 'Classification'),
        el('th', {}, 'Due Date & Source'), el('th', {}, 'Verified Total'), el('th', {}, 'Potential Total'),
        el('th', {}, 'Exact Interest (6dp / frac)'), el('th', {}, 'BOE Rate'), el('th', {}, 'Limitation'),
        el('th', {}, 'Reason Codes'), el('th', {}, 'Calc SHA-256')
      )),
      el('tbody', {}, ...rows)
    )
  );
}

function syncDossierButton() {
  const canExport = Boolean(lastRunState?.consentGranted && $('#human-review-check').checked && lastRunState?.agg?.offices?.length > 0);
  $('#build-dossier-btn').disabled = !canExport;
}

$('#human-review-check').addEventListener('change', syncDossierButton);

$('#run-btn').addEventListener('click', () => {
  const packCheck = validateRulePack(ES_RULE_PACK);
  if (!packCheck.ok) {
    setStatus(`Rule Pack validation failed: ${packCheck.error}`, true);
    return;
  }
  if (!currentInvoicesText || !currentInvoicesText.trim()) {
    setStatus('Select an Invoices CSV/TSV or click Load Synthetic Demo CSVs first.', true);
    return;
  }
  const consentGranted = $('#consent-check').checked;
  const officeId = $('#office-id').value.trim() || 'OFF-LOCAL-01';
  const cutoffDate = $('#cutoff-date').value || '2026-11-30';
  const obsStart = $('#obs-start').value || '2026-01-01';
  const obsEnd = $('#obs-end').value || '2026-12-31';
  const complete12m = $('#complete-12m').checked;
  const decimalProfile = $('#decimal-profile').value;
  const prepMs = Math.max(0, Number($('#file-prep-sec').value || 0)) * 1000;

  const intakeRes = parseAndMapEntitlementCsv({
    invoicesCsvText: currentInvoicesText,
    paymentsCsvText: currentPaymentsText,
    adjustmentsCsvText: currentAdjustmentsText,
    options: {
      consent_granted: consentGranted,
      office_id: officeId,
      calculation_cutoff_date: cutoffDate,
      observation_window: { start: obsStart, end: obsEnd, complete_12m: complete12m },
      complete_12m: complete12m,
      decimalProfile,
      invoicesSourceName: currentInvoicesName,
    },
  });

  const engineOut = evaluateDatasetEntitlements(intakeRes.dataset, ES_RULE_PACK);
  const timingBase = {
    file_preparation_ms: prepMs,
    file_selection_load_ms: intakeRes.intake_telemetry.file_selection_load_ms,
    data_mapping_ms: intakeRes.intake_telemetry.data_mapping_ms,
    engine_processing_ms: engineOut.engine_processing_ms,
    human_review_ms: 0,
    claim_dossier_prep_ms: 0,
  };
  const agg = aggregateOfficePortfolio(engineOut, {
    observation_window: intakeRes.dataset.observation_window,
    timing_breakdown: timingBase,
  });

  renderIntakePanel(intakeRes.intake_telemetry);
  renderTimingPanel(agg.offices[0]);
  renderOfficeSummary(agg);
  renderResultsTable(engineOut);

  $('#dossier-panel').hidden = false;
  $('#dossier-output').replaceChildren();
  $('#human-review-check').checked = false;

  lastRunState = {
    consentGranted,
    officeId,
    intakeTelemetry: intakeRes.intake_telemetry,
    engineOut,
    agg,
    timingBase,
    renderedAtMs: Date.now(),
  };
  syncDossierButton();

  if (!consentGranted) {
    setStatus('Calculation blocked: explicit local processing consent checkbox is unchecked (CALCULATION_BLOCKED).', true);
  } else {
    setStatus(`Evaluated ${engineOut.invoice_results.length} unique invoices (${engineOut.dedup_stats.duplicates_collapsed} duplicates collapsed) in ${engineOut.engine_processing_ms} ms with 0 network requests.`);
  }
  tickNet();
});

$('#build-dossier-btn').addEventListener('click', () => {
  if (!lastRunState || !lastRunState.consentGranted || !$('#human-review-check').checked) {
    setStatus('Human review confirmation checkbox is required before Claim Dossier export.', true);
    return;
  }
  const humanReviewMs = Math.max(1, Date.now() - lastRunState.renderedAtMs);
  const pkg = buildClaimDossierPackage({
    engineOutput: lastRunState.engineOut,
    officeAggregation: lastRunState.agg,
    options: { humanReviewConfirmed: true, office_id: lastRunState.officeId },
  });
  const fullTiming = {
    ...lastRunState.timingBase,
    human_review_ms: humanReviewMs,
    claim_dossier_prep_ms: pkg.claim_dossier_prep_ms,
  };
  const updatedAgg = aggregateOfficePortfolio(lastRunState.engineOut, {
    observation_window: lastRunState.agg.offices[0]?.observation_window,
    timing_breakdown: fullTiming,
  });
  renderTimingPanel(updatedAgg.offices[0]);

  const zipUrl = URL.createObjectURL(new Blob([pkg.zip_bytes], { type: 'application/zip' }));
  const pdfUrl = URL.createObjectURL(new Blob([pkg.pdf_bytes], { type: 'application/pdf' }));
  const pdfHeader = new TextDecoder().decode(pkg.pdf_bytes.slice(0, 5));

  window.__lastDossier = {
    manifest_sha256: pkg.manifest_sha256,
    zip_length: pkg.zip_bytes.length,
    pdf_header: pdfHeader,
    zip_bytes: pkg.zip_bytes,
    pdf_bytes: pkg.pdf_bytes,
  };

  $('#dossier-output').replaceChildren(
    el('p', { class: 'small' },
      el('span', { class: 'badge b-ok' }, 'Claim Dossier Ready Locally'),
      ' ',
      el('span', { class: 'mono' }, `Manifest SHA-256: ${pkg.manifest_sha256} | ZIP: ${pkg.zip_bytes.length} bytes | PDF header: ${pdfHeader}`)
    ),
    el('div', { style: 'margin-top:8px' },
      el('a', { id: 'download-zip', class: 'dl', href: zipUrl, download: `claim-dossier-${pkg.office_id}.zip` }, 'Download Claim Dossier ZIP'),
      el('a', { id: 'download-pdf', class: 'dl', href: pdfUrl, download: `claim-dossier-${pkg.office_id}.pdf` }, 'Download Dossier PDF')
    )
  );
  setStatus(`Claim Dossier generated locally (${pkg.zip_bytes.length} bytes ZIP) with zero network egress.`);
  tickNet();
});
