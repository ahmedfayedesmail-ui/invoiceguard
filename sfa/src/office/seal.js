// Audit seal (office feature D). Ties one run to the exact input bytes (SHA-256), the tool
// version and the rule-pack versions, so a re-run can be compared part by part. Pure: no
// network, no storage, no clock. The run timestamp is supplied by the caller, carried in the
// seal and labelled as a machine-clock reading, and is never part of the seal hash.
//
// The seal says "same" or "different". It never says a run is genuine, certified or proven:
// anyone who can edit the inputs and the seal together can make them agree (same limit as
// MANIFEST.txt in the evidence bundle). It catches accidents and partial edits, and it ties a
// report to one set of bytes. Format is a proposal to the integration lead for the workspace
// manifest and the evidence packs.
import { TOOL } from '../report/version.js';
import { sha256Hex } from '../report/sha256.js';
import { mdText } from '../report/text.js';
import { neutralFileName } from '../report/sources.js';
import { count, agree } from '../contracts/plural.js';

export const SEAL_FORMAT = 'sfa-audit-seal.v1';

const SHA = /^[0-9a-f]{64}$/;
const SOURCES = ['settlement', 'fee_preview', 'declared', 'rulepack'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Deterministic JSON: object keys sorted, arrays in the order given. Numbers and strings as JSON. */
export function canonicalJson(value) {
  // C7: a number JSON cannot carry (NaN, Infinity) used to print as null, so a report with NaN and one with null sealed the same. It now prints as its own token.
  if (typeof value === 'number' && !Number.isFinite(value)) return Number.isNaN(value) ? 'NaN' : value > 0 ? 'Infinity' : '-Infinity';
  if (value === null || typeof value !== 'object') return JSON.stringify(value ?? null);
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  const keys = Object.keys(value).filter((k) => value[k] !== undefined && typeof value[k] !== 'function').sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalJson(value[k])).join(',') + '}';
}

const intOrNull = (v) => (Number.isInteger(v) && v >= 0 ? v : null);

function inputOf(x) {
  const source = SOURCES.includes(x?.source) ? x.source : null;
  const file = intOrNull(x?.file);
  const sha = typeof x?.sha256 === 'string' && SHA.test(x.sha256) ? x.sha256 : null;
  return { source, file, sha256: sha, bytes: intOrNull(x?.bytes), lines: intOrNull(x?.lines), ok: !!(source && file != null && sha) };
}

// C7: a pack that cannot be recorded exactly is refused, never dropped or blanked: two runs with different bad packs must not compare "same".
function packProblem(p) {
  if (typeof p?.id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:\-]{0,79}$/.test(p.id)) return 'a fee table has an id the seal cannot record';
  for (const k of ['reviewedOn', 'expiresOn']) if (p[k] != null && !DATE.test(String(p[k]))) return `fee table ${p.id} has a ${k} that is not YYYY-MM-DD`;
  if (p.sha256 != null && !SHA.test(String(p.sha256))) return `fee table ${p.id} has a SHA-256 that is not 64 lowercase hex characters`;
  return null;
}

function packOf(p) {
  if (typeof p?.id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:\-]{0,79}$/.test(p.id)) return null;
  return {
    id: p.id,
    reviewedOn: DATE.test(String(p.reviewedOn ?? '')) ? p.reviewedOn : null,
    expiresOn: DATE.test(String(p.expiresOn ?? '')) ? p.expiresOn : null,
    sha256: SHA.test(String(p.sha256 ?? '')) ? p.sha256 : null,
  };
}

/**
 * Build the seal. `inputs`: [{ source, file, sha256, bytes?, lines? }] — sha256 is the hex of the
 * exact bytes the audit read; a missing or malformed hash refuses the whole seal (nothing is
 * invented). `rulePacks`: [{ id, reviewedOn?, expiresOn?, sha256? }]. `report`: the AuditReport
 * (hashed as canonical JSON; omit or null for a seal over inputs and versions only). `ranAt`:
 * the clock reading of the machine that ran the audit, as supplied; carried, labelled, never hashed.
 */
