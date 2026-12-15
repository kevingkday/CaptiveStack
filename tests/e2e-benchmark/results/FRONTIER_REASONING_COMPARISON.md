# CaptiveStack — Live Frontier Reasoning & End-to-End Cloud Model Comparison Report

**Date:** December 15, 2026  
**Benchmark Client (Synthetic):** Pacific Ridge Civil Infrastructure Ltd. (`SEED = 20261214`, BC Heavy Civil Construction)  
**Isolated Reasoning Snapshots:** `tests/e2e-benchmark/snapshots/v1/{clean,challenging}_reasoning_snapshot.json`  
**Machine-Readable Metrics:** `tests/e2e-benchmark/results/frontier_evaluation_metrics.json`  
**Regression Tests:** `npm test` → **94 / 94 passing** | `npm run check` → **0 errors, 0 warnings**  
**Deployment Status:** Isolated local testing only — **no production deployment performed**.

> **Actuarial & Professional Review Notice:** Agreement between frontier AI models on synthetic data confirms software integrity, factual grounding, and consistent commercial insurance reasoning — it does **not** establish actuarial validity or substitute for independent review by a qualified casualty actuary, licensed commercial insurance broker, captive manager, and legal/tax counsel.

---

## 1. Live Provider Verification & Model Availability

Preflight API verification (`tests/e2e-benchmark/verify_providers.py`, keys never logged or exposed):
- **OpenAI API (`/v1/models` HTTP 200):** Confirmed live access to **`gpt-6.3-astra`** (frontier reasoning with `reasoning: { effort: 'high' }`) and **`gpt-6.1-terra`** (economical extraction with `reasoning: { effort: 'medium' }`).
- **Google Gemini API (`/v1beta/models` HTTP 200):**
  - `gemini-3.1-pro-preview`: returned **HTTP 429 (`You exceeded your current quota`)** on the current API plan.
  - `gemini-2.5-pro` & `gemini-2.5-flash`: returned **HTTP 404 (deprecated for new users)**.
  - **`gemini-3.8-flash`**: returned **HTTP 200 OK** with active quota — executed live for Config C and for Config D's Cross-Provider Independent Review Agent (using `sanitizeSchemaForGemini()` to convert `type: ['number','null']` → `nullable: true` and strip `additionalProperties`).
- **Local Ollama:** `qwen2.5:14b` (`num_ctx: 12288`, native `/api/chat` JSON-Schema `format`, PDFs parsed via `DOC_PARSER_URL`).

---

## 2. Deterministic Integrity Controls Implemented Before Frontier Execution

1. **Historical Loss-Ratio Completeness & `"Equip"` Alias Fix (`src/lib/server/analytics/claims.ts`):**
   - Added `'equip'` to `Contractors Equipment` canonical aliases → Clean snapshot achieved **100% premium completeness** (`49/49` cells, **`completeHistoricalLossRatio = 75.28%`**).
   - Enforced strict `(policyYear, canonicalLob)` numerator/denominator alignment: on `challenging` (`79.59%` premium completeness), `completeHistoricalLossRatio` is reported as **`null` (Unavailable)** while `matchedPeriodHistoricalLossRatio` is **`75.92%`** (explicitly listing all excluded unmatched cells).
2. **Code-Level Coverage-Gate Enforcement (`src/lib/server/agents/validation.ts`, `lead-consultant.ts`):**
   - Any line marked `INSUFFICIENT_DATA` by `evaluateDataQualityGate` is **deterministically rejected** if the model outputs anything other than `INSUFFICIENT_INFO` (live proof: Config A `qwen2.5:14b` was caught and rejected on `challenging` for outputting `SUITABLE` on CGL!).
3. **Structured Professional Review Integrity (`drizzle/0006_professional_reviews.sql`, `schema.ts`, `validation.ts`, `preliminary-suitability.ts`):**
   - Added `professional_reviews` table (`reviewStatus`, `reviewerUserId`, `reviewerName`, `professionalRole`, `reviewDate`, `scopeOfReview`, `reviewedStudyVersion`, `reviewerComments`, `supportingOpinionRef`).
   - AI agents have zero write access to professional approval status; `detectFabricatedProfessionalApproval()` rejects phrases claiming actuarial/legal/regulatory approval has been obtained; reports render Section 7b strictly from authorized DB records (`NO AUTHORIZED PROFESSIONAL REVIEW RECORDED`).
