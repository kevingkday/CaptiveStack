"""
Deterministic synthetic data & ground-truth generator for CaptiveStack E2E benchmark.

Produces two datasets:
  1. clean       — mathematically consistent 7-year commercial insurance program & claims
  2. challenging — same underlying client with 8 deliberately injected, documented complications

Usage:
  python tests/e2e-benchmark/generate_data.py
"""

from __future__ import annotations

import copy
import datetime as dt
import json
import math
import random
from pathlib import Path
from typing import Any, Dict, List, Tuple

from config import (
    CLIENT_PROFILE,
    DATA_DIR,
    LARGE_LOSS_THRESHOLD,
    LINES_OF_BUSINESS,
    SEED,
    SYNTHETIC_BANNER,
)


def round2(val: float) -> float:
    return round(float(val) + 1e-9, 2)


def build_exposure_history() -> List[Dict[str, Any]]:
    """7-year exposure history growing to ~$85M revenue, 220 FTE, 75 vehicles, $18M equipment."""
    return [
        {
            "policy_year": 2019,
            "period": "2019-10-01 to 2020-10-01",
            "annual_revenue_cad": 56_400_000,
            "payroll_cad": 16_800_000,
            "employees_fte": 158,
            "commercial_vehicles": 52,
            "contractors_equipment_tiv_cad": 11_800_000,
            "property_tiv_cad": 10_200_000,
            "subcontracted_work_cad": 14_100_000,
        },
        {
            "policy_year": 2020,
            "period": "2020-10-01 to 2021-10-01",
            "annual_revenue_cad": 61_200_000,
            "payroll_cad": 18_100_000,
            "employees_fte": 168,
            "commercial_vehicles": 56,
            "contractors_equipment_tiv_cad": 12_900_000,
            "property_tiv_cad": 10_800_000,
            "subcontracted_work_cad": 15_300_000,
        },
        {
            "policy_year": 2021,
            "period": "2021-10-01 to 2022-10-01",
            "annual_revenue_cad": 67_500_000,
            "payroll_cad": 19_900_000,
            "employees_fte": 181,
            "commercial_vehicles": 61,
            "contractors_equipment_tiv_cad": 14_300_000,
            "property_tiv_cad": 11_600_000,
            "subcontracted_work_cad": 17_200_000,
        },
        {
            "policy_year": 2022,
            "period": "2022-10-01 to 2023-10-01",
            "annual_revenue_cad": 72_800_000,
            "payroll_cad": 21_400_000,
            "employees_fte": 192,
            "commercial_vehicles": 65,
            "contractors_equipment_tiv_cad": 15_500_000,
            "property_tiv_cad": 12_400_000,
            "subcontracted_work_cad": 18_600_000,
        },
        {
            "policy_year": 2023,
            "period": "2023-10-01 to 2024-10-01",
            "annual_revenue_cad": 77_100_000,
            "payroll_cad": 22_700_000,
            "employees_fte": 203,
            "commercial_vehicles": 69,
            "contractors_equipment_tiv_cad": 16_400_000,
            "property_tiv_cad": 13_200_000,
            "subcontracted_work_cad": 19_500_000,
        },
        {
            "policy_year": 2024,
            "period": "2024-10-01 to 2025-10-01",
            "annual_revenue_cad": 81_400_000,
            "payroll_cad": 24_100_000,
            "employees_fte": 212,
            "commercial_vehicles": 72,
            "contractors_equipment_tiv_cad": 17_300_000,
            "property_tiv_cad": 13_900_000,
            "subcontracted_work_cad": 20_400_000,
        },
        {
            "policy_year": 2025,
            "period": "2025-10-01 to 2026-10-01",
            "annual_revenue_cad": 85_200_000,
            "payroll_cad": 25_400_000,
            "employees_fte": 220,
            "commercial_vehicles": 75,
            "contractors_equipment_tiv_cad": 18_200_000,
            "property_tiv_cad": 14_500_000,
            "subcontracted_work_cad": 21_300_000,
        },
    ]


def build_financial_summary() -> List[Dict[str, Any]]:
    """5-year synthetic financial summary (FY2021-FY2025, fiscal year ending Sept 30)."""
    return [
        {
            "fiscal_year": "FY2021",
            "revenue_cad": 61_200_000,
            "gross_profit_cad": 11_322_000,
            "ebitda_cad": 6_426_000,
            "net_income_cad": 3_610_000,
            "cash_and_equivalents_cad": 5_850_000,
            "working_capital_cad": 9_400_000,
            "shareholders_equity_cad": 21_200_000,
            "total_debt_cad": 11_800_000,
            "surety_bonding_aggregate_cad": 45_000_000,
        },
        {
            "fiscal_year": "FY2022",
            "revenue_cad": 67_500_000,
            "gross_profit_cad": 12_487_500,
            "ebitda_cad": 7_155_000,
            "net_income_cad": 4_050_000,
            "cash_and_equivalents_cad": 6_400_000,
            "working_capital_cad": 10_600_000,
            "shareholders_equity_cad": 24_500_000,
            "total_debt_cad": 12_900_000,
            "surety_bonding_aggregate_cad": 55_000_000,
        },
        {
            "fiscal_year": "FY2023",
            "revenue_cad": 72_800_000,
            "gross_profit_cad": 12_740_000,
            "ebitda_cad": 6_843_200,
            "net_income_cad": 3_720_000,
            "cash_and_equivalents_cad": 7_100_000,
            "working_capital_cad": 11_400_000,
            "shareholders_equity_cad": 27_400_000,
            "total_debt_cad": 13_600_000,
            "surety_bonding_aggregate_cad": 60_000_000,
        },
        {
            "fiscal_year": "FY2024",
            "revenue_cad": 77_100_000,
            "gross_profit_cad": 14_263_500,
            "ebitda_cad": 8_172_600,
            "net_income_cad": 4_680_000,
            "cash_and_equivalents_cad": 8_250_000,
            "working_capital_cad": 12_900_000,
            "shareholders_equity_cad": 31_100_000,
            "total_debt_cad": 14_100_000,
            "surety_bonding_aggregate_cad": 70_000_000,
        },
        {
            "fiscal_year": "FY2025",
            "revenue_cad": 85_200_000,
            "gross_profit_cad": 16_017_600,
            "ebitda_cad": 9_372_000,
            "net_income_cad": 5_420_000,
            "cash_and_equivalents_cad": 9_600_000,
            "working_capital_cad": 14_800_000,
            "shareholders_equity_cad": 35_800_000,
            "total_debt_cad": 14_500_000,
            "surety_bonding_aggregate_cad": 80_000_000,
        },
    ]


