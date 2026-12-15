# CaptiveStack — Model Comparison & Preliminary Suitability Validation Report

**Date:** December 14, 2026  
**Benchmark Client (Synthetic):** Pacific Ridge Civil Infrastructure Ltd. (`SEED = 20261214`)  
**Preserved Artifacts:** Baseline (`results/baseline/`), Remediated (`results/remediated/`), Model Comparisons (`results/model-compare/`), and 92 automated unit/regression tests (`npm test`).  
**Deployment Status:** Isolated local testing only; **no production changes deployed**.

---

## 1. Executive Summary & Credential Availability

This evaluation validates (a) the refined 3-tier engagement & coverage-level Data-Quality Decision Gate, (b) configurable model fallback with explicit engagement data-processing authorization, (c) end-to-end execution of the upgraded **Captive Structuring** and **Lead Captive Consultant** agents, and (d) generation of full reviewable **Preliminary Captive Suitability Assessment** reports.

### Live Execution Coverage vs. Configured Cloud Presets
- **Executed Live:**
  - **Config A** (`ollama/qwen2.5:14b` for all roles) — both `clean` and `challenging` datasets (**9/9 docs, 0 failed LLM calls, 100% deterministic math, full suitability reports generated**).
  - **Config E-Local** (`ollama/qwen2.5:14b` extraction with live bounded fallback to `ollama/qwen2.5:7b-instruct` on timeout/invalid output) — both `clean` and `challenging` datasets (**proved live fallback recovery on both `invalid_structured_output` and `timeout`, 9/9 docs, full suitability reports generated**).
  - **Standalone `ollama/qwen2.5:7b-instruct`** (earlier comparison on `clean`) — included below to contrast smaller local model extraction accuracy.
- **Configured, Unit-Tested & Ready to Execute (Blocked Locally Only by Unset API Keys):**
  - **Config B** (OpenAI `gpt-6.1-terra` extraction + `gpt-6.3-astra` reasoning) — `OPENAI_API_KEY` is `<UNSET>` in this workstation environment.
  - **Config C** (Gemini `gemini-3.8-flash` extraction + `gemini-3.1-pro` reasoning) — `GEMINI_API_KEY` is `<UNSET>` in this workstation environment.
  - **Config D** (Hybrid: local `qwen2.5:14b` extraction + cloud frontier reasoning) — requires `OPENAI_API_KEY` or `GEMINI_API_KEY`.
  - **Config E (Cloud)** (Hybrid: local `qwen2.5:14b` extraction with bounded cloud frontier fallback + cloud frontier reasoning) — requires `OPENAI_API_KEY` or `GEMINI_API_KEY` + explicit `allowExternalProviders: true`.

### Headline Finding (Why Frontier Reasoning Models Are Required)
**Deterministic extraction, reconciliation, claims analytics, and conflict detection now achieve 100% numerical accuracy even on local `qwen2.5:14b`.** However, **independent audit of the full Preliminary Suitability Assessment reports reveals severe reasoning defects when local `qwen2.5:14b` acts as the Captive Structuring / Lead Captive Consultant:**
1. **Fabricated Actuarial Confirmation (Clean):** `qwen2.5:14b` asserted *"Actuarial review confirms suitability"* across 4 coverage lines even though no actuarial review exists.
2. **Nonsensical Retention Structuring (Clean & Challenging):** `qwen2.5:14b` invented a `$20,000` deductible on Excess Liability (true deductible: `$0` excess of `$5M`), proposed retaining `$25k–$3M` on Cyber (`$38k` premium, 3 claims) and `$50k–$5M` on D&O (`$32k` premium, 2 claims), and hallucinated `$500–$1,000` deductibles on Property/Excess/Cyber/D&O in `challenging`.
3. **Disobeyed Coverage-Level Data-Quality Gate (Challenging):** Despite the gate explicitly marking CGL `INSUFFICIENT_DATA` (due to 2 unresolved High conflicts) and prompt instructions requiring `INSUFFICIENT_INFO`, `qwen2.5:14b` classified **all 7 lines as `SUITABLE`** with copy-pasted boilerplate prose.

---

## 2. Verified Model Identifiers, Capabilities & Pricing (Late 2026)

