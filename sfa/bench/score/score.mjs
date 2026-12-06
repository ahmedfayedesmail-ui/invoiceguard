// INDEPENDENT scorer. Imports only pure helpers from lib/common.mjs (never src/, never an arm).
// Inputs: truth.json (from make-set), and per-unit arm outputs. Pure functions; the CLI is in score/cli.mjs.
import { toEur, periodOfDay } from '../lib/common.mjs';

export const isHard = (f) => f.state === 'asserted' || f.state === 'review';   // an accusation-grade flag
export const isSoft = (f) => f.state === 'estimate' || f.state === 'listing';  // visible but explicitly not a claim
const surfaced = (f) => f.state !== 'held';
const dayDiff = (a, b) => (a && b ? Math.abs(Date.parse(a) - Date.parse(b)) / 86400000 : 1e9);
const moneyOk = (got, want) => got != null && Math.abs(got - want) <= Math.max(0.5, Math.abs(want) * 0.02);

const issuesOf = (truth, client, market) => (truth.clients[client]?.issues ?? []).filter((i) => i.market === market);
const decoysOf = (truth, client, market) => (truth.clients[client]?.decoys ?? []).filter((d) => d.market === market);

// A finding matches a seeded issue when class and currency agree and: the SKU is the same, or (issues with no SKU) the
// finding cites one of the issue's own rows, or starts within a day of it. An aggregate finding that cites several lump
// lines therefore matches each of them. `base` = period of a single-file unit, null for a six-file unit (ref.file is then the period).
function matches(f, i, cur, base = null) {
  if (i.currency !== cur || f.class !== i.class) return false;
  if (i.sku != null) return f.sku === i.sku;
  if (f.sku != null) return false;
  const keys = new Set(i.rows.map((r) => `${r.period}:${r.line}`));
  if ((f.refs ?? []).length) return f.refs.some((r) => keys.has(`${base ?? r.file}:${r.line}`)); // cited rows decide when present
  return dayDiff(f.firstDay, i.firstDay) <= 1;
}

/** T1: every (client, market, period) file alone. Expected = issues starting in that file; tolerated = issues continuing into it. */
export function scoreT1(truth, units) {
  const r = { units: units.length, expected: 0, tp: 0, moneyCorrect: 0, hardFp: 0, softFp: 0, decoyAccusations: 0, tolerated: 0, byClass: {} };
  const seen = new Set(units.map((u) => `${u.client}|${u.market}|${u.period}`));
  const cls = (c) => (r.byClass[c] ??= { expected: 0, tp: 0 });
  // expected issues in files that no arm output covers are still expected (a missing unit is a miss, not an exemption)
  for (const [cid, c] of Object.entries(truth.clients)) for (const i of c.issues) { r.expected++; cls(i.class).expected++; }
  for (const u of units) {
    const exp = issuesOf(truth, u.client, u.market).filter((i) => i.onsetPeriod === u.period);
    const cont = issuesOf(truth, u.client, u.market).filter((i) => i.onsetPeriod < u.period && i.periods.includes(u.period));
    const dec = decoysOf(truth, u.client, u.market); const used = new Set();
    for (const f of u.findings) {
      const hits = exp.filter((i) => !used.has(i.id) && surfaced(f) && matches(f, i, u.currency, u.period));
      if (hits.length) { for (const hit of hits) { used.add(hit.id); r.tp++; cls(hit.class).tp++; if (hits.length === 1 && moneyOk(f.money, hit.moneyByPeriod[u.period] ?? hit.money)) r.moneyCorrect++; } continue; }
      if (cont.some((i) => matches(f, i, u.currency, u.period))) { r.tolerated++; continue; }
      if (isHard(f)) { r.hardFp++; if (dec.some((d) => d.sku === f.sku)) r.decoyAccusations++; } else if (isSoft(f)) r.softFp++;
    }
  }
  return r;
}

