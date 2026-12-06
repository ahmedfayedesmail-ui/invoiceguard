# InvoiceGuard Open-Source Acquisition & Reuse Policy

**Status:** Engineering policy / review gate  
**Applies to:** Runtime dependencies, copied source, adapted modules, vendored assets, tools, models, datasets, schemas, documentation and separately deployed services.  
**Effective for this branch:** 2026-12-06  
**Default rule:** No third-party code enters the product until its exact origin, license scope, dependency closure, security posture and intended use have been recorded and approved.

## 1. Non-negotiable rules

1. A public GitHub repository is not a license. If no applicable license is present, do not copy, modify, vendor, distribute or use the source as a code dependency. It may be studied for high-level ideas and independently reimplemented without copying protected expression.
2. Never disguise copied code by renaming variables, translating languages, rearranging files or removing attribution. Preserve required copyright notices, license texts, NOTICE files, patent notices and modification notices.
3. Do not infer a repository-wide license from its root LICENSE alone. Check every copied file, subdirectory, generated asset, model/weight, dataset, documentation item and transitive dependency for separate terms.
4. Do not import a whole project just because one component is useful. Prefer the smallest coherent, testable component that delivers a demonstrated capability.
5. Do not force every component into JavaScript. Keep InvoiceGuard's Node.js 22 ESM application/orchestration boundary stable; allow a separately maintained Rust, Python, Go or Java worker only when its measurable benefit justifies its runtime and operational cost.
6. No third-party service may receive customer financial data by default. Any external processing requires explicit owner/customer authorization, documented data flow, minimization, retention and security review.
7. No real customer data, production credentials, production deployment, live marketplace actions, main-branch changes or merge are authorized by this policy.
8. A green license scanner is not legal approval. Ambiguous, mixed, reciprocal, source-available or patent-sensitive cases require qualified legal review before commercial distribution.
9. Do not claim a component is integrated, production-ready, secure or validated until the implementation, tests, dependency and license records, and end-to-end evidence support that claim.
10. Preserve rejected and deferred candidates in the register with a reason. Rejection is a valid research outcome.

## 2. Acquisition paths

Every candidate must be assigned exactly one primary path:

| Path | Meaning | Conditions |
|---|---|---|
| **VENDOR** | Copy source into InvoiceGuard | Exact files and commit pinned; license permits intended use; notices preserved; dependency closure reviewed; security and tests pass. |
| **ADAPT** | Copy and materially modify source | All VENDOR requirements plus a file-level modification record, clear attribution and tests proving the adapted behavior. |
| **DEPEND** | Consume as a package | Pin exact version; verify package metadata, source license, transitive dependencies, install scripts, integrity and maintenance. |
| **SERVICE** | Run separately behind an API/process boundary | Verify service license and deployment terms, data-flow/security implications, operational burden, failure behavior and versioned contract. |
| **CLEAN-ROOM** | Reimplement from public behavior/specification | No source copying; document the public references and independently authored implementation. Do not copy distinctive protected expression. |
| **IDEAS-ONLY** | Study concepts, do not reuse source | Use for architectural learning only. |
| **REJECT / DEFER** | Do not adopt | Record the reason and any condition that could change the decision. |

## 3. License decision policy

This is an engineering intake policy, not a legal opinion.

### Green — potentially acceptable after full review
- MIT, BSD-2-Clause, BSD-3-Clause and Apache-2.0 are generally compatible with commercial use when their conditions are met.
- Preserve all copyright/license notices.
- Apache-2.0 additionally requires attention to NOTICE files, modification notices, patent terms and trademark exclusions.
- Confirm the license actually covers the selected files and all bundled assets/dependencies.

### Yellow — hold; no copying until the policy is explicitly reopened
- LGPL, MPL, EPL, CDDL and other file-level or weak-copyleft licenses.
- EUPL and other licenses with reciprocal/source-availability obligations.
- BUSL, ELv2, source-available or commercial-use-restricted terms.
- Dual/multi-licensed repositories where the selected option is unclear.
- Repositories with mixed-license directories, embedded third-party code, generated artifacts or unclear contributor provenance.
- Any license with unusual patent, attribution, network-use, source-availability or redistribution clauses.

The 6 December 2026 InvoiceGuard research report states that the current product policy excludes GPL, AGPL, LGPL, MPL, EUPL, BUSL and ELv2 unless the product owner explicitly reopens the decision after legal review. Accordingly, candidates under these terms remain HOLD: do not copy, link, vendor or enable them as product dependencies while this policy stands. A future exception requires a recorded owner decision and qualified legal review of the exact intended use.

### Red — no permission / no product reuse
- Unlicensed code or any file whose applicable license/provenance cannot be established.
- Source-available or proprietary terms that do not grant the intended commercial/hosted use, including restrictive field-of-use, non-compete, no-SaaS or additional-use clauses.
- Any component whose required permissions are absent or whose terms prohibit the intended use.

A separate service boundary does not magically eliminate license obligations. Network-use terms, distribution and derivative-work analysis still matter.

## 4. Mandatory candidate review

A candidate cannot be marked APPROVED until the reviewer records:

### Identity and provenance
- Canonical repository URL and owner.
- Exact tag/release and immutable commit SHA.
- Exact source paths proposed for reuse.
- Date reviewed and reviewer.
- Original source file hashes where practical.
- Upstream status: active, maintenance-only, archived, moved or unknown.

### Rights and obligations
- Root license and per-path license findings.
- Copyright holders and required notices.
- NOTICE, patent, trademark and attribution obligations.
- All vendored/submodule/generated code and asset terms.
- Full transitive dependency license inventory.
- Intended use: copy, modification, linking, package, hosted service or distribution.
- Required legal review and written approval references (never store confidential legal originals here).

