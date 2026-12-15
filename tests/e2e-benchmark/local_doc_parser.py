"""
Zero-dependency (stdlib + PyMuPDF) local doc-parser implementing the exact `/health`
and `/parse` HTTP contract of `services/doc-parser/main.py` for isolated E2E benchmarking.
"""

from __future__ import annotations

import email.parser
import email.policy
import json
from http.server import BaseHTTPRequestHandler, HTTPServer
from typing import Any, Dict, List

import pymupdf


def parse_multipart_file(content_type: str, body: bytes) -> tuple[str, bytes]:
    raw_msg = f"Content-Type: {content_type}\r\nMIME-Version: 1.0\r\n\r\n".encode("utf-8") + body
    msg = email.parser.BytesParser(policy=email.policy.default).parsebytes(raw_msg)
    for part in msg.iter_parts():
        if part.get_param("name", header="content-disposition") == "file":
            filename = part.get_filename() or "document.pdf"
            payload = part.get_payload(decode=True) or b""
            return filename, payload
    raise ValueError("Missing 'file' field in multipart/form-data")


class ParserHandler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:
        pass

    def _send_json(self, code: int, payload: Dict[str, Any]) -> None:
        raw = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self) -> None:
        if self.path == "/health":
            self._send_json(200, {"status": "ok", "service": "captivestack-benchmark-doc-parser"})
        else:
            self._send_json(404, {"detail": "Not found"})

    def do_POST(self) -> None:
        if self.path != "/parse":
            self._send_json(404, {"detail": "Not found"})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            body = self.rfile.read(length)
            ctype = self.headers.get("Content-Type", "")
            filename, raw = parse_multipart_file(ctype, body)

            if filename.lower().endswith(".pdf"):
                doc = pymupdf.open(stream=raw, filetype="pdf")
                pages: List[Dict[str, Any]] = [
                    {"page_number": idx, "text": page.get_text("text").strip()}
                    for idx, page in enumerate(doc, start=1)
                ]
                doc.close()
                self._send_json(
                    200,
                    {"file_name": filename, "format": "pdf", "page_count": len(pages), "pages": pages},
                )
            else:
                text = raw.decode("utf-8", errors="replace")
                self._send_json(
                    200,
                    {
                        "file_name": filename,
                        "format": "text",
                        "page_count": 1,
                        "pages": [{"page_number": 1, "text": text}],
                    },
                )
        except Exception as exc:
            self._send_json(500, {"detail": str(exc)})


if __name__ == "__main__":
    server = HTTPServer(("127.0.0.1", 8789), ParserHandler)
    print("CaptiveStack Benchmark Local Doc Parser listening on http://127.0.0.1:8789", flush=True)
    server.serve_forever()
