// Guard: no regex over a seller-facing string may decide what the report does. A control made of prose switches itself off, or fires
// wrongly, when someone rewords the prose. Every regex that is tested against or matched in a value must be listed here, with a reason.
// SHAPE is a check on the form of a value (a date, a token, a currency code, a file name): it does not read wording.
// DEBT is a known case that reads wording. Each names what removes it. A DEBT entry that is no longer in the code fails the test, so
// the list cannot go stale, and a new entry means a new control made of prose: add a field to the data instead.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const DIR = new URL('../../src/report/', import.meta.url);
const SHAPE = [
  ["findings-csv.js", "===:refused", "compares the status figure.js returned; it reads no wording and no seller text"],
  ["findings-csv.js", "===:ok", "compares the status figure.js returned; it reads no wording and no seller text"],
  ["findings-csv.js", "===:money", "compares which field figure.js used for the figure; it reads no wording and no seller text"],
  ["reproduce.js", "===:ok", "compares the status figure.js returned; it reads no wording and no seller text"],
  ["report-json.js", "/^[A-Z]{1,3}\\d{1,3}:/", "checks the shape of the engine's id grammar (a rule code, then a colon) so a value in that shape becomes finding_key and never reaches a client; it reads no wording and no seller text (F1)"],
  ["report-json.js", "===:id", "compares a field name, not a value: it decides whether the field being copied is called id or findingId, so an engine id in that field becomes finding_key (F1)"],
  ["reference.js", "/^finding ([1-9]\\d*)$/", "checks the shape of a reference: a whole position written as 'finding N'. It reads no wording and no data value."],
  ["fee-types.js", "!==:claimable", "compares a machine state or status enum key (a claim kind, a filing state or a figure status), or checks the shape of a three-letter currency code (a value, not wording)"],
  ["fee-types.js", "!==:held", "compares a machine state or status enum key (a claim kind, a filing state or a figure status), or checks the shape of a three-letter currency code (a value, not wording)"],
  ["fee-types.js", "/^[A-Za-z]{3}$/", "compares a machine state or status enum key (a claim kind, a filing state or a figure status), or checks the shape of a three-letter currency code (a value, not wording)"],
  ["fee-types.js", "===:claimable", "compares a machine state or status enum key (a claim kind, a filing state or a figure status), or checks the shape of a three-letter currency code (a value, not wording)"],
  ["fee-types.js", "===:estimate", "compares a machine state or status enum key (a claim kind, a filing state or a figure status), or checks the shape of a three-letter currency code (a value, not wording)"],
  ["fee-types.js", "===:held", "compares a machine state or status enum key (a claim kind, a filing state or a figure status), or checks the shape of a three-letter currency code (a value, not wording)"],
  ["fee-types.js", "===:ok", "compares a machine state or status enum key (a claim kind, a filing state or a figure status), or checks the shape of a three-letter currency code (a value, not wording)"],
  ["fee-types.js", "===:past_window", "compares a machine state or status enum key (a claim kind, a filing state or a figure status), or checks the shape of a three-letter currency code (a value, not wording)"],
  ["fee-types.js", "===:ready", "compares a machine state or status enum key (a claim kind, a filing state or a figure status), or checks the shape of a three-letter currency code (a value, not wording)"],
  ["fee-types.js", "===:refused", "compares a machine state or status enum key (a claim kind, a filing state or a figure status), or checks the shape of a three-letter currency code (a value, not wording)"],
  ["fee-types.js", "===:none", "compares a machine state or status enum key (a claim kind, a filing state or a figure status), or checks the shape of a three-letter currency code (a value, not wording)"],
  ["report-md.js", "===:ok", "compares a machine state or status enum key (a claim kind, a filing state or a figure status), or checks the shape of a three-letter currency code (a value, not wording)"],
  ["report-md.js", "===:refused", "compares a machine state or status enum key (a claim kind, a filing state or a figure status), or checks the shape of a three-letter currency code (a value, not wording)"],
  ["totals.js", "===:suspected_duplicate", "compares the machine kind enum of a D8 finding (suspected_duplicate) to find which files a suspected pair holds; it reads no wording and no seller text"],
  ["reproduce.js", "===:refused", "compares a figure status enum key before exporting an amount: a refused figure is written as no number, so the comparison reads a status, not wording"],
  ["fee-types.js", "===:review", "compares a machine state or status enum key (a claim kind, a filing state or a figure status), or checks the shape of a three-letter currency code (a value, not wording)"],
  ["figure.js", "!==:money", "compares a machine state or status enum key (a claim state or a figure status), or checks the shape of a three-letter currency code (a value, not wording)"],
  ["figure.js", "/^[A-Za-z]{3}$/", "compares a machine state or status enum key (a claim state or a figure status), or checks the shape of a three-letter currency code (a value, not wording)"],
  ["figure.js", "===:claimable", "compares a machine state or status enum key (a claim state or a figure status), or checks the shape of a three-letter currency code (a value, not wording)"],
  ["figure.js", "===:estimate_only", "compares a machine state or status enum key (a claim state or a figure status), or checks the shape of a three-letter currency code (a value, not wording)"],
  ["totals.js", "===:none", "compares a machine state or status enum key (a claim state or a figure status), or checks the shape of a three-letter currency code (a value, not wording)"],
  ["totals.js", "===:ok", "compares a machine state or status enum key (a claim state or a figure status), or checks the shape of a three-letter currency code (a value, not wording)"],
  ["totals.js", "===:refused", "compares a machine state or status enum key (a claim state or a figure status), or checks the shape of a three-letter currency code (a value, not wording)"],
  ["settlement-check.js", "!==:not_read", "compares this module's own status or check id (an enum key), not wording"],
  ["settlement-check.js", "!==:lines_read", "compares this module's own status or check id (an enum key), not wording"],
  ["settlement-check.js", "===:duplicate_file", "compares this module's own status code (an enum key), not wording"],
  ["settlement-check.js", "!==:duplicate_file", "compares this module's own status code (an enum key), not wording"],
  ["manifest.js", "===:settlement", "compares the source kind code of an input (a machine enum), not wording"],
  ["next-step.js", "===:unverified_file", "compares a machine claim-state enum key, not wording"],
  ["settlement-check.js", "!==:settlement", "compares a machine status code or enum key (the engine's reconcile status, a finding state, or this module's own status) or checks the shape of an id or hash (a value, not wording)"],
  ["settlement-check.js", "/\\d/", "compares a machine status code or enum key (the engine's reconcile status, a finding state, or this module's own status) or checks the shape of an id or hash (a value, not wording)"],
  ["settlement-check.js", "/^[0-9a-f]{64}$/", "compares a machine status code or enum key (the engine's reconcile status, a finding state, or this module's own status) or checks the shape of an id or hash (a value, not wording)"],
  ["settlement-check.js", "/^[A-Za-z]+$/", "compares a machine status code or enum key (the engine's reconcile status, a finding state, or this module's own status) or checks the shape of an id or hash (a value, not wording)"],
  ["settlement-check.js", "===:claimable", "compares a machine status code or enum key (the engine's reconcile status, a finding state, or this module's own status) or checks the shape of an id or hash (a value, not wording)"],
  ["settlement-check.js", "===:estimate_only", "compares a machine status code or enum key (the engine's reconcile status, a finding state, or this module's own status) or checks the shape of an id or hash (a value, not wording)"],
  ["settlement-check.js", "===:mismatch", "compares a machine status code or enum key (the engine's reconcile status, a finding state, or this module's own status) or checks the shape of an id or hash (a value, not wording)"],
  ["settlement-check.js", "===:needs_human", "compares a machine status code or enum key (the engine's reconcile status, a finding state, or this module's own status) or checks the shape of an id or hash (a value, not wording)"],
  ["settlement-check.js", "===:needs_review", "compares a machine status code or enum key (the engine's reconcile status, a finding state, or this module's own status) or checks the shape of an id or hash (a value, not wording)"],
  ["settlement-check.js", "===:no", "compares a machine status code or enum key (the engine's reconcile status, a finding state, or this module's own status) or checks the shape of an id or hash (a value, not wording)"],
  ["settlement-check.js", "===:no_summary", "compares a machine status code or enum key (the engine's reconcile status, a finding state, or this module's own status) or checks the shape of an id or hash (a value, not wording)"],
  ["settlement-check.js", "===:not_checked", "compares a machine status code or enum key (the engine's reconcile status, a finding state, or this module's own status) or checks the shape of an id or hash (a value, not wording)"],
  ["settlement-check.js", "===:not_read", "compares a machine status code or enum key (the engine's reconcile status, a finding state, or this module's own status) or checks the shape of an id or hash (a value, not wording)"],
  ["settlement-check.js", "===:passed", "compares a machine status code or enum key (the engine's reconcile status, a finding state, or this module's own status) or checks the shape of an id or hash (a value, not wording)"],
  ["settlement-check.js", "===:same_file", "compares a machine status code or enum key (the engine's reconcile status, a finding state, or this module's own status) or checks the shape of an id or hash (a value, not wording)"],
  ["settlement-check.js", "===:unknown", "compares a machine status code or enum key (the engine's reconcile status, a finding state, or this module's own status) or checks the shape of an id or hash (a value, not wording)"],
  ["settlement-check.js", "===:unreadable_total", "compares a machine status code or enum key (the engine's reconcile status, a finding state, or this module's own status) or checks the shape of an id or hash (a value, not wording)"],
  ["settlement-check.js", "===:yes", "compares a machine status code or enum key (the engine's reconcile status, a finding state, or this module's own status) or checks the shape of an id or hash (a value, not wording)"],
  ["aprl.js", "/^\\d{4}-\\d{2}-\\d{2}$/", "checks a date has the ISO shape before date arithmetic"],
  ["bundle.js", "/^submission-(\\d+)\\.csv$/", "matches the names this module itself generates (not seller-facing text)"],
  ["bundle.js", "/^(evidence|case-text)-(\\d+)\\.(csv|txt)$/", "matches the names this module itself generates (not seller-facing text)"],
  ["claim-checklist.js", "/^[A-Za-z]{2,3}$/", "shape check on a marketplace code or an ISO date (a value, not wording)"],
  ["coverage.js", "/^[A-Z]{3}$/", "shape check on a currency code before it is printed (a value, not wording)"],
  ["claim-checklist.js", "/^\\d{4}-\\d{2}-\\d{2}$/", "shape check on a marketplace code or an ISO date (a value, not wording)"],
  ["coverage.js", "/^\\d{4}-\\d{2}-\\d{2}$/", "shape check on an ISO date, a token, a rule id or an enum key from the engine (a value, not wording)"],
  ["coverage.js", "/^[A-Za-z0-9_\\-]{1,12}$/", "shape check on an ISO date, a token, a rule id or an enum key from the engine (a value, not wording)"],
  ["coverage.js", "/^[a-z_]{1,40}$/", "shape check on an ISO date, a token, a rule id or an enum key from the engine (a value, not wording)"],
  ["coverage.js", "/^D[1-9]$/", "shape check on an ISO date, a token, a rule id or an enum key from the engine (a value, not wording)"],
  ["marketplace.js", "/amazon\\.([a-z.]+)/i", "reads the marketplace out of the file's own marketplace-name column (file data, not our wording)"],
  ["money.js", "/^[A-Z]{3}$/", "shape check on a currency code"],
  ["money.js", "/^[A-Za-z]{3}$/", "shape check on a currency code: the one owner of that decision (normCurrency); it reads no wording"],
  ["figure.js", "===:money", "compares which field (money or extraMoney) the figure was read from, a machine field name; it reads no wording and no seller text"],
  ["evidence-file.js", "===:amount", "compares the cell kind that the code building the cell set (amount, nowrap); an enum of ours, it reads neither the column label nor any seller text, so it replaces the old header-word regexes"],
  ["evidence-file.js", "===:nowrap", "same enum as above (kind of cell, set by the builder); styling only, no wording read"],
  ["next-step.js", "/^\\d{4}-\\d{2}-\\d{2}$/", "shape check on an ISO date"],
  ["sources.js", "/(\\.[A-Za-z0-9]{2,5})$/", "parses file names and numbers from the uploaded file"],
  ["sources.js", "/^-?\\d{1,3}(,\\d{3})+$/", "parses file names and numbers from the uploaded file"],
  ["sources.js", "/^[+-]?\\d*\\.?\\d+$/", "parses file names and numbers from the uploaded file"],
  ["state.js", "/^-?\\d+$/", "shape check on an integer string"],
  ["text.js", "/[\",\\n]/", "the sanitiser itself: tests the shape of a value before it is printed"],
  ["text.js", "/^[\\s]*[=+\\-@]/", "the sanitiser itself: tests the shape of a value before it is printed"],
  ["text.js", "/\\d/", "the sanitiser itself: tests the shape of a value before it is printed"],
  ["text.js", "/^[A-Za-z0-9][A-Za-z0-9._:-]*$/", "the sanitiser itself: tests the shape of a value before it is printed"],
  ["text.js", "/^[A-Za-z][A-Za-z -]{0,39}$/", "the sanitiser itself: tests the shape of a value before it is printed"],
  ["text.js", "/ {2}/", "the sanitiser itself: tests the shape of a value before it is printed"],
  ["text.js", "/^[A-Z]{4,}$/", "the sanitiser itself: tests the shape of a value before it is printed"],
  ["text.js", "/^[A-Za-z][A-Za-z0-9 &,'-]{0,59}$/", "the sanitiser itself: tests the shape of a value before it is printed"],
  ["text.js", "/\"([^\"]*)\"/g", "the sanitiser itself: tests the shape of a value before it is printed"],
  ["text.js", "/^(?:(?:description|amount type) \\d{1,4}|\\(blank\\)|no type)$/", "shape of the engine's own positional or sentinel label for a value it would not print"],
  ["text.js", "/^[A-Z]{3}$/", "shape check on a currency code"],
  ["windows.js", "/^\\d{4}-\\d{2}-\\d{2}$/", "shape check on an ISO date"],
  ["blindspots.js", "!==:ok", "a reproduce status code this module sets (a value)"],
  ["blindspots.js", "===:mismatch", "a reproduce status code this module sets (a value)"],
  ["bundle.js", "===:evidence", "a source or producedBy kind code (a value, not wording)"],
  ["calendar-line.js", "===:claimable", "a claim state code the gate sets (a value)"],
  ["claim-checklist.js", "!==:no_window", "a checklist id or R's windowStatus or tag value (a value)"],
  ["claim-checklist.js", "!==:seller_action", "a source or producedBy kind code (a value, not wording)"],
  ["claim-checklist.js", "===:conflict", "a checklist id or R's windowStatus or tag value (a value)"],
  ["claim-checklist.js", "===:seller_report", "a source or producedBy kind code (a value, not wording)"],
  ["claim-checklist.js", "===:us-fba-fee-weight-dimensions", "a checklist id or R's windowStatus or tag value (a value)"],
  ["claim-form.js", "===:duplicate_fee_claim", "a checklist id or R's windowStatus or tag value (a value)"],
  ["claim-form.js", "===:us-fba-fee-weight-dimensions", "a checklist id or R's windowStatus or tag value (a value)"],
  ["comparison.js", "===:fee_preview", "a source or producedBy kind code (a value, not wording)"],
  ["comparison.js", "===:settlement", "a source or producedBy kind code (a value, not wording)"],
  ["coverage.js", "!==:selected", "a pack disposition or selection code from the engine (a value)"],
  ["coverage.js", "===:selected", "a pack disposition or selection code from the engine (a value)"],
  ["coverage.js", "===:seller_supplied_only", "a pack disposition or selection code from the engine (a value)"],
  ["coverage.js", "===:settlement", "a source or producedBy kind code (a value, not wording)"],
  ["eu.js", "===:us-inbound-shipment-discrepancy", "a checklist id or R's windowStatus or tag value (a value)"],
  ["eu.js", "===:us-safet-seller-fulfilled", "a checklist id or R's windowStatus or tag value (a value)"],
  ["evidence.js", "===:advisory", "a claim state code the gate sets (a value)"],
  ["evidence.js", "===:held", "a filing-state code this module sets itself (presentation, a value)"],
  ["evidence.js", "===:no_route_stated", "a filing-state code this module sets itself (presentation, a value)"],
  ["evidence.js", "===:past_window", "a filing-state code this module sets itself (presentation, a value)"],
  ["evidence.js", "===:ready", "a filing-state code this module sets itself (presentation, a value)"],
  ["findings-csv.js", "!==:claimable", "a claim state code the gate sets (a value)"],
  ["findings-csv.js", "===:claimable", "a claim state code the gate sets (a value)"],
  ["integrity.js", "!==:listing_only", "a claim state code the gate sets (a value)"],
  ["integrity.js", "===:claimable", "a claim state code the gate sets (a value)"],
  ["integrity.js", "===:estimate_only", "a claim state code the gate sets (a value)"],
  ["integrity.js", "===:fatal", "a severity code this module sets (a value)"],
  ["integrity.js", "===:mismatch", "a reproduce status code this module sets (a value)"],
  ["integrity.js", "===:needs_review", "a claim state code the gate sets (a value)"],
  ["integrity.js", "===:needs_uncited_rows", "a reproduce status code this module sets (a value)"],
  ["integrity.js", "===:unreadable", "a reproduce status code this module sets (a value)"],
  ["manifest.js", "===:fatal", "a severity code this module sets (a value)"],
  ["manifest.js", "===:warn", "a severity code this module sets (a value)"],
  ["marketplace.js", "===:settlement", "a source or producedBy kind code (a value, not wording)"],
  ["next-step.js", "===:advisory", "a claim state code the gate sets (a value)"],
  ["next-step.js", "===:estimate_only", "a claim state code the gate sets (a value)"],
  ["partial.js", "===:settlement", "a source or producedBy kind code (a value, not wording)"],
  ["referral.js", "===:no_category_column", "a referral status code from the engine (a value)"],
  ["referral.js", "===:no_fee_preview", "a referral status code from the engine (a value)"],
  ["referral.js", "===:not_determinable", "a referral status code from the engine (a value)"],
  ["referral.js", "===:not_matched", "a referral status code from the engine (a value)"],
  ["referral.js", "===:store_not_read", "a referral status code from the engine (a value)"],
  ["report-md.js", "===:advisory", "a claim state code the gate sets (a value)"],
  ["report-md.js", "===:claimable", "a claim state code the gate sets (a value)"],
  ["report-md.js", "===:exact", "a reproduce status code this module sets (a value)"],
  ["report-md.js", "===:needs_uncited_rows", "a reproduce status code this module sets (a value)"],
  ["reproduce.js", "===:settlement", "a source or producedBy kind code (a value, not wording)"],
  ["sources.js", "===:settlement", "a source or producedBy kind code (a value, not wording)"],
  ["blindspots.js", "===:split_unverified", "a reconcile status code the engine sets on a settlement carried by more than one file (decision 6); a value, not wording"],
  ["settlement-check.js", "===:split_unverified", "a reconcile status code the engine sets on a settlement carried by more than one file (decision 6); a value, not wording"],
  ["state.js", "===:charged", "a netDirection code the gate sets (a value)"],
  ["state.js", "===:claimable", "a claim state code the gate sets (a value)"],
  ["state.js", "===:conflict", "a checklist id or R's windowStatus or tag value (a value)"],
  ["state.js", "===:credit", "a netDirection code the gate sets (a value)"],
  ["state.js", "===:credited", "a netDirection code the gate sets (a value)"],
  ["state.js", "===:estimate", "the engine's evidenceClass code (a value)"],
  ["state.js", "===:listing_only", "a claim state code the gate sets (a value)"],
  ["state.js", "===:needs_review", "a claim state code the gate sets (a value)"],
  ["state.js", "===:not_stated", "a netDirection code the gate sets (a value)"],
  ["text.js", "===:our_dictionary", "the engine's descriptionSource code (a value)"],
  ["citation.js", "/^\\d{4}-\\d{2}-\\d{2}$/", "shape check on an ISO date"],
  ["citation.js", "/^https:\\/\\/[A-Za-z0-9.-]{1,120}(?:\\/[A-Za-z0-9._~\\/-]{0,200})?$/", "shape check on an address from the finding's own pack citation"],
  ["citation.js", "===:ours", "the engine's periodEndSource code (a value)"],
  ["citation.js", "===:amazon_stated", "the engine's periodEndSource code (a value)"],
  ["text.js", "===:sku", "internal label for which finding field is being replaced (a value this module sets itself)"],
  ["integrity.js", "/^[A-Z]{3}$/", "shape check: a currency is three capital letters"],
  ["totals.js", "/^[A-Z]{3}$/", "shape check: a currency is three capital letters"],
  ["bundle.js", "===:loaded", "routeStatus code set by view.js (a value)"],
  ["state.js", "===:limited", "the engine's confidence code (a value)"],
  ["state.js", "===:unspecified", "the engine's confidence code (a value)"],
  ["state.js", "===:zero", "a netDirection code the gate sets (a value)"],
  ["submission.js", "===:amazon_record", "a source or producedBy kind code (a value, not wording)"],
  ["submission.js", "===:rows_check", "a source or producedBy kind code (a value, not wording)"],
  ["submission.js", "===:seller_report", "a source or producedBy kind code (a value, not wording)"],
  ["summary.js", "===:held", "a filing-state code this module sets itself (presentation, a value)"],
  ["summary.js", "===:ready", "a filing-state code this module sets itself (presentation, a value)"],
  ["totals.js", "===:advisory", "a claim state code the gate sets (a value)"],
  ["totals.js", "===:claimable", "a claim state code the gate sets (a value)"],
  ["report-md.js", "/^(\\d{4})-(\\d{2})-(\\d{2})$/", "a calendar-date shape, not wording: it decides whether a day can be printed at all, and a day that does not exist is refused"],
  ["totals.js", "/^\\d{4}-\\d{2}-\\d{2}$/", "the same calendar-date shape, checked before a day is carried to the text"],
  ["totals.js", "===:estimate_only", "a claim state code the gate sets (a value)"],
  ["totals.js", "===:held", "a filing-state code this module sets itself (presentation, a value)"],
  ["totals.js", "===:listing_only", "a claim state code the gate sets (a value)"],
  ["totals.js", "===:past_window", "a filing-state code this module sets itself (presentation, a value)"],
  ["totals.js", "===:ready", "a filing-state code this module sets itself (presentation, a value)"],
  ["totals.js", "===:unreliable_file", "a claim state code the gate sets (a value)"],
  ["totals.js", "===:unverified_file", "a claim state code the gate sets (a value)"],
  ["view.js", "!==:claimable", "a claim state code the gate sets (a value)"],
  ["windows.js", "===:inside", "a window verdict code this module sets (a value)"],
  ["windows.js", "===:past", "a window verdict code this module sets (a value)"],
  ["windows.js", "===:possibly_expired", "a window verdict code this module sets (a value)"],
  ["windows.js", "===:possibly_open", "a window verdict code this module sets (a value)"],
  ["windows.js", "===:too_early", "a window verdict code this module sets (a value)"],
  ["blindspots.js", "!==:split_confirmed", "a reconcile status code the engine sets (a value)"],
  ["settlement-check.js", "===:split_confirmed", "a reconcile status code the engine sets (a value)"],
];
const DEBT = [
];
// Data files carry the researched text itself and no logic.
const SKIP = new Set(['eu-data.js', 'claim-data.js']);
const RE = /(\/(?![*\/])(?:\\.|\[(?:\\.|[^\]\n])*\]|[^\/\n\\\[])+\/[a-z]*)\s*\.(?:test|exec)\(|\.(?:match|matchAll|search)\(\s*(\/(?![*\/])(?:\\.|\[(?:\\.|[^\]\n])*\]|[^\/\n\\\[])+\/[a-z]*)/g;

// Phrase literals: a string literal with a space in it, used with includes/startsWith/endsWith or compared with === / !==.
const STR = `(?:'((?:\\\\.|[^'\\\\\\n])*)'|"((?:\\\\.|[^"\\\\\\n])*)")`;
const CALL = new RegExp(`\\.(includes|startsWith|endsWith)\\(\\s*${STR}`, 'g');
const CMP = new RegExp(`([!=]==?)\\s*${STR}|${STR}\\s*([!=]==?)`, 'g');
const TYPEOF = new Set(['number', 'string', 'object', 'boolean', 'undefined', 'function']); // typeof results, never wording
function phrases() {
  const out = [];
  for (const f of fs.readdirSync(DIR).filter((x) => x.endsWith('.js') && !SKIP.has(x)).sort()) {
    fs.readFileSync(new URL(f, DIR), 'utf8').split('\n').forEach((l, i) => {
      for (const m of l.matchAll(CALL)) { const t = m[2] ?? m[3]; if (t.includes(' ')) out.push({ file: f, line: i + 1, rx: `${m[1]}:${t}` }); }
      for (const m of l.matchAll(CMP)) { const t = m[2] ?? m[3] ?? m[4] ?? m[5]; if (t != null && !TYPEOF.has(t) && (t.includes(' ') || /^[a-z][a-z0-9_-]*$/.test(t))) out.push({ file: f, line: i + 1, rx: `${(m[1] ?? m[6]).startsWith('!') ? '!==' : '==='}:${t}` }); }
    });
  }
  return out;
}
function found() {
  const out = [];
  for (const f of fs.readdirSync(DIR).filter((x) => x.endsWith('.js') && !SKIP.has(x)).sort()) {
    fs.readFileSync(new URL(f, DIR), 'utf8').split('\n').forEach((l, i) => { for (const m of l.matchAll(RE)) out.push({ file: f, line: i + 1, rx: m[1] ?? m[2] }); });
  }
  return out.concat(phrases());
}
test('every regex over a value in src/report is listed with a reason; none reads seller-facing wording unless it is a named debt', () => {
  const known = new Set([...SHAPE, ...DEBT].map(([f, rx]) => `${f}|${rx}`));
  const all = found();
  assert.ok(all.length > 20, 'vacuous: the scan found almost nothing');
  const unlisted = all.filter((x) => !known.has(`${x.file}|${x.rx}`));
  assert.deepEqual(unlisted.map((x) => `${x.file}:${x.line} ${x.rx}`), [], 'a regex over a value is not in the allow-list: if it reads wording, ask the data owner for a field instead; if it only checks a shape, add it to SHAPE with the reason');
  const present = new Set(all.map((x) => `${x.file}|${x.rx}`));
  const stale = DEBT.filter(([f, rx]) => !present.has(`${f}|${rx}`)).map(([f, rx]) => `${f} ${rx}`);
  assert.deepEqual(stale, [], 'a DEBT entry is gone from the code: delete it from the list');
});
