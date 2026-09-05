"""AI model config and the human-feedback queue (AI Control page)."""
from datetime import datetime, timezone

from app.extensions import db


def utcnow():
    return datetime.now(timezone.utc)


class AIConfig(db.Model):
    """This table has exactly one row (singleton) holding the active model's settings."""

    __tablename__ = "ai_config"

    id = db.Column(db.Integer, primary_key=True)
    model_version = db.Column(db.String(32), default="v2.4.1", nullable=False)
    last_retrained_at = db.Column(db.DateTime(timezone=True), nullable=True)
    training_samples = db.Column(db.Integer, default=0, nullable=False)

    min_confidence = db.Column(db.Integer, default=72, nullable=False)
    auto_approve_threshold = db.Column(db.Integer, default=88, nullable=False)

    collect_labels = db.Column(db.Boolean, default=True, nullable=False)
    auto_save_high_confidence = db.Column(db.Boolean, default=True, nullable=False)
    notify_on_drift = db.Column(db.Boolean, default=False, nullable=False)
    weighted_sampling = db.Column(db.Boolean, default=True, nullable=False)

    @classmethod
    def get_singleton(cls):
        """Return the single row, creating it with defaults if it doesn't exist yet."""
        config = cls.query.first()
        if config is None:
            config = cls()
            db.session.add(config)
            db.session.commit()
        return config

    def to_dict(self):
        return {
            "modelVersion": self.model_version,
            "lastRetrainedAt": self.last_retrained_at.isoformat()
            if self.last_retrained_at
            else None,
            "trainingSamples": self.training_samples,
            "minConfidence": self.min_confidence,
            "autoApproveThreshold": self.auto_approve_threshold,
            "collectLabels": self.collect_labels,
            "autoSaveHighConfidence": self.auto_save_high_confidence,
            "notifyOnDrift": self.notify_on_drift,
            "weightedSampling": self.weighted_sampling,
        }


class AIFeedback(db.Model):
    """Records a case where a human corrected the AI's prediction — used as retrain data."""

    __tablename__ = "ai_feedback"

    id = db.Column(db.Integer, primary_key=True)
    defect_id = db.Column(
        db.Integer, db.ForeignKey("defects.id", ondelete="SET NULL"), nullable=True
    )
    board_id = db.Column(db.String(64), nullable=False)
    image_path = db.Column(db.String(255), nullable=True)

    ai_prediction = db.Column(db.String(32), nullable=False)
    human_correction = db.Column(db.String(32), nullable=False)
    corrected_by = db.Column(db.String(120), nullable=True)
    confidence = db.Column(db.Float, default=0.0, nullable=False)

    # QUEUE = waiting for the next retrain, SAVED = already added to the training set
    training_status = db.Column(db.String(16), default="QUEUE", nullable=False, index=True)
    created_at = db.Column(db.DateTime(timezone=True), default=utcnow, nullable=False)

    def to_dict(self):
        return {
            "id": self.id,
            "defectId": self.defect_id,
            "boardId": self.board_id,
            "imageUrl": f"/api/uploads/{self.image_path}" if self.image_path else None,
            "aiPrediction": self.ai_prediction,
            "humanCorrection": self.human_correction,
            "correctedBy": self.corrected_by,
            "confidence": round(self.confidence, 1),
            "trainingStatus": self.training_status,
            "createdAt": self.created_at.isoformat() if self.created_at else None,
        }