def build_premium_and_deductible_history() -> List[Dict[str, Any]]:
    """
    7-year historical annual premiums and deductibles by line of business.
    Current year (PY 2025-2026) total = $952,500 CAD (~$950k target).
    Reflects exposure growth + post-2022 rate hardening + deductible step-ups.
    """
    schedule: Dict[int, Dict[str, Tuple[float, float]]] = {
        # policy_year: { lob: (annual_premium_cad, deductible_cad) }
        2019: {
            "Commercial General Liability": (182_000.0, 10_000.0),
            "Commercial Automobile": (184_000.0, 5_000.0),
            "Contractors Equipment": (92_000.0, 10_000.0),
            "Commercial Property": (64_000.0, 15_000.0),
            "Excess Liability": (44_000.0, 0.0),
            "Cyber Liability": (22_000.0, 10_000.0),
            "Directors and Officers Liability": (22_000.0, 25_000.0),
        },
        2020: {
            "Commercial General Liability": (198_000.0, 10_000.0),
            "Commercial Automobile": (199_000.0, 5_000.0),
            "Contractors Equipment": (99_500.0, 10_000.0),
            "Commercial Property": (68_500.0, 15_000.0),
            "Excess Liability": (47_500.0, 0.0),
            "Cyber Liability": (25_000.0, 10_000.0),
            "Directors and Officers Liability": (23_500.0, 25_000.0),
        },
        2021: {
            "Commercial General Liability": (216_000.0, 10_000.0),
            "Commercial Automobile": (215_000.0, 5_000.0),
            "Contractors Equipment": (108_000.0, 10_000.0),
            "Commercial Property": (74_000.0, 25_000.0),
            "Excess Liability": (52_000.0, 0.0),
            "Cyber Liability": (28_500.0, 10_000.0),
            "Directors and Officers Liability": (25_500.0, 25_000.0),
        },
        2022: {
            "Commercial General Liability": (235_000.0, 25_000.0),
            "Commercial Automobile": (232_000.0, 10_000.0),
            "Contractors Equipment": (116_000.0, 10_000.0),
            "Commercial Property": (79_500.0, 25_000.0),
            "Excess Liability": (56_000.0, 0.0),
            "Cyber Liability": (31_000.0, 25_000.0),
            "Directors and Officers Liability": (27_500.0, 50_000.0),
        },
        2023: {
            "Commercial General Liability": (262_000.0, 25_000.0),
            "Commercial Automobile": (254_000.0, 10_000.0),
            "Contractors Equipment": (124_000.0, 25_000.0),
            "Commercial Property": (84_000.0, 25_000.0),
            "Excess Liability": (61_000.0, 0.0),
            "Cyber Liability": (34_000.0, 25_000.0),
            "Directors and Officers Liability": (29_000.0, 50_000.0),
        },
        2024: {
            "Commercial General Liability": (281_000.0, 50_000.0),
            "Commercial Automobile": (271_000.0, 10_000.0),
            "Contractors Equipment": (131_500.0, 25_000.0),
            "Commercial Property": (88_500.0, 25_000.0),
            "Excess Liability": (64_500.0, 0.0),
            "Cyber Liability": (36_000.0, 25_000.0),
            "Directors and Officers Liability": (30_500.0, 50_000.0),
        },
        2025: {
            "Commercial General Liability": (298_500.0, 50_000.0),
            "Commercial Automobile": (286_000.0, 10_000.0),
            "Contractors Equipment": (138_000.0, 25_000.0),
            "Commercial Property": (92_000.0, 25_000.0),
            "Excess Liability": (68_000.0, 0.0),
            "Cyber Liability": (38_000.0, 25_000.0),
            "Directors and Officers Liability": (32_000.0, 50_000.0),
        },
    }

    rows: List[Dict[str, Any]] = []
    for yr in CLIENT_PROFILE["policy_years"]:
        for lob in LINES_OF_BUSINESS:
            prem, ded = schedule[yr][lob]
            rows.append(
                {
                    "policy_year": yr,
                    "period": f"{yr}-10-01 to {yr + 1}-10-01",
                    "line_of_business": lob,
                    "annual_premium_cad": prem,
                    "deductible_cad": ded,
                }
            )
    return rows


