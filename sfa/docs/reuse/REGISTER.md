# Reuse register

Every outside component this project studies or uses gets a row here before it gets anywhere near the product. The
register is the record of three things: what we took, what it obliges us to do, and why we took it rather than built it.
A component with no entry does not exist as far as the codebase is concerned.

Owner's licence line, fixed until he says otherwise:

- MIT, BSD (all forms), Apache-2.0, ISC and 0BSD may enter the product, with attribution kept and the licence text stored
  beside the component.
- GPL, AGPL, MPL and every other copyleft are studied, evaluated and recorded here as rejected with the reason, and are
  **not integrated**. A copyleft component that is the only way to do something important comes to the owner as a
  question with the trade-off stated, and waits while the question is open.
- No licence means the code does not exist. Not read, not copied, not "just to see how they did it".
- Transitive dependencies count. A permissive library that pulls a copyleft dependency is a copyleft dependency.
- Nothing leaked, nothing from a closed product. A post on Reddit, X or Stack Overflow grants nothing by itself; only a
  licence attached to the code does.
- A component we adapt deeply is recorded as adapted, with the files changed, so a later reader can tell our code from
  theirs.

Three choices for every component: **Reuse** (use it as it is, limited or no changes), **Adapt** (take it and develop it
deeply into our architecture), **Build** (our own, when nothing available is good enough). The choice is made on quality,
performance, accuracy, security, maintainability and commercial value, never on lines of code saved.

---

## In use

### @tanstack/table-core 8.21.3
- Source: npm, https://github.com/TanStack/table
- Licence: MIT (verified in `sfa/node_modules/@tanstack/table-core/package.json` and its `LICENSE`)
- Version used: 8.21.3, pinned by `sfa/package.json` (`^8.21.3`)
- Part we want: the headless table model (sorting, filtering, column model) under the case and evidence tables
- Files taken or changed: none; it is a declared dependency, not vendored
- Obligations: keep the copyright and permission notice with the dependency; no modification, so no change notice
- Why not build: a headless table model is not our differentiator, and a hand-rolled one would be a second set of
  sorting and column rules to keep correct
- Review: no runtime dependencies (`dependencies` is empty), MIT, licence file present. Last reviewed 2026-12-06.

### puppeteer-core 25.19.0
- Source: npm, https://github.com/puppeteer/puppeteer
- Licence: Apache-2.0 (verified in `sfa/node_modules/puppeteer-core/package.json`)
- Version used: 25.19.0, a **devDependency**: it drives the verification browsers and is not part of what ships
- Part we want: headless Chrome control for the archive-clicking verification runs
- Files taken or changed: none
- Obligations: Apache-2.0 notice and NOTICE file travel with the dev dependency; nothing is redistributed in the product
- Why not build: no reason to write a browser driver
- Review: dev-only, so it carries no shipping obligation beyond the licence text in the dependency tree.

## Studied and rejected

### pm4py
- Source: GitHub, https://github.com/process-intelligence-solutions/pm4py
- Licence: **AGPL-3.0** (verified through the GitHub API: `license.spdx_id`)
- Version: 1,094 stars, last push 2026-12-02, live
- Part we would want: inductive miner, alignments, conformance checking, XES import
- Files taken or changed: none, and none will be
- Obligations if taken: AGPL's network-use clause would require source disclosure for a hosted product
- Decision: **rejected**. It is the reference implementation of our domain and we study its algorithms from its
  documentation and papers, but its code does not enter. Note for the record: pm4wasm and wasm4pm are bindings of the
  same code, so they carry the same licence and are rejected with it.

### ocpa
- Source: GitHub, https://github.com/ocpm/ocpa
- Licence: **GPL-3.0** (GitHub API)
- Part we would want: object-centric process mining (OCEL flattening, object graphs)
- Files taken or changed: none
- Decision: **rejected** as a dependency. Object-centric ideas are studied from the papers.

### OpyenXES
- Source: GitHub, https://github.com/OpyenXES/OpyenXES
- Licence: **NOASSERTION** at the repository (the project describes itself as based on the Java OpenXES, which is LGPL)
- Part we would want: XES reading in Python
- Decision: **rejected** — an unclear licence is not a licence we can rely on, and the family it derives from is LGPL.
  Our runtime is Node, so the value would have been reference only.

### promworkbench/InductiveMiner, bytekid/cocomot, Sero01/reconmatch
- Licence: **none declared** at the repository (GitHub API returns no licence)
- Decision: **does not exist**. Recorded here so the next reader does not go looking again. No file from any of them was
  read or copied.

## Studied, decision open

### pm4js-core
- Source: GitHub, https://github.com/pm4js/pm4js-core (published as the npm package `pm4js`)
- Licence: **BSD-3-Clause** for the repository, **but** `README.THIRD_PARTY.md` records a vendored file under
  **CC BY-SA 2.5**: `pm4js/algo/conformance/heapq.js`, copied from a Stack Overflow answer. The other vendored files are
  HumanizeDuration (Unlicense), intervaltree (Zlib) and numeric.js (MIT). Runtime dependencies: `retus`, `xmldom`,
  `xmlserializer`, `sql.js`, all MIT.
- Version: package 0.0.39, last push 2026-08-18, 40 stars, live
- Part we want: XES and CSV import/export, frequency and performance DFGs, inductive miner, token-based replay,
  alignments on Petri nets and on DFGs, log-skeleton conformance, temporal-profile conformance, ETConformance precision
- Files taken or changed: none yet
- Obligations: BSD-3 attribution for the files we take, plus the CC BY-SA 2.5 file either replaced by our own priority
  queue or avoided by taking only files that do not import it
- Why not build: conformance checking (token replay, alignments) is a large, well-understood body of work; our own
  differentiator is the separation rule and the finding model, not the replay engine
