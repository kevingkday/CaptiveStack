# CaptiveStack — Phased Feasibility Development Roadmap (Phase 6)

**Scope:** Architecture and implementation roadmap for full prospective captive feasibility capabilities beyond the current Preliminary Suitability & Retrospective Retention Modelling foundation.  
**Governance Rule:** No market reinsurance quotes, actuarial assumptions, or domicile statutory capital figures may be fabricated by AI agents. Every prospective parameter must originate from a validated calculation service, external actuarial/market input, or explicitly labeled consultant assumption subject to professional review.

---

## Phase 6A — Prospective Actuarial & Loss Modelling Services (Python Microservice)

| Capability | Deterministic Calculation Service | Specialist AI Agent | External Data / Professional Inputs Required |
| :--- | :--- | :--- | :--- |
| **1. Loss Development & IBNR** | Chain-Ladder, Bornhuetter-Ferguson, and Cape Cod LDF triangles (`services/actuarial-engine/`) | `actuarial_research` | Multi-valuation historical loss triangles (annual valuation snapshots) and/or industry benchmark LDFs (e.g., NCCI/ISO/IBC) supplied by a qualified casualty actuary |
| **2. Exposure & Inflation Adjustments** | Historical-to-prospective on-leveling using payroll, revenue, vehicle counts, TIV, and CPI/loss-cost trend indices | `actuarial_research` | Verified 5–7 year exposure schedule + prospective year budget exposures; actuarial loss trend selections |
| **3. Prospective Frequency & Severity Modelling** | MLE / Method-of-Moments fitting (Poisson / Negative Binomial frequency; Lognormal / Pareto / Gamma / Weibull severity) with left-truncation & right-censoring likelihoods | `actuarial_modelling` | Ground-up or explicitly deductible-flagged claim-level loss runs; actuarial credibility weighting (Bühlmann-Straub) |
| **4. Stochastic Simulation** | 10,000–50,000 trial Monte Carlo aggregate loss distribution with fixed reproducible seed, producing Mean, 75th, 90th, 95th, 99th percentiles, and TVaR | `actuarial_modelling` & `independent_actuarial_methodology_review` | Fitted frequency/severity parameters, correlation matrix across lines (copula assumptions), and retention layer specs |
| **5. Adverse Loss Scenarios** | Deterministic stress tests (e.g., 2× historical worst year, simultaneous multi-line shock, reserve deterioration +25%) | `actuarial_modelling` | Client balance-sheet liquidity & covenant thresholds |

---

## Phase 6B — Reinsurance, Capital, Collateral & Comparative TCOR

| Capability | Deterministic Calculation Service | Specialist AI Agent | External Data / Professional Inputs Required |
| :--- | :--- | :--- | :--- |
| **6. Reinsurance & Fronting Structures** | Layer pricing calculator accepting explicit per-occurrence excess, aggregate stop-loss, and fronting fee inputs (never invented) | `reinsurance_and_fronting` | Indicative or firm broker/reinsurer market indications, fronting carrier credit & collateral terms |
| **7. Capital & Collateral Requirements** | Minimum statutory capital + risk-based solvency buffer (e.g., 95th/99th percentile minus funded loss pick) + LOC fee / opportunity cost of capital | `capital_and_financing` | Bank LOC pricing & credit facility capacity; parent balance sheet & surety bonding impact |
| **8. Comparative Total Cost of Risk (TCOR)** | Apples-to-apples TCOR comparing Traditional, Higher Deductible, Group Captive, Cell, and Single-Parent across Expected, 75th, and 95th percentile outcomes | `financial_modelling` | Confirmed traditional renewal quotes, captive management/audit/actuarial operating expense quotes |
| **9. Multi-Year Financial Projections** | 5-year and 10-year pro forma Income Statement, Balance Sheet, Cash Flow, and Solvency Ratio projections (Expected & Adverse cases) | `financial_modelling` | Investment yield assumptions (conservative short-duration fixed income), payout patterns, dividend/capital-call rules |

---

## Phase 6C — Regulatory, Tax, Structure Pathways & Professional Sign-Off

| Capability | Deterministic Calculation Service | Specialist AI Agent | External Data / Professional Inputs Required |
| :--- | :--- | :--- | :--- |
| **10. Regulatory Capital & Domicile Comparison** | Versioned domicile rule registry storing verified statutory minimums, premium-to-surplus ratios, and filing deadlines with effective dates | `regulatory_and_domicile_research` | Authoritative domicile insurance statutes & regulator guidance (e.g., BC FICOM/BCFSA, Vermont, Cayman, Bermuda, Barbados) verified by captive manager/counsel |
| **11. Group Captive Participation** | Member-layer + risk-sharing pool (A/B fund) cash-flow & collateral sharing model | `captive_structuring` | Target group captive offering memorandum, dividend history, and joint-and-several / assessment terms |
| **12. New Captive Formation** | Formation budget, capitalization schedule, governance & service-provider timeline | `captive_structuring` & `regulatory_and_domicile_research` | Captive manager feasibility & formation fee proposals, fronting carrier onboarding lead times |
| **13. Professional Actuarial & Legal Review** | Authorized `professional_reviews` sign-off workflow with automatic material-change invalidation (already implemented in Phase 3) | `independent_overall_feasibility_review` | Signed Statement of Actuarial Opinion (FCAS/FCIA), legal/regulatory review memo, and tax opinion (CPA/tax counsel) |

---

## Sequencing & Gate Criteria

1. **Gate 1 (Current — Ready for Staging Review):** Reconciled program, normalized claims, Data-Quality Gate, Preliminary Suitability, Retrospective Retention Engine, Client/Consultant/Reviewer Workspace.
2. **Gate 2 (Phase 6A):** Python Actuarial Microservice deployed with reproducible unit-tested LDF, trend, and Monte Carlo engines; zero LLM arithmetic.
3. **Gate 3 (Phase 6B):** Pro forma 5/10-year TCOR & capital engine integrated with explicit market-quote provenance (distinguishing `INDICATIVE_ASSUMPTION` from `BINDING_QUOTE`).
4. **Gate 4 (Phase 6C):** Full Feasibility Study assembly with mandatory qualified actuary, broker, and tax/legal sign-off before any client-ready final feasibility report can be marked `Professionally Approved`.