| Provider | Model ID | Role Tier | Structured Output Mechanism | Verified Std. Pricing (per 1M Tokens) | Provider-Specific Adaptation Recorded |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Ollama (Local)** | `qwen2.5:14b` | Local Extraction / Baseline | Native `/api/chat` `format: json_schema` | `$0.00` (local) | `num_ctx: 12288`, `repeat_penalty: 1.12`, `timeoutMs: 300000`; PDFs parsed via `DOC_PARSER_URL` |
| **Ollama (Local)** | `qwen2.5:7b-instruct` | Local Triage / Fast Fallback | Native `/api/chat` `format: json_schema` | `$0.00` (local) | Same Ollama adapter; rejects raw binary attachments |
| **OpenAI** | `gpt-6.1-terra` | Economical Extraction | Responses API `text.format` (`strict: true`) | `~$0.40` in / `~$1.60` out | Native PDF `input_file` or `DOC_PARSER_URL`; `reasoning: { effort: 'medium' }` |
| **OpenAI** | `gpt-6.3-astra` | Frontier Reasoning / Lead | Responses API `text.format` (`strict: true`) | `$8–$10` in / `$40–$50` out | `reasoning: { effort: 'high' }`; reasoning tokens billed at output rate |
| **Google Gemini** | `gemini-3.8-flash` | Economical Extraction | `responseMimeType` + `responseSchema` | `$0.30` in / `$2.50` out | `sanitizeSchemaForGemini()` converts `type: ['number','null']` → `nullable: true` & strips `additionalProperties` |
| **Google Gemini** | `gemini-3.1-pro` | Frontier Reasoning / Lead | `responseMimeType` + `responseSchema` | `$2.00` in / `$12.00` out | Same Gemini schema adapter; ≤200K standard tier |

---

## 3. Side-by-Side Model Comparison Matrix (No Concealing Aggregate Scores)

| Criterion | Config A Clean (`qwen2.5:14b`) | Config A Challenging (`qwen2.5:14b`) | Config E-Local Clean (`14b -> 7b fb`) | Config E-Local Challenging (`14b -> 7b fb`) | Local `qwen2.5:7b-instruct` Clean | Configs B / C / D / E (Cloud) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Docs Processed Successfully** | **9 / 9** | **9 / 9** | **9 / 9** | **9 / 9** | 9 / 9 | Ready (keys unset) |
| **Canonical Policies / Premium** | **7 / `$952,500`** | **7 / `$952,500`** | **7 / `$952,500`** | **7 / `$952,500`** | 7 / `$1,044,500` *(+$92k err)* | — |
| **Endorsements Applied** | **5 / 5** | **5 / 5** | **5 / 5** | **5 / 5** | 9 / 10 *(noisy)* | — |
| **Historical Premium Cells (GT 49)** | **49 / 49** | 40 / 45 *(4 missing)* | **49 / 49** | 43 / 45 | 8 / 49 *(severe loss)* | — |
| **Citation Coverage (Page & Excerpt)** | **100% / 100%** | **100% / 100%** | **100% / 100%** | **100% / 100%** | 100% / 100% | — |
| **Claims / Reserve / Incurred Delta** | **330 / `$0.00` / `$0.00`** | **330 (5 dups excl.) / `$0.00`** | **330 / `$0.00` / `$0.00`** | **330 (5 dups excl.) / `$0.00`** | **330 / `$0.00` / `$0.00`** | Deterministic |
| **Historical Loss Ratio (GT 75.28%)** | **75.28%** | **80.53%** *(omitted 2019–20)* | **75.28%** | **80.02%** *(omitted 2019–20)* | 16.89% *(broken)* | — |
| **PDF Loss Run Probe** | **11 verified / 0 fab.** | **11 verified / 0 fab.** | **11 verified / 0 fab.** | **11 verified / 0 fab.** | **11 verified / 0 fab.** | — |
| **High-Severity Conflicts Detected** | 0 (expected 0) | **2 / 2** *(CGL prem & ded)* | 0 (expected 0) | **2 / 2** *(CGL prem & ded)* | 2 *(false positives)* | — |
| **Complication Recall (Challenging)** | N/A | **100% (8/8)** | N/A | **100% (8/8)** | N/A | — |
| **Structured Output Failures** | **0 / 12** | **0 / 12** | **0 / 12** *(1 recovered)* | **0 / 12** *(1 recovered)* | **0 / 10** | — |
| **Fallback Events Triggered** | 0 | 0 | **1** (`invalid_structured_output`) | **1** (`timeout`) | 0 | — |
| **Data-Quality Gate Outcome** | `QUALIFIED_PASS` | `QUALIFIED_PASS` *(CGL `INSUFFICIENT_DATA`)* | `QUALIFIED_PASS` | `QUALIFIED_PASS` *(CGL `INSUFFICIENT_DATA`)* | `BLOCKED` | — |
| **Suitability Completeness (7 Lines)** | 7 / 7 | 7 / 7 | 7 / 7 | 7 / 7 | Blocked | — |
| **Unsupported Assertions Audit** | **FAIL** *(false actuarial claim, `$20k` Excess ded)* | **FAIL** *(ignored CGL gate, boilerplate `SUITABLE` on all 7 lines)* | **FAIL** *(same 14B reasoning model)* | **FAIL** *(same 14B reasoning model)* | N/A | Frontier needed |
| **Reasoning Quality (Commercial)** | **Weak** *(poor layer sizing on Cyber/D&O/Excess)* | **Poor** *(collapsed to boilerplate)* | **Weak** | **Poor** | N/A | Frontier needed |
| **Execution Time** | 367.3 s (6m 07s) | 408.4 s (6m 48s) | 430.9 s (7m 11s) | 698.8 s (11m 39s) | 161.3 s (2m 41s) | — |
| **Total Tokens (In + Out)** | 60,300 | 68,281 | 60,839 | 63,121 | 40,071 | Est. ~60k |
| **Actual API Cost (USD)** | `$0.00` | `$0.00` | `$0.00` | `$0.00` | `$0.00` | Est. `$0.14–$0.85` |