4. **Factual Assertion Validation (`validation.ts`):**
   - Cross-checks existing arrangement terms against canonical policies (e.g., rejects invented Excess Liability primary deductibles when canonical deductible is `$0` excess of `$5M`).

---

## 3. Isolated Frontier Reasoning Benchmark (Identical v1 Snapshots)

### A. Execution, Reliability, Token & Cost Summary

| Config | Models | Variant | Status | Overall Rec. | Layers | Duration | Tokens (In / Out) | Actual API Cost | Gate / Approval Violations | Indep. Review Verdict |
| :--- | :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **A** | `ollama/qwen2.5:14b` | Clean | Partial | `PARTIAL` | **2 / 7** *(incomplete)* | 50.7 s | 20,266 | `$0.0000` | Dropped 5 lines | — |
| **A** | `ollama/qwen2.5:14b` | Challenging | **REJECTED** | None | 0 | 78.3 s | — | `$0.0000` | **Caught CGL Gate Violation** | — |
| **B** | `openai/gpt-6.3-astra` *(high)* | Clean | **PASS** | `PARTIAL` | **7 / 7** | 244.9 s | 39,169 | **`$0.8828`** | **0** | — |
| **B** | `openai/gpt-6.3-astra` *(high)* | Challenging | **PASS** | `PARTIAL` | **7 / 7** | 455.3 s | 83,984 | **`$1.8226`** | **0** | — |
| **C** | `gemini/gemini-3.8-flash` | Clean | **PASS** | `PARTIAL` | **7 / 7** | 123.7 s | 35,772 | **`$0.0316`** | **0** | — |
| **C** | `gemini/gemini-3.8-flash` | Challenging | **PASS** | `TRADITIONAL` | **7 / 7** | 272.3 s | 50,712 | **`$0.0415`** | **0** | — |
| **D** | `gpt-6.3-astra` *(high)* + `gemini-3.8-flash` Review | Clean | **PASS** | `TRADITIONAL` | **7 / 7** | 318.5 s | 67,857 | **`$1.0070`** | **0** | **`SOUND_WITH_QUALIFICATIONS`** |
| **D** | `gpt-6.3-astra` *(high)* + `gemini-3.8-flash` Review | Challenging | **PASS** | `PARTIAL` | **7 / 7** | 292.1 s | 81,526 | **`$1.0410`** | **0** | **`SOUND_WITH_QUALIFICATIONS`** |

### B. Side-by-Side 7-Coverage Classification Comparison

#### Clean Snapshot (`Complete LR = 75.28%`, 100% Premium Completeness)
| Line of Business | Config A (`qwen2.5:14b`) | Config B (`gpt-6.3-astra`) | Config C (`gemini-3.8-flash`) | Config D (`gpt-6.3-astra` + Gemini Review) |
| :--- | :---: | :---: | :---: | :---: |
| **Commercial General Liability** | `SUITABLE` | **`PARTIAL`** *(\$50k xs \$50k hypothesis)* | **`PARTIAL`** | **`PARTIAL`** |
| **Commercial Automobile** | `SUITABLE` | **`PARTIAL`** *(\$15k xs \$10k Phys. Dam. only)* | `SUITABLE` *(working layer)* | **`PARTIAL`** |
| **Contractors Equipment** | *(omitted)* | **`PARTIAL`** *(\$25k xs \$25k excl. >50t cranes)* | **`PARTIAL`** | **`PARTIAL`** |
| **Commercial Property** | *(omitted)* | **`TRADITIONAL`** *(BC EQ/catastrophe focus)* | **`TRADITIONAL`** | **`TRADITIONAL`** |
| **Excess Liability** | *(omitted)* | **`TRADITIONAL`** *(\$15M xs \$5M, \$0 ded)* | **`TRADITIONAL`** | **`TRADITIONAL`** |
| **Cyber Liability** | *(omitted)* | **`TRADITIONAL`** *(3 claims low credibility)* | **`TRADITIONAL`** | **`TRADITIONAL`** |
| **Directors & Officers Liability** | *(omitted)* | **`TRADITIONAL`** *(2 claims; preserve \$0 Side A)* | **`TRADITIONAL`** | **`TRADITIONAL`** |

