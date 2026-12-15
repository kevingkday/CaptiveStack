# CaptiveStack — Controlled Remediation & Before-vs-After Benchmark Report

**Date:** December 14, 2026  
**Scope:** Phases 1–5 Controlled Remediation of CaptiveStack Preliminary Captive Suitability Workflow  
**Original Benchmark Preserved:** `tests/e2e-benchmark/results/baseline/` and `tests/e2e-benchmark/results/EVALUATION_REPORT.md` (untouched)  
**Remediated Results:** `tests/e2e-benchmark/results/remediated/` (`qwen2.5:14b`) and `tests/e2e-benchmark/results/model-compare/qwen2.5-7b-instruct/`  
**Environment:** Isolated local SQLite D1 shim (`drizzle/0000`–`0005`), in-memory R2 store, local PyMuPDF `/parse` service. **Zero production changes deployed.**

> **Actuarial & Professional Review Disclaimer:** Achieving 100% deterministic numerical reconciliation on synthetic benchmark data verifies software integrity and data-pipeline accuracy only. It does **not** establish actuarial validity or a professionally defensible captive suitability recommendation, which requires independent actuarial, brokerage, legal, and tax review.

---

## 1. Remediation Implementation Summary

| Phase / Item | Files Changed / Added | Summary of Implemented Remediation |
| :--- | :--- | :--- |
| **1.1 CSV Header Identification** | `src/lib/server/analytics/claims.ts` | Replaced raw substring matching (`includes('os')`) with 2-pass normalized exact-alias + word-bounded regex fallback + column-collision guard (`usedIndices`), ISO-date currency guard, and `parseLossRunCsvWithDiagnostics`. |
| **1.2 Document Delivery & PDF Loss Runs** | `src/lib/server/extraction/parser-client.ts`, `src/lib/server/agents/claims-analysis.ts`, `src/lib/server/ai/router.ts` | Integrated `DOC_PARSER_URL` (`/parse`) into `runClaimsAnalysisAgent`; enforced fail-fast rejection (`providerSupportsBinaryAttachments`) so attachments are never silently dropped on Ollama/Anthropic; added `isAggregateSummaryOnly`, required `sourceExcerpt`, page-range validation, and whitespace-insensitive `claimNumber` grounding. |
| **1.3 Runtime Schema Validation & Repair** | `src/lib/server/agents/validation.ts`, `src/lib/server/ai/router.ts`, `src/lib/server/agents/registry.ts`, `captive-structuring.ts`, `lead-consultant.ts`, `program.ts` | Added strict runtime schema + semantic validators for all 4 active agents; switched Ollama to native `/api/chat` with `format: req.jsonSchema.schema`, `num_ctx: 12288`, `repeat_penalty: 1.12`, `timeoutMs: 300_000`; added bounded 1-shot repair retry; failed validations throw before any DB writes. |
| **1.4 Separation of Findings & Canonical Records** | `drizzle/0005_remediation_reconciliation_history.sql`, `src/lib/server/db/schema.ts` | Separated raw document findings (`extracted_program_findings`) from canonical policies (`insurance_policies` with `canonical_key` & `provenance_json`), `policy_endorsements`, `reconciliation_conflicts`, `historical_premiums`, and `historical_exposures`. Reprocessing any document is idempotent. |
| **1.5 Engagement-Level Reconciliation** | `src/lib/server/reconciliation/program.ts`, `src/routes/workspace/[engagementId]/+page.server.ts` | Implemented `persistDocumentFindingsIdempotently` and `reconcileEngagementProgram`: enforces document authority (`endorsement` > `policy` > `quotation`), distinguishes renewal periods, applies endorsements to canonical coverages, logs material conflicts without silent overwrites, deduplicates policies/premiums, and deduplicates/filters `missing_info_requests`. |
| **2.6–2.8 Historical Premiums, Earned LR & Claims Dedup** | `src/lib/server/analytics/claims.ts`, `src/routes/workspace/[engagementId]/+page.server.ts` | Implemented deterministic duplicate-claim classification (`confirmed_duplicate` excluded, `superseded_valuation` tracked, `ambiguous_duplicate` retained & flagged), canonical LOB normalization preserving `originalLineOfBusiness`, suspected misclassification alerts, and exact historical earned-premium loss ratios (aggregate + per-year + per-LOB, with explicit `laeIncludedInLossRatio` and `recoveriesNettedInLossRatio` metadata). |
| **3.9–3.10 Data-Quality Gate & Execution Reliability** | `src/lib/server/analytics/data-quality-gate.ts`, `src/routes/workspace/[engagementId]/+page.server.ts` | Added 8-dimension `evaluateDataQualityGate` (`PASS` / `QUALIFIED_PASS` / `BLOCKED`) before `runSuitability`, blocking definitive recommendations whenever document extraction fails or High-severity material conflicts remain unresolved. |

---

## 2. Automated Regression Tests & Type Verification

