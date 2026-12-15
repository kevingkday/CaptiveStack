"""
Compiles machine-readable evaluation metrics across BOTH:
  1. Isolated Frontier Reasoning Benchmark (Configs A, B, C, D on v1 snapshots)
  2. Full End-to-End Cloud & Hybrid Comparisons (Configs A, B, C, D, E)
"""

from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent / "results"


def load_json(p: Path):
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else None


def extract_coverage_table(lead_data):
    if not lead_data:
        return {}
    out = {}
    for layer in lead_data.get("riskLayerAssessments") or []:
        out[layer.get("lineOfBusiness")] = {
            "category": layer.get("suitabilityCategory"),
            "attachment": layer.get("attachmentPoint"),
            "layerLimit": layer.get("layerLimit"),
            "hint": (layer.get("recommendedStructureHint") or "")[:140],
        }
    return out


def main() -> None:
    isolated = {}
    iso_dirs = [
        ("A_qwen14b", ROOT / "frontier-reasoning" / "config-A-qwen14b"),
        ("B_gpt63_astra", ROOT / "frontier-reasoning" / "config-B-openai-gpt63-astra"),
        ("C_gemini38_flash", ROOT / "frontier-reasoning" / "config-C-gemini-38-flash"),
        ("D_astra_plus_gemini_review", ROOT / "frontier-reasoning" / "config-D-openai-astra-plus-gemini-review"),
    ]
    for key, d in iso_dirs:
        isolated[key] = {}
        for v in ("clean", "challenging"):
            obj = load_json(d / f"{v}_reasoning_output.json")
            if not obj:
                continue
            isolated[key][v] = {
                "status": obj.get("status"),
                "errorMessage": obj.get("errorMessage"),
                "durationSec": round((obj.get("durationMs") or 0) / 1000, 1),
                "inputTokens": obj.get("totalInputTokens"),
                "outputTokens": obj.get("totalOutputTokens"),
                "totalTokens": obj.get("totalTokens"),
                "actualApiCostUsd": obj.get("actualApiCostUsd"),
                "overallRecommendation": (obj.get("leadData") or {}).get("overallRecommendation"),
                "layersCount": len((obj.get("leadData") or {}).get("riskLayerAssessments") or []),
                "independentReviewVerdict": (obj.get("independentReviewData") or {}).get("reviewVerdict"),
                "independentReviewSummary": (obj.get("independentReviewData") or {}).get("executiveCritique"),
                "coverages": extract_coverage_table(obj.get("leadData")),
            }

    e2e = {}
    e2e_dirs = [
        ("A_local_qwen14b", ROOT / "model-compare" / "config-A-qwen14b"),
        ("B_openai_terra_astra", ROOT / "e2e-cloud" / "config-B-openai"),
        ("C_gemini_38_flash", ROOT / "e2e-cloud" / "config-C-gemini"),
        ("D_hybrid_qwen_astra", ROOT / "e2e-cloud" / "config-D-hybrid"),
        ("E_hybrid_fallback_astra", ROOT / "e2e-cloud" / "config-E-hybrid-fallback"),
    ]
    for key, d in e2e_dirs:
        e2e[key] = {}
        metrics = load_json(d / "evaluation_metrics.json") or {}
        for v in ("clean", "challenging"):
            raw = load_json(d / f"{v}_run_output.json")
            if not raw:
                continue
            m = metrics.get(v) or {}
            ea = m.get("extraction_accuracy") or {}
            cr = m.get("claims_reconciliation") or {}
            tel = raw.get("telemetry") or {}
            e2e[key][v] = {
                "durationSec": round((raw.get("totalDurationMs") or 0) / 1000, 1),
                "llmCalls": tel.get("llmCallCount"),
                "failedCalls": tel.get("failedLlmCalls"),
                "fallbackCount": tel.get("fallbackCount", 0),
                "fallbackEvents": tel.get("fallbackEvents", []),
                "totalTokens": tel.get("totalTokens"),
                "actualApiCostUsd": tel.get("actualCostUsd"),
                "docsSucceeded": f"{ea.get('documents_succeeded')}/{ea.get('documents_total')}",
                "canonicalPolicies": ea.get("db_extracted_policy_rows"),
                "summedCurrentPremium": ea.get("db_summed_annual_premium"),
                "premiumExactRate": ea.get("premium_exact_rate"),
                "deductibleExactRate": ea.get("effective_deductible_exact_rate"),
                "activeClaims": cr.get("system_total_claims"),
                "incurredDelta": cr.get("incurred_delta"),
                "reserveDelta": cr.get("reserve_delta"),
                "reportedLossRatio": cr.get("system_reported_loss_ratio"),
                "complicationRecall": m.get("complication_recall"),
                "dataQualityGate": (raw.get("dataQualityGate") or {}).get("gateStatus"),
                "overallRecommendation": ((raw.get("suitabilityAssessment") or {}).get("leadData") or {}).get("overallRecommendation"),
                "layersEvaluated": len(((raw.get("suitabilityAssessment") or {}).get("leadData") or {}).get("riskLayerAssessments") or []),
            }

    out = {"isolatedReasoning": isolated, "fullE2ECloudAndHybrid": e2e}
    out_path = ROOT / "frontier_evaluation_metrics.json"
    out_path.write_text(json.dumps(out, indent=2), encoding="utf-8")
    print(f"Wrote {out_path}")
    for cfg, variants in isolated.items():
        for v, s in variants.items():
            print(f"[ISO {cfg} | {v}] status={s['status']} overall={s['overallRecommendation']} layers={s['layersCount']} cost=${s['actualApiCostUsd']} review={s['independentReviewVerdict']}")
            if s["coverages"]:
                print("   ", {k: val["category"] for k, val in s["coverages"].items()})
    for cfg, variants in e2e.items():
        for v, s in variants.items():
            print(f"[E2E {cfg} | {v}] docs={s['docsSucceeded']} prem=${s['summedCurrentPremium']} lr={s['reportedLossRatio']} fb={s['fallbackCount']} cost=${s['actualApiCostUsd']} overall={s['overallRecommendation']}")


if __name__ == "__main__":
    main()
