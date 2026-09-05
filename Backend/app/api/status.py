"""Status & Control API — a near-real-time overview of the production line."""
from flask import Blueprint, request
from flask_jwt_extended import jwt_required
from sqlalchemy import func

from app.errors import ValidationError
from app.extensions import db
from app.models.defect import Defect
from app.models.inspection import Inspection, utcnow
from app.models.station import Station
from app.models.telemetry import LineTelemetry
from app.utils.validators import get_str, require_json

# There is no physical conveyor, PLC, or line-speed sensor wired into this
# system today — only a webcam feeding /inspections/upload. Two fallbacks:
#   1. If a real device has POSTed to /status/telemetry recently, use that.
#   2. Otherwise, if an inspection landed in the last ACTIVITY_WINDOW
#      seconds, that's the only real signal we have that something is
#      happening — anything older than that is honestly "no sensor".
ACTIVITY_WINDOW_SECONDS = 60
TELEMETRY_STALE_SECONDS = 30

status_bp = Blueprint("status", __name__, url_prefix="/status")


def _naive_utcnow():
    # MySQL's DATETIME has no timezone, so SQLAlchemy hands back naive
    # datetimes for columns declared timezone=True — strip tzinfo here too
    # so subtracting from a stored timestamp never raises.
    return utcnow().replace(tzinfo=None)


def _compute_station_statuses():
    """Derive each station's traffic-light status from its own real defect
    rate — the `stations.status` column is just a seed default and is never
    updated by anything, so reading it directly would show a static label
    that has nothing to do with what the line actually inspected.

    REJECT: any unresolved CRITICAL defect, or >=50% of recent inspections
            came back defective.
    HOLD:   >=20% defective, or any defect still PENDING review.
    NORMAL: everything else (including stations with no inspections yet).
    """
    totals = dict(
        db.session.query(Inspection.station_code, func.count(Inspection.id))
        .group_by(Inspection.station_code)
        .all()
    )
    defective = dict(
        db.session.query(Inspection.station_code, func.count(Inspection.id))
        .filter(Inspection.result == "DEFECT")
        .group_by(Inspection.station_code)
        .all()
    )
    pending_critical = {
        row[0]
        for row in db.session.query(Inspection.station_code)
        .join(Defect, Defect.inspection_id == Inspection.id)
        .filter(Defect.severity == "CRITICAL", Defect.status == "PENDING")
        .distinct()
        .all()
    }
    pending_any = {
        row[0]
        for row in db.session.query(Inspection.station_code)
        .join(Defect, Defect.inspection_id == Inspection.id)
        .filter(Defect.status == "PENDING")
        .distinct()
        .all()
    }

    def status_for(code):
        total = totals.get(code, 0)
        if total == 0:
            return "NORMAL"
        rate = defective.get(code, 0) / total
        if code in pending_critical or rate >= 0.5:
            return "REJECT"
        if code in pending_any or rate >= 0.2:
            return "HOLD"
        return "NORMAL"

    def subtitle_for(code):
        total = totals.get(code, 0)
        if total == 0:
            return "No inspections yet"
        defect_count = defective.get(code, 0)
        rate = round(defect_count / total * 100, 1)
        return f"{defect_count}/{total} defective ({rate}%)"

    return status_for, subtitle_for


def _root_causes(limit=6):
    """Rank stations by defect count — powers the Root Cause Analysis panel."""
    rows = (
        db.session.query(
            Inspection.station_code, func.count(Defect.id).label("defect_count")
        )
        .join(Defect, Defect.inspection_id == Inspection.id)
        .filter(Inspection.station_code.isnot(None))
        .group_by(Inspection.station_code)
        .order_by(func.count(Defect.id).desc())
        .limit(limit)
        .all()
    )

    stations = {s.code: s for s in Station.query.all()}
    total = sum(r.defect_count for r in rows) or 1

    causes = []
    for index, row in enumerate(rows):
        station = stations.get(row.station_code)
        # Rank by position so the page can pick a color per severity level
        level = "critical" if index == 0 else "high" if index == 1 else "medium" if index == 2 else "low"
        causes.append(
            {
                "stationCode": row.station_code,
                "name": station.name if station else row.station_code,
                "defectCount": row.defect_count,
                "share": round(row.defect_count / total * 100, 1),
                "level": level,
            }
        )
    return causes


