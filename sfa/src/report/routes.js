// The one place that answers "is a claim route verified for this store". Every consumer imports from here; none keeps a list.
// An entry exists only when we hold an Amazon page that states the route for that store. The page, the quoted sentence and the check date
// live in docs/ws/route-provenance.md under the entry's sourceId (this file holds no URLs). Anything not listed is unverified by construction,
// including a blank or unknown marketplace. To add a store: add its entry here with a sourceId and its section in the doc.
// Nothing else turns on a route action, an attach list or a case-text file for it.
const entry = (e) => Object.freeze({ ...e, asksFor: Object.freeze([...(e.asksFor ?? [])]) });
export const VERIFIED_ROUTES = Object.freeze({
  US: entry({
    store: 'US',
    verified: true,
    path: 'Open a research request with Selling Partner Support: type "remeasure" in the search box and follow the widget.',
    sourceId: 'US-ROUTE-1',
    checkedOn: '2026-11-29',
    caveat: 'Read from a search excerpt of the page; the full page was not retrievable. The page has no publication date.',
    asksFor: ["your own review of the dimensions", "the weight and dimension data used in the fee, from the matching fee report"],
  }),
});
/** The store tokens that have a cited route. Derived from VERIFIED_ROUTES; never edited by hand. */
export const VERIFIED_ROUTE_STORES = Object.freeze(Object.keys(VERIFIED_ROUTES));
const key = (m) => (typeof m === 'string' ? m.trim().toUpperCase() : '');
/** True only for a store with a cited route. A blank, unreadable or unknown marketplace is false. */
export const hasVerifiedRoute = (market) => Object.prototype.hasOwnProperty.call(VERIFIED_ROUTES, key(market)) && VERIFIED_ROUTES[key(market)].verified === true;
export const routeVerified = hasVerifiedRoute;
/** The registry entry (with its sourceId and date) for a store, or null. */
export const routeFor = (market) => (hasVerifiedRoute(market) ? VERIFIED_ROUTES[key(market)] : null);
/** The status a consumer may print or branch on for a store. */
export const storeRouteStatus = (market) => (hasVerifiedRoute(market) ? 'verified' : 'unverified');

// ---- Not in the registry. Nothing below turns on a route, an attach list or a case-text file; hasVerifiedRoute never reads it.
// The status of each store we looked at; the pages and notes are in docs/ws/route-provenance.md.
export const UNVERIFIED_ROUTE_NOTES = Object.freeze({
  FR: Object.freeze({ status: 'candidate, unverified', checkedOn: '2026-11-29', sourceId: 'FR-NOTE-1' }),
  ES: Object.freeze({ status: 'not cited', checkedOn: '2026-11-29', sourceId: 'ES-NOTE-1' }),
  DE: Object.freeze({ status: 'not cited', checkedOn: '2026-11-29', sourceId: 'DE-NOTE-1' }),
  IT: Object.freeze({ status: 'not cited', checkedOn: '2026-11-29', sourceId: 'IT-NOTE-1' }),
  UK: Object.freeze({ status: 'not cited', checkedOn: '2026-11-29', sourceId: 'UK-NOTE-1' }),
});
