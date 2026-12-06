// Office tools page: a small UI surface over the four pure office modules. Everything renders
// via textContent; nothing is stored; the page opens no connection (CSP connect-src 'none').
// The seal timestamp is read from the datetime field (the page supplies it; the module never
// reads the clock). This page is the integration sample for B2's workspace, not the final UI.
import { runAudit } from '../../src/index.js';
import { parseSettlement } from '../../src/parse.js';
import { sha256Hex } from '../../src/report/sha256.js';
import { notCheckedLedger, notCheckedLines, notCheckedCsv } from '../../src/office/not-checked.js';
import { monthCloseReadiness, monthCloseLines, settlementsFromParse } from '../../src/office/month-close.js';
import { filesNeeded, filesNeededLines } from '../../src/office/files-needed.js';
import { buildSeal, verifySeal, sealText, checkSealSelf } from '../../src/office/seal.js';

const $ = (id) => document.getElementById(id);
const fill = (el, lines) => {
  el.textContent = '';
  const ul = document.createElement('ul');
  for (const t of lines) { const li = document.createElement('li'); li.textContent = t; ul.append(li); }
  el.append(ul);
};
const download = (name, text) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
};

$('go-files').addEventListener('click', () => {
  const c = filesNeeded({ marketplace: $('mk').value, periodFrom: $('pfrom').value, periodTo: $('pto').value });
  const ul = $('out-files');
  ul.className = '';
  ul.textContent = '';
  for (const t of filesNeededLines(c)) { const li = document.createElement('li'); li.textContent = t; ul.append(li); }
});

const readFile = (f) => f.text();

let last = null; // { report, inputs, seal }

$('go-run').addEventListener('click', async () => {
  $('run-state').textContent = 'Running...';
  try {
    const settleFiles = [...($('f-settle').files ?? [])];
    if (!settleFiles.length) { $('run-state').textContent = 'Choose at least one settlement file.'; return; }
    const settlements = [];
    for (const f of settleFiles) settlements.push(await readFile(f));
    const previewFile = $('f-preview').files?.[0];
    const feePreview = previewFile ? await readFile(previewFile) : undefined;
    const report = runAudit({ settlements, feePreview });

    // (A) not-checked ledger
    const led = notCheckedLedger(report, null);
    fill($('out-ledger'), notCheckedLines(led));
    const csv = notCheckedCsv(led);
    $('dl-ledger').hidden = false;
    $('dl-ledger').onclick = () => download('sfa-not-checked.csv', csv);

    // (C) month-close readiness, from the parser's own summaries
    const parsed = settlements.map((t) => parseSettlement(t));
    const settlementsList = parsed.flatMap((p, i) => settlementsFromParse(p, i));
    fill($('out-close'), monthCloseLines(monthCloseReadiness({ settlements: settlementsList })));

    // (D) audit seal: hash the exact bytes the audit read; timestamp from the field, as supplied
    const enc = new TextEncoder();
    const inputs = [];
    for (let i = 0; i < settlements.length; i++) { const b = enc.encode(settlements[i]); inputs.push({ source: 'settlement', file: i, sha256: await sha256Hex(b), bytes: b.length, lines: settlements[i].split('\n').length }); }
    if (feePreview != null) { const b = enc.encode(feePreview); inputs.push({ source: 'fee_preview', file: 0, sha256: await sha256Hex(b), bytes: b.length, lines: feePreview.split('\n').length }); }
    // The timestamp is carried exactly as typed (local time, no conversion); empty means the page's own clock, said so.
    const ranAt = $('seal-at').value ? `${$('seal-at').value} (local time as typed)` : `${new Date().toISOString()} (this machine's clock)`;
    const sealed = await buildSeal({ inputs, rulePacks: [], report, ranAt });
    if (!sealed.ok) { fill($('out-seal'), [sealed.message]); $('run-state').textContent = ''; return; }
    fill($('out-seal'), sealText(sealed.seal));
    $('dl-seal').hidden = false;
    $('dl-seal').onclick = () => download('sfa-audit-seal.txt', sealText(sealed.seal).join('\n') + '\n');
    $('reseal-wrap').hidden = false;
    last = { report, inputs, seal: sealed.seal };
    $('run-state').textContent = report.ok ? 'Done.' : `The run was refused: ${report.message ?? report.error ?? 'no reason given'}`;
  } catch (e) {
    $('run-state').textContent = 'The run stopped with an error. Nothing was saved or sent.';
  }
});

$('go-reseal').addEventListener('click', async () => {
  if (!last) return;
  const again = await buildSeal({ inputs: last.inputs, rulePacks: [], report: last.report, ranAt: new Date().toISOString() });
  const v = verifySeal(last.seal, again.seal);
  const self = await checkSealSelf(last.seal);
  $('out-verify').hidden = false;
  $('out-verify').textContent = [...v.lines, self.line].join('\n');
});
