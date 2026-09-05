"""Defect = a single defect found during one Inspection."""
from datetime import datetime, timezone

from app.extensions import db


def utcnow():
    return datetime.now(timezone.utc)


DEFECT_TYPES = (
    "SCRATCH",
    "CRACK",
    "DENT",
    "VOID",
    "DELAMINATION",
    "CONTAMINATION",
    "EDGE_CHIP",
)
SEVERITIES = ("LOW", "MEDIUM", "HIGH", "CRITICAL")
REVIEW_STATUSES = ("PENDING", "CONFIRMED", "REJECTED")


class Defect(db.Model):
    __tablename__ = "defects"

    id = db.Column(db.Integer, primary_key=True)
    inspection_id = db.Column(
        db.Integer, db.ForeignKey("inspections.id", ondelete="CASCADE"), nullable=False
    )

    defect_type = db.Column(db.String(32), nullable=False, index=True)
    severity = db.Column(db.String(16), nullable=False, index=True)
    confidence = db.Column(db.Float, nullable=False)  # 0–100

    status = db.Column(
        db.String(16), default="PENDING", nullable=False, index=True
    )  # PENDING | CONFIRMED | REJECTED
    confirmed_by = db.Column(db.String(120), nullable=True)
    reviewed_at = db.Column(db.DateTime(timezone=True), nullable=True)

    # Position/size of the bounding box on the image
    area_w = db.Column(db.Integer, nullable=True)
    area_h = db.Column(db.Integer, nullable=True)
    coord_x = db.Column(db.Integer, nullable=True)
    coord_y = db.Column(db.Integer, nullable=True)

    created_at = db.Column(
        db.DateTime(timezone=True), default=utcnow, nullable=False, index=True
    )

    inspection = db.relationship("Inspection", back_populates="defects")

    def to_dict(self, include_inspection=True):
        data = {
            "id": self.id,
            "type": self.defect_type,
            "severity": self.severity,
            "confidence": round(self.confidence, 1),
            "status": self.status,
            "confirmedBy": self.confirmed_by,
            "reviewedAt": self.reviewed_at.isoformat() if self.reviewed_at else None,
            "area": f"{self.area_w}×{self.area_h}"
            if self.area_w and self.area_h
            else None,
            "coord": f"({self.coord_x}, {self.coord_y})"
            if self.coord_x is not None and self.coord_y is not None
            else None,
            "createdAt": self.created_at.isoformat() if self.created_at else None,
        }
        if include_inspection and self.inspection:
            data["boardId"] = self.inspection.board_id
            data["imageUrl"] = (
                f"/api/uploads/{self.inspection.image_path}"
                if self.inspection.image_path
                else None
            )
            data["stationCode"] = self.inspection.station_code
        return data