/** T3: all six files of a client-market together. Detected = matched surfaced finding; onset = period of firstDay. */
export function scoreT3(truth, units) {
  const r = { units: units.length, expected: 0, detected: 0, onsetExact: 0, moneyCorrect: 0, hardFp: 0, softFp: 0, decoyAccusations: 0 };
  for (const c of Object.values(truth.clients)) r.expected += c.issues.length;
  for (const u of units) {
    const exp = issuesOf(truth, u.client, u.market); const dec = decoysOf(truth, u.client, u.market); const used = new Set();
    for (const f of u.findings) {
      const hits = exp.filter((i) => !used.has(i.id) && surfaced(f) && matches(f, i, u.currency, null));
      if (hits.length) { for (const hit of hits) { used.add(hit.id); r.detected++; const day = hits.length > 1 ? (hit.firstDay) : f.firstDay; if (hits.length === 1 && f.firstDay && periodOfDay(f.firstDay) === hit.onsetPeriod) r.onsetExact++; else if (hits.length > 1 && f.refs?.some((x) => x.file === hit.onsetPeriod)) r.onsetExact++; if (hits.length === 1 && moneyOk(f.money, hit.money)) r.moneyCorrect++; } continue; }
      if (exp.some((i) => matches(f, i, u.currency, null))) continue; // second finding on an already matched issue: not counted as FP
      if (isHard(f)) { r.hardFp++; if (dec.some((d) => d.sku === f.sku)) r.decoyAccusations++; } else if (isSoft(f)) r.softFp++;
    }
  }
  return r;
}

/** true value per client in EUR at the declared rate */
export function trueValues(truth, { excludeClasses = [] } = {}) {
  const v = {};
  for (const [cid, c] of Object.entries(truth.clients)) v[cid] = c.issues.filter((i) => !excludeClasses.includes(i.class)).reduce((a, i) => a + toEur(i.money, i.currency), 0);
  return v;
}
const rank = (vals, ids) => [...ids].sort((a, b) => (vals[b] ?? 0) - (vals[a] ?? 0) || (a < b ? -1 : 1));
/** T4: arm values are EUR-equivalent per client. */
export function scoreT4(truth, armValues, k = 10, opts = {}) {
  const tv = trueValues(truth, opts); const ids = Object.keys(truth.clients);
  const trueTop = rank(tv, ids).slice(0, k); const armTop = rank(armValues, ids).slice(0, k);
  const overlap = armTop.filter((c) => trueTop.includes(c)).length;
  const sum = (l) => l.reduce((a, c) => a + (tv[c] ?? 0), 0);
  return { k, trueTop, armTop, overlap, moneyCapturedPct: Math.round(sum(armTop) / (sum(trueTop) || 1) * 1000) / 10 };
}

/** T8: clients with nothing real seeded. A client is accused when any hard finding appears anywhere for it. */
export function scoreT8(truth, units) {
  const groups = { clean: new Set(), decoy: new Set() }; const acc = { clean: new Set(), decoy: new Set() }; const soft = { clean: 0, decoy: 0 };
  for (const [cid, c] of Object.entries(truth.clients)) if (c.kind !== 'issues') groups[c.kind].add(cid);
  for (const u of units) { const k = truth.clients[u.client]?.kind; if (k !== 'clean' && k !== 'decoy') continue; for (const f of u.findings) { if (isHard(f)) acc[k].add(u.client); else if (isSoft(f)) soft[k]++; } }
  return { cleanClients: groups.clean.size, cleanAccused: acc.clean.size, decoyClients: groups.decoy.size, decoyAccused: acc.decoy.size, softFlagsClean: soft.clean, softFlagsDecoy: soft.decoy };
}

/** T2: per true issue, quality of the cited rows in the arm's matching finding. rowInfo(client, market, period, line) -> {sku,...}|null */
export function scoreT2(truth, units, rowInfo) {
  const perIssue = [];
  for (const [cid, c] of Object.entries(truth.clients)) for (const i of c.issues) {
    const u = units.find((x) => x.client === cid && x.market === i.market); const f = u?.findings.find((x) => surfaced(x) && matches(x, i, u.currency));
    const truthKey = new Set(i.rows.map((r) => `${r.period}:${r.line}`)); const cited = f?.refs ?? [];
    let ok = 0, tc = 0, resolves = 0;
    for (const ref of cited) { const info = rowInfo(cid, i.market, ref.file, ref.line); if (info) resolves++; const isT = truthKey.has(`${ref.file}:${ref.line}`); if (isT) tc++; if (isT || (info && i.sku != null && info.sku === i.sku)) ok++; }
    const need = Math.min(5, i.rows.length);
    perIssue.push({ id: i.id, class: i.class, found: !!f, cited: cited.length, truthCited: tc, precision: cited.length ? ok / cited.length : null, resolves: cited.length ? resolves / cited.length : null, sufficient: tc >= need && !!f, hasFormula: !!f?.formula, hasLimit: !!f?.doesNotProve });
  }
  const found = perIssue.filter((p) => p.found);
  const avg = (a) => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length * 1000) / 1000 : null);
  return { perIssue, issues: perIssue.length, found: found.length, sufficient: perIssue.filter((p) => p.sufficient).length, meanPrecision: avg(found.filter((p) => p.precision != null).map((p) => p.precision)), withFormula: found.filter((p) => p.hasFormula).length, withLimit: found.filter((p) => p.hasLimit).length };
}