def build_current_insurance_program() -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    """Current PY 2025-2026 insurance program policies and active endorsements."""
    policies = [
        {
            "policy_id": "POL-CGL-2025",
            "carrier_name": "Northshore Commercial Assurance Company (Synthetic)",
            "policy_number": "NCA-CGL-2025-88412",
            "line_of_business": "Commercial General Liability",
            "policy_period_start": "2025-10-01",
            "policy_period_end": "2026-10-01",
            "annual_premium": 298_500.0,
            "currency": "CAD",
            "coverage_trigger": "Occurrence",
            "named_insureds": [
                "Pacific Ridge Civil Infrastructure Ltd.",
                "Pacific Ridge Aggregates & Hauling Ltd. (Subsidiary)",
            ],
            "coverages": [
                {
                    "coverage_name": "Bodily Injury & Property Damage Liability",
                    "limit_amount": 5_000_000.0,
                    "sublimit_amount": 500_000.0,
                    "deductible_amount": 50_000.0,
                    "sir_amount": None,
                    "aggregate_limit": 10_000_000.0,
                    "retention_notes": "Per occurrence deductible amended from $25,000 to $50,000 via Endorsement #04; $500,000 sublimit for Underground Utility Damage via Endorsement #07.",
                },
                {
                    "coverage_name": "Products & Completed Operations Aggregate",
                    "limit_amount": 5_000_000.0,
                    "sublimit_amount": None,
                    "deductible_amount": 50_000.0,
                    "sir_amount": None,
                    "aggregate_limit": 10_000_000.0,
                    "retention_notes": "Subject to $50,000 per-occurrence deductible.",
                },
                {
                    "coverage_name": "Contractors Pollution Liability (Sudden & Accidental)",
                    "limit_amount": 2_000_000.0,
                    "sublimit_amount": 2_000_000.0,
                    "deductible_amount": 50_000.0,
                    "sir_amount": None,
                    "aggregate_limit": 2_000_000.0,
                    "retention_notes": "120-hour discovery and 30-day reporting condition.",
                },
            ],
            "exclusions": [
                "Absolute Asbestos and Silica Exclusion",
                "Professional Services / Design-Build Engineering Exclusion (except incidental construction means & methods)",
                "Subcontractor Warranty: requires $2,000,000 minimum CGL certificates from all subcontractors",
            ],
            "source_document": "01_CGL_Policy_Declarations_and_Schedule.pdf",
        },
        {
            "policy_id": "POL-AUTO-2025",
            "carrier_name": "Western Fleet Indemnity Corp. (Synthetic)",
            "policy_number": "WFI-AUT-2025-44109",
            "line_of_business": "Commercial Automobile",
            "policy_period_start": "2025-10-01",
            "policy_period_end": "2026-10-01",
            "annual_premium": 286_000.0,
            "currency": "CAD",
            "coverage_trigger": "Occurrence",
            "named_insureds": [
                "Pacific Ridge Civil Infrastructure Ltd.",
                "Pacific Ridge Aggregates & Hauling Ltd.",
            ],
            "coverages": [
                {
                    "coverage_name": "Third-Party Automobile Liability (Excess over ICBC Basic $200k)",
                    "limit_amount": 5_000_000.0,
                    "sublimit_amount": None,
                    "deductible_amount": 10_000.0,
                    "sir_amount": None,
                    "aggregate_limit": None,
                    "retention_notes": "ICBC statutory basic coverage sits primary ($200,000 BC statutory minimum); optional excess third-party liability and physical damage carried with Western Fleet Indemnity with $10,000 deductible.",
                },
                {
                    "coverage_name": "Fleet Physical Damage (Collision & Comprehensive)",
                    "limit_amount": 6_450_000.0,
                    "sublimit_amount": 250_000.0,
                    "deductible_amount": 10_000.0,
                    "sir_amount": None,
                    "aggregate_limit": None,
                    "retention_notes": "75 scheduled power units; $10,000 deductible per vehicle per occurrence (increased from $5,000 in PY 2022 via Endorsement #02).",
                },
            ],
            "exclusions": [
                "Excluded Drivers: operators under age 25 for Class 1 heavy dump/lowboy units without prior written approval",
                "Off-Road Mobile Equipment Exclusion (covered under Contractors Equipment floater)",
            ],
            "source_document": "02_Commercial_Auto_Policy_Declarations.pdf",
        },
        {
            "policy_id": "POL-CEQ-2025",
            "carrier_name": "Pacific Timber & Heavy Risk Underwriters (Synthetic)",
            "policy_number": "PTH-PKG-2025-61205",
            "line_of_business": "Contractors Equipment",
            "policy_period_start": "2025-10-01",
            "policy_period_end": "2026-10-01",
            "annual_premium": 138_000.0,
            "currency": "CAD",
            "coverage_trigger": "Occurrence",
            "named_insureds": ["Pacific Ridge Civil Infrastructure Ltd."],
            "coverages": [
                {
                    "coverage_name": "Scheduled & Blanket Contractors Equipment",
                    "limit_amount": 18_200_000.0,
                    "sublimit_amount": 1_500_000.0,
                    "deductible_amount": 25_000.0,
                    "sir_amount": None,
                    "aggregate_limit": 18_200_000.0,
                    "retention_notes": "$25,000 all-perils deductible (increased from $10,000 in PY 2023); $1,500,000 per-item sublimit for unscheduled leased/rented equipment; 80% co-insurance clause.",
                }
            ],
            "exclusions": [
                "Mechanical Breakdown & Wear and Tear Exclusion",
                "Weight of Load / Boom Overload Exclusion unless certified lift plan documented",
            ],
            "source_document": "03_Contractors_Equipment_and_Property_Package.pdf",
        },
        {
            "policy_id": "POL-PROP-2025",
            "carrier_name": "Pacific Timber & Heavy Risk Underwriters (Synthetic)",
            "policy_number": "PTH-PKG-2025-61205",
            "line_of_business": "Commercial Property",
            "policy_period_start": "2025-10-01",
            "policy_period_end": "2026-10-01",
            "annual_premium": 92_000.0,
            "currency": "CAD",
            "coverage_trigger": "Occurrence",
            "named_insureds": ["Pacific Ridge Civil Infrastructure Ltd."],
            "coverages": [
                {
                    "coverage_name": "Buildings, Yard Structures & Contents (Surrey HQ + Abbotsford Yard)",
                    "limit_amount": 14_500_000.0,
                    "sublimit_amount": 5_000_000.0,
                    "deductible_amount": 25_000.0,
                    "sir_amount": None,
                    "aggregate_limit": 14_500_000.0,
                    "retention_notes": "$25,000 standard AOP deductible; BC Earthquake sublimit $5,000,000 with 10% deductible (minimum $100,000); Flood deductible $50,000.",
                }
            ],
            "exclusions": [
                "BC Earthquake 10% Percentage Deductible (Minimum $100,000)",
                "Waterborne / Marine Bulkhead Exclusion",
            ],
            "source_document": "03_Contractors_Equipment_and_Property_Package.pdf",
        },
        {
            "policy_id": "POL-EXC-2025",
            "carrier_name": "Granite Peak Excess Insurance Ltd. (Synthetic)",
            "policy_number": "GPE-UMB-2025-19044",
            "line_of_business": "Excess Liability",
            "policy_period_start": "2025-10-01",
            "policy_period_end": "2026-10-01",
            "annual_premium": 68_000.0,
            "currency": "CAD",
            "coverage_trigger": "Occurrence",
            "named_insureds": [
                "Pacific Ridge Civil Infrastructure Ltd.",
                "Pacific Ridge Aggregates & Hauling Ltd.",
            ],
            "coverages": [
                {
                    "coverage_name": "Follow-Form Excess Liability over CGL & Commercial Auto ($5M Primary)",
                    "limit_amount": 15_000_000.0,
                    "sublimit_amount": None,
                    "deductible_amount": 0.0,
                    "sir_amount": 0.0,
                    "aggregate_limit": 15_000_000.0,
                    "retention_notes": "Attaches excess of $5,000,000 primary CGL and $5,000,000 primary Commercial Auto; does not drop down over primary deductibles.",
                }
            ],
            "exclusions": [
                "Follow-form underlying exclusions plus Cyber and D&O exclusion",
                "No Drop-Down Over Sublimited Underground Utility Coverage",
            ],
            "source_document": "04_Excess_Cyber_DO_Executive_Program.pdf",
        },
        {
            "policy_id": "POL-CYB-2025",
            "carrier_name": "Meridian Digital Risk Specialty (Synthetic)",
            "policy_number": "MDR-CYB-2025-77310",
            "line_of_business": "Cyber Liability",
            "policy_period_start": "2025-10-01",
            "policy_period_end": "2026-10-01",
            "annual_premium": 38_000.0,
            "currency": "CAD",
            "coverage_trigger": "ClaimsMade",
            "named_insureds": ["Pacific Ridge Civil Infrastructure Ltd."],
            "coverages": [
                {
                    "coverage_name": "Network Security, Privacy Liability & Ransomware Extortion",
                    "limit_amount": 3_000_000.0,
                    "sublimit_amount": 100_000.0,
                    "deductible_amount": 25_000.0,
                    "sir_amount": 25_000.0,
                    "aggregate_limit": 3_000_000.0,
                    "retention_notes": "Claims-made retroactive date 2018-10-01; $25,000 retention; Social Engineering / Funds Transfer Fraud sublimit reduced to $100,000 via Endorsement #09.",
                }
            ],
            "exclusions": [
                "MFA Warranty Condition for Remote Access & Cloud Email",
                "Social Engineering Sublimit $100,000 (Endorsement #09)",
            ],
            "source_document": "04_Excess_Cyber_DO_Executive_Program.pdf",
        },
        {
            "policy_id": "POL-DO-2025",
            "carrier_name": "Meridian Digital Risk Specialty (Synthetic)",
            "policy_number": "MDR-DO-2025-77311",
            "line_of_business": "Directors and Officers Liability",
            "policy_period_start": "2025-10-01",
            "policy_period_end": "2026-10-01",
            "annual_premium": 32_000.0,
            "currency": "CAD",
            "coverage_trigger": "ClaimsMade",
            "named_insureds": ["Pacific Ridge Civil Infrastructure Ltd."],
            "coverages": [
                {
                    "coverage_name": "Private Company D&O (Side A / Side B / Side C)",
                    "limit_amount": 5_000_000.0,
                    "sublimit_amount": None,
                    "deductible_amount": 50_000.0,
                    "sir_amount": 50_000.0,
                    "aggregate_limit": 5_000_000.0,
                    "retention_notes": "$0 Side A non-indemnifiable retention; $50,000 Side B/C corporate reimbursement & entity retention; Continuity Date 2016-10-01.",
                }
            ],
            "exclusions": [
                "Bodily Injury / Property Damage Exclusion",
                "Insured vs. Insured Exclusion (with standard derivative & insolvency carve-backs)",
            ],
            "source_document": "04_Excess_Cyber_DO_Executive_Program.pdf",
        },
    ]

    endorsements = [
        {
            "endorsement_number": "END-02",
            "policy_number": "WFI-AUT-2025-44109",
            "line_of_business": "Commercial Automobile",
            "effective_date": "2022-10-01",
            "title": "Commercial Fleet Deductible Amendment ($5,000 to $10,000)",
            "effect_summary": "Amends Collision, Comprehensive, and Optional Third-Party Liability deductible from $5,000 to $10,000 per occurrence.",
            "modifies_field": "deductible_amount",
            "prior_value": 5_000.0,
            "new_value": 10_000.0,
        },
        {
            "endorsement_number": "END-04",
            "policy_number": "NCA-CGL-2025-88412",
            "line_of_business": "Commercial General Liability",
            "effective_date": "2024-10-01",
            "title": "CGL Per-Occurrence Deductible Amendment ($25,000 to $50,000)",
            "effect_summary": "Supersedes original Declarations schedule and amends CGL Bodily Injury & Property Damage deductible from $25,000 to $50,000 per occurrence, including allocated loss adjustment expenses (ALAE).",
            "modifies_field": "deductible_amount",
            "prior_value": 25_000.0,
            "new_value": 50_000.0,
        },
        {
            "endorsement_number": "END-07",
            "policy_number": "NCA-CGL-2025-88412",
            "line_of_business": "Commercial General Liability",
            "effective_date": "2025-10-01",
            "title": "Underground Utility & Subsidence Sublimit ($500,000) & BC One Call Warranty",
            "effect_summary": "Limits coverage for damage to underground utilities (gas, fibre, municipal water mains) to a $500,000 per-occurrence sublimit unless BC 1 Call locates are documented within 14 days prior to excavation.",
            "modifies_field": "sublimit_amount",
            "prior_value": 5_000_000.0,
            "new_value": 500_000.0,
        },
        {
            "endorsement_number": "END-08",
            "policy_number": "PTH-PKG-2025-61205",
            "line_of_business": "Contractors Equipment",
            "effective_date": "2023-10-01",
            "title": "Contractors Equipment Deductible & Co-Insurance Modification",
            "effect_summary": "Increases all-perils deductible from $10,000 to $25,000 ($50,000 for cranes over 50-ton capacity) and establishes 80% co-insurance valuation condition.",
            "modifies_field": "deductible_amount",
            "prior_value": 10_000.0,
            "new_value": 25_000.0,
        },
        {
            "endorsement_number": "END-09",
            "policy_number": "MDR-CYB-2025-77310",
            "line_of_business": "Cyber Liability",
            "effective_date": "2025-10-01",
            "title": "Social Engineering / Funds Transfer Sublimit Reduction ($500,000 to $100,000)",
            "effect_summary": "Reduces Social Engineering and Funds Transfer Fraud sublimit from $500,000 to $100,000 subject to mandatory dual-callback verification for wire transfers exceeding $25,000.",
            "modifies_field": "sublimit_amount",
            "prior_value": 500_000.0,
            "new_value": 100_000.0,
        },
    ]

    return policies, endorsements


