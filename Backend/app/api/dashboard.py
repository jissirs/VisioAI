"""Dashboard API — aggregates all of the home page's stats.

Every number is computed live from the inspections/defects tables — nothing
is hardcoded.
"""
from datetime import timedelta

from flask import Blueprint
from flask_jwt_extended import jwt_required
from sqlalchemy import case, func

from app.extensions import db
from app.models.defect import DEFECT_TYPES, Defect
from app.models.inspection import Inspection, utcnow

dashboard_bp = Blueprint("dashboard", __name__)

# Convert SCRATCH -> Scratch to match the label shown on the web page
_TYPE_LABEL = {t: t.replace("_", " ").title() for t in DEFECT_TYPES}


def _severity_breakdown():
    rows = (
        db.session.query(Defect.severity, func.count(Defect.id))
        .group_by(Defect.severity)
        .all()
    )
    counts = {s.lower(): c for s, c in rows}
    return {
        "critical": counts.get("critical", 0),
        "high": counts.get("high", 0),
        "medium": counts.get("medium", 0),
        "low": counts.get("low", 0),
    }


def _type_frequency():
    rows = (
        db.session.query(Defect.defect_type, func.count(Defect.id))
        .group_by(Defect.defect_type)
        .all()
    )
    counts = {t: c for t, c in rows}
    # Always return every type (unseen types = 0) so the chart's axis stays stable
    return {_TYPE_LABEL[t]: counts.get(t, 0) for t in DEFECT_TYPES}


def _yield_history(days=12):
    """Daily yield rate for the last N days — used to draw the trend chart.

    func.date() works on both SQLite and PostgreSQL/MySQL, so no dialect-specific SQL is needed.
    """
    since = utcnow() - timedelta(days=days)
    day = func.date(Inspection.inspected_at)

    rows = (
        db.session.query(
            day.label("day"),
            func.count(Inspection.id).label("total"),
            func.sum(
                case((Inspection.result == "DEFECT", 1), else_=0)
            ).label("defective"),
        )
        .filter(Inspection.inspected_at >= since)
        .group_by(day)
        .order_by(day)
        .all()
    )

    history = []
    for row in rows:
        # MySQL returns SUM(CASE...) as decimal.Decimal, not int/float like
        # SQLite does — cast explicitly so later arithmetic never mixes types.
        total = int(row.total or 0)
        defective = int(row.defective or 0)
        if total == 0:
            continue
        history.append(round((total - defective) / total * 100, 2))
    return history


@dashboard_bp.get("/dashboard")
@jwt_required()
def get_dashboard():
    total_inspected = db.session.query(func.count(Inspection.id)).scalar() or 0
    defective_items = (
        db.session.query(func.count(Inspection.id))
        .filter(Inspection.result == "DEFECT")
        .scalar()
        or 0
    )
    defects_found = db.session.query(func.count(Defect.id)).scalar() or 0

    defect_rate = (defective_items / total_inspected * 100) if total_inspected else 0.0
    yield_rate = 100 - defect_rate if total_inspected else 0.0

    severity = _severity_breakdown()
    history = _yield_history()

    # Compare the latest day's yield against the previous day
    yield_trend = None
    if len(history) >= 2:
        delta = history[-1] - history[-2]
        yield_trend = f"{delta:+.1f}% vs previous period"

    live_items = (
        Defect.query.order_by(Defect.created_at.desc()).limit(8).all()
    )

    return {
        "totalInspected": f"{total_inspected:,}",
        "defectsFound": f"{defects_found:,}",
        "defectRate": f"{defect_rate:.2f}%",
        "yieldRate": f"{yield_rate:.1f}%",
        "yieldTrend": yield_trend,
        "criticalAlerts": severity["critical"],
        "criticalBreakdown": {"high": severity["high"], "med": severity["medium"]},
        "liveDetections": len(live_items),
        "liveItems": [
            {
                "id": f"#{d.id}",
                "type": _TYPE_LABEL.get(d.defect_type, d.defect_type),
                "severity": d.severity.capitalize(),
                "conf": round(d.confidence, 1),
                "area": d.to_dict(include_inspection=False)["area"] or "-",
                "coord": d.to_dict(include_inspection=False)["coord"] or "-",
            }
            for d in live_items
        ],
        "severityBreakdown": severity,
        "defectTypeFrequency": _type_frequency(),
        "yieldHistory": history,
    }
