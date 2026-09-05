"""Registers every blueprint under the /api prefix."""
from flask import Blueprint

from app.api.ai import ai_bp
from app.api.auth import auth_bp
from app.api.dashboard import dashboard_bp
from app.api.defects import defects_bp
from app.api.inspections import inspections_bp
from app.api.status import status_bp

api_bp = Blueprint("api", __name__, url_prefix="/api")

api_bp.register_blueprint(auth_bp)
api_bp.register_blueprint(dashboard_bp)
api_bp.register_blueprint(defects_bp)
api_bp.register_blueprint(status_bp)
api_bp.register_blueprint(ai_bp)
api_bp.register_blueprint(inspections_bp)


@api_bp.get("/health")
def health():
    """Lightweight endpoint to check the backend is alive (works as a Docker healthcheck too)."""
    return {"status": "ok"}
