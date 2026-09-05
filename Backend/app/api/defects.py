"""Defect Log API — search, filter, review, and export defects."""
import csv
import io

from flask import Blueprint, Response, request
from flask_jwt_extended import get_jwt_identity, jwt_required
from sqlalchemy import or_

from app.errors import NotFoundError, ValidationError
from app.extensions import db
from app.models.defect import DEFECT_TYPES, REVIEW_STATUSES, SEVERITIES, Defect
from app.models.inspection import Inspection, utcnow
from app.models.user import User
from app.utils.validators import get_str, parse_int, require_json

defects_bp = Blueprint("defects", __name__, url_prefix="/defects")


def _apply_filters(query):
    """Read the query string and chain the matching filters onto the SQLAlchemy query.

    Supports ?q=&type=&status=&severity= — ALL or empty means "don't filter".
    """
    q = (request.args.get("q") or "").strip()
    if q:
        like = f"%{q}%"
        query = query.join(Inspection).filter(
            or_(
                Inspection.board_id.ilike(like),
                Defect.defect_type.ilike(like),
                Defect.confirmed_by.ilike(like),
            )
        )

    for param, column, allowed in (
        ("type", Defect.defect_type, DEFECT_TYPES),
        ("status", Defect.status, REVIEW_STATUSES),
        ("severity", Defect.severity, SEVERITIES),
    ):
        value = (request.args.get(param) or "").strip().upper()
        if value and value != "ALL":
            if value not in allowed:
                raise ValidationError(
                    f"Invalid {param} value", fields={param: f"Must be one of {', '.join(allowed)}"}
                )
            query = query.filter(column == value)

    return query


@defects_bp.get("")
@jwt_required()
def list_defects():
    page = parse_int(request.args.get("page"), 1, minimum=1)
    per_page = parse_int(request.args.get("perPage"), 25, minimum=1, maximum=200)

    query = _apply_filters(Defect.query).order_by(Defect.created_at.desc())
    pagination = query.paginate(page=page, per_page=per_page, error_out=False)

    return {
        "items": [d.to_dict() for d in pagination.items],
        "page": pagination.page,
        "perPage": pagination.per_page,
        "total": pagination.total,
        "totalPages": pagination.pages,
    }


@defects_bp.get("/summary")
@jwt_required()
def summary():
    """The 4 summary boxes at the top of the Defect Log page."""
    base = Defect.query
    return {
        "total": base.count(),
        "critical": base.filter(Defect.severity == "CRITICAL").count(),
        "pending": base.filter(Defect.status == "PENDING").count(),
        "confirmed": base.filter(Defect.status == "CONFIRMED").count(),
        "rejected": base.filter(Defect.status == "REJECTED").count(),
    }


@defects_bp.patch("/<int:defect_id>/review")
@jwt_required()
def review_defect(defect_id):
    """Review a defect — change its status to CONFIRMED / REJECTED / PENDING."""
    defect = db.session.get(Defect, defect_id)
    if defect is None:
        raise NotFoundError("Defect not found")

    data = require_json(request)
    status = get_str(data, "status").upper()
    if status not in REVIEW_STATUSES:
        raise ValidationError(
            "Invalid status",
            fields={"status": f"Must be one of {', '.join(REVIEW_STATUSES)}"},
        )

    reviewer = db.session.get(User, int(get_jwt_identity()))

    defect.status = status
    defect.confirmed_by = reviewer.display_name or reviewer.username if reviewer else None
    defect.reviewed_at = utcnow()

    # If no defect on this inspection is still confirmed, mark the inspection PASS again
    inspection = defect.inspection
    still_defective = any(d.status != "REJECTED" for d in inspection.defects)
    inspection.result = "DEFECT" if still_defective else "PASS"

    db.session.commit()
    return {"defect": defect.to_dict()}


@defects_bp.get("/export.csv")
@jwt_required()
def export_csv():
    """Download the currently filtered results as CSV (the EXPORT CSV button on the page)."""
    query = _apply_filters(Defect.query).order_by(Defect.created_at.desc())

    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(
        [
            "id",
            "timestamp",
            "board_id",
            "defect_type",
            "severity",
            "confidence",
            "status",
            "confirmed_by",
            "station",
        ]
    )
    for d in query.all():
        writer.writerow(
            [
                d.id,
                d.created_at.isoformat() if d.created_at else "",
                d.inspection.board_id if d.inspection else "",
                d.defect_type,
                d.severity,
                f"{d.confidence:.1f}",
                d.status,
                d.confirmed_by or "",
                d.inspection.station_code if d.inspection else "",
            ]
        )

    # Leading BOM so Excel opens the UTF-8 file with correct encoding
    csv_data = "﻿" + buffer.getvalue()
    return Response(
        csv_data,
        mimetype="text/csv; charset=utf-8",
        headers={"Content-Disposition": "attachment; filename=defects.csv"},
    )
