"""Import every model here so Flask-Migrate can see all of them."""
from app.models.ai import AIConfig, AIFeedback
from app.models.defect import Defect
from app.models.inspection import Inspection
from app.models.station import Station
from app.models.telemetry import LineTelemetry
from app.models.user import PasswordResetToken, User

__all__ = [
    "User",
    "PasswordResetToken",
    "Inspection",
    "Defect",
    "Station",
    "AIConfig",
    "AIFeedback",
    "LineTelemetry",
]
