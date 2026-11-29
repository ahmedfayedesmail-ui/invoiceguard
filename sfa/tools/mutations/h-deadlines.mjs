// Mutations for the claim window rule and the fee-change calendar. Run restricted: SFA_TEST_DIRS=test/h-deadlines node tools/mutate.mjs 700 799
const W = 'src/engine/derive/windows.js', C = 'src/engine/derive/calendar.js';
export default [
  { id: 700, m: ['window: an uncomputable candidate no longer blocks possiblyExpired', W, "if (cands.some((c) => c.state === 'undetermined')) return 'undetermined';", "if (false) return 'undetermined';"] },
  { id: 701, m: ['window: a conflict may yield one deadline', W, "const one = !conflict && e.status !== 'single_source_may_be_superseded' && cands.length === 1 && cands[0].closesOn ? cands[0] : null;", 'const one = cands.length >= 1 && cands[0].closesOn ? cands[0] : null;'] },
  { id: 702, m: ['window: no_window_stated no longer short-circuits', W, "if (e.status === 'no_window_stated') return", 'if (false) return'] },
  { id: 703, m: ['window: anchors not in a settlement are measured anyway', W, 'if (!a.inFile) return', 'if (false) return'] },
  { id: 704, m: ['window: seller-entered window also applies where the data says no window or conflict', W, "if (sw && f.window.status === 'not_researched' &&", 'if (sw &&'] },
  { id: 705, m: ['window: another marketplace candidate is counted', W, 'const cands = e.candidates.map(', 'const cands = [...e.candidates, ...(e.otherMarketplaceCandidates ?? [])].map('] },
  { id: 706, m: ['window: APRL from date ignored', W, 'returnDate >= APRL_FROM', 'returnDate >= "2099-01-01"'] },
  { id: 707, m: ['window: unknown marketplace guessed as US', W, 'return m[s] ?? null;', "return m[s] ?? 'US';"] },
  { id: 710, m: ['calendar: explainsStep false is used to explain', C, 'if (ev.explainsStep !== true) {', 'if (false) {'] },
  { id: 711, m: ['calendar: amountsAvailable false is used to explain', C, 'if (ev.amountsAvailable === false) {', 'if (false) {'] },
  { id: 712, m: ['calendar: size-scoped event (peak) explains without a size tier', C, 'if (SIZE_SCOPED(ev)) {', 'if (false) {'] },
  { id: 713, m: ['calendar: a step of the wrong size is explained', C, 'Math.abs(pct - exp) <= CALENDAR_PCT_TOL_PTS', 'true'] },
  { id: 714, m: ['calendar: marketplace need not match', C, 'const inAll = markets.length > 0 && !unknownMarket && markets.every((m) => evM.has(m));', 'const inAll = true;'] },
  { id: 715, m: ['calendar: events before the step date count', C, 'if (lag < 0 || lag > CALENDAR_LAG_DAYS) continue;', 'if (lag > CALENDAR_LAG_DAYS) continue;'] },
  { id: 716, m: ['calendar: any FBA line is looked at, not only known fulfilment lines', C, 'FULFILMENT_LINES.has(norm(desc))', '/^fba/.test(norm(desc))'] },
  { id: 717, m: ['window: a possibly superseded post yields one deadline', W, "e.status !== 'single_source_may_be_superseded' && cands.length === 1", 'cands.length === 1'] },
  { id: 718, m: ['gate: a derive-stage hold no longer blocks the claim', 'src/gate/apply.js', "if (f.holds?.length) {", "if (false) {"] },
];
