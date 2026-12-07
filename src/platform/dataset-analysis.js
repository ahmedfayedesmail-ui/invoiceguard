// One submitted dataset -> one result envelope (docs/platform/FINDINGS-CONTRACT.md, frozen v1).
// Integrity guard runs on the path of EVERY dataset, before the audit, net revenue or process view.
import { createHash } from 'node:crypto';
import { parseSettlement, runAudit, toMinor, exponentOf } from '../../sfa/src/index.js';
import { importOcel2Json } from '../../sfa/process/ocel/process-ocel2-adapter.js';
import { generate } from '../../sfa/gen/generate.js';
import { computeNetRevenue, auditFinances, generateDataset as generateFinanceDataset } from '../../sfa/process/finance/index.js';

export const DATASET_SCHEMA = 'invoiceguard.analysis-result.v1';
export const DATASET_FILE_LIMIT = 8;
export const DATASET_EVENT_LIMIT = 50_000;
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };

/**
 * Guard for an OCEL 2.0 document. The engine silently keeps events that share an id and keeps links to undeclared
 * objects, so we check both here. Returns issues; `blocking` ones mean the dataset is refused.
 * @param {{strictRefs?: boolean}} opts strictRefs: a dangling link is blocking (user-supplied OCEL) instead of excluded (built from settlement rows).
 */
export function checkOcelIntegrity(doc, { strictRefs = false } = {}) {
  const issues = [];
  const objects = new Set((doc?.objects ?? []).map((o) => o?.id));
  const seen = new Map();
  const dupIds = new Set();
  for (const e of doc?.events ?? []) { seen.set(e.id, (seen.get(e.id) ?? 0) + 1); if (seen.get(e.id) > 1) dupIds.add(e.id); }
  if (dupIds.size) {
    issues.push({
      code: 'DUPLICATE_EVENT_ID', severity: 'blocking', handling: 'refused', ids: [...dupIds].slice(0, 50),
      message: `${dupIds.size} money movement${dupIds.size === 1 ? ' appears' : 's appear'} more than once in the file with identical settlement, order, item, type, description, amount and time. Nothing was analysed, because counting a repeated movement once or twice changes the totals. Remove the repeats or confirm they are separate movements.`
    });
  }
  const dangling = [];
  for (const e of doc?.events ?? []) for (const r of e.relationships ?? []) if (!objects.has(r?.objectId)) dangling.push({ eventId: e.id, objectId: r?.objectId });
  if (dangling.length) {
    const objs = [...new Set(dangling.map((d) => String(d.objectId)))];
    issues.push({
      code: 'DANGLING_OBJECT_REF', severity: strictRefs ? 'blocking' : 'warning', handling: strictRefs ? 'refused' : 'flagged_and_excluded',
      ids: objs.slice(0, 50),
      message: strictRefs
        ? `${dangling.length} link${dangling.length === 1 ? '' : 's'} point to ${objs.length} object${objs.length === 1 ? '' : 's'} that no row declares. Nothing was analysed.`
        : `${dangling.length} link${dangling.length === 1 ? '' : 's'} pointed to ${objs.length} object${objs.length === 1 ? '' : 's'} that no row in this file declares (for example a refund for an order sold before this file starts). Those links were left out of the process view; the money rows themselves were kept.`
    });
  }
  return { issues, dangling, duplicateIds: [...dupIds] };
}

