# Preliminary Component Review — invoice2data (#19)

**Review status:** PRELIMINARY — research only; no source copied, no package installed, no bundled template reused, no tests or InvoiceGuard benchmark executed.  
**Review date:** 2026-12-06  
**Source cut-off:** 2026-12-06  
**Reviewer status:** Agent-assisted source inspection; independent engineering, security and legal sign-off remain outstanding.

## A. Identity

- Candidate ID: 19
- Project: invoice2data
- Canonical upstream: https://github.com/invoice-x/invoice2data
- Maintainers listed by the project: Manuel Riel, Alexis de Lattre and contributors.
- Reviewed ref: `master` at immutable commit `1e74320e5d88eff33c6cd09ff36ba76ed227ef4a`; release commit message identifies version 1.2.0 and is dated 2026-12-06.
- Exact inspected paths: `LICENSE.md`; `pyproject.toml`; `setup.py`; `README.md`; `tests/test_invoice_template.py`; `tests/test_paddleocr.py`.
- Package metadata: invoice2data 1.2.0; Python >=3.10.
- Intended capability: PDF text extraction with supplier-specific YAML/JSON templates, regex field capture and optional table/OCR backends.

## B. Proposed use

- Acquisition path under consideration: DEPEND behind a replaceable Python worker; do not vendor bundled supplier templates in the first pilot.
- Proposed boundary: local-only extraction adapter receives a file and approved template set, returns raw captured text/fields, template ID/version, page references where available, extraction warnings and errors. InvoiceGuard performs exact normalization and financial validation.
- Commercial/hosted SaaS use is intended for InvoiceGuard.
- Optional AI fallback, template generation with AI and remote Google Cloud Vision must stay disabled unless separately authorized. No customer document may be sent externally by default.
- Why evaluate: the project directly targets invoice extraction, uses relatively small default Python dependencies and offers deterministic supplier-template matching without needing an LLM.
- Existing overlap: InvoiceGuard already has parsers and validation. The tool can only be an optional route for known invoice layouts; it cannot become the canonical parser or financial oracle.
- Expected measurable benefit: reduce manual capture for repeat suppliers with stable formats while maintaining high exact-match precision and explicit abstention for unknown layouts.

## C. License and provenance

- Root `LICENSE.md` at the reviewed commit is MIT, copyright Manuel Riel. It grants commercial use, modification and distribution subject to retaining the copyright and permission notice and disclaimer.
- `pyproject.toml` also declares MIT.
- Root MIT does not automatically clear third-party optional backends, bundled supplier templates, PDFs/images in upstream test fixtures, datasets or dependencies.
- Core declared dependencies are Click, python-dateutil, PyYAML and regex, with Python >=3.10. This is a comparatively small base dependency set, but exact resolved versions and transitive licenses still need a lockfile and SBOM scan.
- Optional dependency groups materially change the risk:
  - `ai` adds httpx for AI fallback/template-generation paths.
  - `googlevision` adds Google Cloud Vision/Storage and is an external document-processing route.
  - `paddleocr`, `doctr`, `ocrmypdf`, Tesseract/Ghostscript and related extras add their own license, model and native-library requirements.
  - `camelot`, `pdfplumber` and `pdfminer-six` have documented mutually exclusive extra combinations due to version conflicts.
- The package includes bundled YAML/JSON templates in its distribution. Their inclusion does not establish that every supplier name, logo, sample, template expression or example dataset may be reused independently in a commercial product. Create InvoiceGuard-owned templates from authorized synthetic/customer-approved examples; do not bulk-copy the upstream template directory without separate review.
- Upstream tests include PDF/PNG fixtures and supplier-specific examples. They were not copied and must not be treated as cleared benchmark data.
- Required notice: preserve MIT LICENSE if code/package is distributed.
- Patent terms: no separate express patent grant is stated in the MIT text reviewed.
- Trademark rights: not granted by MIT.
- No file-level, optional-backend, fixture or transitive-dependency license scan was run.
- Rights status: **NOT CLEAR for product integration** until the selected package extras and shipped template assets are reviewed.

