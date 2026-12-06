// One client journey over three surfaces (B4): Money (financial), Process, Organisation (enterprise).
// Pure state model. No DOM, no I/O. A person loads a file once, then moves between surfaces without losing their place, and from a figure to the process behind it.
// Every route is either a real view or a declared stub that says what it will hold and that it does not exist yet. No route leads nowhere without saying so.
import { discoverVariants } from './variants.js';
import { analyzeProcess } from './analysis.js';
import { logFromSettlementText } from './from-settlement.js';
import { describeVariants, describeAnalysis, coverageSentence } from './describe.js';

export const SURFACES = {
  money: { id: 'money', title: 'Your money', status: 'available' },
  process: { id: 'process', title: 'How your orders flow', status: 'available' },
  organisation: { id: 'organisation', title: 'Your team and clients', status: 'stub', stub: 'This part does not exist yet. It will hold your clients, who on your team looks at what, and one overview across all of them. Nothing here is shown or counted today.' },
};
export const SURFACE_IDS = Object.keys(SURFACES);

export const initialState = () => ({ stage: 'empty', surface: 'money', focus: null, history: [], data: null, refusal: null });

/**
 * reduce(state, action) -> new state (the old one is never changed).
 * Actions: { type:'load', text, origin, financial? }, { type:'go', surface }, { type:'focus', activity }, { type:'clearFocus' }, { type:'back' }, { type:'reset' }.
 * 'financial' is the section the financial check already produced for the same file. It is carried through unchanged, never recomputed here.
 */
export function reduce(state, action) {
  switch (action?.type) {
    case 'load': {
      const r = logFromSettlementText(action.text, { origin: action.origin });
      if (!r.ok) return { ...initialState(), stage: 'refused', refusal: { error: r.error, message: r.message } };
      const variants = discoverVariants(r.log), analysis = analyzeProcess(r.log);
      return { stage: 'ready', surface: 'money', focus: null, history: [], refusal: null, data: { origin: action.origin, counts: r.counts, variants, analysis, financial: action.financial ?? null } };
    }
    case 'go': {
      if (!SURFACES[action.surface] || state.stage !== 'ready') return state;
      if (action.surface === state.surface) return state;
      return { ...state, surface: action.surface, history: [...state.history, { surface: state.surface, focus: state.focus }] };
    }
    case 'focus': {
      if (state.stage !== 'ready' || typeof action.activity !== 'string' || !action.activity) return state;
      return { ...state, surface: 'process', focus: { activity: action.activity }, history: [...state.history, { surface: state.surface, focus: state.focus }] };
    }
    case 'clearFocus': return state.focus ? { ...state, focus: null } : state;
    case 'back': { if (!state.history.length) return state; const h = state.history[state.history.length - 1]; return { ...state, surface: h.surface, focus: h.focus, history: state.history.slice(0, -1) }; }
    case 'reset': return initialState();
    default: return state;
  }
}

/** Routes offered to the person. Before a file is loaded nothing can be opened and the reason is given. A stub is offered and labelled as a stub. */
export function routes(state) {
  const ready = state.stage === 'ready';
  return SURFACE_IDS.map((id) => {
    const s = SURFACES[id];
    if (!ready) return { surface: id, title: s.title, enabled: false, stub: s.status === 'stub', reason: state.stage === 'refused' ? 'The file could not be read, so there is nothing to open yet.' : 'Add your settlement file first.' };
    return { surface: id, title: s.title, enabled: true, stub: s.status === 'stub', current: id === state.surface, reason: s.status === 'stub' ? 'Not built yet.' : null };
  });
}

const word = (s) => String(s).toLowerCase();
/** What in the process view concerns one activity: slow waits into or out of it, and repeats of it. */
export function relatedToActivity(analysis, activity) {
  const has = (acts, name) => (acts ?? [name]).includes(activity);
  return { bottlenecks: analysis.bottlenecks.filter((b) => has(b.fromActivities, b.from) || has(b.toActivities, b.to)), rework: analysis.rework.filter((r) => r.activity === activity), mixed: (analysis.mixed ?? []).filter((m) => has(m.fromActivities, m.from) || has(m.toActivities, m.to)) };
}

/** The view for the current surface: { surface, title, status, lines[], links[] }. Lines are plain sentences; links are actions the person can take next. */
export function view(state) {
  if (state.stage === 'empty') return { surface: state.surface, title: 'Nothing loaded', status: 'empty', lines: ['Add your settlement file to see your money and how your orders flow.'], links: [] };
  if (state.stage === 'refused') return { surface: state.surface, title: 'We could not read this file', status: 'refused', lines: [state.refusal.message, 'Nothing was counted.'], links: [] };
  const d = state.data; const s = SURFACES[state.surface]; const synth = d.origin === 'synthetic' ? [d.variants.label] : [];
  if (s.status === 'stub') return { surface: s.id, title: s.title, status: 'stub', lines: [...synth, s.stub], links: [{ action: 'go', surface: 'money', label: 'Back to your money' }] };
  if (s.id === 'money') {
    if (!d.financial) return { surface: 'money', title: s.title, status: 'not_run', lines: [...synth, 'The money check has not been run on this file yet, so no fee figures are shown here.'], links: [{ action: 'go', surface: 'process', label: 'See how your orders flow' }] };
    const acts = d.financial.activities ?? [];
    return { surface: 'money', title: s.title, status: 'ready', lines: [...synth, ...(d.financial.lines ?? [])], links: [...acts.map((a) => ({ action: 'focus', activity: a, label: `See what happened around "${a}"` })), { action: 'go', surface: 'process', label: 'See how your orders flow' }] };
  }
  // process
  const lines = [...describeVariants(d.variants), ...describeAnalysis(d.analysis).slice(d.variants.synthetic ? 1 : 0), coverageSentence(d.counts)];
  let status = 'ready';
  if (state.focus) {
    const rel = relatedToActivity(d.analysis, state.focus.activity);
    const sub = describeAnalysis({ ...d.analysis, bottlenecks: rel.bottlenecks, rework: rel.rework, mixed: rel.mixed }, { top: 5 }).slice(d.variants.synthetic ? 1 : 0);
    const has = (acts, name) => (acts ?? [name]).includes(state.focus.activity); // structural: activities are data, never parsed back from display text
    const present = (d.variants.variants ?? []).some((v) => v.steps.some((st) => st.includes(state.focus.activity)));
    const checked = d.analysis.transitions.some((t) => t.assessed && (has(t.fromActivities, t.from) || has(t.toActivities, t.to)));
    const none = !rel.bottlenecks.length && !rel.rework.length && !rel.mixed.length;
    return { surface: 'process', title: s.title, status: 'focused', focus: state.focus, lines: [...synth, `About "${state.focus.activity}":`, ...(none ? [!present ? `"${state.focus.activity}" does not appear in your orders, so there is nothing to say about it.` : checked ? `Nothing in your orders stands out around "${state.focus.activity}": no unusually long wait and no repeat on a later day.` : `There are too few orders around "${state.focus.activity}" to compare its waits, so we could not check it for slow waits. No repeat on a later day was found.`] : sub), coverageSentence(d.counts)], links: [{ action: 'back', label: 'Back to where you were' }, { action: 'clearFocus', label: 'See all of your orders' }] };
  }
  return { surface: 'process', title: s.title, status, lines, links: [{ action: 'go', surface: 'money', label: 'Back to your money' }, { action: 'go', surface: 'organisation', label: 'Your team and clients (not built yet)' }] };
}