- Review so far: 13 jest test files (`xes_importing`, `csv_importing`, `dfg`, `inductive_miner`, `petri_replay`,
  `petri_evaluation`, `log_skeleton`, `log_filtering`, `log_statistics`, `feature_extraction`, `bpmn`, `visualization`,
  `random_variables`); the vendored third-party list is documented by the author. Written by the PM4Py author.
- Decision: **Adapt**, on a licence-clean subset, and only after the conformance path is read file by file to see which
  files pull in `heapq.js`.

### pathminer
- Source: GitHub, https://github.com/sureshHARDIYA/pathminer
- Licence: MIT, TypeScript, 1 star, last push 2026-11-05, 2.2 MB
- Part we would want: a React/TypeScript page-path view
- Review: one-star project, no evidence of tests in the repository metadata; small
- Decision: **open**, low priority. Visualisation belongs to the design lane, so this is theirs to call.

### mljs/isolation-forest
- Source: GitHub, https://github.com/mljs/isolation-forest
- Licence: MIT, JavaScript, last push 2022-01-26, 2 stars
- Part we would want: isolation-forest scoring for the anomaly work
- Review: small and unmaintained since 2022; the algorithm is short enough to re-derive
- Decision: **open** — either adapt it with tests of our own, or build the forest ourselves. Not decided.

### Ebi
- Source: GitHub, https://github.com/BPM-Research-Group/Ebi
- Licence: MIT, Rust, 20 stars, last push 2026-12-04
- Part we would want: stochastic process mining (stochastic Petri nets, stochastic alignments)
- Review: not our stack (Rust); would need a binding to be usable from Node
- Decision: **open**, studied for method, not for code.

## Data engineering and ingestion (studied, candidates)

### csv-parse (node-csv) — MIT, 4,291 stars, last push 2026-11-09
- Part we would want: CSV parsing with quoting and streaming. **Decision: candidate**, likely Reuse.
### PapaParse — MIT, 13,614 stars, last push 2026-11-12
- Part we would want: CSV parsing in the browser for a file the user drops in. **Decision: candidate**, Reuse.
### DuckDB — MIT, C++, 43,783 stars, last push 2026-12-05
- Part we would want: an analytical engine for large logs. **Decision: open** — a native binary in the package is a
  deployment cost we have not decided to pay.
### Apache Arrow — Apache-2.0, last push 2026-12-05
- Part we would want: a columnar in-memory format between ingestion and analysis. **Decision: open.**
### pyod — BSD-2-Clause, Python, last push 2026-11-22
- Part we would want: reference implementations of anomaly detectors. **Decision: reference only** — Python does not run
  in our product, so nothing is taken; the algorithms are read from the papers.

---

## How a row is added
1. Find it: GitHub, GitLab, Codeberg, Reddit, X, Stack Overflow, papers, vendor SDKs and official repos.
2. Read the code, not the README: what it does, how mature it is, what its tests assert, where it is weak.
3. Read its licence and the licences of everything it pulls in, including vendored files.
4. Decide Reuse, Adapt or Build, and write the reason down here.
5. If anything is taken: record the commit, the files, and the obligations, and store the licence text beside it.

Last updated: 2026-12-06 (first commit of this register).

## 76-row audit table (snapshot)

The consolidated audit table is `sfa/docs/reuse/AUDIT76-merged.md`, committed unedited at 12b5c6b (sha256 d01397f18e7da005093807b928d9ead8ca868b2cbba87f03a48d503f9b98633c; earlier issues stay in history). It is a snapshot at that commit, not a live document: its open rows will move, and a changed row comes back from the lane that owns it as a new issue, never as an edit in the tree. Rows 27, 28, 58, 63 and 64 are marked there as relayed, not yet confirmed directly by the owner.

Notices for what the app actually ships are in `sfa/THIRD-PARTY-NOTICES.md`. A component is listed there only when it is in the shipped tree.

A table signed off twice still had nine defects that a third reader found in one pass (rows 31, 33, 40, 42, 43, 44, 45, 51, 72, corrected at 39d6845). Read every row as a claim to re-check against its source, not as settled.

The table was closed on 2026-12-06 at 12b5c6b (supersedes b525324; the only change is the provenance of five rows, from owner decision to tech-lead decision): 71 of 76 rows decided, 5 open (rows 1, 2, 11, 15 and 44, each a live proposal waiting on product work, not on an audit). Closed means no further edits without a new issue, not that the work is finished.

## Update after the provenance and peer-merge commit (supersedes the counts above)

AUDIT76-merged.md now holds 70 decided, 6 open (rows 1, 2, 11, 15, 33, 44), 0 needs owner. The peer lane's rows 1-16 and 31-52 come from its file at commit a66171ad (sha256 37120ec4b7490414dab61a7605256f405eb5ecfab4941694eaa4ce88696345d0). Row 2 stays open on our side for the new matching lane. Row 33 is open: (b) specific parts, with two conditions (1e3 accepted as a number; a failed parse becomes None, a silent hole on the money path). Row 50 is a tech-lead decision, reference or benchmark only; PyOD was not read or run.

Open items, named so they are not lost:
- Row 31 DuckDB, contradiction, open: the peer's re-run under the full lockdown refused read_csv of a local file, so the row's "works" wording contradicts the evidence. No DuckDB binary is installed here. The row's decision is not changed.
- A trailing unnamed column that carries data is still dropped silently by the ingest readers (the blank-header rule is by position: a trailing run of empty labels reads normally).
- Mutations 4004, 4205 and 4206 and the other re-anchored ones are not counted as covered until the kill table shows them killed.
- The numbers in the lines above that say decided 71 / open 5 are history; the numbers in this section are current.