function eventsFromRows(rows) {
  const objects = new Map();
  const declared = new Set(rows.filter((r) => r.type === 'Order' && r.orderId).map((r) => r.orderId));
  const events = [];
  const add = (type, id) => { if (id && !objects.has(`${type}:${id}`)) objects.set(`${type}:${id}`, { id: `${type}:${id}`, type, attributes: [] }); return `${type}:${id}`; };
  for (const r of rows) {
    const rel = [];
    if (r.settlementId) rel.push({ objectId: add('settlement', r.settlementId), qualifier: 'in' });
    if (r.orderId) { const oid = `order:${r.orderId}`; if (declared.has(r.orderId)) add('order', r.orderId); rel.push({ objectId: oid, qualifier: 'about' }); }
    if (r.sku) rel.push({ objectId: add('sku', r.sku), qualifier: 'of' });
    // event id = business key of the money movement, so a repeated movement collides and is caught by the guard
    const key = [r.settlementId, r.orderId, r.orderItemCode, r.adjustmentItemId, r.shipmentId, r.sku, r.amountType, r.desc, r.amount, r.t].join('|');
    const time = r.t ? new Date(r.t).toISOString() : (r.day ? `${r.day}T00:00:00Z` : null);
    if (!time || !rel.length) continue;
    events.push({ id: 'ev-' + createHash('sha256').update(key).digest('hex').slice(0, 20), type: `${r.amountType || 'Row'}:${r.desc || r.type || ''}`.slice(0, 120), time, attributes: [{ name: 'amount', value: String(r.amount) }, { name: 'line', value: String(r.line) }], relationships: rel });
  }
  const types = [...new Set(events.map((e) => e.type))];
  return {
    eventTypes: (types.length ? types : ['none']).map((name) => ({ name, attributes: [{ name: 'amount', type: 'string' }, { name: 'line', type: 'string' }] })),
    objectTypes: ['settlement', 'order', 'sku'].map((name) => ({ name, attributes: [] })),
    events, objects: [...objects.values()]
  };
}


