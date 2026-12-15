# CaptiveStack — Python Actuarial Calculation Service (`ACTUARIAL_ENGINE.md`)

**Service Directory:** `services/actuarial-engine/`  
**Engine Version:** `python-actuarial-v1.0.0`  
**Libraries:** NumPy, SciPy, pandas, statsmodels, FastAPI, Pydantic  
**Interfaces:** Authenticated REST (`POST /api/v1/tools/{tool_name}`) + MCP JSON-RPC (`POST /mcp` supporting `tools/list` and `tools/call`)  
**TypeScript Client & Persistence:** `src/lib/server/analytics/actuarial-client.ts` → `actuarial_calculation_runs`

---

## 1. Design Principle: Zero LLM Actuarial Arithmetic

AI agents never perform authoritative actuarial or financial arithmetic directly. Every calculation is executed by the model-independent Python Actuarial Service behind Bearer-token internal authentication and persisted with complete reproducibility metadata:

- `engine_version`, `dataset_version`, `assumption_versions`, `methodology`, `parameters`, `random_seed`, `computed_at`, `reproducibility_hash` (SHA-256 prefix), `warnings`, `limitations`, `status` (`Completed | Blocked`), and `output`.

---

## 2. All 17 Validated Analytical Tools

| # | Tool Name | Methodology & Data-Integrity Safeguards |
| :---: | :--- | :--- |
| 1 | `exposure_adjusted_frequency` | Exposure-weighted empirical frequency; excludes missing/non-positive exposure years without fabricating exposure; returns `Blocked` if no valid years exist. |
| 2 | `historical_severity_analysis` | Mean, std, CV, skewness, kurtosis, order statistics (p50–p99), open-reserve immaturity ratio, net-of-deductible & policy-limited warnings. |
| 3 | `large_loss_segmentation` | Attritional vs. excess-of-threshold split, excess ratio, and top-3 concentration. |
| 4 | `frequency_distribution_fitting` | MLE Poisson vs. Negative Binomial comparison (overdispersion variance-to-mean ratio, AIC, BIC). |
| 5 | `severity_distribution_fitting` | MLE (`floc=0`) across Lognormal, Gamma, Weibull, and Lomax (Pareto Type II) with left-truncation threshold handling and right-censoring warnings; blocks when $n < 10$. |
| 6 | `goodness_of_fit_diagnostics` | Kolmogorov-Smirnov, Cramér-von Mises, and 6-point empirical vs. theoretical Q-Q comparison. |
| 7 | `parameter_uncertainty` | Seeded non-parametric bootstrap 90% and 95% confidence intervals for mean and 95th percentile severity. |
| 8 | `credibility_assessment` | Classical Limited Fluctuation credibility for frequency and compound pure premium ($N_0 = (z/k)^2(1+\text{CV}^2)$) + complement of credibility weight. |
| 9 | `exposure_adjustments` | Proportional historical-to-prospective exposure on-leveling; skips missing exposure years with warnings. |
| 10 | `loss_trend_inflation_adjustment` | Compound annual frequency and severity trend on-leveling to prospective policy period. |
| 11 | `loss_development_ibnr` | Volume-weighted Chain-Ladder LDFs and IBNR when a valid $\ge 3 \times 3$ multi-valuation triangle is supplied; **explicitly refuses (`Blocked`) to fabricate missing triangles**. |
| 12 | `prospective_frequency_severity_model` | Analytical Collective Risk Model moments (expected aggregate loss, variance, CV, pure premium per unit). |
| 13 | `bernoulli_binomial_model` | Exact discrete $\text{Binomial}(n, p)$ event & payout distribution, PMF/CDF table, exact quantiles (p50–p99.5), and low/base/high parameter uncertainty band (ideal for New Programs such as Prize Indemnity). |
| 14 | `aggregate_loss_simulation` | Seeded Monte Carlo simulation (10,000–50,000 trials) for Compound Poisson/NegBin + Lognormal/Gamma or Binomial-Fixed; outputs Mean, Std, VaR (p50–p99), and TVaR (95/99). |
| 15 | `retention_layer_calculation` | Prospective Monte Carlo per-claim deductible, layer attachment/limit, and annual aggregate stop-loss slicing; explicitly warns that theoretical transferred loss $\neq$ market availability. |
| 16 | `adverse_loss_scenarios` | Frequency shock, severity shock, and combined adverse stress scenarios. |
| 17 | `sensitivity_analysis` | One-way sensitivity grid across frequency/probability or severity multipliers. |

---

## 3. Automated Analytical Verification

Verified in `services/actuarial-engine/test_engine.py` (**7 / 7 pytest suites passing**):
- Exact Binomial analytical match ($n=2000, p=0.00008, \text{payout}=\$50,000 \Rightarrow E[\text{Loss}]=\$8,000.00$).
- Exact 3×3 Chain-Ladder LDF ($[1.5, 1.2]$) and IBNR ($\$180.00$).
- Strict `Blocked` refusal when loss triangle or exposure data is missing.
- Fixed-seed Monte Carlo bit-exact reproducibility and SHA-256 `reproducibility_hash`.
- Unauthenticated HTTP `401` rejection and authenticated REST + MCP `/mcp` round-trip.
