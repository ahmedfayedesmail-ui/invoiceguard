# Testing one real Settlement file, with the client's consent

Status: a plan only. Nothing here has been run. Real-file accuracy is NOT claimed anywhere in this repo and stays unclaimed until the steps below are done and written up.
The client has no seller account and their job files are off limits. This plan applies only to a file from a different, willing seller who agrees in writing first.

## 1. Before the client sends anything

1. The client agrees in writing to: one file, one person (the client) looking at it, used only for this test, deleted afterwards. The client (not an agent) makes the contact. No agent contacts the client, and no agent opens a seller account.
2. The client picks the file: one Settlement Report (flat file V2 or the TSV/CSV the product accepts), any one marketplace and period.
3. Ask the client for their OWN known answers if they have them, for example a fee reimbursement they already received or a dispute they already filed, with the amounts. This is the only source of ground truth. Without it the run can only test the product's honesty, not its accuracy.
4. The client runs the product themselves on their own machine, offline (airplane mode is fine): open web/index.html through a static server on localhost. The file never leaves that machine and is never committed, pasted into chat, or given to an agent. Agents only see numbers and wording the client or the client chooses to copy out after reading them.

### Added after review (security and QA)

- Consent also covers the buyer data a Settlement file can carry (order ids, sometimes buyer-related identifiers) and the seller's own check that sharing the file does not break their Amazon terms. The client confirms both in writing.
- Before the file is sent, the client checks it themselves: which columns it has, whether any column holds buyer data, whether anything else is in it. Ask for the column list first (names only), not the file.
- Only after that check, and only if the client is comfortable: we do not ask them to redact rows or blank out columns. The file is read once, on the client's machine, and deleted afterwards; the product itself refuses to keep or send anything (CSP connect-src 'none'). Redacting is the client's choice, never a request from us, and the column check above comes first.
- Even a small seller can be recognised from marketplace + period + counts. Treat those three together as identifying. Nothing derived from the file leaves the client's machine except counts and totals, and only after the client agrees to those exact numbers.
- Use a fresh browser profile with no extensions, a scratch folder outside the repository, and serve the page on 127.0.0.1 only (not all interfaces).
- Pin the exact commit, a clean tree and a green gate run before the file is opened. The page banner and limit sentences must still be true on that commit; if one is not, fix it first.
- Who contacts the seller is a decision for the client: contacting them personally exposes the client personally, while using a brand identity does not. This plan does not decide it.

## 2. What exactly to verify (in this order)

