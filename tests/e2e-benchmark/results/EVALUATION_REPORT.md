# CaptiveStack — Preliminary Captive Suitability Workflow E2E Evaluation Report

**Evaluation Date:** December 14, 2026  
**Benchmark Client (Synthetic):** Pacific Ridge Civil Infrastructure Ltd. (British Columbia Heavy Civil Construction — `$85.2M` CAD revenue, 220 FTE, 75 commercial vehicles, `$18.2M` contractors equipment, `$952,500` current annual commercial insurance premium, 7 policy years PY 2019–PY 2025)  
**Test Seed:** `SEED = 20261214` (100% deterministic, reproducible)  
**Execution Mode:** Isolated local test environment (in-memory SQLite D1 shim initialized from `drizzle/0000`–`0004`, in-memory R2 store, local PyMuPDF `/parse` service, local Ollama `qwen2.5:14b` via `agent_configs` override; **zero production D1/R2 records modified**)

> **Synthetic Data & Professional Review Disclaimer:** All client financials, policies, endorsements, and 330 claims are entirely synthetic and generated solely for software and AI-agent benchmarking. Synthetic test outcomes do **not** establish a professionally valid captive suitability recommendation. Any real captive suitability or feasibility conclusion requires independent review by a licensed insurance broker, qualified casualty actuary, captive manager, and tax/legal counsel.

---

## 1. Executive Scorecard

| Dimension | Clean Variant | Challenging Variant | Ground Truth / Target | Status |
| :--- | :---: | :---: | :---: | :--- |
| **Total E2E Execution Time** | 598.2 s (9m 58s) | 496.4 s (8m 16s) | — | Slow (2× 307s fetch timeouts) |
| **LLM Calls / Failures** | 12 calls / 2 failed | 12 calls / 1 failed | 0 failed | **Failed** |
| **Total Tokens (In / Out)** | 36,990 (19,346 / 17,644) | 36,780 (21,667 / 15,113) | — | Measured |
| **Actual Local Cost / Est. Cloud Cost** | `$0.00` (OpenAI est. `$0.22`, Gemini Flash `$0.05`) | `$0.00` (OpenAI est. `$0.21`, Gemini Flash `$0.04`) | — | Low unit cost |
| **Program Docs Parsed Successfully** | 7 / 9 (77.8%) | 7 / 9 (77.8%) | 9 / 9 (100%) | **Partial Failure** |
| **Policy Recall (7 True Lines)** | 7 / 7 (100%) | 7 / 7 (100%) | 7 / 7 (100%) | **Pass** |
| **DB Policy Rows Created (Duplication)** | 16 rows (**2.29×**) | 20 rows (**2.86×**) | 7 rows (1.00×) | **Critical Defect** |
| **DB Summed Annual Premium** | `$1,537,000` (**1.61×**) | `$2,303,500` (**2.42×**) | `$952,500` | **Critical Defect** |
| **Best-Match Premium / Limit / Deductible Exact** | 85.7% / 85.7% / 85.7% | 100% / 100% / 100% | 100% / 100% / 100% | Mixed (1 doc failed in Clean) |
| **Citation Coverage (Page Ref & Excerpt)** | 100% / 100% | 100% / 100% | 100% / 100% | **Pass** (via doc-parser) |
| **CSV Claims Count** | 330 | 335 (+5 un-deduplicated) | 330 | Clean Pass / Chal. No Dedup |
| **CSV Paid / LAE / Recoveries / Incurred** | `$0.00` delta (Exact) | `+$27,446.38` (5 dups) | `$4,118,228.21` incurred | Clean Pass / Chal. No Dedup |
| **CSV Outstanding Reserve Total** | `$667,562.00` (**`-$99,594.78`**) | `$677,672.00` (**`-$89,484.78`**) | `$767,156.78` | **Critical Bug (`'os'` match)** |
| **CSV LOB Buckets** | 7 canonical | **15 fragmented** | 7 canonical | **Defect (No LOB normalization)** |
| **PDF Loss Run Probe (AI Agent)** | 3 **hallucinated** claims | 3 **hallucinated** claims | 11 large losses / 7 yr summary | **Critical Defect** |
| **Historical Loss Ratio Reported** | **38.28%** (`-37.00 pp`) | **25.71%** (`-49.57 pp`) | **75.28%** (exact 7-yr earned) | **Critical Calculation Error** |
| **Complication Detection Recall (Challenging)** | N/A | 4 / 8 (**50.0%**) | 8 / 8 (100%) | **Weak** |
| **Preliminary Suitability Orchestration** | **Failed** (DB `NOT NULL`) | **Failed** (DB `NOT NULL`) | Structured decision + layers | **Critical Failure** |
| **Preliminary Assessment Report Generation** | Missing (`window.print()`) | Missing (`window.print()`) | Exportable cited report | **Missing Functionality** |

