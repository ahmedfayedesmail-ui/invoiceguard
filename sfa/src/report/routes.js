// The one place that answers "is a claim route verified for this store". Every consumer reads this list; none restates it.
// A store is verified when the pages we hold state a route for it and we read them. Today that is the US only: the ES and DE form
// packs in claim-form.js are research and are not printed as a route. A blank, unreadable or unknown marketplace is not verified.
// Adding a store here is the only edit that turns on a route action, an attach list and a case-text file for it.
export const VERIFIED_ROUTE_STORES = Object.freeze(['US']);
export const routeVerified = (market) => typeof market === 'string' && VERIFIED_ROUTE_STORES.includes(market.trim().toUpperCase());
/** The status a consumer may print or branch on for a store. */
export const storeRouteStatus = (market) => (routeVerified(market) ? 'verified' : 'unverified');
