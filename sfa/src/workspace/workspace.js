// Multi-client workspace, Mode A of ACCOUNTING-WORKFLOW.md: the whole workspace is one .sfaws file (a store-only ZIP written by
// report/zip.js), saved with the browser's normal download and re-opened with a file picker. This module keeps nothing anywhere:
// no storage API, no network. It is plain data in memory plus bytes in and bytes out.
//
// Layout (ACCOUNTING-WORKFLOW.md 2.1):  MANIFEST.json, workspace.json (the client index), clients/<cid>/client.json,
// clients/<cid>/periods/<pid>.json (snapshot), clients/<cid>/excerpts/<pid>.json (cited lines, verbatim). Opening reads only the
// central directory, MANIFEST.json and workspace.json. A client's entries are read when that client is first used.
import { zipStore, indexZip, readEntry, ZipFormatError, ZIP_MAX_ENTRIES } from '../report/zip.js';
import { sha256Hex } from '../report/sha256.js';
import { TOOL } from '../report/version.js';
import { resolveTotals } from '../report/totals.js';
import { claimStateOf } from '../report/state.js';
import { SourceBook } from '../report/sources.js';
import { toMinor } from '../report/money.js';
import { figureFor } from '../report/figure.js';
import { clean } from '../report/text.js';
import { fingerprintsFromSources } from './line-fingerprint.js';
import { feeDigestFromSources } from '../office/fee-digest-store.js';
import { settlementChecks, checkRollup, intakeNotice, dupText } from '../report/settlement-check.js';
import { watchFromVidrs } from '../office/amazon-invoicer.js';

export const WS_FORMAT = 'sfa-workspace.v1';
export const WS_EXTENSION = '.sfaws';
/** Declared, to be lowered if the benchmark fails (docs/WORKSPACE.md). `bytes` is a warning line; `openBytes` is the most this page will read. */
export const WS_LIMITS = { clients: 200, bytes: 50e6, openBytes: 300e6, retentionDefault: 3, retentionMax: 6, lruClients: 3, labelChars: 80 };

