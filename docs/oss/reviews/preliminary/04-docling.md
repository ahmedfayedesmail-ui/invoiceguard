# Preliminary Component Review — Docling (#17)

**Review status:** PRELIMINARY — research only; no source copied, no package installed, no model downloaded, no upstream tests or InvoiceGuard benchmark executed.  
**Review date:** 2026-12-06  
**Source cut-off:** 2026-12-06  
**Reviewer status:** Agent-assisted source inspection; independent engineering, security and legal sign-off remain outstanding.

## A. Identity

- Candidate ID: 17
- Project: Docling
- Canonical upstream: https://github.com/docling-project/docling
- Maintainer/project: Docling Project; upstream repository is active.
- Reviewed ref: `main` at immutable commit `a0bd0155522ad8d058d78a642f65b7fb4335a652` (latest commit inspected; authored 2026-12-04).
- Package metadata at this ref: `docling-slim` 2.156.0.
- Exact inspected paths: `LICENSE`; `pyproject.toml`; `README.md`; `docs/usage/model_catalog.md`; `docling/models/utils/hf_model_download.py`; `docling/utils/model_downloader.py`.
- Intended capability: local document parsing for PDF, Office, images, layout, table structure and OCR output with page-level structure/provenance.

## B. Proposed use

- Acquisition path under consideration: DEPEND behind a replaceable Python worker; no source vendoring in this review.
- Proposed boundary: InvoiceGuard Node.js 22 API sends an already-authorized file to a resource-limited local worker; worker returns typed extraction candidates, page references, geometry where available, confidence/limitations and explicit errors.
- Commercial/hosted SaaS use is intended for InvoiceGuard; no customer-side redistribution is planned at this stage.
- No external model API or hosted OCR endpoint may receive customer documents by default.
- Why evaluate: broader document-format coverage and layout/table-aware extraction may improve invoice evidence quality, especially scanned and complex PDFs.
- Existing overlap: InvoiceGuard already has document ingestion and financial-validation logic. Docling must remain an extraction adapter; it must not replace invoice validation, reconciliation, evidence lineage or financial-state authority.
- Expected measurable benefit: higher field exact-match and table-structure scores on a rights-cleared Spanish/EU invoice corpus, with lower manual correction rate and retained page/bounding-box provenance.

## C. License and provenance

- Root repository license at the reviewed commit: MIT. The inspected `LICENSE` grants commercial use, modification and distribution subject to retaining the notice and disclaimer.
- The inspected `pyproject.toml` declares MIT for `docling-slim`.
- This is not blanket clearance for every dependency, OCR engine, model, model weight, dataset, font or optional integration.
- The package supports optional feature sets with materially different dependency footprints. The PDF path can include `pypdfium2` and `docling-parse`; local model support includes PyTorch, torchvision, `docling-ibm-models`, Accelerate and Hugging Face Hub; VLM support can add Transformers, timm, open-clip, PEFT, qwen-vl-utils and platform-specific MLX. OCR engines are separately optional (RapidOCR, EasyOCR, Tesseract/tesserocr, etc.).
- `uv.lock` exists upstream, but no full license/SBOM scan of the transitive dependency graph was run for the proposed InvoiceGuard install extras. Exact resolved versions and notices must be locked and scanned before approval.
- Model terms are independent. The reviewed model catalogue explicitly states that the `datalab-to/surya-ocr-2.5` model weights use a modified OpenRAIL-M license and describes eligibility restrictions (research/personal use and organisations under USD 5M funding or revenue); it directs users to the model card before commercial use. This is a model-specific restriction, not the Docling code license. Do not enable that preset until its exact model-card terms and InvoiceGuard's eligibility are reviewed.
- Other VLM/OCR model presets also require their own model-card and weight-license checks. A model name in Docling's catalogue is not proof of commercial rights.
- Required root notice: retain the MIT LICENSE and required attribution for any distribution.
- Patent grant: no separate express patent grant is stated in the MIT text reviewed.
- Trademark permission: not granted by the MIT license.
- No per-file license scan, model-asset inventory, font inventory, dataset rights review or license scanner was completed.
- Rights status: **NOT CLEAR for product integration**. Root code appears MIT-licensed; selected dependency/model bundle is not yet cleared.

