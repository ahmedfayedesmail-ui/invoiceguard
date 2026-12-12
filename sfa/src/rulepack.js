// Rule pack: a dated, sourced table the seller loads (size-tier limits and fees). Nothing is built in, because no tier table has been verified.
// A pack without a source, a review date, an expiry date, or past its expiry is HELD: the check that needs it does not run, and the report says why.

const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s ?? '')) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'));
const num = (v) => (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '')) && Number.isFinite(Number(v)) ? Number(v) : null;

/** P2-3: a seller-typed pattern is only compiled if it is short and cannot backtrack badly.
 * Rejected: longer than 80 characters, a quantified group such as (a+)+ or (a|b)*, back-references, look-around, more than 2 quantifiers, or quantifier limits whose product is above 501.
 * Plain text, character classes, ., ?, and quantifiers on single characters or classes are allowed. Returns a RegExp or null. */
export function safePattern(src, flags = 'i') {
  const s = String(src ?? ''); if (!s || s.length > 80) return null;
  if (/\\[1-9kK]|\(\?[=!<]/.test(s)) return null;
  if (/\)\s*(?:[*+]|\{)/.test(s)) return null; // a quantified group
  // Count quantifiers on the pattern with escapes and character classes removed ([*+] is a class, \* is text). At most 2 in all. Two big ones are polynomial in the field length even when bounded: ".{0,400}.{0,400}x" cost 353 ms on one 500-char field.
  const bare = s.replace(/\\./g, '').replace(/\[(?:\\.|[^\]])*\]/g, 'C').replace(/([*+?}])\?/g, '$1');
  const qs = [...bare.matchAll(/\*|\+|\?|\{(\d*)(,?)(\d*)\}/g)].map((m) => (m[0] === '*' || m[0] === '+' ? Infinity : m[0] === '?' ? 1 : m[2] && !m[3] ? Infinity : Number(m[3] || m[1] || 0)));
  // Cost proxy: the product of (repeat limit + 1), each limit capped at the 500-char field cap, must stay within one big quantifier (501). ".*.{0,8}x" costs 3.4 ms per 500-char row, 18 minutes at 330k rows.
  if (qs.length > 2 || qs.reduce((c, u) => c * (Math.min(u, 500) + 1), 1) > 501) return null;
  try { return new RegExp(s, flags); } catch { return null; }
}