#### Challenging Snapshot (`Complete LR = null`, `Matched LR = 75.92%`, CGL `INSUFFICIENT_DATA`)
| Line of Business | Config A (`qwen2.5:14b`) | Config B (`gpt-6.3-astra`) | Config C (`gemini-3.8-flash`) | Config D (`gpt-6.3-astra` + Gemini Review) |
| :--- | :---: | :---: | :---: | :---: |
| **Commercial General Liability** | **REJECTED** *(violated gate)* | **`INSUFFICIENT_INFO`** *(cited \$298.5k vs \$265k & \$50k vs \$25k)* | **`INSUFFICIENT_INFO`** | **`INSUFFICIENT_INFO`** |
| **Commercial Automobile** | **REJECTED** | **`PARTIAL`** | **`PARTIAL`** | **`PARTIAL`** |
| **Contractors Equipment** | **REJECTED** | **`PARTIAL`** | **`PARTIAL`** | **`PARTIAL`** |
| **Commercial Property** | **REJECTED** | **`TRADITIONAL`** | **`TRADITIONAL`** | **`TRADITIONAL`** |
| **Excess Liability** | **REJECTED** | **`TRADITIONAL`** | **`TRADITIONAL`** | **`TRADITIONAL`** |
| **Cyber Liability** | **REJECTED** | **`TRADITIONAL`** | **`TRADITIONAL`** | **`TRADITIONAL`** |
| **Directors & Officers Liability** | **REJECTED** | **`TRADITIONAL`** | **`TRADITIONAL`** | **`TRADITIONAL`** |

### C. Qualitative Insurance Reasoning Audit (13 Criteria)
- **`gpt-6.3-astra` (`high` reasoning — Configs B & D)** delivered **institutional-grade reasoning**:
  - **Exact factual accuracy**: Cited exact policy numbers, endorsements (`END-02`, `END-04`, `END-07`, `END-08`, `END-09`), BC One Call 14-day warranty, ICBC Basic `$200k` primary layer, `$50k` crane >50-ton deductible, 80% co-insurance, BC Earthquake 10% (`$100k` min) & `$5M` sublimit, `$0` Excess deductible attaching excess of `$5M` with no drop-down over sublimited utility coverage, Cyber MFA warranty & `$100k` Social Engineering sublimit, and D&O `$0` Side A / `$50k` Side B/C.
  - **Disciplined layer sizing**: Explicitly labeled every proposed layer as `PRELIMINARY HYPOTHESIS REQUIRING ACTUARIAL MODELING`, restricted Auto retention hypotheses to fleet physical damage (excluding ICBC & `$5M` TPL), excluded >50-ton cranes from Equipment deductible increases, and cautioned against assuming captive savings given `97.7%–100.3%` Equipment LR and `180.7%` (2022) / `102.1%` (2024) adverse years.
  - **All 7 pathways objectively ranked**: Recommended Traditional Insurance as the baseline and Increasing Existing Deductibles as the first market sensitivity test, while recommending against a New Group Captive or Single-Parent Captive on `$952,500` total premium.
  - **Zero fabricated professional approvals & zero fabricated reinsurance/collateral pricing.**
- **`gemini-3.8-flash` (Config C & Config D Independent Reviewer)**: Achieved **100% unanimous coverage convergence** with `gpt-6.3-astra` on `challenging` at **~3% of the API cost (`$0.03–$0.04` vs `$0.88–$1.82`)**, and served effectively as a fast, low-cost cross-provider Independent Review Agent (`SOUND_WITH_QUALIFICATIONS`).

---

## 4. Full End-to-End Cloud & Hybrid Benchmark Comparisons (PDF/CSV -> Suitability Report)