## D. Security and maintenance

- Latest meaningful upstream commit inspected: 2026-12-04; repository was active at review date.
- The README describes local execution and air-gapped use as supported capabilities, but this must be enforced by our deployment configuration rather than assumed.
- The model downloader fetches model snapshots from Hugging Face. The inspected helper defaults `trust_remote_code=False`; when remote code is enabled it warns on moving/unpinned revisions and can refuse them through `DOCLING_SECURITY_REFUSE_UNPINNED_REMOTE_CODE`.
- The model catalogue documents at least one Nemotron Parse path where Transformers executes code from a model repository and requires an explicit `trust_remote_code=True` opt-in; the documented revision is pinned. InvoiceGuard should forbid this path by default and permit it only after a separate reviewed exception.
- API-based VLM engines are optional but would transmit page content outside the local worker. They must remain disabled unless the owner explicitly authorizes the provider, data scope, retention and purpose.
- Threats: malicious PDFs/Office archives, parser CVEs, decompression bombs, pathological page dimensions, CPU/memory exhaustion, model-download substitution, untrusted remote model code and accidental external transmission.
- Required containment: non-root worker, no secrets, deny-by-default egress, read-only base filesystem, private temporary directory, malware/parser limits, page/file/time/memory caps, process isolation, patched pinned dependencies and deletion of temporary artifacts.
- No current CVE/advisory sweep or runtime threat test was completed.

## E. Engineering validation

- Language/runtime: Python >=3.10 according to inspected package metadata; not a native Node.js dependency.
- Compatibility path: a separately pinned Python worker is technically possible, but adds runtime/container, patching, memory and operations burden.
- Build reproduced: NO.
- Upstream tests run: NO.
- InvoiceGuard tests/benchmarks run: NO.
- Proposed benchmark: digital PDF, scanned PDF, mixed page, Spanish/Catalan/English invoice, multi-tax invoices, credit notes, tables with line items, rotated pages, low-quality scans, malformed/untrusted files and large-page documents.
- Required metrics: field-level precision/recall/exact match for supplier, tax ID, invoice number, dates, currency, net/tax/gross, tax breakdown and line items; table cell alignment; bounding-box/page provenance; confidence calibration; abstention; correction rate; latency and peak memory on fixed CPU and GPU hardware.
- Extraction results remain suggestions. No output may mark an invoice accepted/issued, post a ledger entry, close a claim or release a HOLD.

## F. Decision

- Gate state: **LICENSE-REVIEW**
- Decision: **P0 BENCHMARK CANDIDATE; NOT APPROVED FOR COPY OR PRODUCT INTEGRATION**.
- Rationale: useful document-parsing scope and permissive root code license, but optional dependencies and model artifacts create a separate licensing/security surface. Python worker cost must be justified by measured quality improvement.
- Blockers: exact extras and transitive dependency SBOM; model-specific commercial terms; per-engine/weight licenses; security advisory review; local-only egress policy; reproducible worker build; InvoiceGuard benchmark; independent review.
- Owner decision required: any paid model license, external inference provider or transmission of customer documents.
- Next trigger: after the first isolated, synthetic-corpus benchmark and complete selected-model/dependency license inventory.
- Evidence: upstream commit and inspected paths listed in section A; no third-party source is copied by this review.
- Rights status: **NOT CLEAR**.

## G. Copy/adaptation manifest

No source copied or adapted. No local implementation file is derived from Docling in this review.

| Upstream path | Upstream blob SHA | Local path | Change summary | Notice preserved? | Reviewer |
|---|---|---|---|---|---|
| N/A | N/A | N/A | No copy | N/A | N/A |

## H. Sign-off

- Engineering reviewer: pending
- Security reviewer: pending
- License reviewer: pending
- Product owner: pending
- Date: pending
