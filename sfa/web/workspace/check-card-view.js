// Settlement Check Card view. Answers pain records R1#1, R1#7, R2#1, R3 B1/B2/B7 (inference where the source does not state it).
// Everything shown is text from the stored check card (src/report/settlement-check.js); this file does no arithmetic and no
// money maths. Values from files reach the page through textContent only (el) and clean().
export function rollupText(roll) {
  if (!roll || !roll.recorded) return 'Not recorded for the periods stored here';
  const parts = [`${roll.files} ${roll.files === 1 ? 'file' : 'files'} checked`, `${roll.nothingFound} nothing found`, ...(roll.couldNotTie ? [`${roll.couldNotTie} could not tie to a stated total`] : []), `${roll.needsReview} ${roll.needsReview === 1 ? 'needs' : 'need'} review`];
  if (roll.notRead) parts.push(`${roll.notRead} not read`);
  return parts.join(', ');
}

export function intakeBanner({ el, clean }, notices, files) {
  if (!notices?.length) return null;
  return el('div', { class: 'card', id: 'import-notice', role: 'status' }, el('h4', {}, 'Already stored?'),
    notices.map((n) => el('p', { class: 'intake-line', 'data-kind': n.kind }, clean(n.text, 400))),
    el('p', { class: 'small mut' }, 'This is only a notice. Nothing is refused. A re-issued settlement and an edited file look the same to this check.'));
}

const RULE_PLAIN = {
  D1: 'a per-unit fee that stepped up on one SKU', D2: 'an account-wide fee change on the same day', D3: 'dimensions and weight in the Fee Preview against your own values',
  D4: 'the fee charged against the Fee Preview', D5: 'a referral-rate step at a similar price', D6: 'a surcharge recomputed from your inputs',
  D7: 'lines that could not be classified', D8: 'identical repeated lines', D9: 'a size-tier crossing from the rule pack you loaded', D10: 'refunded lines with no refund of the fee',
};
/** The blind-spot list names checks by code ("Rules D3+D4 did not run."). A reader sees what each check does instead. Unknown text passes through unchanged. */
export function plainBlindText(text) {
  const t = String(text ?? '');
  return t.replace(/\bRules? ((?:D\d{1,2})(?:\s*(?:\+|,|and)\s*D\d{1,2})*) did not run\./g, (_, codes) => {
    const parts = codes.match(/D\d{1,2}/g).map((c) => RULE_PLAIN[c] ?? 'one check');
    return parts.length === 1 ? `The check for ${parts[0]} did not run.` : `These checks did not run: ${parts.join('; ')}.`;
  });
}
const STATUS_TEXT = { nothing_found: 'Nothing found in this file', could_not_tie: 'This file has no usable stated total, so it could not be tied to one', not_read: 'File not read' };
const CHECK_MARK = { passed: 'Passed', needs_human: 'A person needs to look', not_checked: 'Not run', info: 'For information' };

/**
 * cards: stored SettlementCheck[]. lineText(card, line) -> string|null (the cited line when this page holds it). money(minor, cur): text.
 * blind: entries of blindSpotsOf(report) (what/why), shown after the card's own limits.
 */
