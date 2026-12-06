# Preliminary Component Review — PaddleOCR (#18)

**Review status:** PRELIMINARY — research only; no source copied, no package installed, no model downloaded, no upstream tests or InvoiceGuard benchmark executed.  
**Review date:** 2026-12-06  
**Source cut-off:** 2026-12-06  
**Reviewer status:** Agent-assisted source inspection; independent engineering, security and legal sign-off remain outstanding.

## A. Identity

- Candidate ID: 18
- Project: PaddleOCR
- Canonical upstream: https://github.com/PaddlePaddle/PaddleOCR
- Maintainer/project: PaddlePaddle; upstream repository is active.
- Reviewed ref: `main` at immutable commit `5cf92330404ea5860077b488557bdce2268e980e` (latest commit inspected; authored 2026-12-03).
- Exact inspected paths: `LICENSE`; `pyproject.toml`; `requirements.txt`; `README.md`; `docs/version3.x/model_list.md`; `ppstructure/layout/README.md`; `ppstructure/kie/README.md`.
- Intended capability: OCR text detection/recognition, document layout and optional key-information extraction (KIE) from invoice/document images.

## B. Proposed use

- Acquisition path under consideration: DEPEND behind a replaceable Python worker for a narrowly selected OCR/layout route; no source vendoring in this review.
- Proposed boundary: local OCR worker returns text spans, boxes, language/model metadata and per-field extraction candidates. InvoiceGuard retains its own mapping, evidence, reconciliation and deterministic validation.
- Commercial/hosted SaaS use is intended for InvoiceGuard; model-weight and module-specific rights must be cleared before use.
- No third-party cloud inference or AI transmission is enabled by implication.
- Why evaluate: OCR and layout options may help scanned invoices and tables where plain text/PDF parsers fail.
- Existing overlap: InvoiceGuard owns invoice semantics and financial truth; OCR is only an upstream extraction stage.
- Expected measurable benefit: improved OCR character accuracy, invoice field exact match, table reconstruction and human correction rate across Spanish/EU documents.

## C. License and provenance

- Root repository `LICENSE` is Apache License 2.0. The inspected `pyproject.toml` also declares Apache License 2.0 for the PaddleOCR package.
- Apache-2.0 permits commercial use and distribution subject to its conditions, preserving the license/NOTICE and handling any applicable NOTICE material. It includes the license's contributor patent grant and termination terms; it does not grant trademark rights.
- Important scope exception: the inspected `ppstructure/kie/README.md` states in its own License section that “the content of this project itself” is licensed under **CC BY-NC-SA 4.0**. The relationship between this KIE-specific declaration and the root Apache license is not resolved by this preliminary review. Treat the KIE subproject, examples and associated material as **HOLD** until upstream confirms exact file-level scope and rights. Do not copy KIE code/content/assets or use its sample corpus in a commercial product on the strength of the root LICENSE alone.
- The model catalogue lists model names, metrics, configs and external model-download links; it does not provide a per-weight commercial license inventory. Every selected inference/training weight must be separately pinned and its model-card, data provenance and commercial terms reviewed.
- The KIE README references XFUND, a separately hosted invoice dataset and a composite ID-card dataset. Each dataset has independent terms and potential personal-data restrictions. None is approved as a benchmark corpus by this review.
- Runtime dependencies are not limited to the PaddleOCR repository. The inspected package metadata requires `paddlex[ocr-core]>=3.8.0,<3.9.0`, PyYAML, requests, aiohttp and typing-extensions; optional extras add document parser, IE and translation dependency groups. The root requirements file also lists additional imaging/scientific packages. No transitive dependency license scan or complete PaddleX review was run.
- Exact notices for dependent libraries, configs, model assets and optional modules remain unverified.
- Rights status: **NOT CLEAR for product integration**. Root package code appears Apache-2.0; KIE content, model weights, datasets and transitive dependencies remain separate review gates.

## D. Security and maintenance

- Latest meaningful upstream commit inspected: 2026-12-03; repository was active at review date.
- The README describes local CPU/GPU use. Model weights are downloaded separately from external hosting URLs; download integrity, provenance and model-specific terms need to be recorded per selected artifact.
- The dependency surface includes PaddleX and OCR/image-processing packages. The installation and model-loading paths, transitive dependencies and native libraries were not security-audited.
- Threats: malicious image/PDF inputs, parser/native-library vulnerabilities, archive expansion, decompression and image-dimension bombs, CPU/GPU exhaustion, unverified model artifacts, dependency confusion and accidental external calls.
- Required containment: isolated least-privilege Python worker, no secrets, deny-by-default egress apart from controlled model acquisition, pinned package hashes, pinned model digests, file/page/time/memory limits, temporary-file deletion and explicit OCR model/config allowlist.
- No current CVE/advisory sweep, malicious-input test or runtime threat test was completed.

## E. Engineering validation

- Language/runtime: Python >=3.9 according to inspected package metadata; not a native Node.js dependency.
- Compatibility path: separate Python worker; PaddleX/Paddle runtime and optional native/GPU libraries add deployment and patching cost.
- Build reproduced: NO.
- Upstream tests run: NO.
- InvoiceGuard tests/benchmarks run: NO.
- Upstream KIE performance note references a V100 GPU, CUDA 10.2, cuDNN 8.1.1 and TensorRT 7.2.3.4; those figures do not establish performance on our infrastructure or accuracy for Spanish/EU invoices.
- Benchmark corpus must be rights-cleared and synthetic/authorized. Stratify digital vs scanned invoices, Spanish/Catalan/English, low-resolution scans, rotated pages, VAT breakdowns, line-item tables, credit notes and multi-page documents.
- Required metrics: character/word accuracy, field precision/recall/exact match, bounding-box alignment, table reconstruction, confidence/abstention, correction rate, CPU/GPU latency, memory and failure isolation.
- OCR/KIE output is advisory. It cannot set ACCEPTED/ISSUED, post financial entries, update marketplace invoice status or release a HOLD.

## F. Decision

- Gate state: **LICENSE-REVIEW**
- Decision: **P0 CORE-OCR BENCHMARK CANDIDATE; KIE MODULE AND DATA HOLD; NOT APPROVED FOR COPY OR PRODUCT INTEGRATION**.
- Rationale: potentially useful OCR/layout capability and permissive root package license, but model-weight terms and downstream package/dependency scope remain open; KIE's own CC BY-NC-SA notice creates a material commercial-use blocker for that area.
- Blockers: clarify KIE file-level license scope; review PaddleX exact release and dependency SBOM; clear each model's commercial terms and digest; inspect install/build scripts and native libraries; security scan; validate on an authorized Spanish/EU invoice corpus; independent review.
- Owner decision required: any paid model, external inference provider or customer-data transmission.
- Next trigger: after the smallest OCR-only dependency set and chosen model artifacts receive exact rights/security review.
- Evidence: upstream commit and inspected paths listed in section A; no third-party source is copied by this review.
- Rights status: **NOT CLEAR**.

## G. Copy/adaptation manifest

No source copied or adapted. No local implementation file is derived from PaddleOCR in this review.

| Upstream path | Upstream blob SHA | Local path | Change summary | Notice preserved? | Reviewer |
|---|---|---|---|---|---|
| N/A | N/A | N/A | No copy | N/A | N/A |

## H. Sign-off

- Engineering reviewer: pending
- Security reviewer: pending
- License reviewer: pending
- Product owner: pending
- Date: pending