/** @param {{files:{name?:string,text:string}[], synthetic?:boolean, feePreview?:any, declared?:any, caseObjectType?:string}} input */
export async function analyzeDataset(input, { syntheticOverride } = {}) {
  const files = input?.files;
  if (!Array.isArray(files) || !files.length || files.length > DATASET_FILE_LIMIT || files.some((f) => typeof f?.text !== 'string' || !f.text)) fail(`files must be 1 to ${DATASET_FILE_LIMIT} items of {name, text}.`);
  const synthetic = syntheticOverride ?? (input.synthetic === true);
  const sha256 = createHash('sha256').update(files.map((f) => f.text).join('\u0000')).digest('hex');
  const parsed = files.map((f, i) => parseSettlement(f.text, { file: i, fileName: f.name ?? '' }));
  const rows = parsed.flatMap((p) => p.rows ?? []);
  const currencies = [...new Set(rows.map((r) => r.currency).filter(Boolean))];
  const days = rows.map((r) => r.day).filter(Boolean).sort();
  const result = {
    schema: DATASET_SCHEMA,
    dataset: {
      id: sha256.slice(0, 16), synthetic, label: synthetic ? 'SYNTHETIC generated data' : 'SELLER SUPPLIED',
      validated: synthetic ? 'generated sample data' : 'not yet validated on real-world files',
      currency: currencies.length === 1 ? currencies[0] : null, currencies,
      periodStart: days[0] ?? null, periodEnd: days.at(-1) ?? null, rowCount: rows.length, sha256,
      files: files.map((f, i) => ({ name: f.name ?? `file-${i + 1}.txt`, rowCount: parsed[i]?.rows?.length ?? 0 }))
    },
    integrity: [], refused: null,
    settlementAudit: { ran: false, notRun: [] },
    netRevenue: { ran: false, reason: 'Net revenue was not calculated for this file.' },
    process: { ran: false, comparable: false },
    findings: []
  };
  const REFUSAL_TEXT = { DUPLICATE_EVENT_ID: 'A money movement appears more than once and the file does not prove it is a double listing.', DANGLING_OBJECT_REF: 'Some lines point to orders or documents that the file does not contain.', NO_READABLE_ROWS: 'No settlement lines could be read from the file.' };
  const UNLOCK_TEXT = { DUPLICATE_EVENT_ID: 'Remove the repeated lines, or download a fresh copy of the settlement report from Seller Central, and submit it again.', DANGLING_OBJECT_REF: 'Include the missing orders or documents in the file and submit it again.', NO_READABLE_ROWS: 'Submit a Flat File V2 settlement report as a tab-separated text file.' };
  const refuse = (r, why) => { const code = String(why).replace(/^refused: /, ''); const reason = REFUSAL_TEXT[code] ?? 'The file was refused before any check ran.';
    r.settlementAudit = { ran: false, notRun: [{ rules: ['all'], reason, whatWouldUnlockIt: UNLOCK_TEXT[code] ?? 'Fix the problem named above and submit the file again.' }] };
    r.netRevenue = { ran: false, reason: 'Net revenue was not calculated because the file was refused. ' + (UNLOCK_TEXT[code] ?? '') };
    r.process = { ran: false, comparable: false, reason: 'The process view was not built because the file was refused.' }; r.findings = []; return r; };
  if (!rows.length) {
    result.integrity.push({ code: 'NO_READABLE_ROWS', severity: 'blocking', handling: 'refused', ids: [], message: 'No settlement rows could be read from the file(s). Nothing was analysed.' });
    result.refused = { code: 'NO_READABLE_ROWS' };
    return refuse(result, 'refused: NO_READABLE_ROWS');
  }
  if (rows.length > DATASET_EVENT_LIMIT) fail(`Dataset exceeds ${DATASET_EVENT_LIMIT} rows.`, 413);
  const doc = eventsFromRows(rows);
  const guard = checkOcelIntegrity(doc);
  result.integrity = guard.issues;
  for (const [i, p] of parsed.entries()) {
    const n = p.stats?.collapsedDuplicates ?? 0;
    if (n > 0) result.integrity.push({ code: 'DUPLICATE_EVENT_ID', severity: 'warning', handling: 'flagged_and_excluded', ids: [files[i].name ?? `file-${i}.txt`], message: `${n} line${n === 1 ? ' is' : 's are'} an exact repeat of another line in ${files[i].name ?? `file ${i + 1}`}. Each was counted once, because the settlement adds up to its stated total only without the repeat${n === 1 ? '' : 's'}. Check that it was not a real second movement.` });
  }
  const blocking = guard.issues.find((i) => i.severity === 'blocking');
  if (blocking) { result.refused = { code: blocking.code }; return refuse(result, `refused: ${blocking.code}`); }
  if (guard.dangling.length) { // exclude the dangling links, keep the events
    const bad = new Set(guard.dangling.map((d) => d.eventId + '\u0000' + d.objectId));
    for (const e of doc.events) e.relationships = e.relationships.filter((r) => !bad.has(e.id + '\u0000' + r.objectId));
    doc.events = doc.events.filter((e) => e.relationships.length);
  }
  // Financial-document checks (allocation, reconciliation, duplicates, dangling) when the caller supplies the documents.
  // They run on a seller's own data too: the result carries the "not yet validated on real-world files" label, and no
  // finding from a real dataset can come back claimable.
  const financeNotRun = [];
  const sellerInvoices = Array.isArray(input.sellerInvoices) ? input.sellerInvoices : [];
  const fin = input.financeDataset ?? (sellerInvoices.length
    ? {
        invoices: sellerInvoices.map((v) => ({ ...v, currency: v.currency ?? (currencies.length === 1 ? currencies[0] : null) })),
        payments: [], bankTransactions: [], events: [],
        settlements: settlementTotals(rows).map((t) => ({ id: t.settlementId, currency: t.currency, periodStart: t.periodStart, periodEnd: t.periodEnd })),
        settlementLines: rows.map((r) => ({
          line: r.line, file: r.file, kind: lineKind(r), orderId: r.orderId || null, invoiceId: null,
          amountMinor: toMinor(Number(r.amount) || 0, r.currency ?? 'EUR'), feeType: r.amountType || null,
          description: r.desc || '', excerpt: [r.orderId, r.amountType, r.desc, r.amount].filter((x) => x !== undefined && x !== '').join(' | ')
        }))
      }
    : null);
  result.sources = {
    settlementFiles: files.length ? `uploaded: ${files.length} file(s)` : 'none',
    invoices: sellerInvoices.length ? `your account: ${sellerInvoices.length} stored invoice(s)` : (input.financeDataset ? 'included in the dataset' : 'none on file'),
    payments: input.financeDataset?.payments?.length ? 'included in the dataset' : 'none: this account stores no payment records yet'
  };
  if (fin) {
    const fa = auditFinances(
      { ...fin, meta: { ...(fin.meta ?? {}), synthetic: true, label: synthetic ? 'SYNTHETIC generated data' : 'SELLER SUPPLIED' } },
      { parsedSettlements: parsed, allowUnlabelled: !synthetic }
    );
    result.integrity.push(...fa.integrity.map((i) => ({ code: i.code, severity: i.severity, message: i.message, ids: i.ids ?? [], handling: i.handling })));
    const fblock = fa.integrity.find((i) => i.severity === 'blocking');
    if (fblock) { result.refused = { code: fblock.code }; return refuse(result, `refused: ${fblock.code}`); }
    Object.assign(result, { totals: fa.totals, allocation: fa.allocation, reconciliation: fa.reconciliation });
    result.findings.push(...fa.findings.map((f) => (synthetic ? f : { ...f, status: f.status === 'claimable' ? 'needs_review' : f.status })));
    if (!fin.payments?.length) {
      financeNotRun.push({ rules: ['FIN-ALLOC'], reason: 'No payment records were available for this account, so nothing was matched against payments.', whatWouldUnlockIt: 'Payments are not stored in this account yet; until they are, matching runs against your issued invoices only.' });
    }
  }
  const audit = runAudit({ settlements: files.map((f, i) => ({ name: f.name ?? `file-${i}.txt`, text: f.text })), feePreview: input.feePreview, declared: input.declared });
  const settlements = settlementTotals(rows);
  if (!audit.ok) {
    result.settlementAudit = { ran: false, settlements, notRun: [{ rules: ['all'], reason: String(audit.message ?? 'The fee audit could not run on this file.'), whatWouldUnlockIt: 'Submit a Flat V2 settlement report as a tab-separated text file.' }] };
  } else {
    result.settlementAudit = { ran: true, settlements, notRun: [...(audit.health?.rulesNotRun ?? []), ...financeNotRun] };
    result.findings = [...result.findings, ...(audit.findings ?? []).map((f) => toFinding(f, rows))];
  }
  const nr = computeNetRevenue(parsed);
  const multi = nr.total?.amount === null || nr.total?.amount === undefined;
  result.netRevenue = {
    ran: true,
    total: nr.total, // Money { amount, currency } as the finance lane returns it; amount is null for several currencies, with totalByCurrency
    residual: nr.residual, reconciles: nr.reconciles === true,
    multiCurrency: multi,
    ...(multi ? { note: 'The file(s) contain more than one currency. Currencies are never added together, so no single total is given; see totalByCurrency.' } : {}),
    issues: nr.issues ?? []
  };
  result.netRevenueDetail = nr;
  try {
    const oc = importOcel2Json(doc, { caseObjectType: null, maxEvents: DATASET_EVENT_LIMIT, maxObjects: 50_000, maxRelationships: 200_000, maxAttributes: 400_000 });
    result.process = { ran: true, comparable: false, status: oc.status, eventCount: doc.events.length, objectCount: doc.objects.length, reason: 'Object-centric view only; no case notion is guessed.', objectCentric: { status: oc.status, summary: oc.summary ?? null } };
  } catch (err) { result.process = { ran: false, comparable: false, reason: String(err.message ?? err) }; }
  return result;
}