- **New Regression Suite:** `src/lib/server/remediation.test.ts` (9 new tests across 4 suites covering CSV header ambiguity/missing columns, binary attachment rejection, out-of-range page refs & fabricated claim rejection, off-schema suitability/program rejection, renewal-period policy identity, duplicate/updated/ambiguous claim handling, LOB normalization, earned-premium loss ratios, and data-quality gate blocking).
- **Test Execution:** `npm test` → **88 / 88 tests passing** (`31 suites`, `0 failures`).
- **Type Check:** `npm run check` (`svelte-check`) → **0 errors, 0 warnings**.

---

## 3. Database Migration Documentation (`drizzle/0005_remediation_reconciliation_history.sql`)

Additive, backward-compatible SQLite / Cloudflare D1 migration:
- **Altered Tables:**
  - `insurance_policies`: adds `canonical_key TEXT`, `provenance_json TEXT`.
  - `claims`: adds `original_line_of_business TEXT`, `duplicate_status TEXT NOT NULL DEFAULT 'unique'`, `source_excerpt TEXT`.
- **New Tables:**
  - `extracted_program_findings` — Idempotent per-document raw AI extraction payload and parser metadata (`page_count`, `provider`, `model`).
  - `policy_endorsements` — Structured endorsements/amendments linked to canonical policies with `applied_to_canonical` audit flag.
  - `reconciliation_conflicts` — Explicit unresolved/resolved cross-document conflicts preserving authoritative and conflicting values + source document IDs.
  - `historical_premiums` — Policy-year × canonical LOB premiums with `premium_basis` (`written` / `earned` / `estimated` / `audited`), `deductible_amount`, `reporting_period`, and `is_missing` flag.
  - `historical_exposures` — Policy-year exposures (`revenue`, `payroll`, `employees`, `vehicles`, `equipment_tiv`, `property_tiv`, `subcontracted_work`, `other`) with `unit`, `reporting_period`, and `is_missing` flag.

---

## 4. Before-and-After Benchmark Comparison (Original vs. Remediated — `ollama/qwen2.5:14b`)

| Acceptance Criterion / Metric | Ground Truth | Baseline Clean | **Remediated Clean** | Baseline Challenging | **Remediated Challenging** |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Canonical Current Insurance Lines** | 7 | 7 (16 rows, 2.29×) | **7 (7 rows, 1.00×)** | 7 (20 rows, 2.86×) | **7 (7 rows, 1.00×)** |
| **Current Annual Premium** | `$952,500` | `$1,537,000` (1.61×) | **`$952,500` (1.00×)** | `$2,303,500` (2.42×) | **`$952,500` (1.00×)** |
| **Premium / Limit / Eff. Deductible Exact** | 100% | 86% / 86% / 86% | **100% / 100% / 100%** | 100% / 100% / 100% | **100% / 100% / 100%** |
| **Endorsements Applied to Canonical** | 5 / 5 | 0 (unreconciled) | **5 / 5 (100%)** | 0 (unreconciled) | **5 / 5 (100%)** |
| **Active Claims Count** | 330 | 330 | **330** | 335 (+5 dups) | **330 (5 dups excluded)** |
| **Outstanding Reserve Total** | `$767,156.78` | `$667,562.00` (`-$99.6k`) | **`$767,156.78` (`$0.00`)** | `$677,672.00` (`-$89.5k`) | **`$767,156.78` (`$0.00`)** |
| **Total Incurred Loss** | `$4,118,228.21` | `$4,118,228.21` | **`$4,118,228.21` (`$0.00`)** | `$4,145,674.59` (`+$27.4k`) | **`$4,118,228.21` (`$0.00`)** |
| **Canonical LOB Buckets** | 7 | 7 | **7** | 15 (fragmented) | **7 (100% canonical)** |
| **Historical Loss Ratio** | **75.28%** | 38.28% (`-37.0 pp`) | **75.28% (`0.00 pp`)** | 25.71% (`-49.6 pp`) | **80.73%** *(missing 2019–20 prem)* |
| **PDF Loss Run Probe Claims** | 11 large losses | 3 **fabricated** | **11 verified (`0` fabricated)** | 3 **fabricated** | **11 verified (`0` fabricated)** |
| **Invalid Source Page References** | 0 | 3 (`Page 5/7/9`) | **0** | 3 (`Page 5/7/9`) | **0** |
| **Unhandled DB Constraint Failures** | 0 | 1 crash | **0** | 2 crashes | **0** |
| **Challenging Complication Recall** | 8 / 8 (100%) | N/A | N/A | 4 / 8 (50%) | **8 / 8 (100%)** |
| **Data-Quality Gate / Suitability** | Pass or Explicit Block | Crashed (`NOT NULL`) | **Explicit BLOCK** *(11_Broker timeout)* | Crashed (`NOT NULL`) | **Explicit BLOCK** *(11_Broker fail + 6 warnings)* |

---

## 5. Phase 5 — Controlled Model Comparison

Because no cloud API credentials (`OPENAI_API_KEY`, `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`) are configured in the local environment, live execution compared verified locally installed Ollama models (`qwen2.5:14b` vs `qwen2.5:7b-instruct`) on the identical remediated `clean` benchmark, while documenting verified cloud model targets ready for execution once keys are supplied.