export async function buildSeal({ inputs = [], rulePacks = [], report = null, ranAt = null, toolName = TOOL.name, toolVersion = TOOL.version } = {}) {
  const norm = (Array.isArray(inputs) ? inputs : []).map(inputOf);
  const bad = norm.findIndex((x) => !x.ok);
  if (bad >= 0) {
    const name = neutralFileName(norm[bad].source ?? 'settlement', norm[bad].file ?? 0, '');
    return { ok: false, error: 'SEAL_INPUT_INCOMPLETE', message: `${name} has no usable SHA-256, so the run cannot be sealed. Hash the exact bytes the audit read and seal again.` };
  }
  if (typeof toolVersion !== 'string' || !toolVersion.trim()) return { ok: false, error: 'SEAL_VERSION_MISSING', message: 'The tool version is missing, so the run cannot be sealed.' };
  if (!norm.length) return { ok: false, error: 'SEAL_NO_INPUTS', message: 'No input files were listed, so there is nothing to seal. A seal over nothing would compare as the same as any other.' };
  const dupKey = new Set();
  for (const x of norm) { const k = `${x.source}|${x.file}`; if (dupKey.has(k)) return { ok: false, error: 'SEAL_INPUT_DUPLICATE', message: `${neutralFileName(x.source, x.file, '')} is listed twice, so the run cannot be sealed. Each file is listed once.` }; dupKey.add(k); }
  for (const p of Array.isArray(rulePacks) ? rulePacks : []) { const why = packProblem(p); if (why) return { ok: false, error: 'SEAL_RULEPACK_INVALID', message: `The run cannot be sealed: ${why}.` }; }
  for (const [label, v, max] of [['tool name', toolName, 80], ['tool version', toolVersion, 80]]) {
    if (typeof v !== 'string' || v !== v.trim() || v.length > max || /[\u0000-\u001f\u007f]/.test(v)) return { ok: false, error: 'SEAL_VERSION_MISSING', message: `The ${label} cannot be recorded exactly (empty, over ${max} characters, padded or holding control characters), so the run cannot be sealed.` };
  }
  const inputsSorted = norm.map(({ ok, ...rest }) => rest).sort((a, b) => (a.source < b.source ? -1 : a.source > b.source ? 1 : a.file - b.file));
  const packs = (Array.isArray(rulePacks) ? rulePacks : []).map(packOf).filter(Boolean).sort((a, b) => (a.id < b.id ? -1 : 1));
  const reportHash = report && typeof report === 'object' ? await sha256Hex(new TextEncoder().encode(canonicalJson(report))) : null;
  const tool = { name: toolName, version: toolVersion };
  const core = { format: SEAL_FORMAT, tool, inputs: inputsSorted, rulePacks: packs, reportHash };
  const sealHash = await sha256Hex(new TextEncoder().encode(canonicalJson(core)));
  const seal = {
    ...core,
    ranAt: {
      supplied: typeof ranAt === 'string' && ranAt.trim() ? mdText(ranAt, 60) : null,
      note: 'A machine-clock reading supplied by the caller. It is not part of the seal hash, and the seal does not show it is right.',
    },
    sealHash,
  };
  return { ok: true, seal };
}

const sameJson = (a, b) => canonicalJson(a ?? null) === canonicalJson(b ?? null);

/**
 * Compare two seals part by part. `state` is 'same', 'different' or 'not_stated' (a part one side
 * does not carry is never read as same). ranAt is never compared: two honest runs have different
 * clock readings. `lines` are plain sentences for the office, one per part.
 */
