// Client-Ready Report (Product Value Revolution wave, feature 3). One self-contained HTML page per client and period, made from a review packet's own rows.
// Pain records answered (names as given in the owner's brief; not defined in this repo): R1#4, R2#4, R2#8, R3#5, R4#4.
//   An accountant hands a client ONE page: a plain summary (what happened, why it matters, what happens next) and an evidence appendix
//   (source rows, rule source and validity date, how the figure is built). The recipient re-checks it with the existing evidence-file check (web/verify).
// PURE: no clock, no network, no storage, no arithmetic. Every figure arrives already formatted by review-packet.js from its own BigInt lanes
// (the same lanes that 02-figures-by-currency.csv carries and verifyReviewPacket re-adds). This file adds no number to any other number.
// INVARIANTS (each has a test in test/n3-client-report): calculated, needs-review and estimate figures sit on separate lines per currency and are never summed;
// every text from a file or from the office is escaped; the page has no script, link target, image, form or remote resource; no deadline is invented;
// no sentence says or implies that Amazon owes money; estimates are labelled estimates and stay visible in the header whatever the firm name says.
import { clean } from '../report/text.js';
import { sha256Bytes } from '../report/sha256.js';
import { exponentOf } from '../contracts/currency.js';

/** Exact decimal text of a BigInt count of minor units, matching review-packet.js minorText. */
const minorText = (minor, currency) => { const e = exponentOf(currency); const neg = minor < 0n; const s = String(neg ? -minor : minor); const body = e ? s.padStart(e + 1, '0').replace(new RegExp(`(\\d{${e}})$`), '.$1') : s; return (neg ? '-' : '') + body; };

