// W2 mutations (unread columns: fulfillment-id channel hold, settlement-period hold). Added by the integrator; each must be caught by test/w2-unread/*.
export default [
  { id: 950, m: ['W2 slack before the period start widened to 30 days', 'src/ingest/settlement.js', 'r.day < shift(q.start, -1)', 'r.day < shift(q.start, -30)'] },
  { id: 951, m: ['W2 slack after the period end widened to 30 days', 'src/ingest/settlement.js', 'r.day > shift(q.end, 1)', 'r.day > shift(q.end, 30)'] },
  { id: 952, m: ['W2 before-start side of the period check removed', 'src/ingest/settlement.js', '(r.day < shift(q.start, -1) || r.day > shift(q.end, 1))', '(r.day > shift(q.end, 1))'] },
  { id: 953, m: ['W2 after-end side of the period check removed', 'src/ingest/settlement.js', '(r.day < shift(q.start, -1) || r.day > shift(q.end, 1))', '(r.day < shift(q.start, -1))'] },
  { id: 954, m: ['W2 channel change no longer holds', 'src/ingest/series-holds.js', 'if (ch.size > 1)', 'if (ch.size > 99)'] },
  { id: 955, m: ['W2 out-of-period lines no longer hold', 'src/ingest/series-holds.js', 'if (outside) out.push', 'if (false) out.push'] },
  { id: 956, m: ['W2 blank channel counted as a channel', 'src/ingest/series-holds.js', 'if (r.channel) ch.add(r.channel);', 'ch.add(r.channel || "");'] },
];