@status_bp.get("")
@jwt_required()
def get_status():
    total_inspected = db.session.query(func.count(Inspection.id)).scalar() or 0
    defective = (
        db.session.query(func.count(Inspection.id))
        .filter(Inspection.result == "DEFECT")
        .scalar()
        or 0
    )

    last_inspection = (
        Inspection.query.order_by(Inspection.inspected_at.desc()).first()
    )
    causes = _root_causes()

    # Build the recommendation from the top offending station instead of hardcoding it
    recommendation = None
    if causes:
        top = causes[0]
        # MySQL can return AVG() as decimal.Decimal, which the JSON encoder
        # can't serialize — cast to float explicitly.
        avg_conf = float(
            db.session.query(func.avg(Defect.confidence))
            .join(Inspection, Defect.inspection_id == Inspection.id)
            .filter(Inspection.station_code == top["stationCode"])
            .scalar()
            or 0
        )
        recommendation = {
            "priority": "HIGH" if top["share"] >= 30 else "MEDIUM",
            "summary": (
                f"Defects are concentrated at {top['name']}, "
                f"accounting for {top['share']}% of the total"
            ),
            "modelConfidence": round(avg_conf, 1),
            "action": f"Inspect and recalibrate the equipment at station {top['stationCode']}",
            "component": top["name"],
            "station": top["stationCode"],
        }

    status_for, subtitle_for = _compute_station_statuses()
    stations = []
    for s in Station.query.filter(Station.code != "LINE").all():
        d = s.to_dict()
        d["status"] = status_for(s.code)
        d["subtitle"] = subtitle_for(s.code)
        stations.append(d)

    # Prefer a real telemetry reading if one has come in recently — this is
    # the plug for a future PLC/conveyor connection (see POST /telemetry
    # below). Nothing pushes to it today, so this is normally None.
    telemetry = LineTelemetry.latest()
    telemetry_fresh = bool(
        telemetry
        and (_naive_utcnow() - telemetry.reported_at.replace(tzinfo=None)).total_seconds()
        <= TELEMETRY_STALE_SECONDS
    )

    if telemetry_fresh:
        diagnostics = {
            "conveyorStatus": telemetry.conveyor_status or "UNKNOWN",
            "lineSpeed": f"{telemetry.line_speed} m/min" if telemetry.line_speed is not None else None,
            "productionMode": telemetry.production_mode,
            "sensorConnected": True,
        }
    else:
        # No real sensor reporting — the closest honest proxy is "did an
        # inspection actually happen recently", not a made-up line speed.
        is_active = bool(
            last_inspection
            and (_naive_utcnow() - last_inspection.inspected_at).total_seconds()
            <= ACTIVITY_WINDOW_SECONDS
        )
        diagnostics = {
            "conveyorStatus": "RUNNING" if is_active else "IDLE",
            "lineSpeed": None,
            "productionMode": None,
            "sensorConnected": False,
        }

    diagnostics["lastDecision"] = (
        last_inspection.inspected_at.strftime("%H:%M:%S") if last_inspection else "-"
    )

    return {
        "stations": stations,
        "diagnostics": diagnostics,
        "summary": {
            "totalInspected": total_inspected,
            "defectiveItems": defective,
            "totalPassed": total_inspected - defective,
        },
        "recommendation": recommendation,
        "rootCauses": causes,
    }


@status_bp.post("/telemetry")
@jwt_required()
def post_telemetry():
    """The plug for a real conveyor/PLC connection.

    Nothing in this codebase calls this today. When real line hardware
    exists — a PLC, an encoder on the conveyor motor, an OPC-UA gateway,
    a small script reading a sensor — point it at this endpoint and
    GET /status starts reporting real lineSpeed/conveyorStatus/
    productionMode automatically instead of "No sensor connected".

    Body: { "lineSpeed": <number|null>, "conveyorStatus": <string>,
            "productionMode": <string>, "source": <string> }
    All fields optional — send whatever the device actually knows.
    """
    data = require_json(request)

    line_speed = data.get("lineSpeed")
    if line_speed is not None:
        try:
            line_speed = float(line_speed)
        except (TypeError, ValueError):
            raise ValidationError(
                "lineSpeed must be a number", fields={"lineSpeed": "Must be a number"}
            )

    telemetry = LineTelemetry(
        line_speed=line_speed,
        conveyor_status=get_str(data, "conveyorStatus", required=False) or None,
        production_mode=get_str(data, "productionMode", required=False) or None,
        source=get_str(data, "source", required=False) or None,
    )
    db.session.add(telemetry)
    db.session.commit()
    return {"telemetry": telemetry.to_dict()}, 201
