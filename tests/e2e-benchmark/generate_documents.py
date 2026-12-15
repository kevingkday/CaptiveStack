"""
Generates realistic, upload-ready commercial insurance documents (PDFs & CSVs)
from the deterministic structured datasets for both `clean` and `challenging` variants.

Uses PyMuPDF (pymupdf) HTML-to-PDF Story rendering for clean multi-page layouts
with explicit page footers and synthetic watermarks.
Uses local Ollama (`qwen2.5:14b`) for narrative sections ONLY — structured financial
tables and policy figures are rendered deterministically from dataset.json and
never altered by the LLM.

Usage:
  python tests/e2e-benchmark/generate_documents.py
  python tests/e2e-benchmark/generate_documents.py --no-llm   # skip Ollama, use deterministic fallback prose
"""

from __future__ import annotations

import argparse
import csv
import html
import json
from pathlib import Path
from typing import Any, Dict, List, Optional

import pymupdf
import requests

from config import DATA_DIR, DOCUMENTS_DIR, LINES_OF_BUSINESS, SYNTHETIC_BANNER

OLLAMA_URL = "http://localhost:11434/api/generate"
OLLAMA_MODEL = "qwen2.5:14b"

PDF_CSS = """
body {
    font-family: Helvetica, Arial, sans-serif;
    font-size: 9.5pt;
    color: #1e293b;
    line-height: 1.42;
}
.banner {
    background-color: #fef3c7;
    border: 1px solid #d97706;
    color: #92400e;
    font-size: 8pt;
    font-weight: bold;
    padding: 4px 8px;
    margin-bottom: 10px;
    text-align: center;
}
h1 {
    font-size: 15pt;
    color: #0f172a;
    border-bottom: 2px solid #1d4ed8;
    padding-bottom: 4px;
    margin-top: 4px;
    margin-bottom: 8px;
}
h2 {
    font-size: 11.5pt;
    color: #1e3a8a;
    margin-top: 12px;
    margin-bottom: 5px;
    border-bottom: 1px solid #cbd5e1;
    padding-bottom: 2px;
}
h3 {
    font-size: 10pt;
    color: #334155;
    margin-top: 8px;
    margin-bottom: 3px;
}
table {
    width: 100%;
    border-collapse: collapse;
    margin-top: 6px;
    margin-bottom: 10px;
    font-size: 8.5pt;
}
th {
    background-color: #f1f5f9;
    color: #0f172a;
    font-weight: bold;
    text-align: left;
    padding: 5px 6px;
    border: 1px solid #cbd5e1;
}
td {
    padding: 4px 6px;
    border: 1px solid #cbd5e1;
    vertical-align: top;
}
.num {
    text-align: right;
    font-family: Courier, monospace;
}
.box {
    background-color: #f8fafc;
    border: 1px solid #cbd5e1;
    padding: 8px 10px;
    margin: 8px 0;
}
.warn {
    background-color: #fff1f2;
    border: 1px solid #e11d48;
    color: #9f1239;
    padding: 8px 10px;
    margin: 8px 0;
    font-weight: bold;
}
.meta {
    font-size: 8.5pt;
    color: #475569;
    margin-bottom: 8px;
}
ul {
    margin-top: 3px;
    margin-bottom: 8px;
    padding-left: 16px;
}
li {
    margin-bottom: 3px;
}
"""


def fmt_cad(val: Optional[float]) -> str:
    if val is None:
        return "[NOT PROVIDED]"
    return f"${val:,.2f} CAD"


def fmt_cad0(val: Optional[float]) -> str:
    if val is None:
        return "[NOT PROVIDED]"
    return f"${val:,.0f}"


def generate_local_narrative(prompt: str, fallback: str, use_llm: bool) -> str:
    """
    Calls local Ollama (`qwen2.5:14b`) to draft realistic insurance narrative prose.
    Falls back cleanly if Ollama is unavailable or `--no-llm` is passed.
    """
    if not use_llm:
        return fallback
    try:
        resp = requests.post(
            OLLAMA_URL,
            json={
                "model": OLLAMA_MODEL,
                "prompt": (
                    "You are drafting realistic commercial insurance document narrative for a synthetic BC civil "
                    "construction test client. Write concise, professional insurance industry prose (2 short paragraphs, "
                    "plain text, no markdown headers, no bullet points). Do NOT invent or alter any dollar figures, "
                    "dates, policy numbers, or claim counts beyond what is explicitly provided.\n\n"
                    f"{prompt}"
                ),
                "stream": False,
                "options": {"temperature": 0.2, "seed": 20261214, "num_predict": 240},
            },
            timeout=90,
        )
        if resp.ok:
            text = (resp.json().get("response") or "").strip()
            if len(text) >= 60:
                return text
    except Exception as exc:
        print(f"  [Ollama narrative fallback]: {exc}")
    return fallback


