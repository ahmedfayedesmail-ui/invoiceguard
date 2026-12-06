# Phase 7 — Product Value Evaluation (Wave 5)

Status: drafted on head `99bf7717`. Every number below was produced on this machine today and can be reproduced with the command beside it. Anything that is a judgement is labelled **inference**.

## 7.1 What was measured, and what the measurement covers

`node tools/eval.mjs 300` — 300 seeded synthetic configurations, each a different mix of fee steps, referral steps, duplicate lines, surcharges, dimension inflation and healthy files, across comma/dot locales, ISO/dotted dates, refunds, promos and CRLF files.

| Rule | TP | FP | FN | Precision | Recall |
|---|---|---|---|---|---|
| D1 | 264 | 0 | 33 | 100.0% | 88.9% |
| D2 | 15 | 0 | 0 | 100.0% | 100.0% |
| D3 | 53 | 0 | 48 | 100.0% | 52.5% |
| D4 | 176 | 0 | 0 | 100.0% | 100.0% |
| D5 | 121 | 0 | 0 | 100.0% | 100.0% |
| D6 | 354 | 0 | 0 | 100.0% | 100.0% |
| D7 | 75 | 0 | 0 | 100.0% | 100.0% |
| D8 | 60 | 0 | 0 | 100.0% | 100.0% |

- False-confident: **0** wrong findings labelled "consistent" out of 376 findings labelled "consistent".
- Below-threshold faults injected as controls: 81, not counted as misses.
- Runs with any mismatch: **0 of 300**.
- Healthy files: 300, with **0** findings of any kind.

Reading it honestly: precision is 100% on every rule because the engine does not guess — it reports what the arithmetic supports and stays silent otherwise. The recall gaps are D1 33 missed and D3 48 missed, both in the sub-threshold band the mandate says must not be reported (a fee change too small or too thinly evidenced to claim). That is a deliberate trade: silence over a wrong claim. It is not a defect, and it is also not free — those are real overcharges the tool will not name.

**What this evaluation does not cover.** D1–D8 are the fee-audit engine. It says nothing about the value of the two features built this wave (the process lens and the permission engine). Those have test evidence, not value evidence.

## 7.2 Value the product can now deliver, by evidence class

| Capability | Built | Tested | Commercially proven |
|---|---|---|---|
| Fee audit with traceable findings (D1–D8) | yes | yes — 300-run seeded evaluation above, plus 3112 gate tests | **no** — no real client, no real export |
| Claimable money only where a covering Fee Preview exists | yes | yes — money-shape smoke, unsafe-aggregate tests | **no** |
| Process lens: where the time went, what came back, what could not be computed | yes | yes — 9 unit + 14 adversarial + 3 UI tests | **no** |
| Permission engine: deny-by-default, scopes, tenant isolation, SoD, audit trail | yes | yes — 17 + 34 tests, gate green | **no** — no server, so nothing runs it in production |
| Sign-off with tamper-evident audit chain | yes | yes — chain verification, cross-file agreement, adversarial forgery tests | **no** |

Built is not tested, and tested is not commercially proven. Nothing in this wave has been used by an accountant.

## 7.3 Value claims I will not make

- **Time saved per month-end**: not measured. Any figure would be invented. The only honest statement is that the lens removes the manual reconstruction of "what did I ask the client for and how long did it take" — **inference**, not measurement.
- **Willingness to pay**: **inference**. The behavioural research (Phase 1) says accountants buy on recovered money and on defensibility, not on dashboards. No price has been tested with a human.
- **Error reduction**: the 0-false-confident result supports "the tool does not claim what it cannot support". It does not support "the accountant makes fewer mistakes".
- **Retention, churn, conversion**: nothing.

## 7.4 What the product is worth today, in one paragraph

A single-user local workspace that reads a settlement export, finds overcharges it can defend line by line, refuses to state a number the data does not support, records every decision in a tamper-evident chain, and now shows where each case spent its time. It has never been used by a real accountant on a real export, has no server and no multi-tenant deployment, and its permission engine is exercised only by tests. That is a defensible prototype with unusually strong evidence discipline, not a sellable product.

## 7.5 What would move it from tested to proven

1. One real (or faithfully reconstructed) Amazon settlement month, audited end to end, with every finding checked by hand.
2. A timed comparison: the same close done the manual way and with the tool, by the same person.
3. A server with sessions, so the permission engine runs against real requests rather than test fixtures.
4. One accountant reading the process lens and saying whether it tells them something they did not already know.

Until 1–4 happen, the honest label on every value claim in the final report is "tested, not proven".