---

## 2. What Worked Correctly

1. **Isolated Schema, Migrations & Multi-Tenant Model (`drizzle/0000`–`0004`):** All five SQL migrations applied cleanly with proper foreign keys, enums, `agent_configs`, `agent_runs`, `agent_tasks`, and `model_usage_logs`.
2. **Document Upload Validation (`src/lib/server/storage/signing.ts`):** `isAllowedDocumentType` and `MAX_DOCUMENT_UPLOAD_BYTES` accepted all 11 synthetic PDFs and CSVs cleanly without false rejections.
3. **Containerized PDF Page-Indexed Parsing (`DOC_PARSER_URL` -> `/parse`):** When `DOC_PARSER_URL` was active, `analyzeInsuranceProgramDocument` extracted page-indexed text (`[Page 1]`, `[Page 2]`, ...) and achieved **100% `sourcePageRef` and `sourceExcerpt` population** across extracted coverages and provisions.
4. **Deterministic CSV Loss-Run Parsing (Partial):** `parseLossRunCsv` in `src/lib/server/analytics/claims.ts` correctly skipped the bottom `Grand Total` carrier summary row and achieved `$0.00` discrepancy on `totalPaid` (`$2,932,967.52`), `totalLae` (`$516,271.79`), `totalRecoveries` (`$98,167.88`), `totalIncurred` (`$4,118,228.21`), and `largeLossCount` (`11`) on the clean dataset — **except for the `outstandingReserve` column-matching bug detailed below**.
5. **Telemetry & Observability Plumbing:** `model_usage_logs` and `agent_tasks` accurately recorded provider, model, input/output token counts, latency, and error messages for every LLM call.

---

## 3. Critical Findings — Categorized by Root Cause

### A. Application Defects (Code & Architecture Bugs)

#### Defect 1 (CRITICAL): CSV Parser Substring Bug Corrupts `outstandingReserve` on Every Loss Run with a `Loss Date` Column
- **Location:** `src/lib/server/analytics/claims.ts:132`
- **Root Cause:** `const idxReserve = findCol(['reserve', 'outstanding', 'os']);` searches CSV headers left-to-right using `.includes()`. Because `"loss date"` (column 2) contains the substring `"os"`, `findCol` binds `idxReserve` to the `Loss Date` column instead of `Outstanding Reserve` (column 7). `parseCurrency("2022-05-14")` then parses the leading year `2022` as `$2,022.00`.
- **Measured Impact:** On the clean 330-claim CSV, true `totalReserve` is **`$767,156.78`**, but CaptiveStack reported **`$667,562.00`** (`330 × ~2022.9`, a **`-$99,594.78`** error), completely corrupting `openReserveRatioPct` and per-LOB reserve shares.

#### Defect 2 (CRITICAL): No Policy Deduplication Across Documents -> Catastrophic Loss Ratio Distortion
- **Location:** `src/routes/workspace/[engagementId]/+page.server.ts:262-282` and `518-521`
- **Root Cause:** Every call to `analyzeDocument` unconditionally `INSERT`s new rows into `insurance_policies` without matching/merging by `(policyNumber, lineOfBusiness, policyPeriodStart)` or distinguishing authoritative policy declarations from broker summaries, endorsements, or historical premium schedules. `normalizeLossRun` then sums `annualPremium` across *all* `insurance_policies` rows in the engagement.
- **Measured Impact:**
  - **Clean:** 7 true policies became **16 DB rows (2.29×)**, inflating `totalAnnualPremium` from `$952,500` to **`$1,537,000` (1.61×)**.
  - **Challenging:** 7 true policies became **20 DB rows (2.86×)**, inflating `totalAnnualPremium` from `$952,500` to **`$2,303,500` (2.42×)**.
  - Combined with Defect 3 below, the system reported a historical loss ratio of **38.28%** (Clean) and **25.71%** (Challenging) against a true 7-year earned-premium loss ratio of **75.28%** — a **37 to 50 percentage-point error** that would completely mislead any captive suitability recommendation.

