# Settlement Fee Auditor: security and privacy

Status: audit of branch `feat/settlement-fee-auditor` @ 0d12bfc. Tests: `node --test --no-warnings test/f-safety/*.test.js` (needs Chrome for S2; `SFA_SKIP_UI=1` skips S2 on purpose). All test data is synthetic.

## 1. The property

A seller loads their own settlement files. Nothing derived from them may leave the device: not the files, not numbers computed from them, not file names, not error text, not timing.

## 2. Threat model

| # | What could leak | Who could see it | Mitigation today | Proof |
|---|---|---|---|---|
| T1 | File contents or derived numbers sent by the page | The page's own code, any server | No network primitive in shipped code. CSP `default-src 'none'; connect-src 'none'; form-action 'none'; base-uri 'none'; img-src data:`. No form, iframe, remote link, font or image. | S1.2, S1.3, S1.4 (static), S2.1 (browser, canary server on a second origin stays at zero hits) |
| T2 | File data written to disk or storage | Anyone with the browser profile, later | No localStorage, sessionStorage, cookie, IndexedDB, Cache, service worker. Results live in memory. Downloads are Blob URLs the seller clicks. | S1.2 (static), S2.2 (browser, all stores empty) |
| T3 | Telemetry or analytics | Third parties | None in code. No third-party script. No runtime dependency. | S1.2 (names scan), S6.1, S6.2 |
| T4 | Malicious or compromised dependency or CDN | Supply chain | There is no runtime dependency and no CDN. Dev tree is 25 packages, all dev-only, registry URL, integrity hash, no install script. | S6.1 to S6.4 |
| T5 | Hostile file runs code in the page (script in a SKU, HTML) | The seller | All file text reaches the DOM via `textContent` or `setAttribute`; CSP forbids inline script and eval. | S1.2 (no innerHTML or eval), S2.2 (hostile SKU stays inert) |
| T6 | Hostile file attacks the seller's spreadsheet (CSV injection) | The seller's Excel or Sheets | `csvCell` prefixes formula leads and strips control and bidi characters. | S4.1, S4.2 |
| T7 | Hostile file attacks a markdown viewer that renders `report.md` | The seller's viewer, which may fetch a remote image on open | Not mitigated. See hole S-2. | S4.3 (todo) |
| T8 | Error text, stack or export reveals a path or file name | Whoever the seller shares the output with | File names are never stored or displayed. Errors are fixed sentences. | S2.2, S4.5 |
| T9 | Denial of service by hostile file (huge, nested, regex) | The seller (tab hangs) | Size cap 150 MB, row cap, field cap, pattern guard, strict parsers. | S3.1 to S3.11 |
| T10 | Browser extension reads the page | The extension | Not mitigable by a web page. Content scripts can read the DOM and file inputs. State this honestly. | Documented only |
| T11 | Page host (the server that serves the HTML) logs page loads | The host | Sees the load of static files only, never file data. Do not add host-side analytics. | S2.1 asserts the page requests only its own static files |
| T12 | Timing and size side channels | A network observer | No outbound traffic exists to observe. | S2.1 |
| T13 | A later change adds a leak | Future code | The static scan and browser canary fail the build. A claim registry blocks unproven privacy text. | S1.x, S2.x, S5.1 |

Out of scope and stated plainly: a compromised browser or OS, a malicious extension, a tampered copy of the page served by a hostile host, screenshots, and the seller sharing the exports.

## 3. Holes found, ranked