export function verifySeal(basis, rerun) {
  const b = basis ?? {}, r = rerun ?? {};
  const parts = [];
  const cmp = (part, av, bv, line) => {
    const state = av == null || bv == null || (Array.isArray(av) && !av.length && Array.isArray(bv) && !bv.length && part === 'inputs') ? 'not_stated' : sameJson(av, bv) ? 'same' : 'different';
    parts.push({ part, state });
    return line(state);
  };
  const lines = [];
  lines.push(cmp('tool', b.tool, r.tool, (s) => `Tool: ${s === 'same' ? `${b.tool.name} ${b.tool.version} in both runs` : s === 'different' ? `different versions (${b.tool?.version ?? '?'} vs ${r.tool?.version ?? '?'}), so a difference in the report can come from the tool, not the files` : 'not stated on both sides'}.`));
  const inputDiff = () => {
    const names = new Map([...(b.inputs ?? []), ...(r.inputs ?? [])].map((i) => [`${i.source}|${i.file}`, neutralFileName(i.source, i.file, '')]));
    const keys = [...names.keys()].filter((k) => {
      const one = (arr) => arr.find((i) => `${i.source}|${i.file}` === k);
      return !sameJson(one(b.inputs ?? []), one(r.inputs ?? []));
    });
    return keys.map((k) => names.get(k));
  };
  lines.push(cmp('inputs', b.inputs, r.inputs, (s) => {
    if (s === 'same') return `Inputs: the same ${count((b.inputs ?? []).length, 'file')}, by SHA-256 of the bytes each run read.`;
    if (s === 'not_stated') return 'Inputs: not stated on both sides.';
    return `Inputs: different (${inputDiff().join(', ') || 'the list changed'}). The re-run did not read the same bytes, so its report covers different input.`;
  }));
  lines.push(cmp('rulePacks', b.rulePacks, r.rulePacks, (s) => `Fee tables: ${s === 'same' ? `the same ${count((b.rulePacks ?? []).length, 'table')} with the same review dates` : s === 'different' ? 'different tables or review dates, so a difference in the report can come from the tables, not the files' : 'not stated on both sides'}.`));
  lines.push(cmp('report', b.reportHash, r.reportHash, (s) => `Report: ${s === 'same' ? 'the reports are byte-identical as canonical JSON' : s === 'different' ? 'the reports differ. With the same inputs, tables and tool, the reports being different means at least one run was not this tool on this input' : 'not stated on both sides (a seal over inputs and versions only cannot compare reports)'}.`));
  parts.push({ part: 'seal', state: b.sealHash && r.sealHash ? (b.sealHash === r.sealHash ? 'same' : 'different') : 'not_stated' });
  const allSame = parts.every((p) => p.state === 'same');
  lines.push(allSame
    ? 'Every part is the same. This shows the two runs read the same bytes with the same tool and tables and produced the same report. It does not show who ran them, or that the figures are right.'
    : 'Not every part is the same: read the lines above. A difference in inputs, tables or the tool is an explanation to check first, not a fault by itself.');
  return { ok: true, parts, allSame, lines };
}

/** The seal as printable lines, for the workspace manifest and the evidence packs. */
export function sealText(seal) {
  const s = seal ?? {};
  const L = [];
  L.push(`Audit seal (${SEAL_FORMAT})`);
  L.push(`Tool: ${s.tool?.name ?? 'not stated'} ${s.tool?.version ?? ''}`.trim());
  L.push(`Run timestamp: ${s.ranAt?.supplied ?? 'not supplied'} (machine clock, supplied by the caller; not part of the seal hash, and the seal does not show it is right).`);
  L.push('Inputs (SHA-256 of the exact bytes the audit read):');
  if (!(s.inputs ?? []).length) L.push('  none listed');
  for (const i of s.inputs ?? []) L.push(`  ${i.sha256}  ${neutralFileName(i.source, i.file, '')}${i.lines != null ? `  ${i.lines} lines` : ''}`);
  L.push('Fee tables:');
  if (!(s.rulePacks ?? []).length) L.push('  none used or none listed');
  for (const p of s.rulePacks ?? []) L.push(`  ${p.id}  reviewed ${p.reviewedOn ?? 'date not stated'}  expires ${p.expiresOn ?? 'date not stated'}`);
  L.push(`Report hash: ${s.reportHash ?? 'none: no audit report was sealed, so this seal ties inputs and versions only'}`);
  L.push(`Seal hash: ${s.sealHash}`);
  L.push('How to check: run the same files again with the same tool version and the same fee tables, build the seal, and compare. The seal hash and every part should come out the same; the timestamp will differ and that is expected.');
  L.push('What this does not show: who produced the seal, that the clock reading is right, or that the figures are right. Anyone who can edit the files and the seal together can make them agree. The seal ties one report to one set of bytes and catches accidents and partial edits.');
  return L;
}

/**
 * C7: verifySeal compares what two seals SAY. It never recomputes sealHash, so a seal whose parts were
 * edited but whose hash was left alone would compare "same" with an identical edited copy. This
 * recomputes the hash from the seal's own parts. Async because hashing is.
 */
export async function checkSealSelf(seal) {
  const s = seal ?? {};
  if (typeof s.sealHash !== 'string') return { ok: false, line: 'This seal carries no seal hash, so it cannot be checked against its own parts.' };
  const core = { format: s.format, tool: s.tool, inputs: s.inputs, rulePacks: s.rulePacks, reportHash: s.reportHash };
  let again;
  try { again = await sha256Hex(new TextEncoder().encode(canonicalJson(core))); } catch { return { ok: false, line: 'This seal could not be read back, so it cannot be checked against its own parts.' }; }
  return again === s.sealHash
    ? { ok: true, line: 'The seal hash matches the seal\'s own parts.' }
    : { ok: false, line: 'The seal hash does not match the seal\'s own parts: the seal was changed after it was built, or built by something else.' };
}
