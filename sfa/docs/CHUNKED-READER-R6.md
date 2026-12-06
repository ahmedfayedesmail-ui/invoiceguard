# Chunked reader (Round 6, workstream B1): acceptance contract

Status: acceptance contract, Integration Lead, round 6. Approved by the client in their 2026-12-02 message on their verified channel (relayed verbatim by the main agent: "Chunked/streaming reader for 1M+ rows is APPROVED, with proof of equality vs full reference processing, boundary handling, no complete-looking report if a chunk fails, idempotent re-runs"). This file is the contract the B1 build is judged against. Where it conflicts with `ARCHITECTURE-V2.md` or `SECURITY.md`, the conflict is named and left for the client, not resolved here.

## 1. What exists today

The page transfers file bytes to a worker; the worker decodes each file to one full string and `runAudit` parses every row into memory (`src/runtime/worker-core.js`, `src/engine/derive/load.js`). Memory is measured at about 7.5x the text size, so the declared limit is 60 MB of inputs (about 330k rows, `src/runtime/budget.js`). The limit is a feature: it is declared to the seller before the run and refused loudly, never discovered by a crash. Any chunked design keeps that property at its new numbers.

## 2. Requirements (from the client, verbatim in meaning)

1. Process inputs in bounded chunks so one run covers 1M+ rows.
2. Proof of equality vs full reference processing: the AuditReport from the chunked path is byte-identical to the AuditReport from the current reference path on the same inputs.
3. Boundary handling: chunk splits may fall anywhere, including inside a quoted multiline record, a CRLF pair, a UTF-8 multi-byte sequence, or a UTF-16 file. Records and physical line numbers come out exactly as the reference reader produces them.
4. If any chunk fails, there is no complete-looking report. The run refuses loudly, names what happened, and states that nothing was checked.
5. Idempotent re-runs: the same inputs through the chunked path any number of times give the same report, and a re-run after a mid-stream failure is a fresh run, never a resume that merges partial state.

## 3. Acceptance harness

`node sim/equal.mjs FROM TO` is the gate. It generates the seeded fleet cases (all overlays, including split, truncatedTail, badSummary, dupImport), runs the reference path and the candidate path, canonicalizes both AuditReports (object keys sorted), and requires byte-identical JSON. It exits 1 on the first divergence with the case id and overlay. Today the candidate slot runs the reference twice; B1 plugs the chunked entry point in there. Acceptance is the full 10,000-case corpus identical, not a sample.

Additional required evidence from B1:
- Memory: peak RSS measured at 1M+ rows, with the same measurement method as `docs/PERFORMANCE-R5.md`, and the new declared limit derived from measurement, not asserted.
- Determinism: the harness run twice on the same range, identical output both times (idempotency).
- Failure injection: a chunk made to fail mid-stream produces the loud refusal, and no partial or complete-looking report object exists after it.

## 4. Non-negotiables carried over

- Nothing is guessed: what a chunk cannot read is counted and reported, exactly as the reference counts it.
- Line references in findings keep their meaning: `line` stays the 1-based physical line of the source file, across chunk boundaries.
- The cross-file rules in `derive/load.js` (settlement split across files, duplicate import detection, repeated order lines) must produce identical outcomes when rows arrive in chunks; their current behaviour is part of the equality proof, not something to redesign.
- The declared-limit sentence shown before a run (`limitSentence` in `src/runtime/budget.js`) is rebuilt from the new measured numbers, so the page, the refusal messages and the docs cannot disagree.
- No verdict words in any new UI text; the refusal language follows the existing pattern ("Nothing was checked").
