# The current state against the six users

What today's product does for each of the six, and what it does not. The spine is `docs/PRODUCT-COMPLETION-MAP.md`; this file
restates it in product terms and adds the part the map cannot show: what a person actually experiences.

Read the states as: **works** - a person can do it today, in the product, on synthetic data. **Partly** - the engine or the
server does it, but there is no surface, or the surface stops before the job is done. **Missing** - it does not exist.

A claim about what a defect does to a number is either **measured**, with the command that produced it beside it, or marked
**unmeasured** and attributed to whoever is establishing it. Reading the code tells you where to look; only a run tells you what
happens. A cost no run produced is a guess, and this file does not carry guesses.

---

## 1. The accounting-office owner

| What they need | State | Where it stands |
| --- | --- | --- |
| One screen with every client and its recoverable money | **Missing** | The portfolio code exists (`src/office/portfolio-queue.js`, `portfolio.js`, `test/b8-portfolio`), and the admin pages list clients (`src/server/admin-ui.js`), but no product screen shows money, age, blockers and owner together. |
| Which client needs attention this week | **Partly** | There is an attention inbox in the engine (`src/office/attention-inbox.js`) with no page in the product surface. |
| The history of what was claimed and refused per client | **Partly** | Decisions, closings and audit trail are stored and signed (`decisions.js`, `closing.js`, `audit-trail.js`); there is no surface to read them as a client history. |
| Trust that the work is done | **Missing** | Nothing shows a person the state of the book without reading code or a test. |

**Verdict.** Today's product cannot be sold to this person: the engine can tell them, the product cannot.

## 2. The accountant

| What they need | State | Where it stands |
| --- | --- | --- |
| A queue of findings with money beside each | **Works** | The check page (`web/app/pages/check.js`) lists findings with the seller-facing rule name, state and amount, and opens the evidence for any finding. |
| Decide and record: claim, hold, write off, with a reason | **Missing** | Decisions exist in the office layer (`src/office/decisions.js`, `confirmations.js`, `signoff.js`) and are tested; there is no product action to record one from a finding. |
| Claim text and client packet from a finding | **Partly** | Evidence and packet generation exist and are strong (`src/report/evidence.js`, `src/package/build.js`); the product shows the evidence text but does not produce or download the packet. |
| Every figure traceable to a row | **Works** | Each finding carries its references, and the evidence panel shows them. This is the most complete part of the product. |

**Verdict.** The accountant can find and read; they cannot yet decide, file, or hand over a packet inside the product.

## 3. The CFO

| What they need | State | Where it stands |
| --- | --- | --- |
| Period totals by cost category with variance | **Partly** | Totals by currency and category are computed (`src/report/summary.js`, `src/office/fee-timeline.js`); no view shows a trend or a variance against a prior period or an expected rate. |
| Drill from a number to the findings that compose it | **Missing** | The link exists in the data, not on any screen. |
| Found versus recovered over time | **Missing** | Nothing aggregates recoveries across periods for a view. |
| A statement of what each number cannot prove | **Works** | The report states its limits per finding and per run (`blindspots.js`, `coverage.js`). This is better than most commercial tools. |

**Verdict.** The raw material for a CFO view exists; the view does not.

## 4. The operations team

| What they need | State | Where it stands |
| --- | --- | --- |
| Event data in | **Partly** | A process event log with a strict schema exists (`src/process/event-log.js`) and events can be derived from the settlement workflow (`src/process/from-settlement.js`). A customer's own event data has no importer. |
| Process discovery and variants | **Works, in data** | `src/process/variants.js` and `analysis.js` produce variants, transitions, waits and rework. No page shows any of it. |
| Bottlenecks, delays, rework, actual versus intended | **Partly** | Waits, rework and slow cases are computed; cause attribution and an intended-process comparison are not built. |
| A usable experience | **Missing** | There is no Process Intelligence page at all. |
| Correct ordering of same-instant events | **Defect, narrow** | Three things and nothing else, measured on this tree with `node tools/process-ordering-probe.mjs`: the output never names the same-moment group or the convention it used (fact 4: the words say two activities happened "together", nothing says the order inside that group is unknown); rework misses a repeat at the same moment (fact 2a: no rework entry); and a repeated activity at one moment is indistinguishable from a single one (facts 2b, 2c: the second line leaves no trace in the path and no repeat count exists), where the same activity at two moments is rework and does show (fact 3a). **Not affected, measured:** durations. A wait is the difference between the moments two steps share, so it cannot depend on the order of lines inside a step - 4000 ms each way (facts 1d, 1e) - and two different activities at one moment are one variant in either line order (facts 1a, 1b). **Unmeasured, the other lane's to confirm:** their fix makes a same-moment repeat its own step, so a case that repeats an activity at one moment would become a different variant from one that does not. |

