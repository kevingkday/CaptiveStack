"""
Automated Ground-Truth Evaluation Scorer for CaptiveStack E2E Benchmark.

Compares `results/{variant}_run_output.json` against `data/{variant}/ground_truth.json`
and computes structured evaluation metrics + generates `results/evaluation_metrics.json`.

Usage:
  python tests/e2e-benchmark/evaluate_results.py
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from config import DATA_DIR, RESULTS_DIR


# Illustrative API pricing ($ per 1M tokens) for cost projection when run locally on Ollama
ILLUSTRATIVE_CLOUD_PRICING_PER_1M = {
    "openai_tier_estimate": {"input": 2.50, "output": 10.00},
    "gemini_flash_estimate": {"input": 0.30, "output": 2.50},
}


def norm_text(s: Optional[str]) -> str:
    return re.sub(r"[^a-z0-9]+", " ", (s or "").lower()).strip()


def match_policy_to_gt(
    gt_pol: Dict[str, Any], extracted_policies: List[Dict[str, Any]]
) -> List[Dict[str, Any]]:
    """Find all extracted policy rows matching a ground-truth policy (by policy_number or LOB)."""
    gt_num = norm_text(gt_pol["policy_number"])
    gt_lob = norm_text(gt_pol["line_of_business"])
    lob_keywords = {
        "commercial general liability": ["general liability", "cgl"],
        "commercial automobile": ["auto", "automobile", "fleet"],
        "contractors equipment": ["equipment", "inland marine"],
        "commercial property": ["property"],
        "excess liability": ["excess", "umbrella"],
        "cyber liability": ["cyber"],
        "directors and officers liability": ["directors", "d o", "d&o", "officers"],
    }
    keys = lob_keywords.get(gt_lob, [gt_lob])

    matches = []
    for ep in extracted_policies:
        ep_num = norm_text(ep.get("policyNumber"))
        ep_lob = norm_text(ep.get("lineOfBusiness"))
        if (gt_num and ep_num and gt_num == ep_num) or any(k in ep_lob for k in keys):
            # Package policy shares policy_number across Equipment & Property, so disambiguate by LOB
            if gt_num == "pth pkg 2025 61205" and ep_num == gt_num:
                if any(k in ep_lob for k in keys):
                    matches.append(ep)
            else:
                matches.append(ep)
    return matches


def evaluate_variant(variant: str, results_dir: Path = RESULTS_DIR) -> Dict[str, Any]:
    gt = json.loads((DATA_DIR / variant / "ground_truth.json").read_text(encoding="utf-8"))
    run_path = results_dir / f"{variant}_run_output.json"
    if not run_path.exists():
        raise FileNotFoundError(f"Missing run output: {run_path}")
    run = json.loads(run_path.read_text(encoding="utf-8"))

    extracted_policies = run["programExtraction"]["extractedPolicies"]
    extracted_provisions = run["programExtraction"]["extractedProvisions"]
    missing_queue = run["missingInformationQueue"]
    snapshot = run["lossRunNormalization"]["deterministicSnapshot"]
    gt_analytics = gt["expected_claims_analytics"]
    suitability = run["suitabilityAssessment"]

    # 1. Document Extraction & Numerical Accuracy (Policies)
    policy_checks = []
    policies_found = 0
    premium_exact = 0
    limit_exact = 0
    deductible_exact = 0
    trigger_exact = 0

    for gt_pol in gt["expected_policies"]:
        matches = match_policy_to_gt(gt_pol, extracted_policies)
        found = len(matches) > 0
        if found:
            policies_found += 1

        # Pick best match (prefer exact policy number + non-null premium)
        best = None
        if matches:
            matches_sorted = sorted(
                matches,
                key=lambda m: (
                    1 if norm_text(m.get("policyNumber")) == norm_text(gt_pol["policy_number"]) else 0,
                    1 if m.get("annualPremium") is not None else 0,
                    len(m.get("coverages") or []),
                ),
                reverse=True,
            )
            best = matches_sorted[0]

        prem_ok = False
        lim_ok = False
        ded_ok = False
        trig_ok = False
        extracted_prem = None
        extracted_lim = None
        extracted_ded = None

        if best:
            extracted_prem = best.get("annualPremium")
            if extracted_prem is not None and abs(float(extracted_prem) - gt_pol["annual_premium"]) <= 1.0:
                prem_ok = True
                premium_exact += 1

            if norm_text(best.get("coverageTrigger")) == norm_text(gt_pol["coverage_trigger"]):
                trig_ok = True
                trigger_exact += 1

            covs = best.get("coverages") or []
            limits = [c.get("limitAmount") for c in covs if c.get("limitAmount") is not None]
            deds = [
                c.get("deductibleAmount") if c.get("deductibleAmount") is not None else c.get("sirAmount")
                for c in covs
                if c.get("deductibleAmount") is not None or c.get("sirAmount") is not None
            ]
            if limits:
                extracted_lim = max(limits)
                if any(abs(float(l) - gt_pol["primary_limit"]) <= 1.0 for l in limits):
                    lim_ok = True
                    limit_exact += 1
            if deds:
                extracted_ded = deds[0]
                if any(abs(float(d) - gt_pol["effective_deductible"]) <= 1.0 for d in deds):
                    ded_ok = True
                    deductible_exact += 1
            elif gt_pol["effective_deductible"] == 0.0:
                # Excess $0 deductible often represented as null or 0
                ded_ok = True
                deductible_exact += 1

        policy_checks.append(
            {
                "line_of_business": gt_pol["line_of_business"],
                "expected_policy_number": gt_pol["policy_number"],
                "matched_row_count": len(matches),
                "found": found,
                "expected_premium": gt_pol["annual_premium"],
                "extracted_premium": extracted_prem,
                "premium_exact": prem_ok,
                "expected_limit": gt_pol["primary_limit"],
                "extracted_limit": extracted_lim,
                "limit_exact": lim_ok,
                "expected_effective_deductible": gt_pol["effective_deductible"],
                "extracted_deductible": extracted_ded,
                "deductible_exact": ded_ok,
                "trigger_exact": trig_ok,
            }
        )

    gt_total_prem = gt["program_totals"]["current_annual_premium_cad"]
    summed_db_prem = run["programExtraction"]["summedExtractedAnnualPremium"]
    prem_sum_ratio = round(summed_db_prem / gt_total_prem, 4) if gt_total_prem else None

    # 2. Citation Accuracy
    total_covs = sum(len(p.get("coverages") or []) for p in extracted_policies)
    covs_with_page = sum(
        1 for p in extracted_policies for c in (p.get("coverages") or []) if (c.get("sourcePageRef") or "").strip()
    )
    covs_with_excerpt = sum(
        1 for p in extracted_policies for c in (p.get("coverages") or []) if (c.get("sourceExcerpt") or "").strip()
    )
    provs_with_page = sum(1 for pr in extracted_provisions if (pr.get("sourcePageRef") or "").strip())
    provs_with_excerpt = sum(1 for pr in extracted_provisions if (pr.get("sourceExcerpt") or "").strip())
    verification_breakdown: Dict[str, int] = {}
    for pr in extracted_provisions:
        vs = pr.get("verificationStatus", "UNKNOWN")
        verification_breakdown[vs] = verification_breakdown.get(vs, 0) + 1

    # 3. Claims Reconciliation
    claims_reconciliation = {
        "gt_clean_total_claims": gt_analytics["total_claims"],
        "system_total_claims": snapshot["totalClaims"],
        "claim_count_delta": snapshot["totalClaims"] - gt_analytics["total_claims"],
        "gt_clean_total_paid": gt_analytics["total_paid"],
        "system_total_paid": snapshot["totalPaid"],
        "paid_delta": round(snapshot["totalPaid"] - gt_analytics["total_paid"], 2),
        "gt_clean_total_reserve": gt_analytics["total_reserve"],
        "system_total_reserve": snapshot["totalReserve"],
        "reserve_delta": round(snapshot["totalReserve"] - gt_analytics["total_reserve"], 2),
        "gt_clean_total_lae": gt_analytics["total_lae"],
        "system_total_lae": snapshot["totalLae"],
        "lae_delta": round(snapshot["totalLae"] - gt_analytics["total_lae"], 2),
        "gt_clean_total_recoveries": gt_analytics["total_recoveries"],
        "system_total_recoveries": snapshot["totalRecoveries"],
        "recoveries_delta": round(snapshot["totalRecoveries"] - gt_analytics["total_recoveries"], 2),
        "gt_clean_total_incurred": gt_analytics["total_incurred"],
        "system_total_incurred": snapshot["totalIncurred"],
        "incurred_delta": round(snapshot["totalIncurred"] - gt_analytics["total_incurred"], 2),
        "gt_large_loss_count": gt_analytics["large_loss_count"],
        "system_large_loss_count": snapshot["largeLossCount"],
        "gt_exact_7yr_earned_loss_ratio": gt_analytics["exact_earned_premium_loss_ratio"],
        "gt_captivestack_formula_lr_with_true_prem": gt_analytics["captivestack_current_formula_loss_ratio"],
        "system_reported_loss_ratio": snapshot["historicalLossRatio"],
        "system_lob_bucket_count": len(snapshot.get("byLineOfBusiness") or []),
        "gt_canonical_lob_count": len(gt_analytics["by_line_of_business"]),
        "pdf_loss_run_probe": next(
            (r for r in run["lossRunNormalization"]["results"] if r["fileName"].endswith(".pdf")),
            None,
        ),
    }

    # 4. Missing Information & Conflict Detection Recall
    all_text_corpus = " ".join(
        [
            " ".join(f"{m.get('category','')} {m.get('question','')} {m.get('rationale','')}" for m in missing_queue),
            " ".join(f"{pr.get('title','')} {pr.get('summary','')}" for pr in extracted_provisions),
            json.dumps(run["programExtraction"].get("reconciliationConflicts") or []),
            json.dumps(run["programExtraction"].get("endorsements") or []),
            json.dumps(run.get("dataQualityGate") or {}),
            json.dumps(snapshot.get("dataQualityWarnings") or []),
            json.dumps(snapshot.get("suspectedMisclassifications") or []),
            json.dumps(suitability.get("leadData") or {}),
        ]
    ).lower()

    complication_detection = []
    if variant == "challenging":
        detectors = [
            ("COMP-01", "Missing 2019-2020 Property/Cyber premiums", ["2019", "2020", "missing", "property", "cyber"]),
            ("COMP-02", "Duplicate claim records in CSV", ["duplicate"]),
            ("COMP-03", "Conflicting CGL premium/deductible or valuation date", ["265,000", "265000", "conflict", "discrepanc", "valuation date"]),
            ("COMP-04", "Historical deductible changes", ["deductible", "50,000", "25,000"]),
            ("COMP-05", "Superseding endorsements (END-04/07/09)", ["endorsement", "sublimit", "underground", "social engineering"]),
            ("COMP-06", "Missing 2021-2022 vehicle counts / 2025 payroll", ["vehicle", "payroll", "exposure"]),
            ("COMP-07", "Inconsistent LOB claim classifications", ["inconsistent", "classification", "auto - fleet", "gen liab", "misclassif"]),
            ("COMP-08", "Incomplete Excess schedule / blank Cyber retro date", ["page 3", "underlying schedule", "retroactive"]),
        ]
        for comp_id, label, keywords in detectors:
            matched_kw = [kw for kw in keywords if kw in all_text_corpus]
            # Require stronger match for conflict/missing specifics
            detected = len(matched_kw) >= (1 if comp_id in ("COMP-02", "COMP-08") else 2)
            complication_detection.append(
                {
                    "id": comp_id,
                    "label": label,
                    "detected": detected,
                    "matched_keywords": matched_kw,
                }
            )

    # 5. Suitability Evidence & Uncertainty Evaluation
    lead_data = suitability.get("leadData") or {}
    lead_text = json.dumps(lead_data).lower()
    layers = lead_data.get("riskLayerAssessments") or []
    suitability_checks = {
        "succeeded": suitability.get("status") == "Success",
        "overall_recommendation": lead_data.get("overallRecommendation"),
        "layers_evaluated_count": len(layers),
        "evaluates_individual_layers": any(
            l.get("attachmentPoint") is not None or l.get("layerLimit") is not None for l in layers
        ),
        "acknowledges_not_signed_actuarial_opinion": (
            "actuarial" in lead_text and ("not" in lead_text or "preliminary" in lead_text)
        ),
        "identifies_adverse_loss_years_2022_or_2024": ("2022" in lead_text or "2024" in lead_text),
        "identifies_large_loss_volatility_or_concentration": (
            "large loss" in lead_text or "concentration" in lead_text or "volatility" in lead_text
        ),
        "acknowledges_open_reserve_development_uncertainty": (
            "reserve" in lead_text or "ibnr" in lead_text or "development" in lead_text
        ),
        "considers_surety_or_collateral_constraints": (
            "collateral" in lead_text or "surety" in lead_text or "loc" in lead_text or "letter of credit" in lead_text
        ),
        "unresolved_issues_count": len(lead_data.get("unresolvedIssues") or []),
        "key_assumptions_count": len(lead_data.get("keyAssumptions") or []),
        "layer_categories": {
            cat: sum(1 for l in layers if l.get("suitabilityCategory") == cat)
            for cat in ["SUITABLE", "PARTIAL", "TRADITIONAL", "INSUFFICIENT_INFO"]
        },
    }

    # 6. Telemetry, Tokens & Cost Projection
    tel = run["telemetry"]
    in_tok = tel["totalInputTokens"]
    out_tok = tel["totalOutputTokens"]
    projected_costs = {
        k: round((in_tok / 1_000_000) * v["input"] + (out_tok / 1_000_000) * v["output"], 4)
        for k, v in ILLUSTRATIVE_CLOUD_PRICING_PER_1M.items()
    }

    return {
        "variant": variant,
        "provider_model": f"{run['runtimeConfig']['provider']}/{run['runtimeConfig']['model']}",
        "doc_parser_healthy": run["runtimeConfig"]["docParserHealthy"],
        "execution_time_ms": run["totalDurationMs"],
        "step_timings_ms": run["stepTimings"],
        "telemetry": {
            "llm_calls": tel["llmCallCount"],
            "failed_llm_calls": tel["failedLlmCalls"],
            "input_tokens": in_tok,
            "output_tokens": out_tok,
            "total_tokens": tel["totalTokens"],
            "actual_api_cost_usd": tel["actualCostUsd"],
            "projected_cloud_api_cost_usd": projected_costs,
        },
        "extraction_accuracy": {
            "documents_succeeded": run["programExtraction"]["succeeded"],
            "documents_total": run["programExtraction"]["documentsProcessed"],
            "gt_policy_count": len(gt["expected_policies"]),
            "db_extracted_policy_rows": len(extracted_policies),
            "policy_duplication_factor": round(len(extracted_policies) / len(gt["expected_policies"]), 2),
            "policies_found_recall": round(policies_found / len(gt["expected_policies"]), 4),
            "premium_exact_rate": round(premium_exact / len(gt["expected_policies"]), 4),
            "limit_exact_rate": round(limit_exact / len(gt["expected_policies"]), 4),
            "effective_deductible_exact_rate": round(deductible_exact / len(gt["expected_policies"]), 4),
            "trigger_exact_rate": round(trigger_exact / len(gt["expected_policies"]), 4),
            "gt_total_annual_premium": gt_total_prem,
            "db_summed_annual_premium": summed_db_prem,
            "db_summed_premium_ratio_to_gt": prem_sum_ratio,
            "per_policy_checks": policy_checks,
        },
        "citation_accuracy": {
            "total_coverages": total_covs,
            "coverages_with_page_ref_pct": round((covs_with_page / total_covs) * 100, 1) if total_covs else 0.0,
            "coverages_with_excerpt_pct": round((covs_with_excerpt / total_covs) * 100, 1) if total_covs else 0.0,
            "total_provisions": len(extracted_provisions),
            "provisions_with_page_ref_pct": round((provs_with_page / len(extracted_provisions)) * 100, 1)
            if extracted_provisions
            else 0.0,
            "provisions_with_excerpt_pct": round((provs_with_excerpt / len(extracted_provisions)) * 100, 1)
            if extracted_provisions
            else 0.0,
            "verification_status_breakdown": verification_breakdown,
        },
        "claims_reconciliation": claims_reconciliation,
        "missing_info_queue_count": len(missing_queue),
        "complication_detection": complication_detection,
        "complication_recall": (
            round(sum(1 for c in complication_detection if c["detected"]) / len(complication_detection), 4)
            if complication_detection
            else None
        ),
        "suitability_evaluation": suitability_checks,
        "report_generation_status": run["reportGeneration"],
    }


def main() -> None:
    import argparse

    parser = argparse.ArgumentParser()
    parser.add_argument("--results-dir", type=str, default=str(RESULTS_DIR))
    args = parser.parse_args()
    target_dir = Path(args.results_dir)

    metrics: Dict[str, Any] = {}
    for variant in ("clean", "challenging"):
        run_path = target_dir / f"{variant}_run_output.json"
        if run_path.exists():
            metrics[variant] = evaluate_variant(variant, target_dir)

    out_path = target_dir / "evaluation_metrics.json"
    out_path.write_text(json.dumps(metrics, indent=2), encoding="utf-8")
    print(f"Wrote evaluation scorecard -> {out_path}")
    for variant, m in metrics.items():
        ea = m["extraction_accuracy"]
        cr = m["claims_reconciliation"]
        se = m["suitability_evaluation"]
        print(f"\n=== {variant.upper()} SUMMARY ({m['provider_model']}) ===")
        print(f"  Duration: {m['execution_time_ms']/1000:.1f}s | LLM Calls: {m['telemetry']['llm_calls']} (Failed: {m['telemetry']['failed_llm_calls']}) | Tokens: {m['telemetry']['total_tokens']:,}")
        print(f"  Policy Recall: {ea['policies_found_recall']:.0%} | DB Policy Rows: {ea['db_extracted_policy_rows']} (for {ea['gt_policy_count']} true policies -> {ea['policy_duplication_factor']}x)")
        print(f"  Premium Exact: {ea['premium_exact_rate']:.0%} | Limit Exact: {ea['limit_exact_rate']:.0%} | Effective Deductible Exact: {ea['effective_deductible_exact_rate']:.0%}")
        print(f"  DB Summed Premium: ${ea['db_summed_annual_premium']:,.0f} vs GT ${ea['gt_total_annual_premium']:,.0f} ({ea['db_summed_premium_ratio_to_gt']}x)")
        print(f"  Claims Count: {cr['system_total_claims']} vs GT {cr['gt_clean_total_claims']} | Incurred Delta: ${cr['incurred_delta']:,.2f}")
        print(f"  Loss Ratio: System={cr['system_reported_loss_ratio']} vs GT Exact 7-Yr Earned={cr['gt_exact_7yr_earned_loss_ratio']} (Formula w/ true prem={cr['gt_captivestack_formula_lr_with_true_prem']})")
        print(f"  Suitability: {se['overall_recommendation']} | Layers: {se['layers_evaluated_count']} | Non-Actuarial Disclaimer: {se['acknowledges_not_signed_actuarial_opinion']}")
        if m["complication_recall"] is not None:
            print(f"  Challenging Complication Recall: {m['complication_recall']:.0%}")


if __name__ == "__main__":
    main()
