// Realistic seller failure shapes as SYNTHETIC files plus expected findings.
// Each scenario names the seller complaint it encodes, builds files with the generator (or edits them the way the real accident would),
// and states what the tool must say. Expected money comes from the generator's independent ledger or from the construction, never from engine output.
// "source" says where the shape comes from. The owner's attached user-research problem database was NOT available to this workstream, so the
// shapes below come from the failure classes already documented in sfa/docs (SPEC-ADJUSTMENTS, WORST-CASE-REGISTER, PROGRESS) and from the rules D1-D9.
// Traceability to the research database rows is still to do (see docs/TESTING.md, gaps).
import { generate } from '../../../gen/generate.js';

const STEP = { kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 1100 };
const SUR = { descPattern: 'Surcharge', ratePct: 3.5, startDate: '2026-09-01', source: 'synthetic test input' };
const PACK = { id: 'syn-pack', label: 'SYNTHETIC test pack, not Amazon values', source: 'synthetic test fixture', reviewedOn: '2026-11-01', expiresOn: '2027-01-01', currency: 'EUR', marketplacePattern: 'amazon\\.es',
  tiers: [{ name: 'SYN Small', maxLongestCm: 30, maxMedianCm: 20, maxShortestCm: 10, maxWeightKg: 0.6, fee: 2.5 }, { name: 'SYN Standard', maxLongestCm: 60, maxMedianCm: 40, maxShortestCm: 30, maxWeightKg: 2, fee: 3.5 }, { name: 'SYN Large', maxLongestCm: 120, maxMedianCm: 60, maxShortestCm: 60, maxWeightKg: 20, fee: 6 }] };
const cents = (v) => Math.round(parseFloat(String(v).replace(',', '.')) * 100);
/** Edit data rows of one file, then (unless keepTotal) rewrite the summary total so the file is internally consistent again. */
function rewrite(text, fn, { keepTotal = false } = {}) {
  const lines = text.split('\n').filter((l) => l !== ''); const head = lines[0].split('\t'); const col = (c) => head.indexOf(c);
  const rows = lines.slice(2).map((l) => Object.fromEntries(l.split('\t').map((v, i) => [head[i], v]))); const out = [];
  for (const r of rows) { const k = fn(r); if (k !== false) out.push(r); }
  const total = out.reduce((a, r) => a + cents(r.amount || '0'), 0); const sum = lines[1].split('\t'); if (!keepTotal) sum[col('total-amount')] = (total / 100).toFixed(2);
  return [lines[0], sum.join('\t'), ...out.map((r) => head.map((h) => r[h] ?? '').join('\t'))].join('\n') + '\n';
}
const small = { skus: 4, days: 56, ordersPerDay: 0.9, refundRate: 0 };
const base = (extra = {}) => generate({ seed: 11, ...small, marketplace: 'Amazon.com (SYNTHETIC)', ...extra });
const mk = (g, more = {}) => ({ settlements: g.files, feePreview: g.feePreview, declared: g.declared, ...more });
const lastFee = (r) => r.sku === 'SYN-SKU-002' && /^FBAPerUnit/.test(r['amount-description']);

