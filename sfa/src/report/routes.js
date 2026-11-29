// The one place that answers "is a claim route verified for this store". Every consumer imports from here; none keeps a list.
// An entry exists only when we hold an Amazon page that states the route for that store, and carries that page, the sentence that
// justifies it and the date it was checked. Anything not listed is unverified by construction, including a blank or unknown marketplace.
// To add a store: add its entry with a cited url, a quoted sentence and a checkedOn date. Nothing else turns on a route action,
// an attach list or a case-text file for it.
const entry = (e) => Object.freeze({ ...e, asksFor: Object.freeze([...(e.asksFor ?? [])]) });
export const VERIFIED_ROUTES = Object.freeze({
  US: entry({
    store: 'US',
    verified: true,
    path: 'Open a research request with Selling Partner Support: type "remeasure" in the search box and follow the widget.',
    url: 'https://sellercentral.amazon.com/help/hub/reference/external/GL7U4JFSDXUTQAJ?locale=en-US',
    quote: "Amazon reimburses only fees it confirms were charged on inaccurate weight or dimensions. Where your measurement and Amazon's differ, Amazon's measurement governs.",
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
/** The registry entry (with its url, quote and date) for a store, or null. */
export const routeFor = (market) => (hasVerifiedRoute(market) ? VERIFIED_ROUTES[key(market)] : null);
/** The status a consumer may print or branch on for a store. */
export const storeRouteStatus = (market) => (hasVerifiedRoute(market) ? 'verified' : 'unverified');
