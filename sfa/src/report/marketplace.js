// Which marketplace a finding belongs to, read from the seller's own rows (the settlement
// marketplace-name column, for example "Amazon.es"). A claim checklist is only ever shown for a
// marketplace its research covers, so the answer decides whether a seller sees a document list at all.
// An unknown or mixed marketplace is never guessed: it returns null and no checklist is shown.
import { lineAt, refsOf } from './sources.js';

export const TLD = { com: 'US', 'co.uk': 'UK', uk: 'UK', es: 'ES', de: 'DE', fr: 'FR', it: 'IT', nl: 'NL', se: 'SE', pl: 'PL', be: 'BE', ca: 'CA', 'com.mx': 'MX', 'com.au': 'AU', 'co.jp': 'JP', in: 'IN', ae: 'AE', sa: 'SA', 'com.tr': 'TR', sg: 'SG', 'com.br': 'BR' };

/** "Amazon.es (SYNTHETIC)" -> "ES"; "Amazon.com" -> "US"; anything else -> null. */
export function marketCode(name) {
  const m = /amazon\.([a-z.]+)/i.exec(String(name ?? ''));
  if (!m) return null;
  const tld = m[1].toLowerCase().replace(/\.$/, '');
  return TLD[tld] ?? null;
}

function codesIn(src) {
  const header = (src.lines[0] ?? '').split('\t').map((h) => h.trim());
  const ix = header.indexOf('marketplace-name');
  const out = new Set();
  if (ix < 0) return { out, known: false };
  for (let i = 1; i < src.lines.length; i++) {
    const v = (src.lines[i].split('\t')[ix] ?? '').trim();
    if (v) out.add(marketCode(v) ?? `?${v}`);
  }
  return { out, known: true };
}

/** The marketplace of a finding: its own `marketplace` field, else the one its cited rows carry,
 * else the only one the settlement files carry. Null when it cannot be told or the files mix. */
export function marketplaceOf(finding, book) {
  if (finding?.marketplace) return marketCode(finding.marketplace) ?? String(finding.marketplace).toUpperCase();
  if (!book) return null;
  const seen = new Set();
  let any = false;
  for (const r of refsOf(finding, book)) {
    const l = lineAt(book, r);
    if (!l.ok || !l.tabular) continue;
    const ix = l.header.indexOf('marketplace-name');
    const v = ix >= 0 ? (l.cells[ix] ?? '').trim() : '';
    if (v) { any = true; seen.add(marketCode(v) ?? `?${v}`); }
  }
  if (!any) {
    for (const e of book.entries.filter((x) => x.source === 'settlement')) {
      const c = codesIn(e);
      c.out.forEach((x) => seen.add(x));
    }
  }
  if (seen.size !== 1) return null;
  const only = [...seen][0];
  return only.startsWith('?') ? null : only;
}
