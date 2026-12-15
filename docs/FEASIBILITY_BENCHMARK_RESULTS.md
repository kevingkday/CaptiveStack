# CaptiveStack — Autonomous Actuarial & Prospective Feasibility Benchmark Results

**Executed:** December 15, 2026  
**Inference Mode:** 100% Live Frontier Reasoning (`openai/gpt-6.3-astra` high reasoning + Independent Methodology Reviewer with `gemini/gemini-3.8-flash` primary & resilient frontier fallback) + Live Authenticated Python Actuarial Calculation Service (`python-actuarial-v1.0.0`). Zero mocked LLM responses.  
**Machine-Readable Artifacts:** `tests/e2e-benchmark/results/autonomous-actuarial/`

---

## 1. Benchmark Execution Summary (Tests A, B, C & D)

| Test Case | Pathway | Deterministic Tool Calls | Duration | Live API Spend | Independent Methodology Verdict | Key Quantitative Result / Verification |
| :--- | :--- | :---: | :---: | :---: | :---: | :--- |
| **Test A — Existing Commercial Program** (`Pacific Ridge Civil Infrastructure Ltd.`, Auto, 7 yrs) | `existing_program` | 11 | 235.9s | `$0.7470` | `REVISIONS_REQUIRED` | Expected Retained: `$138,447.67` · Retained P95: `$245,717.21` · Missing loss triangle properly `Blocked` |
| **Test B — New Insurance Product** (`Cascade Charity Golf Classic` Hole-in-One Prize Indemnity, $n=2000$, `$50k` prize) | `new_program` | 4 | 329.8s | `$0.9510` | `REVISIONS_REQUIRED` | Exact Binomial Expected Loss: `$8,000.00` · $P(N\ge 1)=14.79\%$ · Exact P99: `$100,000` (no historical loss run required) |
| **Test C — Incomplete & Censored Data** (missing exposures, 7 claims, net-of-deductible, policy-limited, 1-row triangle) | `existing_program` | 4 | 0.03s | `$0.0000` | N/A (Deterministic Gate) | Missing exposure `Blocked=true`, Severity fit `Blocked=true`, Missing triangle `Blocked=true`, 2 censoring/immaturity warnings |
| **Test D — Independent Holdout** (`Boreal Regional Cold-Chain Logistics Ltd.`, 128 claims, 5 yrs — **untuned**) | `existing_program` | 5 | 147.2s | `$0.2943` | `REVISIONS_REQUIRED` | Expected Retained: `$535,806.42` · Retained P95: `$716,312.30` |

**Total Live Frontier Benchmark Spend:** `$1.9924` across 24 deterministic Python actuarial calculations and 7 live frontier reasoning calls.

---

## 2. Value Demonstrated by Independent Actuarial Methodology Review (Zero Rubber-Stamping)

Every live test (A, B, and D) received substantive, mathematically verified objections rather than superficial agreement. Most notably, on **Test B (Prize Indemnity)**, the Independent Methodology Reviewer:
1. Independently verified the exact Binomial moments ($E[N]=0.16, E[L]=\$8,000.00, P(N\ge 1)=14.7862\%$).
2. **Caught a real discrete-distribution Expected Shortfall bug (`F07`)** in the initial engine (`np.mean(agg[agg >= p95])` averaged 15.35% of scenarios instead of the conventional worst-5% fractional-tail Expected Shortfall $\text{ES}_{0.95} = q_{0.95} + E[(L - q_{0.95})^+]/(1-0.95) \approx \$62,138.33$).
3. **Caught a real stress-test parameter bug (`F08`)** where `binomial_fixed` `severity_shock` scaled event probability instead of `payout_per_event`.
4. **Both defects were immediately fixed in `services/actuarial-engine/engine.py`** and verified via `pytest` (7/7 passing).

---

## 3. Complete Generated Reports & Machine-Readable Results

- `tests/e2e-benchmark/results/autonomous-actuarial/benchmark_summary.json`
- `tests/e2e-benchmark/results/autonomous-actuarial/test_A_existing_construction.json` & `test_A_existing_construction_REPORT.md`
- `tests/e2e-benchmark/results/autonomous-actuarial/test_B_new_prize_indemnity.json` & `test_B_new_prize_indemnity_REPORT.md`
- `tests/e2e-benchmark/results/autonomous-actuarial/test_C_incomplete_censored.json`
- `tests/e2e-benchmark/results/autonomous-actuarial/test_D_holdout_cold_chain.json` & `test_D_holdout_cold_chain_REPORT.md`
- Preserved Independent Holdout Dataset: `tests/e2e-benchmark/holdout/boreal_cold_chain_holdout.json`

---

## 4. Regression & Integration Verification

- **TypeScript / SvelteKit Test Suite (`npm test`):** **113 / 113 tests passing** across 39 suites (including `phase4-autonomous-actuarial.test.ts` covering multi-tenant isolation, confidential query sanitization, verified actuary approval gating, sliding-window rate limiting, durable background runs, idempotent checkpointing, stale-heartbeat recovery, budget limits, new-program pathway DAG skipping, mixed-currency blocking, and anti-rubber-stamp methodology review validation).
- **Python Actuarial Service (`pytest`):** **7 / 7 tests passing** covering all 17 tools, exact Binomial & 3×3 Chain-Ladder analytical solutions, missing-triangle refusal, fixed-seed reproducibility, REST Bearer auth, and MCP `/mcp` JSON-RPC.
- **Typecheck & Production Build:** `npm run check` (**0 errors, 0 warnings**), `npm run build` (**succeeded**).

---

## 5. Remaining Methodological & Commercial Limitations

1. **Not a Professionally Approved Feasibility Study:** All generated reports remain AI-assisted preliminary analyses requiring review and formal sign-off by a verified credentialed human actuary (`FCAS`/`FCIA`), licensed commercial broker, captive manager, and legal/tax counsel.
2. **Live External Search Keys:** `SERPAPI_API_KEY` / `FIRECRAWL_API_KEY` are supported in `actuarial-research.ts` with mandatory query sanitization, but were not set in local `.env` during this run (the agent appropriately flagged all proposed ranges as `AI_HYPOTHESIS` rather than fabricating verified external benchmarks).
3. **Cloudflare Workflows / Queues Worker Deployment:** Durable state tables, non-blocking `202 Accepted` APIs, checkpointing, and recovery are implemented and verified; binding a dedicated Cloudflare Workflow / Queue consumer Worker for automated unattended step advancement is required before production onboarding.
4. **Pro Forma Financials, Reinsurance Quotes & Regulatory Capital:** Scheduled for the subsequent feasibility phase (detailed in `docs/AUTONOMOUS_FEASIBILITY_ARCHITECTURE.md` Section 4); no market reinsurance quotations or domicile statutory rules have been fabricated.