export class WorkspaceError extends Error {
  constructor(code, message, extra = {}) { super(message); this.name = 'WorkspaceError'; this.code = code; Object.assign(this, extra); }
}
const fail = (code, message, extra) => { throw new WorkspaceError(code, message, extra); };
const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: true });
const utf8 = (s) => enc.encode(s);
/** JSON.stringify turns Infinity and NaN into null without a word. A stored report must never change that way, so a non-finite number is refused in plain words. */
const json = (o) => utf8(JSON.stringify(o, (k, v) => { if (typeof v === 'number' && !Number.isFinite(v)) fail('NOT_FINITE', 'A number in this data is not finite (infinity or not-a-number), so it cannot be stored without changing it.', { key: k }); return v; }) + '\n');
const OFFICE_NAME = /^(log\.jsonl|clients\/[a-z0-9-]{1,40}\/(decisions|signoffs)\.jsonl)$/;
const OWN = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isId = (s) => typeof s === 'string' && s.length > 0 && s.length <= 40 && [...s].every((c) => (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c === '-');

const randomHex = (n) => { const a = new Uint8Array(n); globalThis.crypto.getRandomValues(a); return [...a].map((x) => x.toString(16).padStart(2, '0')).join(''); };
const EMPTY_BUCKET = () => ({ minor: 0, count: 0 });
const nameOf = {
  manifest: 'MANIFEST.json', index: 'workspace.json',
  client: (c) => `clients/${c}/client.json`, snap: (c, p) => `clients/${c}/periods/${p}.json`, exc: (c, p) => `clients/${c}/excerpts/${p}.json`,
};
// ---- period dates: the true period, not the label's spelling ----
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const pad2 = (n) => String(n).padStart(2, '0');
const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const validYmd = (y, m, d) => y >= 1990 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= lastDay(y, m);
/** { start, end } as ISO dates from a label such as 2026-10, 2026-10-05, Oct 2026, October 2026, 10/2026, 2026 Q3, Q3 2026; null when the label is not a date. */
export function periodFromLabel(label) {
  const t = String(label ?? '').normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
  let m, y, mo, d;
  const month = (y2, m2) => (validYmd(y2, m2, 1) ? { start: `${y2}-${pad2(m2)}-01`, end: `${y2}-${pad2(m2)}-${pad2(lastDay(y2, m2))}` } : null);
  if ((m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t))) { [y, mo, d] = [+m[1], +m[2], +m[3]]; return validYmd(y, mo, d) ? { start: t, end: t } : null; }
  if ((m = /^(\d{4})-(\d{2})$/.exec(t))) return month(+m[1], +m[2]);
  if ((m = /^(\d{1,2})\/(\d{4})$/.exec(t))) return month(+m[2], +m[1]);
  if ((m = /^([a-z]{3,9})\.? (\d{4})$/.exec(t))) { const i = MONTHS.indexOf(m[1].slice(0, 3)); return i >= 0 && (m[1].length === 3 || /^(january|february|march|april|may|june|july|august|september|october|november|december|sept)$/.test(m[1])) ? month(+m[2], i + 1) : null; }
  if ((m = /^(?:(\d{4}) ?-?q([1-4])|q([1-4]) ?-?(\d{4}))$/.exec(t))) { y = +(m[1] ?? m[4]); const q = +(m[2] ?? m[3]); const a = month(y, q * 3 - 2), b = month(y, q * 3); return a && b ? { start: a.start, end: b.end } : null; }
  return null;
}
const isoDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && validYmd(+s.slice(0, 4), +s.slice(5, 7), +s.slice(8, 10));
const startOf = (p) => (isoDate(p.periodStart) ? p.periodStart : (periodFromLabel(p.label)?.start ?? null));
/** Oldest first by true start date. A period with no known date sorts before dated ones (by import order), so it is never taken for the latest. */
const periodOrder = (a, b) => {
  const x = startOf(a), y = startOf(b);
  if (x && y) return x < y ? -1 : x > y ? 1 : a.seq - b.seq;
  if (x) return 1; if (y) return -1;
  return a.seq - b.seq;
};
const nameKey = (s) => String(s ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
const tidy = (s, max) => clean(String(s ?? '').normalize('NFKC').replace(/\s+/g, ' '), max).replace(/\s+/g, ' ').trim();
/** For duplicate detection only: the same file with a BOM, CRLF line ends or extra final newlines hashes the same. Stored bytes and inputs[].sha256 stay raw. */
// dupText lives in report/settlement-check.js (one definition, shared with the check card's re-run fingerprint).
/** Settlement Check Card: what a period summary keeps of each card (enough for the per-client rollup and the intake notice). */
const compactCheck = (c) => ({ id: c.id, fileIndex: c.fileIndex, fileSha256: c.fileSha256, settlementId: c.settlementId, status: c.status, fingerprint: { normSha256: c.fingerprint?.normSha256 ?? null, id: c.fingerprint?.id ?? null } });
/** Per-client rollup over period summaries. A period stored before the check card existed has no `checks` and is counted in none of the buckets. */
export const checkRollupOf = (periods) => checkRollup((periods ?? []).map((p) => (Array.isArray(p?.checks) ? p.checks : undefined)));
const checkIdsOf = (periods) => (periods ?? []).filter((p) => Array.isArray(p?.checks)).map((p) => ({ periodLabel: p.label, checks: p.checks.map((c) => ({ settlementId: c.settlementId, fileSha256: c.fileSha256, fingerprint: { normSha256: c.fingerprint?.normSha256 ?? null } })) }));
const sameJson = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** N2 / RN2 D1 (architect: fail closed). The gate sums in Number. A bucket whose minor is not a safe integer is NOT a usable total: it is stored as { minor: null, count, unsafe: true } and never as a rounded number. Safe buckets are unchanged ({ minor, count }).
    Also applied on read, so a file saved earlier with a rounded Number above 2^53 is withheld, not shown. */
export function normaliseBuckets(by) {
  const out = {};
  for (const [cur, b] of Object.entries(by ?? {})) {
    const bk = (x) => {
      const count = x?.count ?? 0;
      // A stored null is an unavailable amount, never a zero (parent ruling, 11:20 PM). The flag is written beside every null, and a null
      // without it - an older or foreign file - is read as unavailable too. A bucket with no amount key at all is still a real zero.
      if (x == null || !('minor' in Object(x))) return { minor: 0, count };
      const minor = x.minor;
      return x.unsafe === true || minor === null || !Number.isSafeInteger(minor) ? { minor: null, count, unsafe: true } : { minor, count };
    };
    out[cur] = { ...b, claimable: bk(b?.claimable), needsReview: bk(b?.needsReview), estimate: bk(b?.estimate) };
  }
  return out;
}
/** Compact, currency-separated money per state from the gate's own totals. Never a cross-currency sum. */
function byCurrencyOf(report) {
  const out = {};
  const t = resolveTotals(report)?.byCurrency ?? {};
  for (const cur of Object.keys(t)) {
    const b = t[cur] ?? {};
    out[cur] = normaliseBuckets({ [cur]: { claimable: b.claimable ?? {}, needsReview: b.needsReview ?? {}, estimate: b.estimate ?? {} } })[cur];
  }
  return out;
}
const OPEN_STATES = new Set(['claimable', 'needs_review', 'estimate_only']);
function alertsOf(report) {
  const a = new Set();
  for (const f of report.findings ?? []) { const s = claimStateOf(f); if (s === 'unreliable_file' || s === 'unverified_file') a.add(s); }
  // Two different facts, two alerts: a file that does not add up (addsUp) and a file nobody has shown to be complete (completenessChecked).
  // `reliable` is false for either, so it is never read to choose a sentence. A report without addsUp falls back to the old reading only when completeness was not the reason.
  if (report.addsUp === false || (report.addsUp === undefined && report.reliable === false && report.completenessChecked !== false)) a.add('unreliable_file');
  if (report.completenessChecked === false) a.add('unverified_file');
  if (report.partial) a.add('partial_run');
  return [...a].sort();
}

export class Workspace {
  constructor({ meta, records, archive, manifest, now, randomId } = {}) {
    this.meta = meta;
    this.records = records;           // Map clientId -> index record (what workspace.json holds)
    this.archive = archive ?? null;   // { bytes, index } of the file as last opened or saved
    this.manifest = manifest ?? { entries: {} };
    this.randomId = randomId ?? randomHex;
    this.now = now ?? (() => new Date().toISOString());
    this.cache = new Map();           // clean, re-readable client data, LRU
    this.dirtyClients = new Map();    // changed client data, never evicted before save
    this.removedClients = new Set();
    this.changes = 0;
    this.indexChanged = false;
    this.stats = { entriesRead: 0, snapshotsParsed: 0, clientsLoaded: 0 };
    this.office = null;               // pending office entries (decisions, sign-offs, log) not yet in the saved file: Map name -> text
    this.queue = Promise.resolve();   // imports run one after another, so two at once see each other's files and labels
  }

  // ---- state shown in the footer ----
  status() { return { dirty: this.changes > 0, changes: this.changes, savedAt: this.meta.savedAt ?? null, clients: this.records.size }; }
  touch() { this.changes++; this.rev = (this.rev ?? 0) + 1; this.indexChanged = true; }

  // ---- clients ----
  list() { return [...this.records.values()].map((r) => structuredClone(r)); }
  record(id) { const r = this.records.get(id); if (!r) fail('NO_CLIENT', 'That client is not in this workspace.'); return r; }
  addClient(label, { allowDuplicateLabel = false } = {}) {
    const l = tidy(label, WS_LIMITS.labelChars);
    if (!l) fail('LABEL_EMPTY', 'Type a name for the client.');
    if (this.records.size >= WS_LIMITS.clients) fail('CLIENT_LIMIT', `This workspace holds up to ${WS_LIMITS.clients} clients. Start a second workspace file for more.`);
    if (!allowDuplicateLabel && [...this.records.values()].some((r) => nameKey(r.label) === nameKey(l))) fail('LABEL_DUPLICATE', 'A client with this name already exists.');
    let id; do { id = 'c-' + this.randomId(5); } while (this.records.has(id) || this.removedClients.has(id));
    const data = { client: { id, label: l, currencies: [], tags: [], notes: '', officeStatus: 'active', periods: [] }, snaps: new Map() };
    this.records.set(id, { id, label: l, officeStatus: 'active', latest: null, periodCount: 0, byCurrency: {}, alerts: [], open: [], hashes: [], updatedAt: this.now() });
    this.dirtyClients.set(id, data); this.touch();
    return id;
  }
  async renameClient(id, label) {
    const l = tidy(label, WS_LIMITS.labelChars); if (!l) fail('LABEL_EMPTY', 'Type a name for the client.');
    const r = this.record(id); if ([...this.records.values()].some((x) => x.id !== id && nameKey(x.label) === nameKey(l))) fail('LABEL_DUPLICATE', 'A client with this name already exists.');
    const d = await this.#editableAsync(id); d.client.label = l; r.label = l; this.touch();
  }
  async setClientStatus(id, status) {
    if (!['active', 'paused', 'archived'].includes(status)) fail('BAD_STATUS', 'Status must be active, paused or archived.');
    const r = this.record(id); const d = await this.#editableAsync(id); d.client.officeStatus = status; r.officeStatus = status; this.touch();
  }
  removeClient(id) { this.record(id); this.records.delete(id); this.dirtyClients.delete(id); this.cache.delete(id); this.removedClients.add(id); this.touch(); }

  // ---- lazy client data ----
  #raw(name) {
    const d = this.archive?.index.get(name); if (!d) return null;
    this.stats.entriesRead++;
    return readEntry(this.archive.bytes, d);
  }
  async #read(name) {
    const raw = this.#raw(name); if (!raw) return null;
    const want = this.manifest.entries[name]?.sha256;
    if (!want || (await sha256Hex(raw)) !== want) fail('ENTRY_CHANGED', 'A part of this workspace file does not match its record. It was changed or damaged after it was saved.', { entry: name });
    try { return JSON.parse(dec.decode(raw)); } catch { fail('ENTRY_UNREADABLE', 'A part of this workspace file could not be read.', { entry: name }); }
  }
  /** The client's data. Reads that client's own entries only, on first use. */
  async client(id) {
    this.record(id);
    if (this.dirtyClients.has(id)) return this.dirtyClients.get(id);
    if (this.cache.has(id)) { const v = this.cache.get(id); this.cache.delete(id); this.cache.set(id, v); return v; }
    const client = await this.#read(nameOf.client(id)); if (!client) fail('ENTRY_MISSING', 'A client in this workspace has no data in the file.', { entry: nameOf.client(id) });
    if (client.id !== id || !Array.isArray(client.periods)) fail('ENTRY_UNREADABLE', 'A client record in this workspace file is not in the expected shape.', { entry: nameOf.client(id) });
    for (const p of client.periods) if (p && p.byCurrency && typeof p.byCurrency === 'object') p.byCurrency = normaliseBuckets(p.byCurrency);
    const bad = this.#indexProblem(this.records.get(id), client); if (bad) fail('INDEX_MISMATCH', 'The client list of this workspace does not agree with the data of one client (' + bad + '). The file was edited or damaged.', { entry: nameOf.client(id) });
    const data = { client, snaps: new Map() };
    this.stats.clientsLoaded++;
    this.cache.set(id, data);
    while (this.cache.size > WS_LIMITS.lruClients) this.cache.delete(this.cache.keys().next().value);
    return data;
  }
  /** What the saved client record says about itself must match the index row that drives the queue and duplicate protection. */
  #indexProblem(rec, client) {
    const ps = client.periods;
    if (!ps.every((p) => p && isId(p.id) && typeof p.label === 'string' && Array.isArray(p.inputs) && Array.isArray(p.items))) return 'a period record is not in the expected shape';
    if (rec.periodCount !== ps.length) return `index says ${rec.periodCount} periods, client has ${ps.length}`;
    const last = ps.length ? ps[ps.length - 1] : null;
    if ((rec.latest?.id ?? null) !== (last?.id ?? null)) return 'latest period differs';
    const want = ps.flatMap((p) => p.inputs.map((i) => `${i.dupSha ?? i.sha256}|${p.label}`)).sort(), have = rec.hashes.map((h) => `${h.sha}|${h.period}`).sort();
    if (want.length !== have.length || want.some((x, i) => x !== have[i])) return 'file hashes differ';
    const recorded = checkRollupOf(ps);
    if (!sameJson(rec.checkRollup, recorded.recorded ? recorded : null)) return 'check results differ';
    if (!sameJson(rec.checkIds, recorded.recorded ? checkIdsOf(ps) : null)) return 'check settlement ids differ';
    return null;
  }
  async #editableAsync(id) { const d = await this.client(id); this.dirtyClients.set(id, d); this.cache.delete(id); return d; }
  async periods(id) { return structuredClone((await this.client(id)).client.periods); }
  /** The stored snapshot and cited lines of one period, or { pruned } when retention reduced it to a summary. */
  async period(clientId, periodId) {
    const d = await this.client(clientId); const sum = d.client.periods.find((p) => p.id === periodId);
    if (!sum) fail('NO_PERIOD', 'That period is not stored for this client.');
    if (sum.snapshot === 'pruned') return { summary: structuredClone(sum), pruned: { at: sum.prunedAt, reason: sum.prunedReason } };
    if (!d.snaps.has(periodId)) {
      const snapshot = await this.#read(nameOf.snap(clientId, periodId)), excerpts = await this.#read(nameOf.exc(clientId, periodId));
      if (!snapshot || !excerpts) fail('ENTRY_MISSING', 'A stored period is missing from the file.', { entry: nameOf.snap(clientId, periodId) });
      const shas = new Set((Array.isArray(snapshot.inputs) ? snapshot.inputs : []).map((i) => i.sha256));
      const wrong = snapshot.clientId !== clientId || snapshot.periodId !== periodId || snapshot.label !== sum.label || (excerpts.clientId !== undefined && excerpts.clientId !== clientId) || (excerpts.periodId !== undefined && excerpts.periodId !== periodId)
        || !excerpts.files || typeof excerpts.files !== 'object' || Object.keys(excerpts.files).some((h) => !shas.has(h));
      if (wrong) fail('ENTRY_MISMATCH', 'A stored period does not belong to this client and period. The file was edited or parts were moved.', { entry: nameOf.snap(clientId, periodId) });
      this.stats.snapshotsParsed++; d.snaps.set(periodId, { snapshot, excerpts });
      while (d.snaps.size > 3) d.snaps.delete(d.snaps.keys().next().value); // only the periods in use stay parsed (a dirty period is kept below)
    }
    const got = d.snaps.get(periodId);
    return { summary: structuredClone(sum), snapshot: structuredClone(got.snapshot), excerpts: structuredClone(got.excerpts) };
  }

  // ---- importing a period ----
  /** Files already stored under any client or period (by SHA-256 of the decoded text, as the bundle MANIFEST computes it). */
  findDuplicates(hashes, { exceptClient = null, exceptLabel = null } = {}) {
    const out = [];
    for (const r of this.records.values()) for (const h of r.hashes) if (hashes.includes(h.sha) && !(r.id === exceptClient && h.period === exceptLabel)) out.push({ sha256: h.sha, clientId: r.id, clientLabel: r.label, periodLabel: h.period });
    return out;
  }
  /**
   * Intake notices for files about to be added (Settlement Check Card). Reads the index only; loads no client. Files are { text, index? }.
   * Same contents (BOM, CRLF and trailing newlines ignored) -> kind 'same_file'. Same settlement id with other contents -> 'same_settlement_id'.
   * It only names; the existing DUPLICATE_INPUT refusal at store time is unchanged.
   */
  async intakeNotice(files) {
    const list = (files ?? []).map((f, i) => ({ index: Number.isInteger(f?.index) ? f.index : i, text: String(f?.text ?? '') }));
    const checks = await settlementChecks({ files: list });
    const stored = [...this.records.values()].flatMap((r) => (r.checkIds ?? []).map((x) => ({ clientLabel: r.label, periodLabel: x.periodLabel, checks: x.checks })));
    const out = intakeNotice(checks, stored);
    // Periods stored before the check card existed have hashes but no settlement ids: same contents can still be named.
    const seen = new Set(out.filter((n) => n.kind === 'same_file').map((n) => n.fileIndex));
    for (const c of checks) {
      if (seen.has(c.fileIndex)) continue; seen.add(c.fileIndex);
      const d = this.findDuplicates([c.fingerprint.normSha256])[0]; if (!d) continue;
      out.push({ kind: 'same_file', fileIndex: c.fileIndex, settlementId: c.settlementId, clientLabel: clean(d.clientLabel, 80), periodLabel: clean(d.periodLabel, 40), text: `This file has the same contents as one already stored for ${clean(d.clientLabel, 80)}, period ${clean(d.periodLabel, 40)}.` });
    }
    return out;
  }
  /**
   * Store one audit result for a client. `sources` are the same {source,text} entries the bundle builder gets. The report is stored
   * verbatim; money, states and totals are never recomputed or changed. A file already stored for another client or period is refused
   * unless acceptDuplicates is set. The same period label is a new run that replaces the earlier snapshot (runSeq counts them).
   */
  addPeriod(clientId, opts) { const run = this.queue.then(() => this.#addPeriod(clientId, opts ?? {})); this.queue = run.catch(() => {}); return run; }
  async #addPeriod(clientId, { label, report, sources, acceptDuplicates = false, periodStart, periodEnd }) {
    this.record(clientId);
    const lab = tidy(label, 40); if (!lab) fail('PERIOD_LABEL_EMPTY', 'Type a label for the period, for example 2026-10.');
    if (!report || report.ok !== true) fail('REPORT_NOT_OK', 'This check did not finish, so there is nothing to store.');
    if (!Array.isArray(sources) || !sources.length) fail('NO_SOURCES', 'No source files were given, so the cited lines cannot be kept.');
    json(report);   // refuses a non-finite number in plain words instead of storing null
    const stored = structuredClone(report);   // a copy: the caller's object can change afterwards without touching what is stored
    const book = new SourceBook(sources);
    const inputs = [];
    for (const e of book.all()) inputs.push({ source: e.source, index: e.index, sha256: await sha256Hex(utf8(e.text)), dupSha: await sha256Hex(utf8(dupText(e.text))), bytes: e.bytes, lines: e.lines.length });
    if (new Set(inputs.map((i) => i.dupSha)).size !== inputs.length) fail('DUPLICATE_IN_IMPORT', 'The same file was given twice in this import. Give each file once.');
    this.record(clientId);   // the client may have been removed while the hashes were computed
    const dups = this.findDuplicates(inputs.map((i) => i.dupSha), { exceptClient: clientId, exceptLabel: lab });
    if (dups.length && !acceptDuplicates) fail('DUPLICATE_INPUT', 'One of these files is already stored in this workspace.', { duplicates: dups });
    const d = await this.#editableAsync(clientId);
    const old = d.client.periods.find((p) => nameKey(p.label) === nameKey(lab));
    const seq = old ? old.seq : (d.client.periods.reduce((m, p) => Math.max(m, p.seq), 0) + 1);
    const id = old ? old.id : 'p-' + this.randomId(4);
    const shaOf = new Map(inputs.map((i) => [`${i.source}:${i.index}`, i.sha256]));
    // cited lines, verbatim, keyed by file hash and line number; line 1 (the column names) is kept so a row can be read
    const files = {};
    for (const i of inputs) { const e = book.resolve(i.source, i.index); files[i.sha256] = { source: i.source, index: i.index, header: e?.lines[0] ?? '', lines: {} }; }
    const keys = new Map(); const items = [];
    for (const f of report.findings ?? []) {
      for (const r of f.refs ?? []) {
        const src = String(r.source ?? 'settlement'), idx = Number.isInteger(r.file) ? r.file : 0;
        const sha = shaOf.get(`${src}:${idx}`); const e = book.resolve(src, idx); const ln = Number(r.line);
        if (sha && e && Number.isInteger(ln) && ln >= 1 && ln <= e.lines.length) files[sha].lines[ln] = e.lines[ln - 1];
      }
      const st = claimStateOf(f);
      let k = await sha256Hex(utf8([f.rule, f.marketplace, f.currency, f.sku, f.feeLine].map((x) => String(x ?? '')).join('|')));
      k = k.slice(0, 16); const n = (keys.get(k) ?? 0) + 1; keys.set(k, n); if (n > 1) k += '#' + n;
      const raw = st === 'estimate_only' ? (f.extraMoney ?? f.money) : f.money;
      // figure.js owns the amount (one definition): a refused figure stores null, never a number the report refuses and never 0.
      const fg = OPEN_STATES.has(st) && raw != null && f.currency ? figureFor(f, st) : null;
      items.push({ k, rule: String(f.rule ?? ''), st, cur: f.currency ?? null, minor: fg && fg.status === 'ok' && Number.isSafeInteger(fg.minor) ? fg.minor : null, title: clean(String(f.title ?? ''), 160) });
    }
    // W1b: per-period line fingerprints, pseudonymous and schema-tagged (src/workspace/line-fingerprint.js says what
    // they reveal). Stored inside the snapshot entry, so MANIFEST.json covers them. The salt is per client, lives in
    // the manifest-covered client record, is created once and never changes: two clients can never match, and every
    // period of one client is comparable. A failure here never blocks the import; the period is marked honestly.
    let lineFingerprints = null, lineFingerprintsError = null;
    try {
      const sets = inputs.filter((i) => i.source === 'settlement').map((i) => ({ text: book.resolve(i.source, i.index)?.text ?? '', sha256: i.sha256 }));
      if (sets.length) {
        if (!d.client.fingerprintSalt) d.client.fingerprintSalt = this.randomId(16);
        lineFingerprints = await fingerprintsFromSources(sets, d.client.fingerprintSalt);
      }
    } catch (e) { lineFingerprintsError = 'the line fingerprints could not be computed during ingestion (' + clean(String(e?.message ?? e), 120) + '), so this period cannot take part in the cross-period duplicate check until it is imported again'; }
    // N1: per-period fee-level digest (src/office/fee-history.js), stored in the snapshot entry so MANIFEST.json covers it and a
    // reopened workspace can draw a timeline without the source files. A failure never blocks the import; the period is marked.
    let feeDigest = null, feeDigestError = null;
    try { feeDigest = feeDigestFromSources(inputs.filter((i) => i.source === 'settlement').map((i) => ({ text: book.resolve(i.source, i.index)?.text ?? '', sha256: i.sha256 }))); }
    catch (e) { feeDigestError = 'the fee-level history could not be computed during ingestion (' + clean(String(e?.message ?? e), 120) + '), so this period has no fee timeline until it is imported again'; }
    // Settlement Check Card (src/report/settlement-check.js): one card per settlement, computed from the same text the hashes were taken from.
    // A failure here never blocks the import; the period is marked honestly and shows "not recorded".
    let checks = null, checksError = null;
    try {
      const sets = inputs.filter((i) => i.source === 'settlement').map((i) => ({ index: i.index, text: book.resolve(i.source, i.index)?.text ?? '', sha256: i.sha256 }));
      if (sets.length) checks = JSON.parse(JSON.stringify(await settlementChecks({ files: sets, report })));
    } catch (e) { checksError = 'the settlement check could not be computed during ingestion (' + clean(String(e?.message ?? e), 120) + '), so this period has no check card until it is imported again'; }
    // Amazon-invoicer watch (src/office/amazon-invoicer.js): VIDR sources only, detect-not-correct. A wait counts as an
    // exception only when the same shipment key already waited in an earlier period's pending list (stored on the period
    // summary as aiPending). A failure here never blocks the import; the period is marked honestly.
    let amazonInvoicer = null, amazonInvoicerError = null;
    try {
      const vidrs = inputs.filter((i) => i.source === 'vidr').map((i) => book.resolve(i.source, i.index)?.text ?? '');
      if (vidrs.length) {
        const priorPeriods = d.client.periods.filter((p) => p.id !== id && Array.isArray(p.aiPending)).map((p) => ({ label: p.label, pendingKeys: p.aiPending }));
        amazonInvoicer = JSON.parse(JSON.stringify(watchFromVidrs(vidrs, { priorPeriods })));
      }
    } catch (e) { amazonInvoicerError = 'the Amazon-invoicer watch could not be computed during ingestion (' + clean(String(e?.message ?? e), 120) + '), so this period has no Amazon-invoice watch until it is imported again'; }
    // true period dates: given by the caller, else read from the label, else the posted dates the report read, else unknown
    const dr = report.coverage?.dateRange, fromLabel = periodFromLabel(lab);
    const given = isoDate(periodStart) ? { start: periodStart, end: isoDate(periodEnd) ? periodEnd : periodStart, src: 'given' } : null;
    const dates = given ?? (fromLabel ? { ...fromLabel, src: 'label' } : (isoDate(dr?.first) && isoDate(dr?.last) ? { start: dr.first, end: dr.last, src: 'data' } : null));
    const snapshot = { schemaVersion: 1, clientId, periodId: id, label: lab, periodStart: dates?.start ?? null, periodEnd: dates?.end ?? null, periodSource: dates?.src ?? null, runSeq: (old?.runSeq ?? 0) + 1, ranAt: this.now(), toolVersion: TOOL.version, keyBasis: 'rule|marketplace|currency|sku|feeLine (cross-period stability not validated)', inputs, report: stored, ...(checks ? { checks } : {}), ...(checksError ? { checksError } : {}), ...(lineFingerprints ? { lineFingerprints } : {}), ...(lineFingerprintsError ? { lineFingerprintsError } : {}), ...(feeDigest ? { feeDigest } : {}), ...(feeDigestError ? { feeDigestError } : {}), ...(amazonInvoicer ? { amazonInvoicer } : {}), ...(amazonInvoicerError ? { amazonInvoicerError } : {}) };
    const excerpts = { schemaVersion: 1, clientId, periodId: id, files };
    const summary = { id, label: lab, periodStart: snapshot.periodStart, periodEnd: snapshot.periodEnd, periodSource: snapshot.periodSource, seq, runSeq: snapshot.runSeq, ranAt: snapshot.ranAt, inputs: inputs.map((i) => ({ source: i.source, sha256: i.sha256, dupSha: i.dupSha, bytes: i.bytes, lines: i.lines })), byCurrency: byCurrencyOf(report), alerts: alertsOf(report), findings: items.length, toolVersion: TOOL.version, snapshot: 'full', items, ...(checks ? { checks: checks.map(compactCheck) } : {}), ...(amazonInvoicer ? { ai: { rejected: amazonInvoicer.rejectedTotal, stillPending: amazonInvoicer.stillPendingTotal, notChecked: amazonInvoicer.notChecked }, aiPending: amazonInvoicer.pendingKeys.slice(0, 200) } : {}) };
    d.client.periods = d.client.periods.filter((p) => p.id !== id).concat(summary).sort(periodOrder);
    d.snaps.set(id, { snapshot, excerpts });
    d.client.currencies = [...new Set(d.client.periods.flatMap((p) => Object.keys(p.byCurrency)))].sort();
    this.#reindex(clientId); this.touch();
    return { periodId: id, replaced: Boolean(old), runSeq: snapshot.runSeq, duplicates: dups, checks: checks ?? [], checksError, findings: items.length, byCurrency: summary.byCurrency, alerts: summary.alerts };
  }
  #reindex(id) {
    const d = this.dirtyClients.get(id), r = this.records.get(id); const ps = d.client.periods;
    const latest = ps.length ? ps[ps.length - 1] : null;
    r.label = d.client.label; r.officeStatus = d.client.officeStatus; r.periodCount = ps.length; r.updatedAt = this.now();
    r.latest = latest ? { id: latest.id, label: latest.label } : null;
    r.byCurrency = latest ? latest.byCurrency : {}; r.alerts = latest ? latest.alerts : [];
    r.open = latest ? latest.items.filter((i) => OPEN_STATES.has(i.st)).map((i) => ({ k: i.k, rule: i.rule, st: i.st, cur: i.cur, minor: i.minor, title: i.title })) : [];
    r.hashes = ps.flatMap((p) => p.inputs.map((i) => ({ sha: i.dupSha ?? i.sha256, period: p.label })));
    const rollup = checkRollupOf(ps);
    if (rollup.recorded) { r.checkRollup = rollup; r.checkIds = checkIdsOf(ps); } else { delete r.checkRollup; delete r.checkIds; }
  }

  // ---- retention (explicit, never silent) ----
  setRetention(n) { if (!Number.isInteger(n) || n < 1 || n > WS_LIMITS.retentionMax) fail('BAD_RETENTION', `Keep between 1 and ${WS_LIMITS.retentionMax} periods in full.`); this.meta.settings.retentionPeriods = n; this.touch(); }
  /** Periods that applying retention would reduce to a summary. Changes nothing. Reads each client's own record only. */
  async retentionPreview(keep = this.meta.settings.retentionPeriods) {
    const out = [];
    for (const r of this.records.values()) {
      const ps = await this.periods(r.id); const full = ps.filter((p) => p.snapshot === 'full');
      for (const p of full.slice(0, Math.max(0, full.length - keep))) out.push({ clientId: r.id, clientLabel: r.label, periodId: p.id, label: p.label, bytes: (this.manifest.entries[nameOf.snap(r.id, p.id)]?.bytes ?? 0) + (this.manifest.entries[nameOf.exc(r.id, p.id)]?.bytes ?? 0) });
    }
    return out;
  }
  /** Reduce those periods to summary and decisions only, with an explicit marker on each. Findings of a pruned period can no longer be compared line by line. */
  async applyRetention(keep = this.meta.settings.retentionPeriods) {
    const plan = await this.retentionPreview(keep); const at = this.now();
    for (const x of plan) {
      const d = await this.#editableAsync(x.clientId); const p = d.client.periods.find((q) => q.id === x.periodId);
      p.snapshot = 'pruned'; p.prunedAt = at; p.prunedReason = `retention: only the latest ${keep} periods are kept in full`; d.snaps.delete(x.periodId);
      this.#reindex(x.clientId);
    }
    if (plan.length) this.touch();
    return plan;
  }

  // ---- office data (decisions, sign-offs, log): opaque JSONL text; the office store module owns its meaning and its chain check ----
  /** Replace all office entries. Names must be log.jsonl or clients/<id>/(decisions|signoffs).jsonl. Marks the workspace unsaved. */
  setOfficeEntries(entries) {
    const m = new Map();
    for (const [n, t] of Object.entries(entries ?? {})) { if (!OFFICE_NAME.test(n) || typeof t !== 'string') fail('BAD_OFFICE_ENTRY', 'An office entry has a name or content this workspace does not accept.', { entry: String(n).slice(0, 80) }); m.set(n, t); }
    this.office = m; this.touch();
  }
  /** The office entries as text: the pending ones, else the saved ones, each checked against MANIFEST.json. */
  async officeEntries() {
    if (this.office) return Object.fromEntries(this.office);
    const out = {};
    for (const name of Object.keys(this.manifest.entries)) {
      if (!OFFICE_NAME.test(name)) continue;
      const raw = this.#raw(name); if (!raw) fail('MISSING_ENTRY', 'This workspace file is missing an entry its MANIFEST.json lists.', { entry: name });
      if ((await sha256Hex(raw)) !== this.manifest.entries[name].sha256) fail('ENTRY_CHANGED', 'A part of this workspace file does not match its record. It was changed or damaged after it was saved.', { entry: name });
      try { out[name] = dec.decode(raw); } catch { fail('ENTRY_UNREADABLE', 'A part of this workspace file could not be read.', { entry: name }); }
    }
    return out;
  }

  // ---- saving ----
  /** The workspace as .sfaws bytes. Unchanged entries are copied as stored (not re-parsed); changed ones are re-hashed. */
  save() { const run = this.queue.then(() => this.#save()); this.queue = run.catch(() => {}); return run; }
  async #save() {
    const now = this.now();
    const t = typeof now === 'string' ? Date.parse(now) : NaN;
    if (!Number.isFinite(t) || new Date(t).toISOString() !== now || new Date(t).getUTCFullYear() < 1980 || new Date(t).getUTCFullYear() > 2107) fail('BAD_CLOCK', 'This device reports a date that cannot be saved. Check the date and time of the device, then save again.');
    const revStart = this.rev ?? 0, changesStart = this.changes;
    // what is saved is the state at this moment; a change made while the file is being built stays marked unsaved
    const recs = [...this.records.values()].map((r) => structuredClone(r)); const dirtyNow = new Map(this.dirtyClients);
    const entries = new Map(); // name -> { bytes, sha256 }
    const keep = (name) => { const d = this.archive?.index.get(name); if (d && this.manifest.entries[name]) entries.set(name, { bytes: this.archive.bytes.subarray(d.offset, d.offset + d.size), sha256: this.manifest.entries[name].sha256 }); };
    const put = async (name, bytes) => entries.set(name, { bytes, sha256: await sha256Hex(bytes) });
    for (const { id } of recs) {
      const d = dirtyNow.get(id);
      if (!d) { for (const n of this.archive?.index.keys() ?? []) if (n.startsWith(`clients/${id}/`) && !OFFICE_NAME.test(n)) keep(n); continue; }
      await put(nameOf.client(id), json(d.client));
      for (const p of d.client.periods) {
        if (p.snapshot !== 'full') continue;
        const s = d.snaps.get(p.id);
        if (s) { await put(nameOf.snap(id, p.id), json(s.snapshot)); await put(nameOf.exc(id, p.id), json(s.excerpts)); }
        else { keep(nameOf.snap(id, p.id)); keep(nameOf.exc(id, p.id)); }
      }
    }
    const officeNow = this.office ? new Map(this.office) : null; const known = new Set(recs.map((r) => r.id));
    const officeNames = officeNow ? [...officeNow.keys()] : [...(this.archive?.index.keys() ?? [])].filter((n) => OFFICE_NAME.test(n));
    for (const n of officeNames) { const c = /^clients\/([^/]+)\//.exec(n)?.[1]; if (c && !known.has(c)) fail('OFFICE_ORPHAN', 'Decisions or sign-offs exist for a client that is no longer in this workspace. Nothing was saved.', { entry: n }); }
    if (officeNow) for (const [n, t] of officeNow) await put(n, utf8(t)); else for (const n of officeNames) keep(n);
    const savedAt = now;
    const meta = { ...this.meta, savedAt };
    const index = { format: WS_FORMAT, meta, clients: recs };
    await put(nameOf.index, json(index));
    const manifest = { format: WS_FORMAT, toolVersion: TOOL.version, created: meta.createdAt, savedAt, ruleVersions: [TOOL.version], entries: Object.fromEntries([...entries].map(([n, e]) => [n, { sha256: e.sha256, bytes: e.bytes.length }])) };
    const list = [{ name: nameOf.manifest, bytes: json(manifest) }, ...[...entries].sort(([a], [b]) => (a === nameOf.index ? -1 : b === nameOf.index ? 1 : a < b ? -1 : 1)).map(([name, e]) => ({ name, bytes: e.bytes }))];
    if (list.length > ZIP_MAX_ENTRIES) fail('TOO_MANY_ENTRIES', `This workspace would hold ${list.length} entries; the most a file can have is ${ZIP_MAX_ENTRIES}. Apply retention or move clients to a second workspace.`);
    const date = new Date(savedAt);
    const bytes = zipStore(list, { date });
    if (bytes.length > WS_LIMITS.openBytes) fail('TOO_BIG', 'This workspace is too large to be re-opened by this page. Apply retention or start a second workspace.');
    const warnings = [];
    if (bytes.length > WS_LIMITS.bytes) warnings.push(`The workspace file is ${(bytes.length / 1e6).toFixed(1)} MB, above the ${WS_LIMITS.bytes / 1e6} MB this page was tested at.`);
    // adopt the new file as the saved state
    this.meta = meta; this.manifest = manifest; this.archive = { bytes, index: indexZip(bytes) };
    if ((this.rev ?? 0) === revStart) {
      this.cache.clear(); for (const [id, d] of dirtyNow) this.cache.set(id, { client: d.client, snaps: new Map() });
      while (this.cache.size > WS_LIMITS.lruClients) this.cache.delete(this.cache.keys().next().value);
      this.office = null; this.dirtyClients.clear(); this.removedClients.clear(); this.changes = 0; this.indexChanged = false;
    } else { this.cache.clear(); this.changes = Math.max(1, this.changes - changesStart); }
    return { bytes, size: bytes.length, entries: list.length, savedAt, warnings, suggestedName: 'sfa-workspace' + WS_EXTENSION };
  }

  /** Re-hash every entry of the SAVED file against MANIFEST.json. Reads and checks all entries; use for "Verify workspace". */
  async verify() {
    const problems = []; let checked = 0;
    if (!this.archive) return { ok: true, checked: 0, problems, note: 'Nothing saved yet.' };
    for (const [name, d] of this.archive.index) {
      if (name === nameOf.manifest) continue;
      const want = this.manifest.entries[name];
      if (!want) { problems.push({ entry: name, problem: 'not listed in MANIFEST.json' }); continue; }
      let raw; try { raw = readEntry(this.archive.bytes, d); } catch { problems.push({ entry: name, problem: 'damaged (checksum)' }); continue; }
      checked++; if ((await sha256Hex(raw)) !== want.sha256) problems.push({ entry: name, problem: 'changed since it was saved' });
    }
    for (const name of Object.keys(this.manifest.entries)) if (!this.archive.index.has(name)) problems.push({ entry: name, problem: 'listed in MANIFEST.json but missing' });
    return { ok: problems.length === 0, checked, problems };
  }
  /** Bytes per client and per period from the manifest, for the size model. */
  sizeReport() {
    const per = new Map(); let total = 0;
    for (const [n, e] of Object.entries(this.manifest.entries)) { total += e.bytes; const m = n.split('/'); if (m[0] === 'clients') per.set(m[1], (per.get(m[1]) ?? 0) + e.bytes); }
    return { total, entries: Object.keys(this.manifest.entries).length, perClient: [...per].map(([id, bytes]) => ({ id, bytes })) };
  }
}

export function createWorkspace({ label = 'Office', now, randomId } = {}) {
  const nowFn = now ?? (() => new Date().toISOString());
  const meta = { id: 'w-' + (randomId ?? randomHex)(5), label: clean(String(label), WS_LIMITS.labelChars), createdAt: nowFn(), savedAt: null, toolVersion: TOOL.version, settings: { retentionPeriods: WS_LIMITS.retentionDefault } };
  const ws = new Workspace({ meta, records: new Map(), now: nowFn, randomId });
  ws.touch(); return ws;
}

/** Open a .sfaws. Reads the directory, MANIFEST.json and workspace.json only; no client or report is parsed. */
export async function openWorkspace(bytes, { now, randomId } = {}) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length > WS_LIMITS.openBytes) fail('TOO_BIG', 'This file is larger than this page opens.');
  let index; try { index = indexZip(b); } catch (e) { if (e instanceof ZipFormatError) fail('NOT_WORKSPACE', 'This is not a workspace file this page can read. ' + e.message, { zipCode: e.code }); throw e; }
  const get = (n) => { const d = index.get(n); if (!d) fail('NOT_WORKSPACE', 'This is not a workspace file: ' + n + ' is missing.'); return readEntry(b, d); };
  const parse = (raw, what) => { try { return JSON.parse(dec.decode(raw)); } catch { fail('NOT_WORKSPACE', `This workspace file's ${what} cannot be read.`); } };
  const manifest = parse(get(nameOf.manifest), 'MANIFEST.json');
  if (manifest?.format !== WS_FORMAT) fail('FORMAT', manifest?.format ? 'This workspace was written in a format this page does not know (' + clean(String(manifest.format), 40) + ').' : 'This is not a workspace file.');
  if (!manifest.entries || typeof manifest.entries !== 'object' || Array.isArray(manifest.entries)) fail('NOT_WORKSPACE', 'This workspace file has no entry list.');
  for (const n of index.keys()) if (n !== nameOf.manifest && !OWN(manifest.entries, n)) fail('UNLISTED_ENTRY', 'This workspace file contains an entry its MANIFEST.json does not list, so it cannot be trusted.', { entry: n });
  for (const n of Object.keys(manifest.entries)) if (!index.has(n)) fail('MISSING_ENTRY', 'This workspace file is missing an entry its MANIFEST.json lists.', { entry: n });
  const rawIndex = get(nameOf.index);
  if ((await sha256Hex(rawIndex)) !== manifest.entries[nameOf.index]?.sha256) fail('ENTRY_CHANGED', 'The client index of this workspace does not match its record. It was changed or damaged after it was saved.', { entry: nameOf.index });
  const idx = parse(rawIndex, 'client index');
  if (idx?.format !== WS_FORMAT || !Array.isArray(idx.clients) || !idx.meta?.settings) fail('NOT_WORKSPACE', 'The client index of this workspace is not in the expected shape.');
  const records = new Map();
  for (const r of idx.clients) {
    if (!isId(r?.id) || typeof r.label !== 'string' || !Array.isArray(r.open) || !Array.isArray(r.hashes) || typeof r.byCurrency !== 'object' || !r.byCurrency) fail('NOT_WORKSPACE', 'A client in the index is not in the expected shape.');
    if (records.has(r.id)) fail('NOT_WORKSPACE', 'The index lists the same client twice.');
    if (!index.has(nameOf.client(r.id))) fail('MISSING_ENTRY', 'A client in the index has no data in the file.', { entry: nameOf.client(r.id) });
    records.set(r.id, { ...r, byCurrency: normaliseBuckets(r.byCurrency), label: clean(r.label, WS_LIMITS.labelChars) });
  }
  const ws0 = new Workspace({ meta: { ...idx.meta, label: clean(String(idx.meta.label ?? ''), WS_LIMITS.labelChars), settings: { retentionPeriods: Math.min(WS_LIMITS.retentionMax, Math.max(1, Number(idx.meta.settings.retentionPeriods) || WS_LIMITS.retentionDefault)) } }, records, archive: { bytes: b, index }, manifest, now, randomId }); ws0.stats.entriesRead = 2; return ws0;
}
