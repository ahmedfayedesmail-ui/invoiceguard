// Rule pack: a dated, sourced table the seller loads (size-tier limits and fees). Nothing is built in, because no tier table has been verified.
// A pack without a source, a review date, an expiry date, or past its expiry is HELD: the check that needs it does not run, and the report says why.

const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s ?? '')) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'));
const num = (v) => (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '')) && Number.isFinite(Number(v)) ? Number(v) : null;

/** Returns { ok, reason?, pack? }. asOf is a YYYY-MM-DD day (the newest posted day in the files unless the caller gives one). */
export function validatePack(raw, asOf, marketplaces = []) {
  let pack = raw; if (typeof raw === 'string') { try { pack = JSON.parse(raw); } catch { return { ok: false, reason: 'The rule pack is not valid JSON.' }; } }
  if (!pack || typeof pack !== 'object' || Array.isArray(pack)) return { ok: false, reason: 'The rule pack is not an object.' };
  if (!String(pack.source ?? '').trim()) return { ok: false, reason: 'The rule pack has no source (a link or document name). It is held.' };
  if (!isDay(pack.reviewedOn)) return { ok: false, reason: 'The rule pack has no valid reviewedOn date (YYYY-MM-DD). It is held.' };
  if (!isDay(pack.expiresOn)) return { ok: false, reason: 'The rule pack has no valid expiresOn date (YYYY-MM-DD). It is held.' };
  if (pack.expiresOn < pack.reviewedOn) return { ok: false, reason: 'The rule pack expires before it was reviewed. It is held.' };
  if (!isDay(asOf)) return { ok: false, reason: 'No date to compare the rule pack expiry with. It is held.' };
  if (asOf > pack.expiresOn) return { ok: false, reason: `The rule pack expired on ${pack.expiresOn} and the files go up to ${asOf}. It is held until a reviewed pack is loaded.` };
  if (!Array.isArray(pack.tiers) || !pack.tiers.length || pack.tiers.length > 50) return { ok: false, reason: 'The rule pack has no tiers (or more than 50). It is held.' };
  const tiers = [];
  for (const t of pack.tiers) {
    const lim = ['maxLongestCm', 'maxMedianCm', 'maxShortestCm', 'maxWeightKg'].map((k) => num(t?.[k])); const fee = num(t?.fee);
    if (!String(t?.name ?? '').trim() || lim.some((v) => v == null || v <= 0) || fee == null || fee < 0) return { ok: false, reason: 'A tier in the rule pack is missing its name, a limit, or its fee. It is held.' };
    tiers.push({ name: String(t.name).slice(0, 80), maxLongestCm: lim[0], maxMedianCm: lim[1], maxShortestCm: lim[2], maxWeightKg: lim[3], fee });
  }
  if (pack.marketplacePattern) { let re; try { re = new RegExp(String(pack.marketplacePattern), 'i'); } catch { return { ok: false, reason: 'The rule pack marketplacePattern is not valid. It is held.' }; }
    if (marketplaces.length && !marketplaces.some((m) => re.test(m))) return { ok: false, reason: `The rule pack is for a different marketplace (${String(pack.marketplacePattern).slice(0, 60)}) than the files (${marketplaces.join(', ').slice(0, 100)}). It is held.` }; }
  return { ok: true, pack: { id: String(pack.id ?? '').slice(0, 80), label: String(pack.label ?? '').slice(0, 120), source: String(pack.source).slice(0, 300), reviewedOn: pack.reviewedOn, expiresOn: pack.expiresOn, currency: pack.currency ? String(pack.currency).slice(0, 3) : null, tiers } };
}

/** First tier (in the order given, smallest first) whose four limits all hold. Sides are sorted longest to shortest. */
export function tierOf(pack, sidesCm, weightKg) {
  const s = [...sidesCm].sort((a, b) => b - a);
  const e = 1e-6; // float noise such as 0.6000000000000001 must not move an item to the next tier
  return pack.tiers.find((t) => s[0] <= t.maxLongestCm + e && s[1] <= t.maxMedianCm + e && s[2] <= t.maxShortestCm + e && weightKg <= t.maxWeightKg + e) ?? null;
}
