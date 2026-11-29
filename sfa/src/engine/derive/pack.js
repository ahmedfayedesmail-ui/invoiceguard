// derive/pack: validate the seller's rule pack (one pack, or a list of packs) against the files. Feeds D3 and D9.
// D9 prices a per-unit fulfilment fee, so it reads ONLY a fulfilment table: a pack with no feeType (an older seller pack) or a feeType that is
// 'fulfilment' or starts with 'fba-fulfilment'. Any other table (storage, referral, ...) is valid but not used. Two fulfilment tables of any
// type that both apply to one row (for example a standard and a low-price table, whose eligibility depends on the item price) are a clash.
// A pack is chosen per ROW from the row's own posted day and marketplace (packFor, via selectPack), never once for the whole run.
// A row with no day, no marketplace, no applying pack, or two applying packs is held by D9, never given the nearest pack.
import { validatePack } from '../../rulepack.js';
import { plainToken } from '../shared.js';
import { selectPack } from '../pack-select.js';

const parse = (x) => { if (typeof x !== 'string') return x; try { return JSON.parse(x); } catch { return null; } };
const normType = (p) => String(p?.feeType ?? '').toLowerCase().replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
// Any type containing "fulfil" (fulfilment, fulfillment, fulfilment-low-price, fulfilment_low_price, ...) is a fulfilment table; no type is an older seller pack.
export const isFulfilmentPack = (p) => { const t = normType(p); return t === '' || t.includes('fulfil'); };
// A type that looks like a per-unit fee table but is not matched above: named in a note, never dropped silently.
export const looksLikeFulfilmentVariant = (p) => { const t = normType(p); return t !== '' && !t.includes('fulfil') && !/storage|referral|aged|fuel|utili[sz]ation|surcharge/.test(t) && /\bfba\b|per ?unit|tier|size|fulf|fulil|fullf|ful+fi/.test(t); };

export function derivePack(c) {
  const { input, health, all, curs, mkts } = c;
  let packV = null; const tierCross = [];
  const raw = input.rulePack;
  const has = raw != null && raw !== '' && !(Array.isArray(raw) && !raw.length);
  const packs = !has ? [] : (Array.isArray(raw) ? raw : [raw]).map(parse).filter((p) => p != null);
  const days0 = [...new Set(all.map((x) => x.day).filter(Boolean))].sort(); const asOf0 = input.asOf || days0[days0.length - 1];
  // A pack with its own period (validFrom/validTo) applies row by row inside that period. A pack with only an expiresOn is a freshness date for the
  // whole table: if the run's last day is past it, the table is stale and prices no row (the older rule, kept).
  const fresh = (p) => p.validFrom != null || p.validTo != null || validatePack(p, asOf0, mkts).ok;
  const eligible = packs.filter((p) => p && typeof p === 'object' && isFulfilmentPack(p) && fresh(p));
  // One shared type, so selectPack's per-type clash check becomes a clash between ANY two applying fulfilment tables.
  const packFor = (row) => selectPack(eligible.map((p) => ({ ...p, feeType: 'fulfilment' })), row);
  if (has) for (const q of packs) if (q && typeof q === 'object' && looksLikeFulfilmentVariant(q)) health.notes.push(`A rule pack ${plainToken(q.id, 'in the list')} has a fee type that looks like a fulfilment table but is not one this tool recognises, so this table was not read.`);
  if (has) {
    const days = [...new Set(all.map((x) => x.day).filter(Boolean))].sort(); const asOfDay = input.asOf || days[days.length - 1];
    const stores = mkts?.length ? mkts : [''];
    const probe = []; let clash = false;
    for (const d of [...new Set((input.asOf ? [input.asOf] : [...days, asOfDay]).filter(Boolean))]) for (const m of stores) { const sel = packFor({ day: d, marketplace: m }); if (sel.ok) probe.push(sel.pack); else if (sel.code === 'PACK_CONFLICT') clash = true; }
    const anyOk = probe.length > 0;
    if (anyOk) packV = { ok: true, packs: eligible, pack: eligible.length === 1 ? probe[probe.length - 1] : undefined };
    else if (packs.length && !packs.some((p) => p && typeof p === 'object' && isFulfilmentPack(p))) packV = { ok: false, reason: 'None of the loaded rule packs is a per-unit fulfilment fee table, so the size tier check did not run. Other tables (storage, referral) are not used for it.' };
    else if (clash) packV = { ok: false, reason: 'Two rule packs both cover the same days and marketplace and either could be the fulfilment table, so nothing was chosen between them. Load one table for that period. It is held.' };
    else if (Array.isArray(raw)) packV = { ok: false, reason: 'No rule pack in the list covers the days or marketplaces of these files. It is held.' };
    else packV = validatePack(raw, asOfDay, mkts);
    if (packV.ok && eligible.every((q) => q?.currency && curs.length && !curs.includes(q.currency))) packV = { ok: false, reason: 'The rule pack is in a different currency than the settlement files. Tier fees are not compared across currencies. It is held.' };
    if (!packV.ok) health.rulesNotRun.push({ rules: ['D9'], whatWouldUnlockIt: 'Correct the rule pack as described and load it again, or load a pack that covers the period of these files.', reason: packV.reason });
  } else health.rulesNotRun.push({ rules: ['D9'], whatWouldUnlockIt: 'Load a dated, sourced size-tier table for this marketplace.', reason: 'No dated, sourced size-tier table was loaded. No tier table is built in because none has been verified, so a tier change is not checked.' });
  return { packV, tierCross, packs, packFor };
}