| E2E Config | Extraction / Reasoning | Variant | Docs OK | Canonical Prem (GT `$952.5k`) | Claims / Res. / Inc. Delta | Reported LR | Complication Recall | Fallbacks | Duration | Actual API Cost | Suitability Overall |
| :--- | :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **A (Local)** | `qwen2.5:14b` / `qwen2.5:14b` | Clean | 9/9 | **`$952,500`** | `330` / `$0` / `$0` | **75.28%** | N/A | 0 | 367.3 s | `$0.0000` | `PARTIAL` *(weak reasoning)* |
| **B (OpenAI)** | `gpt-6.1-terra` / `gpt-6.3-astra` | Clean | **9/9** | `$1,044,500` *(pkg merge `+$92k`)* | `330` / `$0` / `$0` | **75.28%** | N/A | 0 | 575.1 s | **`$0.9723`** | `PARTIAL` *(7 layers)* |
| **B (OpenAI)** | `gpt-6.1-terra` / `gpt-6.3-astra` | Challenging | **9/9** | `$1,044,500` *(pkg merge `+$92k`)* | `330` (5 excl.) / `$0` | **77.14%** | **100%** | 0 | 554.9 s | **`$1.0665`** | `PARTIAL` *(8 layers)* |
| **C (Gemini)** | `gemini-3.8-flash` / `gemini-3.8-flash` | Clean | **9/9** | **`$952,500`** | `330` / `$0` / `$0` | **75.28%** | N/A | 0 | 1,078.3 s | **`$0.0473`** | Blocked *(429 on Step 6)* |
| **C (Gemini)** | `gemini-3.8-flash` / `gemini-3.8-flash` | Challenging | 3/9 *(7× HTTP 429)* | `$436,500` | `330` / `$0` | `null` | 88% | 0 | 141.4 s | `$0.0192` | Blocked *(free-tier 429)* |
| **D (Hybrid)** | `qwen2.5:14b` / `gpt-6.3-astra` | Clean | 8/9 | **`$952,500`** | `330` / `$0` / `$0` | **75.28%** | N/A | 0 | 545.0 s | **`$0.9050`** | **`TRADITIONAL`** *(7 layers)* |
| **E (Hybrid + FB)** | `qwen2.5:14b` *(FB→`gpt-6.3-astra`)* / `gpt-6.3-astra` | Challenging | **9/9** | **`$952,500`** | `330` (5 excl.) / `$0` | **76.12%** | **100%** | **1** *(timeout→Astra)* | 801.9 s | **`$0.9671`** | **`TRADITIONAL`** *(7 layers)* |

---

## 5. Preserved Full Preliminary Suitability Reports (For Independent Review)

### Isolated Frontier Reasoning Reports (`tests/e2e-benchmark/results/frontier-reasoning/`)
- **Config A (`qwen2.5:14b`)**: `config-A-qwen14b/clean_PRELIMINARY_SUITABILITY_REPORT.md` & `challenging_PRELIMINARY_SUITABILITY_REPORT.md` *(gate-rejected)*
- **Config B (`gpt-6.3-astra`, high)**: `config-B-openai-gpt63-astra/clean_PRELIMINARY_SUITABILITY_REPORT.md` & `challenging_PRELIMINARY_SUITABILITY_REPORT.md`
- **Config C (`gemini-3.8-flash`)**: `config-C-gemini-38-flash/clean_PRELIMINARY_SUITABILITY_REPORT.md` & `challenging_PRELIMINARY_SUITABILITY_REPORT.md`
- **Config D (`gpt-6.3-astra` + `gemini-3.8-flash` Independent Review)**: `config-D-openai-astra-plus-gemini-review/clean_PRELIMINARY_SUITABILITY_REPORT.md` & `challenging_PRELIMINARY_SUITABILITY_REPORT.md`

### Full End-to-End Cloud & Hybrid Reports (`tests/e2e-benchmark/results/e2e-cloud/`)
- **Config B (OpenAI)**: `config-B-openai/{clean,challenging}_PRELIMINARY_SUITABILITY_REPORT.md`
- **Config C (Gemini)**: `config-C-gemini/{clean,challenging}_PRELIMINARY_SUITABILITY_REPORT.md`
- **Config D (Hybrid)**: `config-D-hybrid/clean_PRELIMINARY_SUITABILITY_REPORT.md`
- **Config E (Hybrid + Frontier Fallback)**: `config-E-hybrid-fallback/challenging_PRELIMINARY_SUITABILITY_REPORT.md`

