// W2 mutations (unread columns: fulfillment-id channel hold, settlement-period hold). Added by the integrator; each must be caught by test/w2-unread/*.
export default [
  { id: 950, m: ['W2 slack before the period start widened to 30 days', 'src/ingest/settlement.js', 'r.day < shift(q.start, -1)', 'r.day < shift(q.start, -30)'] },
  { id: 951, m: ['W2 slack after the period end widened to 30 days', 'src/ingest/settlement.js', 'r.day > shift(q.end, 1)', 'r.day > shift(q.end, 30)'] },
  { id: 952, m: ['W2 before-start side of the period check removed', 'src/ingest/settlement.js', '(r.day < shift(q.start, -1) || r.day > shift(q.end, 1))', '(r.day > shift(q.end, 1))'] },
  { id: 953, m: ['W2 after-end side of the period check removed', 'src/ingest/settlement.js', '(r.day < shift(q.start, -1) || r.day > shift(q.end, 1))', '(r.day < shift(q.start, -1))'] },
  { id: 954, m: ['W2 channel change no longer holds', 'src/ingest/series-holds.js', 'if (ch.size > 1)', 'if (ch.size > 99)'] },
  { id: 955, m: ['W2 out-of-period lines no longer hold', 'src/ingest/series-holds.js', 'if (outside) out.push', 'if (false) out.push'] },
  { id: 956, m: ['W2 blank channel counted as a channel', 'src/ingest/series-holds.js', 'if (r.channel) ch.add(r.channel);', 'ch.add(r.channel || "");'] },
  { id: 957, m: ['final review 1: money findings on a SKU with identical repeated lines are no longer held', 'src/engine/index.js', 'if (dup.size) for (const f of findings)', 'if (false) for (const f of findings)'] },
  { id: 958, m: ['final review 1: the duplicate hold ignores the currency', 'src/engine/index.js', "dup.has(k + '|' + (f.currency ?? ''))); if (!sk.length) continue; const n", "dup.has(k + '|' + 'X')); if (!sk.length) continue; const n"] },
  { id: 959, m: ['final review E: a D6 estimate with repeated identical lines stays estimate_only', 'src/gate/apply.js', "(state === 'estimate_only' && f.holds.some((h) => h.dupLines))", "(state === 'estimate_only' && false)"] },
  { id: 960, m: ['final review A: rows with no order id are skipped by the duplicate hold', 'src/engine/index.js', "{ if (!x.sku || x.cls === 'unclassified' && !x.desc) continue; const k =", "{ if (!x.sku || !x.orderId || x.cls === 'unclassified' && !x.desc) continue; const k ="] },
  { id: 961, m: ['final review QA D4: the duplicate hold code is not NEEDS_REVIEW', 'src/engine/index.js', "{ code: 'NEEDS_REVIEW', dupLines: true,", "{ code: 'INFO', dupLines: true,"] },
  { id: 962, m: ['final review QA: any hold, not only a duplicate-line hold, moves an estimate to needs_review', 'src/gate/apply.js', "(state === 'estimate_only' && f.holds.some((h) => h.dupLines))", "(state === 'estimate_only')"] },
  { id: 963, m: ['final review QA: the duplicate hold no longer skips D8', 'src/engine/index.js', "{ if (f.rule === 'D8' || f.rule === 'D7') continue; const sk = [f.sku", "{ if (f.rule === 'D7') continue; const sk = [f.sku"] },
  { id: 964, m: ['final review QA: the duplicate hold ignores the skus list of a multi-SKU finding', 'src/engine/index.js', "const sk = [f.sku, ...(f.skus ?? [])].filter(Boolean).filter((k) => dup.has", "const sk = [f.sku].filter(Boolean).filter((k) => dup.has"] },
];
