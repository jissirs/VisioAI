"""Station = one station on the production line, used on the Status & Control page."""
from app.extensions import db

STATION_STATUSES = ("NORMAL", "ACTIVE", "HOLD", "REJECT", "OFFLINE")


class Station(db.Model):
    __tablename__ = "stations"

    id = db.Column(db.Integer, primary_key=True)
    code = db.Column(db.String(32), unique=True, nullable=False, index=True)
    name = db.Column(db.String(120), nullable=False)
    status = db.Column(db.String(16), default="NORMAL", nullable=False)
    subtitle = db.Column(db.String(255), nullable=True)

    # Production-line diagnostic figures
    line_speed = db.Column(db.Float, default=0.0, nullable=False)  # m/min
    conveyor_status = db.Column(db.String(32), default="RUNNING", nullable=False)
    production_mode = db.Column(db.String(32), default="AUTO-OC", nullable=False)

    def to_dict(self):
        return {
            "id": self.id,
            "code": self.code,
            "name": self.name,
            "status": self.status,
            "subtitle": self.subtitle,
            "lineSpeed": self.line_speed,
            "conveyorStatus": self.conveyor_status,
            "productionMode": self.production_mode,
        }
