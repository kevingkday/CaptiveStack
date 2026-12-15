"""
Preflight verifier for OpenAI and Gemini API credentials and live model availability.
NEVER prints or logs API keys.
"""

from __future__ import annotations

import os
import re
from pathlib import Path
import requests

REPO_ROOT = Path(__file__).resolve().parents[2]


def load_local_env() -> None:
    for fname in (".env", ".env.local"):
        fpath = REPO_ROOT / fname
        if not fpath.exists():
            continue
        for line in fpath.read_text(encoding="utf-8", errors="ignore").splitlines():
            m = re.match(r"^\s*([A-Z0-9_]+)\s*=\s*(.+?)\s*$", line)
            if m and m.group(1) in ("OPENAI_API_KEY", "GEMINI_API_KEY", "ANTHROPIC_API_KEY"):
                val = m.group(2).strip().strip('"').strip("'")
                if val and not os.environ.get(m.group(1)):
                    os.environ[m.group(1)] = val


def main() -> None:
    load_local_env()
    oa = os.environ.get("OPENAI_API_KEY", "")
    gm = os.environ.get("GEMINI_API_KEY", "")
    print(f"OPENAI_API_KEY present: {bool(oa)}")
    print(f"GEMINI_API_KEY present: {bool(gm)}")

    if oa:
        r = requests.get(
            "https://api.openai.com/v1/models",
            headers={"Authorization": f"Bearer {oa}"},
            timeout=20,
        )
        print(f"OpenAI /v1/models HTTP {r.status_code}")
        if r.ok:
            ids = sorted(m["id"] for m in r.json().get("data", []))
            wanted = [
                i
                for i in ids
                if any(k in i for k in ("gpt-6", "gpt-5", "gpt-4.1", "o3", "o4"))
                and not any(x in i for x in ("realtime", "audio", "transcribe", "tts", "search", "image"))
            ]
            print("OpenAI available models:", wanted)
        else:
            print("OpenAI error:", r.text[:200])

    if gm:
        r = requests.get(
            "https://generativelanguage.googleapis.com/v1beta/models",
            params={"key": gm},
            timeout=20,
        )
        print(f"Gemini /v1beta/models HTTP {r.status_code}")
        if r.ok:
            ids = sorted(
                m["name"].replace("models/", "")
                for m in r.json().get("models", [])
                if "generateContent" in m.get("supportedGenerationMethods", [])
            )
            wanted = [i for i in ids if any(k in i for k in ("gemini-3", "gemini-2.5"))]
            print("Gemini available models:", wanted)
        else:
            print("Gemini error:", r.text[:200])

        import sys
        if "--probe-gemini" in sys.argv:
            for model in ["gemini-3.8-flash", "gemini-3-flash-preview", "gemini-2.5-flash"]:
                try:
                    pr = requests.post(
                        f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                        params={"key": gm},
                        json={"contents": [{"role": "user", "parts": [{"text": "Reply with OK"}]}]},
                        timeout=45,
                    )
                    msg = "OK" if pr.ok else pr.text[:160].replace("\n", " ")
                    print(f"  Probe {model}: HTTP {pr.status_code} | {msg}")
                except Exception as exc:
                    print(f"  Probe {model}: EXCEPTION | {exc}")


if __name__ == "__main__":
    main()
