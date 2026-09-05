"""AI Control API — model config, the human-feedback queue, and correction stats."""
from flask import Blueprint, request
from flask_jwt_extended import get_jwt_identity, jwt_required
from sqlalchemy import func

from app.errors import NotFoundError, ValidationError
from app.extensions import db
from app.models.ai import AIConfig, AIFeedback
from app.models.defect import DEFECT_TYPES, Defect
from app.models.inspection import utcnow
from app.models.user import User
from app.utils.validators import get_str, parse_int, require_json

ai_bp = Blueprint("ai", __name__, url_prefix="/ai")

# Fields editable via PUT /ai/config -> (column name, type)
_EDITABLE = {
    "minConfidence": ("min_confidence", int),
    "autoApproveThreshold": ("auto_approve_threshold", int),
    "collectLabels": ("collect_labels", bool),
    "autoSaveHighConfidence": ("auto_save_high_confidence", bool),
    "notifyOnDrift": ("notify_on_drift", bool),
    "weightedSampling": ("weighted_sampling", bool),
}


@ai_bp.get("/config")
@jwt_required()
def get_config():
    config = AIConfig.get_singleton()
    queue_count = AIFeedback.query.filter_by(training_status="QUEUE").count()
    corrections = AIFeedback.query.count()
    total_defects = Defect.query.count() or 1

    # Approximate accuracy = the share of defects humans did not correct
    accuracy = (1 - corrections / total_defects) * 100 if total_defects else 0

    return {
        "config": config.to_dict(),
        "metrics": {
            "modelAccuracy": f"{max(0, accuracy):.1f}%",
            "aiCorrections": corrections,
            "trainingQueue": queue_count,
            "correctionRate": f"{corrections / total_defects * 100:.0f}%",
        },
    }


@ai_bp.put("/config")
@jwt_required()
def update_config():
    data = require_json(request)
    config = AIConfig.get_singleton()

    for key, (column, kind) in _EDITABLE.items():
        if key not in data:
            continue
        value = data[key]
        if kind is bool:
            if not isinstance(value, bool):
                raise ValidationError(
                    f"Field {key} must be true/false", fields={key: "Must be a boolean"}
                )
        else:
            value = parse_int(value)
            if value is None or not 0 <= value <= 100:
                raise ValidationError(
                    f"Field {key} must be a number from 0-100", fields={key: "Must be between 0-100"}
                )
        setattr(config, column, value)

    if config.min_confidence > config.auto_approve_threshold:
        raise ValidationError(
            "MIN CONFIDENCE cannot exceed AUTO-APPROVE THRESHOLD",
            fields={"minConfidence": "Must be less than or equal to auto-approve"},
        )

    db.session.commit()
    return {"config": config.to_dict()}


@ai_bp.get("/feedback")
@jwt_required()
def list_feedback():
    status = (request.args.get("status") or "").strip().upper()
    query = AIFeedback.query
    if status in ("QUEUE", "SAVED"):
        query = query.filter_by(training_status=status)

    items = query.order_by(AIFeedback.created_at.desc()).limit(100).all()
    return {"items": [f.to_dict() for f in items]}


@ai_bp.post("/feedback")
@jwt_required()
def create_feedback():
    """Record that a human corrected the AI's predicted defect type."""
    data = require_json(request)
    defect_id = parse_int(data.get("defectId"))

    defect = db.session.get(Defect, defect_id) if defect_id else None
    if defect_id and defect is None:
        raise NotFoundError("Defect not found")

    correction = get_str(data, "humanCorrection").upper()
    if correction not in DEFECT_TYPES:
        raise ValidationError(
            "Invalid defect type",
            fields={"humanCorrection": f"Must be one of {', '.join(DEFECT_TYPES)}"},
        )

    user = db.session.get(User, int(get_jwt_identity()))
    config = AIConfig.get_singleton()

    feedback = AIFeedback(
        defect_id=defect.id if defect else None,
        board_id=defect.inspection.board_id if defect else get_str(data, "boardId"),
        image_path=defect.inspection.image_path if defect else None,
        ai_prediction=defect.defect_type if defect else get_str(data, "aiPrediction").upper(),
        human_correction=correction,
        corrected_by=(user.display_name or user.username) if user else None,
        confidence=defect.confidence if defect else 0.0,
    )
    # If auto-save is on and the AI was already confident, save straight to the training set
    if config.auto_save_high_confidence and feedback.confidence >= config.auto_approve_threshold:
        feedback.training_status = "SAVED"

    db.session.add(feedback)
    db.session.commit()
    return {"feedback": feedback.to_dict()}, 201


@ai_bp.post("/retrain")
@jwt_required()
def trigger_retrain():
    """Simulate a retrain — move all queued feedback to SAVED and bump the version.

    A real system should push this onto a task queue (Celery/RQ) instead of
    doing it inline in the request.
    """
    queued = AIFeedback.query.filter_by(training_status="QUEUE").all()
    if not queued:
        raise ValidationError("There are no queued samples to retrain with")

    config = AIConfig.get_singleton()
    for item in queued:
        item.training_status = "SAVED"

    major, minor, patch = (config.model_version.lstrip("v").split(".") + ["0", "0"])[:3]
    config.model_version = f"v{major}.{minor}.{int(patch) + 1}"
    config.training_samples += len(queued)
    config.last_retrained_at = utcnow()

    db.session.commit()
    return {
        "message": f"Started retraining with {len(queued)} sample(s)",
        "config": config.to_dict(),
    }


@ai_bp.get("/distribution")
@jwt_required()
def distribution():
    """Compare AI-predicted vs human-corrected counts, broken down by defect type."""
    ai_rows = dict(
        db.session.query(AIFeedback.ai_prediction, func.count(AIFeedback.id))
        .group_by(AIFeedback.ai_prediction)
        .all()
    )
    human_rows = dict(
        db.session.query(AIFeedback.human_correction, func.count(AIFeedback.id))
        .group_by(AIFeedback.human_correction)
        .all()
    )
    defect_rows = dict(
        db.session.query(Defect.defect_type, func.count(Defect.id))
        .group_by(Defect.defect_type)
        .all()
    )

    types = sorted(
        set(ai_rows) | set(human_rows) | set(defect_rows),
        key=lambda t: defect_rows.get(t, 0),
        reverse=True,
    )

    return {
        "frequency": [
            {"type": t, "count": defect_rows.get(t, 0)} for t in types
        ],
        "delta": [
            {
                "type": t,
                "ai": ai_rows.get(t, 0),
                "human": human_rows.get(t, 0),
                # positive = humans added labels, negative = the AI over-detected
                "delta": human_rows.get(t, 0) - ai_rows.get(t, 0),
            }
            for t in types
        ],
    }