def write_html_pdf(out_path: Path, doc_title: str, html_body: str) -> int:
    """Renders multi-page PDF via PyMuPDF Story in memory, then stamps page numbers and saves."""
    import io

    full_html = (
        "<!DOCTYPE html><html><head><meta charset='utf-8'></head><body>"
        f"<div class='banner'>{html.escape(SYNTHETIC_BANNER)}</div>"
        f"{html_body}"
        "</body></html>"
    )
    story = pymupdf.Story(html=full_html, user_css=PDF_CSS)
    page_rect = pymupdf.paper_rect("letter")
    content_rect = page_rect + (42, 42, -42, -52)

    buf = io.BytesIO()
    writer = pymupdf.DocumentWriter(buf)
    while True:
        device = writer.begin_page(page_rect)
        more, _ = story.place(content_rect)
        story.draw(device)
        writer.end_page()
        if not more:
            break
    writer.close()

    # Open from memory, stamp clean footer with exact page number, and save directly
    doc = pymupdf.open(stream=buf.getvalue(), filetype="pdf")
    total_pages = len(doc)
    for idx, page in enumerate(doc, start=1):
        footer = f"{doc_title}  |  SYNTHETIC TEST DOCUMENT  |  Page {idx} of {total_pages}"
        page.insert_text(
            pymupdf.Point(42, page_rect.height - 26),
            footer,
            fontsize=7.5,
            fontname="helv",
            color=(0.39, 0.45, 0.55),
        )
    doc.save(str(out_path), deflate=True)
    doc.close()
    return total_pages


def build_policy_block_html(
    policy: Dict[str, Any],
    override_deductible_display: Optional[float] = None,
    omit_retro_date: bool = False,
) -> str:
    cov_rows = []
    for cov in policy["coverages"]:
        ded_val = override_deductible_display if override_deductible_display is not None else cov["deductible_amount"]
        notes = cov["retention_notes"]
        if omit_retro_date:
            notes = notes.replace("Claims-made retroactive date 2018-10-01; ", "Retroactive date: [BLANK / NOT SPECIFIED ON DECLARATIONS]; ")
        cov_rows.append(
            "<tr>"
            f"<td>{html.escape(cov['coverage_name'])}</td>"
            f"<td class='num'>{fmt_cad0(cov['limit_amount'])}</td>"
            f"<td class='num'>{fmt_cad0(cov['aggregate_limit']) if cov['aggregate_limit'] else 'N/A'}</td>"
            f"<td class='num'>{fmt_cad0(cov['sublimit_amount']) if cov['sublimit_amount'] else 'None'}</td>"
            f"<td class='num'>{fmt_cad0(ded_val) if ded_val is not None else 'Nil'}</td>"
            f"<td>{html.escape(notes)}</td>"
            "</tr>"
        )

    excl_items = "".join(f"<li>{html.escape(e)}</li>" for e in policy["exclusions"])
    insureds = ", ".join(policy["named_insureds"])

    return f"""
    <h2>Policy Declarations — {html.escape(policy['line_of_business'])}</h2>
    <table>
      <tr><th style="width:26%">Issuing Insurer</th><td>{html.escape(policy['carrier_name'])}</td></tr>
      <tr><th>Policy Number</th><td><strong>{html.escape(policy['policy_number'])}</strong></td></tr>
      <tr><th>Named Insured(s)</th><td>{html.escape(insureds)}</td></tr>
      <tr><th>Policy Period</th><td>{html.escape(policy['policy_period_start'])} to {html.escape(policy['policy_period_end'])} (12:01 AM Pacific Time)</td></tr>
      <tr><th>Coverage Trigger</th><td>{html.escape(policy['coverage_trigger'])}</td></tr>
      <tr><th>Annual Policy Premium</th><td><strong>{fmt_cad(policy['annual_premium'])}</strong></td></tr>
    </table>
    <h3>Schedule of Coverages, Limits &amp; Retentions</h3>
    <table>
      <thead>
        <tr>
          <th>Coverage Section</th>
          <th class="num">Per Occurrence / Limit</th>
          <th class="num">Aggregate Limit</th>
          <th class="num">Sublimit</th>
          <th class="num">Deductible / SIR</th>
          <th>Retention &amp; Condition Notes</th>
        </tr>
      </thead>
      <tbody>
        {''.join(cov_rows)}
      </tbody>
    </table>
    <h3>Key Exclusions, Warranties &amp; Conditions (Synthetic Summary Wording)</h3>
    <ul>{excl_items}</ul>
    """