| Model (Provider) | Status | Clean Duration | Tokens (In / Out) | Actual Cost | Docs OK | Policy Rows | Current Prem (GT `$952.5k`) | Hist Prem Cells (GT 49) | Claims / Reserve / Incurred | Historical LR (GT 75.28%) | PDF Probe |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **`qwen2.5:14b`** *(Ollama, local)* | **Executed** | 595.8 s | 40,506 | `$0.00` | 8 / 9 | **7 (1.0×)** | **`$952,500`** | **49 / 49** | **Exact (`$0.00` delta)** | **75.28%** | **11 verified** |
| **`qwen2.5:7b-instruct`** *(Ollama, local)* | **Executed** | **161.3 s** | 40,071 | `$0.00` | **9 / 9** | **7 (1.0×)** | `$1,044,500` *(+$92k err)* | 8 / 49 *(incomplete)* | **Exact (`$0.00` delta)** | 16.89% *(partial)* | **11 verified** |
| **`gpt-6.3-astra` / `gpt-6.1-terra`** *(OpenAI)* | Ready (key unset) | — | — | Est. `~$0.22` | — | — | — | — | — | — | — |
| **`gemini-3.1-pro` / `gemini-3.8-flash`** *(Gemini)* | Ready (key unset) | — | — | Est. `~$0.05` | — | — | — | — | — | — | — |

**Model Comparison Takeaways:**
- **`qwen2.5:14b` dramatically outperformed `qwen2.5:7b-instruct` on dense numerical table extraction** (49/49 historical premium cells and `$952,500` exact program premium vs 8/49 cells and `+$92,000` package-premium misallocation on `7b-instruct`).
- **`qwen2.5:7b-instruct` was 3.7× faster (161s vs 596s) with 0 timeouts**, confirming that smaller local models are viable only for fast triage/classification — NOT for multi-year premium/policy extraction.
- **Deterministic guardrails protected both runs:** even when `7b-instruct` mis-extracted a package premium, `reconcileEngagementProgram` flagged the discrepancy and `evaluateDataQualityGate` blocked suitability rather than emitting a flawed recommendation.

---

## 6. Remaining Defects & Limitations

1. **`11_Broker_Renewal_Submission_2025_2026.pdf` Timeout / Extra Rows on Local `qwen2.5:14b`:** On `clean`, `11_Broker_Renewal_Submission` (7-line summary table + narrative) hit the 300s Ollama grammar-sampling timeout; on `challenging`, `qwen2.5:14b` emitted 2 blank extra `policies[7..8]` items (caught cleanly by the runtime validator without partial DB writes). Because `11_Broker_Renewal_Submission` failed, the Data-Quality Gate correctly **BLOCKED** suitability — preventing live observation of `captive_structuring` → `lead_captive_consultant` end-to-end on `clean`, and preventing `COMP-03` broker-vs-policy conflict rows from firing during `challenging` (though the valuation-date conflict between CSV `2026-11-30` and PDF `2026-09-30` was detected!).
2. **Cloud Model Execution Pending API Keys:** OpenAI (`gpt-6.3-astra` / `gpt-6.1-terra`) and Gemini (`gemini-3.1-pro` / `gemini-3.8-flash`) could not be executed live because no cloud API keys are present in `.env`.
3. **Workspace UI Display for New Tables:** Backend persistence and Data-Quality Gate blocking are wired in `src/routes/workspace/[engagementId]/+page.server.ts`, while UI panels for `reconciliation_conflicts`, `historical_premiums`, `historical_exposures`, and `policy_endorsements` remain to be surfaced in `+page.svelte` (deferred per scope).
4. **Step 7 Report Assembly:** Server-side Preliminary Assessment Report generation remains deferred per remediation scope.

---

## 7. Recommendations for Next Phase

1. **Run Phase 5 Cloud Model Comparison (`OPENAI_API_KEY` and `GEMINI_API_KEY`):** Execute `npx tsx tests/e2e-benchmark/run_e2e_benchmark.ts --variant both --provider openai` and `--provider gemini` to benchmark frontier vs lower-cost cloud models on `11_Broker_Renewal_Submission` and Steps 6–7 suitability reasoning (hybrid routing: frontier model for `lead_captive_consultant` & `insurance_coverage`, lower-cost flash/terra for tabular schedules).
2. **Split `quotation` Extraction Schema:** Give `quotation` / broker submissions a lightweight summary schema (omitting full nested `provisions`/`namedInsureds`) so even local 14B models complete `11_Broker_Renewal_Submission` in <30s and unblock Step 6 end-to-end on local Ollama.
3. **Surface Reconciliation & Data-Quality Gate in Workspace UI:** Display `reconciliation_conflicts`, `policy_endorsements`, `historical_premiums`, and the `evaluateDataQualityGate` checklist directly in `workspace/[engagementId]/+page.svelte`, with explicit human conflict-resolution actions.
4. **Apply Migration `0005` Only After Review:** Keep changes in isolated testing until the remediation summary and migration are approved for staging/production D1 deployment.