/** expect keys: ok, reliable, error, findings [{rule, sku?, claimable, money: 'ledger'|number|null, maxMoney}], absent [{rule, sku?, claimable?}], noClaimable, totalsEUR, dq [regex], notRun [regex], csvNoFormula */
export const SCENARIOS = [
  { id: 's01-fee-step-one-sku', complaint: 'My per-unit fulfilment fee went up on one product mid-month with no notice.', build: () => { const g = base({ faults: [STEP] }); return { g, input: mk(g) }; },
    expect: { ok: true, reliable: true, findings: [{ rule: 'D1', sku: 'SYN-SKU-002', claimable: true, money: 'ledger' }] } },
  { id: 's02-fee-step-two-skus', complaint: 'Two of my products got a higher fee in the same month, at different dates.', build: () => { const g = base({ faults: [STEP, { kind: 'fee_step', sku: 'SYN-SKU-003', day: 30, newFee: 1300 }] }); return { g, input: mk(g) }; },
    expect: { ok: true, reliable: true, findings: [{ rule: 'D1', sku: 'SYN-SKU-002', claimable: true, money: 'ledger' }, { rule: 'D1', sku: 'SYN-SKU-003', claimable: true, money: 'ledger' }] } },
  { id: 's03-small-increase-below-threshold', complaint: 'The fee drifted by 3 percent. Is that worth a case? (the tool must stay quiet: a control, not a claim)', build: () => { const g = base({ faults: [{ kind: 'fee_step', sku: 'SYN-SKU-002', day: 20, newFee: 407 }] }); return { g, input: mk(g) }; },
    expect: { ok: true, noClaimable: true, absent: [{ rule: 'D1', sku: 'SYN-SKU-002', claimable: true }] } },
  { id: 's04-fee-step-reverted', complaint: 'The fee jumped for three weeks and then went back. I was charged more in between.', build: () => { const g = base({ faults: [{ ...STEP, untilDay: 41 }] }); return { g, input: mk(g) }; },
    expect: { ok: true, reliable: true, findings: [{ rule: 'D1', sku: 'SYN-SKU-002', claimable: true, money: 'ledger' }] } },
  { id: 's05-global-fee-schedule-change', complaint: 'Every one of my fees rose on the same day. Is that a mistake or Amazon changing its rates?', build: () => { const g = base({ skus: 6, faults: [{ kind: 'global_step', day: 21, pct: 12 }] }); return { g, input: mk(g) }; },
    expect: { ok: true, findings: [{ rule: 'D2', claimable: false, money: null }], absent: [{ rule: 'D1' }], noClaimable: true } },
  { id: 's06-dimensions-remeasured', complaint: 'Amazon shows bigger dimensions for my product than the box I ship.', build: () => { const g = base({ faults: [{ kind: 'dim_inflate', sku: 'SYN-SKU-003', factor: 2 }] }); return { g, input: mk(g) }; },
    expect: { ok: true, findings: [{ rule: 'D3', sku: 'SYN-SKU-003', claimable: false, money: null }], noClaimable: true } },
  { id: 's07-size-tier-crossing-with-pack', complaint: 'The inflated dimensions may have pushed my product into a bigger size tier.', build: () => { const g = generate({ seed: 11, refundRate: 0, faults: [{ kind: 'dim_inflate', sku: 'SYN-SKU-002', factor: 2 }] }); return { g, input: mk(g, { rulePack: PACK, asOf: '2026-10-30' }) }; },
    expect: { ok: true, findings: [{ rule: 'D9', sku: 'SYN-SKU-002', claimable: false, money: null }], noClaimable: true, totalsEUR: null } },
  { id: 's08-size-tier-no-rule-pack', complaint: 'Same as s07 but the seller loaded no tier table: the tool must say it did not check tiers, not guess.', build: () => { const g = generate({ seed: 11, refundRate: 0, faults: [{ kind: 'dim_inflate', sku: 'SYN-SKU-002', factor: 2 }] }); return { g, input: mk(g) }; },
    expect: { ok: true, absent: [{ rule: 'D9' }], notRun: [/D9|tier|pack/i] } },
  { id: 's09-expired-rule-pack', complaint: 'I loaded a tier table last year. It is out of date now.', build: () => { const g = generate({ seed: 11, refundRate: 0, faults: [{ kind: 'dim_inflate', sku: 'SYN-SKU-002', factor: 2 }] }); return { g, input: mk(g, { rulePack: { ...PACK, reviewedOn: '2025-01-01', expiresOn: '2025-06-01' }, asOf: '2026-10-30' }) }; },
    expect: { ok: true, absent: [{ rule: 'D9' }], notRun: [/expired/i] } },
  { id: 's10-referral-rate-step', complaint: 'The referral fee percentage on one product went up although the price did not change.', build: () => { const g = base({ faults: [{ kind: 'referral_step', sku: 'SYN-SKU-001', day: 24, rate: 21 }] }); return { g, input: mk(g) }; },
    // D5 is permanently held: a referral rate the tool can see move but cannot attribute to a charge is a review item, not a claim.
    // A claimable D5 is the defect this guards against. The figure stays visible in the held bucket and never reaches a claimable total.
    expect: { ok: true, findings: [{ rule: 'D5', sku: 'SYN-SKU-001', claimable: false }], absent: [{ rule: 'D5', sku: 'SYN-SKU-001', claimable: true }], noClaimableMoney: true } },
  { id: 's11-referral-change-explained-by-price-band', complaint: 'My referral rate dropped to a lower band after I changed the price. Not an overcharge (control).', build: () => { const g = base({ faults: [{ kind: 'legit_band', sku: 'SYN-SKU-001', day: 28, newPrice: 3990, rate: 8 }] }); return { g, input: mk(g) }; },
    expect: { ok: true, noClaimable: true, absent: [{ rule: 'D5', sku: 'SYN-SKU-001', claimable: true }] } },
  { id: 's12-surcharge-charged-above-announced-rate', complaint: 'The logistics surcharge looks higher than the rate I was told.', build: () => { const g = base({ faults: [{ kind: 'surcharge', day: 10, inputRatePct: 3.5, chargedRatePct: 4.1 }] }); return { g, input: mk(g, { surcharge: SUR }) }; },
    expect: { ok: true, findings: [{ rule: 'D6', claimable: false, money: null }], estimateRule: { rule: 'D6', extraMoney: 'ledger' }, totalsEUR: null } },
  { id: 's13-surcharge-no-seller-rate', complaint: 'Same file as s12 but the seller entered no rate. The tool must not invent one.', build: () => { const g = base({ faults: [{ kind: 'surcharge', day: 10, inputRatePct: 3.5, chargedRatePct: 4.1 }] }); return { g, input: mk(g) }; },
    expect: { ok: true, absent: [{ rule: 'D6' }], noClaimable: true } },
  { id: 's14-unexplained-other-transaction', complaint: 'There is a 42.50 "Miscellaneous adjustment" line I do not recognise.', build: () => { const g = base({ faults: [{ kind: 'other_lump', day: 30, cents: 4250 }] }); return { g, input: mk(g) }; },
    // A listing is not a claim, but the amount must not disappear either: the gate moves it to extraMoney and keeps the signed
    // netAmount, so the seller still sees the 42.50 while no claimable total includes it.
    expect: { ok: true, findings: [{ rule: 'D7', claimable: false, money: null, extraMoney: 42.5, netAmount: -42.5 }], noClaimable: true } },
  { id: 's15-fee-charged-twice', complaint: 'The same fee line for one order appears twice.', build: () => { let g; for (let day = 15; day < 40; day++) { g = base({ faults: [{ kind: 'dup_line', sku: 'SYN-SKU-002', day }] }); if (g.ledger.length) break; } return { g, input: mk(g) }; },
    expect: { ok: true, findings: [{ rule: 'D8', sku: 'SYN-SKU-002', claimable: false }], noClaimable: true } },
  { id: 's16-download-cut-off', complaint: 'My browser stopped the download half way. I uploaded what I got.', build: () => { const g = base({ faults: [STEP] }); const l = g.files[g.files.length - 1].split('\n'); const cut = l.slice(0, 2 + Math.floor((l.length - 3) * 0.4)).join('\n') + '\n'; return { g, input: mk(g, { settlements: [...g.files.slice(0, -1), cut] }) }; },
    expect: { ok: true, reliable: false, dq: [/does? NOT add up/], totalsEUR: 'noneFromBadFile' } },
  { id: 's17-rows-deleted-in-spreadsheet', complaint: 'I deleted some rows in Excel to tidy the file before uploading.', build: () => { const g = base({ faults: [STEP] }); let n = 0; const f = g.files.map((t, i) => (i === 1 ? rewrite(t, () => (++n % 7 === 0 ? false : true), { keepTotal: true }) : t)); return { g, input: mk(g, { settlements: f }) }; },
    expect: { ok: true, reliable: false, dq: [/does? NOT add up/], totalsEUR: 'noneFromBadFile' } },
  { id: 's18-summary-row-removed', complaint: 'I removed the second line because it looked like a header duplicate.', build: () => { const g = base({ faults: [STEP] }); const f = g.files.map((t) => { const L = t.split('\n'); return [L[0], ...L.slice(2)].join('\n'); }); return { g, input: mk(g, { settlements: f }) }; },
    expect: { ok: true, reliable: false, noClaimable: true, dq: [/no settlement summary|completeness could not be checked/] } },
  { id: 's19-same-file-uploaded-twice', complaint: 'I dragged the same settlement in twice.', build: () => { const g = base({ faults: [STEP] }); return { g, input: mk(g, { settlements: [g.files[0], g.files[0]] }) }; },
    expect: { ok: false, error: 'DUPLICATE_UPLOAD', noClaimable: true } },
  { id: 's20-refunded-orders-with-fee-reversal', complaint: 'Many orders were refunded and Amazon returned part of the fee. Do not claim what was already given back.', build: () => { const g = base({ refundRate: 0.25, faults: [STEP] }); return { g, input: mk(g) }; },
    expect: { ok: true, reliable: true, findings: [{ rule: 'D1', sku: 'SYN-SKU-002', claimable: true, maxMoney: 'ledger' }] } },
  { id: 's21-comma-decimals-and-dotted-dates', complaint: 'My German account exports 12,50 and 31.10.2026.', build: () => { const g = base({ locale: 'comma', dateFormat: 'dotted', faults: [STEP] }); return { g, input: mk(g) }; },
    expect: { ok: true, reliable: true, findings: [{ rule: 'D1', sku: 'SYN-SKU-002', claimable: true, money: 'ledger' }] } },
  { id: 's22-fee-rows-without-quantity', complaint: 'My fee lines have no quantity on them.', build: () => { const g = base({ feeRowQty: false, faults: [STEP] }); return { g, input: mk(g) }; },
    expect: { ok: true, reliable: true, findings: [{ rule: 'D1', sku: 'SYN-SKU-002', claimable: true, money: 'ledger' }] } },
  { id: 's23-old-flat-file-v1', complaint: 'I downloaded the old flat file report (separate price and fee columns).', build: () => { const g = base({ faults: [STEP] }); const f = g.files.map((t) => t.replace('amount-type', 'price-type').replace('amount-description', 'item-related-fee-type')); return { g, input: mk(g, { settlements: [f[0]] }) }; },
    expect: { ok: false, error: 'OLD_FORMAT_V1', noClaimable: true } },
  { id: 's24-old-xml-report', complaint: 'I only have the old XML settlement report.', build: () => ({ g: null, input: { settlements: ['<?xml version="1.0" encoding="UTF-8"?>\n<AmazonEnvelope><Header/></AmazonEnvelope>\n'] } }),
    expect: { ok: false, error: 'OLD_FORMAT_XML', noClaimable: true } },
  { id: 's25-fee-preview-from-another-account', complaint: 'I uploaded the Fee Preview of my other store.', build: () => { const g = base({ faults: [STEP] }); const fp = g.feePreview.replaceAll('SYN-SKU-', 'OTHER-SKU-'); return { g, input: mk(g, { feePreview: fp }) }; },
    expect: { ok: true, dq: [/None of the \d+ SKUs/], absent: [{ rule: 'D4' }, { rule: 'D3' }] } },
  { id: 's26-two-currencies', complaint: 'I sell on the .es and the .co.uk marketplaces and uploaded both.', build: () => { const g = base({ faults: [STEP] }); const h = generate({ seed: 12, ...small, currency: 'GBP', faults: [STEP] }); const gf = h.files.map((t) => t.replaceAll('SYN-SET-', 'SYN-GBP-')); return { g, h, input: { settlements: [...g.files, ...gf] } }; },
    expect: { ok: true, reliable: true, currencies: ['EUR', 'GBP'] } },
  { id: 's27-hostile-sku-text', complaint: 'A product title with a spreadsheet formula and HTML ended up in my SKU.', build: () => { const g = base({ faults: [STEP] }); const evil = '=HYPERLINK("http://x.invalid","click")<img src=x>'; return { g, input: mk(g, { settlements: g.files.map((t) => t.replaceAll('SYN-SKU-002', evil)), feePreview: g.feePreview.replaceAll('SYN-SKU-002', evil) }), evil }; },
    expect: { ok: true, findings: [{ rule: 'D1', claimable: true, money: 'ledger' }], csvNoFormula: true } },
  { id: 's28-single-spike-is-not-a-step', complaint: 'One order had a one-off high fee. Not a new fee level (control).', build: () => { const g = base({ faults: [] }); let hit = 0; const f = g.files.map((t, i) => (i === 1 ? rewrite(t, (r) => { if (!hit && lastFee(r)) { hit = 1; r.amount = String(parseFloat(r.amount) * 3); } return true; }) : t)); return { g, input: mk(g, { settlements: f }) }; },
    expect: { ok: true, noClaimable: true, absent: [{ rule: 'D1' }] } },
  { id: 's29-fee-line-renamed-mid-period', complaint: 'Amazon renamed the fee line half way through, so the history looks like two products.', build: () => { const g = base({ faults: [STEP] }); const f = g.files.map((t, i) => (i >= 2 ? rewrite(t, (r) => { if (lastFee(r)) r['amount-description'] = 'FBAPerUnitFulfillmentFeeRenamed'; return true; }) : t)); return { g, input: mk(g, { settlements: f }) }; },
    expect: { ok: true, dq: [/fee line "FBAPerUnitFulfillmentFee" last appears/] } },
  { id: 's30-near-zero-earlier-fee', complaint: 'My earlier fee was a promotional 0.05. Now it is normal. Do not tell me I was overcharged.', build: () => { const g = base({ faults: [] }); const f = g.files.map((t, i) => (i < 2 ? rewrite(t, (r) => { if (lastFee(r)) { const q = Number(r['quantity-purchased'] || 1); r.amount = (-(0.05 * q)).toFixed(2); } return true; }) : t)); return { g, input: mk(g, { settlements: f }) }; },
    expect: { ok: true, absent: [{ rule: 'D1', sku: 'SYN-SKU-002', claimable: true }] } },
];

export const SCENARIO_IDS = SCENARIOS.map((s) => s.id);
export const fixtureOf = (s) => { const b = s.build(); return { ...b, name: s.id }; };
