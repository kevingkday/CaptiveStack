"""
CaptiveStack Authenticated Python Actuarial Calculation Service (FastAPI + MCP JSON-RPC).

Exposes all 17 validated deterministic actuarial tools via:
1. Authenticated REST API: `POST /api/v1/tools/{tool_name}`
2. MCP JSON-RPC endpoint: `POST /mcp` (`tools/list`, `tools/call`)
3. Health & Version check: `GET /health`
"""

from __future__ import annotations

import os
from typing import Any, Dict, Optional

from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel

from engine import ENGINE_VERSION, TOOL_REGISTRY

app = FastAPI(
    title="CaptiveStack Actuarial Calculation Service",
    version=ENGINE_VERSION,
)

SERVICE_TOKEN = os.environ.get("ACTUARIAL_SERVICE_TOKEN", "local-dev-actuarial-token")


def verify_internal_auth(authorization: Optional[str] = Header(default=None)) -> None:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing internal Bearer service token.")
    token = authorization.split(" ", 1)[1].strip()
    if token != SERVICE_TOKEN:
        raise HTTPException(status_code=403, detail="Invalid internal service token.")


class ToolRequest(BaseModel):
    parameters: Dict[str, Any]


class McpRequest(BaseModel):
    jsonrpc: str = "2.0"
    id: Any = 1
    method: str
    params: Optional[Dict[str, Any]] = None


@app.get("/health")
def health() -> Dict[str, Any]:
    return {
        "status": "ok",
        "engine_version": ENGINE_VERSION,
        "tools_available": list(TOOL_REGISTRY.keys()),
        "tool_count": len(TOOL_REGISTRY),
    }


@app.post("/api/v1/tools/{tool_name}", dependencies=[Depends(verify_internal_auth)])
def run_tool(tool_name: str, req: ToolRequest) -> Dict[str, Any]:
    fn = TOOL_REGISTRY.get(tool_name)
    if not fn:
        raise HTTPException(status_code=404, detail=f"Unknown actuarial tool: {tool_name}")
    return fn(req.parameters)


@app.post("/mcp", dependencies=[Depends(verify_internal_auth)])
def mcp_endpoint(req: McpRequest) -> Dict[str, Any]:
    if req.method == "tools/list":
        return {
            "jsonrpc": "2.0",
            "id": req.id,
            "result": {
                "tools": [
                    {
                        "name": name,
                        "description": f"Deterministic CaptiveStack actuarial calculation tool: {name} ({ENGINE_VERSION})",
                    }
                    for name in TOOL_REGISTRY.keys()
                ]
            },
        }
    if req.method == "tools/call":
        params = req.params or {}
        name = params.get("name")
        args = params.get("arguments", {})
        fn = TOOL_REGISTRY.get(str(name))
        if not fn:
            return {
                "jsonrpc": "2.0",
                "id": req.id,
                "error": {"code": -32601, "message": f"Unknown tool: {name}"},
            }
        result = fn(args)
        return {
            "jsonrpc": "2.0",
            "id": req.id,
            "result": {"content": [{"type": "json", "json": result}]},
        }
    return {
        "jsonrpc": "2.0",
        "id": req.id,
        "error": {"code": -32601, "message": f"Unsupported MCP method: {req.method}"},
    }