/**
 * What the settlement itself says, per settlement id, as the report writes it: money in (gross), fees and refunds
 * (negative), and the net the rows add up to.
 */
export function settlementTotals(rows) {
  const byId = new Map();
  for (const r of rows) {
    const id = r.settlementId ?? 'unknown';
    let t = byId.get(id);
    if (!t) { t = { settlementId: id, currency: r.currency ?? null, periodStart: null, periodEnd: null, grossMinor: 0, feesMinor: 0, refundsMinor: 0, rowCount: 0 }; byId.set(id, t); }
    const cur = r.currency ?? t.currency ?? 'EUR';
    const minor = toMinor(Number(r.amount) || 0, cur);
    if (r.type === 'Refund') t.refundsMinor += minor;
    else if (minor < 0) t.feesMinor += minor;
    else t.grossMinor += minor;
    if (r.day && (!t.periodStart || r.day < t.periodStart)) t.periodStart = r.day;
    if (r.day && (!t.periodEnd || r.day > t.periodEnd)) t.periodEnd = r.day;
    t.rowCount += 1;
  }
  return [...byId.values()].map((t) => {
    const cur = t.currency ?? 'EUR';
    const net = t.grossMinor + t.feesMinor + t.refundsMinor;
    return {
      settlementId: t.settlementId, currency: t.currency, periodStart: t.periodStart, periodEnd: t.periodEnd, rowCount: t.rowCount,
      gross: fmt(t.grossMinor / 10 ** exponentOf(cur), cur), fees: fmt(t.feesMinor / 10 ** exponentOf(cur), cur),
      refunds: fmt(t.refundsMinor / 10 ** exponentOf(cur), cur), net: fmt(net / 10 ** exponentOf(cur), cur)
    };
  });
}