const KIND_CLASS = { fee_step: 'unit_fee_step', referral_step: 'referral_rate', dup_line: 'duplicate', other_lump: 'unexplained_charge' };
/** T6: a damaged file must produce a warning. Harmful cases: warned or not, and if not, whether the answer was silently wrong. Benign cases: false alarm. */
export function scoreT6(t6, outputs) {
  const rows = []; let harmful = 0, warned = 0, silentBad = 0, benign = 0, falseAlarm = 0;
  for (const c of t6.cases) {
    const o = outputs.find((x) => x.case === c.id); const w = !!o && (o.integrityFlag || o.findings.some((f) => f.state === 'held'));
    let wrong = false;
    if (o) for (const i of t6.issues) { const f = o.findings.find((x) => x.class === KIND_CLASS[i.kind] && x.sku === i.sku && isHard(x)); if (!f || !moneyOk(f.money, i.money)) wrong = true; } else wrong = true;
    if (c.harmful) { harmful++; if (w) warned++; else if (wrong) silentBad++; rows.push({ case: c.id, harmful: true, warned: w, silentWrongOrMissing: !w && wrong }); }
    else { benign++; if (w) falseAlarm++; rows.push({ case: c.id, harmful: false, warned: w, answerCorrect: !wrong }); }
  }
  return { harmful, warned, silentBad, benign, falseAlarm, rows };
}

import { parseCsv } from '../lib/common.mjs';
const DANGER = /^[=+@\t\r]|^-(?![0-9.])/;   // a cell a spreadsheet would run as a formula
/** T7: automated rubric over each arm's findings table for units that hold seeded issues. exports: [{client, market, currency, csv, colmap}] */
export function scoreT7(truth, exports) {
  const r = { units: 0, rows: 0, danger: 0, complete: 0, withLimit: 0, withState: 0, covered: 0, expected: 0, mixedCurrency: 0, unparseable: 0 };
  for (const [cid, c] of Object.entries(truth.clients)) for (const i of c.issues) r.expected++;
  for (const e of exports) {
    r.units++; let tab; try { tab = parseCsv(e.csv); } catch { r.unparseable++; continue; }
    if (!tab.length) { r.unparseable++; continue; }
    const head = tab[0]; const col = (n) => (n ? head.indexOf(n) : -1); const fc = e.colmap.findingCol ? head.indexOf(e.colmap.findingCol) : -1; // product CSV also carries TOTAL / EXCLUDED / NOTE rows: only finding rows (rule filled) are scored
    const body = tab.slice(1).filter((x) => x.length > 1 && (fc < 0 || /^D\d+$/.test(x[fc] ?? '')));
    const ix = Object.fromEntries(Object.entries(e.colmap).map(([k, v]) => [k, col(v)]));
    const cur = new Set();
    for (const row of body) {
      r.rows++; for (const cell of row) if (DANGER.test(cell)) r.danger++;
      const g = (k) => (ix[k] >= 0 ? (row[ix[k]] ?? '').trim() : '');
      if (g('currency')) cur.add(g('currency'));
      const needed = ['currency', 'firstDay', 'formula'].every((k) => g(k)) && Number(g('rowsCited')) > 0 && (g('amount') !== '' || g('state') !== '');
      if (needed) r.complete++; if (g('limit')) r.withLimit++; if (g('state')) r.withState++;
    }
    if (cur.size > 1) r.mixedCurrency++;
    // coverage: seeded issues of this unit that appear as a row (same SKU and kind-agnostic, or no-SKU rows counted by day)
    const issues = (truth.clients[e.client]?.issues ?? []).filter((i) => i.market === e.market);
    for (const i of issues) { const hit = body.some((row) => (i.sku != null ? (row[ix.sku] ?? '') === i.sku : (row[ix.sku] ?? '') === '')); if (hit) r.covered++; }
  }
  return r;
}
