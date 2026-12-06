# The platform as it stands: what a person does, and what holds it up

Written for one reader: the owner of a small accounting office with several clients. Every step below says what a person sees, what
happens behind it, and whether it is built, built and tested, or not built at all. Nothing here is a plan dressed as a feature.

States used in this document:

- **Built and tested**: the page or route exists, and tests in this repository fail if it stops working. The test file is named.
- **Built, not proven on a real file**: the code path exists and is tested on files the app generates itself. No real seller file has
  been run through it in this repository.
- **Prototype**: a page exists with synthetic demo data and is not connected to any client record.
- **Not built**: it does not exist. Do not tell anyone it does.

## 1. The working day, step by step

### 1.1 Set up the office and its people

| What the person does | Where | State |
| --- | --- | --- |
| Sign in with a name and a password set through an invitation | /login, /invite | Built and tested (test/server/login.test.js, invites.test.js) |
| See the organization, its client count, and every client at a glance | /admin | Built and tested (test/server/admin-ui.test.js, overview.test.js) |
| Add a person: they get an invitation and set their own password | /admin/users | Built and tested (admin-ui.test.js, invites.test.js) |
| Give a role: what a person may do (see, record decisions, approve, export, import, manage, assign, configure) and where (the whole organization or one client) | /admin/roles, /admin/users | Built and tested (admin-ui.test.js, permissions tests) |
| Group clients into a team | /admin/teams | Built and tested (admin-ui.test.js) |
| Read the audit log | /admin/audit | Built and tested (audit.test.js, admin-ui.test.js) |

Every one of those actions goes through one route table (src/server/authz.js). A route that is not in the table is not served, and a
route without a declared action and scope stops the server at import time. A refusal is written to the audit log; a person who may not
see a client gets the same answer as a person asking about a client that does not exist.

### 1.2 Add a client

Clients are added from /admin/clients. A client is the unit everything else hangs on: a check, its findings, the decisions recorded
against them, and the evidence behind each one.

### 1.3 Get a seller's file checked

Two ways, and they differ in what they prove:

1. **On the client's page** (the way that works today): choose the settlement files and, if there is one, the Fee Preview file. The
   app reads them on this computer, runs the engine and the rule pack, and writes the result into that client's record together with
   an evidence pack. Nothing is sent anywhere. Built and tested (test/server/check-run.test.js, admin-ui.test.js CR-UI-1..5,
   CR-HTTP-1), but **not proven on a real seller file**: the tests use files the app generates itself.
2. **A report file made elsewhere**: the standalone page at /auditor runs the same engine in the browser and writes a report file; the
   client page can take that file and keep it in the record. Built and tested (admin-ui.test.js UXR8-H1).

What the app refuses, in words, instead of guessing: a file over the declared limit (60 MB and about 330,000 rows for one run), a file
that is not a settlement report, a settlement set whose own summary does not add up (findings are held, not counted), and the same
order lines uploaded twice. A refused run writes nothing.

### 1.4 Understand what the check found

The client page shows, in this order: the period the files cover; the money the check found, one row per currency (ready to claim,
needs review, estimate only, each counted on its own and never added to another); then the findings, each with the sentence the check
wrote, the rule in words, its state, and its amount.

Rules that hold everywhere money is shown: an amount that cannot be held exactly is shown as unavailable, never rounded, never zero;
currencies are never added together; an estimate is named an estimate and is never presented as money to claim; a rate-pack figure is
never claimable; a finding that needs review is never counted as claimable. Built and tested (money tests, overview.test.js OV-1..7,
admin-ui.test.js TOT-1, OV-UI-3).

### 1.5 Decide, and leave a trail

For each finding a person records one decision: accept, dismiss, defer (stays open), note, or mark filed outside. The decision in
force is the last one recorded, and the whole history stays in the record with who recorded it and when. Built and tested
(admin-ui.test.js, store tests, permissions tests).

