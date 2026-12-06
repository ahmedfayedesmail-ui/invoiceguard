// Mutation manifest for bottleneck and rework analysis (Track B, item B2). Ids 4201+.
// Run only these (the process tests): mkdir -p /tmp/pn && cp tools/mutations/analysis.mjs /tmp/pn/ && SFA_MUTATIONS_DIR=/tmp/pn SFA_TEST_DIRS=test/process node tools/mutate.mjs
const A = 'src/process/analysis.js', D = 'src/process/describe.js';
export default [
  { id: 4201, m: ['even median takes the upper middle', A, 'Math.round((s[n / 2 - 1] + s[n / 2]) / 2)', 's[n / 2]'] },
  { id: 4202, m: ['percentile rounds down', A, 'Math.ceil(p * s.length) - 1', 'Math.floor(p * s.length) - 1'] },
  { id: 4203, m: ['slow factor ignored', A, 't.medianMs >= P.slowFactor * base[t.precision]', 't.medianMs >= base[t.precision]'] },
  { id: 4204, m: ['minimum orders ignored', A, 'transitions.filter((t) => t.cases >= P.minCases && base[t.precision] !== null && base[t.precision] > 0 && t.medianMs', 'transitions.filter((t) => base[t.precision] !== null && base[t.precision] > 0 && t.medianMs'] },
  { id: 4205, m: ["time and day precision mixed", "src/process/analysis.js", "if (pa !== pb || pa === 'mixed') {", "if (pa === 'mixed') {"] },
  { id: 4206, m: ["a single event counts as rework", "src/process/analysis.js", "for (const [act, list] of seen) if (list.length >= 2) {", "for (const [act, list] of seen) if (list.length >= 1) {"] },
  { id: 4207, m: ["first occurrence counted as a repeat", "src/process/analysis.js", "r.repeats += again.length;", "r.repeats += list.length;"] },
  { id: 4208, m: ["money includes the first occurrence", "src/process/analysis.js", "for (const e of again) { if (e.currency === null)", "for (const e of list) { if (e.currency === null)"] },
  { id: 4209, m: ['unknown currency added to a currency', A, 'if (e.currency === null) r.unknownCurrencyLines++; else', 'if (false) r.unknownCurrencyLines++; else'] },
  { id: 4210, m: ['bad option turns a guard off', A, 'if (!(Number.isFinite(P[k]) && P[k] > 0)) P[k] = DEFAULTS[k];', 'P[k] = P[k];'] },
  { id: 4211, m: ['invalid log analysed anyway', A, 'if (!v.ok) return { ok: false, problems: v.problems };', 'if (false) return { ok: false, problems: v.problems };'] },
  { id: 4212, m: ['evidence not the slowest first', A, '[...t._refs].sort((a, b) => b.ms - a.ms || a.ref.line - b.ref.line)', '[...t._refs].sort((a, b) => a.ref.line - b.ref.line)'] },
  { id: 4213, m: ['baseline only from common steps (hides itself)', A, 'base[prec] = all.length >= P.minCases ? median(all) : null;', 'base[prec] = all.length >= P.minCases ? Math.max(...all) : null;'] },
  { id: 4214, m: ['same moment events ordered separately (no step grouping)', A, 'if (e.timestamp !== last) { steps.push([]); last = e.timestamp; } steps[steps.length - 1].push(e); }\n    const name', 'steps.push([]); last = e.timestamp; steps[steps.length - 1].push(e); }\n    const name'] },
  { id: 4215, m: ['day wording lost', D, "if (prec === 'day') {", 'if (false) {'] },
  { id: 4216, m: ['synthetic label not printed for the analysis', D, 'const out = []; if (a.synthetic) out.push(a.label ?? SYNTHETIC_LABEL);', 'const out = [];'] },
  { id: 4217, m: ['day-precision caveat dropped', D, "b.precision === 'day' ? ' Your file", "false ? ' Your file"] },
  { id: 4218, m: ['only one slow step listed', D, 'a.bottlenecks.slice(0, top).forEach', 'a.bottlenecks.slice(0, 1).forEach'] },
  { id: 4219, m: ['clean log still reports findings sentence path', D, 'if (!a.bottlenecks.length && !a.rework.length && !mixedAll.length) {', 'if (false) {'] },
  { id: 4220, m: ['wait count off by one', A, 'for (let i = 1; i < steps.length; i++) {', 'for (let i = 2; i < steps.length; i++) {'] },
];
