// Event log for process analysis. One event = one thing that happened to one case (an order) at one time.
// Schema: caseId, activity, timestamp (ms, UTC), precision ('time' | 'day'), actor (string | null), amountCents (integer), currency (3 capitals | null),
// source { file, line, settlementId } (the exact row in the uploaded file), synthetic (boolean).
// Nothing here guesses: a field that is not known is null, never filled in.
export const EVENT_FIELDS = ['caseId', 'activity', 'timestamp', 'precision', 'actor', 'amountCents', 'currency', 'source', 'synthetic'];
export const ORIGINS = ['uploaded', 'synthetic'];
export const SYNTHETIC_LABEL = 'Sample data made up for testing. It does not come from a real seller account and says nothing about real money.';

const isStr = (v) => typeof v === 'string' && v.trim() !== '';
/** validateEvent(e) -> array of problem strings (empty = valid). */
export function validateEvent(e) {
  const p = [];
  if (e === null || typeof e !== 'object' || Array.isArray(e)) return ['event is not an object'];
  for (const k of Object.keys(e)) if (!EVENT_FIELDS.includes(k)) p.push('unknown field ' + k);
  if (!isStr(e.caseId)) p.push('caseId must be a non-empty string');
  if (!isStr(e.activity)) p.push('activity must be a non-empty string');
  if (!Number.isSafeInteger(e.timestamp)) p.push('timestamp must be an integer number of milliseconds');
  if (e.precision !== 'time' && e.precision !== 'day') p.push('precision must be time or day');
  if (!(e.actor === null || isStr(e.actor))) p.push('actor must be null or a non-empty string');
  if (!Number.isSafeInteger(e.amountCents)) p.push('amountCents must be an integer');
  if (!(e.currency === null || (typeof e.currency === 'string' && /^[A-Z]{3}$/.test(e.currency)))) p.push('currency must be null or three capital letters');
  const s = e.source;
  if (s === null || typeof s !== 'object' || !Number.isSafeInteger(s.file) || !Number.isSafeInteger(s.line) || s.line < 1 || typeof s.settlementId !== 'string') p.push('source must be { file, line >= 1, settlementId }');
  if (typeof e.synthetic !== 'boolean') p.push('synthetic must be true or false');
  return p;
}

/** validateLog(log) -> { ok, problems }. A log is { meta: { origin, label? }, events }. Synthetic data must carry the label and every event must say so. */
export function validateLog(log) {
  const problems = [];
  if (log === null || typeof log !== 'object' || !Array.isArray(log.events)) return { ok: false, problems: ['log must have an events array'] };
  const m = log.meta;
  if (!m || !ORIGINS.includes(m.origin)) problems.push('meta.origin must be uploaded or synthetic');
  const syn = m?.origin === 'synthetic';
  if (syn && m.label !== SYNTHETIC_LABEL) problems.push('synthetic log must carry the synthetic label');
  if (m && !syn && m.label !== undefined) problems.push('only synthetic logs carry the synthetic label');
  log.events.forEach((e, i) => {
    for (const x of validateEvent(e)) problems.push(`event ${i}: ${x}`);
    if (e && typeof e.synthetic === 'boolean' && m && e.synthetic !== syn) problems.push(`event ${i}: synthetic flag disagrees with the log origin`);
  });
  return { ok: problems.length === 0, problems };
}