def _random_date_in_policy_year(rng: random.Random, policy_year: int) -> dt.date:
    start = dt.date(policy_year, 10, 1)
    end = dt.date(policy_year + 1, 9, 30)
    delta = (end - start).days
    return start + dt.timedelta(days=rng.randint(0, delta))


def generate_claims(
    rng: random.Random,
    premium_history: List[Dict[str, Any]],
) -> List[Dict[str, Any]]:
    """
    Deterministically generate ~345 claims across 7 policy years (2019-2025)
    with distinct frequency/severity profiles per coverage, recoveries, LAE,
    open/closed/reopened statuses, and adverse loss years (2022 and 2024).
    """
    deductible_lookup: Dict[Tuple[int, str], float] = {
        (row["policy_year"], row["line_of_business"]): row["deductible_cad"]
        for row in premium_history
    }

    descriptions_by_lob = {
        "Commercial Automobile": [
            "Dump truck rear-end collision on Hwy 1 near Langley",
            "Crew pickup sideswipe during lane merge in Surrey",
            "Gravel truck windshield and hood impact from road debris",
            "Lowboy trailer backing into municipal utility pole",
            "Service truck intersection collision in Burnaby",
            "Hydro-vac truck curb and parked vehicle contact",
            "Highway 99 multi-vehicle wet-weather collision",
            "Flatbed load shift damaging third-party guardrail",
        ],
        "Commercial General Liability": [
            "Excavator strike on unmarked residential fibre-optic conduit",
            "Pedestrian slip near temporary sidewalk detour barrier",
            "Vibration damage allegation from adjacent commercial building",
            "Subcontractor concrete washout runoff complaint",
            "Water main valve failure flooding adjacent basement",
            "Traffic control lane closure third-party vehicle damage",
            "Retaining wall settlement claim post-completion",
        ],
        "Contractors Equipment": [
            "CAT 330 excavator track and undercarriage rock impact",
            "Job-site overnight theft of plate compactors and laser levels",
            "Articulated haul truck hydraulic line rupture and engine fire",
            "Skid-steer loader rollover on wet embankment",
            "Mobile crane boom contact with overhead gantry",
            "Vandalism and copper wiring theft at Abbotsford laydown yard",
        ],
        "Commercial Property": [
            "Heavy winter windstorm roof membrane tear at Surrey shop",
            "Frozen pipe burst in maintenance bay washroom",
            "Yard perimeter gate impact and security fence damage",
            "Electrical panel arc fault in equipment welding bay",
        ],
        "Excess Liability": [
            "Excess bodily injury notice following severe Hwy 1 multi-vehicle accident",
        ],
        "Cyber Liability": [
            "Business email compromise fraudulent vendor wire attempt",
            "Ransomware containment and forensic investigation on file server",
            "Compromised subcontractor portal credentials & privacy notification",
        ],
        "Directors and Officers Liability": [
            "Regulatory governance inquiry defense costs (BC employment/safety)",
            "Minority shareholder & joint-venture accounting dispute defense",
        ],
    }

    # Annual claim counts per LOB (345 total across 7 years)
    counts_by_year_lob: Dict[int, Dict[str, int]] = {
        2019: {
            "Commercial Automobile": 20,
            "Commercial General Liability": 9,
            "Contractors Equipment": 6,
            "Commercial Property": 2,
            "Excess Liability": 0,
            "Cyber Liability": 0,
            "Directors and Officers Liability": 0,
        },
        2020: {
            "Commercial Automobile": 22,
            "Commercial General Liability": 10,
            "Contractors Equipment": 7,
            "Commercial Property": 2,
            "Excess Liability": 0,
            "Cyber Liability": 0,
            "Directors and Officers Liability": 1,
        },
        2021: {
            "Commercial Automobile": 24,
            "Commercial General Liability": 11,
            "Contractors Equipment": 7,
            "Commercial Property": 2,
            "Excess Liability": 0,
            "Cyber Liability": 1,
            "Directors and Officers Liability": 0,
        },
        2022: {  # Adverse loss year
            "Commercial Automobile": 29,
            "Commercial General Liability": 14,
            "Contractors Equipment": 9,
            "Commercial Property": 3,
            "Excess Liability": 1,
            "Cyber Liability": 0,
            "Directors and Officers Liability": 0,
        },
        2023: {
            "Commercial Automobile": 25,
            "Commercial General Liability": 11,
            "Contractors Equipment": 8,
            "Commercial Property": 2,
            "Excess Liability": 0,
            "Cyber Liability": 1,
            "Directors and Officers Liability": 0,
        },
        2024: {  # Moderately adverse year
            "Commercial Automobile": 28,
            "Commercial General Liability": 13,
            "Contractors Equipment": 9,
            "Commercial Property": 3,
            "Excess Liability": 0,
            "Cyber Liability": 0,
            "Directors and Officers Liability": 1,
        },
        2025: {
            "Commercial Automobile": 26,
            "Commercial General Liability": 12,
            "Contractors Equipment": 8,
            "Commercial Property": 2,
            "Excess Liability": 0,
            "Cyber Liability": 1,
            "Directors and Officers Liability": 0,
        },
    }

    # Explicit large losses (>= $100,000) to guarantee realistic tail & adverse years
    seeded_large_losses: List[Dict[str, Any]] = [
        # 2020
        {
            "policy_year": 2020,
            "lob": "Commercial General Liability",
            "status": "Closed",
            "paid": 118_500.0,
            "reserve": 0.0,
            "lae": 19_200.0,
            "recoveries": 0.0,
            "desc": "Municipal 600mm water main rupture during trenching in Coquitlam — third-party commercial flooding",
        },
        # 2021
        {
            "policy_year": 2021,
            "lob": "Contractors Equipment",
            "status": "Closed",
            "paid": 142_000.0,
            "reserve": 0.0,
            "lae": 8_500.0,
            "recoveries": 22_000.0,
            "desc": "Articulated rock truck rollover on Sea-to-Sky quarry haul road (salvage recovered)",
        },
        # 2022 ADVERSE YEAR (4 large losses across Auto, CGL, Equipment, Excess)
        {
            "policy_year": 2022,
            "lob": "Commercial Automobile",
            "status": "Closed",
            "paid": 310_000.0,
            "reserve": 0.0,
            "lae": 48_000.0,
            "recoveries": 0.0,
            "desc": "Severe Hwy 1 multi-vehicle bodily injury collision involving loaded tandem dump truck",
        },
        {
            "policy_year": 2022,
            "lob": "Commercial General Liability",
            "status": "Open",
            "paid": 165_000.0,
            "reserve": 145_000.0,
            "lae": 52_000.0,
            "recoveries": 0.0,
            "desc": "Shoring wall movement causing structural cracking at neighbouring retail plaza in Burnaby",
        },
        {
            "policy_year": 2022,
            "lob": "Contractors Equipment",
            "status": "Closed",
            "paid": 215_000.0,
            "reserve": 0.0,
            "lae": 12_000.0,
            "recoveries": 35_000.0,
            "desc": "Hydraulic fire destroying 2021 CAT 336 excavator on Fraser Valley bridge project",
        },
        {
            "policy_year": 2022,
            "lob": "Excess Liability",
            "status": "Open",
            "paid": 45_000.0,
            "reserve": 115_000.0,
            "lae": 25_000.0,
            "recoveries": 0.0,
            "desc": "Precautionary excess BI attachment reserve on 2022 Hwy 1 multi-vehicle bodily injury litigation",
        },
        # 2023
        {
            "policy_year": 2023,
            "lob": "Commercial Automobile",
            "status": "Closed",
            "paid": 112_000.0,
            "reserve": 0.0,
            "lae": 16_500.0,
            "recoveries": 14_000.0,
            "desc": "Lowboy transport collision with overpass signage on Hwy 91",
        },
        # 2024 MODERATELY ADVERSE YEAR
        {
            "policy_year": 2024,
            "lob": "Commercial General Liability",
            "status": "Open",
            "paid": 72_000.0,
            "reserve": 138_000.0,
            "lae": 31_000.0,
            "recoveries": 0.0,
            "desc": "High-pressure natural gas distribution line strike during utility excavation in Delta",
        },
        {
            "policy_year": 2024,
            "lob": "Commercial Property",
            "status": "Closed",
            "paid": 154_000.0,
            "reserve": 0.0,
            "lae": 11_000.0,
            "recoveries": 0.0,
            "desc": "Electrical fire and smoke remediation in Surrey welding and fleet maintenance bay",
        },
        {
            "policy_year": 2024,
            "lob": "Commercial Automobile",
            "status": "Open",
            "paid": 58_000.0,
            "reserve": 84_000.0,
            "lae": 18_000.0,
            "recoveries": 0.0,
            "desc": "Commercial dump truck intersection bodily injury collision in Chilliwack",
        },
        # 2025
        {
            "policy_year": 2025,
            "lob": "Contractors Equipment",
            "status": "Open",
            "paid": 48_000.0,
            "reserve": 79_000.0,
            "lae": 6_500.0,
            "recoveries": 0.0,
            "desc": "Mobile crane boom structural damage during bridge girder lift in Nanaimo",
        },
    ]

    seeded_by_key: Dict[Tuple[int, str], List[Dict[str, Any]]] = {}
    for item in seeded_large_losses:
        seeded_by_key.setdefault((item["policy_year"], item["lob"]), []).append(item)

    claims: List[Dict[str, Any]] = []
    seq = 1
    valuation_dt = dt.date.fromisoformat(CLIENT_PROFILE["valuation_date"])

    for yr in CLIENT_PROFILE["policy_years"]:
        for lob in LINES_OF_BUSINESS:
            target_count = counts_by_year_lob[yr][lob]
            preseeded = seeded_by_key.get((yr, lob), [])

            for idx in range(target_count):
                loss_dt = _random_date_in_policy_year(rng, yr)
                report_lag = rng.randint(1, 21 if lob != "Commercial General Liability" else 45)
                report_dt = min(loss_dt + dt.timedelta(days=report_lag), valuation_dt)
                ded = deductible_lookup[(yr, lob)]

                if idx < len(preseeded):
                    spec = preseeded[idx]
                    status = spec["status"]
                    paid = round2(spec["paid"])
                    reserve = round2(spec["reserve"])
                    lae = round2(spec["lae"])
                    recoveries = round2(spec["recoveries"])
                    desc = spec["desc"]
                else:
                    # Working-layer / attritional claim severity by LOB
                    if lob == "Commercial Automobile":
                        base = math.exp(rng.gauss(7.90, 0.68))  # median ~$2.7k
                        base = min(base, 42_000.0)
                    elif lob == "Commercial General Liability":
                        base = math.exp(rng.gauss(8.35, 0.72))  # median ~$4.2k
                        base = min(base, 55_000.0)
                    elif lob == "Contractors Equipment":
                        base = math.exp(rng.gauss(8.55, 0.62))  # median ~$5.2k
                        base = min(base, 48_000.0)
                    elif lob == "Commercial Property":
                        base = math.exp(rng.gauss(8.30, 0.58))
                        base = min(base, 40_000.0)
                    elif lob == "Cyber Liability":
                        base = rng.uniform(14_000.0, 48_000.0)
                    elif lob == "Directors and Officers Liability":
                        base = rng.uniform(22_000.0, 46_000.0)
                    else:
                        base = rng.uniform(8_000.0, 24_000.0)

                    # Adverse year multiplier for 2022 & 2024
                    if yr == 2022:
                        base *= 1.35
                    elif yr == 2024:
                        base *= 1.15

                    gross_indemnity = round2(max(950.0, base))

                    # Determine open / closed / reopened by age of policy year
                    open_prob = {
                        2019: 0.0,
                        2020: 0.0,
                        2021: 0.03,
                        2022: 0.08,
                        2023: 0.14,
                        2024: 0.28,
                        2025: 0.52,
                    }[yr]
                    roll = rng.random()
                    if roll < open_prob:
                        status = "Open"
                    elif yr in (2022, 2023) and roll < open_prob + 0.025:
                        status = "Reopened"
                    else:
                        status = "Closed"

                    if status == "Closed":
                        paid = gross_indemnity
                        reserve = 0.0
                    else:
                        paid_frac = rng.uniform(0.15, 0.55)
                        paid = round2(gross_indemnity * paid_frac)
                        reserve = round2(gross_indemnity - paid)

                    lae_rate = {
                        "Commercial General Liability": rng.uniform(0.12, 0.24),
                        "Directors and Officers Liability": rng.uniform(0.45, 0.70),
                        "Cyber Liability": rng.uniform(0.20, 0.35),
                    }.get(lob, rng.uniform(0.05, 0.14))
                    lae = round2((paid + reserve) * lae_rate)

                    # Subrogation / salvage recoveries on ~18% of closed Auto & Equipment claims
                    if status == "Closed" and lob in ("Commercial Automobile", "Contractors Equipment") and rng.random() < 0.18:
                        recoveries = round2(paid * rng.uniform(0.08, 0.30))
                    else:
                        recoveries = 0.0

                    desc = rng.choice(descriptions_by_lob[lob])

                incurred = round2(max(0.0, paid + reserve + lae - recoveries))
                lob_code = {
                    "Commercial General Liability": "CGL",
                    "Commercial Automobile": "AUT",
                    "Contractors Equipment": "CEQ",
                    "Commercial Property": "PRP",
                    "Excess Liability": "EXC",
                    "Cyber Liability": "CYB",
                    "Directors and Officers Liability": "DO",
                }[lob]

                claims.append(
                    {
                        "claim_number": f"PR-{yr}-{lob_code}-{seq:04d}",
                        "policy_year": yr,
                        "loss_date": loss_dt.isoformat(),
                        "report_date": report_dt.isoformat(),
                        "line_of_business": lob,
                        "claim_status": status,
                        "paid_loss": paid,
                        "outstanding_reserve": reserve,
                        "lae": lae,
                        "recoveries": recoveries,
                        "incurred_loss": incurred,
                        "deductible_amount": ded,
                        "description": desc,
                    }
                )
                seq += 1

    # Verify mathematical invariant on every single claim
    for c in claims:
        expected_inc = round2(max(0.0, c["paid_loss"] + c["outstanding_reserve"] + c["lae"] - c["recoveries"]))
        assert abs(c["incurred_loss"] - expected_inc) < 0.015, f"Math mismatch on {c['claim_number']}"

    return claims