// One plain next step per finding kind. Written for the person who has to act, not for an engineer.
const ACTION_BY_KIND = {
  sku_fee_step: 'Check Seller Central for an announced fee change on these dates; if there is none, ask Amazon to review the difference.',
  referral_rate_step: 'Check whether Amazon announced a commission change for this category on this date, and ask for a review if it did not.',
  schedule_change: 'Check the fee schedule for this date; if the change was not announced, ask Amazon to review it.',
  surcharge_mismatch: 'Compare the surcharge with the rate and source you entered, and ask Amazon to review the difference if it does not match.',
  fee_reversal: 'Check that the fee reversal belongs to this order line before counting it, and keep the report with the reversal.',
  refund_fee_not_refunded: 'Ask Amazon to refund the fee that was charged on the returned order.',
  refund_charge: 'Check the refund against the order it names before acting on it.',
  unclassified_lines: 'Look at these lines yourself: the amount name is not one this tool recognises, so nothing was concluded about them.',
  tier_crossing: 'Measure the item and confirm the size tier before acting; this figure is an estimate only.',
  dimension_mismatch: 'Check the dimensions and weight you entered against the product, then ask Amazon to review the fee.',
  charged_vs_preview: 'Compare the fee charged with the fee preview for this period and ask Amazon to review the difference.',
  identical_lines: 'Confirm whether the repeated lines are one movement listed twice or two real movements before acting.',
  duplicate_event_id: 'Remove the repeated line, or confirm it is a real second movement, and submit the file again.',
  duplicate_movement: 'Check the bank statement or settlement for one movement listed twice before acting.',
  dangling_reference: 'Find the missing order, invoice or bank line this refers to, then run the check again.',
  invoice_not_in_settlement: 'Check whether this invoice was settled in another period before treating it as unpaid.',
  invoice_overpaid: 'Check the payments applied to this invoice and refund or credit the extra if it is real.',
  payment_target_missing: 'Find the invoice this payment was for, or record it as money received but not yet applied.',
  payment_split_exceeds_payment: 'Correct the payment amounts so they do not add up to more than the payment itself.',
  payment_currency_mismatch: 'Check the currency of this payment against the invoice; nothing was converted or applied.',
  settlement_line_without_invoice: 'Check whether this line needs an invoice before filing it.',
  movement_invoice: 'Check whether this movement is the same one recorded elsewhere before counting it.',
  movement_settlement: 'Check whether this movement is the same one recorded elsewhere before counting it.',
  line_settlement: 'Check the settlement line this refers to; it is missing from the file.'
};
const actionFor = (kind) => ACTION_BY_KIND[kind] ?? 'Open the rows listed as evidence, check them against your own records, and ask Amazon to review if they do not match.';