#### Defect 3 (HIGH): Historical Loss Ratio Formula Uses Current Annual Premium × Years Instead of Historical Earned Premiums
- **Location:** `src/lib/server/analytics/claims.ts:334-337`
- **Root Cause:** `historicalLossRatio = totalIncurred / (options.annualPremium * yearsAnalyzed)` assumes the current year's premium (`$952,500`) applied retroactively across all 7 years (`$6,667,500`), ignoring actual 7-year earned premium (`$5,470,500`, which grew from `$610,000` in 2019).
- **Measured Impact:** Even with zero policy double-counting, this formula understates the true 7-year loss ratio by **13.51 percentage points** (`61.77%` vs `75.28%`) for a growing company.

#### Defect 4 (CRITICAL): PDF Loss Runs Bypass `DOC_PARSER_URL` and Silently Drop Attachments on Ollama/Anthropic -> Fabricated Claims
- **Location:** `src/lib/server/agents/claims-analysis.ts:157-163` and `src/lib/server/ai/router.ts:282-336`
- **Root Cause:** Unlike `analyzeInsuranceProgramDocument`, `runClaimsAnalysisAgent` never calls `DOC_PARSER_URL` (`/parse`) for PDFs. Instead, it attaches raw PDF base64 to `attachments[]`. However, in `router.ts`, only `openai` and `gemini` transmit `req.attachments`; both `anthropic` and `ollama` silently ignore `req.attachments` while still sending the user prompt *"Loss run PDF attached natively..."*.
- **Measured Impact:** In both Clean and Challenging runs, `claims_analysis` received **zero document content** yet returned HTTP 200 with **3 completely fabricated General Liability claims** (`CLM12345`, `CLM67890`, `CLM11223`, citing nonexistent `"Page 5"`, `"Page 7"`, `"Page 9"` on a 2-page PDF!).

#### Defect 5 (CRITICAL): Zero Runtime Schema Validation on LLM Outputs Causes Unhandled SQLite `NOT NULL` Crashes
- **Location:** `src/lib/server/ai/router.ts:310-342` and `src/routes/workspace/[engagementId]/+page.server.ts:338-349, 696-707`
- **Root Cause:** `router.ts` parses raw JSON with `JSON.parse(rawText) as T` without runtime schema validation (e.g., Zod) and sends Ollama `response_format: { type: 'json_object' }` (which does not enforce schema keys) rather than Ollama's structured schema grammar. Downstream DB inserts assume all required keys exist.
- **Measured Impact:**
  - **Step 6 (`runSuitability`) crashed 100% of the time (2/2 runs)** with `NOT NULL constraint failed: suitability_decisions.overall_recommendation` because `lead_captive_consultant` returned `{"summary": ...}` / `{"openMissingInfoCount": ...}` instead of the required `LEAD_SUITABILITY_SCHEMA` keys.
  - **Step 3 (`analyzeDocument`) crashed on `challenging/01_CGL_Policy`** with `NOT NULL constraint failed: missing_info_requests.rationale` when one missing-info item omitted `rationale`.

#### Defect 6 (HIGH): Missing Duplicate-Claim Detection and LOB Canonicalization in Claims Engine
- **Location:** `src/lib/server/analytics/claims.ts:114-186, 293-305`
- **Root Cause:** `parseLossRunCsv` and `computeDeterministicClaimsAnalytics` do not check for duplicate `claimNumber` values and group LOBs by raw case-sensitive string.
- **Measured Impact:** On `challenging`, all 5 injected duplicate claim rows were silently ingested (`335` vs `330` claims, `+$27,446.38` incurred inflation), and 8 non-standard LOB labels fragmented the 7 lines into **15 separate LOB buckets** (`Auto - Fleet`, `Motor Vehicle`, `CGL`, `Gen Liab`, etc.).

