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

// ---- Not in the registry. Nothing below turns on a route, an attach list or a case-text file; hasVerifiedRoute never reads it.
// Each store's status is recorded so nothing found is lost. A store moves into VERIFIED_ROUTES only with an Amazon-authored help or
// policy page, its URL and a quoted sentence. Forum posts under an "_Amazon" display name do not meet that bar: the page cannot show who wrote it.
// The Seller Central help hub pages were empty to our fetch (they need scripts), so "not cited" means we could not read the page that would state it,
// not that Amazon publishes nothing.
export const UNVERIFIED_ROUTE_NOTES = Object.freeze({
  FR: Object.freeze({
    status: 'candidate, unverified',
    checkedOn: '2026-11-29',
    url: 'https://sellercentral.amazon.fr/seller-forums/discussions/t/2135ac3c-0e1f-4ef1-9f23-9cc0a6a28cc5',
    page: 'Forum post dated 2026-07-17 under the display name Kris_Amazon.',
    route: 'Pour soumettre une demande de nouvelle mesure ou consulter votre limite mensuelle, accédez à la page Mesurer à nouveau le produit Expédié par Amazon et confirmer les frais en saisissant « nouvelle mesure » dans la barre de recherche de Seller Central.',
    window: "La demande doit être soumise dans un délai de 90 jours suivant la date de facturation des frais.",
    limit: "Un ASIN ne peut faire l'objet d'une demande de remesure s'il a déjà été remesuré deux fois au cours des 60 derniers jours.",
    scope: 'FBA fees charged on a wrong weight or dimensions only.',
  }),
  ES: Object.freeze({ status: 'not cited', checkedOn: '2026-11-29', pagesChecked: ['https://sellercentral.amazon.es/seller-forums/discussions/t/c4e82b90-234b-415b-9dbf-68d907052c8c', 'https://sellercentral.amazon.es/seller-forums/discussions/t/6033070f05e59d894e7d1eccbe8b5827', 'https://sellercentral.amazon.es/seller-forums/discussions/t/38195634-0013-4721-9534-e44320d43b51', 'https://sellercentral.amazon.es/seller-forums/discussions/t/1018a31e-ce0a-49a5-a0b3-8805389cd178'], note: 'The pages found give the generic Help route or no route. The help hub page was not readable.' }),
  DE: Object.freeze({ status: 'not cited', checkedOn: '2026-11-29', pagesChecked: ['https://sellercentral.amazon.de/seller-forums/discussions/t/8ae20661-d863-463a-92af-a6e0ed1a2fc9'], note: 'A staff-labelled post says a remeasurement can be requested but names no page, evidence or deadline.' }),
  IT: Object.freeze({ status: 'not cited', checkedOn: '2026-11-29', pagesChecked: [], note: 'Searches of sellercentral.amazon.it returned seller threads and a chargeback post only. The help hub page was not readable.' }),
  UK: Object.freeze({ status: 'not cited', checkedOn: '2026-11-29', pagesChecked: ['https://sellercentral.amazon.co.uk/seller-forums/discussions/t/5bfc8f6d-90b5-4d44-9666-d052e4a2b2dd'], note: 'Staff-labelled replies say only to open a Seller Support case. The help hub page was not readable.' }),
});
