// Mutation manifest for the client journey (Track B, item B4). Ids 4301+.
// Run only these: mkdir -p /tmp/pj && cp tools/mutations/journey.mjs /tmp/pj/ && SFA_MUTATIONS_DIR=/tmp/pj SFA_TEST_DIRS=test/process node tools/mutate.mjs
const J = 'src/process/journey.js';
export default [
  { id: 4301, m: ['navigation allowed with nothing loaded', J, "if (!SURFACES[action.surface] || state.stage !== 'ready') return state;", 'if (!SURFACES[action.surface]) return state;'] },
  { id: 4302, m: ['unknown surface accepted', J, "if (!SURFACES[action.surface] || state.stage !== 'ready') return state;", "if (state.stage !== 'ready') return state;"] },
  { id: 4303, m: ['back does not restore the focus', J, 'return { ...state, surface: h.surface, focus: h.focus, history: state.history.slice(0, -1) };', 'return { ...state, surface: h.surface, focus: null, history: state.history.slice(0, -1) };'] },
  { id: 4304, m: ['back does not shrink the history', J, 'history: state.history.slice(0, -1) };', 'history: state.history };'] },
  { id: 4305, m: ['going to a surface forgets where you were', J, "history: [...state.history, { surface: state.surface, focus: state.focus }] };\n    }\n    case 'focus'", "history: state.history };\n    }\n    case 'focus'"] },
  { id: 4306, m: ['a new file keeps the old position', J, "return { stage: 'ready', surface: 'money', focus: null, history: [], refusal: null,", "return { ...state, stage: 'ready', refusal: null,"] },
  { id: 4307, m: ['a refused file leaves routes open', J, "if (!ready) return { surface: id, title: s.title, enabled: false,", "if (!ready) return { surface: id, title: s.title, enabled: true,"] },
  { id: 4308, m: ['the stub is not marked as a stub in routes', J, "stub: s.status === 'stub', current:", 'stub: false, current:'] },
  { id: 4309, m: ['the stub view hides its label', J, "lines: [...synth, s.stub]", 'lines: [...synth]'] },
  { id: 4310, m: ['focus shows everything, not the activity', J, 'const rel = relatedToActivity(d.analysis, state.focus.activity);', 'const rel = { bottlenecks: d.analysis.bottlenecks, rework: d.analysis.rework };'] },
  { id: 4311, m: ["activity matching by substring", "src/process/journey.js", "(acts ?? [name]).includes(activity)", "(acts ?? [name]).some((a) => a.includes(activity))"] },
  { id: 4312, m: ['empty focus page instead of a sentence', J, 'const none = !rel.bottlenecks.length && !rel.rework.length && !rel.mixed.length;', 'const none = false;'] },
  { id: 4313, m: ['money surface invents a figure line when no check ran', J, 'if (!d.financial) return', 'if (false) return'] },
  { id: 4314, m: ['process surface drops the coverage sentence', J, 'describeAnalysis(d.analysis).slice(d.variants.synthetic ? 1 : 0), coverageSentence(d.counts)];', 'describeAnalysis(d.analysis).slice(d.variants.synthetic ? 1 : 0)];'] },
  { id: 4315, m: ['state mutated in place on go', J, "return { ...state, surface: action.surface, history:", "state.surface = action.surface; return { ...state, history:"] },
  { id: 4316, m: ['refusal loses the reader sentence', J, "refusal: { error: r.error, message: r.message } }", "refusal: { error: r.error, message: 'The file could not be read.' } }"] },
  { id: 4317, m: ['a view with no way out on the stub', J, "links: [{ action: 'go', surface: 'money', label: 'Back to your money' }] };\n  if (s.id === 'money')", "links: [] };\n  if (s.id === 'money')"] },
  { id: 4318, m: ['financial section recomputed or replaced', J, "financial: action.financial ?? null }", "financial: action.financial ? { ...action.financial } : null }"] },
];