## D. Security and maintenance

- Upstream was active; latest inspected commit is a same-day release commit for 1.2.0 on 2026-12-06.
- The README says the default PDFium backend bundles its engine and requires no system library by default. Optional poppler, OCR and AI paths are separate.
- The README documents a pluggable cascade of pdfium, pdftotext, text, pdfminer, pdfplumber and OCR backends. Every activated backend needs separate patching, license and data-flow review.
- Optional Google Cloud Vision and AI fallback can transmit invoice content to external services. These integrations must be disabled by default and never silently activated by parser fallback.
- Threats: malformed PDFs, embedded/external PDF resources, parser/native-library vulnerabilities, regex catastrophic backtracking, malicious or over-complex templates, resource exhaustion and unintended network use.
- Required containment: local worker with no secrets and deny-by-default egress; file/page/time/memory caps; pinned backend allowlist; regex execution limits or safe test corpus; strict template schema validation; parser failure isolation; temporary-file cleanup.
- No current CVE/advisory sweep or runtime data-flow audit was completed.

## E. Engineering validation

- Language/runtime: Python >=3.10; isolated worker required alongside the Node.js 22 application.
- Core declared dependency footprint is substantially smaller than full document-AI stacks, but selected PDF/OCR extras may add native libraries and GPU frameworks.
- Build reproduced: NO.
- Upstream tests run: NO. Tests were inspected but not executed.
- InvoiceGuard tests/benchmarks run: NO.
- Relevant code-quality signal: the repository has targeted tests for template matching and both old/new PaddleOCR output shapes; this is not proof of InvoiceGuard compatibility or financial correctness.
- Data model concern: README examples show numeric amount output such as `34.73`. Do not accept floating-point money emitted by the package as a financial fact. Retain the original captured string and normalize it with InvoiceGuard's exact decimal/minor-unit parser, explicit currency exponent and locale profile.
- Matching limitation: template/regex extraction is layout-specific. Unknown or changed supplier layouts must abstain rather than use weak fallback guesses.
- Required benchmark: synthetic and rights-cleared invoices stratified by issuer, locale, language, digital/scanned PDFs, template drift, table layouts, negative/credit notes, ambiguous dates, mixed decimal/thousands separators and malformed inputs.
- Required metrics: field-level precision/recall/exact match; per-field abstention; false-positive rate; template drift detection; table accuracy; latency/memory; correction rate; and deterministic replay.
- Extracted fields remain suggestions. No output may set ACCEPTED/ISSUED, post ledger entries, alter marketplace status or release a HOLD.

## F. Decision

- Gate state: **LICENSE-REVIEW**
- Decision: **P0 LOW-COST BENCHMARK CANDIDATE; NOT APPROVED FOR COPY OR PRODUCT INTEGRATION**.
- Rationale: unusually direct fit for deterministic supplier-template extraction and a small core dependency set. Its limitation is that value depends on maintaining supplier templates; it is not a universal semantic invoice model. Floating-point output must never cross the financial boundary.
- Blockers: selected-backend license/SBOM; template asset review; security/data-flow review; local-only deployment proof; exact-money adapter; adversarial regex/PDF tests; InvoiceGuard benchmark; independent review.
- Owner decision required: any external OCR/LLM provider or customer-data transmission.
- Next trigger: first local-only pilot using InvoiceGuard-authored templates and synthetic Spanish/EU invoices.
- Evidence: upstream commit and inspected paths listed in section A; no upstream code or templates are copied by this review.
- Rights status: **NOT CLEAR**.

## G. Copy/adaptation manifest

No source code, sample invoice, test fixture or bundled supplier template copied or adapted.

| Upstream path | Upstream blob SHA | Local path | Change summary | Notice preserved? | Reviewer |
|---|---|---|---|---|---|
| N/A | N/A | N/A | No copy | N/A | N/A |

## H. Sign-off

- Engineering reviewer: pending
- Security reviewer: pending
- License reviewer: pending
- Product owner: pending
- Date: pending
