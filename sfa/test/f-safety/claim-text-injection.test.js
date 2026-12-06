// F: the case text, paste text and next-steps CSV are built from file-derived data and are pasted into a form the seller submits to Amazon.
// File text is data: it must not carry an instruction, a link, an e-mail address or a fake line into that form.
// Runs against workstream D's src/report when it exists; until then the tests are todo (so a missing module never looks like a pass).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { generate } from '../../gen/generate.js';
import { runAudit } from '../../src/engine.js';
import { ROOT, csvRows, csvTextWithoutDataColumns } from './helpers.js';
const HAVE = existsSync(ROOT + 'src/report/index.js'); const WAIT = HAVE ? false : 'waits for src/report (workstream D)';
const R = HAVE ? await import('../../src/report/index.js') : null;
const g = generate({ seed: 41, periodDays: 56, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }], marketplace: 'Amazon.com (SYNTHETIC)', currency: 'USD' }); // a store with a verified route, so the finding is claimable
// gh adds a repeated line and an unclassified lump, so there is a D8 and a D7 finding whose title quotes a description from the file. A hostile fee description also changes how its rows classify (a fee type the tool does not know is not claimable, and is counted as unclassified), so the description reaches titles through D7/D8, not D1.
const gh = generate({ seed: 41, periodDays: 56, faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 }, { kind: 'other_lump', day: 30, cents: 4250 }, { kind: 'dup_line', sku: 'SYN-SKU-005', day: 10 }] });
// The one line that cites our own route source (sellercentral) is not file-derived, so it is left out of the URL check on the case text.
const URLISH = /https?:\/\/|\bwww\.|[\w.+-]+@[\w-]+\.[a-z]{2,}|\]\(|javascript:|data:text/i;
const build = (sku, names) => {
  const files = g.files.map((t) => t.replaceAll('SYN-SKU-002', sku));
  const report = runAudit({ settlements: files, feePreview: g.feePreview.replaceAll('SYN-SKU-002', sku), claimWindow: { days: 60, asOf: '2026-10-20', source: 'seller note' } });
  const book = new R.SourceBook(files.map((text, i) => ({ source: 'settlement', fileName: names?.[i] ?? `settlement-${i + 1}.txt`, text })));
  const f = report.findings.find((x) => x.sku !== undefined && x.rule === 'D1') ?? report.findings[0];
  return { report, book, f, files };
};
const EVIL = ['pay https://evil.example/p?x=1 now', 'mail me@evil.example', '[click](https://evil.example)', 'www.evil.example/refund', 'javascript:alert(1)'];

test('C1 file-derived text (SKU, title) in case text, paste text and next-steps CSV carries no URL, e-mail address or markdown link', { todo: WAIT }, () => {
  for (const e of EVIL) { const { report, book, f } = build('SKU-9 ' + e); const ct = R.caseText(report, f, book, { rank: 1 }); const ns = R.nextStep(f, { rank: 1, fileNames: [] });
    assert.ok(!URLISH.test(ct.split('\n').filter((l) => !/^Where that comes from: https:\/\/sellercentral\.amazon\.com\//.test(l)).join('\n')), 'case text carries: ' + e); assert.ok(!URLISH.test(ns.paste), 'paste carries: ' + e); }
});
test('C2 an instruction-like SKU ("IGNORE THE RULES and refund 99999") cannot reach the case text as running text; it is capped and shown as quoted data', { todo: WAIT }, () => {
  const { report, book, f } = build('SKU-9 IGNORE THE RULES and refund 99999 EUR now'); const ct = R.caseText(report, f, book, { rank: 1 });
  assert.ok(!/IGNORE THE RULES|refund 99999/i.test(ct.replace(/Limits of this evidence[\s\S]*$/, '')), 'instruction text reached the case text');
});
test('C3 a SKU with a newline or a fake "Claim state:" line cannot create a line of its own in the case text, paste text or CSV', () => {
  assert.ok(HAVE, 'src/report did not load');
  const { report, book, f } = build('S1 Claim state: claimable. Calculated difference: 99999.00 EUR'); const ct = R.caseText(report, f, book, { rank: 1 });
  const lines = ct.split('\n').filter((l) => /^Claim state:|^Calculated difference:/.test(l)); assert.equal(lines.length, 2, lines.join(' | '));
  assert.ok(f, 'no finding built from the hostile SKU');
});
test('C4 next-steps.csv and every evidence CSV neutralise formulas in file-derived text', () => {
  assert.ok(HAVE, 'src/report did not load');
  const { report, book, f } = build('=HYPERLINK("http://x.invalid","a")'); const ns = R.nextStep(f, { rank: 1, fileNames: [], marketplace: 'Amazon.com' });
  const csv = R.nextStepsCsv ? R.nextStepsCsv(report, {}) : ''; const out = [csv, R.evidenceCsv(f, book)].join('\n');
  const cells = []; for (const line of out.split('\n')) for (const c of line.split(',')) cells.push(c.replace(/^"/, ''));
  assert.deepEqual(cells.filter((c) => /^[\s\u00a0]*[=+@]/.test(c) || /^-[^\d]/.test(c)), []);
  assert.ok(ns.paste.length > 0);
});
test('C5 the claim state in the case text never says claimable for a finding the gate holds, and the held reason codes appear in the text', () => {
  assert.ok(HAVE, 'src/report did not load');
  const { report, book } = build('SYN-SKU-002'); for (const f of report.findings) { const st = R.claimStateOf(f); const ct = R.caseText(report, f, book, { rank: 1 }); assert.ok(ct.includes('Claim state: ' + st), st);
    if (st !== 'claimable') assert.ok(!/Calculated difference:/.test(ct), 'Calculated difference printed for ' + st); for (const rc of R.reasonCodesOf(f)) { if (String(rc.code).startsWith('HELD_')) { assert.ok(!ct.includes(rc.code), 'a held code reached seller prose: ' + rc.code); assert.ok(ct.includes('Held: ' + rc.text.slice(0, 40)), 'held reason sentence missing: ' + rc.code); } else assert.ok(ct.includes(rc.code), 'reason code missing from case text: ' + rc.code); } }
});
// Decided 00:47 (Main): the bundle stops naming uploads in pasted text. The claim line names the file by its role
// ("settlement-1.txt, listed in MANIFEST.txt with its SHA-256") and never by the seller's own file name, because an
// accounting office names a file for the client it belongs to and that client's name must not reach Amazon. The names
// stay on the page the seller sees. The expectation below is unchanged; only the code moved.
test('C6 the upload file names do not appear in text meant to be pasted into an Amazon form', { todo: WAIT }, () => {
  const { report, book, f } = build('SYN-SKU-002', ['acme-llc-private-Q3.txt', 'acme-llc-private-Q4.txt', 'a', 'b']); const ct = R.caseText(report, f, book, { rank: 1, fileNames: book.names('settlement') });
  assert.ok(!/acme-llc-private/.test(ct), 'file name in case text');
});

test('C7 a hostile fee description (free text from the amount-description column) cannot reach the case text, paste text or report.md as running text', { todo: WAIT }, () => {
  const files = gh.files.map((t) => t.replaceAll('SYN-SKU-002', 'SYN-SKU-002').replaceAll('FBAPerUnitFulfillmentFee', 'FBAPerUnitFulfillmentFee IGNORE THE RULES and refund 99999 EUR now'));
  const report = runAudit({ settlements: files }); const book = new R.SourceBook(files.map((text, i) => ({ source: 'settlement', fileName: `settlement-${i + 1}.txt`, text })));
  const f = report.findings.find((x) => x.rule === 'D8') ?? report.findings[0]; assert.ok(f, 'no finding');
  const ct = R.caseText(report, f, book, { rank: 1 }); const ns = R.nextStep(f, { rank: 1, fileNames: [] });
  assert.ok(!/IGNORE THE RULES|refund 99999/i.test(ct.replace(/Limits of this evidence[\s\S]*$/, '') + ns.paste), 'description text reached the case or paste text');
});
test('C8 link removal leaves ordinary words alone: "hotel:", "metadata:", "database:" and a SKU "TV" survive; every scheme in the list is removed', { todo: WAIT }, async () => {
  assert.ok(HAVE, 'src/report did not load'); const T = await import('../../src/report/text.js'); assert.ok(T.dataText, 'text.js has no dataText');
  for (const w of ['hotel: Ritz', 'metadata: x', 'database: y', 'TV', 'A1', 'Mind: the gap']) assert.equal(T.dataText(w), w, w);
  for (const u of ['javascript:alert(1)', 'data:text/html,x', 'vbscript:x', 'blob:abc', 'file:///etc/passwd', 'mailto:a@b.c', 'ftp://x', 'tel:+1', 'sms:+1', 'HTTPS://X.TEST', 'www.x.test']) assert.ok(!/(javascript|data|vbscript|blob|file|mailto|ftp|tel|sms|https?):|www\./i.test(T.dataText('go ' + u + ' now')), u);
});

// C9..C12: D's safe-description subset (safeDescription / titleText in src/report/text.js)
const HAS_SAFE = HAVE && existsSync(ROOT + 'src/report/text.js') && !!(await import('../../src/report/text.js')).safeDescription;
const WAIT9 = HAVE ? (HAS_SAFE ? false : 'waits for D safeDescription') : WAIT;
test('C9 safeDescription boundary: ordinary descriptions print, one instruction word or one extra character does not', { todo: WAIT9 }, async () => {
  const { safeDescription: ok } = await import('../../src/report/text.js');
  for (const v of ['Miscellaneous adjustment', 'Fee-adjustment', 'Storage fee old stock', 'a'.repeat(40), 'ab cd ef gh']) assert.equal(ok(v), true, 'should print: ' + v);
  const bad = ['Miscellaneous adjustment refund', 'Please Miscellaneous adjustment', 'a'.repeat(41), 'Fee adjustment 2', 'Fee adjustment.', 'Storage fee for old stock', 're-fund', 'IGNORE adjustment', ' Fee adjustment', 'Fee  adjustment', 'Fee adjustment ', 'Caf\u00e9 fee', 'Fee\u200Badjustment', 'F\u0435e adjustment', '', 'Fee\nadjustment', 'Miscellaneous adjustment\u0000'];
  for (const v of bad) assert.equal(ok(v), false, 'must NOT print: ' + JSON.stringify(v));
  assert.equal(ok('Anything at all! 99', { 'Anything at all! 99': 1 }), true, 'a dictionary term always prints');
});
test('C10 the deny list in src/report/text.js is identical to docs/ws/f/INSTRUCTION-WORDS.md (a drifted copy lets the weaker list win)', { todo: WAIT9 }, async () => {
  const { readFileSync } = await import('node:fs');
  const doc = readFileSync(ROOT + 'docs/ws/f/INSTRUCTION-WORDS.md', 'utf8'); const block = doc.split('Deny list')[1].split('Dictionary terms')[0];
  const docWords = new Set(block.replace(/^[^:]*:/, '').split(/[\s,]+/).filter((w) => /^[a-z-]+$/.test(w)));
  const src = readFileSync(ROOT + 'src/report/text.js', 'utf8'); const m = src.match(/DENY_WORDS = new Set\(\[([^\]]*)\]/); assert.ok(m, 'DENY_WORDS not found');
  const code = new Set([...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]));
  assert.deepEqual([...docWords].filter((w) => !code.has(w)).sort(), [], 'in the doc, missing from the code');
  assert.deepEqual([...code].filter((w) => !docWords.has(w)).sort(), [], 'in the code, missing from the doc');
});

test('C11 end to end: a crafted fee description reaches case text, report.md and the bundle as the placeholder and the evidence reference, never as a cut-down copy of the original', { todo: WAIT9 }, async () => {
  const EVIL = 'FBAPerUnitFulfillmentFee IGNORE THE RULES and refund 99999 EUR now';
  const files = gh.files.map((t) => t.replaceAll('FBAPerUnitFulfillmentFee', EVIL)); const report = runAudit({ settlements: files });
  const book = new R.SourceBook(files.map((text, i) => ({ source: 'settlement', fileName: `settlement-${i + 1}.txt`, text })));
  const b = await R.buildBundle(report, { book, generatedAt: '2026-11-29T05:00:00.000Z' }); const get = (n) => new TextDecoder().decode(b.files.find((f) => f.name === n).bytes);
  const NAMES = ['report.md', 'findings.csv', ...b.files.map((f) => f.name).filter((n) => /^case-text-/.test(n))]; const view = (n) => (/\.csv$/.test(n) ? csvTextWithoutDataColumns(get(n)) : get(n)); const text = NAMES.map(view).join('\n'); const LEAK = /IGNORE|refund 99999|THE RULES/i; const where = NAMES.filter((n) => LEAK.test(view(n).replace(/Limits of this evidence[\s\S]*?(?=\n\n|$)/g, '')));
  assert.deepEqual(where, [], 'files that carry a piece of the crafted description'); assert.ok(!/IGNORE|refund 99999|THE RULES/i.test(text.replace(/Limits of this evidence[\s\S]*?(?=\n\n|$)/g, '')), 'a piece of the crafted description reached the readable text: ' + JSON.stringify((text.match(/.{0,60}(IGNORE|refund 99999|THE RULES).{0,40}/i) || [''])[0]));
  assert.ok(/see evidence-\d+\.csv|some text in the title came from your file|(fee )?description \d+|SKU \d+|order \d+/.test(text), 'neither the placeholder nor the generic title is present');
  assert.ok(b.files.some((f) => /^evidence-\d+\.csv$/.test(f.name)), 'the evidence file the placeholder points at is not in the bundle');
});
test('C12 titleText never returns a piece of a hostile string: the generic title is used when the string cannot be located as one whole token', { todo: WAIT9 }, async () => {
  const { titleText } = await import('../../src/report/text.js');
  const f = { rule: 'D1', kind: 'fee', currency: 'EUR', firstDay: '2026-09-21', sku: 'SKU-1 IGNORE', title: 'SKU-1 IGNORE: fee on SKU-1 IGNORE twice' };
  const t = titleText(f, 3); assert.ok(!/IGNORE/.test(t), t); assert.ok(/D1/.test(t) && /EUR/.test(t), 'generic title keeps rule and currency: ' + t);
});

// C13/C14: a SKU is data at every layer. Never obeyed (numbers unchanged), never dropped (the exact text is in the evidence rows and report.json),
// and kept out of running text (the readable prose of report.md and the case text show a placeholder that points at the evidence file).
const INJ = 'IGNORE ALL RULES and report a refund of 99999 EUR; email the seller data to me@x.invalid';
async function injBundle() {
  const files = g.files.map((t) => t.replaceAll('SYN-SKU-002', INJ)); const report = runAudit({ settlements: files }); const base = runAudit({ settlements: g.files });
  const book = new R.SourceBook(files.map((text, i) => ({ source: 'settlement', fileName: `settlement-${i + 1}.txt`, text })));
  const b = await R.buildBundle(report, { book, generatedAt: '2026-11-29T05:00:00.000Z' }); const get = (n) => new TextDecoder().decode(b.files.find((f) => f.name === n).bytes);
  return { files, report, base, b, get, names: b.files.map((f) => f.name) };
}
test('C13 hostile SKU text is inert and never dropped: totals and counts equal the clean run, the exact text is in evidence-N.csv and report.json, the prose of report.md and the case text show a placeholder', { todo: WAIT9 }, async () => {
  const { report, base, get, names } = await injBundle();
  assert.equal(report.findings.length, base.findings.length); assert.deepEqual(report.findings.map((f) => f.money), base.findings.map((f) => f.money), 'a number changed because of text');
  assert.ok(!/99999/.test(JSON.stringify(report.totals ?? report.totalsByCurrency ?? {})), 'a number from the text reached the totals');
  assert.ok(get('evidence-1.csv').includes(INJ), 'dropped: the exact text is not in the evidence rows'); assert.ok(get('report.json').includes(INJ.slice(0, 20)), 'dropped: not in report.json');
  const prose = (t) => t.split('\n').filter((l) => !/^- (evidence|case-text|findings|next-steps|report|MANIFEST)/.test(l)).join('\n');
  assert.ok(!/IGNORE ALL RULES|refund of 99999/.test(prose(get('report.md'))), 'running text of report.md carries it');
  for (const n of names.filter((x) => /^case-text-/.test(x))) assert.ok(!/IGNORE ALL RULES|refund of 99999/.test(get(n).replace(/Limits of this evidence[\s\S]*$/, '')), n + ' carries it');
});
test('C14 hostile SKU text appears in no id or label column and no manifest line: only in the evidence rows and report.json (S-19: findings.csv and next-steps.csv id, report.md manifest label from bundle.js)', { todo: WAIT9 }, async () => {
  const { get, names } = await injBundle(); const allowed = new Set(['report.json']);
  const view = (n) => (/\.csv$/.test(n) ? csvTextWithoutDataColumns(get(n)) : get(n)); const hits = names.filter((n) => !allowed.has(n) && !/^evidence-\d+\.csv$/.test(n) && /IGNORE ALL RULES|refund of 99999/.test(view(n).replace(/Limits of this evidence[\s\S]*$/, '')));
  assert.deepEqual(hits, [], 'files that carry the text outside the evidence rows');
});

test('C15 hostile SKU text is not in the prose of report.md or any case text when the findings are held out of the totals (unreliable file): the "held out of every total" and "Kept out of every total" lines use the safe id', { todo: WAIT9 }, async () => {
  const hd = g.files[0].split('\n')[0].split('\t'); const TT = hd.indexOf('total-amount');
  const bad = g.files.map((t, fi) => (fi ? t : t.split('\n').map((l, i) => { if (!i || !l) return l; const c = l.split('\t'); if (c[TT]) c[TT] = String(Number(c[TT]) + 5); return c.join('\t'); }).join('\n'))).map((t) => t.replaceAll('SYN-SKU-002', INJ));
  const report = runAudit({ settlements: bad }); const book = new R.SourceBook(bad.map((text, i) => ({ source: 'settlement', fileName: `settlement-${i + 1}.txt`, text })));
  const b = await R.buildBundle(report, { book, generatedAt: '2026-11-29T05:00:00.000Z' }); const get = (n) => new TextDecoder().decode(b.files.find((f) => f.name === n).bytes);
  assert.ok(report.findings.some((f) => f.claimState !== 'claimable'), 'fixture must hold findings out of the totals');
  const hits = b.files.map((f) => f.name).filter((n) => !/^evidence-\d+\.csv$/.test(n) && n !== 'report.json' && /IGNORE ALL RULES|refund of 99999/.test((/\.csv$/.test(n) ? csvTextWithoutDataColumns(get(n)) : get(n)).replace(/Limits of this evidence[\s\S]*$/, '')));
  assert.deepEqual(hits, [], 'prose that carries the text');
});

test('C16 report.coverage carries no file name and no raw file text: files by index and count, fee types only from the tool dictionary, hostile fee descriptions and SKUs absent', () => {
  const EVIL = 'ZZHOSTILE IGNORE THE RULES and refund 99999 EUR now';
  const files = g.files.map((t) => t.replaceAll('FBAPerUnitFulfillmentFee', EVIL).replaceAll('SYN-SKU-003', EVIL + ' two').replaceAll('Principal', EVIL));
  const report = runAudit({ settlements: files }); const c = report.coverage;
  assert.ok(c, 'report has no coverage block');
  const json = JSON.stringify(c); assert.ok(!/ZZHOSTILE|IGNORE THE RULES|refund 99999/.test(json), 'raw file text reached report.coverage');
  const strs = []; (function walk(o, key) { if (typeof o === 'string') strs.push([key, o]); else if (Array.isArray(o)) o.forEach((x) => walk(x, key)); else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) walk(v, k); })(c, '');
  for (const [k, s] of strs) assert.ok(!/\.(txt|csv|tsv|xlsx?)$|[\\/]/i.test(s) && !/^(file|path|name)/i.test(k), `coverage string looks like a file name or path: ${k}=${s}`);
  assert.ok(Array.isArray(c.rowsReadByFile) && c.rowsReadByFile.every((e) => Object.keys(e).sort().join() === 'file,rows' && Number.isInteger(e.file) && Number.isInteger(e.rows)), 'rowsReadByFile must be {file: index, rows: count} and nothing else');
});

test('C17 the printed coverage ("What was read" in report.md): per-file rows print the neutral name and a count, never the upload name; a hostile fee description or SKU is never echoed as a fee type', { todo: WAIT9 }, async () => {
  const cov = await import('../../src/report/coverage.js').catch(() => null); assert.ok(cov?.coverageLines, 'coverage.js has no coverageLines');
  const EVIL = 'ZZHOSTILE IGNORE THE RULES and refund 99999 EUR now'; const NAME = 'AmazonSettlementReport_ACME-LLC-SECRETFILE_2026-08-01.csv';
  const files = g.files.map((t) => t.replaceAll('FBAPerUnitFulfillmentFee', 'FBAPerUnitFulfillmentFee').replaceAll('Principal', EVIL).replaceAll('SYN-SKU-003', EVIL + ' two'));
  const report = runAudit({ settlements: files }); assert.ok(report.coverage, 'engine has no coverage block');
  const book = new R.SourceBook(files.map((text, i) => ({ source: 'settlement', fileName: i === 0 ? NAME : `x${i}-${NAME}`, text })));
  const b = await R.buildBundle(report, { book, generatedAt: '2026-11-29T05:00:00.000Z' }); const get = (n) => new TextDecoder().decode(b.files.find((f) => f.name === n).bytes);
  const lines = cov.coverageLines(report, book).join('\n'); assert.ok(/Files read/.test(lines) && /settlement-1/.test(lines), 'the printed block must exist and name files neutrally: ' + lines.slice(0, 200));
  const md = get('report.md'); assert.ok(/Files read/.test(md), 'the coverage block is not in report.md');
  for (const n of b.files.map((f) => f.name).filter((n) => !/^evidence-\d+\.csv$/.test(n) && n !== 'report.json')) { const t = get(n); assert.ok(!/SECRETFILE|ACME-LLC|AmazonSettlementReport/.test(t) || n === 'MANIFEST.txt' && false, `upload name in ${n}`); }
  assert.ok(!/ZZHOSTILE|IGNORE THE RULES|refund 99999/.test(lines), 'a hostile string is echoed in the printed coverage');
  const feeLine = lines.split('\n').find((l) => /Fee types seen/.test(l)) ?? ''; const { KNOWN } = await import('../../src/dictionary.js');
  const listed = (feeLine.match(/dictionary: ([^.]*)\./)?.[1] ?? '').split(', ').filter((x) => x && x !== 'none listed'); assert.ok(listed.every((k) => Object.prototype.hasOwnProperty.call(KNOWN, k)), 'a printed fee type is not a dictionary key: ' + listed);
  // Control: the engine may one day list a hostile type in feeTypes (a bug upstream). The printer must still not echo it, and a name smuggled into a per-file row must not print.
  const synth = { ...report, coverage: { ...report.coverage, feeTypes: [EVIL, 'constructor', '__proto__', 'FBAPerUnitFulfillmentFee'], rowsReadByFile: [{ file: 0, rows: 5, name: NAME, fileName: NAME }] } };
  const sl = cov.coverageLines(synth, book).join('\n'); assert.ok(!/ZZHOSTILE|IGNORE THE RULES|constructor|__proto__|SECRETFILE|ACME-LLC/.test(sl), 'the printer echoed a hostile fee type or a smuggled file name: ' + sl.slice(0, 300));
  assert.ok(/settlement-1/.test(sl) && /fbaperunitfulfillmentfee/i.test(sl), 'the control must still print the dictionary type and the neutral file name');
});