**Verdict.** For this user the product is a library, not a product.

## 5. The company owner

| What they need | State | Where it stands |
| --- | --- | --- |
| One page: what was found, what it is worth, what needs a decision | **Missing** | There is no such page. The nearest thing is the report markdown, which is written for a seller, not for an owner. |
| Approve with one action, see who approved | **Partly** | Sign-off and sealing exist in the office layer; no product surface. |
| Assurance the numbers came from their own data | **Works** | File hashes, declared-versus-consumed bytes and the audit trail are in place. |

**Verdict.** Nothing to show this person today.

## 6. The auditor

| What they need | State | Where it stands |
| --- | --- | --- |
| Any number walkable to its rows | **Works** | Evidence per finding, with references and stored text. |
| The calculation shown | **Works** | Each finding carries its formula in words and the rows it used. |
| Rule version and input hashes | **Works** | Recorded in the report and the packet manifest. |
| Who changed what and when | **Works** | Audit log and journal (`src/server/journal.js`, `audit.js`). |
| An offline-verifiable package | **Partly** | `src/package/build.js` builds it and re-reads every file against its hash; the product does not offer it. |
| Explicit statement of what is not proven | **Works** | Per-run and per-finding limits, plus a stated list of what the tool cannot see. |

**Verdict.** The strongest of the six: an auditor would find the evidence chain credible today, if they could reach it through
a surface rather than through the code.

---

## The four gaps that matter, in order

1. **Nothing connects.** The engine, the office layer, the process layer and the packaging each work and none of them meet a person in one journey. What it costs the client: he cannot demo the product he has commissioned - every capability he could show is a screen that stops where the next one would start. This is the client's own sentence - modules that never talk to each other - and it is accurate.
2. **No decisions in the product.** Findings can be read and cannot be acted on. What it costs the client: they cannot sell a monthly subscription for a product that finds money and cannot act on it, and he cannot answer "what happened to that finding" without a person reading code.
3. **Process Intelligence has no surface and one narrow ordering defect.** What it costs the client: half of the platform they described does not exist to a buyer, so the pitch is a fee auditor with a promise attached. The defect itself costs no number: no wait moves with the order the lines arrive in (measured, `node tools/process-ordering-probe.mjs`, facts 1d and 1e). What it costs is silence about its own reading - the view groups events that share a moment without saying that the order inside the group is unknown, and a charge repeated at that same moment is reported as if it happened once. The second half of the product's promise is not delivered at all.
4. **The Core is Amazon-shaped.** What it costs the client: they cannot answer a second industry's question without a project, so every new customer type is a rebuild rather than a sale. 145 of the 207 files under `src/` name Amazon, marketplace or Seller Central (measured: `grep -rliE "amazon|marketplace|seller central" src/ | wc -l` against `find src -name '*.js' | wc -l`). A connector boundary, a neutral tabular reader and one generic CSV connector now exist (`src/connectors/`, proved on a file that is not Amazon-shaped by `node tools/connector-demo.mjs`), so the first second-source is possible; the Core still has no second caller, so nothing above the reader is neutral yet.

## What is genuinely strong and should not be rebuilt

- The money rules: integer minor units, no cross-currency addition, unknown never becomes zero, refused rather than rounded.
- The evidence chain: per-finding references, stored text, calculation, and stated limits.
- The refusal behaviour: an unreadable or ambiguous file is refused with a reason rather than half-checked.
- The identity work: one definition, built from fields, with collision tests.
