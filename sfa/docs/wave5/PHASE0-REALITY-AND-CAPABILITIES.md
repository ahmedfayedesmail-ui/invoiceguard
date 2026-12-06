# Wave 5 — Phase 0: Reality & Capability Audit (2026-12-03)

Every entry below was verified by running it on 2026-12-03, not recalled. Nothing is claimed that was not executed.

## 0.1 Repository reality (verified)

| Fact | Value | Evidence |
| --- | --- | --- |
| Branch | `local/sfa-round5-wave` | `git branch --show-current` |
| Tip at Phase-0 start | `90fe37a5384309f31bab97c03ad863e01ddb01cb` | `git rev-parse HEAD` |
| Mandate base `a3dda508…` exists | yes, second commit from tip | `git cat-file -t` → commit |
| Mandate root `5cf7eed0` exists | yes, ancestor of HEAD (79 commits between) | `git merge-base --is-ancestor` |
| Working tree | clean at Phase-0 start | `git status --short` empty |
| Divergence from mandate | The mandate says start from `a3dda508`. Commit `90fe37a5` ("PVR wave 5: Amazon-invoicer watch") landed at 07:42, two minutes before the mandate arrived (07:44), under the earlier wave-5 plan. It is fully tested (318/0 suites, 278/0 f-safety, integrity OK) and is treated as Wave-5 Feature 1 under Complete One → Verify One, not rewound. Reported to main as the first addendum. | `git log` |

Rollback point: bundles `/tmp/tip-pvr4.bundle` (a3dda508) and, once the gate closes, `/tmp/tip-pvr5.bundle` (90fe37a5), each verified with `git bundle verify`.

## 0.2 Runtime and dependencies (verified)

- Node v22.23.5 (`node --version`). `node:sqlite` works (in-memory create-table probe OK; emits an experimental warning only).
- Root app dependencies: `pdfkit` (runtime); dev: `buffer`, `esbuild`, `puppeteer-core` 25.19.0. sfa/ has no runtime deps, dev `puppeteer-core` (`package.json` of each).
- Headless Chrome 157.0.8103.78 launches and renders (`puppeteer-core` launch probe: setContent + DOM read OK). Browser tests must not run two suites in parallel (measured earlier: parallel runs corrupt browser tests).
- Python 3.10.12, `pdftotext`, `qpdf`, `ffmpeg` available in the build environment (`which`).
- No ESLint/Prettier/axe-core anywhere in the repo (`ls node_modules`, config glob). Linting and automated a11y auditing do NOT exist as installed tooling; a11y is covered by hand-written browser assertions (test/e-web, test/office) instead. This is an honest gap, recorded here.

## 0.3 Verification machinery that exists (verified)

- Gate: `sfa/tools/gate.mjs` — 43 stages (wave-4 run): integrity, money-smoke, golden-repro, every test directory, plus `v1-root`. Last full green: a3dda508, 3033 pass / 0 fail.
- F-safety: `test/f-safety` — 278 probes covering no-network egress (browser canary), no-storage, money handling, DOM injection; re-run after every integration.
- Mutation testing: `sfa/tools/mutate.mjs` — 342 anchored mutants, `tools/mutations/*.mjs`; integrity check re-anchors after code moves.
- Red-team harnesses: `sfa/tools/redteam/` (carry-cap attacks, fuzz line counts, orderless overlap, params-undefined sweep, pattern timing, report-size-per-sku, row-cap boundary), `test/c1-reader-red-team` (19 boundary fixtures), `test/h-redteam`, `test/adversarial.test.js`.
- Oracle/fuzz: `test/oracle` (independent money oracle, half-cent rounding fuzz), property-style generators in `sfa/gen/generate.js` (synthetic audits with seeded faults).
- Performance: `sfa/tools/bench/` (17 benches: heap, caps, bundle hash, index differential, min-heap, slow-case), `sfa/perf-tools/` at root.
- Golden reproducibility: `tools/golden.mjs` + `golden-check` gate stage (26 cases, byte-stable reports).
- Recovery: `tools/backup.mjs`, `restore-check.mjs`, `restore-drill.mjs` (root); restore drills scripted.
- Simulations: `sfa/sim/` (B4 key stability, portfolio, re-post simulations with RESULTS.md).

## 0.4 Agent and research capabilities (verified this wave)

- Tech lead (this agent): full local repo read/write, git (local commits only, noreply author), all tooling above, public web search and page fetch for research (Phases 1–2 evidence), persistent memory and observation history, file creation. Cannot: push, merge, deploy, contact anyone, pay for anything, use real data.
- Builders F1–F3: exist, idle, spawnable via main with a stated expertise per feature (team model Part 2: one deliverable at a time).
- No MCP servers, connectors, or external code-analysis services exist in this environment. Nothing was found beyond what is listed; nothing is invented.

## 0.5 Where each capability is used in Wave 5

- Gate + f-safety + mutation + red-team: after every feature integration (Complete One → Verify One).
- Headless Chrome: UX verification at 390/1280 widths, pixel-checked screenshots (mandate Part 7: test interfaces actually, not by reading code).
- Synthetic generator + seeded faults: feature tests and adversarial cases (Part 11).
- node:sqlite (root app): the event/entity store any process-intelligence work must read; schema verified above (sellers, shipments, invoices, events, counters).
- Public web research: behavioral research (Part 3) and platform comparison (Parts 4, 8) with sources, dates and confidence recorded; no external contact.
- Bench suite: performance evidence for any new engine path (Part 11).

## 0.6 Known honest limits

- No installed a11y linter or visual-regression framework; both are done by hand-written assertions and pixel checks, which is weaker than dedicated tooling and is said so in the final report.
- Amazon Seller Forums do not open from this environment; forum evidence stays snippet-level and is labelled as such (as in the seller-problem corpus).
- All research is public-web only; no interviews are claimed (Part 3 rule).
