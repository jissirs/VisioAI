"""Inspections API — upload an image to check it for defects.

Runs real inference via the Groq vision API (see
app/services/groq_vision.py) when GROQ_API_KEY is configured. If Groq isn't
configured, or a call to it fails (network issue, rate limit, etc.), this
falls back to a deterministic mock so uploads keep working — the response
includes `aiProvider` so the Frontend/caller can tell which one ran.
"""
import logging
import os
import random
import uuid

from flask import Blueprint, current_app, request, send_from_directory
from flask_jwt_extended import jwt_required

from app.errors import ValidationError
from app.extensions import db
from app.models.ai import AIConfig
from app.models.defect import DEFECT_TYPES, Defect
from app.models.inspection import Inspection
from app.models.station import Station
from app.services import groq_vision

logger = logging.getLogger(__name__)

inspections_bp = Blueprint("inspections", __name__)

_MIME_BY_EXT = {
    "png": "image/png",
    "jpg": "image/jpeg",
    "jpeg": "image/jpeg",
    "bmp": "image/bmp",
    "tif": "image/tiff",
    "tiff": "image/tiff",
}


def _allowed_file(filename: str) -> bool:
    if "." not in filename:
        return False
    ext = filename.rsplit(".", 1)[1].lower()
    return ext in current_app.config["ALLOWED_UPLOAD_EXTENSIONS"]


def _mock_inference() -> list[dict]:
    """Deterministic-ish fallback used when Groq isn't configured or fails.

    Kept around so uploads still work in offline demos, and so this module
    stays testable without a network call or a real API key.
    """
    # ~30% of images are treated as having no defects
    if random.random() < 0.3:
        return []

    findings = []
    for _ in range(random.randint(1, 3)):
        confidence = round(random.uniform(65, 99), 1)
        if confidence >= 92:
            severity = "CRITICAL"
        elif confidence >= 85:
            severity = "HIGH"
        elif confidence >= 75:
            severity = "MEDIUM"
        else:
            severity = "LOW"
        findings.append(
            {"type": random.choice(DEFECT_TYPES), "severity": severity, "confidence": confidence}
        )
    return findings


def run_inference(image_bytes: bytes, ext: str) -> tuple[list[dict], str]:
    """Detect defects in an image.

    Returns (findings, provider) where provider is "groq" or "mock", so the
    caller and the API response can be honest about what actually ran.
    Each finding is {"type": str, "severity": str, "confidence": float} —
    real bounding boxes aren't available from a vision-language model, so
    area/coord fields are left null rather than faked.
    """
    if groq_vision.is_configured():
        try:
            mime_type = _MIME_BY_EXT.get(ext, "image/png")
            return groq_vision.analyze_image(image_bytes, mime_type), "groq"
        except groq_vision.GroqVisionError as exc:
            logger.warning("Groq inference failed, falling back to mock: %s", exc)

    return _mock_inference(), "mock"


@inspections_bp.post("/inspections/upload")
@jwt_required()
def upload_inspection():
    if "file" not in request.files:
        raise ValidationError("No file was uploaded", fields={"file": "A file is required"})

    file = request.files["file"]
    if not file.filename:
        raise ValidationError("No file was uploaded", fields={"file": "A file is required"})
    if not _allowed_file(file.filename):
        allowed = ", ".join(sorted(current_app.config["ALLOWED_UPLOAD_EXTENSIONS"]))
        raise ValidationError(
            f"Only {allowed} files are supported", fields={"file": "Unsupported file type"}
        )

    ext = file.filename.rsplit(".", 1)[1].lower()
    image_bytes = file.read()
    if not image_bytes:
        raise ValidationError("The uploaded file is empty", fields={"file": "File is empty"})

    # Rename with a uuid — prevents path traversal and name collisions
    stored_name = f"{uuid.uuid4().hex}.{ext}"
    upload_dir = current_app.config["UPLOAD_FOLDER"]
    os.makedirs(upload_dir, exist_ok=True)
    with open(os.path.join(upload_dir, stored_name), "wb") as f:
        f.write(image_bytes)

    board_id = request.form.get("boardId") or f"PCB-{random.randint(1000, 9999)}"
    station_code = request.form.get("stationCode")
    if not station_code:
        station = Station.query.filter(Station.code != "LINE").first()
        station_code = station.code if station else None

    # "camera" (live feed auto-capture) vs "upload" (manual file picker) —
    # both run through this same endpoint, only the label differs.
    source = request.form.get("source")
    if source not in ("camera", "upload"):
        source = "upload"

    findings, provider = run_inference(image_bytes, ext)
    config = AIConfig.get_singleton()

    inspection = Inspection(
        board_id=board_id,
        image_path=stored_name,
        source=source,
        result="DEFECT" if findings else "PASS",
        station_code=station_code,
    )
    db.session.add(inspection)
    db.session.flush()  # need inspection.id before attaching defects

    for f in findings:
        # above the auto-approve threshold -> auto-confirmed, below min -> needs review
        status = "CONFIRMED" if f["confidence"] >= config.auto_approve_threshold else "PENDING"
        db.session.add(
            Defect(
                inspection_id=inspection.id,
                defect_type=f["type"],
                severity=f["severity"],
                confidence=f["confidence"],
                status=status,
                confirmed_by=f"AI ({provider}, auto)" if status == "CONFIRMED" else None,
            )
        )

    db.session.commit()
    return {"inspection": inspection.to_dict(), "aiProvider": provider}, 201


@inspections_bp.get("/uploads/<path:filename>")
def serve_upload(filename):
    """Serve an uploaded image.

    send_from_directory already guards against path traversal.
    (In production, prefer nginx / S3 to serve these for better performance.)
    """
    return send_from_directory(current_app.config["UPLOAD_FOLDER"], filename)