export const REPORT_FILE = '07-client-report.html';
export const FIRM_NAME_MAX = 80;
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
const one = (s, n = 300) => clean(String(s ?? ''), n).replace(/[\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim();

export const STATE_LABEL = Object.freeze({
  claimable: 'Calculated on the cited rows',
  needs_review: 'Needs a person to decide',
  estimate_only: 'Estimate (not counted)',
  held: 'Held: no figure',
});
const labelOf = (state, held) => (held ? STATE_LABEL.held : STATE_LABEL[state] ?? one(state, 40));
const STATE_BASIS = Object.freeze({
  claimable: 'Arithmetic on rows of a file that adds up to its own total.',
  needs_review: 'Arithmetic on the rows, but a condition needs a person to decide before the figure is used.',
  estimate_only: 'An estimate that needs a fee table or measurements the office loaded. Not a charge found in the file.',
});
export const DEADLINE_LINE = 'Deadline unknown. Check Seller Central.';
const STYLE = 'body{margin:0;font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#1b2430;background:#f5f6f8}' +
  'header,main,footer{max-width:60rem;margin:0 auto;padding:.75rem 1rem}header{background:#fff;border-bottom:1px solid #c9d2dc;max-width:none}header>div{max-width:60rem;margin:0 auto}' +
  'h1{font-size:1.45rem;margin:.1rem 0}h2{font-size:1.2rem;margin:1.5rem 0 .4rem}h3{font-size:1.05rem;margin:.2rem 0}p,ul{margin:.4rem 0}.firm{font-weight:600;color:#33414f;margin:0}.mut{color:#46525f}' +
  '.note{background:#eef2f7;border:1px solid #b9c4d0;border-radius:8px;padding:.5rem .75rem;margin:.6rem 0}.est{border-left:4px dashed #46525f}' +
  '.card,.finding{background:#fff;border:1px solid #c9d2dc;border-radius:10px;padding:.75rem 1rem;margin:.75rem 0}.tw{overflow-x:auto}' +
  '.hash,#row-digest p{overflow-wrap:anywhere}.hv{display:block;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:13px;line-height:1.5;overflow-wrap:anywhere;word-break:break-all}caption{text-align:left}table{border-collapse:collapse;width:100%;background:#fff}th{white-space:nowrap}th,td{text-align:left;padding:.4rem .6rem;border-bottom:1px solid #c9d2dc;font-size:.92rem;vertical-align:top;overflow-wrap:anywhere}td.n{white-space:nowrap;font-variant-numeric:tabular-nums}' +
  'pre{background:#f5f6f8;border:1px solid #c9d2dc;border-radius:6px;padding:.5rem;white-space:pre-wrap;overflow-wrap:anywhere;font:.82rem/1.45 ui-monospace,Menlo,monospace;margin:.3rem 0}' +
  '.finding ul{padding-left:1.1rem;list-style:none;padding:0}.finding li{margin:.15rem 0;overflow-wrap:anywhere}@media print{body{background:#fff;color:#000}header,main{max-width:none;padding:0 .5rem}.note,.card,.finding{border-color:#000}pre{white-space:pre-wrap}}@media (max-width:560px){h1{font-size:1.25rem}.lanes thead{position:absolute;left:-9999px}.lanes tr{display:block;border-bottom:2px solid #c9d2dc;padding:.4rem 0}.lanes td{display:block;border:0;padding:.1rem .4rem}.lanes td::before{content:attr(data-h) ": ";font-weight:600}}';

/** The printed source rows, as the page prints them, in page order: every finding's cited rows, one string per row. */
export const printedRowStrings = (rows) => (Array.isArray(rows) ? rows : []).flatMap((r) => (r.cited ?? []).map((c) => (c.text !== null ? `${c.where}: ${c.text}` : `${c.where}: NOT STORED (position and file hash only)`)));
/** SHA-256 (lowercase hex) of the UTF-8 bytes of the printed row strings joined with one line feed. Rule text: DIGEST_RULE. */
export const digestOfRows = (strings) => sha256Bytes(new TextEncoder().encode(strings.join('\n')));
export const DIGEST_RULE = [
  'Which rows: every source row line printed in the evidence appendix above, for every item, in the order the items and their rows appear on this page. Nothing else is included: no heading, no figure and no sentence.',
  'Which text: each row line exactly as printed, that is the file position and file SHA-256, a colon and a space, then the row text (or the words NOT STORED with the position and file hash when the text was not kept). Text is as the page shows it after the report removed control and invisible characters. The page shows no row text before that cleaning, so the digest cannot be recomputed from the original file text without applying the same cleaning.',
  'Order and separator: the row lines in page order, joined with one line feed character and no line feed at the end.',
  'Hash: SHA-256 over the UTF-8 bytes of that text, shown as 64 lowercase hexadecimal characters.',
];
export const DIGEST_MEANS = 'What the digest shows: the printed rows are the rows the run cited, unchanged since this page was made. What it does not show: that Amazon made an error, that the cited rows are all the rows that matter, that the source file is complete, or who made this page.';

/**
 * model: { firmName?, clientId, clientLabel?, periodId, periodLabel, runId, toolVersion?, identity, generatedAt, signState,
 *          lanes:[{cur,state,n,text}] (+ minor: BigInt, used only as a data attribute), rows:[...], notChecked:[{subject,reason}], reliable? }
 * Returns the page as a string. Never throws on text content.
 */
export function renderClientReport(m) {
  const firm = one(m.firmName, FIRM_NAME_MAX); const period = one(m.periodLabel || m.periodId, 40); const client = one(m.clientLabel, 80);
  const lanes = Array.isArray(m.lanes) ? m.lanes : []; const rows = Array.isArray(m.rows) ? m.rows : [];
  const counts = { claimable: 0, needs_review: 0, estimate_only: 0, held: 0, other: 0 };
  for (const r of rows) { if (r.held) counts.held += 1; else if (counts[r.state] !== undefined) counts[r.state] += 1; else counts.other += 1; }
  const hasEst = rows.some((r) => r.state === 'estimate_only') || lanes.some((l) => l.state === 'estimate_only');
  const cur = [...new Set([...lanes.map((l) => l.cur), ...rows.map((r) => r.cur)].filter(Boolean))];
  const L = [];
  L.push('<!doctype html>', '<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">',
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">`,
    `<title>Client report, period ${esc(period)}</title><style>${STYLE}</style></head>`, `<body data-identity="${esc(m.identity)}">`);
  L.push('<header><div>', firm ? `<p class="firm">${esc(firm)}</p>` : '', '<h1>Client report</h1>',
    `<p>${client ? `Client: ${esc(client)}. ` : ''}Period: ${esc(period)}. Currencies in this report: ${cur.length ? esc(cur.join(', ')) : 'none'}.</p>`,
    hasEst ? '<p class="note est">Estimates are listed separately, are labelled as estimates, and are not part of any other figure. Figures of different currencies or states are never added together.</p>' : '',
    `<p class="mut">Review copy. Nothing has been filed, sent or claimed from this page.</p>`, '</div></header>', '<main>');

  // ---- summary ----
  L.push('<!--summary-start-->', '<section id="summary">', '<h2>What happened</h2>');
  if (m.clean) {
    L.push(`<p>Nothing was found in this period's run. Nothing needs you from this report.</p>`, '<h3>What was checked</h3>',
      (Number.isFinite(m.checked?.files) && Number.isFinite(m.checked?.lines)
        ? `<p>The run read ${esc(m.checked.files)} settlement file${m.checked.files === 1 ? '' : 's'} (${esc(m.checked.lines)} lines) and applied this tool's rules to them.</p>`
        : '<p>The files the run read are listed in the evidence appendix, with the SHA-256 of each one.</p>'),
      '<h3>What was not checked</h3>', '<p>The list is at the end of this page. Anything on it was not looked at, so "nothing was found" does not cover it.</p>',
      '<p>Nothing was found by the rules this tool runs, on the files it read. That is a limit of what was checked. It is not a finding that the charges are right.</p>');
  } else if (!lanes.length && !rows.length) L.push('<p>Nothing was found in the selected items. Nothing needs you from this report.</p>');
  else {
    L.push(`<p>${rows.length} item${rows.length === 1 ? '' : 's'} in this report for period ${esc(period)}: ${counts.claimable} calculated on the cited rows, ${counts.needs_review} need a person to decide, ${counts.estimate_only} estimate${counts.estimate_only === 1 ? '' : 's'}, ${counts.held} held with no figure${counts.other ? `, ${counts.other} listed without a figure` : ''}.</p>`);
    if (!lanes.length) L.push(rows.some((r) => r.figText)
      ? '<p>No figure in this report is added up. Each item below shows the figure the check recorded for it, and those figures are never added together.</p>'
      : '<p>No calculated figures in this report. The items below carry no figure of their own that this report adds up.</p>');
    else {
      L.push('<div class="tw"><table class="lanes"><caption class="mut">One line per currency and kind. Lines are never added together.</caption><thead><tr><th scope="col">Currency</th><th scope="col">Period</th><th scope="col">Kind</th><th scope="col">Amount</th><th scope="col">Items</th><th scope="col">Basis</th></tr></thead><tbody>');
      const RANK = { claimable: 0, needs_review: 1, estimate_only: 2 };
      for (const l of [...lanes].sort((x, y) => (x.cur < y.cur ? -1 : x.cur > y.cur ? 1 : (RANK[x.state] ?? 9) - (RANK[y.state] ?? 9)))) {
        const est = l.state === 'estimate_only';
        L.push(`<tr data-lane="${esc(l.cur)}|${esc(l.state)}" data-items="${esc(l.n)}" data-minor="${esc(String(l.minor))}"${est ? ' class="est"' : ''}><td data-h="Currency">${esc(l.cur)}</td><td class="n" data-h="Period">${esc(period)}</td><td data-h="Kind">${esc(labelOf(l.state, false))}</td><td class="n" data-h="Amount">${esc(l.text)} ${esc(l.cur)}${est ? ' (estimate)' : ''}</td><td class="n" data-h="Items">${esc(l.n)}</td><td data-h="Basis">${esc(STATE_BASIS[l.state] ?? '')}</td></tr>`);
      }
      L.push('</tbody></table></div>');
    }
    if (lanes.length && !lanes.some((l) => l.state === 'claimable' || l.state === 'needs_review')) L.push('<p>No calculated figures in this report. The only figures are estimates, which are not counted.</p>');
    if (counts.held) L.push(rows.some((r) => r.held && r.figText)
      ? '<p>A held item is shown with the figure the check recorded and is not counted: it stays held until what it depends on is settled. A held item is never counted as zero.</p>'
      : '<p>Held items show no figure. A held item is never shown as zero.</p>');
  }
  L.push('<h2>Why it matters</h2>');
  if (m.clean) L.push('<p>There is no figure to weigh in this report. A period with nothing found is a normal result.</p>');
  if (counts.claimable) L.push('<p>A calculated item is a difference worked out from rows in the settlement file against a fee table. It is arithmetic on those rows. It does not show that Amazon made an error, and it is not an amount anyone has agreed to pay.</p>');
  if (counts.needs_review) L.push('<p>An item that needs a person to decide is arithmetic on the rows with a condition still open. It is kept apart from the calculated items and is not counted with them.</p>');
  if (hasEst) L.push('<p>An estimate depends on a fee table or measurements the office loaded. It is not a charge found in the file, and it is not part of any other figure.</p>');
  if (!m.clean && !counts.claimable && !counts.needs_review && !hasEst) L.push('<p>There is no figure to weigh in this report.</p>');
  L.push('<h2>What happens next</h2>', '<p>The office reads the items that need a person and decides which, if any, to raise with Amazon. Each item below says what its figure is built from and what it does not show.</p>', `<p>${esc(DEADLINE_LINE)}</p>`,
    `<p class="mut">Office sign-off state for this period: ${esc(one(m.signState, 40))}. ${esc(one(m.authNote, 300) || 'Names and labels on a sign-off are typed by the office; there is no login.')}</p>`);
  L.push('</section>', '<!--summary-end-->');

  // ---- appendix ----
  L.push('<section id="appendix">', '<h2>Evidence appendix</h2>', `<p class="mut">${esc(one(m.identityLabel, 40) || 'Packet identity')}: ${esc(one(m.identity, 300))}. Run ${esc(one(m.runId, 40))}. Each item repeats its currency, period and confidence.</p>`);
  for (const r of rows) {
    const est = r.state === 'estimate_only';
    L.push(`<article class="finding${est ? ' est' : ''}" id="${esc(r.no)}">`, `<h3>${esc(r.no)}: ${esc(one(r.title, 200) || 'finding')}</h3>`, '<ul>',
      `<li><b>Currency:</b> ${esc(r.cur || 'not stated')}</li>`, `<li><b>Period:</b> ${esc(period)}</li>`, `<li><b>Confidence:</b> ${esc(one(r.confidence, 80) || 'not stated')}</li>`,
      `<li><b>Kind:</b> ${esc(labelOf(r.state, r.held))}</li>`,
      `<li><b>Figure:</b> ${r.figText ? `${esc(r.figText)} ${esc(r.cur)}${est ? ' (estimate, not counted)' : ''}` : `no figure is given${r.why ? `: ${esc(one(r.why, 300))}` : ''}`}</li>`,
      `<li><b>Rule:</b> ${esc(one(r.rule, 20))}${r.sku ? `, item ${esc(one(r.sku, 80))}` : ''}</li>`);
    L.push(`<li><b>Fee table source and validity:</b> ${(r.sourceLines ?? []).length ? (r.sourceLines).map((s) => esc(one(s, 500))).join(' ') : 'Fee table source: no source is recorded in the stored run for this item.'}</li>`);
    L.push(`<li><b>How the figure is built:</b> ${esc(one(r.formula, 600)) || 'not stated by the run'}</li>`, `<li><b>What it does not show:</b> ${esc(one(r.doesNotProve, 500)) || 'not stated by the run'}. It does not show that Amazon made an error.</li>`);
    for (const x of (r.reasons ?? []).slice(0, 10)) L.push(`<li><b>Reason:</b> ${esc(one(x, 300))}</li>`);
    L.push(`<li><b>Office decision:</b> ${esc(one(r.disposition, 60))}${r.stale ? ' (stale: the item changed after it was recorded, so it is not applied)' : ''}. ${esc(one(m.decisionNote, 200) || 'A decision label is typed by the office.')}</li>`, (one(r.nextText, 700) ? `<li><b>Next step:</b> ${esc(one(r.nextText, 700))}</li>` : ''), '</ul>');
    if (Number.isFinite(r.total)) L.push(`<p><b>Source rows</b> (${esc(r.cited?.length ?? 0)} listed, ${esc(r.total)} counted by the run, ${esc(r.stored ?? 0)} with stored text):</p>`);
    const cited = r.cited ?? []; if (cited.length) L.push('<pre>' + esc(cited.map((c) => c.text !== null ? `${c.where}: ${c.text}` : `${c.where}: NOT STORED (position and file hash only)`).join('\n')) + '</pre>');
    L.push('</article>');
  }
  { const printed = printedRowStrings(rows);
    if (printed.length) L.push('<section id="row-digest">', '<h3>Check the printed rows</h3>', `<p class="hash"><b>SHA-256 of the printed source rows (${esc(printed.length)} row${printed.length === 1 ? '' : 's'}):</b></p><div class="hv">${digestOfRows(printed)}</div>`,
      ...DIGEST_RULE.map((t) => `<p>${esc(t)}</p>`), '<p>The SHA-256 of each source file is on every row line above, and is the same value as the one in the packet\'s source manifest (06-source-manifest.csv).</p>', `<p>${esc(DIGEST_MEANS)}</p>`, '</section>');
    else L.push('<p class="mut">No source row is printed in this report, so there is no row digest.</p>'); }
  const nc = (m.notChecked ?? []);
  if (nc.length) { L.push('<h3>What this report did not check</h3>', '<ul>'); for (const n of nc) L.push(`<li>${esc(one(n.subject, 120))}: ${esc(one(n.reason, 400))}</li>`); L.push('</ul>'); }
  L.push('<p class="mut">' + (one(m.footerNote, 400) || 'To check that this page and the packet it came in have not changed, open the evidence file check and choose the ZIP. A match shows the files agree with the packet\'s own manifest. It does not show who made them.') + '</p>', '</section>', '</main>', '</body></html>');
  return L.filter((x) => x !== '').join('\n') + '\n';
}

// Text from files is escaped, so a real tag in this page is one this file wrote. The check is an allow-list of the tags and attributes this file writes,
// plus the two fixed meta lines, so escaped words such as "src=" inside a cell are never mistaken for markup, and any other tag or attribute is refused.
const OK_TAGS = new Set(['html', 'head', 'body', 'title', 'style', 'header', 'main', 'section', 'article', 'footer', 'h1', 'h2', 'h3', 'p', 'ul', 'li', 'b', 'table', 'caption', 'thead', 'tbody', 'tr', 'th', 'td', 'div', 'pre']);
const OK_ATTR = /\s(?:class|id|scope|data-[a-z]+)="[^"<>]*"/g;
const META1 = '<meta charset="utf-8">', META2 = '<meta name="viewport" content="width=device-width,initial-scale=1">';
const META3 = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">`;
function loadable(html) {
  const css = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n'); if (/url\(|@import|expression\(/i.test(css)) return true;
  const body = html.replace(/<style>[\s\S]*?<\/style>/g, '<style></style>');
  for (const t of body.match(/<[^>]*>/g) ?? []) {
    if (t === META1 || t === META2 || t === META3 || t === '<!doctype html>' || /^<!--[a-z-]*-->$/.test(t)) continue;
    const m = /^<(\/?)([a-z0-9]+)([^>]*)>$/.exec(t); if (!m || !OK_TAGS.has(m[2])) return true;
    const rest = m[3].replace(OK_ATTR, '').replace(/\slang="en"/, ''); if (m[1] && m[3]) return true; if (rest.trim() !== '') return true;
  }
  return false;
}
/** Independent read of a client report's bytes against the packet it sits in. sums: Map 'CUR|state' -> { n, v: BigInt } from 01-findings.csv; findingFigures: Map finding no -> { minor: string, cur } from the same file (appendix cross-check). Returns problems (empty = agrees). */
export function checkClientReport(bytes, { identity, sums, findingFigures }) {
  const p = []; const html = new TextDecoder().decode(bytes);
  if (loadable(html)) p.push('the client report contains a script, link, image, form or other loadable element');
  const id = /<body data-identity="([^"]*)"/.exec(html);
  if (!id || id[1].replace(/&amp;/g, '&') !== identity) p.push('the client report names a different packet identity than the manifest');
  const seen = new Map();
  for (const m of html.matchAll(/<tr data-lane="([A-Z]{3})\|([a-z_]+)" data-items="(\d+)" data-minor="(\d+)"[^>]*>([\s\S]*?)<\/tr>/g)) {
    const k = `${m[1]}|${m[2]}`; if (seen.has(k)) p.push('the client report lists the same figure line twice: ' + k); seen.set(k, { n: m[3], v: m[4] });
    // The VISIBLE amount must be the figure the data attribute carries: a forger who edits only the
    // shown text and re-hashes the manifest is caught here, as the cover sheet already is.
    if (!m[5].includes(`${minorText(BigInt(m[4]), m[1])} ${m[1]}`)) p.push('the client report shows a different amount than its own figure line: ' + k);
  }
  for (const [k, s] of sums) { const g = seen.get(k); if (!g) p.push('the client report is missing the figure line ' + k); else if (g.n !== String(s.n) || g.v !== String(s.v)) p.push('the client report figure line differs from the packet: ' + k); }
  for (const k of seen.keys()) if (!sums.has(k)) p.push('the client report has a figure line the packet does not: ' + k);
  // Appendix: each finding's visible Figure line must be the figure 01-findings.csv carries for it.
  if (findingFigures) {
    for (const m of html.matchAll(/<article class="finding[^"]*" id="([^"]+)"[\s\S]*?<\/article>/g)) {
      const want = findingFigures.get(m[1]); if (want == null) continue;
      const fm = /<li><b>Figure:<\/b> ([-\d.,]+) ([A-Z]{3})(?: \(|<)/.exec(m[0]);
      if (want.minor === '' || want.minor == null) { if (fm) p.push('the client report shows a figure for ' + m[1] + ' but the findings file gives none'); continue; }
      if (!fm) { p.push('the client report figure line differs from the findings file for ' + m[1]); continue; }
      if (fm[1] !== minorText(BigInt(want.minor), want.cur) || fm[2] !== want.cur) p.push('the client report figure differs from the findings file for ' + m[1]);
    }
  }
  return p;
}

const CTRL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069]/g;
/** The plain text of the summary block of a client report (between its two markers), for display. Only called on bytes a packet check has already matched to the manifest. */
export function summaryTextOf(bytes, max = 200000) {
  const html = new TextDecoder().decode(bytes); const a = html.indexOf('<!--summary-start-->'), b = html.indexOf('<!--summary-end-->');
  if (a < 0 || b < a) return '';
  const t = html.slice(a, b).replace(/<\/(p|h2|tr|li|caption)>/g, '\n').replace(/<\/(td|th)>/g, ' | ').replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(CTRL, ' ').replace(/[ \t]+/g, ' ').replace(/ \| \n/g, '\n').replace(/\n\s*\n+/g, '\n').trim();
  return t.length > max ? t.slice(0, max) + '\n[CUT OFF]' : t;
}