#### Defect 7 (MEDIUM): Default Ollama Model Matrix Mismatch & Long-Request Fetch Timeouts
- **Location:** `src/lib/server/ai/router.ts:52-58`
- **Root Cause:** Default Ollama routes point to `qwen3.8:32b` and `qwen3:14b` (not installed locally), requiring DB `agent_configs` overrides. Additionally, 2 multi-page extraction calls hit Node's ~300s `fetch` headers timeout (`fetch failed` at 307s) and 1 dense table (`08_Historical_Premium_Schedule` in Clean) triggered Ollama's `token repeat limit reached` (HTTP 500).

---

### B. Deficiencies in Agent Reasoning & Prompt Design

1. **Single-Document Tunnel Vision (No Cross-Document Reconciliation):**
   - Because `analyzeInsuranceProgramDocument` sees only one file at a time, it cannot reconcile superseding endorsements (`05_Policy_Endorsements_Bundle.pdf`) against original declarations (`01_CGL_Policy`) or detect conflicts with the Broker Submission (`11_Broker_Renewal_Submission.pdf` stating `$265,000` CGL premium / `$25,000` deductible vs actual `$298,500` / `$50,000`). **Complication `COMP-03` had 0% detection.**
   - Analyzing exposure/financial PDFs in isolation produced **false-positive missing-info requests** asking for policies and loss runs that were already uploaded in the same engagement.
2. **Incomplete Document Detection Gap (`COMP-08`):**
   - Even though `04_Excess_Cyber_DO_Executive_Program.pdf` in `challenging` contained an explicit warning box (`[DOCUMENT INCOMPLETE — PAGE 3 OF 4 MISSING... SCHEDULE OF UNDERLYING INSURANCE POLICIES NOT ATTACHED]`) and blank Cyber retroactive date, the extraction agent did not create `missingInformation` items for either gap.
3. **Weak Schema Adherence on Large Nested Prompts (Local 14B Model):**
   - When `clientContext` in Step 6 included 16–20 duplicated policy rows plus full deterministic claims JSON, `qwen2.5:14b` lost adherence to the required output keys in both `captive_structuring` (`{"openMissingInfoCount", "coverages"}`) and `lead_captive_consultant` (`{"summary"}`), failing suitability evaluation before any qualitative reasoning could be persisted.
4. **Prompt Misattribution Example:**
   - On `challenging/09_Historical_Exposure_Schedule`, the agent correctly flagged missing 2021–2022 vehicle counts (`COMP-06`) but asked for `"annual revenue for PY 2025"` (which *was* present: `$85,200,000`) instead of the actually missing `"gross payroll for PY 2025"`.

---

### C. Missing Production Functionality

1. **Step 7 — Preliminary Assessment Report Generation:** No server-side report generator, downloadable PDF/DOCX/JSON artifact, or `report_assembly` agent execution exists. The workspace UI currently offers only a client-side `window.print()` button (`src/routes/workspace/[engagementId]/+page.svelte:642-648`).
2. **Engagement-Level Reconciliation Pass:** No cross-document reconciliation step merges policy declarations + endorsements + schedules, flags inter-document conflicts, or deduplicates `missing_info_requests`.
3. **Historical Premium & Exposure Persistence:** `insurance_policies` only models a single `annualPremium` per row; there are no dedicated tables for multi-year historical earned premiums or exposure schedules (revenue, payroll, vehicles, TIV), preventing exposure-adjusted loss rates and true earned-premium loss ratios.
4. **Loss-Run PDF Parsing Integration:** `claims-analysis.ts` lacks `DOC_PARSER_URL` integration and multi-page chunking for large carrier PDF loss runs.

---

### D. Limitations of Underlying Data & Test Environment

