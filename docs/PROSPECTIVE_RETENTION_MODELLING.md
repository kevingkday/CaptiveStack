# CaptiveStack — Prospective & Retrospective Risk Retention Modelling (`PROSPECTIVE_RETENTION_MODELLING.md`)

**Modules:** `src/lib/server/analytics/retention-model.ts` + `services/actuarial-engine/engine.py` (`retention_layer_calculation`, `adverse_loss_scenarios`, `sensitivity_analysis`)

---

## 1. Strengthened Retrospective Engine (`deterministic-retention-retrospective-v1`)

Hardened in Phase 9 to handle real-world commercial loss-run complexities safely:
- **Currency Consistency Guard (`MIXED_CURRENCY_DATA`):** Blocks calculation if claims contain mixed currencies (e.g., CAD + USD) instead of silently summing incompatible amounts.
- **Explicit Occurrence IDs vs. Date Approximation:** Uses carrier `occurrenceId` when present; emits `OCCURRENCE_GROUPING_APPROXIMATION` when falling back to date + LOB grouping.
- **Policy-Limit Right-Censoring (`POTENTIAL_RIGHT_CENSORING`):** Flags claims reaching $\ge 98\%$ of `policyLimitAmount`.
- **LAE & Recoveries Transparency:** Supports `laeTreatment: 'included_in_loss' | 'excluded_from_layer'` and emits `RECOVERIES_NETTED_IN_LOSS` when recoveries are present.
- **Net-of-Deductible Censoring (`CENSORED_BELOW_EXISTING_DEDUCTIBLE`):** Never fabricates ground-up losses below reported deductibles.

---

## 2. Prospective Retention Modelling (`evaluateProspectiveRetentionScenario`)

Extends retention analysis to modelled future loss distributions via the Python Actuarial Service:
- Supports both **Compound Frequency-Severity** (Poisson / Negative Binomial + Lognormal / Gamma) and **Discrete Event** (Binomial-Fixed) prospective distributions.
- Computes: `expected_gross_loss`, `expected_retained_loss`, `expected_transferred_loss_theoretical`, `retained_share_pct`, adverse quantiles (`p75`, `p90`, `p95`, `p99`), `retained_tvar_95`, `prob_aggregate_cap_breach`, stress shocks (`adverse_loss_scenarios`), and one-way sensitivity grids (`sensitivity_analysis`).
- **Mandatory Market Disclaimer:** Every output explicitly states that theoretical transferred losses represent mathematical slicing above the modelled layer only and **do not** represent actual reinsurance market availability, pricing, or fronting terms.