Sign-off as a separate, stronger act exists in the store and the API (POST /api/clients/:clientId/signoff, action approve) but **the
pages do not offer it yet**. That is a gap, not a hidden feature.

### 1.6 Keep the evidence

Every check that finishes on the client page writes an evidence pack: one zip holding the report, the findings, the next steps, the
original lines behind each finding, and a manifest with a hash for every file. The page offers it for download and names the zip's
SHA-256, so what a person sends to a client can be checked against what the record holds. Built and tested (check-run.test.js CR-1,
CR-2, admin-ui.test.js CR-UI-2, CR-HTTP-1).

The record and the pack cannot disagree: the stored report is the pack's own report.json, parsed back.

### 1.7 Take a copy of a client's record

/api/clients/:clientId/export returns the client's findings, decisions and who made them, with the export action required. Built and
tested (api tests, import-export tests). The .sfaws workspace import and export module exists and is tested, but **no route serves it
yet**: it cannot be reached from the app.

## 2. How the parts fit

    browser (no script on the admin pages)
      |
      |  form post, CSRF token bound to the session
      v
    src/server/http.js        one loopback server; reads a body as bytes on the check route only
      |
      v
    src/server/authz.js       the route table: action + scope, default deny, refusals audited
      |
      +--> src/server/admin-ui.js   server-rendered pages: overview, clients, findings, decisions, evidence, people, roles, audit
      +--> src/server/api.js        the same answers as JSON, for the pages and for a program
      +--> src/server/check-run.js  upload -> budget check -> decode -> engine -> evidence pack -> record
                |
                +--> src/runtime/budget.js   the declared limits, checked on the bytes before anything is decoded
                +--> src/ingest/             decoding (UTF-8, Windows-1252, UTF-16, Shift-JIS), settlement parsing, Fee Preview
                +--> src/engine/             the rules (D1..D10) and the rule pack: deterministic, same input same output
                +--> src/report/             claim states, totals per currency, report.json, findings.csv, evidence, manifest, zip
                +--> src/office/             the office record: decisions, sign-off, permissions, findings keys
      |
      v
    data directory (outside the repository): registry, credentials, audit log (hash-chained), office entries, reports.json,
    evidence/<organization>/<client>/<run>.zip

Two writers matter: the office store has one writer and persists atomically after each commit, and a check run writes its evidence
pack first and the record second, so a record that offers a pack has one.

## 3. What is prototype only, and what is not built

- **Process Lens** (src/office/process-lens.js): a tested pure module that turns office events into a process view. Its pages under
  web/office/ are **prototypes with synthetic demo data** and are not connected to any client record. The server's decisions
  (accept, dismiss, defer, note, mark filed outside) are not mapped onto the lens's own events, and the definitions of "received" and
  "reopened" are still open with the owner. Nothing in the admin product claims a process view.
- **Portfolio, queue, attention and sign-off screens** under web/office/: prototypes on demo data. The signed-in product's own
  overview (1.1) is the real, tested version of the first of those.
- **A person's own "my work" list** (what is waiting for me, across clients): **not built**. The office overview shows the whole
  office; it does not answer "what is mine to do now".
- **Structured e-invoices** (an output other than PDF): **not built**, and not started, because it is a scope decision for the owner.
- **Multi-machine or networked use**: **not built**. The server binds loopback only; one installation, one machine.
- **Unbounded refusal log growth**: a recorded pre-network blocker, not addressed.

## 4. What the words mean here

- The engine is called the Settlement Fee Auditor inside the engine and the rule pack; the admin product is called InvoiceGuard.
- Reality levels, unchanged from wave 5.1: the product is **Local Single-user**; the process view is **Tested with Known Contract
  Discrepancies**; nothing in it is **Security Verified** by an outside party, and nothing here says it is.
- Every claim in this document is backed by a test file named beside it. The gate that runs them all is tools/gate.mjs.