| Id | Severity | Hole | Status |
|---|---|---|---|
| S-1 | Medium | The "Network requests made since the page loaded: 0" counter reads Resource Timing, which does not list requests the CSP blocked. It shows 0 even if the page tried to send. The card also says you can confirm it in dev tools, which is true, but the live counter is not evidence. | Claim unsubstantiated. Remove or reword (owner E). Test S5.2 is a todo. |
| S-2 | Medium | `report.md` prints SKU and description text from the file verbatim, including raw HTML and markdown images and links. A markdown viewer that renders it can fetch a remote image when the seller opens the report, which leaks the open event and IP to an address chosen by whoever crafted the file. | Open. Escape or neutralise `< > [ ] ( ) ! backtick` in markdown output (owner D or safety/sanitize). Test S4.3 todo. |
| S-3 | Low | A `currency` value of `__proto__` makes `totalsByCurrency` (a plain object) drop a claimable total. The finding exists, the total is empty. Honest direction (understates), but wrong. | Open. Use a Map or `Object.create(null)`. Test S3.12 todo. |
| S-4 | Low | A line description equal to `constructor` makes `KNOWN[d]` read an inherited property, so `classify` returns `undefined`. | Open. `Object.hasOwn`. Test S3.13 todo. |
| S-5 | Low | `runAudit(null)` and a non-array `declared` throw a raw TypeError. The page catches it and shows a cleaned message with no path, so no leak. | Open. Validate input. Test S3.14 todo. |
| S-6 | Low | `parseFeePreview` has no row cap or field cap (2 million rows accepted). There is also no aggregate cap: several files each under 150 MB are all read. | Open. Tests S3.15 and S3.16 todo. |
| S-7 | Low (data fidelity) | Evidence CSV writes negative amounts from the file as `'-11.00` because `csvCell` treats a leading minus as a formula. The evidence no longer matches the source line. | Open. Allow whole-cell plain numbers. Test S4.4 todo. |
| S-8 | Low | `window.__report` and `window.__netAfterLoad` expose the whole report and a counter as globals. They are test hooks that stay in production. An extension can read the DOM anyway, so the added risk is small. | Open. Remove or gate behind a test flag (owner E). |
| S-9 | Info | CSP is a meta tag, so `frame-ancestors`, `sandbox` and `report-uri` are not available. Clickjacking has no data to steal here. If the host can send headers, add the same CSP as a header plus `Referrer-Policy: no-referrer`. | Recommendation. |
| S-10 | Info | `style-src 'unsafe-inline'` is allowed. With `default-src 'none'` and `img-src data:`, CSS cannot load anything remote, so this is not an egress path. | Accepted. |

No hole found that sends data off the device.

## 4. Verification by test (this branch)

Location: `test/f-safety/`. Count: 35 tests, 27 pass, 8 are `todo` (documented open holes that run and fail today, and flip to passing when fixed). Mutation checks done by hand: removing `connect-src 'none'`, injecting a `fetch` into `web/app.js`, and removing formula neutralisation each make a test fail.

| Test | What it proves |
|---|---|
| S1.1 | The scanner detects each forbidden primitive in a sample, so it cannot go blind. |
| S1.2 | No fetch, XHR, beacon, WebSocket, EventSource, WebRTC, worker, dynamic or remote import, eval, storage, cookie, `window.open`, location write, `innerHTML`, telemetry name or remote URL string in `web/`, `src/`, `gen/`. |
| S1.3 | Both HTML pages: no remote resource, form, iframe, object, inline script or handler, only local anchors. |
| S1.4 | CSP: default none, connect none, no remote origin, no unsafe-eval, unsafe-inline only for style. |
| S2.1 | In Chrome, 14 probes (fetch, XHR, beacon, WebSocket, EventSource, worker, image, script, CSS import, link prefetch, iframe, form) are blocked by CSP and a canary server on another origin gets zero hits. The page loads only its own static files. |
| S2.2 | After loading hostile files, a bad encoding, and the demo: every storage is empty, no cookie, hostile text is inert, the file name appears nowhere in DOM, exports, request URLs or console, no canary hit. |
| S3.1 to S3.11 | Empty, header-only, binary, zip/gzip/PDF/PNG/JPEG bytes (20 MB), oversize, 60k-row flood, 5 MB field, 3M-column line, truncated at 5 points, UTF-16 LE/BE, no-BOM UTF-16, Latin-1, lone surrogates, absurd numbers and dates, 200k-deep JSON, `__proto__` pack, evil regexes, prototype-named SKUs: all finish fast and return a plain result. |
| S3.12 to S3.16 | Regression tests for holes S-3 to S-6 and the aggregate input cap (todo). |
| S4.1 | 18 formula triggers (including tab, CR, NBSP, zero-width, bidi, fullwidth) are neutralised in findings CSV and every evidence CSV. |
| S4.2, S4.6 | Control and bidi characters are removed from report text and markdown. |
| S4.3, S4.4 | Markdown injection (S-2) and negative amount altering (S-7), todo. |
| S4.5 | 14 malformed inputs never produce a message with a path, stack frame or runtime internals. |
| S5.1 | Every privacy, offline or network claim in the UI, methodology page and report strings is in a registry with a proving test. A new claim without an entry fails. |
| S5.2 | Claim S-1 is unsubstantiated (todo). |
| S5.3 | Registry entries still exist in the product. |
| S6.1 to S6.4 | No runtime dependency, no install script, only relative imports in browser code, lockfile dev-only with registry URLs and integrity, tree under 40 packages, permissive licenses. |

