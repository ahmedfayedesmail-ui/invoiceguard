// Hash-chained, append-only audit log (docs/ACCOUNTING-WORKFLOW.md 4.7). Pure functions over arrays.
// hash = sha256(prevHash + '|' + canonical(entry without hash)).
// What the chain does: detects accidental damage, edits, deletions and reordering inside the file.
// What it does not do: stop someone who rewrites the whole chain (no signing key, no trusted clock). Say so wherever it is shown.
import { canonical, hashText, GENESIS } from './canon.js';
import { clean } from '../report/text.js';
// 'permission_denied' records a refused request (mandate Part 6: audit trails cover refusals, not only actions).
export const EVENTS = ['import', 'run', 'decision', 'signoff', 'invoice', 'confirmation', 'overlap_decision', 'export', 'open', 'save', 'prune', 'permission_denied'];
const FIELDS = ['at', 'actor', 'event', 'clientId', 'periodId', 'findingKey', 'runId', 'ruleVersion', 'sourceRefs', 'detail'];
const body = (e) => { const { hash, ...rest } = e; return rest; };
const link = (prevHash, e) => hashText(prevHash + '|' + canonical(body(e)));

export function appendLog(log, input) {
  for (const k of Object.keys(input)) if (!FIELDS.includes(k)) throw new TypeError('log: unknown field ' + k);
  if (!EVENTS.includes(input.event)) throw new TypeError('log: event must be one of ' + EVENTS.join(', '));
  const actor = clean(input.actor, 80).trim();
  if (!actor) throw new TypeError('log: actor label is required');
  if (typeof input.at !== 'string' || !input.at) throw new TypeError('log: at is required (the caller supplies the clock)');
  if (typeof input.ruleVersion !== 'string' || !input.ruleVersion) throw new TypeError('log: ruleVersion is required');
  const e = { seq: log.length, at: input.at, actor, event: input.event, ruleVersion: input.ruleVersion, detail: input.detail ?? {}, prevHash: log.length ? log[log.length - 1].hash : GENESIS };
  for (const k of ['clientId', 'periodId', 'findingKey', 'runId', 'sourceRefs']) if (input[k] !== undefined) e[k] = input[k];
  e.hash = link(e.prevHash, e);
  return [...log, e];
}
/**
 * Re-seal the LAST entry after its detail changed (a repeated refusal is one entry carrying a count, not a new row).
 * Only the last entry can be re-sealed: nothing follows it, so the chain stays intact and verifyChain still holds.
 */
export function resealLast(log, patch) {
  if (!log.length) throw new TypeError('log: nothing to re-seal');
  const last = log[log.length - 1];
  const e = { ...last, detail: { ...(last.detail ?? {}), ...(patch.detail ?? {}) } };
  for (const k of Object.keys(patch)) if (k !== 'detail') e[k] = patch[k];
  e.hash = link(e.prevHash, e);
  return [...log.slice(0, -1), e];
}
export function verifyChain(log) {
  let prev = GENESIS;
  for (let i = 0; i < log.length; i++) {
    const e = log[i];
    if (!e || e.seq !== i) return { ok: false, brokenAt: i, reason: 'sequence' };
    if (e.prevHash !== prev) return { ok: false, brokenAt: i, reason: 'link' };
    let h; try { h = link(prev, e); } catch { return { ok: false, brokenAt: i, reason: 'unreadable' }; }
    if (e.hash !== h) return { ok: false, brokenAt: i, reason: 'hash' };
    prev = e.hash;
  }
  return { ok: true, length: log.length };
}
export const toJsonl = (rows) => rows.map((r) => canonical(r)).join('\n') + (rows.length ? '\n' : '');
export function parseJsonl(text) {
  const out = []; const lines = String(text ?? '').split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (lines[i] === '') { if (i === lines.length - 1) continue; throw new SyntaxError(`jsonl: empty line ${i + 1}`); }
    try { const v = JSON.parse(lines[i]); if (!v || typeof v !== 'object' || Array.isArray(v)) throw 0; out.push(v); } catch { throw new SyntaxError(`jsonl: line ${i + 1} is not a JSON object`); }
  }
  return out;
}
