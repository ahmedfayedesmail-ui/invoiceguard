// public/platform/truth/app.js
// Financial truth screen logic. No inline script.
// Loaded as type="module" from truth/index.html.
 
import { LOCALES, t, dir } from './i18n.js';
 
const urlLang = new URLSearchParams(location.search).get('lang');
if (urlLang && urlLang in LOCALES) document.documentElement.lang = urlLang;
let LOCALE = document.documentElement.lang in LOCALES ? document.documentElement.lang : 'en';

const $ = (id) => document.getElementById(id);
const show = (el, visible) => { if (el) el.hidden = !visible; };
const setText = (el, text) => { if (el) el.textContent = text; };

function applyLocale(lang) {
  LOCALE = lang in LOCALES ? lang : 'en';
  document.documentElement.dir = dir(LOCALE);
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    const v = t(LOCALE, key);
    if (v) el.textContent = v;
  });
}
applyLocale(LOCALE);
new MutationObserver(() => {
  if (document.documentElement.lang !== LOCALE) applyLocale(document.documentElement.lang);
}).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });

let currentRun = null;
 
async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Request failed' }));
    throw new Error(err.error ?? 'Request failed');
  }
  return res.json();
}
 
async function runAnalysis() {
  const btn = $('run-btn');
  const statusEl = $('run-status');
  const docsText = $('docs-input')?.value?.trim() ?? '';
  if (!docsText) { setText(statusEl, 'Paste document JSON first.'); return; }
  let documents;
  try { documents = JSON.parse(docsText); } catch { setText(statusEl, 'Document input is not valid JSON.'); return; }
  btn.disabled = true;
  setText(statusEl, '…');
  try {
    const result = await api('POST', '/api/platform/truth/analyze', { documents, locale: LOCALE, includeDetail: false });
    currentRun = result;
    renderRun(result);
    setText(statusEl, '');
  } catch (err) {
    setText(statusEl, err.message);
  } finally {
    btn.disabled = false;
  }
}
 
function renderRun(run) {
  renderSummary(run);
  renderFindings(run.findings ?? []);
  renderProcess(run.process);
  renderTrust(run.trust);
  renderCurrencyGate(run.currencyTrust);
}
 
function renderSummary(run) {
  const el = $('summary-panel');
  if (!el) return;
  const s = run.findingSummary;
  const rec = run.reconciliation;
  el.innerHTML = `
    <div class="summary-row"><span class="label">${t(LOCALE, 'detectedExposure')}</span>
      <span class="value">${formatAmounts(s.detectedExposure)}</span></div>
    <div class="summary-row"><span class="label">${t(LOCALE, 'confirmedDiscrepancy')}</span>
      <span class="value">${formatAmounts(s.confirmedDiscrepancy)}</span></div>
    <div class="summary-row"><span class="label">${t(LOCALE, 'estimatedSaving')}</span>
      <span class="value est">${formatAmounts(s.estimatedSaving)}</span></div>
    <div class="summary-row"><span class="label">${t(LOCALE, 'realizedRecovery')}</span>
      <span class="value rec">${formatAmounts(s.realizedRecovery)}</span></div>
    <div class="summary-row"><span class="label">${t(LOCALE, 'reconciled')}</span>
      <span class="value status-${rec?.status ?? 'empty'}">${t(LOCALE, rec?.status === 'RECONCILED' ? 'reconciled' : rec?.status === 'EMPTY' ? 'empty' : 'differenceFound')}</span></div>
    <p class="statement muted">${s.statement}</p>
  `;
}
 
function formatAmounts(list) {
  if (!list || !list.length) return '—';
  return list.map((a) => {
    const dec = formatMinor(BigInt(a.minor), a.currency);
    return dec + '\u202F' + a.currency;
  }).join(', ');
}
 
function formatMinor(minor, currency) {
  const exponents = { JPY: 0, KWD: 3, BHD: 3, OMR: 3, JOD: 3, TND: 3, LYD: 3, IQD: 3, CLF: 4 };
  const exp = exponents[currency] ?? 2;
  const neg = minor < 0n;
  const digits = (neg ? -minor : minor).toString().padStart(exp + 1, '0');
  const cut = digits.length - exp;
  const text = exp ? digits.slice(0, cut) + '.' + digits.slice(cut) : digits;
  return (neg ? '-' : '') + text;
}
 