const unesc = (t) => t.replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(CTRL, ' ').replace(/\s+/g, ' ').trim();
/** The summary block as plain structured blocks for on-screen display (UX1 D3): {t:'h2'|'h3'|'p'|'cap', text} and {t:'lane', cells:[{h,v}]}. Text only; the page builds its own elements from it. */
export function summaryBlocksOf(bytes, max = 200) {
  const html = new TextDecoder().decode(bytes); const a = html.indexOf('<!--summary-start-->'), b = html.indexOf('<!--summary-end-->');
  if (a < 0 || b < a) return [];
  const out = []; const re = /<(h2|h3|p|caption)\b[^>]*>([\s\S]*?)<\/\1>|<tr\b[^>]*>([\s\S]*?)<\/tr>/g; let m; const seg = html.slice(a, b);
  while ((m = re.exec(seg)) && out.length < max) {
    if (m[1]) { out.push({ t: m[1] === 'caption' ? 'cap' : m[1], text: unesc(m[2]).slice(0, 2000) }); continue; }
    const cells = []; const cr = /<td\b[^>]*data-h="([^"]*)"[^>]*>([\s\S]*?)<\/td>/g; let c;
    while ((c = cr.exec(m[3])) && cells.length < 12) cells.push({ h: unesc(c[1]).slice(0, 40), v: unesc(c[2]).slice(0, 400) });
    if (cells.length) out.push({ t: 'lane', cells });
  }
  return out;
}
