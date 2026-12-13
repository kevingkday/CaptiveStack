import io
import os
from typing import Any, Dict, List

import fitz  # PyMuPDF
import openpyxl
from fastapi import FastAPI, File, Header, HTTPException, UploadFile

app = FastAPI(title="CaptiveStack Document & Actuarial Container Service", version="0.1.0")

PARSER_TOKEN = os.getenv("DOC_PARSER_TOKEN", "")


def _verify_auth(authorization: str | None) -> None:
    if not PARSER_TOKEN:
        return
    if not authorization or authorization != f"Bearer {PARSER_TOKEN}":
        raise HTTPException(status_code=401, detail="Unauthorized parser request")


@app.get("/health")
def health() -> Dict[str, str]:
    return {"status": "ok", "service": "captivestack-doc-parser"}


@app.post("/parse")
async def parse_document(
    file: UploadFile = File(...),
    authorization: str | None = Header(default=None),
) -> Dict[str, Any]:
    """
    Deterministic page-indexed PDF and multi-sheet Excel parser.
    Designed to run inside Cloudflare Containers and return exact page/sheet references
    for Stage 1-3 insurance program and loss-run ingestion.
    """
    _verify_auth(authorization)
    raw = await file.read()
    filename = (file.filename or "document").lower()

    if filename.endswith(".pdf"):
        doc = fitz.open(stream=raw, filetype="pdf")
        pages: List[Dict[str, Any]] = []
        for idx, page in enumerate(doc, start=1):
            pages.append({
                "page_number": idx,
                "text": page.get_text("text").strip(),
            })
        return {
            "file_name": file.filename,
            "format": "pdf",
            "page_count": len(pages),
            "pages": pages,
        }

    if filename.endswith(".xlsx") or filename.endswith(".xlsm"):
        wb = openpyxl.load_workbook(io.BytesIO(raw), data_only=True, read_only=True)
        pages = []
        for idx, sheet_name in enumerate(wb.sheetnames, start=1):
            ws = wb[sheet_name]
            rows_text = []
            for row in ws.iter_rows(values_only=True):
                if any(cell is not None for cell in row):
                    rows_text.append("\t".join("" if c is None else str(c) for c in row))
            pages.append({
                "page_number": idx,
                "sheet_name": sheet_name,
                "text": "\n".join(rows_text),
            })
        return {
            "file_name": file.filename,
            "format": "xlsx",
            "page_count": len(pages),
            "pages": pages,
        }

    # Plain text / CSV fallback
    text = raw.decode("utf-8", errors="replace")
    return {
        "file_name": file.filename,
        "format": "text",
        "page_count": 1,
        "pages": [{"page_number": 1, "text": text}],
    }