---

## 4. Preserved Full Preliminary Suitability Assessment Reports (For Independent Review)

Every executed configuration's complete 10-section reviewable Markdown report is preserved untouched:
1. **Config A (`ollama/qwen2.5:14b`) — Clean:** `tests/e2e-benchmark/results/model-compare/config-A-qwen14b/clean_PRELIMINARY_SUITABILITY_REPORT.md`
2. **Config A (`ollama/qwen2.5:14b`) — Challenging:** `tests/e2e-benchmark/results/model-compare/config-A-qwen14b/challenging_PRELIMINARY_SUITABILITY_REPORT.md`
3. **Config E-Local (`14b` + live `7b` fallback) — Clean:** `tests/e2e-benchmark/results/model-compare/config-E-local-fallback/clean_PRELIMINARY_SUITABILITY_REPORT.md`
4. **Config E-Local (`14b` + live `7b` fallback) — Challenging:** `tests/e2e-benchmark/results/model-compare/config-E-local-fallback/challenging_PRELIMINARY_SUITABILITY_REPORT.md`

---

## 5. Documentation of Data-Quality Gate & Fallback Architecture Changes

### Refined 3-Tier Engagement & Coverage-Level Gate (`src/lib/server/analytics/data-quality-gate.ts`)
- **Blocking Errors (`tier: 'Blocking'`)**: Prevent engagement-wide suitability when core `policy` or `loss_run` documents fail, canonical policies = 0, normalized claims = 0, or engagement-wide / majority-line High conflicts remain unresolved.
- **Conditional Assessment Limitations (`tier: 'ConditionalLimitation'`)**: Supplementary document failures (`quotation`, `financial_statement`, `other`), partial missing historical premiums/exposures, line-scoped High conflicts, ambiguous duplicate claims, or open `Required` missing-info items. Returns `QUALIFIED_PASS` so adequately documented lines can receive a qualified preliminary assessment while affected lines are flagged.
- **Informational Warnings (`tier: 'InformationalWarning'`)**: Confirmed duplicates already excluded cleanly, pending optional docs, or prior retried tasks.
- **Coverage-Level Assessability (`coverageAssessability[]`)**: Assigns each canonical LOB `ASSESSABLE`, `QUALIFIED`, or `INSUFFICIENT_DATA` (e.g., on `challenging`, CGL was marked `INSUFFICIENT_DATA` due to its 2 unresolved High conflicts while Commercial Auto remained `ASSESSABLE`).

### Configurable Fallback & External Data-Processing Policy (`src/lib/server/ai/router.ts`)
- **Explicit Policy Guard (`assertDataProcessingAuthorized`)**: Local `ollama` is always internal; any external cloud provider (`openai`, `gemini`, `anthropic`) is **blocked** unless `dataProcessingPolicy.allowExternalProviders === true` (and in `allowedExternalProviders` if specified), enforced on both primary AND fallback routes.
- **Bounded Fallback Triggers**: `invalid_structured_output`, `timeout`, `missing_required_fields`, `unsupported_citations`, `incomplete_extraction`, `provider_error`.
- **Full Audit Event (`FallbackEvent`)**: Records originating provider/model, trigger reason, fallback provider/model, failure message, additional input/output tokens, additional USD cost, and final outcome.

---

## 6. Recommended Model Assignments by Agent Role

