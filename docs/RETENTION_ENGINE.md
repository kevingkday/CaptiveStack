# CaptiveStack — Initial Risk Retention Modelling Engine (Phase 5)

**Module:** `src/lib/server/analytics/retention-model.ts`  
**Engine Version:** `deterministic-retention-retrospective-v1`  
**Persistence:** `retention_scenarios` table (`drizzle/0007_workspace_retention_feasibility.sql`)  
**Workspace UI:** Interactive **Risk Retention** tab in `src/routes/workspace/[engagementId]/+page.svelte`

---

## 1. Purpose & Strict Actuarial Boundary

The Initial Risk Retention Modelling Engine is the first deterministic analytical component of the feasibility study. Using normalized historical claims, it slices historical loss experience across alternative retention structures so clients, consultants, and the Captive Structuring Agent can compare historical retained vs. transferred losses side by side.

> **CRITICAL BOUNDARY:** Every output is tagged `analysisBasis: 'RETROSPECTIVE_HISTORICAL_ONLY'` with an explicit non-actuarial disclaimer. This engine does **not** perform loss development (LDF/IBNR), trend/inflation adjustment, exposure scaling, stochastic simulation, or reinsurance pricing, and **never** represents historical calculations as a completed actuarial feasibility study.

---

## 2. Supported Parameters

| Parameter | Description |
| :--- | :--- |
| `scenarioName` | Human-readable scenario label (e.g., *"Auto Working Layer $10k–$100k ($350k Agg)"*) |
| `lineOfBusiness` | Canonical line of business or `'ALL'` |
| `basis` | `'per_claim'` or `'per_occurrence'` (date + LOB grouped with explicit approximation flag) |
| `existingDeductible` | Current policy deductible (used to compute incremental retention vs. existing baseline) |
| `proposedDeductible` | Direct client deductible below captive/retention layer attachment |
| `attachmentPoint` | Retention layer attachment point (`effectiveAttachment = max(proposedDeductible, attachmentPoint)`) |
| `layerLimit` | Width of captive/retention layer (`null` = unlimited above attachment) |
| `aggregateRetentionLimit` | Annual aggregate stop-loss cap on retained layer losses (`null` = uncapped) |
| `coverageRestrictions` | Optional keyword filters excluding specific sub-perils from retention |
| `lossBasisDeclared` | `'ground_up' | 'net_of_deductible' | 'policy_limited' | 'unknown'` |

---

## 3. Deterministic Layer Mathematics

For each eligible non-duplicate loss unit $L = \max(0, \text{incurredLoss})$ in policy year $y$:

1. **Client Deductible Retained:** $\min(L, D_{\text{proposed}})$
2. **Gross Layer Loss (Before Aggregate Cap):**
   $$\text{LayerLoss}(L) = \begin{cases} \min\big(\max(0, L - A_{\text{eff}}),\; W\big) & \text{if layer limit } W \text{ is finite} \\ \max(0, L - A_{\text{eff}}) & \text{otherwise} \end{cases}$$
3. **Excess Transferred Above Layer:** $\max(0, L - (A_{\text{eff}} + W))$ (plus any gap between $D_{\text{proposed}}$ and $A_{\text{eff}}$)
4. **Annual Aggregate Stop-Loss Cap (Policy Year $y$):**
   - $\text{LayerRetained}_y = \min\big(\sum \text{LayerLoss}(L),\; \text{AggCap}\big)$
   - $\text{AggStopLossRecovery}_y = \max\big(0,\; \sum \text{LayerLoss}(L) - \text{AggCap}\big)$
   - $\text{TotalRetained}_y = \sum \text{ClientDed}(L) + \text{LayerRetained}_y$
   - $\text{TotalTransferred}_y = \sum \text{Excess}(L) + \text{AggStopLossRecovery}_y$

Exact conservation holds in every policy year: $\text{TotalRetained}_y + \text{TotalTransferred}_y = \text{TotalHistoricalIncurred}_y$.

---

## 4. Censoring, Immaturity & Credibility Safeguards

The engine **never invents ground-up losses** when historical claims are reported net of deductibles or capped by policy limits. Instead, it emits explicit `dataFlags` and classifies `dataSuitabilityStatus` (`SUITABLE_FOR_RETROSPECTIVE_ONLY`, `QUALIFIED_CENSORED_OR_IMMATURE`, or `UNSUITABLE_INSUFFICIENT_DATA`):

- `CENSORED_BELOW_EXISTING_DEDUCTIBLE`: Triggered when `lossBasisDeclared === 'net_of_deductible'` or proposed retention drops below observed historical deductibles.
- `HIGH_OPEN_RESERVE_IMMATURITY`: Triggered when open case reserves exceed 25% of total incurred losses (undeveloped reserves, no IBNR).
- `LOW_STATISTICAL_CREDIBILITY`: Triggered when eligible claim count $< 25$.
- `LIMITED_HISTORICAL_SPAN`: Triggered when fewer than 5 policy years of claims are present.
- `POTENTIAL_RIGHT_CENSORING`: Triggered when claims are declared policy-limited.
- `OCCURRENCE_GROUPING_APPROXIMATION`: Informational flag whenever `per_occurrence` date-grouping is used without explicit carrier occurrence IDs.

---

## 5. Automated Verification

Covered by unit tests in `src/lib/server/phase3-workspace-retention.test.ts`:
- Exact per-claim retention, layer limit, and annual aggregate stop-loss math (including aggregate cap breach tracking).
- Censoring detection confirming reported historical incurred totals are never fabricated upward.
- Per-occurrence date grouping and multi-scenario side-by-side comparison (`compareRetentionScenarios`).
