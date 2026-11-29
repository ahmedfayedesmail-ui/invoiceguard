// derive/load: parse each settlement text, reconcile against its own summary rows, collect rows (file index added).
import { parseSettlement } from '../../ingest/index.js';

export function loadFiles(c) {
  const { p, input, health } = c;
  const badFiles = []; const unverifiedFiles = []; // P2-4: files whose completeness could not be checked
  const files = Array.isArray(input.settlements) ? input.settlements : input.settlement ? [input.settlement] : [];
  const all = []; // rows with file index
  files.forEach((text, fi) => {
    const r = parseSettlement(text, { maxRows: p.maxRows });
    if (!r.ok) { health.rejected.push({ file: fi, error: r.error, message: r.message }); return; }
    health.files.push({ file: fi, rows: r.stats.used, summaryRows: r.stats.summaryRows, skipped: { badAmount: r.stats.badAmount, badDate: r.stats.badDate, ambiguousDate: r.stats.ambiguousDate, shortLine: r.stats.shortLine }, convention: r.convention, truncated: r.stats.truncated, settlementIds: [...new Set(r.rows.map((x) => x.settlementId))] });
    for (const n of r.notes) health.notes.push(`file ${fi + 1}: ${n}`);
    { const st = r.stats, hf = health.files[health.files.length - 1]; hf.reconcile = r.reconcile; hf.collapsedDuplicates = st.collapsedDuplicates; const dq = health.dataQuality; const F = `file ${fi + 1}`;
      const sk = st.badAmount + st.badDate + st.ambiguousDate + st.shortLine;
      if (sk) dq.push(`${F}: ${sk} of ${st.dataLines - st.blank - st.summaryRows} data line(s) could not be fully read (unreadable amount: ${st.badAmount}, unreadable date: ${st.badDate}, ambiguous day/month date: ${st.ambiguousDate}, line too short: ${st.shortLine}). Unreadable amounts are left out of every check, so money figures may be understated.`);
      if (st.replacementChars) dq.push(`${F}: ${st.replacementChars} character(s) could not be decoded (the file may not be UTF-8 text). Text such as SKUs or descriptions may be wrong, so matches can be missed.`);
      if (st.truncated) dq.push(`${F}: the file looks cut off or too large. Only the part that was read is checked.`);
      const bad = r.reconcile.filter((x) => x.status === 'mismatch');
      if (bad.length) { badFiles.push(fi); dq.push(`${F}: ${bad.length} settlement(s) do NOT add up to the total written in the file itself (${bad.slice(0, 5).map((x) => `${x.settlementId}: lines add to ${x.actual ?? '?'}, file says ${x.expected ?? '?'}`).join('; ')}). The file may be cut off, missing rows, changed, or partly unreadable. Findings from this file are marked not reliable and are left out of the totals.`); }
      const col = r.reconcile.filter((x) => x.status === 'ok_after_duplicate_collapse'); if (col.length) dq.push(`${F}: ${st.collapsedDuplicates} exact duplicate line(s) were removed because the settlement only adds up to its stated total without them.`);
      const ns = r.reconcile.filter((x) => x.status === 'no_summary' || x.status === 'unreadable_total'); if (ns.length) dq.push(`${F}: ${ns.length} settlement(s) have no readable summary total, so completeness could not be checked.`);
      if (ns.length || !r.summaries.length) unverifiedFiles.push(fi);
      if (!r.summaries.length && !ns.length) dq.push(`${F}: no settlement summary row found, so completeness could not be checked.`); }
    if (r.missingOptional.includes('quantity-purchased')) health.blindSpots.push(`file ${fi + 1}: no quantity-purchased column, per-unit fees cannot be computed`);
    for (const x of r.rows) { x.file = fi; all.push(x); }
  });
  return { files, all, badFiles, unverifiedFiles };
}
