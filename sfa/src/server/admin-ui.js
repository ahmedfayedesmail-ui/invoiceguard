// The admin experience: server-rendered pages for the organization, its people, roles, teams, clients, invitations and audit log.
//
// Why server-rendered: no file the browser loads may contain a send primitive (f-safety S1.2), so an admin page cannot fetch the
// API from a script. These pages are rendered here and mutate through ordinary same-origin form posts.
//
// INVARIANTS (pinned by test/server/admin-ui.test.js):
// - Authorization is NOT re-implemented here. Every page and every post calls authz.handle on the matching API route, so there is
//   exactly one place a permission decision is made and one audit trail. A page whose API answer is 401/403/404 renders the same
//   uniform "not found" page, so the admin surface cannot be used to enumerate clients or users.
// - Every form post needs a CSRF token bound to the session: HMAC(key, session hash), compared in constant time. A post without
//   it changes nothing and is audited.
// - Every interpolated value is HTML-escaped. No inline script, no external resource: the page's own CSP is form-action 'self'
//   with default-src 'none'.
// - No password, token or cookie is ever rendered except an invitation token, which is shown once to the person who created it.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { sessionCookieFrom } from './sessions.js';
import { findingKey } from '../office/findings.js';
import { buildOverview } from './overview.js';
import { buildWorkList } from './my-work.js';
import { MAX_FILES, CHECK_BODY_LIMIT } from './check-run.js';
import { REASON_CAP as OVERLAP_REASON_CAP } from '../office/overlap-decisions.js';
import { signoffState, checklistOf, SIGNOFF_ACTIONS, snapshotHash, BLOCKER_HELP } from '../office/signoff.js';
import { NOT_COMPLIANCE, standingOf, acceptedAttemptsOf } from '../einvoice/index.js';
import { stateOf as confirmationState } from '../office/confirmations.js';
import { stateOf as overlapState } from '../office/overlap-decisions.js';
import { dupHeldNote } from '../report/dup-label.js';
import { buildProcessLens } from '../office/process-lens.js';
import { lensEventsFromRecord } from './lens-bridge.js';
import { groupMinor, formatMinor, UNSAFE_TOTAL_TEXT } from '../report/money.js';
import { evaluateOrg, guard } from '../office/permissions.js';
import { packRecord } from './record-file.js';
import { renderClientReport } from '../office/client-report.js';
import { notCheckedLedger } from '../office/not-checked.js';
import { TOOL } from '../report/version.js';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const CSRF_HEADER = 'X-SFA-CSRF';
const PAGES = [
  { path: '/admin', title: 'Organization', api: 'org.read' },
  { path: '/admin/users', title: 'People', api: 'users.list' },
  { path: '/admin/roles', title: 'Roles', api: 'roles.list' },
  { path: '/admin/teams', title: 'Teams', api: 'teams.list' },
  { path: '/admin/clients', title: 'Clients', api: 'clients.list' },
  { path: '/admin/work', title: 'My work', api: 'clients.list' },
  { path: '/admin/process', title: 'Where the time goes', api: 'clients.list' },
  { path: '/admin/audit', title: 'Audit log', api: 'audit.read' },
  { path: '/admin/workspace', title: 'The record', api: 'workspace.export' },
];
const API_FOR = { '/admin': '/api/org', '/admin/users': '/api/org/users', '/admin/roles': '/api/org/roles', '/admin/teams': '/api/org/teams', '/admin/clients': '/api/clients', '/admin/audit': '/api/org/audit' };
const ADMIN_CSP = "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";

