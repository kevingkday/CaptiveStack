# CaptiveStack Python Document & Actuarial Container Service

Runs deterministic page-indexed PDF (`PyMuPDF`) and multi-sheet Excel (`openpyxl`) parsing (and in Phase 2+, `numpy`/`scipy` actuarial & financial modeling) inside **Cloudflare Containers**.

## Local Development

```bash
cd services/doc-parser
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
uvicorn main:app --reload --port 8080
```

## Connecting to CaptiveStack Pages

Set the following secrets/vars on the `captivestack` Cloudflare Pages project once deployed:

- `DOC_PARSER_URL`: URL of the Cloudflare Container Worker endpoint
- `DOC_PARSER_TOKEN`: Shared Bearer token for internal Worker-to-Container authentication

When `DOC_PARSER_URL` is unset, CaptiveStack automatically uses OpenAI Responses API native PDF `input_file` ingestion (`gpt-6.3-astra` / `gpt-6.1-terra`) directly from Cloudflare Pages.