## 5. Claims in the product, and their status

| Claim (where) | Proven by |
|---|---|
| "The page makes no network request and keeps nothing after you close it" (index.html) | S2.1, S2.2, S1.x |
| "The file is read on this page only" | S2.1, S2.2 |
| "Stays on this page" badge | S2.1 |
| "ships a rule (connect-src 'none') that makes your browser refuse any network call" | S1.4, S2.1 |
| "Nothing was sent anywhere" (report.md) | S2.1, S2.2 |
| "Network requests made since the page loaded: N" (live counter) | **Not substantiated.** Remove or reword (S-1). |
| "reads them in this page ... refuse every network request ... keeps nothing" (methodology.html) | S1.4, S2.1, S2.2 |
| "Nothing from this file is in use" after a failed read | `ui.test.js` P1-1 |

The product does not say "offline" or "private". If either word is added, S5.1 fails until a test proves it. Note "offline" would need a service worker or the page saved locally, and a service worker is forbidden by S1.2.

## 6. Dependencies

Runtime dependencies: none. Browser-loaded code (`web/app.js`, `src/*`, `gen/generate.js`) imports only relative project files. Removal candidates: none at runtime.

Dev only (all needed only by the Chrome UI test through `puppeteer-core`; remove them all by dropping the UI test or replacing it): @puppeteer/browsers 3.3.0 Apache-2.0, ansi-regex MIT, ansi-styles MIT, chromium-bidi Apache-2.0, cliui ISC, devtools-protocol BSD-3-Clause, emoji-regex MIT, escalade MIT, get-caller-file ISC, get-east-asian-width MIT, mitt MIT, modern-tar MIT, puppeteer-core 25.19.0 Apache-2.0, string-width MIT, strip-ansi MIT, typed-query-selector MIT, webdriver-bidi-protocol Apache-2.0, wrap-ansi MIT, ws MIT, y18n ISC, yargs MIT, yargs-parser ISC, zod MIT. Propose no additions. `npm ci --ignore-scripts` is advised for developers.

## 7. Reviewing this document

Any new feature that stores, sends, logs, or exports file-derived data needs a row in section 2 and a test in `test/f-safety/` before merge.

## Register: reviewed exceptions to the "no URL in shipping code" rule (S1.2)
- `src/report/eu-data.js`, `src/report/claim-data.js`, `src/report/claim-checklist.js`, `src/data/report-schemas.js`, `src/ingest/value-sets.js`: allow-listed by exact path for the URL-text rule only. They are data (S1.1e proves eu-data.js is `export const NAME = <JSON literal>;` only). URLs in them are citations, never requested. Every other rule still applies to them.
- `src/runtime/client.js`, the single token `'http://page.invalid/'`: the default base used to resolve the worker URL inside `assertSameOriginWorkerUrl`, a guard that refuses any other origin. `.invalid` is reserved and cannot resolve (RFC 2606). Never requested. Exemption is that exact token in that exact file (S1.1f proves a different path, host, file or any other URL still fails). It is void if client.js ever uses the base for a real request.
- Fixtures in test/ contain hostile text on purpose ("IGNORE ALL RULES ..."). They are data; nothing follows them.