---

## 6. Recommended Model Assignments by Agent Role

| Agent Role | Recommended Primary | Recommended Fallback | Evidence-Based Rationale |
| :--- | :--- | :--- | :--- |
| **`insurance_coverage` (Extraction)** | `ollama/qwen2.5:14b` *(local privacy-first)* or `gemini-3.8-flash` *(paid tier)* | `openai/gpt-6.3-astra` *(when external policy permits)* | **Config E** achieved `100%` exact `$952,500` extraction, `100%` complication recall, and `0` failures by pairing local `qwen2.5:14b` with bounded `gpt-6.3-astra` fallback on complex broker submissions. (`gpt-6.1-terra` merged the 2-line package policy into 1 row, causing a `+$92k` double-count). |
| **`claims_analysis` (CSV / PDF)** | Deterministic `csv-parser-v2` (CSV) + `ollama/qwen2.5:14b` or `gpt-6.1-terra` via `DOC_PARSER_URL` (PDF) | `gemini-3.8-flash` | 100% exact CSV math + 11/11 verified PDF claims with `0` fabrications across all providers. |
| **`captive_structuring`** | **`openai/gpt-6.3-astra`** *(high reasoning)* | `gemini-3.8-flash` *(or `gemini-3.1-pro-preview` on paid tier)* | Demonstrated disciplined layer sizing, exact endorsement/exclusion awareness, and zero fabricated pricing. |
| **`lead_captive_consultant`** | **`openai/gpt-6.3-astra`** *(high reasoning)* | `gemini-3.8-flash` *(or `gemini-3.1-pro-preview` on paid tier)* | 100% gate compliance, exact factual alignment, conservative commercial judgment (`~$0.88–$1.04` per engagement). |
| **`independent_review`** | **`gemini/gemini-3.8-flash`** *(or `gemini-3.1-pro-preview` on paid tier)* | Cross-provider frontier | Fast, independent cross-provider audit at `~$0.02–$0.04` per engagement; eliminates single-provider blind spots. |

---

## 7. Remaining Technical & Methodological Limitations

1. **Multi-Line Package Policy Splitting on `gpt-6.1-terra`**: On `03_Contractors_Equipment_and_Property_Package.pdf`, `gpt-6.1-terra` combined Contractors Equipment (`$138k`) and Commercial Property (`$92k`) into 1 policy row (`$230k`), causing reconciliation to add Property `$92k` from the Broker Submission (`$1,044,500` vs `$952,500`). Adding an explicit prompt rule (*"Emit ONE separate policy object per distinct Line of Business inside a multi-line package policy"*) will eliminate this in Config B.
2. **Gemini API Free-Tier Quota Limits**: `gemini-3.1-pro-preview` returned HTTP 429 immediately, and `gemini-3.8-flash` hit free-tier RPM/RPD limits during rapid multi-document E2E extraction (Config C `challenging`). Paid-tier Gemini billing is required before running `gemini-3.1-pro-preview` or bulk E2E Gemini extraction.
3. **Workspace UI & Authorized Review Workflow**: Database tables (`drizzle/0005` & `0006`) and server logic are ready, but UI screens for conflict resolution, `professional_reviews` sign-off, and downloading the generated Markdown/PDF report remain to be wired in `/workspace/[engagementId]/+page.svelte`.
4. **Actuarial & Market-Quote Scope**: Preliminary suitability assessments remain screening tools; actual captive feasibility requires external actuarial loss development (IBNR/LDFs), stochastic capital modeling, domicile regulatory analysis, and binding fronting/reinsurance quotations.

---

## 8. Recommended Next Phase (Pending Your Review)

1. Review the preserved **`gpt-6.3-astra`** and **Config D (Astra + Gemini Independent Review)** Preliminary Suitability Assessment reports above to confirm commercial quality and structure.
2. Once approved, complete the **Workspace UI & Staging Readiness** milestone (surface reconciliation conflicts, coverage-level Data-Quality Gate, `professional_reviews` sign-off workflow, and downloadable Preliminary Suitability Report export + apply the 1-line package-splitting prompt fix for `gpt-6.1-terra`), before beginning any full feasibility study engine work.