### Engineering quality
- Language, runtime, platform and integration surface.
- Architecture and data-flow fit.
- Test coverage and reproducibility of upstream tests.
- Release cadence, issue response, maintainer concentration and bus factor.
- Open CVEs/security advisories and dependency health.
- Install/build scripts, binary artifacts and supply-chain risks.
- Performance, memory, concurrency, limits and failure behavior.
- Maintenance burden, operational cost and exit/replacement path.

### InvoiceGuard value
- Exact user/business problem addressed.
- Existing InvoiceGuard capability overlap.
- Measured improvement and benchmark design.
- Why this is better than a small clean-room implementation.
- Whether it changes financial truth, acceptance, HOLD, release, marketplace state or customer data handling.

## 5. Required evidence before adoption

1. Reproduce the upstream build/test on a pinned commit, or explicitly record why it cannot be reproduced.
2. Review the exact source paths and dependency tree; do not rely on README claims or badges.
3. Run license and vulnerability scanning, then manually resolve every relevant finding.
4. Create an SBOM for the adopted component and record the tool/version and scan date.
5. Add InvoiceGuard-specific tests, including negative, adversarial, malformed-input, boundary and failure-mode tests.
6. Prove that existing financial invariants remain intact.
7. Benchmark against a baseline and record environment, dataset, repetitions and uncertainty.
8. Review API/data boundaries and verify that no unauthorized external transmission occurs.
9. Add provenance and required notices to the repository.
10. Obtain independent code review before the component is enabled in a product path.

## 6. Financial authority and safety boundary

Third-party intelligence, analytics, AI or workflow components must not silently gain authority to:
- mark an invoice as accepted or issued;
- alter Amazon-confirmed states;
- release a HOLD;
- issue or amend invoices or credit notes;
- trigger uploads or marketplace actions;
- convert missing evidence into a positive conclusion.

Such components may produce advisory candidates. Existing InvoiceGuard evidence contracts and deterministic gates remain authoritative. A candidate finding must state its evidence, confidence, limitations and what would make it decidable.

No AI or external service receives customer financial data without explicit authorization. Prefer deterministic local processing for core financial decisions.

## 7. Integration architecture

- Keep the core domain model and public contracts independent of vendor-specific types.
- Put external components behind narrow adapters and versioned interfaces.
- Prefer JSON/HTTP or a documented local process contract for cross-language boundaries; use gRPC only when justified.
- Use bounded inputs, explicit timeouts, cancellation, resource limits and deterministic error envelopes.
- Keep raw source evidence and provenance separate from normalized domain records.
- Make integrations replaceable: adapter, contract tests, health checks, observability and migration path.
- Pin versions; avoid floating branches or unpinned remote code at runtime.
- Do not introduce a distributed service merely to avoid a language mismatch.

## 8. Repository hygiene

For every adopted component:
- retain upstream license and NOTICE materials as required;
- add a provenance record with source commit, exact paths and local destination paths;
- record modifications and update history;
- include the component in SBOM output;
- document upgrade and vulnerability response ownership;
- ensure the component can be removed or replaced without corrupting financial records.

Do not commit confidential signed permissions, private legal drafts, credentials, customer data or vendor secrets to this repository.

## 9. Gate states

Use only these states:

- **UNASSESSED** — candidate not yet examined.
- **RESEARCHED** — repository and intended capability understood.
- **LICENSE-REVIEW** — license scope or obligations unresolved.
- **SECURITY-REVIEW** — security/supply-chain review incomplete.
- **TECHNICAL-REVIEW** — fit, tests or performance not yet proven.
- **APPROVED** — all required evidence and approvals recorded.
- **INTEGRATED** — code is in a dedicated branch and adapter/tests are present.
- **VERIFIED** — reproducible test and benchmark evidence passes.
- **REJECTED** — not suitable; reason recorded.
- **DEFERRED** — potentially useful, but an explicit prerequisite remains.

No candidate may skip directly from RESEARCHED to INTEGRATED.

## 10. Current known constraints and unresolved work

- The InvoiceGuard GitHub repository currently has no root LICENSE file; this policy does not grant rights to third-party code or decide InvoiceGuard's own future licensing.
- The current product runtime observed in the transfer research is Node.js 22 ESM. Reconfirm against the target branch before implementation.
- The prior research snapshot reported 58 of 76 candidate decisions recorded, 13 open, and 5 requiring owner decisions. These counts are historical context, not a verified current register; reconcile them against the source inventory before claiming completion.
- No complete 76-candidate source inventory was available in the repository tree inspected for this branch. Do not fabricate missing candidate names or infer that a project has passed review.
- WITNESS-derived code is separately governed by its proprietary source-available license. A private owner-permission draft found in prior records is explicitly marked DRAFT / NOT ISSUED. No WITNESS source may be copied into InvoiceGuard until the required written permission is actually approved and effective, and third-party contributions within the selected files are cleared.

## 11. Completion definition

The research/adoption programme is complete only when every candidate in the authoritative source inventory has:
1. an immutable identity and exact source reference;
2. a file-level rights and dependency review;
3. a technical/security assessment;
4. a recorded adopt/reject/defer decision and rationale;
5. an owner/legal approval where required.

The integration programme is complete only when each approved adoption has a pinned source, preserved notices, provenance record, isolated adapter, tests, benchmarks, security review, SBOM entry and end-to-end evidence. A research spreadsheet or passing unit tests alone is not completion.