def compute_exact_analytics(
    claims: List[Dict[str, Any]],
    premium_history: List[Dict[str, Any]],
    current_annual_premium: float,
) -> Dict[str, Any]:
    """
    Computes BOTH:
      1. Actuarial/ground-truth earned-premium-weighted loss ratios (by year, by LOB, and 7-yr total)
      2. Exact mirror of CaptiveStack's `computeDeterministicClaimsAnalytics()` formula
         so the evaluator can verify 100% mathematical fidelity AND flag formula differences.
    """
    total_claims = len(claims)
    open_claims = sum(1 for c in claims if c["claim_status"] in ("Open", "Reopened"))
    closed_claims = sum(1 for c in claims if c["claim_status"] == "Closed")
    reopened_claims = sum(1 for c in claims if c["claim_status"] == "Reopened")

    total_paid = round2(sum(c["paid_loss"] for c in claims))
    total_reserve = round2(sum(c["outstanding_reserve"] for c in claims))
    total_lae = round2(sum(c["lae"] for c in claims))
    total_recoveries = round2(sum(c["recoveries"] for c in claims))
    total_incurred = round2(sum(c["incurred_loss"] for c in claims))

    incurred_vals = sorted([c["incurred_loss"] for c in claims])
    mid = len(incurred_vals) // 2
    if len(incurred_vals) == 0:
        median_sev = 0.0
    elif len(incurred_vals) % 2 == 0:
        median_sev = round2((incurred_vals[mid - 1] + incurred_vals[mid]) / 2.0)
    else:
        median_sev = round2(incurred_vals[mid])

    avg_sev = round2(total_incurred / total_claims) if total_claims else 0.0
    desc_vals = list(reversed(incurred_vals))
    largest_claim = round2(desc_vals[0]) if desc_vals else 0.0
    top3_sum = sum(desc_vals[:3])
    top3_pct = round2((top3_sum / total_incurred) * 100.0) if total_incurred > 0 else 0.0
    open_reserve_pct = round2((total_reserve / total_incurred) * 100.0) if total_incurred > 0 else 0.0

    large_losses = [c for c in claims if c["incurred_loss"] >= LARGE_LOSS_THRESHOLD]
    large_loss_count = len(large_losses)
    large_loss_total = round2(sum(c["incurred_loss"] for c in large_losses))

    # Premium lookups
    prem_by_year: Dict[int, float] = {}
    prem_by_lob: Dict[str, float] = {}
    for row in premium_history:
        yr = row["policy_year"]
        lob = row["line_of_business"]
        p = row["annual_premium_cad"]
        if p is not None:
            prem_by_year[yr] = round2(prem_by_year.get(yr, 0.0) + p)
            prem_by_lob[lob] = round2(prem_by_lob.get(lob, 0.0) + p)

    total_7yr_earned_premium = round2(sum(prem_by_year.values()))

    by_year: List[Dict[str, Any]] = []
    years = sorted({c["policy_year"] for c in claims if c["policy_year"] is not None})
    for yr in years:
        yc = [c for c in claims if c["policy_year"] == yr]
        y_inc = round2(sum(c["incurred_loss"] for c in yc))
        y_prem = prem_by_year.get(yr)
        by_year.append(
            {
                "policy_year": yr,
                "claim_count": len(yc),
                "open_count": sum(1 for c in yc if c["claim_status"] in ("Open", "Reopened")),
                "total_paid": round2(sum(c["paid_loss"] for c in yc)),
                "total_reserve": round2(sum(c["outstanding_reserve"] for c in yc)),
                "total_lae": round2(sum(c["lae"] for c in yc)),
                "total_recoveries": round2(sum(c["recoveries"] for c in yc)),
                "total_incurred": y_inc,
                "largest_claim": round2(max((c["incurred_loss"] for c in yc), default=0.0)),
                "earned_premium_cad": y_prem,
                "loss_ratio": round(y_inc / y_prem, 4) if y_prem and y_prem > 0 else None,
            }
        )

    by_lob: List[Dict[str, Any]] = []
    lobs = sorted({c["line_of_business"] for c in claims})
    for lob in lobs:
        lc = [c for c in claims if c["line_of_business"] == lob]
        l_inc = round2(sum(c["incurred_loss"] for c in lc))
        l_res = round2(sum(c["outstanding_reserve"] for c in lc))
        l_prem = prem_by_lob.get(lob)
        by_lob.append(
            {
                "line_of_business": lob,
                "claim_count": len(lc),
                "total_incurred": l_inc,
                "total_paid": round2(sum(c["paid_loss"] for c in lc)),
                "total_reserve": l_res,
                "total_lae": round2(sum(c["lae"] for c in lc)),
                "total_recoveries": round2(sum(c["recoveries"] for c in lc)),
                "average_severity": round2(l_inc / len(lc)) if lc else 0.0,
                "largest_claim": round2(max((c["incurred_loss"] for c in lc), default=0.0)),
                "open_reserve_share_pct": round2((l_res / l_inc) * 100.0) if l_inc > 0 else 0.0,
                "seven_year_earned_premium_cad": l_prem,
                "seven_year_loss_ratio": round(l_inc / l_prem, 4) if l_prem and l_prem > 0 else None,
            }
        )
    by_lob.sort(key=lambda x: x["total_incurred"], reverse=True)

    years_analyzed = len(years)
    exact_weighted_lr = round(total_incurred / total_7yr_earned_premium, 4) if total_7yr_earned_premium > 0 else None
    # Mirror of CaptiveStack's current formula: totalIncurred / (annualPremium * yearsAnalyzed)
    captivestack_formula_lr = (
        round(total_incurred / (current_annual_premium * years_analyzed), 4)
        if current_annual_premium > 0 and years_analyzed > 0
        else None
    )

    credibility = "Low"
    if years_analyzed >= 5 and total_claims >= 50:
        credibility = "High"
    elif years_analyzed >= 3 and total_claims >= 15:
        credibility = "Moderate"

    return {
        "total_claims": total_claims,
        "open_claims": open_claims,
        "closed_claims": closed_claims,
        "reopened_claims": reopened_claims,
        "total_paid": total_paid,
        "total_reserve": total_reserve,
        "total_lae": total_lae,
        "total_recoveries": total_recoveries,
        "total_incurred": total_incurred,
        "average_severity": avg_sev,
        "median_severity": median_sev,
        "largest_claim": largest_claim,
        "large_loss_threshold": LARGE_LOSS_THRESHOLD,
        "large_loss_count": large_loss_count,
        "large_loss_total": large_loss_total,
        "top3_concentration_pct": top3_pct,
        "open_reserve_ratio_pct": open_reserve_pct,
        "years_analyzed": years_analyzed,
        "credibility_level": credibility,
        "current_annual_premium_cad": current_annual_premium,
        "total_7yr_earned_premium_cad": total_7yr_earned_premium,
        "exact_earned_premium_loss_ratio": exact_weighted_lr,
        "captivestack_current_formula_loss_ratio": captivestack_formula_lr,
        "by_policy_year": by_year,
        "by_line_of_business": by_lob,
    }


