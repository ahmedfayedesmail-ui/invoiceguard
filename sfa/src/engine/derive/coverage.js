// derive/coverage: what the run looked at, in counts a seller can read. Separates "checked and clean" from "not looked at".
// Pure counting over rows the engine already holds. No rule is re-run and no rate or rule is assumed.
// Seller-visible labels: what was examined, never what was found. No verdict words.
export const RULE_LABELS = Object.freeze({
  D1: 'Per-unit fee changes on one SKU', D2: 'Same-day fee changes across many SKUs', D3: 'Dimensions and weight, Fee Preview against your declared values',
  D4: 'Charged fee against the Fee Preview estimate', D5: 'Referral rate at a similar price', D6: 'Surcharge recomputed from your inputs',
  D7: 'Lines we could not classify or attribute', D8: 'Identical repeated lines', D9: 'Size tier crossing from a fee table you supplied',
  D10: 'Refund fee that was not given back',
});
// Decision 2 (parent, 22:38): humans get words, machines get codes, and the two must never disagree about which rule it is, so
// both come from RULE_LABELS above rather than being written by hand anywhere. A rule with no label falls back to its code, so a
// new rule is never silently lost from the client text while it waits for a label.
export const ruleWords = (rule) => (rule == null ? 'a check this report does not name' : (RULE_LABELS[rule] ?? String(rule)));
// One fixed sentence per pack disposition. reason is never null: every entry in packs carries its sentence, written here, never composed by a consumer from the code.
const num = (v) => String(+Number(v).toFixed(4));
/** Per rule: what the check can and cannot see. Composed from the parameters in force, so the text cannot drift from the check. Plain seller language, rendered verbatim. */
export const GATE_LIMITS = ['Two findings are treated as counting the same charge when they cite the same row of your file. A second finding on the same charge that cites a different row would not be caught.'];
export const LIMITS = {
  D1: (p) => [`A new fee level must last at least ${p.minRun} rows to count, so a step across fewer rows would not show.`, `A SKU needs at least ${p.minBase} earlier rows at its old level before a step can be seen.`, `A change under ${num(p.stepPct)} percent or ${num(p.stepAbs)} per unit is not treated as a step.`, 'A fee line that changes its name part way through is not compared with the line it replaced, so a change across the rename would not show.', 'A change near the end of one file may have too few later rows to establish a step. If there are no later rows at the new level, no change can be located; load adjacent periods together.', 'Fee lines with no SKU are not followed over time. They are listed with their amount under unclassified lines.'],
  D2: (p) => [`An account-wide change is only listed when at least ${p.globalMinSkus} SKUs step by a similar percentage on the same day.`],
  D3: (p) => ['Only SKUs that appear in both the Fee Preview and your declared dimensions are compared.', `A difference under ${num(p.dimTolPct)} percent is not listed.`],
  D4: (p) => ['Only SKUs that appear in the Fee Preview with an expected fee are compared.', `A gap under ${num(p.previewTolPct)} percent or ${num(p.previewTolAbs)} per unit is not listed.`, 'A Fee Preview row is only compared with settlement lines of the same marketplace. A row for another marketplace is not compared.'],
  D5: (p) => [`The ${num(p.refStepPts)} percentage-point setting is a statistical candidate threshold with a rounding allowance. It is not a minimum true-rate increase. Smaller true changes can be listed, and at low item prices a line can be listed even when the rate has not changed.`, `At least ${p.minBase} earlier and ${p.minRun} later priced order lines are needed. A period-edge change may have too few later rows; load adjacent periods together. With no rows at a new rate, no change can be located.`, 'The referral category is not in a settlement file, so this check can only hold a change for review. It never clears a fee.'],
  D6: (p) => ['Only the surcharge pattern, rate and start date you entered are checked. We have not verified that rate.', `A gap under ${num(p.surchargeTolAbs)} per line is not listed.`],
  D7: () => ['Only the rows that could be read are listed. Rows a file could not read are counted separately under rows skipped.'],
  D8: () => ['Lines are called identical only when the order, item, shipment, SKU, type, description, amount, date, quantity and currency all match. Lines that differ in any of these are not matched.'],
  D9: () => ['This check needs a Fee Preview, your declared dimensions and a fee table you supplied. Its figure is an estimate from that table.', 'A Fee Preview row is only compared with settlement lines of the same marketplace. A row for another marketplace is not compared.'],
};
export const PACK_SENTENCES = Object.freeze({
  selected: 'This fee table was used by the size tier check on the files in this run.',
  valid_not_used: 'This fee table is valid for these files, but the check that reads it did not run (it needs a Fee Preview file and declared dimensions).',
  out_of_period: 'This fee table does not cover the dates in these files, so it was not used.',
  held: 'This fee table was not accepted (it is incomplete, or it does not match the marketplace or currency of these files), so it was not used.',
  not_selected: 'A fee table was available but was not chosen for these files.',
});
const UNIT = {
  D1: ['fee lines with SKU, quantity and date', (c) => c.fee.length],
  D2: ['fee lines with SKU, quantity and date', (c) => c.fee.length],
  D3: ['fee lines with SKU, quantity and date', (c) => c.fee.length],
  D4: ['fee lines with SKU, quantity and date', (c) => c.fee.length],
  D6: ['fee lines with SKU, quantity and date', (c) => c.fee.length],
  D9: ['per-unit fee lines', (c, all) => all.filter((x) => x.cls === 'fba_fee' && /perunit/i.test(x.desc ?? '')).length],
  D5: ['rows of the item-price class', (c, all) => all.filter((x) => x.cls === 'item_price').length],
  D7: ['rows read', (c, all) => all.length],
  D8: ['rows with an order id', (c, all) => all.filter((x) => x.orderId).length],
};
import { plainToken, pl, DEFAULTS } from '../shared.js';
import { validatePack } from '../../rulepack.js';
import { isFulfilmentPack } from './pack.js';
export function buildCoverage(c, findings, stateOf = () => null) {
  const listed = !Array.isArray(c.input?.rulePack) ? [] : c.input.rulePack.map((x) => { let o = x; if (typeof o === 'string') { try { o = JSON.parse(o); } catch { o = null; } } const stores = c.mkts?.length ? c.mkts : ['']; const vs = o && typeof o === 'object' ? [...new Set(c.input.asOf ? [c.input.asOf] : c.all.map((r) => r.day).filter(Boolean))].flatMap((d) => stores.map((m) => validatePack(o, d, [m]))) : []; const ok = vs.some((v) => v.ok); return { o, ok, disp: ok && isFulfilmentPack(o) && (c.health.rulesRun ?? []).includes('D9') ? 'selected' : ok ? 'valid_not_used' : vs.some((v) => v.code === 'PACK_OUT_OF_PERIOD') ? 'out_of_period' : 'held' }; });
  const { all, health } = c; const days = all.map((x) => x.day).filter((d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  const skus = new Set(all.map((x) => x.sku).filter(Boolean));
  const feeTypes = [...new Set(all.filter((x) => x.cls === 'fba_fee').map((x) => x.desc))].sort();
  const classes = {}; for (const x of all) classes[x.cls ?? 'unclassified'] = (classes[x.cls ?? 'unclassified'] ?? 0) + 1;
  const ran = new Set(health.rulesRun.map((r) => (typeof r === 'string' ? r : r.rule ?? r.id))); const notRan = new Map();
  for (const n of health.rulesNotRun) for (const r of n.rules ?? [n.rule]) notRan.set(r, n.reason);
  const perRule = ['D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9'].map((rule) => {
    const fs = findings.filter((f) => f.rule === rule); const u = UNIT[rule];
    const row = { rule, label: RULE_LABELS[rule], ran: ran.has(rule), flagged: fs.length, flaggedByState: {} };
    for (const f of fs) { const s = stateOf(f); row.flaggedByState[s] = (row.flaggedByState[s] ?? 0) + 1; }
    if (row.ran && u) { row.examined = u[1](c, all); row.unit = u[0]; } else if (row.ran) { row.examined = null; row.unit = 'not counted for this rule'; }
    if (!row.ran) row.reasonNotRun = notRan.get(rule) ?? 'not run';
    // status carries the difference between "did not run" and "ran": not_run | flagged | nothing_flagged | nothing_to_examine. The sentence below never says "checked" or "ran" and never repeats the numbers; the consumer prints examined and flagged beside it.
    row.status = !row.ran ? 'not_run' : fs.length > 0 ? 'flagged' : row.examined === 0 ? 'nothing_to_examine' : 'nothing_flagged';
    row.cleanOrEmpty = row.status !== 'nothing_flagged' && row.status !== 'nothing_to_examine' ? null : rule === 'D7' ? (row.status === 'nothing_to_examine' ? 'no rows to read' : 'no unclassified lines among the rows read') : row.status === 'nothing_to_examine' ? 'nothing to examine' : 'no difference found in the rows it could read';
    row.limits = LIMITS[rule](c.p ?? DEFAULTS); if (rule === 'D1' && (c.shortChangeSeries ?? 0) > 0) row.limits.push(`${pl(c.shortChangeSeries, 'fee line', 'fee lines')} in your files had a change that lasted fewer than ${(c.p ?? DEFAULTS).minRun} rows and then went back. ${c.shortChangeSeries === 1 ? 'It is' : 'They are'} counted here and not listed as a finding.`); // what this check looked at and what it cannot see, in seller language, from the run's own parameters
    return row;
  });
  const skipOf = (f) => { const s = f.skipped ?? {}; const total = (s.badAmount || 0) + (s.badDate || 0) + (s.ambiguousDate || 0) + (s.shortLine || 0) + (s.longLine || 0); return { file: f.file, ...s, total }; };
  const rowsSkippedByFile = health.files.map(skipOf).filter((x) => x.total > 0);
  return {
    filesRead: health.files.length, rowsReadByFile: health.files.map((f) => ({ file: f.file, rows: f.rows })), rowsRead: health.files.reduce((a, f) => a + (f.rows || 0), 0),
    rowsSkipped: rowsSkippedByFile.reduce((a, x) => a + x.total, 0), rowsSkippedByFile, // rows a file could not read, with reasons: no silent data loss
    dateRange: days.length ? { first: days[0], last: days[days.length - 1], note: 'earliest and latest posted day on the rows read' } : null,
    shortChanges: { series: c.shortChangeSeries ?? 0, minRows: (c.p ?? DEFAULTS).minRun, renameDetected: false, note: 'Counts fee lines with a change shorter than the minimum run that went back. A fee line that is renamed part way through cannot be detected from the file, so renames are never counted here.' },
    belowThreshold: { byCurrency: Object.fromEntries([...(c.belowThreshold ?? new Map())].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([cur, n]) => [cur, { series: n }])), unknownCurrencySeries: c.belowThresholdUnknownCurrency ?? 0, items: (c.belowThresholdItems ?? []).slice(0, 20), itemsTotal: (c.belowThresholdItems ?? []).length, thresholds: { percent: c.p.stepPct, amount: c.p.stepAbs }, note: 'Series where the per-unit fee moved by less than the step threshold. They are counted here and never flagged.' },
    gateLimits: GATE_LIMITS, distinctSkus: skus.size, skusWithEnoughData: c.activeSkus?.size ?? 0, distinctFeeTypes: feeTypes.length, feeTypes, rowsByClass: classes, perRule,
    // The period the loaded rate tables cover (earliest validFrom to latest validTo of the packs that applied). Absent, never a pair of nulls, when no pack applied.
    // What this run was audited against, from what the run did. packs lists every rate table the run was GIVEN, never a directory listing. Dispositions: selected, valid_not_used, out_of_period, held.
    run: { marketplaces: c.mkts ?? [], currencies: c.curs ?? [], dateRange: days.length ? { first: days[0], last: days[days.length - 1] } : null, packSelection: 'seller_supplied_only', bundledFeeTablesConsulted: false },
    packs: (() => { const raw = c.input?.rulePack; if (raw == null || raw === '') return [];
      if (Array.isArray(raw)) return listed.map((e, i) => ({ id: e.o?.id ? plainToken(String(e.o.id).slice(0, 80), `fee table ${i + 1}`) : null, label: 'Fee table you supplied', disposition: e.disp, usedBy: e.disp === 'selected' ? ['D9'] : [], validFrom: e.ok ? e.o.validFrom ?? null : null, validTo: e.ok ? e.o.validTo ?? null : null, reason: PACK_SENTENCES[e.disp] })); let id = null; try { const o = typeof raw === 'string' ? JSON.parse(raw) : raw; id = o?.id ? String(o.id).slice(0, 80) : null; } catch { /* unparseable: id stays null */ }
      if (c.packV?.ok) { const used = (health.rulesRun ?? []).includes('D9'); return [{ id: id == null && !c.packV.pack.id ? null : plainToken(String(c.packV.pack.id || id), 'fee table 1'), label: 'Fee table you supplied', disposition: used ? 'selected' : 'valid_not_used', usedBy: used ? ['D9'] : [], validFrom: c.packV.pack.validFrom ?? null, validTo: c.packV.pack.validTo ?? null, reason: PACK_SENTENCES[used ? 'selected' : 'valid_not_used'] }]; }
      { const d = c.packV?.code === 'PACK_OUT_OF_PERIOD' ? 'out_of_period' : 'held'; return [{ id: id == null ? null : plainToken(id, 'fee table 1'), label: 'Fee table you supplied', disposition: d, usedBy: [], validFrom: null, validTo: null, reason: PACK_SENTENCES[d] }]; } })(),
    // The packs this run actually reached: loaded, valid for the files' dates, and read by a rule that ran. A pack that was only held is not listed.
    packsReached: Array.isArray(c.input?.rulePack) ? listed.filter((e) => e.disp === 'selected').map((e) => ({ id: e.o.id, validFrom: e.o.validFrom ?? null, validTo: e.o.validTo ?? null, usedBy: ['D9'] })) : c.packV?.ok && (health.rulesRun ?? []).includes('D9') ? [{ id: c.packV.pack.id, validFrom: c.packV.pack.validFrom ?? null, validTo: c.packV.pack.validTo ?? null, usedBy: ['D9'] }] : [],
    ...(Array.isArray(c.input?.rulePack) ? (() => { const r = listed.filter((e) => e.disp === 'selected' && e.o.validFrom && e.o.validTo); return r.length ? { rulesPeriod: { from: r.map((e) => e.o.validFrom).sort()[0], to: r.map((e) => e.o.validTo).sort().pop() } } : {}; })() : c.packV?.ok && c.packV.pack.validFrom && c.packV.pack.validTo ? { rulesPeriod: { from: c.packV.pack.validFrom, to: c.packV.pack.validTo } } : {}),
  };
}
