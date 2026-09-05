"""Inspection = one inspection pass (1 frame / 1 board).

This is the main table every Dashboard statistic is computed from.
"""
from datetime import datetime, timezone

from app.extensions import db


def utcnow():
    return datetime.now(timezone.utc)


class Inspection(db.Model):
    __tablename__ = "inspections"

    id = db.Column(db.Integer, primary_key=True)
    board_id = db.Column(db.String(64), nullable=False, index=True)
    image_path = db.Column(db.String(255), nullable=True)
    source = db.Column(db.String(32), default="camera", nullable=False)  # camera | upload
    # PASS = no defects found, DEFECT = at least 1 defect found
    result = db.Column(db.String(16), default="PASS", nullable=False, index=True)
    station_code = db.Column(db.String(32), nullable=True, index=True)
    inspected_at = db.Column(
        db.DateTime(timezone=True), default=utcnow, nullable=False, index=True
    )

    defects = db.relationship(
        "Defect",
        back_populates="inspection",
        cascade="all, delete-orphan",
        lazy="selectin",
    )

    def to_dict(self, include_defects=True):
        data = {
            "id": self.id,
            "boardId": self.board_id,
            "imageUrl": f"/api/uploads/{self.image_path}" if self.image_path else None,
            "source": self.source,
            "result": self.result,
            "stationCode": self.station_code,
            "inspectedAt": self.inspected_at.isoformat() if self.inspected_at else None,
        }
        if include_defects:
            data["defects"] = [d.to_dict(include_inspection=False) for d in self.defects]
        return data
