// Mutation manifest for the uneven-wait finding (Track B, B2 addition). Ids 4221+.
// Run: mkdir -p /tmp/pm && cp tools/mutations/mixed.mjs /tmp/pm/ && SFA_MUTATIONS_DIR=/tmp/pm SFA_TEST_DIRS=test/process node tools/mutate.mjs
const A = 'src/process/analysis.js'; const D = 'src/process/describe.js'; const J = 'src/process/journey.js';
export default [
  { id: 4221, m: ['share guard removed', A, '&& slow.length / t.cases >= P.mixedShare)', '&& true)'] },
  { id: 4222, m: ['one slow order is enough', A, 'slow.length >= 2 &&', 'slow.length >= 1 &&'] },
  { id: 4223, m: ['a real bottleneck is also listed as uneven', A, '&& !isBn.has(JSON.stringify([t.from, t.to, t.precision])))', ')'] },
  { id: 4224, m: ['slow means slower than usual, not several times slower', A, 'r.ms >= P.slowFactor * base[t.precision]', 'r.ms >= base[t.precision]'] },
  { id: 4225, m: ['share option ignored', A, 'slow.length / t.cases >= P.mixedShare', 'slow.length / t.cases >= 0.2'] },
  { id: 4226, m: ['sentence stops saying not to read the usual wait as true', D, ' Do not read the usual wait here as true for those ${m.slowCases} orders.', ''] },
  { id: 4227, m: ['all-even sentence said even when uneven waits exist', D, '&& !a.rework.length && !mixedAll.length) {', '&& !a.rework.length) {'] },
  { id: 4228, m: ['sentence stops saying the file cannot say why', D, 'so your file cannot say what makes them slow, and the time for this step is not one number.', 'so they are slow.'] },
  { id: 4229, m: ["uneven waits not carried to the focused view", "src/process/journey.js", "mixed: (analysis.mixed ?? []).filter((m) => has(m.fromActivities, m.from) || has(m.toActivities, m.to)) }", "mixed: [] }"] },
  { id: 4230, m: ['uneven waits cannot count as something standing out in focus', J, '&& !rel.mixed.length;', ';'] },
  { id: 4231, m: ['slowest figure wrong', A, 'slowestMs: t.maxMs', 'slowestMs: t.medianMs'] },
  { id: 4232, m: ['uneven list not ordered by slow orders', A, '.sort((a, b) => b.slowCases - a.slowCases ||', '.sort((a, b) => a.slowCases - b.slowCases ||'] },
  { id: 4233, m: ['durations always plural', D, "export const unit = (k, word) => n(k, word, word + 's');", "export const unit = (k, word) => n(k, word + 's', word + 's');"] },
  { id: 4234, m: ['under a minute printed as 0 minutes', D, "if (m < 1) return 'less than a minute'; ", ''] },
  { id: 4235, m: ['under a day printed as 0 days', D, "return d <= 0 ? 'under a day' : unit(d, 'day');", "return unit(d, 'day');"] },
  { id: 4236, m: ['hours rounded down', D, "unit(Math.round(h), 'hour')", "unit(Math.floor(h), 'hour')"] },
  { id: 4237, m: ['days rounded down', D, "unit(Math.round(h / 24), 'day')", "unit(Math.floor(h / 24), 'day')"] },
  { id: 4238, m: ['every step counts as compared', A, 't.assessed = t.cases >= P.minCases && base[t.precision] !== null && base[t.precision] > 0;', 't.assessed = true;'] },
  { id: 4239, m: ['sentence says nothing was found even when no step could be compared', D, "(a.waitsChecked ?? 0) > 0 ? 'We found no step", "true ? 'We found no step"] },
  { id: 4240, m: ['the count of compared steps is wrong', A, 'waitsChecked: transitions.filter((t) => t.assessed).length', 'waitsChecked: transitions.length'] },
  { id: 4241, m: ['focus reassures about an activity that is not in the data', J, 'const present = (d.variants.variants ?? []).some(', 'const present = true || (d.variants.variants ?? []).some('] },
  { id: 4242, m: ["focus reassures without waits having been compared", "src/process/journey.js", "const checked = d.analysis.transitions.some((t) => t.assessed && (has(t.fromActivities, t.from) || has(t.toActivities, t.to)));", "const checked = true;"] },
  { id: 4243, m: ['too-few-orders limit not taken from the setting', D, 'a.params?.minCases ?? 5', '5'] },
];
