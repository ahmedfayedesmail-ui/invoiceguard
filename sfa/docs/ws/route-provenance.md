# Route provenance

The registry in `src/report/routes.js` holds only a store code and a `sourceId` (no URLs, no page text: the shipped source stays free of network strings).
Each verified store has one entry below with the Amazon page, the quoted sentence that justifies the route and the date it was checked. `test/d-report/d-routes.test.js` fails when a verified store has no entry here, or the entry lacks an https URL on an Amazon domain, a quoted sentence or a date.

## Verified stores

### US (sourceId: US-ROUTE-1)

- URL: https://sellercentral.amazon.com/help/hub/reference/external/GL7U4JFSDXUTQAJ?locale=en-US
- Quote: "Amazon reimburses only fees it confirms were charged on inaccurate weight or dimensions. Where your measurement and Amazon's differ, Amazon's measurement governs."
- Checked on: 2026-11-29
- Caveat: Read from a search excerpt of the page; the full page was not retrievable. The page has no publication date.
- Re-check 2026-11-29 by a second agent that did not write the entry: 6 of 6 quotes found verbatim, still via a search-index extract (a direct fetch returns only the page shell). Label: verified (search extract), not a rendered read; snapshot date unknown. The sentence about a second remeasure within 60 days is a condition that makes a request ineligible, not part of the 90-day window.
- Related page, not a registered route: 6WAEPTECPT2JUH3 (remeasure limits: a per-item cap in 60 days and a separate account monthly limit). Only partly read; do not print any limit as a fixed number.

## Stores with a candidate or a gap (not verified, never read by hasVerifiedRoute)

### FR

- Re-check 2026-11-29: the 90-day sentence is verbatim in that forum post, but the post mirrors the US text (it says ASIN where the US page says item) and the poster is not verifiably staff. Not an independent source; stays unverified.

- Status: candidate, unverified
- Checked on: 2026-11-29
- url: https://sellercentral.amazon.fr/seller-forums/discussions/t/2135ac3c-0e1f-4ef1-9f23-9cc0a6a28cc5
- page: Forum post dated 2026-07-17 under the display name Kris_Amazon.
- route: Pour soumettre une demande de nouvelle mesure ou consulter votre limite mensuelle, accédez à la page Mesurer à nouveau le produit Expédié par Amazon et confirmer les frais en saisissant « nouvelle mesure » dans la barre de recherche de Seller Central.
- window: La demande doit être soumise dans un délai de 90 jours suivant la date de facturation des frais.
- limit: Un ASIN ne peut faire l'objet d'une demande de remesure s'il a déjà été remesuré deux fois au cours des 60 derniers jours.
- scope: FBA fees charged on a wrong weight or dimensions only.

### ES

- Status: not cited
- Checked on: 2026-11-29
- pagesChecked: https://sellercentral.amazon.es/seller-forums/discussions/t/c4e82b90-234b-415b-9dbf-68d907052c8c ; https://sellercentral.amazon.es/seller-forums/discussions/t/6033070f05e59d894e7d1eccbe8b5827 ; https://sellercentral.amazon.es/seller-forums/discussions/t/38195634-0013-4721-9534-e44320d43b51 ; https://sellercentral.amazon.es/seller-forums/discussions/t/1018a31e-ce0a-49a5-a0b3-8805389cd178
- note: The pages found give the generic Help route or no route. The help hub page was not readable.

### DE

- Status: not cited
- Checked on: 2026-11-29
- pagesChecked: https://sellercentral.amazon.de/seller-forums/discussions/t/8ae20661-d863-463a-92af-a6e0ed1a2fc9
- note: A staff-labelled post says a remeasurement can be requested but names no page, evidence or deadline.

### IT

- Status: not cited
- Checked on: 2026-11-29
- pagesChecked: 
- note: Searches of sellercentral.amazon.it returned seller threads and a chargeback post only. The help hub page was not readable.

### UK

- Status: not cited
- Checked on: 2026-11-29
- pagesChecked: https://sellercentral.amazon.co.uk/seller-forums/discussions/t/5bfc8f6d-90b5-4d44-9666-d052e4a2b2dd
- note: Staff-labelled replies say only to open a Seller Support case. The help hub page was not readable.

A store moves into the registry only with an Amazon-authored help or policy page, its URL and a quoted sentence. Forum posts under an "_Amazon" display name do not meet that bar: the page cannot show who wrote it. The Seller Central help hub pages could not be read by the research tooling (they need scripts), so "not cited" means the page that would state a route was not readable, not that Amazon publishes nothing.
