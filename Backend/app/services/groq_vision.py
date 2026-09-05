"""Real defect detection via the Groq vision API.

Uses a Groq-hosted multimodal Llama model to look at an uploaded image and
report visible defects as structured JSON. This is what powers
app/api/inspections.py's upload endpoint when GROQ_API_KEY is configured.
"""
import base64
import json
import logging

import requests
from flask import current_app

from app.models.defect import DEFECT_TYPES, SEVERITIES

logger = logging.getLogger(__name__)

GROQ_API_URL = "https://api.groq.com/openai/v1/chat/completions"
DEFAULT_MODEL = "qwen/qwen3.8-27b"

_SYSTEM_PROMPT = (
    "You are a strict visual quality-control inspector for a manufacturing "
    "line (PCBs, mechanical and electronic parts). Only report defects you "
    "can actually see in the image — never invent one that isn't there. "
    "Respond with ONLY a compact JSON object, no prose, no markdown fences, "
    "in exactly this shape:\n"
    '{"defects": [{"type": "SCRATCH|CRACK|DENT|VOID|DELAMINATION|'
    'CONTAMINATION|EDGE_CHIP", "severity": "LOW|MEDIUM|HIGH|CRITICAL", '
    '"confidence": 0-100}]}\n'
    'If the item looks normal with no visible defects, respond with '
    '{"defects": []}.'
)


class GroqVisionError(RuntimeError):
    """Raised when the Groq call fails or returns something unusable."""


def _extract_json(text: str) -> dict:
    text = text.strip()
    # Some models wrap JSON in ```json ... ``` even when told not to
    if text.startswith("```"):
        text = text.strip("`")
        if text.lower().startswith("json"):
            text = text[4:]
    return json.loads(text.strip())


def is_configured() -> bool:
    return bool(current_app.config.get("GROQ_API_KEY"))


def analyze_image(image_bytes: bytes, mime_type: str) -> list[dict]:
    """Send an image to Groq and return a list of defect findings.

    Each finding is {"type": str, "severity": str, "confidence": float}.
    Raises GroqVisionError on any failure — the caller decides whether to
    fall back to something else.
    """
    api_key = current_app.config.get("GROQ_API_KEY")
    if not api_key:
        raise GroqVisionError("GROQ_API_KEY is not configured")

    b64 = base64.b64encode(image_bytes).decode("ascii")
    data_url = f"data:{mime_type};base64,{b64}"

    payload = {
        "model": current_app.config.get("GROQ_MODEL", DEFAULT_MODEL),
        "temperature": 0,
        "max_tokens": 512,
        "response_format": {"type": "json_object"},
        "messages": [
            {"role": "system", "content": _SYSTEM_PROMPT},
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": "Inspect this image for manufacturing defects."},
                    {"type": "image_url", "image_url": {"url": data_url}},
                ],
            },
        ],
    }

    try:
        resp = requests.post(
            GROQ_API_URL,
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
            },
            json=payload,
            timeout=30,
        )
    except requests.RequestException as exc:
        raise GroqVisionError(f"Could not reach Groq: {exc}") from exc

    if resp.status_code != 200:
        raise GroqVisionError(f"Groq API returned {resp.status_code}: {resp.text[:300]}")

    try:
        content = resp.json()["choices"][0]["message"]["content"]
        parsed = _extract_json(content)
        raw_defects = parsed.get("defects", [])
    except (KeyError, IndexError, ValueError, json.JSONDecodeError) as exc:
        raise GroqVisionError(f"Could not parse Groq's response: {exc}") from exc

    findings = []
    for item in raw_defects:
        if not isinstance(item, dict):
            continue
        dtype = str(item.get("type", "")).upper()
        severity = str(item.get("severity", "")).upper()
        if dtype not in DEFECT_TYPES or severity not in SEVERITIES:
            continue
        try:
            confidence = max(0.0, min(100.0, float(item.get("confidence"))))
        except (TypeError, ValueError):
            confidence = 70.0
        findings.append(
            {"type": dtype, "severity": severity, "confidence": round(confidence, 1)}
        )

    return findings
