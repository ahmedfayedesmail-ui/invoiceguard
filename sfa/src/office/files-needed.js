// "Which files do I need" checklist (office feature E), per client, per market and period. Every
// item is grounded in the inputs the engine actually reads: runAudit's input slots
// (settlements, feePreview, declared, rulePack, surcharge, claimWindow) and the rules' own hold
// reasons. The required settlement columns come from src/data/report-schemas.js, whose basis is
// stated as not Amazon-published. Route verification comes from report/routes.js only. Nothing
// here invents a fee rule, a claim deadline or an Amazon requirement.
import { REPORT_SCHEMAS } from '../data/report-schemas.js';
import { marketCode, storeNameOf } from '../engine/market.js';
import { hasVerifiedRoute } from '../report/routes.js';

export const FILES_NEEDED_FORMAT = 'sfa-files-needed.v1';

const DAY = (v) => { const t = String(v ?? ''); if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return null; const ms = Date.parse(t + 'T00:00:00Z'); return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === t ? t : null; };

/** Checks that run on settlement files alone. Grounded in the engine: D4/D3 need the Fee Preview, D9 a rule pack, D6 a rate. */
export const SETTLEMENT_ONLY_CHECKS = ['D1', 'D2', 'D5', 'D7', 'D8', 'D10'];

function marketOf(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return { code: null, label: null };
  const byName = marketCode(raw);
  if (byName) return { code: byName, label: storeNameOf(byName) ?? raw.trim() };
  const asCode = /^[A-Za-z]{2,3}$/.test(raw.trim()) ? raw.trim().toUpperCase() : null;
  // C7: any two or three letters used to count as a store ("xyz" became XYZ). Only a code the tool knows a store for does.
  return asCode && storeNameOf(asCode) ? { code: asCode, label: storeNameOf(asCode) } : { code: null, label: null };
}

export function filesNeeded({ marketplace = null, periodFrom = null, periodTo = null } = {}) {
  const { code, label } = marketOf(marketplace);
  const from = DAY(periodFrom), to = DAY(periodTo);
  const period = from && to && from <= to ? { from, to } : null;
  const given = [periodFrom, periodTo].some((v) => v != null && String(v).trim() !== '');
  // C7: a period the office typed that could not be used used to disappear without a word.
  const periodNote = given && !period ? 'The period you entered was not used (both days must be real dates in YYYY-MM-DD, and the start cannot be after the end), so the list below is not tied to a period.' : null;
  const periodText = period ? `${period.from} to ${period.to}` : null;
  const schema = REPORT_SCHEMAS.find((s) => s.id === 'settlement_v2');

  const items = [
    {
      slot: 'settlement',
      need: 'required',
      checks: [...SETTLEMENT_ONLY_CHECKS],
      what: periodText
        ? `The settlement report or reports (Flat File V2, tab-delimited) covering every day of ${periodText}. Several files are normal; the month-close check names any day left uncovered. V1 and XML settlement files were removed by Amazon and cannot be read.`
        : 'The settlement report or reports (Flat File V2, tab-delimited) covering every day of the period you close. Several files are normal; the month-close check names any day left uncovered. V1 and XML settlement files were removed by Amazon and cannot be read.',
      why: `Every check reads the settlement rows. With settlement files alone, these checks run: ${SETTLEMENT_ONLY_CHECKS.join(', ')}.`,
      requiredColumns: [...(schema?.requiredColumns ?? [])],
      requiredBasis: schema?.requiredBasis ?? 'not stated',
    },
    {
      slot: 'fee_preview',
      need: 'needed_for_checks',
      checks: ['D4', 'D3'],
      what: 'The Fee Preview report for the same SKUs. It is a current snapshot with no period of its own.',
      why: 'Without it, the charged-vs-preview comparison (D4) and the dimension comparison (D3) do not run and are listed as not checked.',
    },
    {
      slot: 'declared_dimensions',
      need: 'needed_for_checks',
      checks: ['D3', 'D9'],
      what: "The client's own declared dimensions and weights per SKU.",
      why: 'Without them, the tool has nothing to compare Amazon’s measurements against, so D3 and D9 do not run.',
    },
    {
      slot: 'rule_pack',
      need: 'needed_for_checks',
      checks: ['D9'],
      what: 'A fee tier table for this marketplace, loaded as a rule pack: dated (reviewed and expiry dates), with its source named, and valid for the period being checked. The tool ships no table of its own for this.',
      why: 'The tier check (D9) never invents fee values: with no valid table it is held and listed as not checked, and its figure is always an estimate, never claimable money.',
    },
    {
      slot: 'surcharge_rate',
      need: 'needed_for_checks',
      checks: ['D6'],
      what: 'For a surcharge check: the line description pattern, the rate, the start date (YYYY-MM-DD) and the source of the rate (a link or document name).',
      why: 'The rate is never built in because it is not verified; without these, D6 does not run.',
    },
    {
      slot: 'claim_window',
      need: 'needed_for_checks',
      checks: [],
      what: 'If the office tracks filing windows: the window in days, the as-of date, and where the window came from. Window candidates are shown side by side when sources disagree; none is turned into a deadline.',
      why: 'Without a sourced window, no window comparison is shown at all.',
    },
  ];

  const verified = code ? hasVerifiedRoute(code) : false;
  const route = {
    verified,
    line: code
      ? verified
        ? `A documented filing route is verified for ${label ?? code} (see the claim checklist in the report for the steps and their source).`
        : `A documented filing route is not verified for ${label ?? code} yet, so no filing steps are given. The checklist below is about reading the client's own files, not filing.`
      : 'We could not tell which Amazon store this client sells on, so no filing route could be assessed. Name the store (for example Amazon.es) to get the market-specific line.',
  };

  // NON-FILE INPUTS. The engine reads two keys that are not files the office supplies, and each is stated here rather than described inside a file
  // item: `who` says where the value comes from, `when` says what it is. Two entries, and a third one is a decision, not a convenience.
  const notes = [
    { key: 'generatedAt', who: 'the run builder: the server stamps it at the boundary from its own clock (src/server/admin-ui.js), and src/server/check-run.js refuses a run without one', when: "the run's own time, never typed by the person and never sent by a request" },
    { key: 'events', who: 'the product: the office\'s recorded confirmations and withdrawals, kept in the record', when: 'the ordered log of what was recorded, applied in order; a time supplied on an event is never read' },
  ];
  return { format: FILES_NEEDED_FORMAT, marketplace: code, marketplaceLabel: label, period, periodNote, items, notes, route, settlementOnlyChecks: [...SETTLEMENT_ONLY_CHECKS] };
}

/** Plain lines the office can paste into a client request. */
export function filesNeededLines(checklist) {
  const c = checklist ?? {};
  const who = c.marketplaceLabel ?? c.marketplace ?? 'this client';
  const L = [`Files needed from ${who}${c.period ? ` for ${c.period.from} to ${c.period.to}` : ''}:`];
  if (c.periodNote) L.push(c.periodNote);
  for (const i of c.items ?? []) {
    const tag = i.need === 'required' ? 'needed' : `needed for ${i.checks.length ? i.checks.join(', ') : 'the window comparison'}`;
    L.push(`- ${i.slot.replace(/_/g, ' ')} (${tag}): ${i.what} ${i.why}`);
  }
  const st = c.items?.find((i) => i.slot === 'settlement');
  if (st?.requiredColumns?.length) L.push(`The settlement file must carry these columns: ${st.requiredColumns.join(', ')} (${st.requiredBasis}).`);
  L.push(c.route?.line ?? 'No marketplace was named, so no filing route could be assessed.');
  return L;
}
