// derive/load: parse each settlement text, reconcile against its own summary rows, collect rows (file index added).
import { parseSettlement, describeSettlement } from '../../ingest/index.js';
import { plainToken, pl, vb } from '../shared.js';
import { REASON_CAP } from '../../office/confirmations.js';
import { sha256Bytes } from '../../report/sha256.js'; // offline SHA-256: the page loads this module, so no node built-in may appear in its import graph
import { sumText } from '../../report/money.js';
// Text written by the ingest layer is printed through this: a value quoted from the seller's file (a column name, an encoding label) is shown only when it is a
// plain token, a list of ignored column names the same, and a "(s)" plural is written out from the number in front of it.
export function ingestText(v) {
  let t = String(v ?? '');
  t = t.replace(/Columns not in the known list were ignored: ([^]*?)\.$/, (m, list) => `Columns not in the known list were ignored: ${list.split(', ').map((c, i) => plainToken(c, `column ${i + 1}`)).join(', ')}.`);
  t = t.replace(/"([^"]*)"/g, (m, inner) => `"${plainToken(inner, 'a value from your file')}"`);
  t = t.replace(/(\d+) ((?:\w+ ){0,2}\w+)\(s\)/g, (m, n, w) => `${n} ${Number(n) === 1 ? w : w + 's'}`);
  return t;
}

export const AGGREGATE_MAX_BYTES = 60e6;
/** UTF-8 size of a string in bytes (the unit the page counts), without allocating a copy. Lone surrogates count 3 like TextEncoder's replacement. */
export function utf8Bytes(t) { const s = String(t ?? ''); let n = 0; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); if (c < 0x80) n += 1; else if (c < 0x800) n += 2; else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length && (s.charCodeAt(i + 1) & 0xfc00) === 0xdc00) { n += 4; i++; } else n += 3; } return n; }
const cents = (n) => Math.round(n * 100);
// A line can be matched across files when it has an order id, or (reversals and shipment-level fee lines) a SKU and a day. Without an order id the key is weaker, so such a line is never dropped, only counted and held.
export const hasIdentity = (x) => Boolean(x.orderId || (x.sku && x.day));
export const sig = (x) => [x.orderId, x.orderItemCode, x.sku, x.type, x.amountType, x.desc, cents(x.amount), x.day].join('|');
// Red team pass 2, BREAK 1: whether two files repeat each other's lines is a question about what a line IS (order, SKU, its own amount and
// the day), never about how it is described. A copy of a file with one descriptive cell edited - the amount description, the amount type, the
// transaction type, the item code - used to read as 0% overlap, so it was taken for a second part of one settlement and, once a person
// confirmed, its fees were counted twice. `idSig` carries no descriptive column, so no edit to one can hide a copy.
export const idSig = (x) => [x.orderId, x.sku, cents(x.amount), x.day].join('|');
// Decision 6, applied rather than extended (red team pass 3): the tool never decides identity alone. What it compares is a LOOSE key - the
// order id, the line's own amount and the day, normalised - because any tighter key is beaten by one edited cell and any looser one is
// meaningless. A loose hit is not a verdict: it is evidence for a person, and nothing is counted until that person resolves it.
// Zero-width and soft-hyphen characters carry no identity: filtered by code point, not by a pattern over the value, so no seller-facing
// string is ever matched with a regex here.
const INVISIBLE = new Set([0xad, 0x200b, 0x200c, 0x200d, 0x2060, 0xfeff]);
const looseNorm = (v) => { let t = String(v ?? '').normalize('NFKC'); let out = ''; for (const ch of t) if (!INVISIBLE.has(ch.codePointAt(0))) out += ch; return out.trim().toLowerCase(); };
export const looseSig = (x) => [looseNorm(x.currency), looseNorm(x.orderId), cents(x.amount), looseNorm(x.day)].join('|');
const DESCRIPTIVE = [['orderId', 'order id'], ['orderItemCode', 'order item code'], ['sku', 'SKU'], ['type', 'transaction type'], ['amountType', 'amount type'], ['desc', 'amount description'], ['day', 'posted date']];