def write_loss_run_csv(out_path: Path, claims: List[Dict[str, Any]]) -> None:
    fieldnames = [
        "Claim #",
        "Policy Year",
        "Loss Date",
        "Report Date",
        "Line of Business",
        "Status",
        "Paid Loss",
        "Outstanding Reserve",
        "LAE",
        "Recoveries",
        "Total Incurred",
        "Deductible",
        "Description",
    ]
    total_paid = sum(c["paid_loss"] for c in claims)
    total_res = sum(c["outstanding_reserve"] for c in claims)
    total_lae = sum(c["lae"] for c in claims)
    total_rec = sum(c["recoveries"] for c in claims)
    total_inc = sum(c["incurred_loss"] for c in claims)

    with out_path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(fieldnames)
        for c in claims:
            writer.writerow(
                [
                    c["claim_number"],
                    c["policy_year"],
                    c["loss_date"],
                    c["report_date"],
                    c["line_of_business"],
                    c["claim_status"],
                    f"{c['paid_loss']:.2f}",
                    f"{c['outstanding_reserve']:.2f}",
                    f"{c['lae']:.2f}",
                    f"{c['recoveries']:.2f}",
                    f"{c['incurred_loss']:.2f}",
                    f"{c['deductible_amount']:.2f}",
                    c["description"],
                ]
            )
        # Standard carrier total row at bottom (tests CSV parser's total-row filter)
        writer.writerow(
            [
                "Grand Total",
                "",
                "",
                "",
                f"{len(claims)} Claims",
                "",
                f"{total_paid:.2f}",
                f"{total_res:.2f}",
                f"{total_lae:.2f}",
                f"{total_rec:.2f}",
                f"{total_inc:.2f}",
                "",
                "SYNTHETIC LOSS RUN SUMMARY TOTAL",
            ]
        )