export function createAdminUi({ authz, sessions, audit, key, registry = null, data = () => null, decisions = () => [], signoffs = () => [], importReport = null, checkRun = null, evidence = null, runs = null, confirmations = null, overlaps = null, rerun = null, invoices = null, now = () => Date.now(), timeZone: timeZoneOption = null }) {
  if (typeof key !== 'string' || key.length < 16) throw new TypeError('admin ui: a csrf key of at least 16 characters is required');
  const csrfFor = (session) => createHmac('sha256', key).update('csrf:' + session.sessionHash).digest('base64url').slice(0, 32);
  const cookieValue = (header, name) => { for (const part of String(header ?? '').split(';')) { const i = part.indexOf('='); if (i < 0) continue; if (part.slice(0, i).trim() === name) return part.slice(i + 1).trim(); } return null; };
  // The result of the last synthetic demo run, so the page can show the counts after the redirect. It is the same fixed run for
  // everyone and holds no client data, so one variable is enough and it cannot show one person another person's file.
  let lastDemo = null;
  const same = (a, b) => { const x = Buffer.from(String(a ?? '')), y = Buffer.from(String(b ?? '')); return x.length === y.length && x.length > 0 && timingSafeEqual(x, y); };

  // Round 4 L2: the request's own path, whether the person sees the whole organization, and the source the limiter charges were
  // module variables set before an await, so a second request arriving while the first waited overwrote them: the first page then
  // rendered with the second one's navigation and its inner API call was charged to the second one's source. Per-request state now
  // lives in an async-local scope, which follows the request across its awaits and cannot be seen by another request.
  const requestScope = new AsyncLocalStorage();
  const view = () => requestScope.getStore() ?? { path: '', navFull: true, remote: 'unknown' };
  const page = (title, body, { session = null, status = 200, extra = {} } = {}) => {
    // Sign-out is a POST with the session's CSRF token, never a link: a GET that ends a session can be triggered by any page with
    // an image tag, and a session ended by someone else's page is a denial of service dressed as a convenience.
    const here = String(view().path ?? '').split('?')[0];
    // A link to a page this person cannot open is a dead end dressed as navigation. Someone without organization scope sees the
    // clients they were given and nothing else.
    // UX round 6 M8: the nav was keyed off a flag that was always true, so a person with no organization scope was shown four pages
    // that all refused them. It now asks the same permission check the pages ask, once per session.
    // With no registry there is nothing to ask, and a page built without one keeps the old behaviour rather than hiding every link.
    // Round 7 M1: one organization-wide 'view' decided the whole nav, so an org-scoped Accountant saw People, Roles, Teams and Audit
    // log and every one of them answered "Not available". Each link now asks for the action its page needs.
    const mayOpen = (p) => {
      if (!registry) return true;
      if (p.path === '/admin/clients') return true; // the list filters itself to the clients this person can see
      if (p.path === '/admin/work') return true; // same: the work list is built from the clients this person can see
      if (p.path === '/admin/process') return true; // same: the process page is built from the clients this person can see
      if (p.path === '/admin') return may(session, 'view');
      if (p.path === '/admin/workspace') return may(session, 'export'); // the record is exported and imported, so it asks for export
      return may(session, 'manage'); // people, roles, teams and the audit log are all manage-level pages
    };
    const shown = session ? PAGES.filter(mayOpen) : [];
    const nav = session ? `<nav>${shown.map((p) => `<a href="${p.path}"${p.path === here ? ' aria-current="page"' : ''}>${esc(p.title)}</a>`).join(' ')} <a href="/admin/password">Change password</a> <form method="post" action="/admin/logout" style="display:inline"><input type="hidden" name="csrf" value="${esc(csrfFor(session))}"><button type="submit">Sign out</button></form></nav>` : '';
    // Round 3 UX 15: the header never said who was signed in or as what, so a person could not tell which account they were using.
    const who = session ? nameFor(session, session.userKey) + rolesFor(session) : '';
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>` +
      `<style>body{font:14px/1.45 system-ui,sans-serif;margin:0;color:#1b1f24;background:#f6f7f9}header{background:#fff;border-bottom:1px solid #dfe3e8;padding:8px 20px;display:flex;flex-wrap:wrap;align-items:center;gap:2px 16px}header strong{white-space:nowrap}nav{display:flex;flex-wrap:wrap;align-items:center;gap:0 12px}nav>*{align-self:center;margin:0}main{padding:20px;max-width:960px}` +
      // A UX reviewer measured tables 563-636px wide inside a 390px viewport with the Outcome column clipped and no way to scroll.
      // The wrapper scrolls, is reachable by keyboard, and the skip link and focus style are the two accessibility basics that were
      // missing everywhere.
      `.skip{position:absolute;left:-9999px}.skip:focus{left:8px;top:8px;background:#fff;padding:12px 8px;min-height:44px;border:1px solid #2b5d8a;z-index:9}` +
      `:focus-visible{outline:2px solid #2b5d8a;outline-offset:2px}` +
      `.tablewrap{overflow-x:auto}table{min-width:100%}th{text-align:left}` +
      `main a{display:inline-block;min-height:44px;padding:12px 0}a,a:visited{color:#2b5d8a}main a:hover,nav a:hover{text-decoration:underline}` +
      `input,select,textarea{width:100%;max-width:420px;min-height:44px;box-sizing:border-box}textarea{min-height:88px}` +
      `button{min-height:44px;min-width:44px;margin-top:14px}` +
      `nav a{margin:0;color:#2b5d8a;text-decoration:none;display:inline-flex;align-items:center;box-sizing:border-box;padding:0 2px;min-height:44px}` +
      `nav a[aria-current="page"]{font-weight:700;text-decoration:underline;text-underline-offset:3px}` +
      `nav form{margin:0;display:flex}nav form button{margin:0}nav button{background:none;border:0;color:#2b5d8a;font:inherit;box-sizing:border-box;padding:0 2px;min-height:44px;margin:0;cursor:pointer;text-decoration:underline;align-self:center}` +
      `.tablewrap:focus-visible{outline:2px solid #2b5d8a}` +
      `caption{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}` + ` .tablehint{display:none;color:#5b6470;font-size:12px;margin:2px 0 6px}@media (max-width:700px){.tablehint{display:block}}@media (max-width:480px){.tablehint{display:none}}` +`@media (max-width:700px){header{padding:6px 12px;gap:0 12px}nav{gap:0 8px}nav a,nav button{display:inline-flex;align-items:center;padding:0 2px;margin:0;line-height:1.2}.who{display:block;margin:0}}` +`@media (max-width:480px){table,tbody,tr,td{display:block}thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}tr{border-bottom:1px solid #dfe4ea;padding:6px 0}td{border:0;padding:2px 0}td[data-label]::before{content:attr(data-label) ': ';font-weight:600;color:#3a424c}.tablewrap{overflow-x:visible}}` +
      `td a{display:inline-block;padding:12px 4px;min-height:44px}a.act{display:inline-block;padding:10px 16px;min-height:44px;border:1px solid #2b5d8a;border-radius:4px;text-decoration:none;font-weight:600}table{border-collapse:collapse;width:100%;background:#fff}th,td{text-align:left;padding:6px 8px;border-bottom:1px solid #eceff3;vertical-align:top}` +
      `th{background:#f0f2f5;font-weight:600}td,th{overflow-wrap:break-word}a{overflow-wrap:anywhere}label{display:block;margin:8px 0 2px}input[type=checkbox]{min-width:0;width:18px;height:18px;margin:0 8px 0 0;vertical-align:middle}fieldset{border:1px solid #dfe4ea;padding:6px 10px;margin:8px 0}fieldset legend{font-weight:600;padding:0 4px}fieldset label{display:flex;align-items:center;min-height:44px;margin:0}form button{margin-top:18px}table+*,.tablewrap+*{margin-top:14px}input,select{font:inherit;padding:5px 6px;min-width:240px}button{font:inherit;padding:6px 12px;margin-top:10px}` +
      `.error{background:#fff2f2;border:1px solid #f0c0c0;padding:8px 10px;margin:10px 0}.ok{background:#f1f8f2;border:1px solid #c8e0cb;padding:8px 10px;margin:10px 0}.muted{color:#5b6470}</style>` +
      `</head><body><a class="skip" href="#main">Skip to content</a><header><strong>InvoiceGuard admin</strong>${who ? ` <span class="who">Signed in as ${esc(who)}</span>` : ''} ${nav}</header><main id="main">${body}</main></body></html>`;
    return { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': ADMIN_CSP }, body: html, ...extra };
  };
  // Round 3 UX 10: a not-found page for a signed-in person dropped the nav and Sign out, so they looked signed out. The page keeps
  // the navigation, and the wording covers the two reasons a page is not there for them.
  // Round 6 L6 (taken now): the page is rendered with the session it has, so a signed-in person keeps the header and nav they can
  // actually use, and the skip link meets the same 44px target as the rest of the page.
  const notFound = (session = null) => page('Not available', '<h1>Not available</h1><p>Not available for your role, or it does not exist. <a href="/admin">Back to the organization</a></p>', { status: 404, session });
  // The refusal is already recorded by authz.handle, with the actor and the rule the engine refused on. Recording it a second time
  // here would double-count every refused page and let one page load grow the log twice.
  const denied = (label, session = null) => notFound(session);
  // A rate-limited page is not a permission refusal: the limiter already recorded the window, and recording it again per page would
  // be the flood the limiter exists to stop.
  // The engine's words are for the engine. A person reading the page gets the plain meaning, and a rule name loses its code.
  // Round 8 UX: the engine also writes needs_review and estimate_only. An estimate must never read as something to claim.
  const plainState = (state) => ({ claimable: 'Ready to claim', 'needs-review': 'Needs your review', needs_review: 'Needs your review', estimate_only: 'Estimate only, not claimable', unknown: 'Cannot tell yet', blocked: 'Cannot claim yet' }[state] ?? (state ? String(state).replace(/[-_]/g, ' ') : 'Cannot tell yet'));
  const plainRole = (id) => String(id ?? '').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
  // Round 7 L2: a role reads the same on every page. The record's display name wins, then the built-in name, then a spaced title-case id.
  const ROLE_LABELS = { super_admin: 'Super admin', org_admin: 'Org admin', finance_manager: 'Finance manager', accountant: 'Accountant', reviewer: 'Reviewer', auditor: 'Auditor', viewer: 'Viewer' };
  const roleLabel = (r) => {
    if (typeof r === 'string' || r == null) return ROLE_LABELS[r] ?? plainRole(r);
    return (r.name && r.name !== r.id) ? r.name : (ROLE_LABELS[r.id] ?? plainRole(r.id));
  };
  // Round 7 L6: counts read as a person says them, and zero gets its own words rather than "0 item(s)".
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const plainRule = (rule) => ({ 'fee-preview': 'Fee check', repost: 'Posted twice', 'repost-window': 'Posted twice in the window', overbill: 'Charged over the order',
    D1: 'Per-unit fee stepped up', D2: 'Many SKUs changed on one day', D3: 'Dimensions', D4: 'Charged over the Fee Preview', D5: 'Referral rate',
    D6: 'Surcharge', D7: 'Fee not classified', D8: 'Identical lines', D9: 'Tier crossing', D10: 'Refund fee' }[rule] ?? (rule ? String(rule).replace(/[-_]/g, ' ') : ''));
  // A time a person can read: no ISO T, no milliseconds.
  // Round 3 UX 17: admin pages showed UTC while the office page showed local time, and a person had to do the arithmetic. The zone
  // comes from the server's own locale, and the page names it so there is nothing to guess.
  const timeZone = timeZoneOption ?? (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return 'UTC'; } })();
  const plainTime = (v) => {
    if (typeof v !== 'string') return v;
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return v;
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d);
    const get = (t) => parts.find((x) => x.type === t)?.value ?? '';
    return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')} (${timeZone})`;
  };
  // A person's name, not their key. The organization object is already here for the nav, so this costs no request.
  const nameFor = (session, key) => {
    try { return registry.orgFor(session).users.find((u) => u.id === key)?.name ?? 'Someone in your organization'; } catch { return 'Someone in your organization'; }
  };
  /** The roles this person holds, in words, for the header. */
  const rolesFor = (session) => {
    try {
      const org = registry.orgFor(session);
      const mine = (org.grants ?? []).filter((g) => g.userId === session.userKey).map((g) => plainRole(g.roleId) + (g.scope?.level === 'org' ? '' : ' on ' + String(g.scope?.id ?? '')));
      return mine.length ? ' (' + [...new Set(mine)].join(', ') + ')' : '';
    } catch { return ''; }
  };
  // A decision, an event and an outcome in the words a person uses. The engine's names stay in the record.
  const plainAction = (a) => ({ accept: 'Accepted', dismiss: 'Dismissed', defer: 'Deferred', note: 'Noted', mark_filed_outside: 'Marked filed outside' }[a] ?? String(a ?? '').replace(/[_-]/g, ' '));
  const plainPower = (a) => ({ view: 'See the work', create: 'Record decisions', edit: 'Change the work', delete: 'Delete', approve: 'Approve and sign off', export: 'Export', import: 'Import', manage: 'Manage people and clients', assign: 'Give roles', configure: 'Create roles' }[a] ?? String(a ?? '').replace(/[_-]/g, ' '));
  // Round 8 UX M2: the log said "Invitation created / owner / Done" and never what it was about, so two identical rows could not be
  // told apart and "who invited whom" could not be answered from the page. This reads the entry's own target and detail, in words.
  const aboutFor = (e, shortUser = (k) => String(k ?? '').slice(0, 8)) => {
    const t = e?.target ?? null;
    const d = e?.detail ?? {};
    const scope = d.scope?.level === 'client' ? ' on ' + d.scope.id : d.scope?.level === 'org' ? ' over the whole organization' : '';
    switch (e?.event) {
      case 'invite_created': return t ? 'invitation for ' + t : '';
      case 'invite_revoked': return t ? 'invitation for ' + t : '';
      case 'invite_redeemed': return t ? 'invitation for ' + t : '';
      case 'user_added': return d.displayId ? d.displayId + (d.roleId ? ', as ' + roleLabel(d.roleId) : '') : (t ? String(t) : '');
      case 'grant_added': return (d.roleId ? roleLabel(d.roleId) : 'a role') + scope + (t ? ' to ' + shortUser(t) : '');
      case 'grant_revoked': return (d.roleId ? roleLabel(d.roleId) : 'a role') + (d.userId ? ' from ' + shortUser(d.userId) : '');
      case 'client_added': return t ? 'client ' + t : '';
      case 'client_assigned': return t ? 'client ' + t + (d.teamId ? ' to team ' + d.teamId : '') : '';
      case 'team_added': return t ? 'team ' + t : '';
      case 'role_created': return t ? 'role ' + roleLabel(t) : '';
      case 'decision_recorded': return [t ? 'client ' + t : null, d.findingKey ? 'finding ' + String(d.findingKey).slice(0, 12) : null].filter(Boolean).join(', ');
      case 'demo_run': return t ? 'client ' + t : '';
      case 'password_changed': case 'signed_in': case 'login': case 'login_failed': case 'signed_out': return '';
      default: return t ? String(t) : '';
    }
  };
  const plainEvent = (e) => ({
    handler_error: 'Server error', request_refused: 'Change refused', permission_denied: 'Not allowed', admin_refused: 'Change refused',
    invite_created: 'Invitation created', invite_redeemed: 'Invitation used', invite_revoked: 'Invitation cancelled',
    user_added: 'Person added', client_added: 'Client added', team_added: 'Team added', client_assigned: 'Client assigned',
    grant_added: 'Role granted', grant_revoked: 'Role removed', rate_limited: 'Too many requests', route_refused: 'Page not found',
    csrf_refused: 'Expired form', login_failed: 'Sign-in failed', login: 'Sign-in', signed_in: 'Signed in', signed_out: 'Signed out',
    decision_recorded: 'Decision recorded', export: 'Export', audit_read: 'Log opened',
    // Round 7 L1: these three fell through to the raw event name.
    role_created: 'Role created', demo_run: 'Demo run', bootstrap: 'Installation set up',
  }[e] ?? String(e ?? '').replace(/[_-]/g, ' '));
  const ACTION_CHOICES = [{ value: 'accept', label: 'Accept' }, { value: 'dismiss', label: 'Dismiss' }, { value: 'defer', label: 'Defer (decide later)' }, { value: 'note', label: 'Note (no decision yet)' }, { value: 'mark_filed_outside', label: 'Mark filed outside this tool' }];
  const plainOutcome = (o) => ({ ok: 'Done', refused: 'Refused', error: 'Failed' }[o] ?? String(o ?? ''));
  // UX round 6 M1: a refused change showed Result "Done" because the outcome field said ok while the event said refused. The event
  // decides for the events that are refusals by definition; nothing else is reinterpreted.
  const REFUSAL_EVENTS = new Set(['request_refused', 'permission_denied', 'admin_refused', 'route_refused', 'csrf_refused', 'login_failed', 'rate_limited', 'invite_refused']);
  const plainOutcomeFor = (e) => (REFUSAL_EVENTS.has(String(e?.event ?? '')) ? 'Refused' : plainOutcome(e?.outcome));
  // Round 3 UX 9: a refused sign-in read "login ... Refused", which says nothing about what went wrong, and a person reading their own
  // log could not tell a wrong password from a throttle. The reason the entry already carries is put in words; nothing new is recorded.
  const plainEventFor = (e) => {
    if (e?.event !== 'login') return plainEvent(e?.event);
    if (e.outcome === 'ok') return 'Signed in';
    const rule = String(e?.detail?.rule ?? '');
    if (rule === 'invalid-credentials') return 'Sign-in refused (wrong name or password)';
    if (rule === 'too-many-attempts') return 'Sign-in refused (too many attempts)';
    return 'Sign-in refused';
  };
  // Whether this person may do something, asked of the engine the same way every page asks it. Nothing is re-implemented.
  const may = (session, action) => { try { return evaluateOrg(registry.orgFor(session), session.userKey, action).allowed === true; } catch { return false; } };
  const mayOn = (session, action, clientId) => { try { return guard(registry.orgFor(session), session.userKey, action, { orgId: session.orgId, clientId }).allowed === true; } catch { return false; } };
  // An amount is shown exactly as the engine recorded it, at one precision. Nothing is rounded, and a finding without an amount
  // says why: the check recorded none.
  // What the check found, in money, on the client's own page: one row per currency, never added across currencies, and a bucket that
  // cannot be held exactly stays unavailable instead of being rounded to a number. Estimates are named as estimates.
  const totalsHtml = (report) => {
    const by = report?.totals?.byCurrency;
    if (!by || typeof by !== 'object') return '';
    const curs = Object.keys(by).filter((c) => by[c] && typeof by[c] === 'object');
    // UX review LOW 8: every other place on this page says "None" when a count is zero, and this section simply vanished, which reads
    // as a page that lost something. A check with no money in it says so in the same voice as the rest.
    if (!curs.length) {
      // Bundle blocker: this said "None: this check counted no money in any currency" directly above a finding row stating GBP 0.41.
      // Counted is not the same as found, so a check that found figures it cannot count says both, and names the currencies it found.
      const stated = [...new Set((report?.findings ?? []).filter((f) => f && f.money !== undefined && f.money !== null && f.money !== '')
        .map((f) => String(f.currency ?? '').trim()).filter(Boolean))];
      return '<h2>The money this check found</h2><p class="muted">' + (stated.length
        ? 'No money is counted as claimable in this check. The findings below state figures in ' + stated.map((c) => esc(c)).join(', ') +
          ', and a figure that is held, or that needs a person to decide, is not counted: the state on each row says which it is. Nothing here is added up.'
        : 'None: this check counted no money in any currency, and no finding states a figure.') + '</p>';
    }
    const cell = (bucket, cur) => {
      if (!bucket || typeof bucket !== 'object') return '<span class="muted">Not recorded in this check</span>';
      if (bucket.unsafe || !Number.isFinite(bucket.minor)) return esc(UNSAFE_TOTAL_TEXT);
      if (bucket.count === 0) return '<span class="muted">None</span>';
      return esc(groupMinor(bucket.minor, cur)) + ' ' + esc(cur);
    };
    const rowsHtml = curs.map((cur) => `<tr><td>${esc(cur)}</td><td>${cell(by[cur].claimable, cur)}</td><td>${cell(by[cur].needsReview ?? by[cur].held, cur)}</td><td>${cell(by[cur].estimate, cur)}</td></tr>`).join('');
    return tableWrap('The money this check found', `<thead><tr><th>Currency</th><th>Ready to claim</th><th>Needs review</th><th>Estimate only</th></tr></thead><tbody>${rowsHtml}</tbody>`) +
      // UX review MEDIUM 6: the same money could show in two columns and the page never said so. The report already carries the
      // sentence for a needs-review figure that includes a finding held as possible repeated lines; the page shows the same words.
      `<p class="muted">Each currency is counted on its own and never added to another. Estimates are not money to claim. Findings can overlap (a fee step and a preview gap on the same SKU), so these columns are not three parts of one total.${curs.map((cur) => { const n = dupHeldNote(report?.findings, cur); return n ? ` ${esc(cur)}: ${esc(n.trim())}` : ''; }).join('')}</p>`;
  };
  // The names of the checks the invoice reader runs, in words a person can read instead of the reader's own ids.
  const CHECK_WORDS = { gross_from_lines: 'The gross amount is the sum of the lines', before_taxes: 'The amount before taxes is the gross minus discounts plus surcharges', taxes_from_parts: 'The tax total is the sum of the tax lines', invoice_total: 'The invoice total is the base plus tax minus withheld', outstanding: 'The outstanding amount is the invoice total', executable: 'The executable amount is the invoice total' };
  const plainCheck = (id) => CHECK_WORDS[id] ?? String(id ?? 'A check');
  const invoiceAmount = (minor) => formatMinor(Number(minor), 'EUR');
  const amountCell = (f) => {
    if (f.money === undefined || f.money === null || f.money === '') return '<span class="muted">no amount (the check recorded none)</span>';
    const raw = String(f.money);
    // Round 3 UX 18: the amount was passed through Number(...).toFixed(2), which rounded 1234567.891 to .89 on a page that says
    // nothing is rounded, and printed 1234567.89 with no thousands separator. The record's own digits are kept and only grouped.
    const group = (n) => n.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    // Two decimals where the record has at most two (so 12.5 reads 12.50), and every digit the record has where it has more: rounding
    // 1234567.891 to .89 on a page that says nothing is rounded was the round 3 complaint.
    const shown = /^\d+(\.\d{0,2})?$/.test(raw) ? group(raw.includes('.') ? raw + '0'.repeat(2 - raw.split('.')[1].length) : raw + '.00') : /^\d+(\.\d+)?$/.test(raw) ? raw.replace(/^\d+/, group) : raw;
    return esc(f.currency ?? '') + ' ' + esc(shown);
  };
  // One plain sentence for each refusal status, so a failed form says something a person can act on instead of only "not saved".
  const why = (status) => ({
    400: 'The form was not filled in completely.',
    403: 'Your account is not allowed to do that.',
    404: 'That client or finding was not found.',
    409: 'That already exists.',
    413: 'That was too large.',
    429: 'Too many requests just now. Wait a moment and try again.',
  }[status] ?? '');
  // The rule the server refused on, in words a person can act on. A refusal that says only "not saved" makes someone guess.
  const cause = (r) => ({
    'name-taken': 'That sign-in name is already used in your organization.',
    USER_EXISTS: 'That sign-in name is already used in your organization.',
    user_exists: 'That sign-in name is already used in your organization.',
    client_exists: 'There is already a client with that code.',
    team_exists: 'There is already a team with that code.',
    'grant-refused': 'That role cannot be given: it ranks at or above your own, or it is not yours to give.',
    'revoke-refused': 'That role cannot be removed.',
    'bad-role': 'A role needs a name, a short code and a rank below your own.',
    'no-actions': 'A role needs at least one power: tick what this role may do.',
    'action-not-held': 'A role cannot carry something you cannot do yourself.',
    'unsafe-action': 'That permission cannot go into a role you create.',
    'unknown-client': 'There is no client with that code.',
    'no-grant': 'No role covers that person and client.',
    'last-owner': 'That is the last organization owner, so it cannot be removed.',
    'no-user': 'There is no such person in your organization.',
    'forbidden': 'Your role is not allowed to do that.',
    // The rules the edge now answers with (round 3 M2/M5). Without these the page fell back to "The form was not filled in
    // completely", which is the wrong cause for a duplicate team or an invitation with no name.
    'team-exists': 'There is already a team with that code.',
    'already-invited': 'That person already has an invitation waiting. Take it back first, or give them that link.',
    'display-id-required': 'An invitation needs the name the person will sign in with.',
    'display-id-too-long': 'A sign-in name can be at most 64 characters.',
    'unknown-action': 'That is not a decision: choose accept, dismiss, defer, note or mark filed outside.',
    'unknown-finding': 'That finding is not on this client\'s check.',
    'reason-required': 'A decision needs a reason: what you checked and why.',
    'no-role': 'Choose a role: that invitation had none.',
    'invalid_client': 'A client needs a short code (letters, digits, - or _) and a name.',
    'invite_invalid': 'That invitation cannot be used. Ask the person who invited you for a new one.',
    'client_exists': 'There is already a client with that code.',
    'team_exists': 'There is already a team with that code.',
  }[r.body?.rule ?? r.body?.error] ?? why(r.status));
  // A 429 that says nothing a program can read and offers no way onward leaves a person stuck on a page with no navigation. The
  // wait is in the header a client reads and in the sentence a person reads, and the page carries the way back (UX round 3).
  const limited = (retryAfterMs) => {
    const seconds = Math.max(1, Math.ceil((retryAfterMs ?? 60000) / 1000));
    return page('Too many requests', `<h1>Too many requests</h1><p class="muted">This page is being requested faster than it can answer. Try again in ${esc(seconds)} seconds.</p><p><a href="/admin">Back to the organization</a> · <a href="/login">Sign-in page</a></p>`, { status: 429, extra: { headers: { 'Retry-After': String(seconds) } } });
  };

  const call = async (method, apiPath, cookieHeader, body) => authz.handle({ method, path: apiPath, cookieHeader, body, remote: view().remote });
  // Platform stage 1: the office at a glance. Built from the clients this person may see (the clients list is the route table's
  // own answer, and each client is checked again for view), the check on record for each, and the decisions people recorded.
  const overviewHtml = async (session, cookieHeader, plural) => {
    try {
      const listed = await call('GET', '/api/clients', cookieHeader);
      const visible = listed.status === 200 ? (listed.body?.clients ?? []).filter((c) => mayOn(session, 'view', c.id)) : [];
      if (!visible.length) return '';
      const ov = buildOverview({ clients: visible, dataFor: (id) => data(session.orgId, id), decisionsFor: (id) => decisions(session.orgId, id), keyOf: findingKey });
      const money = (m) => m.unsafe ? esc(UNSAFE_TOTAL_TEXT) : esc(groupMinor(m.minor, m.currency)) + ' ' + esc(m.currency);
      const readyText = (r) => r.check ? (r.ready.length ? r.ready.map(money).join('<br>') : (r.readyKnown ? '<span class="muted">Nothing ready to claim</span>' : '<span class="muted">Not recorded in this check</span>')) : '<span class="muted">No check yet</span>';
      const head = `<p class="muted">${esc(plural(ov.clients))} you can see · ${ov.noCheck ? esc(ov.noCheck + (ov.noCheck === 1 ? ' has' : ' have')) + ' no check yet' : 'every one has a check'} · ${esc(String(ov.open))} finding${ov.open === 1 ? '' : 's'} waiting for a decision</p>` +
        (ov.ready.length ? `<p><strong>Ready to claim across these clients</strong> (each currency on its own): ${ov.ready.map(money).join(' · ')}</p><p class="muted">Only money the check marked ready to claim. Findings that need review and estimates are not in this figure.</p>` : '');
      const rowsHtml = ov.rows.map((r) => `<tr><td><a href="/admin/clients/${encodeURIComponent(r.id)}">${esc(r.name)}</a></td><td>${r.check ? esc(String(r.findings)) : '<span class="muted">No check yet</span>'}</td><td>${r.check ? esc(String(r.open)) : '<span class="muted">No check yet</span>'}</td><td>${readyText(r)}</td><td>${r.lastDecisionAt ? esc(plainTime(r.lastDecisionAt)) : '<span class="muted">No decision yet</span>'}</td></tr>`).join('');
      return `<h2>Your clients at a glance</h2>${head}` + tableWrap('Clients at a glance', `<thead><tr><th>Client</th><th>Findings</th><th>Waiting for a decision</th><th>Ready to claim</th><th>Last decision</th></tr></thead><tbody>${rowsHtml}</tbody>`);
    } catch { return ''; }
  };

  // A table that is wider than the screen scrolls inside a named region a keyboard can reach, so nothing is cut off with no way to
  // see it and a screen reader announces what the region is.
  // Round 3 UX 19: the header cells had no scope, so a screen reader read a grid of numbers with no way to tell which column a cell
  // belongs to, and the table had no caption. Both are added here, once, for every table on the admin pages.
  const tableWrap = (label, inner) => {
    let html = String(inner).replaceAll('<th>', '<th scope="col">');
    // Round 7 M4: under 480px a row stacks into a small block. Each cell carries its column name so the block still reads as a record
    // (id, rule, state, decision) instead of a pile of bare values.
    const heads = [...html.matchAll(/<th scope="col"[^>]*>([\s\S]*?)<\/th>/g)].map((m) => m[1].replace(/<[^>]*>/g, '').trim());
    if (heads.length) {
      let i = 0;
      html = html.replace(/<td(?![^>]*data-label)/g, () => {
        const lab = heads[i % heads.length]; i += 1;
        return `<td data-label="${lab.replace(/"/g, '&quot;')}"`;
      });
    }
    // Round 7 M4: the hint sat below the table, after every row, so it was never seen. It goes above the table now.
    return `<p class="tablehint">Scroll the table sideways if it is wider than your screen. On a narrow screen each row is shown as a small block.</p><div class="tablewrap" role="region" aria-label="${esc(label)}" tabindex="0"><table><caption>${esc(label)}</caption>${html}</table></div>`;
  };
  const renderList = (title, rows, columns, form = '') => page(title, `<h1>${esc(title)}</h1>${form}` + tableWrap(title, `<thead><tr>${columns.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>` +
    (rows.length ? rows.map((r) => `<tr>${columns.map((c) => `<td>${esc(r[c])}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${columns.length}" class="muted">Nothing here yet.</td></tr>`) + '</tbody>'));

  // A refusal comes back with what the person typed. Throwing their input away and telling them "nothing was changed" is how a
  // form makes someone retype four fields to find out which one was wrong.
  // Every field id carries the form's own prefix, because two forms on one page gave the same field the same id twice and a label
  // could point at the wrong control.
  const form = (session, action, fields, submit, values = {}, { prefix = '' } = {}) => `<form method="post" action="${esc(action)}"><input type="hidden" name="csrf" value="${esc(csrfFor(session))}">` +
    fields.map((f) => {
      const v = values?.[f.name] ?? '';
      const id = esc(prefix + f.name);
      if (f.type === 'select') {
        const opts = f.options.map((o) => (o && typeof o === 'object' ? o : { value: o, label: o }));
        return `<label for="${id}">${esc(f.label)}</label><select id="${id}" name="${esc(f.name)}">${opts.map((o) => `<option value="${esc(o.value)}"${String(o.value) === String(v) ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}</select>`;
      }
      if (f.type === 'checkboxgroup') {
        // One field per action: the form parser keeps a single value per name, so a repeated name would keep only the last tick.
        return `<fieldset><legend>${esc(f.label)}</legend>${f.options.map((o) => `<label for="${id}-${esc(o)}"><input id="${id}-${esc(o)}" name="${esc(f.name)}_${esc(o)}" type="checkbox" value="1"${(f.checked ?? []).includes(o) ? ' checked' : ''}> ${esc(plainPower(o))}</label>`).join('')}</fieldset>`;
      }
      if (f.type === 'textarea') return `<label for="${id}">${esc(f.label)}</label><textarea id="${id}" name="${esc(f.name)}"${f.required ? ' required' : ''}>${esc(v)}</textarea>`;
      return `<label for="${id}">${esc(f.label)}</label><input id="${id}" name="${esc(f.name)}" type="${esc(f.type ?? 'text')}" value="${esc(v)}"${f.required ? ' required' : ''}>`;
    }).join('') +
    `<button type="submit">${esc(submit)}</button></form>`;

  // One entry per source per window for a flood of bad-token sign-in posts (round 4 M2).
  const loginFormRefusals = new Map();
  // Round 4 L6: the sign-in token was a double submit (a cookie and a form field holding the same value) and nothing more. Cookies are
  // not port-isolated, so any other web app on localhost could set `sfa_csrf` and post the same value: the check passed without this
  // server ever having issued it. A token now has to be one minted here and still remembered, which an attacker cannot produce.
  const issuedLoginTokens = new Map();
  const pruneLoginTokens = (at) => { for (const [t, when] of issuedLoginTokens) if (at - when > 10 * 60 * 1000) issuedLoginTokens.delete(t); };
  const handleRequest = async ({ method, path, cookieHeader, body, upload = null, uploads = [], remote = 'unknown', origin = null }) => {
    view().remote = remote;
    const token = sessionCookieFrom(cookieHeader);
    const session = token ? sessions.verify(token) : null;
    const clean = String(path ?? '/').split('?')[0];
    const query = new URLSearchParams(String(path ?? '').split('?')[1] ?? '');
    // Whether this person can see the organization at all, asked of the engine directly. Asking the API would work but every page
    // render would then write a permission_denied entry for the people who cannot, which is a log grown by navigation.
    if (session && registry) { try { view().navFull = evaluateOrg(registry.orgFor(session), session.userKey, 'view').allowed === true; } catch { view().navFull = false; } }
    const added = query.get('added');
    view().path = clean;

    // Sign-in. The form is a plain POST here, not the JSON API, because the browser carries no script. A login CSRF check uses a
    // double-submit cookie: the value is minted on the GET and must come back both as a cookie and as a form field.
    if (clean === '/login') {
      // The name stays in the field after a wrong password: retyping it tells a person nothing and makes a slip look like a reset.
      // The page that sent someone here rides along, so signing in returns them to it instead of to the organization page.
      const next = String(query.get('next') ?? '').startsWith('/admin') ? String(query.get('next')) : '';
      const loginPage = (message = '', name = '', status = 0) => page('Sign in', `<h1>Sign in</h1>${message}<form method="post" action="/login"><input type="hidden" name="csrf" value="${esc(csrfCookie ?? '')}">` +
        (next ? `<input type="hidden" name="next" value="${esc(next)}">` : '') +
        `<label for="displayId">Sign-in name</label><input id="displayId" name="displayId" type="text" value="${esc(name)}" required autocomplete="username"${message ? ' autofocus' : ''}>` +
        `<label for="password">Password</label><input id="password" name="password" type="password" required autocomplete="current-password">` +
        `<button type="submit">Sign in</button></form>`, { status: status || (message ? 401 : 200) });
      const existing = cookieValue(cookieHeader, 'sfa_csrf');
      let csrfCookie = existing;
      if (method === 'GET') {
        csrfCookie = randomBytes(16).toString('base64url');
        pruneLoginTokens(Date.now());
        issuedLoginTokens.set(csrfCookie, Date.now());
        const out = query.get('signedout') ? '<div class="ok" role="status">You are signed out.</div>' : '';
        // The banner is not an error: a GET of the sign-in page is 200 whether or not it says the person just signed out.
        const p = loginPage(out, '', 200); p.headers = { ...p.headers, 'Set-Cookie': `sfa_csrf=${csrfCookie}; Path=/; HttpOnly; SameSite=Strict` }; return p;
      }
      if (method !== 'POST') return page('Not allowed', '<p>Not allowed.</p>', { status: 405 });
      if (!same(body?.csrf, existing) || !issuedLoginTokens.has(String(existing ?? ''))) {
        // Round 4 M2: this appended an entry for every bad-token POST, before any limiter, so 3000 requests grew the audit file from
        // 554 bytes to 1.1 MB with no refusal, each append re-serialising the whole log. A bad-token flood is now counted per source
        // per window, one entry is written for it, and the rest answer 403 without touching the log.
        const at = Date.now();
        const open = loginFormRefusals.get(remote) ?? null;
        if (!open || at - open.start >= 60_000) {
          audit.append({ event: 'csrf_refused', actor: 'anonymous', action: 'login', target: '/login', outcome: 'refused', detail: { rule: 'login-csrf', suppressed: open?.suppressed ?? 0 } });
          loginFormRefusals.set(remote, { start: at, suppressed: 0 });
        } else { open.suppressed += 1; }
        return page('Refused', '<p>That form had expired. <a href="/login">Try again</a></p>', { status: 403 });
      }
      const r = await authz.handle({ method: 'POST', path: '/api/session', cookieHeader, body: { displayId: body?.displayId, password: body?.password }, remote });
      // A throttle that has grown long is said out loud, with the wait, instead of leaving the page hanging on the request.
      if (r.status === 429) {
        const wait = Math.max(1, Math.ceil(Number(r.body?.retryAfterMs ?? 60_000) / 1000));
        // Round 6 L4 (taken now): "Wait 1 seconds", and nothing said that even the right password will be refused during the wait.
        return loginPage(`<div class="error" role="alert">Too many attempts. Wait ${wait} ${wait === 1 ? 'second' : 'seconds'} and try again. Even the right password will be refused until then.</div>`, String(body?.displayId ?? ''), 429);
      }
      if (r.status !== 200 || !r.setCookie) return loginPage('<div class="error" role="alert">That sign-in name and password did not match an account.</div>', String(body?.displayId ?? ''));
      // Round 8 security L1: a `next` of `/admin\r\nX-Evil: 1` minted a session and then answered 500, because Node refuses the
      // header. Only a plain same-origin admin path is accepted; anything else goes to /admin.
      const back = /^\/admin[\w\/.?=&%\-]*$/.test(String(body?.next ?? '')) ? String(body.next) : '/admin';
      return { status: 303, headers: { Location: back, 'Set-Cookie': r.setCookie }, body: '' };
    }

    // Redeeming an invitation. Pre-session, because the person being invited has no account yet: this is the page the invitation
    // link points at. It asks for the password and nothing else, and the API does the work.
    if (clean === '/invite') {
      const inviteForm = (token, message = '') => page('Set your password', `<h1>Set your password</h1>${message}<p class="muted">Choose a password of at least 12 characters. Nobody, including the person who invited you, can see it.</p>` +
        `<form method="post" action="/invite">` +
        `<label for="code">Invitation code</label><input id="code" name="token" value="${esc(token ?? '')}" autocomplete="off" spellcheck="false" required>` +
        `<label for="password">New password (at least 12 characters)</label><input id="password" name="password" type="password" required autocomplete="new-password">` +
        `<label for="confirm">Type it again</label><input id="confirm" name="confirm" type="password" required autocomplete="new-password">` +
        `<button type="submit">Set password</button></form>`, { status: message ? 400 : 200 });
      if (method === 'GET') return inviteForm(query.get('token') ?? '');
      if (method !== 'POST') return page('Not allowed', '<p>Not allowed.</p>', { status: 405 });
      const token = String(body?.token ?? '');
      const password = String(body?.password ?? '');
      const confirm = String(body?.confirm ?? '');
      if (password.length < 12) return inviteForm(token, '<div class="error" role="alert">That password is too short. It needs at least 12 characters.</div>');
      if (password !== confirm) return inviteForm(token, '<div class="error" role="alert">The two passwords do not match.</div>');
      const r = await authz.handle({ method: 'POST', path: '/api/invites/redeem', body: { token, password }, remote });
      if (r.status !== 201) return inviteForm(token, '<div class="error" role="alert">That invitation cannot be used. Ask the person who invited you for a new one.</div>');
      // The person now has an account and no idea what name to sign in with: say it.
      const who = String(r.body?.displayId ?? '');
      return page('Password set', `<h1>Password set</h1><div class="ok" role="status">Your password is set. You can sign in now${who ? ' as <strong>' + esc(who) + '</strong>' : ''}.</div><p><a href="/login">Sign in</a></p>`);
    }

    // A deep link while signed out comes back to the page that was asked for once the person has signed in.
    if (!session) return page('Sign in', `<h1>Sign in first</h1><p>Sign in first. <a href="/login?next=${encodeURIComponent(clean)}">Sign in</a></p>`, { status: 401 });

      // E-invoices: a Spanish FacturaE file is read, checked for its structure and for its own arithmetic, and tracked. Two kinds of
      // figure are kept apart on this page, because they are not the same kind of fact: what the file states about itself, and what this
      // check recorded. Nothing here signs, certifies or sends an invoice anywhere, and the page says so above the upload.
      const invMatch = /^\/admin\/clients\/([A-Za-z0-9_-]{1,64})\/invoices$/.exec(clean);
      if (invMatch) {
        const clientId = invMatch[1];
        const canSend = mayOn(session, 'create', clientId);
        // Read when the page is built, not when the request arrives: a file just recorded has to be in the list the same page shows.
        const ledgerNow = () => { try { const l = invoices?.list?.(session.orgId, clientId); return Array.isArray(l) ? l : []; } catch { return []; } };
        const invoicePage = (out, status = 200) => {
          const formHtml = !canSend ? '<p class="muted">Your role can see this client\'s e-invoices but not add one.</p>' : !invoices
            ? '<p class="muted">This installation cannot read invoice files.</p>'
            : `<form method="post" action="/admin/clients/${encodeURIComponent(clientId)}/invoices" enctype="multipart/form-data"><input type="hidden" name="csrf" value="${esc(csrfFor(session))}"><div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center"><label for="invoice-file">Invoice file (FacturaE XML)</label><input id="invoice-file" name="invoice" type="file" accept=".xml,text/xml,application/xml" required><button type="submit">Read this invoice</button></div></form>`;
          const figuresBlock = (fig, cur, note) => `<h2>The invoice states about itself</h2><p class="muted">${note}</p>` +
            tableWrap('The invoice states about itself', `<thead><tr><th>What</th><th>Amount</th></tr></thead><tbody>` +
              `<tr><td>Goods and services (gross)</td><td>${esc(invoiceAmount(fig.gross))} ${esc(cur)}</td></tr>` +
              `<tr><td>Tax</td><td>${esc(invoiceAmount(fig.taxes))} ${esc(cur)}</td></tr>` +
              `<tr><td>Invoice total</td><td>${esc(invoiceAmount(fig.total))} ${esc(cur)}</td></tr>` +
              `</tbody>`);
          const result = !out ? '' : out.code === 'ALREADY_RECORDED' ? `<h2>This file is already in the record</h2><div class="notice" role="note">${esc(out.message ?? '')}</div>` : out.ok ? (
            figuresBlock(out.invoice.totals, out.invoice.currency, 'These are the file\'s own numbers, as it records them. This tool has not checked them against any settlement and does not add them to anything.') +
            `<h2>What this check recorded</h2><p class="muted">Structure held, and the invoice\'s own arithmetic held: ${esc(out.invoice.checks.length)} checks, each of a total against the parts it is made of.</p>` +
            tableWrap('What this check recorded', `<thead><tr><th>Check</th><th>Result</th></tr></thead><tbody>` +
              out.invoice.checks.map((c) => `<tr><td>${esc(plainCheck(c.id))}</td><td>Held</td></tr>`).join('') +
              `</tbody>`) +
            `<p class="muted">This says the file is well formed and its sums agree with themselves. It says nothing about a settlement, and nothing about whether the invoice is valid in law.</p>`
          ) : (
            (out.figures ? figuresBlock(out.figures, out.currency ?? '', 'These are the file\'s own numbers, as it records them, before any check. They are shown because the check that failed was about them.') : '<h2>The invoice states about itself</h2><p class="muted">This file could not be read far enough to state any figure: the refusal below is about its shape, not about its numbers.</p>') +
            `<h2>What this check recorded</h2><div class="error" role="alert"><strong>${esc(out.code ?? 'REFUSED')}</strong><p>${esc(out.message ?? 'This file was refused.')}</p></div>` +
            `<p class="muted">Nothing was added to the tracking list as a validated invoice. The refusal is in the list below with its code.</p>`
          );
          const all = ledgerNow();
          const idLabel = (id) => (id == null ? 'No readable number' : String(id).startsWith('file:') ? `File ${String(id).slice(5, 13)}…` : String(id));
          // One row per INVOICE NUMBER, and one row per file that stated no number. A refusal is recorded against the file that was
          // sent, so it appears in that invoice's steps rather than as an invoice of its own.
          const groups = new Map();
          for (const e of all) {
            const key = e.invoiceId != null ? 'invoice:' + String(e.invoiceId) : 'file:' + String(e.attemptId);
            const g = groups.get(key) ?? { invoiceId: e.invoiceId ?? null, entries: [] };
            g.entries.push(e); groups.set(key, g);
          }
          const rows = [...groups.values()].map((g) => {
            const last = g.entries[g.entries.length - 1];
            const standing = g.invoiceId != null ? standingOf(all, g.invoiceId) : last.to;
            // The code, the person and the time are those of the step that set the standing, so the row describes one fact: what this
            // invoice is, by whom and when. A later file's refusal is a separate fact and it is said under the list.
            const standingPool = standing === 'tracked' || standing === 'validated' ? g.entries.filter((e) => e.to === standing) : g.entries;
            const setBy = standingPool[standingPool.length - 1] ?? last;
            // The state column answers one question: what this invoice's files have reached. A refusal of the last file sent for the
            // number is a separate fact and it is said separately, under the list, so nobody reads an arithmetic mismatch as the
            // invoice's state.
            return `<tr><td>${esc(idLabel(g.invoiceId ?? g.entries[0].attemptId))}</td><td>${esc(standing ?? '')}</td><td>${esc(setBy.code ?? '')}${setBy.code && setBy.reason ? ' — ' : ''}${esc(setBy.reason ?? '')}</td><td>${esc(setBy.by?.displayName ?? '')}</td><td>${esc(plainTime(setBy.at))}</td><td>${esc(String(g.entries.length))}</td></tr>`;
          }).join('');
          // The same number in two files whose bytes differ is a fact the office has to see. It is flagged, never blocked or merged.
          const twice = [...new Set(all.map((e) => e.invoiceId).filter((v) => v != null))].map((id) => ({ id, accepted: acceptedAttemptsOf(all, id) })).filter((x) => x.accepted.length > 1);
          const refusedLast = [...groups.values()].filter((g) => { const last = g.entries[g.entries.length - 1]; const standing = g.invoiceId != null ? standingOf(all, g.invoiceId) : last.to; return last.to === 'refused' && standing !== 'refused'; });
          const refusedNote = refusedLast.length ? `<p class="muted">${refusedLast.map((g) => { const last = g.entries[g.entries.length - 1]; return `The last file sent for <strong>${esc(idLabel(g.invoiceId ?? g.entries[0].attemptId))}</strong> was refused (${esc(last.code ?? 'REFUSED')}), so that file is not counted. The invoice itself stands as it was: ${esc(g.invoiceId != null ? standingOf(all, g.invoiceId) : last.to)}.`; }).join('<br>')}</p>` : '';
          const twiceNote = twice.length ? `<div class="notice" role="note">${twice.map((x) => `Invoice <strong>${esc(x.id)}</strong> was received twice with different contents: ${x.accepted.map((a) => esc(idLabel(a))).join(', ')}. Both files are in the steps below and nothing was merged. The office has to decide which one is right.`).join('<br>')}</div>` : '';
          const hashed = all.some((e) => e.invoiceId == null);
          const steps = all.slice().reverse().map((e) => `<tr><td>${esc(e.invoiceId == null ? 'No number stated' : idLabel(e.invoiceId))}</td><td>${esc(idLabel(e.attemptId))}</td><td>${esc(e.from ?? '—')} → ${esc(e.to)}</td><td>${esc(e.by?.displayName ?? '')}</td><td>${esc(plainTime(e.at))}</td></tr>`).join('');
          return page('E-invoices', `<h1>E-invoices</h1><div class="notice" role="note">${esc(NOT_COMPLIANCE)}</div>` + result + `<h2>Read an invoice</h2>` + formHtml +
            `<h2>The tracking list</h2>` + (rows ? tableWrap('The tracking list', `<thead><tr><th>Invoice</th><th>State</th><th>Code and reason</th><th>By</th><th>When</th><th>Steps</th></tr></thead><tbody>${rows}</tbody>`) + refusedNote + twiceNote + (hashed ? '<p class="muted">A row named by a file hash is a file that stated no readable invoice number: the record names it by the bytes that were sent, not by a number it did not give.</p>' : '') : '<p class="muted">No invoice has been read for this client yet.</p>') +
            (steps ? `<h2>Every step recorded</h2><p class="muted">The list above says where each invoice stands. This is every change recorded for it, newest first, and it is what the record holds.</p>` + tableWrap('Every step recorded', `<thead><tr><th>Invoice</th><th>File</th><th>Step</th><th>By</th><th>When</th></tr></thead><tbody>${steps}</tbody>`) : '') +
            `<p><a href="/admin/clients/${encodeURIComponent(clientId)}">Back to the client</a></p>`, { session, status });
        };
        if (method === 'GET') return invoicePage(null);
        if (method !== 'POST') return page('Not allowed', '<p>Not allowed.</p>', { status: 405, session });
        if (!canSend) return page('Not allowed', '<h1>Not allowed</h1><p>Your role cannot add an invoice for this client.</p>', { status: 403, session });
        if (!invoices) return page('Not available', '<h1>Not available</h1><p>This installation cannot read invoice files.</p>', { status: 400, session });
        if (!same(body?.csrf, csrfFor(session))) { audit.append({ event: 'csrf_refused', actor: session.userKey, action: 'create', target: clientId, outcome: 'refused', detail: { rule: 'csrf', page: 'invoices' } }); return page('Refused', '<p>That form had expired. Nothing changed. <a href="/admin/clients/' + encodeURIComponent(clientId) + '/invoices">Back to the e-invoices</a></p>', { status: 403, session }); }
        const part = (Array.isArray(uploads) ? uploads : []).find((f) => f.name === 'invoice' && f.bytes?.length);
        if (!part) return invoicePage({ ok: false, code: 'NO_FILE', message: 'No invoice file was chosen, so nothing was read.' });
        let out = null;
        try { out = await invoices.record({ session, clientId, bytes: part.bytes, at: new Date(now()).toISOString() }); }
        catch { audit.append({ event: 'report_check_refused', actor: session.userKey, action: 'create', target: clientId, outcome: 'error', detail: { orgId: session.orgId, rule: 'INVOICE_THREW' } }); return invoicePage({ ok: false, code: 'DID_NOT_FINISH', message: 'The file could not be read, and nothing was recorded.' }, 500); }
        audit.append({ event: 'invoice_read', actor: session.userKey, action: 'create', target: clientId, outcome: out?.ok ? 'ok' : 'refused', detail: { orgId: session.orgId, rule: String(out?.code ?? 'ok').slice(0, 60) } });
        return invoicePage(out, out?.ok ? 200 : 400);
      }
    if (clean === '/admin/logout') {
      if (method === 'GET') return page('Sign out', `<h1>Sign out?</h1><form method="post" action="/admin/logout"><input type="hidden" name="csrf" value="${esc(csrfFor(session))}"><button type="submit">Sign out</button></form>`, { session });
      if (method !== 'POST') return page('Not allowed', '<p>Not allowed.</p>', { status: 405, session });
      if (!same(body?.csrf, csrfFor(session))) { audit.append({ event: 'csrf_refused', actor: session.userKey, action: 'logout', target: '/admin/logout', outcome: 'refused', detail: { rule: 'csrf' } }); return page('Refused', '<p>That form had expired. Nothing changed. <a href="/admin">Back</a></p>', { status: 403, session }); }
      sessions.revoke(token);
      return { status: 303, headers: { Location: '/login?signedout=1' }, body: '' };
    }

    if (method === 'GET') {
      // The evidence pack for one run, as the zip the check wrote. The run id is matched against its own shape before it is used and the
      // pack is read by the store, so no request can name a file of its own.
      const evPath = /^\/admin\/clients\/([A-Za-z0-9_-]{1,64})\/evidence\/(run-[a-f0-9]{16})$/.exec(clean);
      if (evPath) {
        const [, clientId, runId] = evPath;
        // The pack carries the original source rows, which is the same material the client export carries, so it needs the same right.
        // A role that can read the findings but not export them can read the findings on the page and not the raw rows here.
        if (!mayOn(session, 'export', clientId)) return page('Not allowed', '<h1>Not allowed</h1><p>Your role can see this client but cannot export its rows, and the evidence pack is the original rows. Ask an owner for the export permission.</p>', { status: 403, session });
        const bytes = evidence?.get ? evidence.get(session.orgId, clientId, runId) : null;
        if (!bytes) return page('No evidence pack', '<h1>No evidence pack</h1><p>There is no evidence pack for that run in this client\'s record.</p><p><a href="/admin/clients/' + encodeURIComponent(clientId) + '">Back to the client</a></p>', { status: 404, session });
        audit.append({ event: 'evidence_downloaded', actor: session.userKey, action: 'export', target: clientId, outcome: 'ok', detail: { orgId: session.orgId, runId, bytes: bytes.length } });
        return { status: 200, headers: { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="evidence-' + runId + '.zip"', 'Content-Length': String(bytes.length) }, body: Buffer.from(bytes) };
      }
      // The office record: the decisions, the sign-offs and the log, as one file a person can keep and open again. The page asks the API
      // for the record, so the permission decision and the audit line are the ones the route already makes, not a second opinion here.
      if (clean === '/admin/workspace') {
        const r = await call('GET', '/api/workspace/export', cookieHeader);
        if (r.status === 401 || r.status === 403) return page('Not allowed', '<h1>Not allowed</h1><p>Your role can see this organization but cannot export its record. The record holds every decision, every sign-off and the log, so it needs the export permission. Ask an owner for it.</p>', { status: 403, session });
        if (r.status !== 200) return page('The record', '<h1>The record</h1><div class="error" role="alert">The record could not be read just now, so nothing is offered here. ' + esc(why(r.status)) + '</div>', { status: r.status, session });
        const entries = r.body?.entries ?? {};
        const names = Object.keys(entries).sort();
        const decisionFiles = names.filter((n) => n.endsWith('/decisions.jsonl'));
        const signoffFiles = names.filter((n) => n.endsWith('/signoffs.jsonl'));
        const imported = query.get('imported');
        const refused = query.get('refused');
        return page('The record', '<h1>The record</h1>' +
          (imported !== null ? `<div class="ok" role="status">Opened: ${esc(imported)} entries were read and added to the record.</div>` : '') +
          (refused ? `<div class="error" role="alert">Not opened. ${esc(refused)} Nothing was changed.</div>` : '') +
          '<p>The office record is what this organization has said and done: every decision with its reason and who made it, every sign-off, and the log that ties them together. It is one file you keep, and this page can open one again.</p>' +
          '<p class="muted">It is <strong>not</strong> the workspace file (the .sfaws with the checks\' period snapshots and the cited lines). That one is saved and opened on the workspace page in the browser. The two files hold different things on purpose: a record entry carries this organization\'s own client code, and a workspace names its clients itself.</p>' +
          `<p class="muted">Right now the record holds ${names.length} entr${names.length === 1 ? 'y' : 'ies'}: ${decisionFiles.length} client decision file${decisionFiles.length === 1 ? '' : 's'}, ${signoffFiles.length} client sign-off file${signoffFiles.length === 1 ? '' : 's'}${names.includes('log.jsonl') ? ', and the log' : ', and no log yet'}.</p>` +
          '<h2>Keep a copy</h2><p>The file is named with today\'s date and holds everything above. Opening it again can add to the record; it can never shorten it.</p>' +
          `<form method="post" action="/admin/workspace/export"><input type="hidden" name="csrf" value="${esc(csrfFor(session))}"><button type="submit">Download the record</button></form>` +
          '<h2>Open a copy</h2><p>Choose a record file this app wrote. It is checked before anything is written: a damaged file, or one that would remove decisions already recorded, is refused and nothing changes.</p>' +
          `<form method="post" action="/admin/workspace/import" enctype="multipart/form-data"><input type="hidden" name="csrf" value="${esc(csrfFor(session))}"><p><label for="record">Record file</label><br><input id="record" type="file" name="record" accept=".json,.sfa.json,application/json"></p><p><button type="submit">Open the record</button></p></form>`,
          { session });
      }
      // The client report: the page a person can read, print or save and hand to their client. It is drawn by the same renderer the
      // review packet uses, so the page and the packet cannot say different things, and it carries no aggregate the record does not
      // hold: no sum across findings, and per-currency figures only where the engine recorded them. The JSON export stays beside it.
      const reportPath = /^\/admin\/clients\/([A-Za-z0-9_-]{1,64})\/report$/.exec(clean);
      if (reportPath) {
        const clientId = reportPath[1];
        if (!mayOn(session, 'view', clientId)) return page('Not found', '<h1>Not found</h1><p>There is no page at this address.</p>', { status: 404, session });
        const c = await call('GET', '/api/clients/' + encodeURIComponent(clientId), cookieHeader);
        if (c.status === 429) return limited(c.body?.retryAfterMs);
        if (c.status !== 200) return denied('admin-report-' + c.status, session);
        const found = data(session.orgId, clientId);
        if (!found) return page('No check yet', '<h1>No check yet</h1><p>No check has been run for this client, so there is no report to read.</p><p><a href="/admin/clients/' + encodeURIComponent(clientId) + '">Back to the client</a></p>', { status: 404, session });
        const report = found.report ?? {};
        const decidedList = (() => { const v = decisions(session.orgId, clientId); return Array.isArray(v) ? v : []; })();
        let signState = 'draft';
        try { signState = signoffState(signoffs(session.orgId, clientId), { periodId: found.periodId, run: found, decisions: decidedList }).state; } catch { signState = 'not recorded'; }
        // The figures come from the stored report and from nothing else. A bucket the engine could not hold exactly is left out of the
        // figure lines and named as unavailable, never rounded and never re-added here.
        const byCur = report?.totals?.byCurrency ?? {};
        const lanes = [];
        for (const [cur, b] of Object.entries(byCur)) {
          if (!b || typeof b !== 'object') continue;
          const buckets = [['claimable', 'claimable', b.claimable], ['needs_review', 'needs_review', b.needsReview ?? b.held], ['estimate_only', 'estimate_only', b.estimate]];
          for (const [state, , bucket] of buckets) {
            if (!bucket || typeof bucket !== 'object' || bucket.unsafe || !Number.isFinite(bucket.minor) || !(bucket.count > 0)) continue;
            lanes.push({ cur, state, n: bucket.count, minor: bucket.minor, text: groupMinor(bucket.minor, cur) });
          }
        }
        const HELD_STATE = new Set(['unreliable_file', 'unverified_file']);
        // The figure a row shows is the one the check recorded. An estimate is recorded in extraMoney, which is never counted as money to
        // claim, so it is shown only on an estimate row and the page labels it as an estimate.
        const moneyText = (f) => {
          const v = f.money ?? (String(f.claimState ?? '') === 'estimate_only' ? f.extraMoney : null);
          return v === undefined || v === null || v === '' ? null : String(v);
        };
        const rows = (Array.isArray(report.findings) ? report.findings : []).map((f, i) => {
          const key = (() => { try { return findingKey(f); } catch { return null; } })();
          const d = key ? [...decidedList].reverse().find((x) => x.findingKey === key) : null;
          const held = HELD_STATE.has(String(f.claimState ?? ''));
          return {
            no: 'F-' + String(i + 1).padStart(3, '0'), id: String(f.id ?? ''), rule: String(f.rule ?? ''), sku: String(f.sku ?? ''),
            title: String(f.title ?? ''), state: String(f.claimState ?? ''), held,
            cur: String(f.currency ?? ''),
            figText: moneyText(f),
            why: moneyText(f) ? '' : 'the check recorded no amount for this item',
            confidence: String(f.confidence ?? ''), formula: String(f.formula ?? ''), doesNotProve: String(f.doesNotProve ?? ''),
            disposition: d ? `${String(d.state ?? 'recorded')} by ${String(d.by ?? '')} on ${plainTime(d.at)}${d.reason ? ': ' + String(d.reason) : ''}` : 'open',
            stale: Boolean(d?.stale),
            nextText: (() => { const n = f.nextStep; return typeof n === 'string' ? n : String(n?.text ?? n?.what ?? n?.sentence ?? ''); })(),
            // The stored record does not carry the cited-row counts, so the page does not claim any: null, not zero.
            cited: [], total: null, stored: null, sourceLines: [],
            // The disposition line is short by design; the reason a person typed goes on its own line, in full.
            reasons: d && d.reason ? [`the decision recorded by ${String(d.by ?? "")}: ${String(d.reason)}`] : [],
          };
        });
        const ledger = (() => { try { return notCheckedLedger(report, null); } catch { return null; } })();
        const notChecked = ledger
          ? (ledger.entries ?? []).map((e) => ({ subject: String(e.subject ?? ''), reason: String(e.reason ?? '') }))
          : [{ subject: 'What this run did not check', reason: 'The record does not carry a list of what this run did not check, so do not read this report as covering everything.' }];
        const html = renderClientReport({
          firmName: (() => { try { return String(registry?.orgFor?.(session)?.name ?? ''); } catch { return ''; } })(),
          clientId, clientLabel: String(c.body?.name ?? clientId), periodId: String(found.periodId ?? ''), periodLabel: String(found.periodId ?? ''),
          runId: String(found.runId ?? ''), toolVersion: TOOL.name + ' ' + TOOL.version,
          identity: 'page/' + String(session.orgId) + '/' + clientId + '/' + String(found.runId ?? ''), generatedAt: new Date(now()).toISOString(),
          signState, lanes, rows, notChecked,
          authNote: 'Each decision and sign-off names the account that recorded it, and each was recorded by a signed-in person.',
          decisionNote: 'Recorded by a signed-in person, named beside it.',
          identityLabel: 'Report identity',
          footerNote: "This page is drawn from this client's stored record, and the figures on it are the ones that record holds. The evidence pack for the same run is on the client's page. It does not show who made the record: the decisions and sign-offs on it name the account that recorded each one.",
        });
        audit.append({ event: 'report_read', actor: session.userKey, action: 'view', target: clientId, outcome: 'ok', detail: { orgId: session.orgId, runId: String(found.runId ?? '') } });
        return { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }, body: html };
      }
      const clientPath = /^\/admin\/clients\/([A-Za-z0-9_-]{1,64})$/.exec(clean);
      if (clientPath) {
        const clientId = clientPath[1];
        const c = await call('GET', '/api/clients/' + encodeURIComponent(clientId), cookieHeader);
        if (c.status === 429) return limited(c.body?.retryAfterMs);
        if (c.status !== 200) return denied('admin-page-' + c.status, session);
        const found = data(session.orgId, clientId);
        // Round 8 UX H1: the report file a person picks, on the client's page whether or not a check exists yet (a second report for a
        // new period replaces the one on record, and the page says so). Read here, kept here, never sent anywhere.
        const importBlock = !mayOn(session, 'create', clientId) ? '' : (!importReport ? '' : `<h2>Add the check for this client</h2><p class="muted">Choose the report file the check wrote. It is read on this computer and kept in this client's record: nothing is sent anywhere.</p><form method="post" action="/admin/clients/${encodeURIComponent(clientId)}/import" enctype="multipart/form-data"><input type="hidden" name="csrf" value="${esc(csrfFor(session))}"><label for="report-file">Report file (JSON)</label><input id="report-file" name="report" type="file" accept="application/json,.json" required><button type="submit">Add this report</button></form>`);
        // The check itself, on the client's page: choose the seller's settlement files and the app reads and audits them here. The
        // files keep their own bytes (a report is not always UTF-8), get neutral names in the record, and are never sent anywhere.
        const checkBlock = (replace) => (!mayOn(session, 'create', clientId) || !checkRun || !importReport ? '' :
          `<h2>${replace ? 'Check a new set of files for this client' : "Check the seller's files for this client"}</h2>` +
          `<p class="muted">Choose the settlement files you downloaded for this client, and the Fee Preview file if you have one. They are read on this computer and kept in this client's record: nothing is sent anywhere. The files are given neutral names in the record, so a store's own file name is not written down.</p>` +
          `<form method="post" action="/admin/clients/${encodeURIComponent(clientId)}/check" enctype="multipart/form-data"><input type="hidden" name="csrf" value="${esc(csrfFor(session))}">` +
          `<label for="settlement-files">Settlement files (up to ${MAX_FILES})</label><input id="settlement-files" name="settlement" type="file" accept=".csv,.txt,text/csv,text/plain" multiple required>` +
          `<label for="preview-file">Fee Preview file (optional)</label><input id="preview-file" name="preview" type="file" accept=".csv,.txt,text/csv,text/plain">` +
          `<button type="submit">Check these files</button></form>` +
          (replace ? `<p class="muted">A check that finishes replaces the report on record for this client. The decisions already recorded stay in the record.</p>` : ''));
        if (!found) {
          // Round 6 H2: this page told a person to "run the check first" and there was nowhere in the app to run one. The button below
          // runs the engine on a file the server generates itself and says, above the numbers, that it is a demo and not a seller's file.
          const demo = query.get('demo');
          const demoBlock = demo === 'ok' && lastDemo ? `<div class="ok" role="status"><strong>${esc(lastDemo.label)}</strong><p>${plural(lastDemo.files, 'synthetic file', 'synthetic files')}, ${plural(lastDemo.findings, 'finding', 'findings')}, ${lastDemo.notChecked ? plural(lastDemo.notChecked, 'item the check could not decide', 'items the check could not decide') : 'nothing the check could not decide'}, ${plural(lastDemo.rulesRun ?? 0, 'rule run', 'rules run')}.</p><p class="muted">Nothing from this run is stored in this client's record.</p>` + ((lastDemo.findingsList ?? []).length ? tableWrap('What the demo found', '<thead><tr><th>Finding</th><th>Rule</th><th>State</th></tr></thead><tbody>' + lastDemo.findingsList.map((f) => `<tr><td>${esc(f.title || plainRule(f.rule))}</td><td>${esc(/^[A-Za-z]{0,3}[0-9]{1,3}$/.test(String(f.rule)) ? 'Rule ' + f.rule : plainRule(f.rule))}</td><td>${esc(plainState(f.claimState))}</td></tr>`).join('') + '</tbody>') + (lastDemo.findings > lastDemo.findingsShown ? `<p class="muted">Showing ${esc(lastDemo.findingsShown)} of ${esc(lastDemo.findings)}.</p>` : '') : '') + `</div>`
            : demo === 'refused' ? '<div class="error" role="alert">The demo run did not finish. Nothing was stored.</div>' : '';
          return page('No check yet', `<h1>${esc(c.body?.name ?? clientId)}</h1>${demoBlock}<p class="muted">No check has been run for this client yet, so there is nothing to decide. Run the check first; this page shows what the check found and nothing it did not.</p>` +
            (mayOn(session, 'create', clientId) ? checkBlock(false) + importBlock + `<h2>Or run the check on a synthetic file</h2><p class="muted">There is no seller file to check yet, so this runs the engine on a file the app generates itself: a synthetic demo, not a real export.</p><form method="post" action="/admin/clients/${encodeURIComponent(clientId)}/demo-run"><input type="hidden" name="csrf" value="${esc(csrfFor(session))}"><button type="submit">Run the check on a synthetic file</button></form>` : '<p class="muted">Your role cannot run a check.</p>') +
            `<p><a href="/admin/clients">Back to clients</a></p>`, { session });
        }
        const findings = found.report?.findings ?? [];
        // A client code that names something on Object.prototype returns an inherited value here, which is how the page answered 500
        // for /admin/clients/__proto__ (round 4 M6). Only a value the store actually holds is a decision record.
        const decidedRaw = decisions(session.orgId, clientId);
        const decided = Array.isArray(decidedRaw) ? decidedRaw : [];
        // The decision in force for a finding is the last one recorded for it, so a table that keeps every row cannot read as two
        // contradictory answers without saying which one stands.
        const latest = new Map();
        for (const d of decided) latest.set(String(d.findingKey ?? ''), d);
        const idFor = (key) => { const f = findings.find((x) => findingKey(x) === key); return f ? String(f.id) : String(key ?? '').slice(0, 8); };
        const rows = findings.map((f) => {
          const now = latest.get(findingKey(f));
          // Round 8 UX M5: the row showed the machine id and the rule code and nothing a person could read. The finding's own sentence
          // is the name, the rule is named in words, and the id stays as small technical text for whoever needs to quote it.
          return `<tr><td>${esc(f.title ?? plainRule(f.rule))}${f.title ? `<br><span class="muted">${esc(String(f.id).slice(0, 40))}</span>` : ''}</td><td>${esc(plainRule(f.rule))}</td><td>${esc(plainState(f.claimState ?? f.state))}</td><td>${amountCell(f)}</td>` +
            `<td>${now ? esc(plainAction(now.action)) + ' <span class="muted">' + esc(plainTime(now.at)) + '</span>' : '<span class="muted">Not decided yet</span>'}</td></tr>`;
        }).join('');
        const decidedRows = decided.slice().reverse().map((d) => `<tr><td>${esc(idFor(d.findingKey))}</td><td>${esc(plainAction(d.action))}</td><td>${esc(d.reason)}</td><td>${esc(nameFor(session, d.by))}</td><td>${esc(plainTime(d.at))}</td></tr>`).join('');
        // The confirmation names the finding that was recorded, and it is shown only when the record holds a decision for it: the
        // address alone used to be enough to claim "Recorded" on a page where nothing had been recorded (round 3 UX 14).
        const recordedKey = query.get('recorded');
        const recorded = recordedKey && decided.some((x) => String(x.findingKey) === String(recordedKey)) ? '<div class="ok" role="status">Recorded. The decision is in the record.</div>' : '';
        // A form a role cannot use is not shown: offering it and then refusing teaches someone that the page is broken. The
        // sentence says what their role can do instead.
        const canDecide = mayOn(session, 'create', clientId);
        const options = findings.map((f) => {
          const now = latest.get(findingKey(f));
          return { value: findingKey(f), label: now ? `${f.id} (already ${String(plainAction(now.action)).toLowerCase()})` : String(f.id) };
        });
        const fields = [{ name: 'findingKey', label: 'Finding', type: 'select', options },
          { name: 'action', label: 'Decision', type: 'select', options: ACTION_CHOICES },
          { name: 'reason', label: 'Reason (what you checked and why)', type: 'textarea', required: true }];
        const decideBlock = !findings.length ? '' : (canDecide
          ? `<h2>Record a decision</h2><p class="muted">Defer means you will decide later and the finding stays open. Mark filed outside means you handled it somewhere else, and the record says so.</p>` + (latest.size ? '<p class="muted">A finding that already has a decision shows it beside its id. Recording again replaces the decision in force and keeps both in the record.</p>' : '') + form(session, '/admin/clients/' + encodeURIComponent(clientId) + '/decisions', fields, 'Record decision', {}, { prefix: 'decide-' })
          : `<h2>Record a decision</h2><p class="muted">Your role can see this client but not record decisions. Ask an owner or an accountant on this client.</p>`);
        const imported = query.get('imported');
        const checked = query.get('checked');
        // Sign-off: the store and the API have had it from the start and no page offered it, so the approval half of the journey had no
        // way in. The page shows the state the record is in, the checklist items that stand in the way in the record's own words, and
        // only the actions that state allows. Nothing here changes a finding.
        const signBlock = (() => {
          if (typeof signoffs !== 'function') return '';
          const list = Array.isArray(signoffs(session.orgId, clientId)) ? signoffs(session.orgId, clientId) : [];
          const run = { runId: String(found.runId), ruleVersion: String(found.ruleVersion), report: found.report };
          const cur = signoffState(list, { periodId: String(found.periodId), run, decisions: decided });
          const blockers = checklistOf({ run, decisions: decided }).filter((c) => c.blocker && !c.ok);
          // UX review LOW 7: a draft with nothing in the way is ready to send, and the page said "Not ready for review yet" over an empty
          // blocker list. UX review MEDIUM (security 6): a period that changed after review was requested is no longer ready, so the page
          // must say that instead of offering a sign-off the record will refuse.
          // Security finding 6: a decision or a note recorded after the review was requested moves the record's snapshot, and the store
          // then refuses a sign-off with "the period changed since review was requested". The page said "Ready for review" over it and
          // offered Sign off, so the person walked into a refusal. The page now says what happened and stops offering that step.
          const e = cur.event;
          const changedSinceReview = cur.state === 'ready_for_review' && e && String(e.snapshotHash ?? '') !== String(snapshotHash({ run, decisions: decided }));
          const stateText = {
            draft: blockers.length ? 'Not ready for review yet.' : 'Ready to send for review.',
            ready_for_review: changedSinceReview ? 'Changed after review was requested.' : 'Ready for review.',
            signed_off: 'Signed off.',
            changes_requested: 'Changes requested.',
            invalidated: 'The sign-off no longer covers this record: the findings or the decisions changed after it was signed.',
          }[cur.state] ?? 'Not ready for review yet.';
          const detail = e ? `<p class="muted">${esc(String(e.action ?? '').replace(/_/g, ' '))} · ${esc(nameFor(session, e.reviewedBy ?? e.preparedBy ?? ''))} · ${esc(plainTime(e.at))}${e.note ? ' · ' + esc(String(e.note).slice(0, 300)) : ''}</p>` : '';
          // Bundle blocker: the requirement sentence was printed as if it were the cause, so a held file read "No file in this period
          // is held (unreliable or unverified)." above a next step saying one was held. The requirement is labelled as what is needed,
          // and what is wrong now comes from the record's own cause. A line written before the cause existed falls back to the next step.
          const stands = blockers.length ? `<p class="muted">What stands in the way:</p><ul>${blockers.map((b) => `<li>Needed: ${esc(b.text)}${b.count ? ' <span class="muted">(' + esc(String(b.count)) + ')</span>' : ''}${b.cause ? `<br>What is wrong: ${esc(b.cause)}` : (BLOCKER_HELP[b.id] ? `<br>What to do: ${esc(BLOCKER_HELP[b.id])}` : '')}</li>`).join('')}</ul>` : '';
          const allowedAll = { draft: ['request_review'], ready_for_review: ['sign_off', 'request_changes'], changes_requested: ['reopen'], invalidated: ['reopen'] }[cur.state] ?? [];
          const allowed = changedSinceReview ? allowedAll.filter((a) => a !== 'sign_off') : allowedAll;
          const label = { request_review: 'Send for review', sign_off: 'Sign off', request_changes: 'Request changes', reopen: 'Reopen' };
          const need = { request_review: 'edit', sign_off: 'approve', request_changes: 'edit', reopen: 'edit' };
          const usable = allowed.filter((a) => mayOn(session, need[a], clientId));
          const form = usable.length ? `<form method="post" action="/admin/clients/${encodeURIComponent(clientId)}/signoff"><input type="hidden" name="csrf" value="${esc(csrfFor(session))}"><label for="signoff-action">Next step</label><select id="signoff-action" name="action">${usable.map((a) => `<option value="${a}">${esc(label[a])}</option>`).join('')}</select><label for="signoff-note">Note (needed to request changes)</label><textarea id="signoff-note" name="note" rows="2"></textarea><button type="submit">Record this</button></form>` : '<p class="muted">Your role cannot take the next sign-off step for this client.</p>';
          const changedNote = changedSinceReview ? '<p class="muted">A decision or a note was recorded on this period after the review was requested, so the sign-off recorded then no longer covers it. Send it for review again once the record is where it should be.</p>' : '';
          const warn = Array.isArray(e?.warnings) && e.warnings.includes('same_person_label') ? '<p class="muted">The same person prepared and signed this period. That is recorded, not blocked.</p>' : '';
          return `<h2>Sign-off</h2><p><strong>${esc(stateText)}</strong></p>${detail}${changedNote}${stands}${warn}${form}`;
        })();
        // The confirmation surface: a settlement carried by more than one file is held, and only a person can say those files are all of
        // it. The page shows which settlement, which files, what the split is and what confirming unlocks; the confirmation is recorded
        // through the store, and the figures the page then shows come from the engine running again over the same files with it applied.
        const confirmBlock = (() => {
          if (!confirmations || typeof confirmations.list !== 'function' || typeof rerun !== 'function' || !mayOn(session, 'approve', clientId)) return '';
          const recs = (found.report?.health?.files ?? []).flatMap((f) => f.reconcile ?? []);
          const byId = new Map();
          for (const r of recs) if (r?.settlementId && (r.status === 'split_unverified' || r.status === 'split_confirmed')) byId.set(String(r.settlementId), r);
          if (!byId.size) return '';
          const list = Array.isArray(confirmations.list(session.orgId, clientId)) ? confirmations.list(session.orgId, clientId) : [];
          const inputs = Array.isArray(found.inputs) ? found.inputs : (Array.isArray(found.report?.inputs) ? found.report.inputs : []);
          const blocks = [...byId.entries()].map(([sid, r]) => {
            const idx = String(r.splitAcrossFiles ?? '').split(/[^0-9]+/).filter(Boolean).map((n) => Number(n) - 1).filter((n) => n >= 0 && n < inputs.length);
            const files = (idx.length ? idx : inputs.map((_, i) => i)).map((i) => `<li>${esc(String(inputs[i]?.fileName ?? 'file ' + (i + 1)))} <span class="muted">SHA-256 ${esc(String(inputs[i]?.sha256 ?? '').slice(0, 12))}...</span></li>`).join('');
            const live = confirmationState(list, sid);
            const splitFacts = tableWrap('What the split is', `<thead><tr><th>What</th><th>Value</th></tr></thead><tbody><tr><td>Files that carry this settlement</td><td>${esc(String(r.splitAcrossFiles ?? 'more than one'))}</td></tr><tr><td>The files' lines together</td><td>${esc(String(r.combinedTotal ?? ''))}</td></tr><tr><td>The total the files state</td><td>${esc(String(r.statedTotal ?? ''))}</td></tr></tbody>`);
            // The split table shows two equal totals (68.94 and 68.94), so a person reads "they agree, why am I being asked?". The
            // reason is that agreeing totals are not proof the files are the complete parts of one settlement, and only a person can say so.
            const whyHeld = '<p class="muted">Agreeing totals are not proof that the files are complete parts of one settlement: a settlement can be split across files, and the parts can add up to its total while a part is still missing. That is why a person has to say these files are all of it.</p>';
            const unlocked = '<p class="muted">Confirming says these files are all of this settlement. It confirms no figure: the tool then checks these files against the settlement total, and what it finds is what this page shows. Withdrawing puts the figures back on hold.</p>';
            const form = live
              ? `<p class="muted">Confirmed by ${esc(live.by?.displayName ?? '')} on ${esc(plainTime(live.at))}: ${esc(live.reason ?? '')}</p>` +
                `<form method="post" action="/admin/clients/${encodeURIComponent(clientId)}/confirm"><input type="hidden" name="csrf" value="${esc(csrfFor(session))}"><input type="hidden" name="settlementId" value="${esc(sid)}"><input type="hidden" name="action" value="withdraw"><label for="withdraw-reason">Why you are withdrawing it</label><textarea id="withdraw-reason" name="reason" rows="2" required></textarea><button type="submit">Withdraw this confirmation</button></form>`
              : `<form method="post" action="/admin/clients/${encodeURIComponent(clientId)}/confirm"><input type="hidden" name="csrf" value="${esc(csrfFor(session))}"><input type="hidden" name="settlementId" value="${esc(sid)}"><input type="hidden" name="action" value="confirm"><label for="confirm-reason">Why these files are the whole settlement</label><textarea id="confirm-reason" name="reason" rows="2" required></textarea><button type="submit">Confirm these files are the whole settlement</button></form>`;
            return `<h3>Settlement ${esc(sid)}</h3><p>The files this check read for it:</p><ul>${files}</ul>` + splitFacts + whyHeld + unlocked + form;
          }).join('');
          return `<h2>Confirm the file set for a settlement</h2>` + blocks;
        })();
        // The overlap decision surface: two uploaded files that may repeat each other are held, and only a person can say whether they are one
        // settlement checked together or different files of which one is checked. The page shows the evidence the engine found (the key that
        // matched, how many lines it matched, what differed and in how many rows, and both settlement ids when they differ), because a decision
        // taken without the numbers in front of it is a guess with a name on it. The act is recorded through the store and the check runs again
        // over the same files with it applied.
        const overlapBlock = (() => {
          if (!overlaps || typeof overlaps.list !== 'function' || typeof rerun !== 'function' || !mayOn(session, 'approve', clientId)) return '';
          const held = Array.isArray(found.report?.health?.overlaps) ? found.report.health.overlaps : [];
          const list = Array.isArray(overlaps.list(session.orgId, clientId)) ? overlaps.list(session.orgId, clientId) : [];
          // A pair that has been decided is shown too: the act is withdrawable, so the page has to keep it in front of the person who made it,
          // with the evidence they saw and the name and time on it, even though the pair is no longer held.
          const decided = list.filter((e) => e && e.choice !== 'withdraw' && overlapState(list, e.files)).map((e) => ({ files: [Number(e.files[0]) + 1, Number(e.files[1]) + 1], key: e.evidence?.key, keyShared: e.evidence?.shared, keyOf: e.evidence?.of, differing: e.evidence?.differing, settlementIds: e.evidence?.settlementIds ?? [], decided: true }));
          const seen = new Set(held.map((p) => (Array.isArray(p.files) ? p.files.join(',') : '')));
          const pairs = [...held, ...decided.filter((d) => !seen.has(d.files.join(',')))];
          if (!pairs.length) return '';
          const inputs = Array.isArray(found.inputs) ? found.inputs : (Array.isArray(found.report?.inputs) ? found.report.inputs : []);
          const nameOf = (i) => String(inputs[i - 1]?.fileName ?? 'file ' + i);
          const blocks = pairs.map((p) => {
            const f = Array.isArray(p.files) ? p.files.map(Number) : [];
            const pair = f.join(',');
            const live = overlapState(list, [f[0] - 1, f[1] - 1]) ?? overlapState(list, f);
            const key = String(p.key ?? 'order id, amount and day');
            const shared = Number(p.keyShared ?? p.shared ?? 0), of = Number(p.keyOf ?? p.of ?? 0);
            const perKey = (Array.isArray(p.perKey) ? p.perKey : []).map((k) => `<tr><td>${esc(String(k.key ?? ''))}</td><td>${esc(String(k.shared ?? 0))} of ${esc(String(k.of ?? 0))}</td></tr>`).join('');
            const differ = (Array.isArray(p.differing) ? p.differing : []).map((d) => `<tr><td>${esc(String(d.label ?? ''))}</td><td>${esc(String(d.rows ?? 0))} ${Number(d.rows) === 1 ? 'row' : 'rows'}</td></tr>`).join('');
            const ids = Array.isArray(p.settlementIds) ? p.settlementIds : [];
            const idA = Array.isArray(ids[0]) ? ids[0] : [], idB = Array.isArray(ids[1]) ? ids[1] : [];
            const idLine = idA.length && idB.length && !(idA.length === 1 && idB.length === 1 && idA[0] === idB[0])
              ? `<p>File ${esc(String(f[0]))} states settlement ${esc(idA.join(', '))} and file ${esc(String(f[1]))} states settlement ${esc(idB.join(', '))}. The tool cannot tell a second settlement from a copy whose settlement id was edited.</p>` : '';
            const facts = tableWrap('The evidence for these two files', `<thead><tr><th>What</th><th>Value</th></tr></thead><tbody><tr><td>Files</td><td>${esc(nameOf(f[0]))} and ${esc(nameOf(f[1]))}</td></tr><tr><td>Strongest match</td><td>${esc(key)}: ${esc(String(shared))} of ${esc(String(of))} lines</td></tr>${perKey}</tbody>`) +
              (differ ? tableWrap('On the lines that match, these columns differ', `<thead><tr><th>Column</th><th>Rows that differ</th></tr></thead><tbody>${differ}</tbody>`) : '');
            const why = '<p class="muted">The tool cannot tell a copy from a legitimate repeat of the same figures. Nothing from these files is counted until someone records which one it is.</p>';
            // The evidence the person is looking at, and the hashes of these two files, travel with the form. The decision is recorded against the
            // bytes it was made about, and a page that has gone stale is refused in plain words instead of recording a decision about files nobody saw.
            const shown = JSON.stringify({ key: String(p.key ?? ''), shared: Number(p.keyShared ?? p.shared ?? 0), of: Number(p.keyOf ?? p.of ?? 0) });
            const sha = JSON.stringify([String(inputs[f[0] - 1]?.sha256 ?? ''), String(inputs[f[1] - 1]?.sha256 ?? '')]);
            const carried = `<input type="hidden" name="evidence" value="${esc(shown)}"><input type="hidden" name="filesSha" value="${esc(sha)}">`;
            const capNote = (id) => `<p class="muted" id="${esc(id)}">Up to ${esc(String(OVERLAP_REASON_CAP))} characters.</p>`;
            const form = live
              ? `<p class="muted">Recorded by ${esc(live.by?.displayName ?? '')} on ${esc(plainTime(live.at))}: ${esc(live.choice === 'one_settlement' ? 'one settlement, checked together' : 'different files, and only file ' + String((Number(live.keep) + 1)) + ' is checked')}. ${esc(live.reason ?? '')}</p>` +
                `<form method="post" action="/admin/clients/${encodeURIComponent(clientId)}/overlap"><input type="hidden" name="csrf" value="${esc(csrfFor(session))}"><input type="hidden" name="pair" value="${esc(pair)}"><input type="hidden" name="choice" value="withdraw">${carried}<label for="ov-withdraw-${esc(pair)}">Why you are withdrawing it</label>${capNote('ov-withdraw-hint-' + pair)}<textarea id="ov-withdraw-${esc(pair)}" name="reason" rows="2" maxlength="${esc(String(OVERLAP_REASON_CAP))}" aria-describedby="ov-withdraw-hint-${esc(pair)}" required></textarea><button type="submit">Withdraw this decision</button></form>`
              : `<form method="post" action="/admin/clients/${encodeURIComponent(clientId)}/overlap"><input type="hidden" name="csrf" value="${esc(csrfFor(session))}"><input type="hidden" name="pair" value="${esc(pair)}">${carried}` +
                `<fieldset><legend>What are these two files?</legend>` +
                `<label><input type="radio" name="choice" value="one_settlement" required> One settlement, checked together</label>` +
                `<label><input type="radio" name="choice" value="different_files"> Different files, and only one of them is checked</label>` +
                `<label for="ov-keep-${esc(pair)}">Which file is checked, when they are different files</label><select id="ov-keep-${esc(pair)}" name="keep"><option value="">not chosen</option><option value="${esc(String(f[0] - 1))}">${esc(nameOf(f[0]))}</option><option value="${esc(String(f[1] - 1))}">${esc(nameOf(f[1]))}</option></select></fieldset>` +
                `<label for="ov-reason-${esc(pair)}">Why (what you checked and why)</label>${capNote('ov-reason-hint-' + pair)}<textarea id="ov-reason-${esc(pair)}" name="reason" rows="2" maxlength="${esc(String(OVERLAP_REASON_CAP))}" aria-describedby="ov-reason-hint-${esc(pair)}" required></textarea><button type="submit">Record this decision</button></form>`;
            return `<h3>Files ${esc(String(f[0]))} and ${esc(String(f[1]))} may be the same settlement</h3>` + idLine + facts + why + form;
          }).join('');
          return `<h2>Decide what a repeated pair of files is</h2>` + blocks;
        })();
        const confirmNow = query.get('confirm');
        const overlapNow = query.get('overlap');
        const signed = query.get('signed');
        // The evidence pack is the run's own zip, written beside the record. The page names its hash so the download can be checked
        // against what the record holds; when there is none, the page says why instead of leaving a gap.
        const ev = found.evidence && evidence && evidence.get && mayOn(session, 'export', clientId) ? `<h2>The evidence pack</h2><p class="muted">One zip: the report, the findings, the next steps, and the original lines behind each finding, built from these files when the check ran.</p><p><a href="/admin/clients/${encodeURIComponent(clientId)}/evidence/${encodeURIComponent(String(found.runId))}">Download the evidence pack</a></p><p class="muted">${esc(found.evidence.bytes)} bytes · SHA-256 <span style="word-break:break-all">${esc(found.evidence.sha256)}</span></p>` : (found.evidenceNote ? `<h2>The evidence pack</h2><div class="error" role="alert">${esc(found.evidenceNote)}</div>` : '');
        return page('Client', `<h1>${esc(c.body?.name ?? clientId)}</h1>` + (overlapNow ? `<div class="ok" role="status">Decision recorded: ${esc(overlapNow === 'one_settlement' ? 'one settlement, checked together' : overlapNow === 'different_files' ? 'different files, and only one of them is checked' : 'the decision was withdrawn')}. The check was run again over the same files with it applied, and the figures below are what the engine returned.</div>` : '') + (confirmNow === 'confirm' ? `<div class="ok" role="status">Confirmation recorded. The check was run again over the same files with it applied, and the figures below are what the engine returned.</div>` : confirmNow === 'withdraw' ? `<div class="ok" role="status">Withdrawal recorded. The check was run again over the same files without that confirmation, and the figures below are what the engine returned: the ones it held before.</div>` : '') + (signed ? `<div class="ok" role="status">Sign-off recorded: ${esc(String(signed).replace(/_/g, ' '))}. It is in this client's record.</div>` : '') + (checked !== null ? `<div class="ok" role="status">Check finished: ${plural(Number(checked) || 0, 'finding', 'findings')} from ${plural(Number(query.get('files')) || 0, 'file', 'files')}. The report and the findings are in this client's record.</div>` : '') + (imported ? `<div class="ok" role="status">Report added: ${esc(imported)} ${Number(imported) === 1 ? 'finding' : 'findings'}. It was read on this computer and is in this client's record.</div>` : '') + `${recorded}<p class="muted">Period ${esc(found.periodId)} · ${plural(findings.length, 'finding', 'findings')}</p><p class="muted">Technical details: client ${esc(clientId)} · run ${esc(found.runId)} · rule pack ${esc(found.ruleVersion)}</p>` +
          totalsHtml(found.report) +
          tableWrap('Findings', `<thead><tr><th>Finding</th><th>Rule</th><th>State</th><th>Amount</th><th>Decision</th></tr></thead><tbody>${rows || '<tr><td colspan="5" class="muted">This check found nothing to decide.</td></tr>'}</tbody>`) +
          (decided.length ? `<h2>Decisions recorded</h2>` + tableWrap('Decisions recorded', `<thead><tr><th>Finding</th><th>Decision</th><th>Reason</th><th>Decided by</th><th>When</th></tr></thead><tbody>${decidedRows}</tbody>`) : '') +
          confirmBlock + overlapBlock +
          decideBlock +
          signBlock +
          ev +
          checkBlock(true) +
          importBlock +
          (invoices ? `<h2>E-invoices</h2><p class="muted">A Spanish FacturaE file can be read, checked for its structure and its own arithmetic, and tracked.</p><p><a href="/admin/clients/${encodeURIComponent(clientId)}/invoices">E-invoices for this client</a></p>` : '') +
          (mayOn(session, 'view', clientId) ? `<h2>This client's report</h2><p class="muted">The page you can read, print or save and hand to the client: what was checked, what was not, every finding with the figure the check recorded, and the decisions with who recorded them.</p><p><a href="/admin/clients/${encodeURIComponent(clientId)}/report">Read this client's report</a></p>` : '') +
          (mayOn(session, 'export', clientId) ? `<h2>Take a copy</h2><p class="muted">This downloads this client's record as a file: the findings, the decisions and who made them.</p><p><a href="/api/clients/${encodeURIComponent(clientId)}/export">Download this client's record</a></p>` : '') +
          `<p><a href="/admin/clients">Back to clients</a></p>`, { session });
      }
      if (clean === '/admin/users/new') {
        const roles = await call('GET', '/api/org/roles', cookieHeader);
        if (roles.status !== 200) return denied('admin-page-' + roles.status, session);
        const ids = (roles.body?.roles ?? []).filter((r) => r.id !== 'super_admin').map((r) => ({ value: r.id, label: roleLabel(r) }));
        // One way in: an invitation. "Add directly" created a person with no password and no way to get one, so nobody could ever
        // sign in as them. The role list starts on nothing, because the first option used to be an administrator.
        const fields = [{ name: 'displayId', label: 'Sign-in name', required: true },
          { name: 'roleId', label: 'Role', type: 'select', options: [{ value: '', label: 'Choose a role' }, ...ids] },
          { name: 'scopeId', label: 'Client code (leave empty for the whole organization)' }];
        return page('Add a person', `<h1>Add a person</h1><p class="muted">They set their own password through the invitation link you are given here. No password is ever chosen for them.</p>` +
          form(session, '/admin/invites', fields, 'Create invitation'), { session });
      }
      // Someone without organization scope has no organization page: send them to their clients rather than to "Not found".
      if (clean === '/admin' && registry && !may(session, 'view')) return { status: 303, headers: { Location: '/admin/clients' }, body: '' };
      if (clean === '/admin/password') {
        // UX round 6 M7: the bootstrap tells the owner to change the one-time password and there was nowhere to do it.
        return page('Change password', `<h1>Change password</h1><p class="muted">Changing your password signs out every session of your account, including this one.</p>` +
          form(session, '/admin/password', [{ name: 'currentPassword', label: 'Current password', type: 'password', required: true }, { name: 'newPassword', label: 'New password (at least 12 characters)', type: 'password', required: true }], 'Change password'), { session });
      }
      // What is mine to do now: every finding still waiting for a decision, across the clients this person can see, and the decisions
      // they recorded most recently. Nothing here is assigned to anyone (the record does not assign findings), and nothing is summed.
      if (clean === '/admin/work') {
        const listed = await call('GET', '/api/clients', cookieHeader);
        if (listed.status === 429) return limited(listed.body?.retryAfterMs);
        if (listed.status !== 200) return denied('admin-page-' + listed.status, session);
        const visible = (listed.body?.clients ?? []).filter((c) => mayOn(session, 'view', c.id));
        // The sign-off half: for each client with a check, the state the record is in and the checklist items that stand in the way.
        // Read straight from the same functions the client page uses, so this view cannot disagree with the page it sends you to.
        const signoffFor = (id) => {
          if (typeof signoffs !== 'function') return null;
          const rec = data(session.orgId, id);
          if (!rec || !rec.report) return null;
          const decidedHere = Array.isArray(decisions(session.orgId, id)) ? decisions(session.orgId, id) : [];
          const run = { runId: String(rec.runId), ruleVersion: String(rec.ruleVersion), report: rec.report };
          const list = Array.isArray(signoffs(session.orgId, id)) ? signoffs(session.orgId, id) : [];
          const cur = signoffState(list, { periodId: String(rec.periodId), run, decisions: decidedHere });
          const blockers = checklistOf({ run, decisions: decidedHere }).filter((c) => c.blocker && !c.ok).map((b) => ({ id: b.id, count: b.count ?? 0, text: b.text }));
          return { state: cur.state, blockers };
        };
        const wl = buildWorkList({ clients: visible, dataFor: (id) => data(session.orgId, id), decisionsFor: (id) => decisions(session.orgId, id), keyOf: findingKey, signoffFor, userKey: session.userKey });
        const head = wl.openTotal
          ? `<p><strong>${esc(String(wl.openTotal))} ${wl.openTotal === 1 ? 'finding is' : 'findings are'} waiting for a decision</strong> in the ${esc(String(visible.length))} ${visible.length === 1 ? 'client' : 'clients'} you can see.</p>`
          : `<p><strong>Nothing is waiting for a decision</strong> in the clients you can see.</p>`;
        const blockedLine = wl.blockedClients
          ? `<p><strong>${wl.blockedClients === 1 ? 'One client cannot be signed off yet' : wl.blockedClients + ' clients cannot be signed off yet'}</strong>: the record still lists something that stands in the way.</p>`
          : '';
        const stateWord = { draft: 'Not ready for review yet', ready_for_review: 'Ready for review', signed_off: 'Signed off', changes_requested: 'Changes requested', invalidated: 'Signed off earlier, changed since' };
        const nextStep = (r) => {
          if (!r.signoff) return 'Run a check on this client.';
          if (r.signoff.blockers.length) return 'Clear what stands in the way, then send it for review.';
          return { draft: 'Send it for review.', ready_for_review: 'Sign off or request changes.', signed_off: 'Nothing to do on this client.', changes_requested: 'Fix what was asked for and send it back for review.', invalidated: 'Send it for review again.' }[r.signoff.state] ?? 'Send it for review.';
        };
        const clientRows = wl.rows.filter((r) => r.check).map((r) => `<tr><td><a href="/admin/clients/${encodeURIComponent(r.id)}">${esc(r.name)}</a></td><td>${r.openCount ? esc(plural(r.openCount, 'finding', 'findings')) + ' waiting' : '<span class="muted">Nothing waiting</span>'}</td>` +
          `<td>${esc(stateWord[r.signoff?.state] ?? 'Not ready for review yet')}${r.signoff?.blockers.length ? ' <span class="muted">(' + esc(String(r.signoff.blockers.length)) + ' in the way)</span>' : ''}${(r.signoff?.blockers ?? []).map((b) => `<br><span class="muted">${esc(b.text)}${b.count ? ' (' + esc(String(b.count)) + ')' : ''}</span>`).join('')}</td><td>${esc(nextStep(r))}</td></tr>`).join('');
        const openRows = wl.rows.flatMap((r) => r.open.map((f) => `<tr><td><a href="/admin/clients/${encodeURIComponent(r.id)}">${esc(r.name)}</a></td><td>${esc(f.title || plainRule(f.rule))}</td><td>${esc(plainRule(f.rule))}</td><td>${esc(plainState(f.state))}</td><td>${amountCell(f)}</td></tr>`)).join('');
        const noCheck = wl.rows.filter((r) => !r.check).map((r) => `<li><a href="/admin/clients/${encodeURIComponent(r.id)}">${esc(r.name)}</a> has no check yet</li>`).join('');
        const mineRows = wl.mine.map((m) => `<tr><td>${esc(m.clientName)}</td><td>${esc(plainAction(m.action))}</td><td>${m.at ? esc(plainTime(m.at)) : ''}</td><td>${esc(m.reason)}</td></tr>`).join('');
        return page('My work', `<h1>My work</h1>${head}${blockedLine}` +
          (clientRows ? tableWrap('By client', `<thead><tr><th>Client</th><th>Waiting for a decision</th><th>Sign-off</th><th>What is next</th></tr></thead><tbody>${clientRows}</tbody>`) : '') +
          (openRows ? tableWrap('Waiting for a decision', `<thead><tr><th>Client</th><th>Finding</th><th>Rule</th><th>State</th><th>Amount</th></tr></thead><tbody>${openRows}</tbody>`) : '') +
          (noCheck ? `<h2>Clients with no check yet</h2><ul>${noCheck}</ul>` : '') +
          `<h2>What you did recently</h2>` + (mineRows ? tableWrap('What you did recently', `<thead><tr><th>Client</th><th>Decision</th><th>When</th><th>Reason</th></tr></thead><tbody>${mineRows}</tbody>`) : '<p class="muted">You have not recorded a decision yet.</p>') +
          `<p class="muted">Nothing here is assigned to you: the record does not assign findings to people, so this is every finding waiting in the clients you can see. Amounts are shown as the check recorded them and are never added together here.</p>`, { session });
      }
      // Where the time goes: the Process Lens, read from the record the office already holds. The lens is unchanged; the bridge
      // decides which record events are steps of a client case. What the record cannot say (no "we asked the client" event, a
      // deferral, a sign-off) is said on the page in words instead of being counted as a step.
      if (clean === '/admin/process') {
        const listed = await call('GET', '/api/clients', cookieHeader);
        if (listed.status === 429) return limited(listed.body?.retryAfterMs);
        if (listed.status !== 200) return denied('admin-page-' + listed.status, session);
        const visible = (listed.body?.clients ?? []).filter((c) => mayOn(session, 'view', c.id));
        const records = visible.map((c) => {
          const rec = data(session.orgId, c.id);
          return { clientId: String(c.id), periodId: rec?.periodId ?? '', report: rec?.report ?? null, decisions: Array.isArray(decisions(session.orgId, c.id)) ? decisions(session.orgId, c.id) : [], signoffs: typeof signoffs === 'function' && Array.isArray(signoffs(session.orgId, c.id)) ? signoffs(session.orgId, c.id) : [] };
        });
        const bridged = lensEventsFromRecord({ records });
        const lens = buildProcessLens({ events: bridged.events, generatedAt: new Date(now()).toISOString() });
        const stageRows = lens.stages.map((s) => `<tr><td>${esc(s.label)}</td><td>${esc(String(s.cases))}</td></tr>`).join('');
        const oc = lens.waits.onClient;
        const waitLine = oc.minMet
          ? `<p><strong>The average wait on the client is ${esc(String(oc.medianDays))} days</strong>, over ${esc(plural(oc.n, 'case', 'cases'))} that finished a wait.</p>`
          : `<p><strong>No average wait is shown.</strong> ${oc.n ? esc(plural(oc.n, 'case has', 'cases have')) + ' finished a wait, and an average needs at least ' + esc(String(lens.minCases)) + '.' : esc(bridged.asks.why)}</p>`;
        const unreadRows = bridged.unread.map((u) => `<tr><td>${esc(u.what)}</td><td>${esc(String(u.count))}</td><td>${esc(u.why)}</td></tr>`).join('');
        const notes = [...lens.limits, ...lens.couldNotCompute].map((t) => `<li>${esc(t)}</li>`).join('');
        return page('Where the time goes', `<h1>Where the time goes</h1>` +
          `<p class="muted">Every case here is one item in one client's period, read from this office's own record: a case is decided when someone records a decision on it. Nothing on this page is money, and nothing is counted twice.</p>` +
          `<p><strong>${esc(plural(lens.rows, 'case', 'cases'))}</strong> in the ${esc(plural(visible.length, 'client', 'clients'))} you can see${lens.openWaits ? ', and ' + esc(plural(lens.openWaits, 'case is', 'cases are')) + ' still waiting on the client' : ''}.</p>` +
          waitLine +
          tableWrap('Stages', `<thead><tr><th>Stage</th><th>Cases</th></tr></thead><tbody>${stageRows}</tbody>`) +
          (unreadRows ? `<h2>What this page could not read from the record</h2><p class="muted">These are in the record and are not steps of a client case, so they are counted here rather than dropped.</p>` + tableWrap('What this page could not read from the record', `<thead><tr><th>What</th><th>How many</th><th>Why it is not a step</th></tr></thead><tbody>${unreadRows}</tbody>`) : '') +
          (notes ? `<h2>What could not be computed</h2><ul>${notes}</ul>` : '') +
          `<p class="muted">Built from the record at ${esc(plainTime(lens.generatedAt))}. The process rules are the engine's own and this page does not change them.</p>`, { session });
      }
      const api = API_FOR[clean];
      if (!api) return notFound(session);
      const r = await call('GET', api, cookieHeader);
      if (r.status === 429) return limited(r.body?.retryAfterMs);
      if (r.status !== 200) return denied('admin-page-' + r.status, session);
      const d = r.body ?? {};
      if (clean === '/admin') {
        const count = d.clients?.length ?? 0;
        // Round 7 M2: the start sentence asked a person to add a client their role cannot add. It follows the role now, the same way the
        // Clients page already does.
        const plural = (n) => n === 1 ? '1 client' : n + ' clients';
        const start = count === 0
          ? (may(session, 'manage') ? '<p><a href="/admin/clients">Add your first client to see what the check finds and decide what to do about it.</a></p>' : '<p>No client has been added yet. Ask an owner to add your first client.</p>')
          : `<p><a href="/admin/clients">Open your clients</a> · ${esc(plural(count))}</p>`;
        // A person reading their own page is named, not shown the key the server uses for them.
        let mine = [];
        try { mine = (registry.orgFor(session).grants ?? []).filter((g) => g.userId === session.userKey); } catch { mine = []; }
        const myRoles = mine.map((g) => plainRole(g.roleId) + (g.scope?.level === 'org' ? ' over the whole organization' : ' on ' + String(g.scope?.id ?? '')));
        // Round 7 M2: the page told an Accountant to "add your first client" and the Clients page then said her role cannot add one.
        // Round 7 L7: it also repeated the organization name that the heading already carries.
        const overviewBlock = await overviewHtml(session, cookieHeader, plural);
        return page('Organization', `<h1>${esc(d.name)}</h1><p class="muted">You are ${esc(nameFor(session, session.userKey))}${myRoles.length ? ' · ' + esc(myRoles.join(', ')) : ''}</p>${start}${overviewBlock}`, { session });
      }
      if (clean === '/admin/users') {
        const people = (d.users ?? []).map((u) => ({ value: u.userKey, label: u.name }));
        // Round 3 UX 14: a banner was driven by the address alone, so /admin/users?added=anything claimed a save that never happened.
        // It is shown only when the record actually holds what the address says was saved.
        const granted = query.get('granted');
        const banner = (added && (d.users ?? []).some((u) => u.name === added || u.userKey === added) ? `<div class="ok" role="status">Saved: ${esc(added)}.</div>` : '')
          + (granted ? `<div class="ok" role="status">Role given: ${esc(roleLabel(granted))}. The table below shows who holds what now.</div>` : '');
        const canInvite = may(session, 'assign');
        // UX round 6 H3: the dropdowns were a hard-coded list of the six built-in roles, so a role this organization created could be
        // made and then never given to anyone.
        const rolesAnswer = await call('GET', '/api/org/roles', cookieHeader);
        const roleChoices = rolesAnswer.status === 200 ? (rolesAnswer.body?.roles ?? []).filter((r) => r.id !== 'super_admin').map((r) => ({ value: r.id, label: roleLabel(r) })) : [];
        const chosenRoles = roleChoices.length ? roleChoices : ['viewer'].map((id) => ({ value: id, label: roleLabel(id) }));
        // Round 3 UX 6: an invitation handed out from this page could not be seen again, so an admin had no way to tell who was
        // still waiting or to take back one they had addressed to the wrong person. The token is never shown here: the server keeps
        // only its hash, and the list carries a short id that is enough to revoke.
        const invAnswer = canInvite ? await call('GET', '/api/org/invites', cookieHeader) : { status: 200, body: { invitations: [] } };
        const waiting = invAnswer.status === 200 ? (invAnswer.body?.invitations ?? []) : [];
        const waitingRows = waiting.length
          ? waiting.map((v) => `<tr><td>${esc(v.displayId)}</td><td>${esc(v.roleId ? roleLabel(v.roleId) : 'a role they already hold')}${v.scope?.level === 'client' ? ' on ' + esc(String(v.scope.id)) : ''}</td><td>${esc(plainTime(new Date(Number(v.expiresAt)).toISOString()))}</td>` +
            `<td><form method="post" action="/admin/invites/revoke"><input type="hidden" name="csrf" value="${esc(csrfFor(session))}"><input type="hidden" name="id" value="${esc(String(v.id))}"><button type="submit" aria-label="Take back the invitation for ${esc(v.displayId)}">Take back</button></form></td></tr>`).join('')
          : '<tr><td colspan="4" class="muted">Nobody is waiting to join.</td></tr>';
        const waitingBlock = canInvite
          // Round 7 M7: the banner appeared on `?revoked=1` alone, so a made-up address said an invitation had been taken back while both
          // were still waiting. It now needs the id of an invitation the record no longer holds.
          // Round 7 M7: an invitation id is the first 16 characters of a hash, so a value that cannot be one is not evidence that anything
          // was taken back. The banner needs a value that could be an id and is no longer in the list.
          ? (query.get('revoked') && /^[A-Za-z0-9_-]{16}$/.test(String(query.get('revoked'))) && !waiting.some((v) => String(v.id) === String(query.get('revoked'))) ? '<div class="ok" role="status">Taken back. That invitation no longer works.</div>' : '') +
            `<h2>Waiting to join</h2>` + tableWrap('Waiting to join', `<thead><tr><th>Sign-in name</th><th>Role</th><th>Expires</th><th>Invitation</th></tr></thead><tbody>${waitingRows}</tbody>`) +
            '<p class="muted">An invitation stops working when it expires or when you take it back. The link itself is not shown again here, so keep the one you were given.</p>'
          : '';
        const rows = (d.users ?? []).length
          ? (d.users ?? []).map((u) => `<tr><td>${esc(u.name)}</td><td>${esc((u.roles ?? []).map((r) => roleLabel(r.roleId) + (r.scope?.level === 'org' ? ' over the whole organization' : ' on ' + String(r.scope?.id ?? ''))).join(', ') || 'no role yet')}</td></tr>`).join('')
          : '<tr><td colspan="2" class="muted">Nobody yet. Add the first person.</td></tr>';
        // Only the forms this person can actually use are shown, and a person who cannot invite is told why rather than offered a
        // button that answers "not allowed".
        const inviteBlock = canInvite ? `<p><a class="act" href="/admin/users/new">Add a person</a></p>` : '<p class="muted">Your role can see people but not invite them. Ask an owner or an admin.</p>';
        const grantBlock = canInvite
          ? `<h2>Give someone a role</h2>` + form(session, '/admin/grants', [{ name: 'userKey', label: 'Person', type: 'select', options: people.length ? people : [{ value: '', label: 'Add a person first' }] },
            { name: 'roleId', label: 'Role', type: 'select', options: chosenRoles },
            { name: 'scopeId', label: 'Client code (leave empty for the whole organization)' }], 'Give role', {}, { prefix: 'grant-' })
          : '';
        return page('People', `<h1>People</h1>${banner}${inviteBlock}<h2>Everyone in this organization</h2>` + tableWrap('People', `<thead><tr><th>Name</th><th>Roles</th></tr></thead><tbody>${rows}</tbody>`) + waitingBlock + grantBlock, { session });
      }
      if (clean === '/admin/roles') {
        const roleRows = (d.roles ?? []).map((r) => `<tr><td>${esc(roleLabel(r))}${r.custom ? ' <span class="muted">(yours)</span>' : ''}</td><td>${esc(r.rank)}</td><td>${esc((r.actions ?? []).map(plainPower).join(', '))}</td></tr>`).join('');
        // A role is created here in words: what it may do, and how senior it is. The engine still decides what a creator may hand
        // out, and a refusal comes back with its cause.
        const canConfigure = may(session, 'configure');
        const createBlock = canConfigure
          ? `<h2>Create a role</h2>` + form(session, '/admin/roles', [
            { name: 'id', label: 'Short name (letters, digits, - or _)', required: true },
            { name: 'name', label: 'Name people will see', required: true },
            { name: 'rank', label: 'Rank (higher is more senior; must be below your own)', type: 'number', required: true },
            { name: 'actions', label: 'What this role may do', type: 'checkboxgroup', options: ['view', 'create', 'edit', 'delete', 'approve', 'export', 'import', 'manage', 'assign', 'configure'] },
          ], 'Create role', {}, { prefix: 'role-' }) + `<p class="muted">The admin pages ask for See the work, Record decisions, Change the work, Manage people and clients, Give roles and Create roles. Export is used by the link on a client's page. Approve and sign off, Delete and Import are recorded on a role for the API, and no page offers them yet.</p>`
          : '<p class="muted">Your role can see roles but not create them.</p>';
        const madeRole = query.get('created');
        return page('Roles', `<h1>Roles</h1>` + (madeRole ? `<div class="ok" role="status">Role created: ${esc(madeRole)}. It is in the table below.</div>` : '') + `<p class="muted">Rank decides who can change what: you can give a role only if its rank is below your own, and a higher rank can always do what a lower one can. The numbers are a ladder, not a score.</p>` + tableWrap('Roles', `<thead><tr><th>Role</th><th>Rank</th><th>Actions</th></tr></thead><tbody>${roleRows}</tbody>`) + createBlock, { session });
      }
      if (clean === '/admin/teams') {
        // UX round 6 M2: the client was a free-text code, so the owner had to remember and spell it, and a success said nothing.
        const clientAnswer = await call('GET', '/api/clients', cookieHeader);
        const clientList = clientAnswer.status === 200 ? (clientAnswer.body?.clients ?? []) : [];
        const givenId = query.get('given');
        const givenRow = givenId ? (d.teams ?? []).find((t) => (t.clients ?? []).includes(givenId)) : null;
        const givenBanner = givenId && givenRow ? `<div class="ok" role="status">Saved: ${esc(clientList.find((c) => c.id === givenId)?.name ?? givenId)} is in ${esc(givenRow.name ?? givenRow.id)}.</div>` : '';
        return page('Teams', `<h1>Teams</h1>` + givenBanner + (added && (d.teams ?? []).some((t) => t.id === added || t.name === added) ? `<div class="ok" role="status">Saved: ${esc(added)}.</div>` : '') +
        (may(session, 'manage') ? `<h2>Create a team</h2>` + form(session, '/admin/teams', [{ name: 'id', label: 'Short code', required: true }, { name: 'name', label: 'Team name', required: true }], 'Create team', {}, { prefix: 'team-' }) : '<p class="muted">Your role can see teams but not create them.</p>') +
        tableWrap('Teams', `<thead><tr><th>Team</th><th>Name</th><th>Clients</th><th>Give a client</th></tr></thead><tbody>` + ((d.teams ?? []).length ? '' : '<tr><td colspan="4" class="muted">No teams yet. A team groups clients so one grant can cover them.</td></tr>') + (d.teams ?? []).map((t) => `<tr><td>${esc(t.id)}</td><td>${esc(t.name)}</td><td>${esc((t.clients ?? []).map((id) => clientList.find((c) => c.id === id)?.name ?? id).join(', ') || 'none yet')}</td><td>` +
          (may(session, 'manage') ? `<form method="post" action="/admin/teams/${encodeURIComponent(t.id)}/clients"><input type="hidden" name="csrf" value="${esc(csrfFor(session))}"><label>Client <select name="clientId" required><option value="">Choose a client</option>${clientList.filter((c) => !(t.clients ?? []).includes(c.id)).map((c) => `<option value="${esc(c.id)}">${esc(c.name)} (${esc(c.id)})</option>`).join('')}</select></label> <button type="submit" aria-label="Give a client to ${esc(t.name ?? t.id)}">Give</button></form>` : '<span class="muted">Your role cannot change this.</span>') +
          '</td></tr>').join('') + '</tbody>'), { session });
      }
      if (clean === '/admin/clients') return page('Clients', `<h1>Clients</h1>` + (await overviewHtml(session, cookieHeader, (n) => n === 1 ? '1 client' : n + ' clients')) + (added && (d.clients ?? []).some((c) => c.id === added || c.name === added) ? `<div class="ok" role="status">Saved: ${esc(added)}.</div>` : '') +
        (may(session, 'manage') ? form(session, '/admin/clients', [{ name: 'id', label: 'Client code (letters, digits, - or _)', required: true }, { name: 'name', label: 'Client name', required: true }], 'Add client', {}, { prefix: 'client-' }) : '<p class="muted">Your role can see your clients but not add them.</p>') +
        tableWrap('Clients', `<thead><tr><th>Client code</th><th>Name</th><th>Check</th></tr></thead><tbody>` + ((d.clients ?? []).length ? '' : '<tr><td colspan="3" class="muted">No clients yet. A client is one seller whose invoices you audit.</td></tr>') + (d.clients ?? []).map((c) => `<tr><td>${esc(c.id)}</td><td>${esc(c.name)}</td><td><a href="/admin/clients/${encodeURIComponent(c.id)}">Open</a></td></tr>`).join('') + '</tbody>'), { session });
      // The numbers are the server's own record numbers. An organization sees only its own entries, so the numbers have gaps; the
      // page says why instead of leaving a reader to wonder whether entries were removed (UX round 3).
      if (clean === '/admin/audit') {
        // UX round 6 M1: the header reused the entry count as "the newest number", so it named a number no row showed, and the note
        // explained every gap as another organization's entry when server-level events (a throttle, a bounced page) also take numbers.
        const entriesShown = d.entries ?? [];
        const newestShown = entriesShown.reduce((m, e) => Math.max(m, Number(e.seq) || 0), 0);
        return page('Audit log', `<h1>Audit log</h1><p class="muted">${esc(entriesShown.length)} ${entriesShown.length === 1 ? 'entry' : 'entries'} for this organization, newest first.${entriesShown.length ? ' The newest is number ' + esc(newestShown) + '.' : ''} The numbers are the server's own record numbers, and you see only your own entries, so the numbers can skip: another organization's entry or a server-level event, such as a refused sign-in, may hold the number in between. Nothing is taken out of the log by hand, and it is checked for that every time the app starts. When it reaches its limit the oldest entries move to an archive file beside it, never deleted.</p>` +
        tableWrap('Audit log', `<thead><tr><th>#</th><th>When</th><th>What happened</th><th>What it was about</th><th>Who</th><th>Result</th></tr></thead><tbody>` +
          entriesShown.slice().reverse().map((e) => `<tr><td>${esc(e.seq)}</td><td>${esc(plainTime(e.at))}</td><td>${esc(plainEventFor(e))}</td><td>${esc(aboutFor(e, (k) => nameFor(session, k)))}</td><td>${esc(e.actor === 'server' ? 'The server' : e.actor === 'anonymous' ? 'Someone not signed in' : nameFor(session, e.actor))}</td><td>${esc(plainOutcomeFor(e))}</td></tr>`).join('') + '</tbody>'), { session });
      }
      return notFound(session);
    }

    if (method !== 'POST') return page('Not allowed', '<p>Not allowed.</p>', { status: 405, session });
    const expected = csrfFor(session);
    if (!same(body?.csrf, expected)) { audit.append({ event: 'csrf_refused', actor: session.userKey, action: null, target: clean, outcome: 'refused', detail: { rule: 'csrf' } }); return page('Refused', '<p>That form had expired. Nothing was changed. <a href="/admin">Back</a></p>', { status: 403, session }); }

    if (clean === '/admin/users') {
      const r = await call('POST', '/api/org/users', cookieHeader, { displayId: body.displayId, name: body.name, roleId: body.roleId, scope: body.scopeId ? { level: 'client', id: body.scopeId } : { level: 'org' } });
      if (r.status !== 201) return page('Add a person', `<h1>Add a person</h1><div class="error" role="alert">Not saved. ${esc(cause(r))} Nothing was changed.</div><p><a href="/admin/users">Back to people</a></p>`, { status: r.status, session });
      return { status: 303, headers: { Location: '/admin/users' }, body: '' };
    }
    if (clean === '/admin/invites') {
      if (!body?.roleId) return page('Add a person', `<h1>Add a person</h1><div class="error" role="alert">Choose a role for this person.</div>` +
        form(session, '/admin/invites', [{ name: 'displayId', label: 'Sign-in name', required: true }, { name: 'roleId', label: 'Role', type: 'select', options: [{ value: '', label: 'Choose a role' }, { value: 'viewer', label: 'Viewer' }, { value: 'accountant', label: 'Accountant' }, { value: 'reviewer', label: 'Reviewer' }, { value: 'finance_manager', label: 'Finance manager' }, { value: 'auditor', label: 'Auditor' }, { value: 'org_admin', label: 'Org admin' }] }, { name: 'scopeId', label: 'Client code (leave empty for the whole organization)' }], 'Create invitation', { displayId: body?.displayId, roleId: body?.roleId, scopeId: body?.scopeId }), { status: 400, session });
      const r = await call('POST', '/api/org/invites', cookieHeader, { displayId: body.displayId, roleId: body.roleId, scope: body.scopeId ? { level: 'client', id: body.scopeId } : { level: 'org' } });
      if (r.status !== 201) return page('Add a person', `<h1>Add a person</h1><div class="error" role="alert">Not created. ${esc(cause(r))} Nothing was changed.</div>` +
        form(session, '/admin/invites', [{ name: 'displayId', label: 'Sign-in name', required: true }, { name: 'roleId', label: 'Role', type: 'select', options: [{ value: '', label: 'Choose a role' }, ...['viewer', 'accountant', 'reviewer', 'finance_manager', 'auditor', 'org_admin'].map((id) => ({ value: id, label: roleLabel(id) }))] }, { name: 'scopeId', label: 'Client code (leave empty for the whole organization)' }], 'Create invitation', { displayId: body?.displayId, roleId: body?.roleId, scopeId: body?.scopeId }, { prefix: 'invite-' }) +
        '<p><a href="/admin/users">Back to people</a></p>', { status: r.status, session });
      // Shown once, here, to the person who created it. It is not in any log and not reachable again.
      // A token a person has to copy by hand is a token most people will not use: the link is the thing to send.
      // The link has to be one a person can send: a relative path is not, so the page builds it from the address it was reached on
      // and says so plainly when it cannot (UX round 3 item 4). The page also says who the invitation is for, in words.
      const token = String(r.body.token ?? '');
      const path = '/invite?token=' + encodeURIComponent(token);
      const link = origin ? origin + path : path;
      const forWhom = [r.body.displayId ? 'sign-in name ' + r.body.displayId : null, r.body.roleId ? 'role ' + plainRole(r.body.roleId) : null, r.body.scope?.level === 'client' ? 'client ' + r.body.scope.id : 'the whole organization'].filter(Boolean).join(' · ');
      return page('Invitation', `<h1>Invitation</h1><div class="ok">Give this link to the person once. It expires ${esc(plainTime(new Date(r.body.expiresAt).toISOString()))} and cannot be shown again.</div>` +
        (forWhom ? `<p>This invitation is for <strong>${esc(forWhom)}</strong>.</p>` : '') +
        `<p><a href="${esc(path)}">${esc(link)}</a></p>` +
        (origin ? '' : '<p class="muted">This page does not know the address you reached it on, so the link above is only the path. Add this server\'s address in front of it before sending.</p>') +
        `<p class="muted">This address only works on the computer the app is running on: the person you invite has to open the link there, or type the code below on that machine.</p>` +
        `<p class="muted">The code inside the link is <code>${esc(token)}</code>. The invitation page also accepts it typed in, if the link is hard to send.</p><p><a href="/admin/users">Back to people</a></p>`, { session, status: 201 });
    }
    if (clean === '/admin/roles') {
      const actions = ['view', 'create', 'edit', 'delete', 'approve', 'export', 'import', 'manage', 'assign', 'configure'].filter((a) => body['actions_' + a] === '1');
      const rank = body.rank === undefined || body.rank === '' ? undefined : Number(body.rank);
      const r = await call('POST', '/api/org/roles', cookieHeader, { id: body.id, name: body.name, actions, rank });
      if (r.status !== 201) return page('Create a role', `<h1>Create a role</h1><div class="error" role="alert">Not created. ${esc(cause(r))} Nothing was changed.</div>` +
        form(session, '/admin/roles', [{ name: 'id', label: 'Short name (letters, digits, - or _)', required: true }, { name: 'name', label: 'Name people will see', required: true }, { name: 'rank', label: 'Rank (higher is more senior; must be below your own)', type: 'number', required: true }, { name: 'actions', label: 'What this role may do', type: 'checkboxgroup', options: ['view', 'create', 'edit', 'delete', 'approve', 'export', 'import', 'manage', 'assign', 'configure'] }], 'Create role', { id: body?.id, name: body?.name, rank: body?.rank }, { prefix: 'role-' }) +
        '<p><a href="/admin/roles">Back to roles</a></p>', { status: r.status, session });
      return { status: 303, headers: { Location: '/admin/roles?created=' + encodeURIComponent(String(body.name ?? '').slice(0, 60)) }, body: '' };
    }
    if (clean === '/admin/teams') {
      const r = await call('POST', '/api/org/teams', cookieHeader, { id: body.id, name: body.name });
      if (r.status !== 201) return page('Create a team', `<h1>Create a team</h1><div class="error" role="alert">Not created. ${esc(r.body?.message ?? why(r.status))}</div>` +
        form(session, '/admin/teams', [{ name: 'id', label: 'Short code', required: true }, { name: 'name', label: 'Team name', required: true }], 'Create team', { id: body.id, name: body.name }) +
        '<p><a href="/admin/teams">Back to teams</a></p>', { status: r.status, session });
      return { status: 303, headers: { Location: '/admin/teams?added=' + encodeURIComponent(String(body.name ?? body.id ?? '').slice(0, 60)) }, body: '' };
    }
    if (clean === '/admin/clients') {
      const r = await call('POST', '/api/clients', cookieHeader, { id: body.id, name: body.name });
      if (r.status !== 201) return page('Add a client', `<h1>Add a client</h1><div class="error" role="alert">Not added. ${esc(r.body?.message ?? why(r.status))}</div>` +
        form(session, '/admin/clients', [{ name: 'id', label: 'Client code (letters, digits, - or _)', required: true }, { name: 'name', label: 'Client name', required: true }], 'Add client', { id: body.id, name: body.name }) +
        '<p><a href="/admin/clients">Back to clients</a></p>', { status: r.status, session });
      return { status: 303, headers: { Location: '/admin/clients?added=' + encodeURIComponent(String(body.name ?? body.id ?? '').slice(0, 60)) }, body: '' };
    }
    if (clean === '/admin/password') {
      const r = await call('POST', '/api/session/password', cookieHeader, { currentPassword: String(body?.currentPassword ?? ''), newPassword: String(body?.newPassword ?? '') });
      if (r.status !== 200) {
        const why = r.body?.rule === 'wrong-password' ? 'That is not your current password.'
          : r.body?.rule === 'password-too-short' ? 'A password needs at least 12 characters.'
            : r.body?.rule === 'password-unchanged' ? 'The new password is the same as the old one.' : cause(r);
        return page('Change password', `<h1>Change password</h1><div class="error" role="alert">Not changed. ${esc(why)}</div>` +
          form(session, '/admin/password', [{ name: 'currentPassword', label: 'Current password', type: 'password', required: true }, { name: 'newPassword', label: 'New password (at least 12 characters)', type: 'password', required: true }], 'Change password'), { status: r.status, session });
      }
      // Round 7 L3: this page kept the signed-in header and nav, although every session including this one is gone and every link in
      // that nav bounces to the sign-in page. It renders signed out, like the sign-out page.
      return page('Password changed', `<h1>Password changed</h1><div class="ok" role="status">Password changed. Every session of your account has been signed out, including this one: sign in again with the new password.</div><p><a href="/admin">Sign in</a></p>`, { session: null });
    }
    if (clean === '/admin/invites/revoke') {
      const r = await call('POST', '/api/org/invites/revoke', cookieHeader, { id: String(body?.id ?? '') });
      if (r.status !== 200) return page('Take back an invitation', `<h1>Take back an invitation</h1><div class="error" role="alert">Not taken back. ${esc(r.body?.message ?? why(r.status))} Nothing was changed.</div><p><a href="/admin/users">Back to people</a></p>`, { status: r.status, session });
      return { status: 303, headers: { Location: '/admin/users?revoked=' + encodeURIComponent(String(body?.id ?? '')) }, body: '' };
    }
    if (clean === '/admin/workspace/export') {
      if (method !== 'POST') return page('Not allowed', '<h1>Not allowed</h1><p>Not allowed.</p>', { status: 405, session });
      if (!same(body?.csrf, csrfFor(session))) { audit.append({ event: 'csrf_refused', actor: session.userKey, action: 'export', target: 'workspace', outcome: 'refused', detail: { rule: 'csrf', page: 'workspace' } }); return page('Refused', '<p>That form had expired. Nothing changed. <a href="/admin/workspace">Back to the record</a></p>', { status: 403, session }); }
      const r = await call('GET', '/api/workspace/export', cookieHeader);
      if (r.status !== 200) return page('The record', '<h1>The record</h1><div class="error" role="alert">Nothing was downloaded. ' + esc(r.body?.message ?? why(r.status)) + '</div><p><a href="/admin/workspace">Back to the record</a></p>', { status: r.status, session });
      const packed = packRecord(r.body?.entries ?? {}, { at: String(r.body?.exportedAt ?? new Date(now()).toISOString()), orgName: registry ? (registry.orgFor(session)?.name ?? null) : null });
      return { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': 'attachment; filename="' + packed.name + '"', 'Content-Length': String(packed.bytes) }, body: packed.text };
    }
    if (clean === '/admin/workspace/import') {
      const back = (message, status = 400) => page('Open a record', '<h1>Open a record</h1><div class="error" role="alert">Not opened. ' + esc(message) + '</div><p class="muted">Nothing was changed.</p><p><a href="/admin/workspace">Back to the record</a></p>', { status, session });
      if (method !== 'POST') return page('Not allowed', '<h1>Not allowed</h1><p>Not allowed.</p>', { status: 405, session });
      if (!same(body?.csrf, csrfFor(session))) { audit.append({ event: 'csrf_refused', actor: session.userKey, action: 'import', target: 'workspace', outcome: 'refused', detail: { rule: 'csrf', page: 'workspace' } }); return page('Refused', '<p>That form had expired. Nothing changed. <a href="/admin/workspace">Back to the record</a></p>', { status: 403, session }); }
      const part = (Array.isArray(uploads) ? uploads : []).find((f) => f.name === 'record' && f.bytes?.length);
      if (!part) return back('No record file was chosen.');
      const text = Buffer.from(part.bytes).toString('utf8');
      const r = await call('POST', '/api/workspace/import', cookieHeader, { text });
      if (r.status !== 200) return back(String(r.body?.message ?? why(r.status)), r.status === 401 || r.status === 403 ? 403 : 400);
      return { status: 303, headers: { Location: '/admin/workspace?imported=' + encodeURIComponent(String(r.body?.entries ?? 0)) }, body: '' };
    }
    const tm = /^\/admin\/teams\/([A-Za-z0-9_-]{1,64})\/clients$/.exec(clean);
    if (tm) {
      const r = await call('POST', '/api/org/teams/' + encodeURIComponent(tm[1]) + '/clients', cookieHeader, { clientId: String(body?.clientId ?? '') });
      if (r.status !== 200) return page('Give a team a client', `<h1>Give a team a client</h1><div class="error" role="alert">Not saved. ${esc(r.body?.message ?? (r.status === 404 ? 'No client has that code in this organization.' : why(r.status)))} Nothing was changed.</div><p><a href="/admin/teams">Back to teams</a></p>`, { status: r.status, session });
      return { status: 303, headers: { Location: '/admin/teams?given=' + encodeURIComponent(String(body?.clientId ?? '')) }, body: '' };
    }
    // The check run: the seller's own settlement files arrive as their own bytes, the engine audits them here, and the client's record
    // and its evidence pack are written from that one run. A run that refuses or fails writes nothing.
    const checkMatch = /^\/admin\/clients\/([A-Za-z0-9_-]{1,64})\/check$/.exec(clean);
    if (checkMatch) {
      const clientId = checkMatch[1];
      const back = (message, status = 400) => page('Check the files', `<h1>Check the files</h1><div class="error" role="alert">${esc(message)}</div><p class="muted">Nothing was stored and nothing was changed.</p><p><a href="/admin/clients/${encodeURIComponent(clientId)}">Back to the client</a></p>`, { status, session });
      if (method !== 'POST') return page('Not allowed', '<h1>Not allowed</h1><p>Not allowed.</p>', { status: 405, session });
      if (!mayOn(session, 'create', clientId)) return page('Not allowed', '<h1>Not allowed</h1><p>Your role cannot run a check for this client.</p>', { status: 403, session });
      if (!checkRun || !importReport) return page('Not available', '<h1>Not available</h1><p>This installation cannot run a check here.</p>', { status: 400, session });
      if (!same(body?.csrf, csrfFor(session))) { audit.append({ event: 'csrf_refused', actor: session.userKey, action: 'create', target: clientId, outcome: 'refused', detail: { rule: 'csrf', page: 'check' } }); return page('Refused', '<p>That form had expired. Nothing changed. <a href="/admin/clients/' + encodeURIComponent(clientId) + '">Back to the client</a></p>', { status: 403, session }); }
      const parts = Array.isArray(uploads) ? uploads : [];
      const settlements = parts.filter((f) => f.name === 'settlement' && f.bytes?.length).map((f) => ({ bytes: f.bytes }));
      const previewPart = parts.find((f) => f.name === 'preview' && f.bytes?.length) ?? null;
      if (!settlements.length) return back('No settlement file was chosen.');
      let out = null;
      try { out = await checkRun({ settlements, feePreview: previewPart, generatedAt: new Date(now()).toISOString() }); }
      catch { audit.append({ event: 'report_check_refused', actor: session.userKey, action: 'create', target: clientId, outcome: 'error', detail: { orgId: session.orgId, rule: 'THREW', files: settlements.length } }); return back('The check did not finish.', 500); }
      if (!out?.ok) {
        audit.append({ event: 'report_check_refused', actor: session.userKey, action: 'create', target: clientId, outcome: 'refused', detail: { orgId: session.orgId, rule: String(out?.code ?? 'REFUSED').slice(0, 60), files: settlements.length } });
        return back(String(out?.message ?? 'The check did not finish.'), Number(out?.status) === 422 ? 422 : 400);
      }
      // The pack is written before the record, so a record that offers a pack has one. A pack that could not be saved leaves the
      // record with a sentence saying so rather than a link that would 404.
      let saved = null;
      if (out.evidence && evidence?.put) { try { evidence.put(session.orgId, clientId, out.runId, out.evidence.zip); saved = out.evidence; } catch { saved = null; } }
      // The bytes the run checked are kept beside its report, never served, so a later confirmation can put the same files in front of the
      // engine again. The record keeps the list of files and their hashes: that list is what a re-run is checked against before it runs.
      const ranBytes = [...settlements.map((f) => f.bytes), ...(previewPart ? [previewPart.bytes] : [])];
      try { runs?.keep?.(session.orgId, clientId, out.runId, out.inputs, ranBytes); } catch { /* a run whose files could not be kept still has its report; a confirmation over it refuses to re-run and says so */ }
      const kept = { periodId: String(out.periodId), runId: String(out.runId), ruleVersion: String(out.ruleVersion), report: out.report,
        inputs: (Array.isArray(out.inputs) ? out.inputs : []).map((i) => ({ source: String(i.source ?? 'settlement'), fileName: String(i.fileName ?? ''), sha256: String(i.sha256 ?? '') })),
        evidence: saved ? { fileName: 'evidence-' + out.runId + '.zip', sha256: String(saved.sha256), bytes: Number(saved.bytes), files: Array.isArray(saved.files) ? saved.files.length : null } : null,
        evidenceNote: saved ? null : String(out.evidenceNote ?? 'The evidence pack was not saved, so there is none to download for this run. The findings and totals are complete.') };
      importReport(session.orgId, clientId, kept);
      audit.append({ event: 'report_checked', actor: session.userKey, action: 'create', target: clientId, outcome: 'ok', detail: { orgId: session.orgId, runId: kept.runId, files: out.counts?.files ?? settlements.length, rows: out.counts?.rows ?? null, bytes: out.counts?.bytes ?? null, findings: out.counts?.findings ?? null, unchecked: out.counts?.unchecked ?? null, rulesRun: out.counts?.rulesRun ?? null, evidenceSha256: saved ? String(saved.sha256) : null } });
      return { status: 303, headers: { Location: '/admin/clients/' + encodeURIComponent(clientId) + '?checked=' + encodeURIComponent(String(out.counts?.findings ?? 0)) + '&files=' + encodeURIComponent(String(out.counts?.files ?? settlements.length)) }, body: '' };
    }
    // The confirmation, from the page: a person says a set of files is the whole settlement, the record keeps who and when and why, and
    // the check runs again over the same kept files with the recorded confirmations applied. The files are taken from the record, never
    // from the request: the page cannot name what it is confirming, and the engine compares those hashes with the ones it computes.
    const confirmMatch = /^\/admin\/clients\/([A-Za-z0-9_-]{1,64})\/confirm$/.exec(clean);
    if (confirmMatch) {
      const clientId = confirmMatch[1];
      const back = (message, status = 400) => page('Confirmation not recorded', `<h1>Confirmation not recorded</h1><div class="error" role="alert">${esc(message)}</div><p class="muted">Nothing was changed.</p><p><a href="/admin/clients/${encodeURIComponent(clientId)}">Back to the client</a></p>`, { status, session });
      if (method !== 'POST') return page('Not allowed', '<h1>Not allowed</h1><p>Not allowed.</p>', { status: 405, session });
      // Confirming unlocks figures that completeness held, and withdrawing puts them back: both are the approval side.
      if (!mayOn(session, 'approve', clientId)) return page('Not allowed', '<h1>Not allowed</h1><p>Your role cannot confirm a file set for this client. Confirming is an approval: it is what lets figures that completeness held be counted.</p>', { status: 403, session });
      if (!confirmations || typeof confirmations.record !== 'function' || typeof rerun !== 'function') return page('Not available', '<h1>Not available</h1><p>This installation cannot record a confirmation here.</p>', { status: 400, session });
      if (!same(body?.csrf, csrfFor(session))) { audit.append({ event: 'csrf_refused', actor: session.userKey, action: 'approve', target: clientId, outcome: 'refused', detail: { rule: 'csrf', page: 'confirm' } }); return page('Refused', '<p>That form had expired. Nothing changed. <a href="/admin/clients/' + encodeURIComponent(clientId) + '">Back to the client</a></p>', { status: 403, session }); }
      const found = data(session.orgId, clientId);
      if (!found) return back('There is no check on record for this client, so there is no settlement to confirm.');
      const settlementId = String(body?.settlementId ?? '');
      const action = body?.action === 'withdraw' ? 'withdraw' : 'confirm';
      const rec = (found.report?.health?.files ?? []).flatMap((f) => f.reconcile ?? []).find((x) => String(x.settlementId) === settlementId);
      if (!rec) return back('That settlement is not in this client\'s record.');
      const inputs = Array.isArray(found.inputs) ? found.inputs : (Array.isArray(found.report?.inputs) ? found.report.inputs : []);
      const idx = String(rec.splitAcrossFiles ?? '').split(/[^0-9]+/).filter(Boolean).map((n) => Number(n) - 1).filter((n) => n >= 0 && n < inputs.length);
      const files = action === 'confirm' ? (idx.length ? idx : inputs.map((_, i) => i)).map((i) => ({ index: i, sha256: String(inputs[i]?.sha256 ?? '') })).filter((f) => f.sha256) : [];
      if (action === 'confirm' && !files.length) return back('This run does not record which files it checked, so there is nothing to confirm.');
      const at = new Date(now()).toISOString();
      try { await confirmations.record({ session, clientId, settlementId, action, files, reason: String(body?.reason ?? ''), at }); }
      catch (e) { return back(String(e?.message ?? 'The record refused this confirmation.').replace(/^confirmation record: /, '')); }
      // The store checked the approve right when it wrote the line; these flags carry that decision to the engine, which applies its own
      // checks again (a hash that does not match, a set that is not every part, a settlement that states no marketplace or period).
      const list = confirmations.list(session.orgId, clientId);
      // A confirmation replays every recorded act of this client, not only the confirmations: an overlap decision that is in force must not
      // disappear because someone confirmed a file set afterwards, or the pair would come back as held and the figures would move with no act.
      const ovList = overlaps && typeof overlaps.list === 'function' ? overlaps.list(session.orgId, clientId) : [];
      const events = [
        ...(Array.isArray(list) ? list : []).map((e) => e.action === 'confirm'
          ? { type: 'confirm', settlementId: e.settlementId, reason: e.reason, identity: e.by, files: e.files, mayConfirm: true }
          : { type: 'withdraw', settlementId: e.settlementId, reason: e.reason, identity: e.by, files: [], mayWithdraw: true }),
        ...(Array.isArray(ovList) ? ovList : []).map((e) => ({ type: 'overlap_decision', files: e.files, choice: e.choice, keep: e.keep ?? undefined, evidence: e.evidence, files_sha: e.files_sha ?? undefined, reason: e.reason, identity: e.by, at: e.at })),
      ];
      let out = null;
      try { out = await rerun(session.orgId, clientId, found, events, at); } catch { out = null; }
      if (!out?.ok) {
        audit.append({ event: 'confirmation_recorded', actor: session.userKey, action: 'approve', target: clientId, outcome: 'held', detail: { orgId: session.orgId, settlementId, action, rule: String(out?.code ?? 'RERUN_FAILED') } });
        return page('Recorded, but the check could not run again', `<h1>Recorded, but the check could not run again</h1><div class="error" role="alert">${esc(String(out?.message ?? 'The check did not finish, so nothing was unlocked.'))}</div><p class="muted">The ${esc(action === 'confirm' ? 'confirmation' : 'withdrawal')} is in the record. The figures on the client's page are the ones the last completed check reported, so they stay as they were.</p><p><a href="/admin/clients/${encodeURIComponent(clientId)}">Back to the client</a></p>`, { status: 409, session });
      }
      const kept = { periodId: String(out.periodId), runId: String(out.runId), ruleVersion: String(out.ruleVersion), report: out.report,
        inputs: (Array.isArray(out.inputs) ? out.inputs : []).map((i) => ({ source: String(i.source ?? 'settlement'), fileName: String(i.fileName ?? ''), sha256: String(i.sha256 ?? '') })),
        evidence: null, evidenceNote: action === 'confirm'
          ? 'This report was produced by running the check again over the same files with the recorded confirmation applied. No new evidence pack was built for it: the pack on record belongs to the run before it.'
          : 'This report was produced by running the check again over the same files with the withdrawal applied: the confirmation is no longer in force, so nothing it unlocked is counted. No new evidence pack was built for it: the pack on record belongs to the run before it.' };
      importReport(session.orgId, clientId, kept);
      audit.append({ event: 'confirmation_recorded', actor: session.userKey, action: 'approve', target: clientId, outcome: 'ok', detail: { orgId: session.orgId, settlementId, action, runId: kept.runId } });
      return { status: 303, headers: { Location: '/admin/clients/' + encodeURIComponent(clientId) + '?confirm=' + encodeURIComponent(action) }, body: '' };
    }
    // The overlap decision, from the page: a person says what a suspected pair of files is, the record keeps who, when, why and the evidence
    // they saw, and the check runs again over the same kept files with the decision applied. The pair and the evidence are taken from the stored
    // report, never from the request, so a hand-made request cannot invent a pair or numbers that were never on the page.
    const overlapMatch = /^\/admin\/clients\/([A-Za-z0-9_-]{1,64})\/overlap$/.exec(clean);
    if (overlapMatch) {
      const clientId = overlapMatch[1];
      const back = (message, status = 400) => page('Decision not recorded', `<h1>Decision not recorded</h1><div class="error" role="alert">${esc(message)}</div><p class="muted">Nothing was changed.</p><p><a href="/admin/clients/${encodeURIComponent(clientId)}">Back to the client</a></p>`, { status, session });
      if (method !== 'POST') return page('Not allowed', '<h1>Not allowed</h1><p>Not allowed.</p>', { status: 405, session });
      if (!mayOn(session, 'approve', clientId)) return page('Not allowed', '<h1>Not allowed</h1><p>Your role cannot decide what a repeated pair of files is for this client. It is an approval: it decides whether figures that were held are counted.</p>', { status: 403, session });
      if (!overlaps || typeof overlaps.record !== 'function' || typeof rerun !== 'function') return page('Not available', '<h1>Not available</h1><p>This installation cannot record a decision here.</p>', { status: 400, session });
      if (!same(body?.csrf, csrfFor(session))) { audit.append({ event: 'csrf_refused', actor: session.userKey, action: 'approve', target: clientId, outcome: 'refused', detail: { rule: 'csrf', page: 'overlap' } }); return page('Refused', '<p>That form had expired. Nothing changed. <a href="/admin/clients/' + encodeURIComponent(clientId) + '">Back to the client</a></p>', { status: 403, session }); }
      const found = data(session.orgId, clientId);
      if (!found) return back('There is no check on record for this client, so there is no pair to decide.');
      const pair = String(body?.pair ?? '').split(',').map((x) => Number(x));
      if (pair.length !== 2 || !pair.every((n) => Number.isInteger(n) && n >= 0)) return back('That is not a pair of files in this run.');
      const choice = String(body?.choice ?? '');
      const recList = overlaps.list(session.orgId, clientId);
      const live = overlapState(Array.isArray(recList) ? recList : [], pair);
      const held = (Array.isArray(found.report?.health?.overlaps) ? found.report.health.overlaps : []).find((p) => Array.isArray(p.files) && Number(p.files[0]) - 1 === pair[0] && Number(p.files[1]) - 1 === pair[1]);
      // A withdrawal has to be possible after the pair stops being held: that is exactly when the act is in force. It reads the evidence from
      // the decision on record, never from the page.
      if (choice !== 'withdraw' && !held) return back('That pair is not held in this client\'s record.');
      if (choice === 'withdraw' && !live) return back('There is no decision about that pair to withdraw.');
      const keepRaw = String(body?.keep ?? '').trim();
      const at = new Date(now()).toISOString();
      const src = choice === 'withdraw' ? (live?.evidence ?? {}) : held;
      const inputs = Array.isArray(found.inputs) ? found.inputs : (Array.isArray(found.report?.inputs) ? found.report.inputs : []);
      const readJson = (v) => { try { return JSON.parse(String(v ?? '')); } catch { return null; } };
      const shownNow = readJson(body?.evidence);
      const shaNow = readJson(body?.filesSha);
      const shaOf = (i) => String(inputs[i]?.sha256 ?? '');
      const shaExpected = [shaOf(pair[0]), shaOf(pair[1])];
      const evidence = { key: String(src.key ?? ''), shared: Number(src.keyShared ?? src.shared ?? 0), of: Number(src.keyOf ?? src.of ?? 0),
        differing: (Array.isArray(src.differing) ? src.differing : []).map((d) => ({ label: String(d.label ?? ''), rows: Number(d.rows ?? 0) })), settlementIds: Array.isArray(src.settlementIds) ? src.settlementIds : [] };
      // A page that has gone stale must not record a decision about files nobody saw: the evidence and the hashes it carried are compared with the
      // files in the record now, and a mismatch is said in plain words, with nothing recorded.
      if (choice !== 'withdraw') {
        if (!shownNow || !shaNow || !Array.isArray(shaNow) || shaNow.length !== 2) return back('That form did not carry the evidence you were shown, so nothing was recorded. Open the pair again and record the decision.');
        if (String(shownNow.key ?? '') !== String(evidence.key ?? '') || Number(shownNow.shared) !== Number(evidence.shared) || Number(shownNow.of) !== Number(evidence.of)) return back('These files have changed since this page was opened, so the evidence in front of you no longer matches them. Nothing was recorded: open the pair again and record the decision.');
        if (shaNow.some((x, i) => String(x) !== shaExpected[i]) || shaExpected.some((x) => !x)) return back('These files have changed since this page was opened, so nothing was recorded. Open the pair again and record the decision.');
      }
      const filesSha = choice === 'withdraw' ? (live?.files_sha ?? null) : shaNow.map(String);
      try { await overlaps.record({ session, clientId, files: pair, choice, keep: keepRaw === '' ? null : Number(keepRaw), evidence, filesSha, reason: String(body?.reason ?? ''), at }); }
      catch (e) { return back(String(e?.message ?? 'The record refused this decision.').replace(/^overlap decision record: /, '')); }
      const confList = confirmations && typeof confirmations.list === 'function' ? confirmations.list(session.orgId, clientId) : [];
      const ovList = overlaps.list(session.orgId, clientId);
      const events = [
        ...(Array.isArray(confList) ? confList : []).map((e) => e.action === 'confirm'
          ? { type: 'confirm', settlementId: e.settlementId, reason: e.reason, identity: e.by, files: e.files, mayConfirm: true }
          : { type: 'withdraw', settlementId: e.settlementId, reason: e.reason, identity: e.by, files: [], mayWithdraw: true }),
        ...(Array.isArray(ovList) ? ovList : []).map((e) => ({ type: 'overlap_decision', files: e.files, choice: e.choice, keep: e.keep ?? undefined, evidence: e.evidence, files_sha: e.files_sha ?? undefined, reason: e.reason, identity: e.by, at: e.at })),
      ];
      let out = null;
      try { out = await rerun(session.orgId, clientId, found, events, at); } catch { out = null; }
      if (!out?.ok) {
        audit.append({ event: 'overlap_decision_recorded', actor: session.userKey, action: 'approve', target: clientId, outcome: 'held', detail: { orgId: session.orgId, files: pair, choice, rule: String(out?.code ?? 'RERUN_FAILED') } });
        return page('Recorded, but the check could not run again', `<h1>Recorded, but the check could not run again</h1><div class="error" role="alert">${esc(String(out?.message ?? 'The check did not finish, so nothing was unlocked.'))}</div><p class="muted">The decision is in the record. The figures on the client's page are the ones the last completed check reported, so they stay as they were.</p><p><a href="/admin/clients/${encodeURIComponent(clientId)}">Back to the client</a></p>`, { status: 409, session });
      }
      const kept = { periodId: String(out.periodId), runId: String(out.runId), ruleVersion: String(out.ruleVersion), report: out.report,
        inputs: (Array.isArray(out.inputs) ? out.inputs : []).map((i) => ({ source: String(i.source ?? 'settlement'), fileName: String(i.fileName ?? ''), sha256: String(i.sha256 ?? '') })),
        evidence: null, evidenceNote: 'This report was produced by running the check again over the same files with the recorded overlap decision applied. No new evidence pack was built for it: the pack on record belongs to the run before it.' };
      importReport(session.orgId, clientId, kept);
      audit.append({ event: 'overlap_decision_recorded', actor: session.userKey, action: 'approve', target: clientId, outcome: 'ok', detail: { orgId: session.orgId, files: pair, choice, runId: kept.runId } });
      return { status: 303, headers: { Location: '/admin/clients/' + encodeURIComponent(clientId) + '?overlap=' + encodeURIComponent(choice) }, body: '' };
    }
    // Sign-off on the page: the API and the store already answer this, and the page is the way in. A refusal is shown with the
    // record's own sentence, and nothing is written.
    const signMatch = /^\/admin\/clients\/([A-Za-z0-9_-]{1,64})\/signoff$/.exec(clean);
    if (signMatch) {
      const clientId = signMatch[1];
      const back = (message, status = 400) => page('Sign-off not recorded', `<h1>Sign-off not recorded</h1><div class="error" role="alert">${esc(message)}</div><p class="muted">Nothing was recorded.</p><p><a href="/admin/clients/${encodeURIComponent(clientId)}">Back to the client</a></p>`, { status, session });
      if (method !== 'POST') return page('Not allowed', '<h1>Not allowed</h1><p>Not allowed.</p>', { status: 405, session });
      if (!same(body?.csrf, csrfFor(session))) { audit.append({ event: 'csrf_refused', actor: session.userKey, action: 'approve', target: clientId, outcome: 'refused', detail: { rule: 'csrf', page: 'signoff' } }); return page('Refused', '<p>That form had expired. Nothing changed. <a href="/admin/clients/' + encodeURIComponent(clientId) + '">Back to the client</a></p>', { status: 403, session }); }
      const action = String(body?.action ?? '');
      // A page that only offers what a role can do is not enough on its own: a request made by hand must be answered with a sentence
      // that names the missing permission, never with "not found" (security review finding 1).
      if (SIGNOFF_ACTIONS.includes(action)) {
        // Re-review finding 5: `invalidate` records that a sign-off no longer covers the record, which is the approval side, so it needs
        // `approve` here. It used to be checked as `edit` and then sent to the approve route, so an accountant got the not-found page
        // instead of a sentence naming the missing permission.
        const need = action === 'sign_off' || action === 'invalidate' ? 'approve' : 'edit';
        if (!mayOn(session, need, clientId)) return back(need === 'approve' ? 'Your role cannot approve this period: approving needs the right to approve it. Ask a person who has it, or an owner for the permission.' : 'Your role cannot prepare this period: this step needs the right to edit it. Ask a person who has it.', 403);
      }
      // The prepare-side actions are work on the period and need `edit`; only signing off needs `approve`. Sending all of them to the
      // approve route is why an accountant's "Send for review" used to come back as "not found" (security review finding 1).
      const prepare = ['request_review', 'request_changes', 'reopen'].includes(action);
      const r = await call('POST', '/api/clients/' + encodeURIComponent(clientId) + '/signoff' + (prepare ? '/request' : ''), cookieHeader, { action, note: String(body?.note ?? '') });
      if (r.status === 429) return limited(r.body?.retryAfterMs);
      if (r.status === 403) return back('Your role cannot take this step on this period: approving a period needs the right to approve it. Ask a person who has it, or an owner for the permission.', 403);
      if (r.status !== 200 && r.status !== 201) return back(String(r.body?.message ?? why(r.status)), r.status);
      return { status: 303, headers: { Location: '/admin/clients/' + encodeURIComponent(clientId) + '?signed=' + encodeURIComponent(action) }, body: '' };
    }
    const importMatch = /^\/admin\/clients\/([A-Za-z0-9_-]{1,64})\/import$/.exec(clean);
    if (importMatch) {
      const clientId = importMatch[1];
      if (!mayOn(session, 'create', clientId)) return page('Not allowed', '<h1>Not allowed</h1><p>Your role cannot add a report for this client.</p>', { status: 403, session });
      if (!importReport) return page('Not available', '<h1>Not available</h1><p>This installation cannot take a report file.</p>', { status: 400, session });
      const file = upload ?? null;
      if (!file || !String(file.text ?? '').trim()) return page('Add the check', '<h1>Add the check</h1><div class="error" role="alert">No file was chosen. Nothing was changed.</div><p><a href="/admin/clients/' + encodeURIComponent(clientId) + '">Back to the client</a></p>', { status: 400, session });
      let parsed = null;
      try { parsed = JSON.parse(String(file.text)); } catch { parsed = null; }
      if (!parsed || typeof parsed !== 'object') return page('Add the check', '<h1>Add the check</h1><div class="error" role="alert">That file is not a check report: it is not readable as JSON. Nothing was changed.</div><p><a href="/admin/clients/' + encodeURIComponent(clientId) + '">Back to the client</a></p>', { status: 400, session });
      const report = parsed.report && Array.isArray(parsed.report.findings) ? parsed.report : (Array.isArray(parsed.findings) ? parsed : null);
      if (!report) return page('Add the check', '<h1>Add the check</h1><div class="error" role="alert">That file has no findings list, so it is not a check report. Nothing was changed.</div><p><a href="/admin/clients/' + encodeURIComponent(clientId) + '">Back to the client</a></p>', { status: 400, session });
      const kept = { periodId: String(parsed.periodId ?? report.periodId ?? 'imported'), runId: String(parsed.runId ?? report.runId ?? 'imported'), ruleVersion: String(parsed.ruleVersion ?? report.ruleVersion ?? 'unknown'), report };
      importReport(session.orgId, clientId, kept);
      audit.append({ event: 'report_imported', actor: session.userKey, action: 'create', target: clientId, outcome: 'ok', detail: { findings: report.findings.length, filename: String(file.filename ?? '').slice(0, 80) } });
      return { status: 303, headers: { Location: '/admin/clients/' + encodeURIComponent(clientId) + '?imported=' + encodeURIComponent(String(report.findings.length)) }, body: '' };
    }
    const demoMatch = /^\/admin\/clients\/([A-Za-z0-9_-]{1,64})\/demo-run$/.exec(clean);
    if (demoMatch) {
      // The engine runs on a file this server generates itself. Nothing is written into the client's record, and the redirect carries
      // only whether it finished, so the page can never show one person another person's result.
      const r = await call('POST', '/api/clients/' + encodeURIComponent(demoMatch[1]) + '/demo-run', cookieHeader, {});
      const okDemo = r.status === 200 && r.body?.synthetic === true;
      if (okDemo) lastDemo = r.body;
      return { status: 303, headers: { Location: '/admin/clients/' + encodeURIComponent(demoMatch[1]) + '?demo=' + (okDemo ? 'ok' : 'refused') }, body: '' };
    }
    const dm = /^\/admin\/clients\/([A-Za-z0-9_-]{1,64})\/decisions$/.exec(clean);
    if (dm) {
      const clientId = dm[1];
      const r = await call('POST', '/api/clients/' + encodeURIComponent(clientId) + '/decisions', cookieHeader, { findingKey: body.findingKey, action: body.action, reason: body.reason });
      if (r.status !== 201) {
        // A refusal used to be a dead end: a sentence, no cause worth reading and no way to correct the entry, so the person had to
        // go back and retype everything (UX round 3 item 3). The same form comes back with what they chose still chosen.
        const extra = r.body?.rule === 'reason-required' ? 'A decision needs a reason: what you checked and why.'
          : r.body?.rule === 'unknown-finding' ? 'That finding is not on this client\'s check.'
            : r.body?.rule === 'unknown-action' ? 'That is not a decision: choose accept, dismiss, defer, note or mark filed outside.'
              : cause(r);
        const found = data(session.orgId, clientId);
        const findings = found?.report?.findings ?? [];
        const fields = [{ name: 'findingKey', label: 'Finding', type: 'select', options: findings.map((f) => ({ value: findingKey(f), label: `${f.id} — ${plainRule(f.rule)}` })) },
          { name: 'action', label: 'Decision', type: 'select', options: ACTION_CHOICES },
          { name: 'reason', label: 'Reason (what you checked and why)', type: 'textarea', required: true }];
        return page('Record a decision', `<h1>Not recorded</h1><div class="error" role="alert">Not recorded. ${esc(extra)} Nothing was changed.</div>` +
          (findings.length ? form(session, '/admin/clients/' + encodeURIComponent(clientId) + '/decisions', fields, 'Record decision', { findingKey: body?.findingKey, action: body?.action, reason: body?.reason }, { prefix: 'decide-' }) : '') +
          `<p><a href="/admin/clients/${encodeURIComponent(clientId)}">Back to the client</a></p>`, { status: r.status, session });
      }
      return { status: 303, headers: { Location: '/admin/clients/' + encodeURIComponent(clientId) + '?recorded=' + encodeURIComponent(String(body?.findingKey ?? '')) }, body: '' };
    }
    if (clean === '/admin/grants') {
      const r = await call('POST', '/api/org/grants', cookieHeader, { userKey: body.userKey, roleId: body.roleId, scope: body.scopeId ? { level: 'client', id: body.scopeId } : { level: 'org' } });
      if (r.status !== 201) {
        const people = (await call('GET', '/api/org/users', cookieHeader)).body?.users ?? [];
        return page('Give someone a role', `<h1>Give someone a role</h1><div class="error" role="alert">Not granted. ${esc(cause(r))} Nothing was changed.</div>` +
          form(session, '/admin/grants', [{ name: 'userKey', label: 'Person', type: 'select', options: people.map((u) => ({ value: u.userKey, label: u.name })) },
            { name: 'roleId', label: 'Role', type: 'select', options: (await call('GET', '/api/org/roles', cookieHeader)).body?.roles?.filter((x) => x.id !== 'super_admin').map((x) => ({ value: x.id, label: roleLabel(x) })) ?? [] },
            { name: 'scopeId', label: 'Client code (leave empty for the whole organization)' }], 'Give role', { userKey: body?.userKey, roleId: body?.roleId, scopeId: body?.scopeId }, { prefix: 'grant-' }) +
          '<p><a href="/admin/users">Back to people</a></p>', { status: r.status, session });
      }
      // Round 8 L5: the page reloaded after a grant and said nothing, so a person could not tell it had worked.
      return { status: 303, headers: { Location: '/admin/users?granted=' + encodeURIComponent(String(body.roleId ?? '').slice(0, 40)) }, body: '' };
    }
    return notFound();
  };

  // Every request runs inside its own scope: the page it renders and the API calls it makes see only its own path and its own
  // source, whatever else is in flight.
  const handle = (req) => requestScope.run({ path: String(req?.path ?? '/').split('?')[0], navFull: true, remote: req?.remote ?? 'unknown' }, () => handleRequest(req));

  // The one page that takes a body larger than a small admin form: the check run reads the settlement files at their own declared
  // limit. Everything else keeps the small cap, which is what the HTTP layer reads with when this returns null.
  const bodyLimitFor = (path) => (/^\/admin\/clients\/[A-Za-z0-9_-]{1,64}\/check$/.test(String(path ?? '')) ? CHECK_BODY_LIMIT : null);

  // Security review finding 3+8: the HTTP layer has to know whether a request carries a real session BEFORE it decides to read a
  // large body, so the check upload's bigger cap and its long deadline cannot be claimed by an anonymous caller.
  const hasSession = (cookieHeader) => { const t = sessionCookieFrom(cookieHeader); if (!t) return false; try { return Boolean(sessions.verify(t)); } catch { return false; } };
  // Re-review finding 4: the big upload cap and the long check deadline belong only to a request that could actually run a check. That
  // is a verified session, a client that exists in this organization, and the right to create on that client. Anyone else - a viewer,
  // a signed-in person naming a client that does not exist - gets the small cap, so the process never reads 20 MB before the
  // permission check refuses it.
  const canRunCheck = (cookieHeader, clientId) => {
    const t = sessionCookieFrom(cookieHeader); if (!t) return false; // the same parse the gate uses: a duplicated cookie is refused, not the first one taken
    let s = null; try { s = sessions.verify(t); } catch { return false; }
    if (!s) return false;
    try { if (!(registry.orgFor(s)?.clients ?? []).some((c) => c.id === clientId)) return false; } catch { return false; }
    try { return mayOn(s, 'create', clientId); } catch { return false; }
  };
  return { handle, PAGES, csrfFor, ADMIN_CSP, escape: esc, bodyLimitFor, hasSession, canRunCheck };
}
