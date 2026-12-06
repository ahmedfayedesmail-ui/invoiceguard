# Open-Source Intake Decision Log

**Purpose:** Keep candidate decisions explicit and auditable. This log is not a substitute for the complete 76-candidate register.

## Confirmed decisions available in the 2026-12-06 handoff

| Candidate | Decision | Scope / conditions | Rationale / evidence still required |
|---|---|---|---|
| Keycloak | RETAIN AS FUTURE OPTION | No current user-account requirement; do not introduce runtime auth now. Preserve as a future multi-tenant identity option. | Avoid premature infrastructure. Reassess when account, tenant, SSO or enterprise identity requirements are approved. |
| Loki | REJECT FOR PRODUCT INTEGRATION | Local synthetic-data development/evaluation only. | Current project policy excludes AGPL product dependencies. Recheck exact version and license if policy changes. |
| Tempo | REJECT FOR PRODUCT INTEGRATION | Local synthetic-data development/evaluation only. | Current project policy excludes AGPL product dependencies. Recheck exact version and license if policy changes. |
| UBL | REFERENCE ONLY / RIGHTS REVIEW PENDING | Use as a standards/reference source; do not redistribute schemas or copied artifacts until exact source and redistribution rights are verified. | Standards content, schemas and repository code can have different terms. |
| KoSIT | LOCAL EVALUATION ONLY | Evaluation against synthetic/local data; no production dependency or customer-data processing. | Keep separate until exact license, maintenance, deployment and country-pack fit are assessed. |
| Germany / Peppol | OPTIONAL COUNTRY / NETWORK PACKS | Roadmap extension; not part of the global core. | Country/network-specific compliance should be modular and versioned, not hardwired into the core domain. |

## Historical inventory status

The latest owner handoff reported **58/76 decisions recorded, 13 open, and 5 requiring owner decisions**. This count is preserved as a historical checkpoint only. It is not reconciled to the current canonical candidate inventory in this repository snapshot.

Do not:
- invent the missing 76 candidate names;
- treat a repository-level license label as file-level clearance;
- mark the five owner decisions as resolved unless the owner has actually made each decision;
- silently change a prior reject/defer ruling.

## Owner-decision protocol

A question goes to the owner only when it changes:
- commercial rights or license acceptance;
- customer-data processing or external transmission;
- production or infrastructure spending;
- financial authority / customer-visible behavior;
- a product boundary or roadmap commitment.

Engineering choices, implementation details, test design and routine candidate rejection remain with the engineering reviewers under the policy.

## Change record

- 2026-12-06: initial decision log created from the latest handoff. The complete source candidate list and supporting evidence still need to be attached to this repository branch.
