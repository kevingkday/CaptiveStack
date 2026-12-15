"""
Deterministic analytical verification suite for all 17 CaptiveStack Python actuarial tools.
"""

from fastapi.testclient import TestClient

from engine import ENGINE_VERSION, TOOL_REGISTRY
from main import SERVICE_TOKEN, app

client = TestClient(app)
AUTH_HEADERS = {"Authorization": f"Bearer {SERVICE_TOKEN}"}


def test_all_17_tools_registered():
    assert len(TOOL_REGISTRY) == 17


def test_bernoulli_binomial_exact_analytical_prize_indemnity():
    # Known analytical case: n=2000 shots, p=1/12500 (0.00008), prize=$50,000
    # Expected events = 2000 * 0.00008 = 0.16; Expected loss = 0.16 * 50000 = $8,000.00
    res = TOOL_REGISTRY["bernoulli_binomial_model"](
        {
            "exposure_trials_n": 2000,
            "event_probability_p": 0.00008,
            "payout_per_event": 50000,
            "p_low": 0.00005,
            "p_high": 0.000125,
            "expense_and_margin_load_pct": 0.20,
        }
    )
    assert res["status"] == "Completed"
    assert res["engine_version"] == ENGINE_VERSION
    assert res["output"]["expected_events"] == 0.16
    assert res["output"]["expected_loss"] == 8000.0
    assert res["output"]["indicated_gross_premium_with_load"] == 10000.0
    assert res["output"]["parameter_uncertainty_band"]["low_expected_loss"] == 5000.0
    assert res["output"]["parameter_uncertainty_band"]["high_expected_loss"] == 12500.0


def test_loss_development_refuses_to_fabricate_missing_triangle():
    res = TOOL_REGISTRY["loss_development_ibnr"]({"triangle": None})
    assert res["status"] == "Blocked"
    assert res["output"]["supported"] is False
    assert any("NEVER fabricates" in lim for lim in res["limitations"])


def test_loss_development_chain_ladder_exact_3x3():
    # Exact 3x3 triangle where age 1->2 LDF = 1.5, age 2->3 LDF = 1.2
    tri = [
        [100.0, 150.0, 180.0],
        [200.0, 300.0, None],
        [150.0, None, None],
    ]
    res = TOOL_REGISTRY["loss_development_ibnr"](
        {"triangle": tri, "origin_years": [2022, 2023, 2024], "tail_factor": 1.0}
    )
    assert res["status"] == "Completed"
    assert res["output"]["age_to_age_ldfs"] == [1.5, 1.2]
    # PY2022: 180 -> 180 (IBNR 0); PY2023: 300 * 1.2 = 360 (IBNR 60); PY2024: 150 * 1.8 = 270 (IBNR 120)
    assert res["output"]["total_ultimate"] == 810.0
    assert res["output"]["total_ibnr"] == 180.0


def test_exposure_frequency_excludes_missing_years_without_fabrication():
    res = TOOL_REGISTRY["exposure_adjusted_frequency"](
        {
            "exposure_unit_scale": 1000000,
            "yearly_records": [
                {"policy_year": 2022, "claim_count": 10, "exposure": 50000000},
                {"policy_year": 2023, "claim_count": 12, "exposure": None},
                {"policy_year": 2024, "claim_count": 15, "exposure": 75000000},
            ],
        }
    )
    assert res["status"] == "Completed"
    assert res["output"]["total_claims"] == 25
    assert res["output"]["overall_frequency_per_unit"] == 0.2
    assert any("NOT fabricated" in w for w in res["warnings"])