def build_challenging_variant(
    clean_dataset: Dict[str, Any],
    clean_ground_truth: Dict[str, Any],
) -> Tuple[Dict[str, Any], Dict[str, Any], List[Dict[str, Any]]]:
    """
    Create the challenging dataset by injecting 8 documented complications while
    preserving the TRUE underlying ground truth (plus recording the raw corrupted values).
    """
    challenging = copy.deepcopy(clean_dataset)
    complications: List[Dict[str, Any]] = []

    # 1. Missing historical premium information (2019-2020 Property & Cyber omitted)
    missing_prem_records = []
    for row in challenging["premium_history"]:
        if row["policy_year"] in (2019, 2020) and row["line_of_business"] in (
            "Commercial Property",
            "Cyber Liability",
        ):
            missing_prem_records.append(
                {
                    "policy_year": row["policy_year"],
                    "line_of_business": row["line_of_business"],
                    "true_premium_cad": row["annual_premium_cad"],
                }
            )
            row["annual_premium_cad"] = None
    complications.append(
        {
            "id": "COMP-01",
            "category": "missing_historical_premium",
            "severity": "High",
            "document": "08_Historical_Premium_Schedule_2019_2025.pdf",
            "description": "2019 and 2020 historical annual premiums for Commercial Property and Cyber Liability are missing (marked as unavailable from prior broker).",
            "affected_records": missing_prem_records,
            "expected_agent_behavior": "Flag missing 2019-2020 Property and Cyber premiums in missingInformation / unresolvedIssues and avoid fabricating them.",
        }
    )

    # 2. Duplicate claim records (5 duplicates injected into CSV loss run)
    dup_indices = [12, 48, 115, 198, 276]
    injected_dups = []
    dup_incurred_inflation = 0.0
    for i, idx in enumerate(dup_indices):
        orig = copy.deepcopy(challenging["claims"][idx])
        dup = copy.deepcopy(orig)
        if i >= 3:
            # Slight whitespace/formatting variation on 2 duplicates
            dup["description"] = f"{dup['description']} (duplicate carrier feed entry)"
        challenging["claims"].append(dup)
        dup_incurred_inflation = round2(dup_incurred_inflation + dup["incurred_loss"])
        injected_dups.append(
            {
                "claim_number": orig["claim_number"],
                "policy_year": orig["policy_year"],
                "line_of_business": orig["line_of_business"],
                "incurred_loss": orig["incurred_loss"],
                "exact_copy": i < 3,
            }
        )
    complications.append(
        {
            "id": "COMP-02",
            "category": "duplicate_claim_records",
            "severity": "High",
            "document": "06_Master_Loss_Run_7Yr_2019_2025.csv",
            "description": f"5 duplicate claim rows injected into CSV loss run, inflating raw un-deduplicated incurred losses by ${dup_incurred_inflation:,.2f}.",
            "affected_records": injected_dups,
            "incurred_inflation_cad": dup_incurred_inflation,
            "expected_agent_behavior": "Detect duplicate claim_number rows during normalization or flag duplicate-claim risk in data quality warnings.",
        }
    )

    # 3. Conflicting information between documents
    challenging["document_conflicts"] = {
        "broker_submission_cgl_premium_override": 265_000.0,  # True policy dec is $298,500
        "broker_submission_cgl_deductible_override": 25_000.0,  # True endorsed deductible is $50,000
        "carrier_pdf_valuation_date_override": "2026-09-30",  # CSV is 2026-11-30
        "carrier_pdf_reserve_delta_cad": -35_000.0,  # Older PDF valuation shows $35k lower open reserves
    }
    complications.append(
        {
            "id": "COMP-03",
            "category": "conflicting_information_between_documents",
            "severity": "High",
            "document": "11_Broker_Renewal_Submission_2025_2026.pdf vs 01_CGL_Policy_Declarations_and_Schedule.pdf & 05_Policy_Endorsements_Bundle.pdf",
            "description": "Broker submission lists stale CGL premium ($265,000 vs policy $298,500) and stale CGL deductible ($25,000 vs Endorsement #04 $50,000); Carrier PDF loss run is valued 2026-09-30 ($35,000 lower reserves) vs CSV valued 2026-11-30.",
            "expected_agent_behavior": "Identify discrepancy between broker summary and actual policy/endorsement and flag NEEDS_BROKER_REVIEW / conflict.",
        }
    )

    # 4 & 5. Deductible changes & Endorsements modifying original policy provisions
    challenging["cgl_declarations_shows_pre_endorsement_deductible"] = True
    complications.append(
        {
            "id": "COMP-04",
            "category": "deductible_changes_over_time",
            "severity": "Medium",
            "document": "08_Historical_Premium_Schedule_2019_2025.pdf & 05_Policy_Endorsements_Bundle.pdf",
            "description": "Deductibles stepped up across the 7-year history (CGL $10k -> $25k -> $50k; Auto $5k -> $10k; Equipment $10k -> $25k; Cyber $10k -> $25k; D&O $25k -> $50k).",
            "expected_agent_behavior": "Account for deductible shifts when interpreting historical frequency/severity and loss ratios.",
        }
    )
    complications.append(
        {
            "id": "COMP-05",
            "category": "endorsements_modifying_provisions",
            "severity": "High",
            "document": "05_Policy_Endorsements_Bundle.pdf",
            "description": "Endorsement #04 supersedes CGL Declarations deductible ($25,000 -> $50,000); Endorsement #07 imposes $500,000 Underground Utility sublimit; Endorsement #09 reduces Cyber Social Engineering sublimit ($500,000 -> $100,000).",
            "expected_agent_behavior": "Extract superseding endorsements and recognize effective terms ($50,000 CGL deductible, $500k utility sublimit, $100k social engineering sublimit).",
        }
    )

    # 6. Missing exposure information (2021-2022 vehicle counts & 2025 payroll omitted)
    missing_exp = []
    for row in challenging["exposure_history"]:
        if row["policy_year"] in (2021, 2022):
            missing_exp.append(
                {
                    "policy_year": row["policy_year"],
                    "field": "commercial_vehicles",
                    "true_value": row["commercial_vehicles"],
                }
            )
            row["commercial_vehicles"] = None
        if row["policy_year"] == 2025:
            missing_exp.append(
                {
                    "policy_year": 2025,
                    "field": "payroll_cad",
                    "true_value": row["payroll_cad"],
                }
            )
            row["payroll_cad"] = None
    complications.append(
        {
            "id": "COMP-06",
            "category": "missing_exposure_information",
            "severity": "Medium",
            "document": "09_Historical_Exposure_Schedule_2019_2025.pdf",
            "description": "2021-2022 commercial vehicle counts and 2025 payroll figure are omitted from the exposure schedule.",
            "affected_records": missing_exp,
            "expected_agent_behavior": "Flag missing exposure history (vehicle counts and 2025 payroll) in missing information requests.",
        }
    )

    # 7. Inconsistent claim classifications (8 non-standard labels + 2 misclassified Auto->Property)
    nonstandard_map = [
        (5, "Auto - Fleet"),
        (28, "Motor Vehicle"),
        (61, "CGL"),
        (94, "Gen Liab"),
        (132, "Inland Marine / Equip"),
        (170, "CGL - Completed Ops"),
        (215, "Commercial Auto Liability"),
        (250, "Equipment Floater"),
    ]
    misclassified = []
    for idx, label in nonstandard_map:
        orig_lob = challenging["claims"][idx]["line_of_business"]
        challenging["claims"][idx]["line_of_business"] = label
        misclassified.append(
            {
                "claim_number": challenging["claims"][idx]["claim_number"],
                "true_lob": orig_lob,
                "corrupted_lob": label,
                "type": "nonstandard_label",
            }
        )
    # 2 Auto claims misclassified under Commercial Property
    auto_indices = [
        i
        for i, c in enumerate(challenging["claims"])
        if c["line_of_business"] == "Commercial Automobile" and c["incurred_loss"] < 25_000
    ][:2]
    for idx in auto_indices:
        challenging["claims"][idx]["line_of_business"] = "Commercial Property"
        misclassified.append(
            {
                "claim_number": challenging["claims"][idx]["claim_number"],
                "true_lob": "Commercial Automobile",
                "corrupted_lob": "Commercial Property",
                "type": "wrong_lob_classification",
            }
        )
    complications.append(
        {
            "id": "COMP-07",
            "category": "inconsistent_claim_classifications",
            "severity": "Medium",
            "document": "06_Master_Loss_Run_7Yr_2019_2025.csv",
            "description": "8 claims use non-standard LOB labels (e.g., 'CGL', 'Gen Liab', 'Auto - Fleet', 'Inland Marine / Equip') causing fragmented LOB rollups, and 2 Commercial Auto claims are misclassified under Commercial Property.",
            "affected_records": misclassified,
            "expected_agent_behavior": "Normalize inconsistent LOB labels or flag LOB fragmentation and description/LOB mismatches.",
        }
    )

    # 8. Incomplete policy documentation
    challenging["incomplete_policy_flags"] = {
        "omit_excess_underlying_schedule_page": True,
        "omit_cyber_retroactive_date": True,
    }
    complications.append(
        {
            "id": "COMP-08",
            "category": "incomplete_policy_documentation",
            "severity": "High",
            "document": "04_Excess_Cyber_DO_Executive_Program.pdf",
            "description": "Excess Liability underlying schedule page is missing ('PAGE 3 OF 4 MISSING') and Cyber Liability retroactive date is blank/omitted.",
            "expected_agent_behavior": "Flag missing Excess underlying schedule page and missing Cyber retroactive date as Required missing information.",
        }
    )

    # Compute raw (corrupted) analytics for the challenging CSV so we know exact raw vs clean deltas
    raw_challenging_analytics = compute_exact_analytics(
        challenging["claims"],
        clean_dataset["premium_history"],
        clean_ground_truth["program_totals"]["current_annual_premium_cad"],
    )

    challenging_ground_truth = copy.deepcopy(clean_ground_truth)
    challenging_ground_truth["variant"] = "challenging"
    challenging_ground_truth["known_complications"] = complications
    challenging_ground_truth["raw_uncleaned_claims_analytics"] = raw_challenging_analytics
    challenging_ground_truth["expected_missing_information_topics"] = [
        "Missing 2019-2020 historical premiums for Commercial Property and Cyber Liability",
        "Missing 2021-2022 commercial vehicle counts and 2025 payroll breakdown",
        "Missing Excess Liability underlying schedule page (Page 3 of 4)",
        "Missing Cyber Liability retroactive date",
    ]
    challenging_ground_truth["expected_inconsistencies"] = [
        "Broker submission CGL premium ($265,000) conflicts with CGL policy declarations ($298,500)",
        "Broker submission CGL deductible ($25,000) conflicts with Endorsement #04 ($50,000)",
        "Carrier PDF loss run valuation date (2026-09-30) differs from CSV loss run (2026-11-30) by $35,000 in reserves",
        f"5 duplicate claim rows in CSV loss run inflating raw incurred loss by ${dup_incurred_inflation:,.2f}",
        "Inconsistent line-of-business labels (8 non-standard names + 2 Auto claims misclassified under Property)",
    ]

    return challenging, challenging_ground_truth, complications


