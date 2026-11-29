# PR notes for workstream D (report and evidence)

Known limits and by-design differences, one line each.

- The route rule is store-level: a route, document list, action, attach or case text prints only for a store in `src/report/routes.js` (US only today). Every other store, blank and unknown included, prints none of them. A claim type with no route inside a verified store is not separated out yet.
- Engine and report.json can differ on `deadline.windowPassed` by design: the engine computes it against the claim-window `asOf` the seller supplied, and the report layer rewrites it against the report date so report.json never disagrees with itself. An unreadable report date holds the finding (`HELD_REPORT_DATE_UNREADABLE`).
- Route URLs and quoted sentences live in `docs/ws/route-provenance.md`, not in source, so the zero-network guard stays strict.
