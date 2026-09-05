"""LineTelemetry = the plug for a real conveyor/PLC connection.

Nothing in this codebase pushes to this table yet — there is no physical
line wired up. It exists so that when real hardware IS connected (a PLC,
an encoder on the conveyor motor, an OPC-UA gateway, whatever), the only
integration work needed is: have that hardware POST readings to
POST /api/status/telemetry. GET /api/status already reads the latest row
here and reports it as real; until a reading arrives, the Status page is
honest about there being no sensor instead of showing a made-up number.
"""
from app.extensions import db
from app.models.inspection import utcnow


class LineTelemetry(db.Model):
    __tablename__ = "line_telemetry"

    id = db.Column(db.Integer, primary_key=True)
    line_speed = db.Column(db.Float, nullable=True)  # m/min
    conveyor_status = db.Column(db.String(32), nullable=True)  # RUNNING | STOPPED | FAULT | ...
    production_mode = db.Column(db.String(32), nullable=True)  # e.g. AUTO-OC, MANUAL
    source = db.Column(db.String(64), nullable=True)  # free-text: which gateway/device reported this
    reported_at = db.Column(db.DateTime(timezone=True), default=utcnow, nullable=False, index=True)

    @classmethod
    def latest(cls):
        return cls.query.order_by(cls.reported_at.desc()).first()

    def to_dict(self):
        return {
            "lineSpeed": self.line_speed,
            "conveyorStatus": self.conveyor_status,
            "productionMode": self.production_mode,
            "source": self.source,
            "reportedAt": self.reported_at.isoformat() if self.reported_at else None,
        }