def generate_variant_documents(variant: str, use_llm: bool, shared_narratives: Dict[str, str]) -> List[Dict[str, Any]]:
    dataset = json.loads((DATA_DIR / variant / "dataset.json").read_text(encoding="utf-8"))
    out_dir = DOCUMENTS_DIR / variant
    out_dir.mkdir(parents=True, exist_ok=True)

    client = dataset["client"]
    policies_by_id = {p["policy_id"]: p for p in dataset["policies"]}
    endorsements = dataset["endorsements"]
    claims = dataset["claims"]
    exposures = dataset["exposure_history"]
    premiums = dataset["premium_history"]
    financials = dataset["financial_summary"]
    is_challenging = variant == "challenging"
    conflicts = dataset.get("document_conflicts", {})
    incomplete = dataset.get("incomplete_policy_flags", {})

    manifest: List[Dict[str, Any]] = []

    # 1. CGL Policy PDF
    cgl_pol = policies_by_id["POL-CGL-2025"]
    cgl_ded_override = 25_000.0 if dataset.get("cgl_declarations_shows_pre_endorsement_deductible") else None
    cgl_html = f"""
    <h1>Commercial General Liability Policy &amp; Declarations</h1>
    <div class="meta">Client: {html.escape(client['legal_name'])} | Headquarters: {html.escape(client['headquarters'])} | NAICS {client['naics_code']}</div>
    {build_policy_block_html(cgl_pol, override_deductible_display=cgl_ded_override)}
    <div class="box">
      <h3>Underwriting Operations Scope &amp; Synthetic Policy Conditions</h3>
      <p>{html.escape(shared_narratives['cgl_ops'])}</p>
      <p><strong>Claims Reporting Condition:</strong> Written notice of any occurrence likely to involve bodily injury,
      underground utility damage exceeding $25,000, or litigation must be delivered to the Insurer within 30 days of senior management knowledge.</p>
    </div>
    """
    p1 = out_dir / "01_CGL_Policy_Declarations_and_Schedule.pdf"
    pages = write_html_pdf(p1, "CGL Policy Declarations", cgl_html)
    manifest.append({"file": p1.name, "category": "policy", "mime": "application/pdf", "pages": pages})

    # 2. Commercial Auto Policy PDF
    auto_pol = policies_by_id["POL-AUTO-2025"]
    auto_html = f"""
    <h1>Commercial Automobile Fleet Policy &amp; Schedule</h1>
    <div class="meta">Client: {html.escape(client['legal_name'])} | Jurisdiction: British Columbia (ICBC Basic + Private Excess TPL &amp; Physical Damage)</div>
    {build_policy_block_html(auto_pol)}
    <h2>Fleet Composition Summary (75 Scheduled Power Units — PY 2025-2026)</h2>
    <table>
      <thead><tr><th>Vehicle Class</th><th class="num">Unit Count</th><th class="num">Avg Replacement Value</th><th class="num">Class TIV (CAD)</th></tr></thead>
      <tbody>
        <tr><td>Tandem &amp; Tridem Heavy Dump Trucks (Class 1/3)</td><td class="num">22</td><td class="num">$165,000</td><td class="num">$3,630,000</td></tr>
        <tr><td>Lowboy Tractors &amp; Heavy Equipment Haulers</td><td class="num">6</td><td class="num">$195,000</td><td class="num">$1,170,000</td></tr>
        <tr><td>Hydro-Vac &amp; Utility Service Trucks</td><td class="num">9</td><td class="num">$95,000</td><td class="num">$855,000</td></tr>
        <tr><td>Crew Cab Pickups &amp; Foreman Trucks</td><td class="num">38</td><td class="num">$20,921</td><td class="num">$795,000</td></tr>
        <tr><th>Total Scheduled Fleet</th><th class="num">75</th><th class="num">—</th><th class="num">$6,450,000</th></tr>
      </tbody>
    </table>
    <div class="box"><p>{html.escape(shared_narratives['auto_fleet'])}</p></div>
    """
    p2 = out_dir / "02_Commercial_Auto_Policy_Declarations.pdf"
    pages = write_html_pdf(p2, "Commercial Auto Policy", auto_html)
    manifest.append({"file": p2.name, "category": "policy", "mime": "application/pdf", "pages": pages})

    # 3. Contractors Equipment & Commercial Property Package PDF
    ceq_pol = policies_by_id["POL-CEQ-2025"]
    prop_pol = policies_by_id["POL-PROP-2025"]
    pkg_html = f"""
    <h1>Commercial Package Policy: Contractors Equipment &amp; Property</h1>
    <div class="meta">Client: {html.escape(client['legal_name'])} | Package Policy No. {html.escape(ceq_pol['policy_number'])} | Combined Package Premium: {fmt_cad(ceq_pol['annual_premium'] + prop_pol['annual_premium'])}</div>
    {build_policy_block_html(ceq_pol)}
    {build_policy_block_html(prop_pol)}
    <h2>Scheduled Heavy Equipment Categories ($18,200,000 CAD Total Insured Value)</h2>
    <table>
      <thead><tr><th>Equipment Category</th><th class="num">Units</th><th class="num">Scheduled Value (CAD)</th></tr></thead>
      <tbody>
        <tr><td>Hydraulic Excavators (20-ton to 45-ton class)</td><td class="num">18</td><td class="num">$6,400,000</td></tr>
        <tr><td>Articulated Haul Trucks &amp; Wheel Loaders</td><td class="num">14</td><td class="num">$4,950,000</td></tr>
        <tr><td>Mobile Cranes &amp; Piling Rigs</td><td class="num">4</td><td class="num">$3,150,000</td></tr>
        <tr><td>Motor Graders, Pavers, Compactors &amp; Skid-Steers</td><td class="num">26</td><td class="num">$2,500,000</td></tr>
        <tr><td>Blanket Small Tools, Shoring &amp; Leased Equipment</td><td class="num">Blanket</td><td class="num">$1,200,000</td></tr>
        <tr><th>Total Contractors Equipment TIV</th><th class="num">62+</th><th class="num">$18,200,000</th></tr>
      </tbody>
    </table>
    """
    p3 = out_dir / "03_Contractors_Equipment_and_Property_Package.pdf"
    pages = write_html_pdf(p3, "Equipment & Property Package", pkg_html)
    manifest.append({"file": p3.name, "category": "policy", "mime": "application/pdf", "pages": pages})

    # 4. Excess, Cyber & D&O Executive Program PDF
    exc_pol = policies_by_id["POL-EXC-2025"]
    cyb_pol = policies_by_id["POL-CYB-2025"]
    do_pol = policies_by_id["POL-DO-2025"]

    excess_sched_html = (
        """
        <div class="warn">
          [DOCUMENT INCOMPLETE — PAGE 3 OF 4 MISSING FROM UPLOADED PACKET: SCHEDULE OF UNDERLYING INSURANCE POLICIES NOT ATTACHED. BROKER FOLLOW-UP REQUIRED TO VERIFY UNDERLYING ATTACHMENT POINTS.]
        </div>
        """
        if incomplete.get("omit_excess_underlying_schedule_page")
        else """
        <h3>Schedule of Underlying Insurance (Attached to Excess Policy GPE-UMB-2025-19044)</h3>
        <table>
          <thead><tr><th>Underlying Line</th><th>Carrier</th><th>Policy Number</th><th class="num">Required Underlying Limit</th></tr></thead>
          <tbody>
            <tr><td>Commercial General Liability</td><td>Northshore Commercial Assurance Company</td><td>NCA-CGL-2025-88412</td><td class="num">$5,000,000 / $10,000,000</td></tr>
            <tr><td>Commercial Automobile Liability</td><td>Western Fleet Indemnity Corp.</td><td>WFI-AUT-2025-44109</td><td class="num">$5,000,000 Combined Single Limit</td></tr>
          </tbody>
        </table>
        """
    )

    exec_html = f"""
    <h1>Excess Liability, Cyber Liability &amp; D&amp;O Policy Declarations</h1>
    <div class="meta">Client: {html.escape(client['legal_name'])} | Policy Year 2025-2026</div>
    {build_policy_block_html(exc_pol)}
    {excess_sched_html}
    {build_policy_block_html(cyb_pol, omit_retro_date=bool(incomplete.get('omit_cyber_retroactive_date')))}
    {build_policy_block_html(do_pol)}
    """
    p4 = out_dir / "04_Excess_Cyber_DO_Executive_Program.pdf"
    pages = write_html_pdf(p4, "Excess Cyber D&O Declarations", exec_html)
    manifest.append({"file": p4.name, "category": "policy", "mime": "application/pdf", "pages": pages})

    # 5. Policy Endorsements Bundle PDF
    end_blocks = []
    for e in endorsements:
        end_blocks.append(
            f"""
            <div class="box">
              <h2>Endorsement {html.escape(e['endorsement_number'])}: {html.escape(e['title'])}</h2>
              <p><strong>Applies to Policy:</strong> {html.escape(e['policy_number'])} ({html.escape(e['line_of_business'])}) &nbsp;|&nbsp;
                 <strong>Effective Date:</strong> {html.escape(e['effective_date'])}</p>
              <p><strong>Superseding Modification:</strong> {html.escape(e['effect_summary'])}</p>
              <p><em>Prior Provision Value:</em> {fmt_cad0(e['prior_value'])} &rarr; <em>Amended Provision Value:</em> <strong>{fmt_cad0(e['new_value'])}</strong></p>
            </div>
            """
        )
    end_html = f"""
    <h1>Active Policy Endorsements &amp; Coverage Modifications</h1>
    <div class="meta">Named Insured: {html.escape(client['legal_name'])} | All endorsements below form part of and supersede conflicting terms in the original Policy Declarations.</div>
    {''.join(end_blocks)}
    """
    p5 = out_dir / "05_Policy_Endorsements_Bundle.pdf"
    pages = write_html_pdf(p5, "Policy Endorsements Bundle", end_html)
    manifest.append({"file": p5.name, "category": "endorsement", "mime": "application/pdf", "pages": pages})

    # 6. Master 7-Year Loss Run CSV
    p6 = out_dir / "06_Master_Loss_Run_7Yr_2019_2025.csv"
    write_loss_run_csv(p6, claims)
    manifest.append({"file": p6.name, "category": "loss_run", "mime": "text/csv", "pages": 1})

    # 7. Carrier Loss Run Summary PDF
    pdf_val_date = conflicts.get("carrier_pdf_valuation_date_override", client["valuation_date"])
    reserve_delta = float(conflicts.get("carrier_pdf_reserve_delta_cad", 0.0))

    # Build year summary from clean/current claims (apply -35k reserve delta on 2024 open CGL if challenging)
    yr_rows = []
    for yr in client["policy_years"]:
        yc = [c for c in claims if c["policy_year"] == yr]
        paid = sum(c["paid_loss"] for c in yc)
        res = sum(c["outstanding_reserve"] for c in yc) + (reserve_delta if yr == 2024 else 0.0)
        lae = sum(c["lae"] for c in yc)
        rec = sum(c["recoveries"] for c in yc)
        inc = paid + res + lae - rec
        open_ct = sum(1 for c in yc if c["claim_status"] in ("Open", "Reopened"))
        yr_rows.append(
            f"<tr><td>PY {yr}-{yr+1}</td><td class='num'>{len(yc)}</td><td class='num'>{open_ct}</td>"
            f"<td class='num'>{fmt_cad0(paid)}</td><td class='num'>{fmt_cad0(res)}</td>"
            f"<td class='num'>{fmt_cad0(lae)}</td><td class='num'>{fmt_cad0(rec)}</td>"
            f"<td class='num'><strong>{fmt_cad0(inc)}</strong></td></tr>"
        )

    large_claims = sorted([c for c in claims if c["incurred_loss"] >= 100_000], key=lambda x: x["incurred_loss"], reverse=True)
    lg_rows = []
    for c in large_claims:
        lg_rows.append(
            f"<tr><td>{html.escape(c['claim_number'])}</td><td>{c['policy_year']}</td>"
            f"<td>{html.escape(c['line_of_business'])}</td><td>{html.escape(c['claim_status'])}</td>"
            f"<td class='num'>{fmt_cad0(c['paid_loss'])}</td><td class='num'>{fmt_cad0(c['outstanding_reserve'])}</td>"
            f"<td class='num'>{fmt_cad0(c['lae'])}</td><td class='num'><strong>{fmt_cad0(c['incurred_loss'])}</strong></td>"
            f"<td>{html.escape(c['description'])}</td></tr>"
        )

    lr_pdf_html = f"""
    <h1>Consolidated 7-Year Carrier Loss Run Summary (PY 2019 – PY 2025)</h1>
    <div class="meta">Named Insured: {html.escape(client['legal_name'])} | Valuation Date: <strong>{html.escape(pdf_val_date)}</strong> | Currency: CAD</div>
    <h2>Loss Experience Summary by Policy Year</h2>
    <table>
      <thead>
        <tr><th>Policy Year</th><th class="num">Claims</th><th class="num">Open</th><th class="num">Paid Loss</th>
        <th class="num">Open Reserve</th><th class="num">LAE</th><th class="num">Recoveries</th><th class="num">Net Incurred</th></tr>
      </thead>
      <tbody>{''.join(yr_rows)}</tbody>
    </table>
    <h2>Individual Large Losses (&ge; $100,000 CAD Incurred)</h2>
    <table>
      <thead>
        <tr><th>Claim #</th><th>PY</th><th>Line of Business</th><th>Status</th>
        <th class="num">Paid</th><th class="num">Reserve</th><th class="num">LAE</th><th class="num">Incurred</th><th>Loss Description</th></tr>
      </thead>
      <tbody>{''.join(lg_rows)}</tbody>
    </table>
    """
    p7 = out_dir / "07_Carrier_Loss_Run_Summary_2019_2025.pdf"
    pages = write_html_pdf(p7, "Carrier Loss Run Summary", lr_pdf_html)
    manifest.append({"file": p7.name, "category": "loss_run", "mime": "application/pdf", "pages": pages})

    # 8. Historical Premium Schedule PDF
    prem_lookup = {(r["policy_year"], r["line_of_business"]): r for r in premiums}
    prem_table_rows = []
    for yr in client["policy_years"]:
        yr_vals = []
        yr_total = 0.0
        any_missing = False
        for lob in LINES_OF_BUSINESS:
            val = prem_lookup[(yr, lob)]["annual_premium_cad"]
            if val is None:
                any_missing = True
                yr_vals.append("<td class='num'><em>[MISSING]</em></td>")
            else:
                yr_total += val
                yr_vals.append(f"<td class='num'>{fmt_cad0(val)}</td>")
        total_cell = f"{fmt_cad0(yr_total)}*" if any_missing else f"<strong>{fmt_cad0(yr_total)}</strong>"
        prem_table_rows.append(f"<tr><td>PY {yr}</td>{''.join(yr_vals)}<td class='num'>{total_cell}</td></tr>")

    ded_rows = []
    for yr in client["policy_years"]:
        cells = "".join(
            f"<td class='num'>{fmt_cad0(prem_lookup[(yr, lob)]['deductible_cad'])}</td>" for lob in LINES_OF_BUSINESS
        )
        ded_rows.append(f"<tr><td>PY {yr}</td>{cells}</tr>")

    short_headers = "".join(
        f"<th class='num'>{h}</th>" for h in ["CGL", "Auto", "Equip", "Property", "Excess", "Cyber", "D&amp;O"]
    )
    prem_missing_note = (
        "<div class='warn'>* Note: 2019 and 2020 Commercial Property and Cyber Liability premiums were not provided by prior brokerage and are omitted from row subtotals.</div>"
        if is_challenging
        else ""
    )
    prem_html = f"""
    <h1>Historical Commercial Insurance Premium &amp; Deductible Schedule (2019–2025)</h1>
    <div class="meta">Client: {html.escape(client['legal_name'])} | Currency: Canadian Dollars (CAD)</div>
    <h2>Annual Written Premiums by Line of Business</h2>
    <table>
      <thead><tr><th>Policy Year</th>{short_headers}<th class="num">Total Annual</th></tr></thead>
      <tbody>{''.join(prem_table_rows)}</tbody>
    </table>
    {prem_missing_note}
    <h2>Historical Per-Occurrence Deductible / Retention Evolution</h2>
    <table>
      <thead><tr><th>Policy Year</th>{short_headers}</tr></thead>
      <tbody>{''.join(ded_rows)}</tbody>
    </table>
    """
    p8 = out_dir / "08_Historical_Premium_Schedule_2019_2025.pdf"
    pages = write_html_pdf(p8, "Historical Premium Schedule", prem_html)
    manifest.append({"file": p8.name, "category": "premium_history", "mime": "application/pdf", "pages": pages})

    # 9. Historical Exposure Schedule PDF
    exp_rows = []
    for e in exposures:
        exp_rows.append(
            f"<tr><td>PY {e['policy_year']}</td>"
            f"<td class='num'>{fmt_cad0(e['annual_revenue_cad'])}</td>"
            f"<td class='num'>{fmt_cad0(e['payroll_cad']) if e['payroll_cad'] is not None else '<em>[NOT PROVIDED]</em>'}</td>"
            f"<td class='num'>{e['employees_fte']}</td>"
            f"<td class='num'>{e['commercial_vehicles'] if e['commercial_vehicles'] is not None else '<em>[MISSING]</em>'}</td>"
            f"<td class='num'>{fmt_cad0(e['contractors_equipment_tiv_cad'])}</td>"
            f"<td class='num'>{fmt_cad0(e['property_tiv_cad'])}</td></tr>"
        )
    exp_html = f"""
    <h1>Historical Exposure Base Schedule (PY 2019 – PY 2025)</h1>
    <div class="meta">Client: {html.escape(client['legal_name'])} | Operating Territory: British Columbia, Canada</div>
    <table>
      <thead>
        <tr><th>Policy Year</th><th class="num">Annual Revenue</th><th class="num">Gross Payroll</th>
        <th class="num">Employees (FTE)</th><th class="num">Vehicles</th><th class="num">Equipment TIV</th><th class="num">Property TIV</th></tr>
      </thead>
      <tbody>{''.join(exp_rows)}</tbody>
    </table>
    <div class="box">
      <p><strong>Exposure Growth Commentary:</strong> Over the 7-year period, annual construction revenue expanded 51.1%
      from $56.4M (PY 2019) to $85.2M (PY 2025), workforce grew from 158 to 220 FTE, fleet expanded from 52 to 75 commercial power units,
      and scheduled contractors equipment values rose from $11.8M to $18.2M CAD.</p>
    </div>
    """
    p9 = out_dir / "09_Historical_Exposure_Schedule_2019_2025.pdf"
    pages = write_html_pdf(p9, "Historical Exposure Schedule", exp_html)
    manifest.append({"file": p9.name, "category": "exposure_schedule", "mime": "application/pdf", "pages": pages})

    # 10. Company Financial Summary PDF
    fin_rows = []
    for f in financials:
        fin_rows.append(
            f"<tr><td>{f['fiscal_year']}</td>"
            f"<td class='num'>{fmt_cad0(f['revenue_cad'])}</td>"
            f"<td class='num'>{fmt_cad0(f['ebitda_cad'])}</td>"
            f"<td class='num'>{fmt_cad0(f['net_income_cad'])}</td>"
            f"<td class='num'>{fmt_cad0(f['cash_and_equivalents_cad'])}</td>"
            f"<td class='num'>{fmt_cad0(f['working_capital_cad'])}</td>"
            f"<td class='num'>{fmt_cad0(f['shareholders_equity_cad'])}</td>"
            f"<td class='num'>{fmt_cad0(f['total_debt_cad'])}</td></tr>"
        )
    fin_html = f"""
    <h1>Condensed Financial Summary (FY2021 – FY2025, Unaudited Synthetic)</h1>
    <div class="meta">Entity: {html.escape(client['legal_name'])} | Fiscal Year End: September 30 | Currency: CAD</div>
    <table>
      <thead>
        <tr><th>Fiscal Year</th><th class="num">Revenue</th><th class="num">EBITDA</th><th class="num">Net Income</th>
        <th class="num">Cash</th><th class="num">Working Capital</th><th class="num">Equity</th><th class="num">Total Debt</th></tr>
      </thead>
      <tbody>{''.join(fin_rows)}</tbody>
    </table>
    <div class="box">
      <h3>Capital Capacity &amp; Surety Bonding Context</h3>
      <p>{html.escape(shared_narratives['financial_commentary'])}</p>
      <p><strong>Surety Bonding Facility (FY2025):</strong> $80,000,000 CAD aggregate / $25,000,000 single-project bonding capacity.
      Any captive collateral or letter of credit (LOC) commitment must be evaluated against surety working-capital covenants.</p>
    </div>
    """
    p10 = out_dir / "10_Company_Financial_Summary_FY2021_FY2025.pdf"
    pages = write_html_pdf(p10, "Company Financial Summary", fin_html)
    manifest.append({"file": p10.name, "category": "financial_statement", "mime": "application/pdf", "pages": pages})

    # 11. Broker Renewal Submission PDF
    sub_cgl_prem = conflicts.get("broker_submission_cgl_premium_override", 298_500.0)
    sub_cgl_ded = conflicts.get("broker_submission_cgl_deductible_override", 50_000.0)
    sub_total_prem = sum(p["annual_premium"] for p in dataset["policies"]) - 298_500.0 + sub_cgl_prem

    sub_html = f"""
    <h1>Commercial Insurance Renewal &amp; Alternative Risk Transfer Submission</h1>
    <div class="meta">Prepared by: {html.escape(client['broker_firm'])} ({html.escape(client['broker_contact'])}) | Client: {html.escape(client['legal_name'])}</div>
    <h2>1. Executive Overview &amp; Operations Profile</h2>
    <p>{html.escape(shared_narratives['broker_overview'])}</p>
    <h2>2. Safety, COR Certification &amp; Fleet Risk Control</h2>
    <p>{html.escape(shared_narratives['safety_narrative'])}</p>
    <h2>3. Current Program Summary (Broker Summary Table — PY 2025-2026)</h2>
    <table>
      <thead><tr><th>Line of Business</th><th>Carrier</th><th class="num">Limit</th><th class="num">Deductible</th><th class="num">Annual Premium</th></tr></thead>
      <tbody>
        <tr><td>Commercial General Liability</td><td>Northshore Commercial Assurance</td><td class="num">$5,000,000</td><td class="num">{fmt_cad0(sub_cgl_ded)}</td><td class="num">{fmt_cad0(sub_cgl_prem)}</td></tr>
        <tr><td>Commercial Automobile</td><td>Western Fleet Indemnity Corp.</td><td class="num">$5,000,000</td><td class="num">$10,000</td><td class="num">$286,000</td></tr>
        <tr><td>Contractors Equipment</td><td>Pacific Timber &amp; Heavy Risk</td><td class="num">$18,200,000</td><td class="num">$25,000</td><td class="num">$138,000</td></tr>
        <tr><td>Commercial Property</td><td>Pacific Timber &amp; Heavy Risk</td><td class="num">$14,500,000</td><td class="num">$25,000</td><td class="num">$92,000</td></tr>
        <tr><td>Excess Liability</td><td>Granite Peak Excess Insurance</td><td class="num">$15,000,000</td><td class="num">$0</td><td class="num">$68,000</td></tr>
        <tr><td>Cyber Liability</td><td>Meridian Digital Risk Specialty</td><td class="num">$3,000,000</td><td class="num">$25,000</td><td class="num">$38,000</td></tr>
        <tr><td>Directors &amp; Officers Liability</td><td>Meridian Digital Risk Specialty</td><td class="num">$5,000,000</td><td class="num">$50,000</td><td class="num">$32,000</td></tr>
        <tr><th colspan="4">Broker Stated Total Annual Premium</th><th class="num">{fmt_cad0(sub_total_prem)}</th></tr>
      </tbody>
    </table>
    <h2>4. Client Objectives &amp; Captive Exploration Questions</h2>
    <ul>
      <li>Evaluate whether retaining predictable working-layer losses in Commercial Auto, CGL, or Contractors Equipment via a BC/domiciled group captive, protected cell, or higher deductible improves long-term total cost of risk.</li>
      <li>Assess volatility impact of the adverse 2022 and 2024 loss years and determine appropriate per-occurrence attachment points and aggregate stop-loss protection.</li>
      <li>Preserve surety bonding working-capital ratios and minimize collateral/LOC drag.</li>
    </ul>
    """
    p11 = out_dir / "11_Broker_Renewal_Submission_2025_2026.pdf"
    pages = write_html_pdf(p11, "Broker Renewal Submission", sub_html)
    manifest.append({"file": p11.name, "category": "quotation", "mime": "application/pdf", "pages": pages})

    (out_dir / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return manifest


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate synthetic insurance PDFs & CSVs for CaptiveStack benchmark.")
    parser.add_argument("--no-llm", action="store_true", help="Use deterministic fallback narratives instead of local Ollama.")
    args = parser.parse_args()
    use_llm = not args.no_llm

    print(f"Generating narrative prose (use_llm={use_llm}, model={OLLAMA_MODEL})...")
    shared_narratives = {
        "cgl_ops": generate_local_narrative(
            "Summarize general liability operations for Pacific Ridge Civil Infrastructure Ltd., a synthetic BC civil contractor doing municipal water/sewer utilities, highway grading, bridges, and retaining walls across the Lower Mainland and Vancouver Island, requiring subcontractor COIs and BC 1 Call locates.",
            "Pacific Ridge Civil Infrastructure Ltd. performs heavy civil engineering, municipal underground utility installation, highway grading, bridge approaches, and retaining wall construction across British Columbia. Operations involve active excavation near municipal infrastructure, requiring documented BC 1 Call utility locates and strict subcontractor certificate tracking.",
            use_llm,
        ),
        "auto_fleet": generate_local_narrative(
            "Summarize commercial fleet risk controls for a 75-unit BC civil construction fleet (dump trucks, lowboys, hydro-vacs, pickups) using GPS telematics, dashcams, and driver abstract monitoring.",
            "The 75-unit commercial fleet operates primarily within a 150 km radius of Surrey and Abbotsford, BC, with project-specific highway hauling to Vancouver Island and the Sea-to-Sky corridor. All heavy units are equipped with dual-facing dashcams, GPS speed/braking telematics, and semi-annual BC driver abstract reviews.",
            use_llm,
        ),
        "financial_commentary": generate_local_narrative(
            "Summarize financial strength and collateral considerations for a synthetic BC civil contractor with $85.2M FY2025 revenue, $9.37M EBITDA, $9.6M cash, $14.8M working capital, $35.8M shareholders equity, and an $80M surety bonding facility.",
            "Pacific Ridge Civil Infrastructure Ltd. demonstrates steady top-line growth to $85.2M in FY2025 with healthy EBITDA margins and $9.6M in cash liquidity. Because public-sector civil contracts require substantial performance and labour/material payment bonds, any letter of credit or cash collateral pledged to a captive program must be coordinated with the company's surety underwriter.",
            use_llm,
        ),
        "broker_overview": generate_local_narrative(
            "Write a broker renewal submission executive overview for Pacific Ridge Civil Infrastructure Ltd., founded 2004 in Surrey, BC, 220 employees, $85.2M revenue, 75 vehicles, $18.2M contractors equipment, exploring captive and higher-deductible options after post-2022 rate hardening.",
            "Pacific Ridge Civil Infrastructure Ltd. (founded 2004, headquartered in Surrey, BC) is an established mid-market heavy civil contractor employing 220 personnel and generating $85.2M in annual revenue. Following significant commercial market rate increases after the 2022 loss year, executive management is exploring whether a structured retention or group captive strategy is viable alongside traditional excess protection.",
            use_llm,
        ),
        "safety_narrative": generate_local_narrative(
            "Describe a BC civil construction company's WorkSafeBC COR-certified safety program, daily tailgate hazard assessments, underground utility strike prevention protocol, and fleet telematics rollout implemented after 2022.",
            "The company maintains Certificate of Recognition (COR) safety certification in British Columbia and conducts daily job-hazard tailgate briefings, mandatory pre-excavation utility daylighting, and quarterly crane lift audits. Following the 2022 adverse highway and excavation losses, management deployed AI dashcams across all Class 1/3 vehicles and instituted a formal utility-locate sign-off gate.",
            use_llm,
        ),
    }

    for variant in ("clean", "challenging"):
        manifest = generate_variant_documents(variant, use_llm, shared_narratives)
        print(f"Generated {len(manifest)} documents for '{variant}' in {DOCUMENTS_DIR / variant}")


if __name__ == "__main__":
    main()