/** A settlement can be split across files (same settlement id). Reconcile per settlement id over ALL files, and flag files that repeat each other's rows. */
function crossFile(parsed, excluded = new Set(), oneSettlement = new Set()) {
  const effective = parsed.map((r, fi) => (r.ok && !excluded.has(fi) ? r.reconcile.map((e) => ({ ...e })) : null));
  const byId = new Map(); // settlement id -> [{ fi, rec }] (the sum is taken per currency once the group's currency is known)
  // Diff review of c90be08c, finding 1: the sum for a part is kept per row currency, so a part whose summary currency was edited (its
  // rows are still in another currency) can never add its rows to a settlement in the currency it claims. A row with a blank currency
  // cell belongs to whatever currency its own part is in.
  const rowSums = parsed.map((r) => {
    const m = new Map(); if (!r.ok) return m;
    for (const x of r.rows) { if (!m.has(x.settlementId)) m.set(x.settlementId, new Map()); const cm = m.get(x.settlementId); const c = x.currency ? String(x.currency) : ''; cm.set(c, (cm.get(c) ?? 0) + cents(x.amount)); }
    return m;
  });
  const sumAll = (fi, id) => { let n = 0; for (const v of (rowSums[fi].get(id)?.values() ?? [])) n += v; return n; };
  const sumIn = (fi, id, cur) => (rowSums[fi].get(id)?.get(cur) ?? 0) + (rowSums[fi].get(id)?.get('') ?? 0);
  parsed.forEach((r, fi) => {
    if (!r.ok || excluded.has(fi)) return;
    for (const rec of effective[fi]) { if (!byId.has(rec.settlementId)) byId.set(rec.settlementId, []); byId.get(rec.settlementId).push({ fi, rec }); }
  });
  // UX review HIGH 1: two files can carry the same settlement id in different currencies, because the id restarts in every export.
  // Combining them added EUR to USD and then told both files they do not add up. A settlement is one currency: parts are combined only
  // inside their own currency, so a EUR file is checked against the EUR total it carries and never against a USD file's rows.
  // Re-review finding 1: the currency of a part comes from that part's own summary row, else from its own rows. It is never borrowed
  // from another file that happens to carry the same settlement id: a USD file with a blank currency cell was combined with a EUR
  // settlement and both were told they did not add up. With no currency anywhere in the part, it is never combined with anything.
  // A part that states no currency at all is not a file that does not add up: when the settlement's own other parts state exactly one currency, that is the
  // unit this part's lines are counted in, so the part is grouped under it and the split is checked as a split. The blank stays unknown: the file record
  // carries it as a blank key and the gate holds every figure that rests on it. Two or more stated currencies are never resolved by guessing.
  const idStatedCurrencies = new Map();
  for (const [id, parts] of byId) { const set = new Set(); for (const q of parts) for (const x of (parsed[q.fi]?.rows ?? [])) if (x.settlementId === id && x.currency) set.add(String(x.currency)); idStatedCurrencies.set(id, set); }
  const rowCurrencies = (q, id) => {
    const set = new Set();
    for (const x of (parsed[q.fi]?.rows ?? [])) if (x.settlementId === id && x.currency) set.add(String(x.currency));
    return [...set];
  };
  const rowCurrencyOf = (q, id) => { const set = rowCurrencies(q, id); return set.length === 1 ? set[0] : ''; };
  const summaryOf = (q, id) => { const sums = parsed[q.fi]?.summaries; return Array.isArray(sums) ? (sums.find((x) => x.settlementId === id) ?? null) : null; };
  const currencyOfPart = (q, id) => {
    const smCur = summaryOf(q, id)?.currency ? String(summaryOf(q, id).currency) : '';
    const rowCur = rowCurrencyOf(q, id);
    // The part's own rows come first: they are what the money is in. When the part's summary row names a different currency the file
    // contradicts itself, its own reconciliation already says so, and this is not a currency to combine anything under, so the part
    // stays on its own key and keeps that reason.
    if (smCur && rowCur && smCur !== rowCur) return '';
    if (rowCur || smCur) return rowCur || smCur;
    const stated = idStatedCurrencies.get(id); // nothing in this part states a currency: the settlement's own one currency, if it has exactly one
    return stated && stated.size === 1 ? [...stated][0] : '';
  };
  // An unattributable part gets a key of its own, so it is checked against its own summary and never against another currency's rows.
  const groupKey = (q, id) => { const c = currencyOfPart(q, id); return c ? id + '\u0000' + c : id + '\u0000?' + q.fi; };
  // A settlement id in two currencies is not one settlement. Amazon's settlement report carries one currency per settlement, so two currencies under
  // one id is a collision or damage. This is detected before the duplicate check: two files that repeat each other's lines in different currencies are
  // a currency conflict, not a copy of one file, and the sentence must name both currencies whether or not the lines repeat or the totals tie.
  // THE NORMALISATION RULE for the identity comparison, in one place. Two files are compared on what they STATE, and only after trimming, collapsing
  // internal whitespace and ignoring case for a marketplace name, and after reducing a settlement date to its calendar day (any time component is
  // ignored). "  amazon.ES " and "Amazon.es" are the same marketplace, and two timestamps on the same day are the same day; without this a case
  // difference would hold every file, which is as useless as no hold at all. A stated disagreement is still a disagreement.
  const normMkt = (v) => String(v ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
  const normDay = (v) => { const t = String(v ?? '').trim(); const m = /^(\d{4}-\d{2}-\d{2})/.exec(t); return m ? m[1] : t; };
  const identityConflicts = new Map(); // id -> { kind, parts }
  // PRECEDENCE: a file's own inconsistency is never reported as a conflict between files. A part the ingest already held for contradicting itself on its
  // currency or its period keeps its own record and its own sentence, and is not asked to join anything: naming a marketplace or a period as well would
  // point the office at the wrong thing. Only the parts that are sound in themselves are compared with each other.
  const selfHeld = (q) => q.rec.status === 'mismatch' && /currency|period/i.test(String(q.rec.reason ?? ''));
  for (const [id, allIn] of byId) {
    const all = allIn.filter((q) => !selfHeld(q));
    if (all.length < 2) continue;
    const curs = [...new Set(all.map((q) => currencyOfPart(q, id)).filter(Boolean))];
    const mk = (q) => [...new Set((parsed[q.fi]?.rows ?? []).filter((x) => x.settlementId === id).map((x) => String(x.marketplace ?? '').trim()).filter(Boolean))];
    const mkts = [...new Set(all.flatMap(mk))];
    const pr = (q) => { const sm = summaryOf(q, id); return sm && sm.startDay && sm.endDay ? `${normDay(sm.startDay)} to ${normDay(sm.endDay)}` : null; };
    const pers = [...new Set(all.map(pr).filter(Boolean))];
    const mktDistinct = new Set(mkts.map(normMkt));
    const kind = curs.length > 1 ? 'currencies' : mktDistinct.size > 1 ? 'marketplaces' : pers.length > 1 ? 'periods' : null;
    if (kind) identityConflicts.set(id, { kind, parts: all });
  }
  const conflictFiles = new Set([...identityConflicts.values()].flatMap((x) => x.parts).map((q) => q.fi));
  // Files that repeat each other's order lines (same lines, same or another settlement id) are a duplicate upload, not a split, and this runs
  // before any grouping: a copy of a file is never a part of a settlement, and a person must never be asked to confirm a file and its copy as
  // "all of it". The refusal itself is raised by the caller from `overlap`.
  // Several keys are read, not one. An edited order id hides a copy from the order key; an edited date hides it from the day key; a changed SKU hides
  // it from the SKU key. The tool reports the strongest match it found, names the key that produced it, and carries every key's numbers so a person
  // can see that one key matched and another did not. None of this is a verdict: it is the evidence a person decides on.
  const KEYS = [
    ['order id, amount and day', (x) => looseSig(x)],
    ['SKU, amount and day', (x) => [looseNorm(x.sku), cents(x.amount), looseNorm(x.day)].join('|')],
    ['order id and amount', (x) => [looseNorm(x.orderId), cents(x.amount)].join('|')],
  ];
  const overlap = [];
  if (parsed.length >= 2) {
    const rowsOf = parsed.map((r, fi) => (r.ok && !excluded.has(fi) ? r.rows.filter(hasIdentity) : []));
    const keySets = KEYS.map(([, f]) => rowsOf.map((rows) => new Set(rows.map(f))));
    // A second, weaker reading kept from before: the amount and the day alone.
    const weakSets = parsed.map((r, fi) => (r.ok && !excluded.has(fi) ? new Set(r.rows.filter(hasIdentity).map((x) => [looseNorm(x.currency), cents(x.amount), looseNorm(x.day)].join('|'))) : new Set()));
    for (let i = 0; i < rowsOf.length; i++) for (let j = i + 1; j < rowsOf.length; j++) {
      if (conflictFiles.has(i) && conflictFiles.has(j)) continue; // a contradiction in the settlement's identity, held with its own sentence
      const perKey = KEYS.map(([key], ki) => { const A = keySets[ki][i], B = keySets[ki][j]; const sm = A.size <= B.size ? A : B, bg = sm === A ? B : A; let hit = 0; for (const k of sm) if (bg.has(k)) hit += 1; return { key, shared: hit, of: sm.size }; });
      if (perKey.every((k) => k.of < 3)) continue;
      const ratio = (k) => (k.of ? k.shared / k.of : 0);
      let bi = 0; for (let x = 1; x < perKey.length; x += 1) if (ratio(perKey[x]) > ratio(perKey[bi]) || (ratio(perKey[x]) === ratio(perKey[bi]) && perKey[x].shared > perKey[bi].shared)) bi = x;
      const best = perKey[bi];
      const ws = weakSets[i].size <= weakSets[j].size ? weakSets[i] : weakSets[j], wb = ws === weakSets[i] ? weakSets[j] : weakSets[i];
      let weakHit = 0; for (const k of ws) if (wb.has(k)) weakHit += 1;
      // The weak reading only counts when the two files are already talking about the same settlement: without that, two unrelated files that happen
      // to share amounts and days would be held against each other.
      const sidsI = new Set(rowsOf[i].map((x) => String(x.settlementId ?? '')));
      const sharesSettlement = rowsOf[j].some((x) => sidsI.has(String(x.settlementId ?? '')));
      // Which keys may hold a pair depends on whether the two files claim the same settlement. Under one id, any key can be the strongest and the pair is
      // held on it. Under different ids, only a shared order id makes it a suspected duplicate: order ids are unique per order within a marketplace, so two
      // settlements that share them are far more likely to be one settlement reported twice than two unrelated ones, and a genuinely different settlement
      // does not share them. A shared SKU, amount and day across two ids is not enough: two settlements can carry the same product at the same price.
      const orderKeyIdx = KEYS.findIndex(([k]) => k === 'order id and amount');
      const tripped = sharesSettlement ? (ratio(perKey[0]) >= 0.5 || ratio(best) >= 0.5 || (ws.size >= 3 && weakHit / ws.size >= 0.9))
        : ratio(perKey[orderKeyIdx]) >= 0.5;
      if (tripped) {
        // The evidence, as numbers: which columns differ on the shared lines of the strongest key, and in how many rows each.
        const rowsI = rowsOf[i], rowsJ = rowsOf[j];
        const keyOf = KEYS[bi][1];
        const byKey = new Map(); for (const x of rowsJ) { const k = keyOf(x); if (!byKey.has(k)) byKey.set(k, x); }
        const diff = new Map();
        for (const x of rowsI) { const y = byKey.get(keyOf(x)); if (!y) continue; for (const [f, label] of DESCRIPTIVE) { const a1 = String(x[f] ?? ''), b1 = String(y[f] ?? ''); if (a1 !== b1) { const d = diff.get(f) ?? { field: f, label, rows: 0, example: [a1.slice(0, 40), b1.slice(0, 40)] }; d.rows += 1; diff.set(f, d); } } }
        const idsOf = (rows) => [...new Set(rows.map((x) => String(x.settlementId ?? '')).filter(Boolean))];
        overlap.push({ files: [i, j], shared: perKey[0].shared, of: perKey[0].of, key: best.key, keyShared: best.shared, keyOf: best.of, perKey,
          settlementIds: [idsOf(rowsI), idsOf(rowsJ)],
          orderless: [...keySets[0][i]].some((k) => keySets[0][j].has(k) && k.startsWith('|')), weakShared: weakHit, weakOf: ws.size, differing: [...diff.values()].sort((a, b) => b.rows - a.rows) });
      }
    }
  }
  // A pair a person resolved as one settlement is not a copy: the two files are parts of one settlement, so they are read together and reconciled
  // against the total they state, instead of each being blamed for a total it only carries part of.
  const pairKeyOf = (f) => `${Math.min(f[0], f[1])}|${Math.max(f[0], f[1])}`;
  const duplicateFiles = new Set(overlap.filter((o) => !oneSettlement.has(pairKeyOf(o.files))).flatMap((o) => o.files));
  const groups = new Map(); // settlement id + currency -> parts
  for (const [id, parts] of byId) for (const q of parts) { const k = groupKey(q, id); if (!groups.has(k)) groups.set(k, { id, cur: k.slice(id.length + 1), parts: [] }); groups.get(k).parts.push(q); }
  for (const [id, { kind, parts: all }] of identityConflicts) {
    const where = [...new Set(all.map((q) => q.fi + 1))].sort((a, b) => a - b).join(' and ');
    const curs = [...new Set(all.map((q) => currencyOfPart(q, id)).filter(Boolean))];
    const mk = (q) => [...new Set((parsed[q.fi]?.rows ?? []).filter((x) => x.settlementId === id).map((x) => String(x.marketplace ?? '').trim()).filter(Boolean))];
    const mkts = [...new Set(all.flatMap(mk))];
    const pr = (q) => { const sm = summaryOf(q, id); return sm && sm.startDay && sm.endDay ? `${normDay(sm.startDay)} to ${normDay(sm.endDay)}` : null; };
    const pers = [...new Set(all.map(pr).filter(Boolean))];
    const statedBy = all.map((q) => ({ file: q.fi + 1, stated: q.rec.expected ?? null, currency: currencyOfPart(q, id), marketplace: mk(q).join(', ') || null, period: pr(q) }));
    for (const q of all) {
      // The part keeps its own numbers even when it is held for a contradiction: its stated total is what it wrote, and its own lines are what it read. A
      // held part with no figure beside it is exactly the "cannot be checked" the office cannot act on.
      if (q.sum == null) q.sum = sumAll(q.fi, id);
      const own = q.rec.expected ?? undefined;
      for (const k of Object.keys(q.rec)) delete q.rec[k];
      Object.assign(q.rec, { settlementId: id, status: 'split_unverified', hold: kind, splitAcrossFiles: where, togetherWith: where, statedBy, expected: own, actual: q.sum == null ? null : q.sum / 100 });
      if (kind === 'currencies') q.rec.currencies = curs;
      if (kind === 'marketplaces') q.rec.marketplaces = mkts;
      if (kind === 'periods') q.rec.periods = pers;
      groups.delete(groupKey(q, id));
    }
  }
  for (const { id, cur, parts } of groups.values()) {
    if (parts.length < 2) continue;
    if (parts.some((q) => duplicateFiles.has(q.fi))) continue; // a copy is not a part
    for (const q of parts) if (q.sum == null) q.sum = cur && !cur.startsWith('?') ? sumIn(q.fi, id, cur) : sumAll(q.fi, id);
    const before = parts.map((q) => ({ fi: q.fi, status: q.rec.status, expected: q.rec.expected ?? null }));
    const where = parts.map((q) => q.fi + 1).sort((a, b) => a - b).join(' and '); // LOW-2: file order, not group order
    const per = (q) => { const s = summaryOf(q, id); return s && s.startDay && s.endDay ? `${s.startDay} to ${s.endDay}` : null; };
    const statedBy = before.map((b, i) => ({ file: b.fi + 1, stated: b.expected, period: per(parts[i]) }));
    const stated = [...new Set(before.map((b) => b.expected).filter((e) => e != null))];
    const exp = stated[0] ?? null;
    const total = parts.reduce((a, q) => a + q.sum, 0);
    const periods = [...new Set(parts.map(per).filter(Boolean))];
    // The identity of a settlement is its id, its marketplace and its period together. Two files that name the same id but different marketplaces are a
    // contradiction, not a split, and so are two different periods: each file may tie its own total and the fees would still be counted twice. A file
    // that simply omits the dates or the marketplace is unknown, not a conflict, and does not block on its own.
    const marketsOf = (q) => [...new Set((parsed[q.fi]?.rows ?? []).filter((x) => x.settlementId === id).map((x) => x.marketplace).filter(Boolean))];
    const markets = [...new Set(parts.flatMap(marketsOf))];
    const marketsDiffer = new Set(markets.map(normMkt)).size > 1; // compared the one way: trimmed, whitespace collapsed, case ignored
    // What the files show decides which hold this is, and nothing else does: the periods come from the summary rows that state one, the stated
    // totals from the files, the combined figure from the rows themselves. The sentence a person reads is built from these and claims no more.
    const hold = marketsDiffer ? 'marketplaces'
      : periods.length > 1 ? 'periods'
        : stated.length > 1 ? 'totals_differ'
          : exp != null && Math.abs(total - cents(exp)) > 1 ? 'set_does_not_tie'
            : 'split';
    for (const [i, q] of parts.entries()) {
      // A part keeps its own verdict when the other files cannot explain it: a part whose lines fall short of the total it states, where the other
      // parts' lines do not make up the difference, is a settlement that does not add up. It stays a mismatch with its own reason and stays in
      // badFiles. A part whose shortfall the other files do account for is the ordinary split, and calling that "does not add up" is the false
      // accusation decision 6 exists to stop. A mismatch with no stated total (a currency or period conflict) is never absorbed either.
      // When the files state different totals, each part's own total is the only evidence there is, so a part whose own lines miss its own total is a
      // mismatch. When they state one total, the only question the data can answer is whether the parts add up to it together, and a part cannot be
      // blamed for a gap the whole set shares. A mismatch that carries no stated total (a currency or period conflict) is never absorbed either.
      const ownTies = before[i].expected != null && Math.abs((q.sum ?? 0) - cents(before[i].expected)) <= 1;
      const keepOwnVerdict = before[i].status === 'mismatch' && (before[i].expected == null || (stated.length > 1 && !ownTies));
      if (keepOwnVerdict) { Object.assign(q.rec, { splitAcrossFiles: where, togetherWith: where, statedBy }); continue; }
      // A part is never given another file's total as its own expectation: `expected` is what THIS part stated or nothing, and `actual` is its own
      // rows. The combined figure and the gap live on their own fields, so the sentence can name them without pretending a part tied a total it
      // never wrote, and nothing stale from an older reading is left behind.
      const rec = { settlementId: id, status: 'split_unverified', hold, splitAcrossFiles: where, togetherWith: where, statedBy,
        expected: before[i].expected ?? undefined, actual: q.sum == null ? null : q.sum / 100, combinedTotal: total / 100 };
      if (exp != null) rec.statedTotal = cents(exp) / 100;
      if (exp != null && Math.abs(total - cents(exp)) > 1) rec.gap = (total - cents(exp)) / 100;
      if (periods.length > 1) rec.periods = periods;
      if (markets.length > 1) rec.marketplaces = markets;
      for (const k of Object.keys(q.rec)) delete q.rec[k];
      Object.assign(q.rec, rec);
    }
  }
  return { effective, overlap };
}

export function loadFiles(c) {
  const { p, input, health } = c;
  const badFiles = []; const unverifiedFiles = []; // P2-4: files whose completeness could not be checked
  // Each input is the file text, or { name?, text, decode? } where decode is what decodeBytes returned. The name is never read: no engine string can carry an upload name.
  const rawInputs = Array.isArray(input.settlements) ? input.settlements : input.settlement ? [input.settlement] : [];
  const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
  // B1: an input can arrive already parsed by the chunked reader ({ name?, parsed, bytes, decode? }). Without `parsed` this is the unchanged string path.
  const pre = rawInputs.map((x) => (isObj(x) && x.parsed && typeof x.parsed === 'object' ? x.parsed : null));
  const files = rawInputs.map((x, i) => (pre[i] ? '' : isObj(x) ? x.text : x));
  const decodes = rawInputs.map((x) => (x !== null && typeof x === 'object' && !Array.isArray(x) && x.decode && typeof x.decode === 'object' ? x.decode : null));
  const all = []; // rows with file index
  const unverifiedSplit = new Set(); // file index -> held because more than one file carries a settlement in it (decision 6)
  const seenBefore = new Map(), usedFromBefore = new Map(), dropped = {}, orderlessRepeat = new Map(); let skuLessRepeat = 0;
  // One limit for a seller, counted in UTF-8 bytes like the page: the summed size of all files is capped like a single file (60 MB is about 330k rows and about 440 MB of heap), with the same refusal.
  const fileBytes = files.map((t, i) => (pre[i] ? 0 : utf8Bytes(t))); const totalBytes = fileBytes.reduce((n, b) => n + b, 0); // sized once (was four full passes over every file)
  if (totalBytes > AGGREGATE_MAX_BYTES || fileBytes.some((b) => b > AGGREGATE_MAX_BYTES)) { health.rejected.push({ file: null, error: 'TOO_LARGE', message: `${files.length > 1 ? 'Your files add up' : 'This file is'} ${(totalBytes / 1e6).toFixed(1)} MB. The limit is ${AGGREGATE_MAX_BYTES / 1e6} MB. Nothing was checked, and nothing was cut off silently. Split the report into smaller date ranges (by month, or by marketplace) and audit each one.` }); return { files: [], all, badFiles, unverifiedFiles, unverifiedSplit, overlap: [] }; }
  const parsed = files.map((text, fi) => pre[fi] ?? parseSettlement(text, { maxRows: p.maxRows, ...(decodes[fi] ? { decode: decodes[fi] } : {}) }));
  // A person's decision that two files are different files, not one settlement: the files they did not keep are not read at all, so the
  // settlement they share is reconciled from the one file the person chose. Named, timed and withdrawable like a confirmation.
  // One path, not two: the decision log is folded in order, once, here, and both the bucket and the page read that single result. The fold is
  // validated against the evidence the files give now, because a decision made about one pair of files must never be applied to a different pair
  // uploaded later: the key that matched, how many lines matched, and the hash of each file it was recorded against all have to agree with this
  // run, or the decision resolves nothing and the pair stays held.
  const rawOverlap = crossFile(parsed.map((r) => ({ ...r, rows: Array.isArray(r.rows) ? r.rows.map((x) => ({ ...x })) : r.rows, reconcile: Array.isArray(r.reconcile) ? r.reconcile.map((e) => ({ ...e })) : r.reconcile })), new Set()).overlap; // the evidence in hand, before any decision drops a file from the read
  const evidenceOf = (o) => ({ key: o.key ?? 'order id, amount and day', shared: o.keyShared ?? o.shared, of: o.keyOf ?? o.of });
  // The hash the page records is of the file as it was read, so it is compared on the decoded text with a leading byte-order mark removed: that is the
  // one difference a browser and this parser can disagree on for the same bytes.
  const textSha = files.map((t) => sha256Bytes(new TextEncoder().encode(String(t).replace(/^\uFEFF/, ''))));
  const excludedFiles = new Set(); const resolutions = new Map(); const overlapRefusals = [];
  { const live = new Map();
    const pairKey = (a, b) => `${Math.min(a, b)}|${Math.max(a, b)}`;
    for (const e of (Array.isArray(c?.input?.events) ? c.input.events : [])) {
      if (!e || e.type !== 'overlap_decision') continue;
      const f = Array.isArray(e.files) ? e.files : [];
      if (f.length !== 2 || !f.every((n) => Number.isInteger(n) && n >= 0) || f[0] === f[1]) continue;
      const k = pairKey(f[0], f[1]);
      const why = (() => {
        const choice = String(e.choice ?? '');
        if (choice !== 'withdraw' && choice !== 'different_files' && choice !== 'one_settlement') return 'its choice is not one of the two answers';
        if (choice === 'different_files' && !f.includes(e.keep)) return 'the file it keeps is not one of the two files';
        const id = e.identity ?? e.by ?? {};
        if (!String(id.accountId ?? '').trim() || !String(id.displayName ?? '').trim()) return 'it does not say who made it, from a signed-in account';
        const r = String(e.reason ?? '').trim();
        if (!r) return 'it carries no typed reason';
        if (r.length > REASON_CAP) return `its reason is over ${REASON_CAP} characters, and a shortened reason is a different statement`;
        if (choice === 'withdraw') return null;
        if (Array.isArray(e.files_sha) && e.files_sha.length === 2) {
          for (let x = 0; x < 2; x += 1) if (textSha[f[x]] !== String(e.files_sha[x])) return 'the bytes of the files in this run are not the bytes it was recorded against';
        }
        const o = rawOverlap.find((x) => pairKey(x.files[0], x.files[1]) === k);
        if (!o) return 'these two files no longer share the lines it was recorded against';
        const ev = e.evidence ?? null;
        if (!ev || !String(ev.key ?? '')) return 'it carries no evidence of what the person saw';
        const now = evidenceOf(o);
        if (String(ev.key) !== String(now.key) || Number(ev.shared) !== Number(now.shared) || Number(ev.of) !== Number(now.of)) return 'the files in this run no longer match the evidence it was recorded against';
        return null;
      })();
      if (why) { overlapRefusals.push({ files: [f[0], f[1]], why }); continue; }
      if (String(e.choice) === 'withdraw') { live.delete(k); resolutions.delete(k); continue; }
      live.set(k, e); resolutions.set(k, { files: [f[0], f[1]], choice: String(e.choice), keep: Number.isInteger(e.keep) ? e.keep : null });
    }
    for (const e of live.values()) if (e.choice === 'different_files') { for (const i of e.files) if (i !== e.keep) excludedFiles.add(i); } }
  const oneSettlementPairs = new Set([...resolutions.entries()].filter(([, r]) => r.choice === 'one_settlement').map(([k]) => k));
  const { effective } = crossFile(parsed, excludedFiles, oneSettlementPairs);
  // A person who recorded that two files are one settlement has answered the only question the tool could not: that these files are all of it. When the
  // combined lines then tie the total the files state, the settlement reconciles, and each file's part is not left accused of missing money. When they
  // do not tie, nothing changes: the gap stays, because a person's word about completeness never makes arithmetic add up.
  for (const r of resolutions.values()) {
    if (r.choice !== 'one_settlement') continue;
    for (const fi of r.files) for (const rec of (effective[fi] ?? [])) {
      if (rec.status !== 'split_unverified' || rec.hold !== 'split') continue;
      if (rec.statedTotal == null || Math.abs((rec.combinedTotal ?? 0) - rec.statedTotal) > 0.01) continue;
      Object.assign(rec, { status: 'ok', resolvedWith: r.files.map((x) => x + 1), resolvedByPerson: true });
      delete rec.hold;
    }
  }
  const overlap = rawOverlap; // what the page and the hold read: the pairs as the files stand, with the decisions already folded
  // DECISION 6, the other half: a person can confirm that a set of files is the whole settlement, because a hold with no way out makes every real
  // split unauditable. A confirmation is about completeness and never about arithmetic: if the files' lines do not add to the total they state,
  // confirming the set cannot make those figures count as claimed. It is recorded with who, when, why and the exact files (index and hash), it covers only
  // the settlement it names, and it is void the moment the set changes.
  // A VALUE A FIGURE NEEDS IS TAKEN FROM THE SETTLEMENT AS A WHOLE. If any file of the settlement states the marketplace, the settlement states it,
  // and a part that leaves it blank is not held for it. Only when no part of the settlement states the value is the figure held as resting on an
  // unstated key, and a confirmation cannot cure that: a person confirms completeness, not a value. (Owner correction, 2:15.)
  const supplied = new Map(); // settlementId -> Set of the keys the settlement states somewhere, read from the rows and the summary rows themselves
  const note = (k, key, v) => { if (!k || !String(v ?? '').trim()) return; if (!supplied.has(k)) supplied.set(k, new Set()); supplied.get(k).add(key); };
  for (const pr of parsed) {
    if (!pr?.ok) continue;
    for (const row of pr.rows ?? []) { const k = String(row.settlementId ?? ''); note(k, 'marketplace', row.marketplace); note(k, 'currency', row.currency); }
    for (const sm of pr.summaries ?? []) { const k = String(sm.settlementId ?? ''); note(k, 'marketplace', sm.marketplace); note(k, 'currency', sm.currency); if (String(sm.startDay ?? '').trim() && String(sm.endDay ?? '').trim()) note(k, 'period', 'stated'); }
  }
  // THE CONFIRMATION RECORD IS AN ORDERED EVENT LOG, not a flag. A person confirms a set, withdraws because a file was wrong, and confirms
  // again once the right files arrive; that is a real path, and a flag pair cannot express it. Each human action appends an event with its
  // type, identity, the product's own time, reason and file hashes, and the settlement's state is folded from the events in order. The two
  // array inputs (confirmations, withdrawals) are converted to that list at this boundary, so a later input shape is an adapter, not a rewrite.
  //
  // WHO: the identity is the account id plus the display name as it was at that moment, built from the session (src/server/confirm-identity.js).
  // A name typed into a request is never read, and there is no string form: a confirmation that can be made from a string is not an audit record.
  // WHEN: the product's clock, never a supplied time. A person who can date their own confirmation can backdate it.
  const identityOf = (x) => {
    const b = x?.identity;
    if (b === null || typeof b !== 'object' || Array.isArray(b)) return null;
    const accountId = String(b.accountId ?? '').trim(); const displayName = String(b.displayName ?? '').trim();
    if (!accountId) return null;
    return { accountId, displayName: displayName || null };
  };
  // The record's time is the product's, never the caller's: a run that carries its own generatedAt uses it (that is the normal path, and the same
  // stamp the report carries), and a caller that supplies none still gets a real date rather than an empty field. A supplied `at` on an event is
  // never read, so nothing a request sends can date a confirmation.
  const runAt = String(input.generatedAt ?? '') || new Date().toISOString();
  // ONE ordered list of events, applied in order: a confirm, then a withdraw, then a confirm again on the corrected set is a real path.
  const eventsIn = Array.isArray(input.events) ? input.events : [];
  const confirmEvents = []; const confirmedFiles = [];
  if (eventsIn.length) {
    // sha256Bytes returns the hex digest already; spreading it here (as this line once did) turned each character of the digest into a byte.
    const sha = (t) => sha256Bytes(new TextEncoder().encode(String(t ?? '')));
    // A supplied hash is compared, never recorded: lower-case hex, outer whitespace trimmed, upper case accepted by lower-casing first. A
    // space inside the value is part of the value, so it is a mismatch and is not stripped away.
    const normHash = (v) => String(v ?? '').trim().toLowerCase();
    const bySettlement = new Map();
    for (const [fi, recs] of effective.entries()) for (const rec of recs ?? []) { if (rec?.settlementId == null) continue; const k = String(rec.settlementId); if (!bySettlement.has(k)) bySettlement.set(k, []); bySettlement.get(k).push({ fi, rec }); }
    const state = new Map(); // settlementId -> { status: 'held'|'confirmed'|'voided', confirmation: {...}|null }
    const st = (sid) => { if (!state.has(sid)) state.set(sid, { status: 'held', confirmation: null }); return state.get(sid); };

    for (const e of eventsIn) {
      // Red team pass 2, weak point (a): the store trims a settlement id when it writes the line, so the engine has to trim it too. Without
      // this, a withdrawal whose id carried a trailing space matched no confirmation, nothing was withdrawn, and the figure stayed unlocked.
      const c = e ?? {}; const sid = String(c.settlementId ?? '').trim();
      // An overlap decision is not a confirmation and never enters this fold. It names files, not a settlement, and it has its own record and its own
      // fold; letting it fall through here made the engine announce that a withdrawal of a confirmation had been refused, on a client-facing page,
      // when nobody had confirmed or withdrawn anything.
      if (String(c.type ?? '') === 'overlap_decision') continue;
      // Each event keeps the person's own typed reason as `reason`, and the sentence that describes the outcome as `outcomeText`: a refusal, a void
      // or a withdrawal that does not carry what the person wrote is not a record of it.
      const log = (type, sid2, outcome, why, who, extra = {}) => confirmEvents.push({ type, settlementId: sid2, outcome, reason: extra.reason ?? (String(c?.reason ?? '').trim() || why), outcomeText: why, identity: who ?? null, at: runAt, ...extra });
      const parts = bySettlement.get(sid) ?? [];
      const who = identityOf(c); const S = st(sid);
      if (String(e.type ?? '') === 'confirm') {
        if (!parts.length) { log('confirm', sid, 'refused', 'there is no settlement with this id in the files, so there is nothing to confirm', who); continue; }
        if (!who) { log('confirm', sid, 'refused', 'a confirmation has to come from a signed-in account, and this one names no account id, so it was refused', null); continue; }
        if (c?.mayConfirm !== true) { log('confirm', sid, 'refused', 'this person does not have the right to confirm a file set, so the confirmation was refused', who); continue; }
        const reason = String(c?.reason ?? '').trim();
        if (!reason) { log('confirm', sid, 'refused', 'a confirmation needs a typed reason, and this one is empty, so it was refused', who); continue; }
        if (S.status === 'confirmed') { log('confirm', sid, 'refused', 'this settlement is already confirmed', who); continue; }
        if (parts.some((p) => p.rec.status !== 'split_unverified')) { log('confirm', sid, 'refused', 'only a settlement that more than one file carries can be confirmed', who); continue; }
        // A confirmation confirms completeness, not a value: if no part of the settlement states a key the figures need, the confirmation is refused and
      // the figures stay held for the unstated key.
      const statedHere = supplied.get(sid) ?? new Set();
      if (!statedHere.has('marketplace')) { log('confirm', sid, 'refused', 'the settlement states no marketplace in any of its files, and a confirmation confirms completeness, not a value, so it was refused', who); continue; }
      if (!statedHere.has('period')) { log('confirm', sid, 'refused', 'the settlement states no period in any of its files, and a confirmation confirms completeness, not a value, so it was refused', who); continue; }
      if (!statedHere.has('currency')) { log('confirm', sid, 'refused', 'the settlement states no currency in any of its files, and a confirmation confirms completeness, not a value, so it was refused', who); continue; }
      if (parts.some((p) => (p.rec.currencies ?? []).length > 1)) { log('confirm', sid, 'refused', 'the files state different currencies for this settlement, so a confirmation cannot join them', who); continue; }
        if (parts.some((p) => (p.rec.marketplaces ?? []).length > 1) || parts.some((p) => (p.rec.periods ?? []).length > 1)) { log('confirm', sid, 'refused', 'the files contradict each other on the marketplace or the period of this settlement, so a person cannot confirm that they are one thing', who); continue; }
        const computed = (i) => sha(files[i] ?? '');
        const named = Array.isArray(c?.files) ? c.files : [];
        // THE HASH IS COMPUTED, NEVER TAKEN, and it is the identity of a file: a supplied hash that disagrees means the file a person confirmed is
        // not the file in front of us, and that has its own sentence.
        // THE HASH IS THE IDENTITY AND THE INDEX IS ONLY A LABEL: the same files in another order, or numbered differently, are the same set. So the
        // comparison is between the set of hashes the parts hold and the set of hashes the confirmation names, never position by position.
        const haveHashes = [...new Set(parts.map((p) => computed(p.fi)))].sort();
        const namedHashes = [...new Set(named.map((x) => normHash(x?.sha256)))].sort();
        const sameHashes = haveHashes.length === namedHashes.length && haveHashes.every((h, i) => h === namedHashes[i]);
        if (!sameHashes) { log('confirm', sid, 'void', 'the confirmation was refused and no longer applies: the files a person confirmed are not the files in this run, so the set has changed since it was confirmed', who, { reason }); S.status = 'voided'; continue; }
        // A confirmation must name EVERY file of the settlement: one that names only some of them confirms nothing, not even the files it names.
        if (namedHashes.length !== parts.length) { log('confirm', sid, 'refused', 'a confirmation has to name every file that carries the settlement, and this one named only some of them, so it was refused', who); continue; }
        const one = parts[0].rec;
        // The arithmetic a confirmation cannot fix is the SET's own: its lines together against the total the files state. One part's own gap is
        // not that check, because a part holds only some of the rows and may state the whole total, so its own figure is short by design.
        const setGap = one.combinedTotal != null && one.statedTotal != null ? Number((Number(one.combinedTotal) - Number(one.statedTotal)).toFixed(2)) : null;
        if (setGap != null && Math.abs(setGap) > 0.01) { log('confirm', sid, 'refused', 'the lines of these files do not add to the total they state, so confirming the set cannot make those figures count as claimed', who); continue; }
        S.status = 'confirmed';
        S.confirmation = { by: who.accountId, byName: who.displayName, at: runAt, reason, files: parts.map((p) => ({ index: p.fi, sha256: computed(p.fi) })).sort((a, b) => a.index - b.index) };
        log('confirm', sid, 'confirmed', 'a person confirmed that these files are the whole settlement', who, { files: S.confirmation.files, reason });
        continue;
      }
      // WITHDRAWAL: a person who confirmed in error needs a way back that is not editing a file. It is a new fact appended to the record, never
      // an erasure: the confirmation stays in the log with what it said, the withdrawal names what it withdraws, and the set goes back to held.
      // Someone other than the confirmer may withdraw if they hold the right, because a withdrawal only moves toward Hold and a confirmation must
      // not stand because its author is away or gone.
      const reason = String(c?.reason ?? '').trim();
      if (!who) { log('withdraw', sid, 'refused', 'a withdrawal has to come from a signed-in account, and this one names no account id, so it was refused', null); continue; }
      if (c?.mayWithdraw !== true) { log('withdraw', sid, 'refused', 'this person does not have the right to withdraw a confirmation, so the withdrawal was refused and the confirmation stands', who); continue; }
      if (!reason) { log('withdraw', sid, 'refused', 'a withdrawal needs a typed reason, and this one is empty, so it was refused', who); continue; }
      if (S.status === 'held' && !S.confirmation) { log('withdraw', sid, 'nothing_to_withdraw', 'there was no confirmation of this settlement in this run, so there was nothing to withdraw', who); continue; }
      const was = S.confirmation ?? null;
      const alreadyVoid = S.status === 'voided';
      S.status = 'voided'; S.confirmation = null;
      log('withdraw', sid, alreadyVoid ? 'withdrawn_after_void' : 'withdrawn', 'a person withdrew their confirmation, so the figures are held again', who, { withdraws: was, alreadyVoid, reason });
      for (const p of parts) confirmedFiles.push({ file: p.fi, settlementId: sid, by: who.accountId, byName: who.displayName, at: runAt, withdrawn: true });
    }
    // The state the fold ended on is what the figures carry.
    for (const [sid, S] of state.entries()) for (const p of bySettlement.get(sid) ?? []) {
      if (S.status === 'confirmed') Object.assign(p.rec, { status: 'split_confirmed', by: S.confirmation.by, byName: S.confirmation.byName, at: S.confirmation.at, reason: S.confirmation.reason, files: S.confirmation.files });
      else if (p.rec.status === 'split_confirmed') Object.assign(p.rec, { status: 'split_unverified', confirmationWithdrawn: true });
    }
  }
  files.forEach((text, fi) => {
    const r = parsed[fi];
    if (!r.ok) { health.rejected.push({ file: fi, error: r.error, message: ingestText(r.message) }); const t = `file ${fi + 1} was not read, so it is in none of the figures in this report. ${ingestText(r.message)}`.trim(); health.dataQuality.push(t); health.blindSpots.push(t); return; }
    // THE BLANK-KEY RULE, in one place. A key a line needs that the file does not state is recorded here, and every figure that rests on such a line is
    // held for it by the gate: shown with its amount, in no total, with a sentence naming the key. Row keys are recorded per row (the gate reads them by
    // the lines a figure cites); a key that belongs to the file as a whole, like the settlement period, is recorded on the file. Adding a key is one row
    // in this list and nothing else. A blank is unknown, not a conflict: it never becomes a contradiction sentence.
    const blankRowKeys = [];
    // A key is unstated only when no part of that row's settlement states it anywhere.
    const unstated = (key, get) => r.rows.some((x) => (String(get(x) ?? '').trim() ? false : !(supplied.get(String(x.settlementId ?? ''))?.has(key))));
    if (r.rows.some((x) => !String(x.settlementId ?? '').trim())) blankRowKeys.push('settlement id');
    if (unstated('marketplace', (x) => x.marketplace)) blankRowKeys.push('marketplace');
    if (unstated('currency', (x) => x.currency)) blankRowKeys.push('currency');
    const blankPeriod = r.summaries.some((x) => (!String(x.startDay ?? '').trim() || !String(x.endDay ?? '').trim()) && !supplied.get(String(x.settlementId ?? ''))?.has('period'));
    const blankKeys = [...blankRowKeys, ...(blankPeriod ? ['settlement period'] : [])];
    if (blankKeys.length) health.dataQuality.push(`file ${fi + 1}: ${blankKeys.length === 1 ? 'a key' : 'keys'} these lines need ${blankKeys.length === 1 ? 'is' : 'are'} not stated in the file (${blankKeys.join(', ')}), so every figure that rests on ${blankKeys.length === 1 ? 'it' : 'them'} is held and is in no total. A blank is not a disagreement with another file; it is simply not known.`);
    // The blank-key fields are written only when there is something to say: a clean file's record stays byte-identical to what it was, so a report over
    // clean files does not change because the rule exists.
    const fileRec = { file: fi, rows: r.stats.used, summaryRows: r.stats.summaryRows, skipped: { badAmount: r.stats.badAmount, badDate: r.stats.badDate, ambiguousDate: r.stats.ambiguousDate, shortLine: r.stats.shortLine, longLine: r.stats.longLine }, convention: r.convention, truncated: r.stats.truncated, settlementIds: [...new Set(r.rows.map((x) => x.settlementId))] };
    if (blankKeys.length) { fileRec.blankKeys = blankPeriod ? ['settlement period'] : []; fileRec.blankRowKeys = blankRowKeys; }
    health.files.push(fileRec);
    for (const n of r.notes) health.notes.push(`file ${fi + 1}: ${ingestText(n)}`);
    { const d = decodes[fi]; const enc = { file: fi, encoding: d?.encoding ?? null, guessed: d ? !!d.guessed : null, bom: d ? !!d.bom : null, issues: d && Array.isArray(d.issues) ? d.issues.map((i) => ({ code: String(i.code), message: ingestText(i.message) })) : [] };
      (health.encodings ??= []).push(enc);
      for (const i of enc.issues) health.dataQuality.push(`file ${fi + 1}: ${i.message}`.trim());
      if (d && enc.encoding && !/^utf-?8$/i.test(enc.encoding)) health.dataQuality.push(`file ${fi + 1} was read as ${enc.encoding}${enc.guessed ? ' (detected from the bytes, not stated by the file)' : ''}.`);
      (health.ingest ??= []).push({ file: fi, items: describeSettlement(r).map((it) => (it && typeof it.text === 'string' ? { ...it, text: ingestText(it.text) } : it)) }); }
    { const st = r.stats, hf = health.files[health.files.length - 1]; hf.reconcile = effective[fi] ?? r.reconcile; hf.collapsedDuplicates = st.collapsedDuplicates; const dq = health.dataQuality; const F = `file ${fi + 1}`;
      const sk = st.badAmount + st.badDate + st.ambiguousDate + st.shortLine;
      if (sk) dq.push(`${F}: ${sk} of ${pl(st.dataLines - st.blank - st.summaryRows, 'data line', 'data lines')} could not be fully read (unreadable amount: ${st.badAmount}, unreadable date: ${st.badDate}, ambiguous day/month date: ${st.ambiguousDate}, line too short: ${st.shortLine}). Unreadable amounts are left out of every check, so money figures may be understated.`);
      if (st.subCentAmounts) dq.push(`${F}: ${st.subCentAmounts} ${pl(st.subCentAmounts, 'amount has', 'amounts have')} more decimal places than their currency's smallest unit and were rounded to it, the same way the file total is checked. The original amounts stay on their rows.`);
      if (st.oddQuantity) dq.push(`${F}: ${pl(st.oddQuantity, 'line', 'lines')} had a quantity that is not a whole positive number (for example 1.5 or -1). Those lines are not used to count units, so unit counts and money may be understated.`);
      if (st.replacementChars) dq.push(`${F}: ${pl(st.replacementChars, 'character', 'characters')} could not be decoded (the file may not be UTF-8 text). Text such as SKUs or descriptions may be wrong, so matches can be missed.`);
      if (st.truncated) dq.push(`${F}: the file looks cut off or too large. Only the part that was read is checked.`);
      const rec = effective[fi] ?? r.reconcile; const bad = rec.filter((x) => x.status === 'mismatch');
      if (bad.length) { badFiles.push(fi);
        // Diff review of c90be08c, finding 1: a settlement whose summary row and lines disagree on the currency is not a file that "does
        // not add up". Its total cannot be checked at all, and saying it may be cut off or missing rows sends the office looking for rows
        // that are not missing. The two shapes get their own sentence.
        const conflict = bad.filter((x) => /currency|period/.test(x.reason ?? ''));
        const sums = bad.filter((x) => !conflict.includes(x));
        if (sums.length) dq.push(`${F}: ${pl(sums.length, 'settlement', 'settlements')} ${vb(sums.length, 'does', 'do')} NOT add up to the total written in the file itself (${sums.slice(0, 5).map((x, i) => `${plainToken(x.settlementId, 'settlement ' + (i + 1))}: lines add to ${x.actual ?? '?'}${x.splitAcrossFiles ? ` (counting the lines in files ${x.splitAcrossFiles} together)` : ''}, file says ${x.expected ?? '?'}`).join('; ')}). The file may be cut off, missing rows, changed, or partly unreadable. Findings from this file are marked not reliable and are left out of the totals.`);
        if (conflict.length) dq.push(`${F}: ${pl(conflict.length, 'settlement', 'settlements')} cannot be checked against the total written in the file itself, because its summary row and its lines do not describe the same thing (${conflict.slice(0, 5).map((x, i) => `${plainToken(x.settlementId, 'settlement ' + (i + 1))}: ${x.reason}`).join('; ')}). Nothing is missing from the file; the total is not checkable as written, so the whole file is held: every finding from it is marked not reliable and left out of the totals.`); }
      const col = rec.filter((x) => x.status === 'ok_after_duplicate_collapse'); if (col.length) dq.push(`${F}: ${pl(st.collapsedDuplicates, 'exact duplicate line', 'exact duplicate lines')} ${vb(st.collapsedDuplicates, 'was', 'were')} removed because the settlement only adds up to its stated total without them.`);
      const ns = rec.filter((x) => x.status === 'no_summary' || x.status === 'unreadable_total'); if (ns.length) dq.push(`${F}: ${pl(ns.length, 'settlement', 'settlements')} ${vb(ns.length, 'has', 'have')} no readable summary total, so completeness could not be checked.`);
      // DECISION 6: a settlement carried by more than one file is held, and the sentence says only what the files show: the combined lines, the
      // stated total and the gap, the periods, the currencies, the files. It never claims a comparison that was not made, and no status code
      // reaches the text.
      const su = rec.filter((x) => x.status === 'split_unverified');
      if (su.length) {
        unverifiedFiles.push(fi); unverifiedSplit.add(fi);
        const f2 = (v) => (v == null ? '' : sumText(Number(v)));
        for (const kind of ['currencies', 'marketplaces', 'periods', 'totals_differ', 'set_does_not_tie', 'split']) {
          const list = su.filter((x) => (x.hold ?? 'split') === kind);
          if (!list.length) continue;
          const n = list.length; const files = [...new Set(list.map((x) => x.splitAcrossFiles))].join('; '); const one = list[0];
          const head = `${F}: ${pl(n, 'settlement', 'settlements')} ${vb(n, 'is', 'are')} held: more than one file carries part of it (files ${files})`;
          if (kind === 'currencies') dq.push(`${head}, and the files state different currencies for it (${[...new Set(list.flatMap((x) => x.currencies ?? []))].join(' and ')}). A settlement is in one currency, so this is either two settlements that share an id or a damaged file. Nothing here can be claimed and nothing here is counted in a total.`);
          else if (kind === 'marketplaces') dq.push(`${head}, and the files name different marketplaces for it (${[...new Set(list.flatMap((x) => x.marketplaces ?? []))].join(' and ')}). A settlement belongs to one marketplace, so this is a contradiction and not a split; bring the files that match, or check which marketplace this id belongs to. Nothing here is called wrong, and nothing here can be claimed or counted in a total.`);
          else if (kind === 'periods') dq.push(`${head}, and the files state different periods for it (${[...new Set(list.flatMap((x) => x.periods ?? []))].join('; ')}), so they cannot be checked as one settlement. Nothing here is called wrong, and nothing here can be claimed or counted in a total.`);
          else if (kind === 'totals_differ') dq.push(`${head}, and the files state different totals for it (${(one.statedBy ?? []).filter((b) => b.stated != null).map((b) => `file ${b.file} states ${b.stated}`).join(', ')}), so the run cannot tell whether these files are two halves of one settlement, or two settlements that happen to share an id. Nothing here is called wrong, and nothing here can be claimed or counted in a total.`);
          else if (kind === 'set_does_not_tie') dq.push(`${head}. Read together, their lines add to ${f2(one.combinedTotal)}, but the total the files state is ${f2(one.statedTotal)}, so ${f2(Math.abs(one.gap ?? 0))} is missing and the files do not add up even when they are read together. Nothing here can be claimed or counted in a total until someone finds what is missing.`);
          else dq.push(`${head}. What the files show: their lines together add to ${f2(one.combinedTotal)}${one.statedTotal != null ? `, and the total they state is ${f2(one.statedTotal)}, which matches` : ', and no file states a total for it, so there is nothing to check them against'}. What they do not say: nothing in the files says they are all of it, and Amazon's settlement report has no field that could say it. Someone has to confirm that these files are the whole settlement; until then their figures are held as unverified and left out of the totals.`);
        }
      }
      const covered = rec.length > 0 && rec.every((x) => x.splitAcrossFiles && (x.status === 'ok' || x.status === 'split_confirmed')); // a confirmed set covers the file: a person confirmed completeness // summary row lives in another file of the same settlement
      if (ns.length || (!r.summaries.length && !covered)) unverifiedFiles.push(fi);
      if (!r.summaries.length && !ns.length && !covered) dq.push(`${F}: no settlement summary row found, so completeness could not be checked.`); }
    if (r.missingOptional.includes('quantity-purchased')) health.blindSpots.push(`file ${fi + 1}: no quantity-purchased column, per-unit fees cannot be computed`);
    // F12c: partly overlapping files (under the 50% refusal) count each repeated order line once. The key is order identity
    // (order id, item code, sku, type, amount type, description, date and the line's own amount), never an amount or sku+date alone,
    // so two different orders with equal amounts stay separate (F12d). Rows with no order id are never merged.
    // A file a person did not keep is not read at all: its rows never reach the derive, the dedupe or any figure. Before this, the kept file's own
    // figures vanished because the other file's rows were still fed to the dedupe, which collapsed the kept file's lines as repeats of a file nobody
    // had kept, and the person who kept the file holding the 2.50 saw no 2.50 anywhere.
    if (excludedFiles.has(fi)) return;
    const mine = new Map(); const laterFiles = fi < files.length - 1; // signatures are read only by a later file or against an earlier one
    if (!laterFiles && seenBefore.size === 0) { for (const x of r.rows) { x.file = fi; all.push(x); } return; }
    for (const x of r.rows) {
      x.file = fi;
      if (!x.orderId && (hasIdentity(x) || x.day)) { const k = sig(x); mine.set(k, (mine.get(k) ?? 0) + 1); if ((seenBefore.get(k) ?? 0) > 0) { if (x.sku) orderlessRepeat.set(x.sku, (orderlessRepeat.get(x.sku) ?? 0) + 1); else skuLessRepeat++; x.repeatedElsewhere = true; } }
      if (x.orderId) { const k = looseSig(x); const have = (seenBefore.get(k) ?? 0) - (usedFromBefore.get(k) ?? 0); mine.set(k, (mine.get(k) ?? 0) + 1); if (have > 0) { usedFromBefore.set(k, (usedFromBefore.get(k) ?? 0) + 1); dropped[fi] = (dropped[fi] ?? 0) + 1; continue; } }
      all.push(x);
    }
    for (const [k, n] of mine) seenBefore.set(k, (seenBefore.get(k) ?? 0) + n);
    usedFromBefore.clear();
  });
  // The dedupe count is returned, not written here: whether those lines were counted or held depends on whether the pair that shares them was
  // resolved, and only the caller knows that. A sentence that says money was counted while the pair is held tells a person something untrue.
  const dedupedLines = Object.values(dropped).reduce((s, n) => s + (n || 0), 0);
  if (overlap.length) { orderlessRepeat.clear(); skuLessRepeat = 0; }
  if (skuLessRepeat) health.dataQuality.push(`${pl(skuLessRepeat, 'line with no order id and no SKU', 'lines with no order id and no SKU')} also ${vb(skuLessRepeat, 'appears', 'appear')} in another file you uploaded (same description, date and amount). ${skuLessRepeat === 1 ? 'It was' : 'They were'} counted in each file, so the amount listed for such lines may include ${skuLessRepeat === 1 ? 'it' : 'them'} twice.`);
  { const n = [...orderlessRepeat.values()].reduce((s, v) => s + v, 0); if (n) health.dataQuality.push(`${pl(n, 'line with no order id', 'lines with no order id')} also ${vb(n, 'appears', 'appear')} in another file you uploaded (same SKU, description, date and amount). ${n === 1 ? 'It was' : 'They were'} counted in each file, so figures for ${n === 1 ? 'that SKU are' : 'those SKUs are'} held for review.`); }
  if (confirmEvents.length) health.confirmations = confirmEvents;
  // Only the state a settlement ended on speaks on a figure: a confirmation that was withdrawn or voided keeps its place in the log but stops
  // telling a reader the figures are confirmed. Every refusal is said, because a refusal that is not recorded cannot be checked.
  const lastEvent = new Map(); for (const e of confirmEvents) lastEvent.set(e.settlementId, e);
  for (const e of confirmEvents) {
    const F = e.settlementId ? `settlement ${plainToken(e.settlementId, 'one settlement')}` : 'a settlement';
    const day = String(e.at ?? '').slice(0, 10);
    const name = String(e.identity?.displayName ?? e.identity?.accountId ?? '').replace(/[<>]/g, '').trim().slice(0, 80) || 'the person';
    if (e.type === 'withdraw') {
      if (e.outcome === 'refused') { health.dataQuality.push(`A withdrawal of the confirmation of ${F} was refused: ${e.outcomeText ?? e.reason}.`); continue; }
      if (e.outcome === 'nothing_to_withdraw') { health.dataQuality.push(`Nothing was withdrawn for ${F}: ${e.outcomeText ?? e.reason}.`); continue; }
      const said = String(e.withdraws?.reason ?? '').slice(0, 200);
      health.dataQuality.push(`${name} withdrew the confirmation of ${F} on ${day}, so its figures are held again and nothing from it is counted. The reason recorded: ${String(e.reason ?? '').slice(0, 200)}.${said ? ` The confirmation it withdraws said: ${said}` : ''}`);
      continue;
    }
    if (e.outcome === 'confirmed') { if (lastEvent.get(e.settlementId) === e) health.dataQuality.push(`The confirmation of ${F} stands: the tool could not check that these files are the whole settlement, and ${name} confirmed on ${day} that they are. The reason recorded: ${String(e.reason ?? '').slice(0, 200)}`); continue; }
    if (e.outcome === 'void') { health.dataQuality.push(`The confirmation of ${F} no longer applies: the files a person confirmed are not the files in this run, so its figures are held again. The reason it was given: ${String(e.reason ?? '').slice(0, 200)}`); continue; }
    health.dataQuality.push(`A confirmation of ${F} was refused: ${e.outcomeText ?? e.reason}.`);
  }
  return { files, all, badFiles, unverifiedFiles, unverifiedSplit, settlementSupply: supplied, splitConfirmed: confirmedFiles, overlap, resolutions, overlapRefusals, orderlessRepeat, dedupedLines };
}