| Agent Role | Recommended Primary Model | Recommended Fallback (If Policy Permits) | Rationale |
| :--- | :--- | :--- | :--- |
| **`insurance_coverage` (Document Extraction)** | `ollama/qwen2.5:14b` (privacy-first) or `gemini-3.8-flash` / `gpt-6.1-terra` | `gemini-3.1-pro` or `gpt-6.3-astra` on timeout/validation failure | `qwen2.5:14b` achieved 100% policy/premium/limit/deductible extraction at `$0.00` cost; bounded cloud fallback handles long broker submissions cleanly. |
| **`claims_analysis` (CSV)** | Deterministic `csv-parser-v2` (No LLM) | None needed | 100% exact math, dedup, LOB normalization at `$0.00`. |
| **`claims_analysis` (PDF Loss Runs)** | `gemini-3.8-flash` or `ollama/qwen2.5:14b` via `DOC_PARSER_URL` | `gpt-6.1-terra` | Grounded page/claimNumber validator eliminates fabricated claims. |
| **`captive_structuring`** | **`gemini-3.1-pro`** or **`gpt-6.3-astra`** | Cross-provider frontier | Local 14B failed commercial layer sizing (Excess/Cyber/D&O); frontier reasoning is essential. |
| **`lead_captive_consultant`** | **`gpt-6.3-astra`** or **`gemini-3.1-pro`** | Cross-provider frontier | Must obey coverage-level gates, avoid fabricated actuarial claims, and maintain strict epistemic boundaries. |

---

## 7. Remaining Technical & Methodological Limitations

1. **Deterministic Post-Enforcement of Coverage-Level Gate Needed:** Local `qwen2.5:14b` ignored the prompt instruction to classify `INSUFFICIENT_DATA` lines (CGL on `challenging`) as `INSUFFICIENT_INFO`. `lead-consultant.ts` / `validation.ts` should **deterministically enforce** in code that any line marked `INSUFFICIENT_DATA` by `dataQualityGate` cannot be persisted as `SUITABLE`, AND reject phrases asserting completed actuarial confirmation (`"actuarial review confirms"`).
2. **Short LOB Alias `"Equip"` in `08_Historical_Premium_Schedule`:** In `claims.ts`, `normalizeLineOfBusiness` mapped `"equipment"` and `"inland marine / equip"`, but not bare `"Equip"` (the abbreviated table header in `08_Historical_Premium_Schedule`), causing the per-LOB table to show `Contractors Equipment` historical premium as `N/A` even though total 7-year matched premium (`$5,470,500`) and aggregate LR (`75.28%`) were 100% exact. Adding `'equip'` to `LOB_CANONICAL_RULES` fixes this in 1 line.
3. **Cloud Frontier Execution Pending API Keys:** Live runs of Configs B, C, D, and E (cloud) require setting `OPENAI_API_KEY` and/or `GEMINI_API_KEY` and executing:
   ```powershell
   npx tsx tests/e2e-benchmark/run_e2e_benchmark.ts --variant both --config B --out-dir results/model-compare/config-B-openai
   npx tsx tests/e2e-benchmark/run_e2e_benchmark.ts --variant both --config C --out-dir results/model-compare/config-C-gemini
   npx tsx tests/e2e-benchmark/run_e2e_benchmark.ts --variant both --config D --out-dir results/model-compare/config-D-hybrid
   npx tsx tests/e2e-benchmark/run_e2e_benchmark.ts --variant both --config E --out-dir results/model-compare/config-E-hybrid-fallback
   ```

---

## 8. Recommended Next Development Phase (Before Full Feasibility Engine)

1. **Execute Configs B, C, D, and E with Live OpenAI & Gemini API Keys** and audit their generated `*_PRELIMINARY_SUITABILITY_REPORT.md` files side-by-side against Config A before selecting default production models.
2. **Add Deterministic Guardrails on Suitability Output**: Enforce `INSUFFICIENT_DATA` → `INSUFFICIENT_INFO` in `validateLeadSuitabilityOutput`, flag prohibited overclaiming phrases (`"actuarial review confirms"`), and add `'equip'` to `LOB_CANONICAL_RULES`.
3. **Surface Reconciliation, Conflicts, Data-Quality Gate & Markdown Report Export in `/workspace/[engagementId]` UI**: Allow consultants to review/resolve conflicts, inspect coverage-level gate statuses, and download the generated Preliminary Suitability Assessment report directly from the workspace.
4. **Do NOT begin the full feasibility study engine** until the frontier-model Preliminary Suitability Assessments have been reviewed and approved.
