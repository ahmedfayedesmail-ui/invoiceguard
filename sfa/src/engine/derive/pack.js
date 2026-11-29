// derive/pack: validate the seller's rule pack (one pack, or a list of packs) against the files. Feeds D3 and D9.
// A pack is chosen per ROW from the row's own posted day and marketplace (packFor, via selectPack), never once for the whole run.
// A row with no day, no marketplace, no applying pack, or two applying packs of one fee type is held by D9, never given the nearest pack.
import { validatePack } from '../../rulepack.js';
import { selectPack } from '../pack-select.js';

const parse = (x) => { if (typeof x !== 'string') return x; try { return JSON.parse(x); } catch { return null; } };

export function derivePack(c) {
  const { input, health, all, curs, mkts } = c;
  let packV = null; const tierCross = [];
  const raw = input.rulePack;
  const has = raw != null && raw !== '' && !(Array.isArray(raw) && !raw.length);
  const packs = !has ? [] : (Array.isArray(raw) ? raw : [raw]).map(parse).filter((p) => p != null);
  const packFor = (row) => selectPack(packs, row);
  if (has) {
    const days = [...new Set(all.map((x) => x.day).filter(Boolean))].sort(); const asOfDay = input.asOf || days[days.length - 1];
    const stores = mkts?.length ? mkts : [''];
    const probe = []; for (const d of [...new Set((input.asOf ? [input.asOf] : [...days, asOfDay]).filter(Boolean))]) for (const m of stores) { const sel = packFor({ day: d, marketplace: m }); if (sel.ok) probe.push(sel.pack); }
    const anyOk = probe.length > 0;
    if (anyOk) packV = { ok: true, packs, pack: packs.length === 1 ? probe[probe.length - 1] : undefined };
    else if (Array.isArray(raw)) packV = { ok: false, reason: 'No rule pack in the list covers the days or marketplaces of these files. It is held.' };
    else packV = validatePack(raw, asOfDay, mkts);
    if (packV.ok && packs.every((q) => q?.currency && curs.length && !curs.includes(q.currency))) packV = { ok: false, reason: 'The rule pack is in a different currency than the settlement files. Tier fees are not compared across currencies. It is held.' };
    if (!packV.ok) health.rulesNotRun.push({ rules: ['D9'], whatWouldUnlockIt: 'Correct the rule pack as described and load it again, or load a pack that covers the period of these files.', reason: packV.reason });
  } else health.rulesNotRun.push({ rules: ['D9'], whatWouldUnlockIt: 'Load a dated, sourced size-tier table for this marketplace.', reason: 'No dated, sourced size-tier table was loaded. No tier table is built in because none has been verified, so a tier change is not checked.' });
  return { packV, tierCross, packs, packFor };
}