export function checkCardView({ el, clean }, { cards, lineText, money, blind = [] }) {
  const one = (c) => {
    if (c.status === 'duplicate_file') return el('div', { class: 'card check-card', 'data-check': c.id, 'data-status': c.status }, el('p', { class: 'cc-headline' }, el('b', {}, clean(c.headline.text, 300))));
    const li = (k) => el('li', { 'data-check-id': k.id }, `${CHECK_MARK[k.status] ?? k.status}: ` + clean(k.text, 400));
    const open = c.checks.filter((k) => k.status !== 'passed'), passedChecks = c.checks.filter((k) => k.status === 'passed');
    const STEP = 20;
    const rows = (refs, label) => {
      if (!refs.length) return null;
      const box = el('div', { class: 'cc-linebox' }); let shown = 0;
      const more = el('button', { type: 'button', class: 'alt sm cc-more' });
      const draw = () => {
        for (const r of refs.slice(shown, shown + STEP)) { const t = lineText(c, r.line); box.append(el('div', { class: 'fx', 'data-line': String(r.line) }, `line ${r.line}: ` + (t ? clean(t, 400) : 'the text of this line is not kept in the workspace; open the file to see it'))); }
        shown = Math.min(refs.length, shown + STEP);
        const left = refs.length - shown; more.textContent = `Show ${Math.min(STEP, left)} more (${left} left)`; more.style.display = left ? '' : 'none';
      };
      more.addEventListener('click', draw); draw();
      return el('details', { class: 'cc-lines' }, el('summary', {}, label), box, more);
    };
    const tie = c.ties.status === 'yes' ? 'Yes: the lines add up to the total this file states (' + money(c.ties.statedMinor, c.currency) + ').'
      : c.ties.status === 'no' ? `No: the lines add up to ${money(c.ties.computedMinor, c.currency)}; the file states ${money(c.ties.statedMinor, c.currency)}; difference ${money(c.ties.diffMinor, c.currency)}.`
        : 'Unknown: ' + clean(c.ties.reason ?? 'not compared', 300);
    const cats = c.categories.map((k) => el('li', { class: 'cc-cat', 'data-cat': k.key },
      el('div', {}, el('b', {}, clean(k.label, 80)), ' ', k.minor === null ? 'Total unavailable: not exact for this file (too large, or more decimals than are read)' : money(k.minor, k.currency), ` (${k.count} ${k.count === 1 ? 'line' : 'lines'}${k.currency ? '' : ', no currency'})`),
      rows(k.lines, k.linesTotal > k.lines.length ? `Source lines (first ${k.lines.length} of ${k.linesTotal})` : 'Source lines')));
    const human = c.needsHumanLines.length ? el('details', { class: 'cc-human', open: c.needsHumanLines.length <= 5 ? true : null }, el('summary', {}, `${c.needsHumanLinesTotal} ${c.needsHumanLinesTotal === 1 ? 'line needs' : 'lines need'} a human`),
      c.needsHumanLines.map((r) => { const t = lineText(c, r.line); return el('div', { class: 'fx' }, `line ${r.line}: ${clean(r.why, 160)}.` + (t ? ' ' + clean(t, 400) : '')); }),
      c.needsHumanLinesTotal > c.needsHumanLines.length ? el('p', { class: 'small mut' }, `Showing the first ${c.needsHumanLines.length}.`) : null) : null;
    return el('div', { class: 'card check-card', 'data-check': c.id, 'data-status': c.status },
      el('h3', {}, 'Settlement check' + (c.settlementId ? ': ' + c.settlementId : '') + (c.period ? ` (${clean(c.period.start, 12)} to ${clean(c.period.end, 12)})` : '')),
      el('p', { class: 'cc-headline' }, el('b', {}, clean(c.headline.text, 300))),
      c.status === 'could_not_tie' ? el('p', { class: 'cc-tie-flag' }, el('b', {}, 'Could not tie to a stated total.'), ' This file holds no usable total to compare the lines with.') : null,
      el('p', { class: 'small mut' }, [c.headline.detail ? clean(c.headline.detail, 200) + '.' : '', STATUS_TEXT[c.status] ?? ''].filter(Boolean).join(' ')),
      el('ul', { class: 'cc-checks' }, open.map(li)),
      passedChecks.length ? el('details', { class: 'cc-passed' }, el('summary', {}, `Checks that passed (${passedChecks.length})`), el('ul', {}, passedChecks.map(li))) : null,
      el('p', { class: 'cc-ties' }, el('b', {}, 'Adds up to the total in this file? '), tie),
      c.categories.length ? el('div', {}, el('h4', {}, 'Totals by amount type (checked against the rows in your file, each currency on its own)'), el('ul', { class: 'cc-cats' }, cats)) : null,
      human,
      el('details', { class: 'cc-cannot' }, el('summary', {}, 'What this file cannot tell you'),
        el('ul', {}, c.cannotTell.map((x) => el('li', { 'data-code': x.code }, clean(x.text, 500))), blind.slice(0, 12).map((b) => el('li', {}, plainBlindText(clean(b.what, 300)))))),
      el('p', { class: 'small mut cc-fp' }, `Re-run fingerprint ${c.fingerprint.id}. Made from this file's hash (${c.fingerprint.fileSha256.slice(0, 12)}) and the version of this tool (${clean(c.fingerprint.engineVersion, 20)}). It does not cover the settings used.`));
  };
  if (!cards?.length) return el('div', { class: 'card', id: 'check-cards' }, el('h3', {}, 'Settlement check'), el('p', {}, 'This period was stored before settlement checks existed, so no check is recorded for it. Add the file again to get one.'));
  return el('div', { id: 'check-cards' }, cards.map(one));
}