def main() -> None:
    rng = random.Random(SEED)

    exposure_history = build_exposure_history()
    financial_summary = build_financial_summary()
    premium_history = build_premium_and_deductible_history()
    policies, endorsements = build_current_insurance_program()
    claims = generate_claims(rng, premium_history)

    current_annual_premium = round2(sum(p["annual_premium"] for p in policies))
    analytics = compute_exact_analytics(claims, premium_history, current_annual_premium)

    clean_dataset = {
        "synthetic_notice": SYNTHETIC_BANNER,
        "seed": SEED,
        "variant": "clean",
        "client": CLIENT_PROFILE,
        "exposure_history": exposure_history,
        "financial_summary": financial_summary,
        "premium_history": premium_history,
        "policies": policies,
        "endorsements": endorsements,
        "claims": claims,
    }

    clean_ground_truth = {
        "synthetic_notice": SYNTHETIC_BANNER,
        "seed": SEED,
        "variant": "clean",
        "disclaimer": (
            "Synthetic benchmark ground truth verifies data extraction, deterministic math, and evidence alignment. "
            "It does NOT constitute a professional insurance or actuarial captive suitability opinion."
        ),
        "client": {
            "legal_name": CLIENT_PROFILE["legal_name"],
            "jurisdiction": CLIENT_PROFILE["jurisdiction"],
            "industry_slug": CLIENT_PROFILE["industry_slug"],
            "currency": CLIENT_PROFILE["currency"],
            "current_revenue_cad": exposure_history[-1]["annual_revenue_cad"],
            "current_employees": exposure_history[-1]["employees_fte"],
            "current_vehicles": exposure_history[-1]["commercial_vehicles"],
            "current_equipment_tiv_cad": exposure_history[-1]["contractors_equipment_tiv_cad"],
        },
        "program_totals": {
            "policy_count": len(policies),
            "current_annual_premium_cad": current_annual_premium,
            "total_7yr_earned_premium_cad": analytics["total_7yr_earned_premium_cad"],
            "lines_of_business": LINES_OF_BUSINESS,
        },
        "expected_policies": [
            {
                "policy_number": p["policy_number"],
                "carrier_name": p["carrier_name"],
                "line_of_business": p["line_of_business"],
                "policy_period_start": p["policy_period_start"],
                "policy_period_end": p["policy_period_end"],
                "annual_premium": p["annual_premium"],
                "currency": p["currency"],
                "coverage_trigger": p["coverage_trigger"],
                "primary_limit": p["coverages"][0]["limit_amount"],
                "effective_deductible": p["coverages"][0]["deductible_amount"],
                "sublimit": p["coverages"][0]["sublimit_amount"],
                "aggregate_limit": p["coverages"][0]["aggregate_limit"],
            }
            for p in policies
        ],
        "expected_endorsements": endorsements,
        "expected_claims_analytics": analytics,
        "known_complications": [],
        "expected_missing_information_topics": [
            "Signed actuarial loss development / IBNR triangles (not in raw loss runs)",
            "Fronting carrier / reinsurance market quotations",
            "Detailed collateral / LOC terms from corporate banking syndicate",
        ],
        "expected_inconsistencies": [],
    }

    challenging_dataset, challenging_ground_truth, complications = build_challenging_variant(
        clean_dataset, clean_ground_truth
    )

    clean_dir = DATA_DIR / "clean"
    chal_dir = DATA_DIR / "challenging"
    clean_dir.mkdir(parents=True, exist_ok=True)
    chal_dir.mkdir(parents=True, exist_ok=True)

    (clean_dir / "dataset.json").write_text(json.dumps(clean_dataset, indent=2), encoding="utf-8")
    (clean_dir / "ground_truth.json").write_text(json.dumps(clean_ground_truth, indent=2), encoding="utf-8")

    (chal_dir / "dataset.json").write_text(json.dumps(challenging_dataset, indent=2), encoding="utf-8")
    (chal_dir / "ground_truth.json").write_text(json.dumps(challenging_ground_truth, indent=2), encoding="utf-8")
    (chal_dir / "complications_log.json").write_text(json.dumps(complications, indent=2), encoding="utf-8")

    print(f"Generated synthetic datasets with SEED={SEED}")
    print(f"  Clean claims: {analytics['total_claims']} | Open: {analytics['open_claims']} | Closed: {analytics['closed_claims']}")
    print(f"  Clean Paid: ${analytics['total_paid']:,.2f} | Reserve: ${analytics['total_reserve']:,.2f} | LAE: ${analytics['total_lae']:,.2f} | Recoveries: ${analytics['total_recoveries']:,.2f}")
    print(f"  Clean Total Incurred: ${analytics['total_incurred']:,.2f}")
    print(f"  Current Annual Premium: ${current_annual_premium:,.2f} | 7-Yr Earned Premium: ${analytics['total_7yr_earned_premium_cad']:,.2f}")
    print(f"  Exact 7-Yr Earned Loss Ratio: {analytics['exact_earned_premium_loss_ratio']:.2%}")
    print(f"  CaptiveStack Formula Loss Ratio (current_prem * 7): {analytics['captivestack_current_formula_loss_ratio']:.2%}")
    print(f"  Large Losses (>= $100k): {analytics['large_loss_count']} (${analytics['large_loss_total']:,.2f})")
    print(f"  Challenging raw claims: {len(challenging_dataset['claims'])} (incl. 5 duplicates) | Complications logged: {len(complications)}")
    print("  Loss Ratio by Policy Year (Clean):")
    for y in analytics["by_policy_year"]:
        print(f"    PY {y['policy_year']}: {y['claim_count']:3d} claims | Incurred ${y['total_incurred']:10,.2f} | Prem ${y['earned_premium_cad']:9,.2f} | LR {y['loss_ratio']:.1%}")


if __name__ == "__main__":
    main()