function renderFindings(findings) {
  const container = $('findings-list');
  if (!container) return;
  if (!findings.length) { container.innerHTML = '<p class="muted">' + t(LOCALE, 'noFindings') + '</p>'; return; }
  container.innerHTML = findings.map((f, i) => `
    <details class="finding finding-${f.severity} finding-${f.financialClass}" data-idx="${i}">
      <summary>
        <span class="badge severity-${f.severity}">${t(LOCALE, 'severities')[f.severity] ?? f.severity}</span>
        <span class="badge class-${f.financialClass}">${t(LOCALE, 'classes')[f.financialClass] ?? f.financialClass}</span>
        <span class="finding-title">${escHtml(f.title)}</span>
        <span class="badge value-class">${t(LOCALE, 'valueClasses')[f.valueClass] ?? f.valueClass}</span>
        ${f.amount ? '<span class="finding-amount">' + escHtml(f.amount.decimal + '\u202F' + f.amount.currency) + '</span>' : ''}
      </summary>
      <div class="finding-body">
        <div class="finding-action"><strong>${t(LOCALE, 'action')}:</strong> ${escHtml(f.action)}</div>
        <div class="finding-calc"><strong>${t(LOCALE, 'evidence')}:</strong> ${escHtml(f.calculation)}</div>
        ${f.limits?.length ? '<ul class="limits">' + f.limits.map((l) => '<li>' + escHtml(l) + '</li>').join('') + '</ul>' : ''}
        ${f.evidence?.length ? '<div class="evidence-rows">' + f.evidence.map((e) => '<div class="evidence-row"><span class="src">' + escHtml(e.sourceRef) + (e.line !== null ? ' :' + e.line : '') + '</span> <span class="excerpt">' + escHtml(e.excerpt) + '</span></div>').join('') + '</div>' : ''}
        ${f.financialClass !== 'realized_recovery' && f.financialClass !== 'informational' ? renderRecoveryForm(f) : ''}
      </div>
    </details>
  `).join('');
 
  container.querySelectorAll('.recovery-form').forEach((form) => {
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const data = Object.fromEntries(new FormData(form));
      const statusEl = form.querySelector('.recovery-status');
      try {
        await api('POST', '/api/platform/truth/verify', {
          findingId: data.findingId, runId: data.runId,
          measuredAmountDecimal: data.amount, measuredAmountCurrency: data.currency,
          measuredAt: data.date, method: data.method
        });
        setText(statusEl, 'Recovery recorded.');
        form.reset();
      } catch (err) { setText(statusEl, err.message); }
    });
  });
}
 
function renderRecoveryForm(f) {
  if (!currentRun) return '';
  return `<form class="recovery-form">
    <input type="hidden" name="findingId" value="${escAttr(f.id)}">
    <input type="hidden" name="runId" value="${escAttr(currentRun.runId)}">
    <fieldset>
      <legend>${t(LOCALE, 'recordRecovery')}</legend>
      <label>${t(LOCALE, 'recoveryAmount')}<input name="amount" type="text" placeholder="0.00"></label>
      <label>${t(LOCALE, 'recoveryAmount')}<input name="currency" type="text" maxlength="3" placeholder="${f.amount?.currency ?? 'EUR'}"></label>
      <label>${t(LOCALE, 'recoveryDate')}<input name="date" type="date"></label>
      <label>${t(LOCALE, 'recoveryMethod')}<input name="method" type="text"></label>
      <button type="submit">${t(LOCALE, 'recoverySubmit')}</button>
      <span class="recovery-status" aria-live="polite"></span>
    </fieldset>
  </form>`;
}
 
function renderProcess(proc) {
  const el = $('process-panel');
  if (!el || !proc) return;
  el.innerHTML = `<p class="status-${proc.status?.toLowerCase()}">${escHtml(proc.status ?? '')}</p>
    ${proc.safeguards?.map((s) => '<p class="muted">' + escHtml(s) + '</p>').join('') ?? ''}`;
}
 
function renderTrust(trust) {
  const el = $('trust-panel');
  if (!el || !trust) return;
  const pct = Math.round((trust.overall ?? 0) * 100);
  el.innerHTML = `<div class="trust-bar"><div class="trust-fill" style="width:${pct}%"></div></div>
    <p>${pct}% — ${escHtml(trust.statement)}</p>
    <ul>${Object.entries(trust.components ?? {}).map(([k, v]) => '<li><strong>' + escHtml(k) + '</strong> ' + Math.round(v.value * 100) + '% — ' + escHtml(v.derivation) + '</li>').join('')}</ul>`;
}
 
function renderCurrencyGate(ct) {
  const el = $('currency-gate');
  if (!el || !ct) return;
  const cls = ct.official === 'PASS' ? 'pass' : ct.official === 'FAIL_CLOSED' ? 'warn' : 'fail';
  el.innerHTML = `<span class="gate-${cls}">${escHtml(t(LOCALE, 'currencyGate')[ct.official] ?? ct.official)}</span>
    <p class="muted">${escHtml(t(LOCALE, 'officialGateNote'))}</p>`;
}
 
function escHtml(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function escAttr(s) { return String(s ?? '').replace(/"/g, '&quot;'); }
 
$('run-btn')?.addEventListener('click', runAnalysis);