// The settlement row's own kind, as the reconciliation check names them.
const lineKind = (r) => (r.type === 'Refund' ? 'refund' : r.type === 'Adjustment' ? 'adjustment' : r.amountType === 'ItemFees' ? 'fee' : 'order');
const fmt = (n, cur) => (toMinor(n, cur) / 10 ** exponentOf(cur)).toFixed(exponentOf(cur));
const CONF = { consistent: 'medium', strong: 'high', weak: 'low' };
function toFinding(f, rows) {
  // Adapter from the sfa finding to the frozen contract. Fields sfa does not carry stay explicit, never invented.
  const byRef = new Map(rows.map((r) => [`${r.file}:${r.line}`, r]));
  const refs = (f.refs ?? []).slice(0, 20);
  const evRows = refs.map((r) => { const row = byRef.get(`${r.file}:${r.line}`); return { file: row?.fileName || `file ${r.file}`, line: r.line, excerpt: row ? [row.orderId, row.sku, row.amountType, row.desc, row.amount].filter((x) => x !== undefined && x !== '').join(' | ') : '' }; });
  const orderIds = [...new Set(refs.map((r) => byRef.get(`${r.file}:${r.line}`)?.orderId).filter(Boolean))];
  const cur = f.currency ?? 'EUR';
  const amount = typeof f.money === 'number' ? f.money : null;
  return {
    id: createHash('sha256').update(String(f.id ?? f.rule ?? '') + orderIds.join(',')).digest('hex').slice(0, 16),
    kind: String(f.kind ?? f.rule ?? 'finding'),
    title: String(f.title ?? 'Finding'),
    action: actionFor(String(f.kind ?? f.rule ?? '')),
    status: 'needs_review', // file-internal evidence only; never claimable without a published-rate comparison
    money: { amount: amount === null ? null : fmt(Math.abs(amount), cur), currency: cur, direction: amount === null ? 'unknown' : (amount >= 0 ? 'owed_to_seller' : 'owed_by_seller'), basis: 'observed' },
    objects: [...orderIds.map((id) => ({ type: 'order', id })), ...(f.sku ? [{ type: 'sku', id: String(f.sku) }] : [])],
    events: refs.map((r) => byRef.get(`${r.file}:${r.line}`)).filter(Boolean).map((row) => ({ eventId: 'ev-' + createHash('sha256').update([row.settlementId, row.orderId, row.orderItemCode, row.adjustmentItemId, row.shipmentId, row.sku, row.amountType, row.desc, row.amount, row.t].join('|')).digest('hex').slice(0, 20), type: `${row.amountType}:${row.desc}`, time: row.t ? new Date(row.t).toISOString() : null, objectIds: [row.settlementId && `settlement:${row.settlementId}`, row.orderId && `order:${row.orderId}`, row.sku && `sku:${row.sku}`].filter(Boolean), amount: fmt(row.amount, cur) })),
    evidence: { rows: evRows, rowsTotal: f.refsTotal ?? evRows.length, rule: { id: String(f.rule ?? ''), version: null, source: null }, calculation: String(f.formula ?? ''), confidence: CONF[f.confidence] ?? 'low', limits: [f.doesNotProve, ...(f.assumptions ?? [])].filter(Boolean).map(String) }
  };
}

/** Synthetic dataset from the product's own seeded generators. Always labelled synthetic.
 *  source 'finance' (default): settlement files + invoices, payments, bank transactions, events from one finance dataset.
 *  source 'audit': settlement files with an injected fee step, to exercise the fee audit. */
export function generateSyntheticDataset({ seed = 1, withFault = true, source = 'finance' } = {}) {
  if (source === 'finance') {
    const f = generateFinanceDataset({ seed });
    return { files: f.settlementFiles.map((x) => ({ name: x.name, text: x.text })), financeDataset: f, synthetic: true };
  }
  const base = generate({ seed });
  const sku = 'SYN-SKU-002';
  const g = withFault && base.cfg?.[sku] ? generate({ seed, faults: [{ kind: 'fee_step', sku, day: 20, newFee: Math.round(base.cfg[sku].fee * 1.5) }] }) : base;
  return { files: g.files.map((text, i) => ({ name: `synthetic-${seed}-${i}.txt`, text })), feePreview: g.feePreview, synthetic: true };
}