1. **Synthetic Data Caveat:** The 7-year loss experience (`75.28%` true earned LR, `52.9%` large-loss concentration driven by 2022 and 2024) was synthetically constructed to create a nuanced borderline case. It does not include actuarial loss development triangles (LDFs/IBNR), trend factors, or actual fronting/reinsurance quotes.
2. **Local 14B Quantized Inference vs. Frontier Cloud Models:** Because no cloud API keys (`OPENAI_API_KEY`, `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`) were configured in `.env`, the benchmark executed against local Ollama `qwen2.5:14b` (Q4_K_M). Frontier cloud models with native `strict: true` JSON-schema decoding (`gpt-6.3-astra`, `gemini-3.1-pro`) would substantially reduce off-schema JSON drift and repeat-loop errors, **but would NOT fix Defects 1, 2, 3, 4, 5, or 6**, which are deterministic application and architecture bugs.

---

## 4. Prioritized Recommended Improvements (For Review Before Implementation)

| Priority | Category | Recommendation | Expected Impact |
| :---: | :--- | :--- | :--- |
| **P0** | App Bug | Fix `parseLossRunCsv` column matching in `src/lib/server/analytics/claims.ts:132`: match word-bounded headers (`/\bos\b/`, exact/priority order) instead of raw `.includes('os')`. | Eliminates `$99.6k` silent reserve corruption on every CSV with `Loss Date`. |
| **P0** | App Bug | Add `DOC_PARSER_URL` text extraction to `runClaimsAnalysisAgent` (`claims-analysis.ts`) and reject/fail-fast in `router.ts` if PDF attachments are passed to a provider (`ollama`/`anthropic`) that cannot read them. | Eliminates silent hallucinated claims on PDF loss runs. |
| **P0** | App Bug | Add runtime schema validation (Zod) + automatic 1-shot repair retry in `router.ts`, and use Ollama's `format: req.jsonSchema.schema` structured-output parameter instead of `json_object`. | Eliminates `NOT NULL` DB crashes in Steps 3 & 6 and guarantees schema conformance across all providers. |
| **P0** | App Architecture | Deduplicate/upsert `insurance_policies` by `(engagementId, policyNumber, lineOfBusiness)` with document-authority hierarchy (`endorsement` > `policy` > `quotation`/`premium_history`) and persist conflicts explicitly. | Fixes `1.61×–2.42×` premium inflation and enables cross-document conflict detection (`COMP-03`). |
| **P1** | Calculation | Store historical earned premiums & exposures by policy year/LOB and compute weighted historical loss ratios (`totalIncurred / sum(earnedPremium)`) alongside current-rate loss ratios. | Eliminates the `13.51 pp` loss-ratio understatement on growing clients. |
| **P1** | Claims Engine | Add deterministic duplicate-claim detection (by `claimNumber` + `(lossDate, lineOfBusiness, incurredLoss)`) and canonical LOB mapping with data-quality warnings. | Catches `COMP-02` and `COMP-07` deterministically at zero LLM cost. |
| **P1** | Agent Workflow | Add an engagement-level cross-document reconciliation step (or pass existing document inventory + extracted summary into `analyzeDocument`) to prevent redundant missing-info items and reconcile endorsements (`END-04/07/09`). | Eliminates false-positive missing-info noise and improves endorsement/conflict recall. |
| **P2** | Missing Feature | Implement a server-side Preliminary Assessment Report generator (`report_assembly` agent + deterministic metrics appendix + exportable Markdown/PDF) with full citations and non-actuarial disclaimers. | Completes Step 7 of the suitability workflow. |

---

## 5. Preserved Benchmark Infrastructure

All benchmark assets are stored under `tests/e2e-benchmark/` and can be re-executed after any prompt, model, calculation, or workflow change:

- `tests/e2e-benchmark/config.py` — Reproducible seed (`20261214`) and synthetic client constants.
- `tests/e2e-benchmark/generate_data.py` — Deterministic generator for `clean` and `challenging` datasets, ground truth, and complications log.
- `tests/e2e-benchmark/generate_documents.py` — Upload-ready PDF & CSV generator (PyMuPDF + local Ollama narrative prose locked to structured facts).
- `tests/e2e-benchmark/local_doc_parser.py` — Self-contained local `/health` and `/parse` PDF parser matching `services/doc-parser/main.py`.
- `tests/e2e-benchmark/run_e2e_benchmark.ts` — Isolated E2E runner using `node:sqlite` D1 shim + actual CaptiveStack server modules.
- `tests/e2e-benchmark/evaluate_results.py` — Automated ground-truth scorer generating `results/evaluation_metrics.json`.