A. Reads the file at all. Does the product accept it or say plainly why not? Record: accepted or refused, the sentence shown, the format it detected. A refusal on a valid file is a finding, not a failure of the test.
B. Nothing lost silently. Compare the product's row count and per-currency totals with the client's own totals (sum of amount columns in the client's spreadsheet). They must agree to the minor unit, or the product must say which rows it held out and why.
C. Columns. For every column the product says it did not read, check it against the file header. Any column that matters for money and was ignored is a finding.
D. Each finding the product raises, one by one: open the evidence CSV row, find the same row in the original file, and check amount, SKU, order and date match verbatim. Mark each finding as one of the two defined outcomes, "matches its rows" or "does not match its rows", or as "unknowable from the file" (the definitions are below, just before section 3).
E. Money words. Check that a detected amount, an estimate and a claimable amount are never confused on the page, and that no amount is called claimable unless the client confirms the rule behind it. Rate-pack money is never claimable (existing rule).
E2. Needs review and the filing route. For every finding shown as needs review, check that the page names the specific reason, that its amount is not in any claimable total, and that no filing file or claim text exists for it. Then check the store: only a file whose own store name is the US store may show claimable money, and only with a covering Fee Preview row for the same SKU and store, same currency, finite measurements above zero. A file from any other store must read needs review ("No documented filing route is verified for this store yet"). Record any finding that reads claimable without all of these as a failure of the product. Also record how many findings were held, by reason, and ask the client whether each held reason is true for their file (a hold that is wrong is a finding too).
E3. Totals by state. Compare the three totals (claimable, needs review, estimate only) with the client's own view of which charges they would file. The sum of the three must equal the detected total per currency.
F. Misses. Ask the client whether they know of one fee error in this file the product did NOT report. Record it as a miss. A miss rate from one file is an anecdote, never a rate.
G. Honesty of limits. Does the page state the pack-selection limit, the market limit and the file-size limit in words the client understands?
H. Zero network. With the browser's network panel open during the whole run, nothing leaves the page (no requests other than the local static files).

Definitions to use when writing results. "Matches its rows" means the finding's amount, SKU, order and date equal the rows it cites in the client's file. "Is a fee error" means the client (or Amazon) confirms the charge was wrong. Never write "correct" or "wrong" alone: say which of the two is meant. A file the product refuses is reported as refused, with the sentence the page showed, and counts as a finding about the product, not about the file.

## 3. What may be written afterwards

Allowed: "On one real file from one seller, N of M findings matched the file's own rows; K did not match the rows; the product missed J that the client knew about." Plus the exact product head and the file's marketplace and period (no seller identity).
Not allowed: any accuracy percentage, any "works on real data", any claim about other marketplaces, other sellers, or other months. One file cannot support those.
Allowed to copy out of the machine: counts and totals only (row count, finding count, matched/wrong/missed counts, per-currency totals the client has approved). No order ids, SKUs, buyer data, screenshots or exports go to any agent, chat, commit message or issue.
After the run, delete every derived copy: the downloaded outputs and bundle, anything in the browser's downloads, IndexedDB and localStorage for the page, any HAR or screenshot, recent-files lists and backups that picked the file up, and the scratch folder. Check each place, then record that it was done.
Fixes made because of what the run showed are retested on synthetic data only; the real file is not used again without the client's new agreement.
The file is deleted by the client's instruction; the client records that it was deleted. Nothing derived from it is committed unless the client agrees to the specific text.

## 4. What the run cannot show

It cannot show Amazon will accept a claim, that our rule pack is the one Amazon applied, or that the product works for a seller with a different mix of fees. It cannot show that a store without a verified route has a usable one (that needs a documented, primary-source filing route and a real claim outcome), and it cannot show how the file behaves when SKUs differ only by letter case or trailing space across files (these split and produce a miss, not a finding). Those need more files and a real claim outcome.

## 5. Stop conditions

Stop and do not continue if: the client withdraws consent; the file contains something that looks like another person's data beyond ordinary order IDs; the product makes any network request; or the product shows a money figure the client says is wrong. Report it as a finding, fix it on a local branch with a failing test first, and re-run on the same file only with the client's agreement.

## 6. Getting a sample: who, what, how (plan only, nothing sent)

Status: planning text. No message has been sent and nobody has been contacted. The client decides who to ask and sends every message themselves, in their own name.

### Who to ask, in order
1. An independent Amazon FBA seller in Spain, found through the client's own network, who agrees on their own. Preferred, because the Spanish store is the first market the product reads.
2. A gestoria or bookkeeper who serves independent sellers, asked to put the question to one client who is willing. The client, not the bookkeeper, gives the consent: a bookkeeper cannot consent for a client.
Not allowed: any file from the client's job, any account of a third party the client reaches without their agreement, any scraped or bought data, and any request for Amazon login or account access.

### What to request (names only first)
- One Settlement Report in Flat File V2 for one closed settlement period. Ask for the column list first (names only), then the file.
- A Fee Preview report for the same store, if the seller has it. It is optional. Without it the run still tests parsing, totals, needs review and the no-route behaviour; with it the run can also test the estimate and the claim-evidence checks.
- The client's own known answers, if any (a reimbursement they received, a case they filed), with amounts. Without them the run tests honesty, not accuracy.

### Consent text (draft, English, to be translated by the client, not sent)
"I am building a small offline tool that checks Amazon settlement reports for fee lines that may need a second look. I would like to test it once on one settlement file from you. The test runs on my own computer with no internet use; the file is not uploaded, shared or stored anywhere else, I will be the only person who opens it, and I will delete it and every copy when the test is done, and tell you when that is done. I will not ask for your Amazon login or any account access. Before you send anything, please check which columns the file has and whether it holds any buyer data, and confirm your agreement in writing. You choose whether to remove anything first. Nothing from the test will be used as proof for a claim or shown to anyone as a result for your account unless you read the exact words first and agree. You can withdraw at any time and I will delete the file the same day."
Written consent only (a reply by email or message the client keeps). A verbal yes does not count. The seller also confirms that sharing the file does not break their Amazon terms.

### How it is run
Section 1 and section 3 apply unchanged: the client's machine, offline, a fresh browser profile, 127.0.0.1 only, a pinned clean commit, anonymised working copy, counts and totals only leave the machine, deletion checked place by place. The anonymised copy replaces the seller's identity fields and order ids with stable placeholders, and keeps every column the analysis reads (sku, store, currency, dates, quantities, amounts, descriptions). Anonymising is done by the client on their machine with a script that is committed and tested on synthetic files first, and the client's consent covers it. Run the original and the anonymised copy once each and compare the counts: they must be identical, or the copy is wrong.

### Pass and fail criteria
Pass (for the run, not for the product): accepted or refused with a plain sentence; row count and per-currency totals agree with the client's own totals to the minor unit, or every held-out row is named; no money figure the client calls wrong; every finding matches its rows; every needs-review finding shows a reason the client agrees is true; claimable money is zero unless the store has a verified route; nothing leaves the page; the three totals add up to the detected total.
Fail: a mismatch in totals with no explanation, a figure the client says is wrong, any network request, any claimable amount on a store with no verified route, or a finding that does not match its rows. A fail is a finding to fix locally with a failing test first, then re-test on synthetic data only.

### How the result is described before review
Until the client and the client have both reviewed it, the result is a test note, never proof: no accuracy rate, no "works on real data", no recoverable-money figure, no use in marketing, pricing or a pitch. After review, only the sentence in section 3 is allowed.

### The Fee Preview is not proof of a past fee
A Fee Preview is a current snapshot with no period. A SKU appearing in it does not show a fee charged earlier was wrong. In this product the Fee Preview does three things only: (1) it supplies the item's measurements that a claim asks for; (2) it gives a current estimate that is compared with the latest charged level (an estimate, never claimable); (3) when its expected per-unit fee is at or above the level the file shows after a fee step, it holds that finding in needs review, because the current Fee Preview then agrees with the charge. A Fee Preview row is used only for the same SKU, the same store and the same currency. The historical evidence is always the settlement rows. During the run, record for each finding whether its evidence is historical (rows in the file) or current (the Fee Preview), and report them separately.

### Fallback: a public sample for parser testing only
If no seller agrees, a public or vendor-published sample Settlement file may be used to test that the parser reads the format. It is labelled "parser test only, not real-world validation". It gives no information about fee accuracy, claims or any store, and no result from it is written as validation. It is used only if its licence allows it and it was found without contacting anyone; the client confirms the source.