/** Returns { ok, reason?, pack? }. asOf is a YYYY-MM-DD day (the newest posted day in the files unless the caller gives one). */
export function validatePack(raw, asOf, marketplaces = []) {
  let pack = raw; if (typeof raw === 'string') { try { pack = JSON.parse(raw); } catch { return { ok: false, reason: 'The rule pack is not valid JSON.' }; } }
  if (!pack || typeof pack !== 'object' || Array.isArray(pack)) return { ok: false, reason: 'The rule pack is not an object.' };
  if (!String(pack.source ?? '').trim()) return { ok: false, reason: 'The rule pack has no source (a link or document name). It is held.' };
  if (!isDay(pack.reviewedOn)) return { ok: false, reason: 'The rule pack has no valid reviewedOn date (YYYY-MM-DD). It is held.' };
  // A pack with its own period (validFrom/validTo) is valid for any date inside that period. A period that ended before the review is ordinary data for a historical file.
  // The error is a review dated BEFORE the period starts (a rate reviewed before it existed). A pack with no period keeps the older expiresOn rule.
  const hasPeriod = pack.validFrom != null || pack.validTo != null;
  if (hasPeriod) {
    if (!isDay(pack.validFrom) || !isDay(pack.validTo)) return { ok: false, reason: 'The rule pack period (validFrom, validTo) is not a valid YYYY-MM-DD pair. It is held.' };
    if (pack.validTo < pack.validFrom) return { ok: false, reason: 'The rule pack period ends before it starts. It is held.' };
    if (pack.reviewedOn < pack.validFrom) return { ok: false, reason: 'The rule pack was reviewed before its period starts, so the rates cannot have been checked. It is held.' };
    if (!isDay(asOf)) return { ok: false, reason: 'No date to compare the rule pack period with. It is held.' };
    if (asOf < pack.validFrom || asOf > pack.validTo) return { ok: false, reason: `The rule pack covers ${pack.validFrom} to ${pack.validTo} and the files go up to ${asOf}, outside it. It does not apply to these files.`, code: 'PACK_OUT_OF_PERIOD' };
  } else {
  if (!isDay(pack.expiresOn)) return { ok: false, reason: 'The rule pack has no valid expiresOn date (YYYY-MM-DD). It is held.' };
  if (pack.expiresOn < pack.reviewedOn) return { ok: false, reason: 'The rule pack expires before it was reviewed. It is held.' };
  if (!isDay(asOf)) return { ok: false, reason: 'No date to compare the rule pack expiry with. It is held.' };
  if (asOf > pack.expiresOn) return { ok: false, reason: `The rule pack expired on ${pack.expiresOn} and the files go up to ${asOf}. It is held until a reviewed pack is loaded.`, code: 'PACK_OUT_OF_PERIOD' };
  }
  if (!Array.isArray(pack.tiers) || !pack.tiers.length || pack.tiers.length > 50) return { ok: false, reason: 'The rule pack has no tiers (or more than 50). It is held.' };
  const tiers = [];
  for (const t of pack.tiers) {
    // Two spellings of the limits are read: maxLongest/maxMedian/maxShortest/maxWeight (shipped packs, cm and kg) and the older ...Cm/...Kg names.
    const g = (a, b) => num(t?.[a] ?? t?.[b]);
    const lim = [g('maxLongest', 'maxLongestCm'), g('maxMedian', 'maxMedianCm'), g('maxShortest', 'maxShortestCm'), g('maxWeight', 'maxWeightKg')];
    if (!String(t?.name ?? '').trim() || lim.some((v) => v == null || v <= 0)) return { ok: false, reason: 'A tier in the rule pack is missing its name or a limit. It is held.' };
    const hasFlat = t?.fee != null, hasBands = Array.isArray(t?.feeBands);
    if (hasFlat === hasBands) return { ok: false, reason: `Tier ${tiers.length + 1} must have either one fee or a list of weight bands, not both and not neither. It is held.` };
    let fee = null, bands = null;
    if (hasFlat) { fee = num(t.fee); if (fee == null || fee < 0) return { ok: false, reason: `Tier ${tiers.length + 1} has a fee that is not a number of zero or more. It is held.` }; }
    else {
      if (!t.feeBands.length || t.feeBands.length > 60) return { ok: false, reason: `Tier ${tiers.length + 1} has no weight bands (or more than 60). It is held.` };
      bands = t.feeBands.map((b) => ({ overWeight: num(b?.overWeight), upToWeight: num(b?.upToWeight), fee: num(b?.fee) }));
      if (bands.some((b) => b.overWeight == null || b.upToWeight == null || b.fee == null || b.overWeight < 0 || b.upToWeight <= b.overWeight || b.fee < 0)) return { ok: false, reason: `A weight band of tier ${tiers.length + 1} is not valid. It is held.` };
      bands.sort((x, y) => x.overWeight - y.overWeight);
      for (let k = 1; k < bands.length; k++) if (bands[k].overWeight < bands[k - 1].upToWeight - 1e-9) return { ok: false, reason: `Weight bands of tier ${tiers.length + 1} overlap. It is held.` };
      if (bands[bands.length - 1].upToWeight > lim[3] + 1e-9) return { ok: false, reason: `Tier ${tiers.length + 1} has a weight band above the tier's own weight limit. It is held.` };
    }
    tiers.push({ name: String(t.name).slice(0, 80), maxLongestCm: lim[0], maxMedianCm: lim[1], maxShortestCm: lim[2], maxWeightKg: lim[3], fee, bands });
  }
  // P3: tiers are matched first-fit, so a later tier whose four limits are all inside an earlier tier can never be reached
  for (let i = 1; i < tiers.length; i++) for (let j = 0; j < i; j++) { const a = tiers[j], b = tiers[i];
    if (b.maxLongestCm <= a.maxLongestCm && b.maxMedianCm <= a.maxMedianCm && b.maxShortestCm <= a.maxShortestCm && b.maxWeightKg <= a.maxWeightKg) return { ok: false, reason: `Tier ${i + 1} is listed after tier ${j + 1} but fits entirely inside it, so it could never be chosen. List tiers smallest first. It is held.` }; }
  // P2-2: the pack must say which marketplace it is for, and the files must name a marketplace to compare it with. Otherwise it is held.
  if (!String(pack.marketplacePattern ?? '').trim()) return { ok: false, reason: 'The rule pack has no marketplacePattern, so it cannot be tied to the marketplace in your files. It is held.' };
  const re = safePattern(pack.marketplacePattern); if (!re) return { ok: false, reason: 'The rule pack marketplacePattern is not accepted (it must be plain text, at most 80 characters, with no nested or grouped repeats). It is held.' };
  const named = marketplaces.filter((m) => String(m ?? '').trim());
  if (!named.length) return { ok: false, reason: 'The files carry no marketplace name, so the rule pack cannot be matched to your marketplace. Tier checks are held.' };
  if (!named.some((m) => re.test(m))) return { ok: false, reason: 'The rule pack is for a different marketplace than the files. It is held.' };
  return { ok: true, pack: { id: String(pack.id ?? '').slice(0, 80), label: String(pack.label ?? '').slice(0, 120), feeType: String(pack.feeType ?? '').slice(0, 60), source: String(pack.source).slice(0, 300), reviewedOn: pack.reviewedOn, expiresOn: pack.expiresOn ?? pack.validTo, validFrom: pack.validFrom ?? null, validTo: pack.validTo ?? pack.expiresOn, currency: pack.currency ? String(pack.currency).slice(0, 3) : null, periodEndDate: isDay(pack.periodEndDate) ? pack.periodEndDate : null, periodEndSource: pack.periodEndSource == null ? null : String(pack.periodEndSource).slice(0, 40), citation: { packId: String(pack.id ?? '').slice(0, 80), sourceUrls: (Array.isArray(pack.sourceUrls) ? pack.sourceUrls : []).filter((u) => typeof u === 'string' && /^https:\/\/[^\s]{1,300}$/.test(u)).slice(0, 5), publishedOn: pack.publishedOn == null ? null : String(pack.publishedOn).slice(0, 160), accessedOn: isDay(pack.accessedOn) ? pack.accessedOn : null, validFrom: pack.validFrom ?? null, validTo: pack.validTo ?? pack.expiresOn ?? null, periodEndDate: isDay(pack.periodEndDate) ? pack.periodEndDate : null, periodEndSource: pack.periodEndSource == null ? null : String(pack.periodEndSource).slice(0, 40) }, tiers } };
}

/** First tier (in the order given, smallest first) whose four limits all hold. Sides are sorted longest to shortest. */
export function tierOf(pack, sidesCm, weightKg) {
  const s = [...sidesCm].sort((a, b) => b - a);
  const e = 1e-6; // float noise such as 0.6000000000000001 must not move an item to the next tier
  return pack.tiers.find((t) => s[0] <= t.maxLongestCm + e && s[1] <= t.maxMedianCm + e && s[2] <= t.maxShortestCm + e && weightKg <= t.maxWeightKg + e) ?? null;
}

/** The fee for a box of this shipping weight inside a tier: the flat fee, or the weight band that holds it (over the lower edge, up to and including the upper edge).
 * Returns null when the tier has bands and the weight falls in none, so a caller says so instead of guessing a band. */
export function feeOf(tier, weightKg) {
  if (!tier) return null; if (tier.bands == null) return tier.fee;
  const eps = 1e-6; const b = tier.bands.find((x) => weightKg > x.overWeight - eps && weightKg <= x.upToWeight + eps && !(Math.abs(weightKg - x.overWeight) <= eps && x.overWeight > 0));
  return b ? b.fee : null;
}
