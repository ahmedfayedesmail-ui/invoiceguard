// Mutation manifest for the process view (Track B, item B1). Ids start at 4000 so they cannot collide with other manifests.
// Run only these: mkdir -p /tmp/pm && cp tools/mutations/process.mjs /tmp/pm/ && SFA_MUTATIONS_DIR=/tmp/pm SFA_TEST_DIRS=test/process node tools/mutate.mjs
const V = 'src/process/variants.js', C = 'src/process/from-settlement.js', E = 'src/process/event-log.js', D = 'src/process/describe.js';
export default [
  { id: 4001, m: ['same-moment events become separate steps (order invented)', V, 'if (e.timestamp !== last) {', 'if (true) {'] },
  { id: 4002, m: ["events not sorted by time", "src/process/variants.js", "const sorted = evs.slice().sort(byConvention).map((x) => x.e);", "const sorted = evs.map((x) => x.e);"] },
  { id: 4003, m: ['variant key is the display text (separator collision)', V, 'let g = groups.get(key); if (!g) groups.set(key, g =', 'let g = groups.get(path); if (!g) groups.set(path, g ='] },
  { id: 4004, m: ["a step keeps repeated activities", "src/process/variants.js", "steps[steps.length - 1].push(e.activity);", "{ const cur = steps[steps.length - 1]; if (!cur.includes(e.activity)) cur.push(e.activity); }"] },
  { id: 4005, m: ['unknown currency added to a currency total', V, 'if (e.currency === null) g.unknownCurrencyEvents++; else', 'if (false) g.unknownCurrencyEvents++; else'] },
  { id: 4006, m: ['variants not ordered by number of orders', V, 'b.caseIds.length - a.caseIds.length ||', ''] },
  { id: 4007, m: ['invalid log analysed anyway', V, 'if (!v.ok) return { ok: false, problems: v.problems };', 'if (false) return { ok: false, problems: v.problems };'] },
  { id: 4008, m: ['synthetic label no longer required', E, 'if (syn && m.label !== SYNTHETIC_LABEL)', 'if (false && m.label !== SYNTHETIC_LABEL)'] },
  { id: 4009, m: ['synthetic flag disagreement tolerated', E, 'e.synthetic !== syn)', 'false)'] },
  { id: 4010, m: ['origin no longer required by the converter', C, "if (!ORIGINS.includes(origin)) throw new Error('ORIGIN_REQUIRED: say whether the rows are uploaded or synthetic');", ''] },
  { id: 4021, m: ['identity check always passes', C, '=== c.dataLines;', '=== c.dataLines || true;'] },
  { id: 4011, m: ['line count identity no longer enforced', C, 'if (!countsReconcile(counts))', 'if (false)'] },
  { id: 4012, m: ['a row without an order number becomes an event', C, 'if (!r.orderId) { notPlaced.noOrderNumber++; continue; }', 'if (!r.orderId) { notPlaced.noOrderNumber++; }'] },
  { id: 4013, m: ['refunds not told apart from sales', C, "if (t === 'refund') return 'Refund of ' + base;", ''] },
  { id: 4014, m: ['day-only date claims time precision', C, "precision = 'day'; }", "precision = 'time'; }"] },
  { id: 4015, m: ['source line lost', C, 'line: r.line,', 'line: 1,'] },
  { id: 4016, m: ['amount not converted to whole cents', C, 'amountCents: Math.round(r.amount * 100)', 'amountCents: r.amount'] },
  { id: 4017, m: ['synthetic label not printed', D, 'if (r.synthetic) out.push(', 'if (false) out.push('] },
  { id: 4018, m: ['only the first path listed but no remainder sentence changes', D, 'r.variants.slice(0, top).forEach', 'r.variants.slice(0, 1).forEach'] },
  { id: 4019, m: ['repeated lines missing from the coverage total', D, 'c.linesNotRead + c.duplicatesCollapsed;', 'c.linesNotRead;'] },
  { id: 4020, m: ['unreadable-date rows kept as events', C, 'if (!Number.isSafeInteger(ts)) { notPlaced.noReadableDate++; continue; }', 'if (!Number.isSafeInteger(ts)) { notPlaced.noReadableDate++; ts = 0; precision = "day"; }'] },
];
