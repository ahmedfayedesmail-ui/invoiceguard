// Wired to the builder's src/report/settlement-check.js (branch local/sfa-checkcard).
import { settlementChecks, checkRollup, intakeNotice } from '../../src/report/settlement-check.js';
const lines = (f) => f.text.split('\n');
export async function buildCard(files, opts = {}) {
  // One batch: duplicates (same bytes, same settlement id) are resolved across the files of the batch by the builder.
  const cards = files.length ? await settlementChecks({ files: files.map((f, index) => ({ index, text: f.text })), ...(opts.engineVersion ? { engineVersion: opts.engineVersion } : {}) }) : [];
  const per = new Map();
  for (const c of cards) { c._file = files[c.fileIndex].name; const k = files[c.fileIndex].client ?? '-'; per.set(k, [...(per.get(k) ?? []), c]); }
  const banner = cards.some((c) => c.intake?.duplicate);
  const flagged = new Map();
  for (const c of cards) for (const l of c.needsHumanLines) flagged.set(`${c._file}:${l.line}`, { file: c._file, line: l.line, checks: [l.why] });
  const needs = cards.reduce((s, c) => s + c.headline.linesNeedingHuman, 0);
  const cats = new Map();
  for (const c of cards) for (const k of (c.countInTotals === false ? [] : c.categories)) { const key = k.key + '|' + k.currency; const e = cats.get(key) ?? { name: k.label, totalMinor: 0, rowRefs: [] }; e.totalMinor += k.minor ?? 0; e.rowRefs.push(...k.lines.map((r) => ({ file: c._file, line: r.line }))); cats.set(key, e); }
  const ties = cards.length === 0 ? 'unknown' : cards.every((c) => c.ties.status === 'yes') ? 'yes' : cards.some((c) => c.ties.status === 'no') ? 'no' : 'unknown';
  const perClient = [...per].map(([client, cs]) => { const r = checkRollup([cs]); return { client, filesChecked: r.files, nothingFound: r.nothingFound, needsReview: r.needsReview }; });
  const text = [...cards.flatMap((c) => [`settlement ${c.settlementId}`, c.headline.text, ...c.checks.map((k) => k.text), c.ties.reason ?? '', ...c.categories.map((k) => k.label), ...c.cannotTell.map((x) => x.text)]),
    ...perClient.map((p) => `${p.filesChecked} files checked, ${p.nothingFound} nothing found, ${p.needsReview} need review`)].join('\n');
  return { headline: cards[0]?.headline.text ?? '', needsHuman: needs, tiesToDeposit: ties, rolloverBanner: banner, categories: [...cats.values()], flaggedLines: [...flagged.values()],
    cannotTell: cards.flatMap((c) => c.cannotTell.map((x) => x.text)), fingerprint: cards.map((c) => c.fingerprint.id).sort().join(','), perClient, text, _cards: cards };
}
export function sourceRow(files, ref) { return lines(files.find((f) => f.name === ref.file))[ref.line - 1]; }