def test_frequency_severity_fitting_gof_bootstrap_credibility_and_simulation():
    losses = [
        4500, 6200, 8100, 11500, 14200, 19800, 22400, 27600, 34100, 41200,
        55000, 68000, 89000, 125000, 195000, 7300, 9400, 15600, 21000, 31500,
    ]
    sev = TOOL_REGISTRY["historical_severity_analysis"]({"losses": losses, "open_reserve_total": 300000, "loss_basis": "net_of_deductible"})
    assert sev["output"]["count"] == 20
    assert any("net of deductibles" in w for w in sev["warnings"])

    seg = TOOL_REGISTRY["large_loss_segmentation"]({"losses": losses, "threshold": 100000})
    assert seg["output"]["large_loss_count"] == 2

    freq_fit = TOOL_REGISTRY["frequency_distribution_fitting"]({"annual_counts": [20, 25, 18, 42, 22, 31, 24]})
    assert freq_fit["output"]["overdispersed"] is True

    sev_fit = TOOL_REGISTRY["severity_distribution_fitting"]({"losses": losses})
    assert sev_fit["output"]["best_fit_by_aic"] in {"lognormal", "gamma", "weibull", "pareto_lomax"}

    gof = TOOL_REGISTRY["goodness_of_fit_diagnostics"]({"losses": losses, "family": "lognormal"})
    assert len(gof["output"]["quantile_comparison"]) == 6

    boot = TOOL_REGISTRY["parameter_uncertainty"]({"losses": losses, "random_seed": 42, "bootstrap_samples": 500})
    assert boot["output"]["mean_ci_95"][0] < boot["output"]["mean_point_estimate"] < boot["output"]["mean_ci_95"][1]

    cred = TOOL_REGISTRY["credibility_assessment"]({"claim_count": 330, "severity_cv": 1.8})
    assert 0.0 < cred["output"]["pure_premium_credibility_z"] <= 1.0

    # Seeded simulation reproducibility check
    sim_params = {
        "model_type": "compound_poisson_lognormal",
        "expected_claim_count": 45,
        "severity_mean": 12000,
        "severity_cv": 1.6,
        "n_simulations": 5000,
        "random_seed": 20261214,
        "proposed_deductible": 10000,
        "attachment_point": 10000,
        "layer_limit": 90000,
        "aggregate_retention_limit": 350000,
    }
    sim1 = TOOL_REGISTRY["aggregate_loss_simulation"](sim_params)
    sim2 = TOOL_REGISTRY["aggregate_loss_simulation"](sim_params)
    assert sim1["output"]["mean"] == sim2["output"]["mean"]
    assert sim1["reproducibility_hash"] == sim2["reproducibility_hash"]

    ret = TOOL_REGISTRY["retention_layer_calculation"](sim_params)
    assert ret["output"]["expected_retained_loss"] <= ret["output"]["expected_gross_loss"]
    assert ret["output"]["retained_p95"] >= ret["output"]["expected_retained_loss"]

    adv = TOOL_REGISTRY["adverse_loss_scenarios"](sim_params)
    assert adv["output"]["combined_adverse_shock"]["expected_gross_loss"] > adv["output"]["baseline"]["expected_gross_loss"]

    sens = TOOL_REGISTRY["sensitivity_analysis"]({**sim_params, "target_parameter": "expected_claim_count", "multipliers": [0.8, 1.0, 1.25]})
    assert len(sens["output"]["grid"]) == 3


def test_api_auth_and_mcp_endpoint():
    # Unauthenticated request rejected
    unauth = client.post("/api/v1/tools/credibility_assessment", json={"parameters": {"claim_count": 100}})
    assert unauth.status_code == 401

    # Authenticated REST call succeeds
    ok = client.post("/api/v1/tools/credibility_assessment", json={"parameters": {"claim_count": 100}}, headers=AUTH_HEADERS)
    assert ok.status_code == 200
    assert ok.json()["tool_name"] == "credibility_assessment"

    # MCP tools/list & tools/call
    mcp_list = client.post("/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"}, headers=AUTH_HEADERS)
    assert mcp_list.status_code == 200
    assert len(mcp_list.json()["result"]["tools"]) == 17

    mcp_call = client.post(
        "/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 2,
            "method": "tools/call",
            "params": {"name": "bernoulli_binomial_model", "arguments": {"exposure_trials_n": 1000, "event_probability_p": 0.001, "payout_per_event": 25000}},
        },
        headers=AUTH_HEADERS,
    )
    assert mcp_call.status_code == 200
    assert mcp_call.json()["result"]["content"][0]["json"]["output"]["expected_loss"] == 25000.0
