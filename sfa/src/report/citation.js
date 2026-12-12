// What a finding says about the fee table it used, read from the finding's own packCitation (A): the report cites from the
// finding, not from the loader. A finding with no citation (every calendar finding) gets no lines: that is normal.
// Addresses print only in the strict shape below (https, a host and a plain path, no query or login part).
// periodEndSource decides whose date a period end is. The date is never described as Amazon's unless the engine says so.

const day = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v ?? '')) ? String(v) : null);

export function packCitationLines(finding) {
  const c = finding?.packCitation;
  if (!c || typeof c !== 'object') return [];
  const out = [];
  const end = day(c.periodEndDate);
  if (end) {
    if (c.periodEndSource === 'ours') out.push(`The peak period ends ${end} in the fee table we used. That is our own boundary for tables that carry no end date of their own. It is not a date Amazon states.`);
    else if (c.periodEndSource === 'amazon_stated') out.push(`Amazon states that the peak period ends ${end}.`);
    else out.push(`The fee table we used has a period end of ${end}. We do not know whose date that is, so do not treat it as Amazon's.`);
  }
  const urls = (Array.isArray(c.sourceUrls) ? c.sourceUrls : []).filter((u) => typeof u === 'string' && /^https:\/\/[A-Za-z0-9.-]{1,120}(?:\/[A-Za-z0-9._~\/-]{0,200})?$/.test(u)).slice(0, 5);
  const when = [day(c.publishedOn) ? `published ${day(c.publishedOn)}` : '', day(c.accessedOn) ? `read ${day(c.accessedOn)}` : ''].filter(Boolean).join(', ');
  if (urls.length || when) out.push(`Fee table source: ${urls.length ? urls.join(' ') : 'no address recorded'}${when ? ` (${when})` : ''}.`);
  const from = day(c.validFrom); const to = day(c.validTo);
  if (from || to) out.push(`The table applies ${from ? `from ${from}` : 'from a date we do not have'}${to ? ` to ${to}` : ''}.`);
  // These sentences hold only fixed words, validated dates and validated addresses from the finding's own pack citation: no seller-file text.
  return out;
}
