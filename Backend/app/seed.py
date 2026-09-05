"""Sample data for development.

Run with:  flask seed-db --reset
"""
import random
from datetime import timedelta

from app.extensions import db
from app.models.ai import AIConfig, AIFeedback
from app.models.defect import DEFECT_TYPES, Defect
from app.models.inspection import Inspection, utcnow
from app.models.station import Station
from app.models.user import PasswordResetToken, User

STATIONS = [
    ("B-07", "Coating Head #3", "NORMAL", "Each item looks normal — no defects"),
    ("D-02", "Press Module B", "ACTIVE", "Normal activity"),
    ("C-04", "Roller Station C-04", "HOLD", "Awaiting review"),
    ("A-02", "Pump System", "REJECT", "Item rejected"),
    ("E-05", "Bonding Unit", "NORMAL", "Running normally"),
    ("A-01", "Filtration System", "NORMAL", "Running normally"),
]

OPERATORS = ["P. Wanida", "B. Prasert", "S. Narong", "C. Malee"]


def _reset_tables():
    """Delete in foreign-key order so constraints don't break."""
    for model in (AIFeedback, Defect, Inspection, Station, PasswordResetToken, User, AIConfig):
        db.session.query(model).delete()
    db.session.commit()


def seed(reset: bool = False):
    random.seed(42)  # deterministic output — makes this easy to test against
    summary = []

    if reset:
        _reset_tables()
        summary.append("Deleted all existing data")

    # ---- sample users ----
    if not User.query.filter_by(username="demo").first():
        demo = User(username="demo", email="demo@example.com", display_name="Demo User")
        demo.set_password("demo1234")
        demo.set_pin("1234")
        db.session.add(demo)
        summary.append("user: demo / demo1234 (PIN 1234)")

    if not User.query.filter_by(username="operator").first():
        # A user with no PIN — used to test the 4-digit-code forgot-password flow
        op = User(username="operator", email="operator@example.com", display_name="P. Wanida")
        op.set_password("operator1234")
        db.session.add(op)
        summary.append("user: operator / operator1234 (no PIN)")

    # ---- stations ----
    if Station.query.count() == 0:
        for code, name, status, subtitle in STATIONS:
            db.session.add(
                Station(code=code, name=name, status=status, subtitle=subtitle)
            )
        # Extra row holding the production line's overall diagnostics
        db.session.add(
            Station(
                code="LINE",
                name="Production Line",
                status="NORMAL",
                line_speed=12.4,
                conveyor_status="RUNNING",
                production_mode="AUTO-OC",
            )
        )
        summary.append(f"stations: {len(STATIONS) + 1} records")

    db.session.commit()

    # ---- inspections and defects for the last 12 days ----
    if Inspection.query.count() == 0:
        station_codes = [s[0] for s in STATIONS]
        # Weight B-07 heaviest so Root Cause Analysis has something meaningful to show
        weights = [40, 25, 15, 8, 7, 5]
        now = utcnow()
        defect_total = 0

        for day_offset in range(12, -1, -1):
            for _ in range(random.randint(28, 45)):
                inspected_at = now - timedelta(
                    days=day_offset,
                    hours=random.randint(0, 23),
                    minutes=random.randint(0, 59),
                )
                has_defect = random.random() < 0.07  # ~93% yield
                station_code = random.choices(station_codes, weights=weights)[0]

                inspection = Inspection(
                    board_id=f"PCB-{random.randint(1000, 9999)}",
                    source="camera",
                    result="DEFECT" if has_defect else "PASS",
                    station_code=station_code,
                    inspected_at=inspected_at,
                )
                db.session.add(inspection)
                db.session.flush()

                if not has_defect:
                    continue

                for _ in range(random.randint(1, 2)):
                    confidence = round(random.uniform(65, 99), 1)
                    severity = (
                        "CRITICAL"
                        if confidence >= 92
                        else "HIGH"
                        if confidence >= 85
                        else "MEDIUM"
                        if confidence >= 75
                        else "LOW"
                    )
                    status = random.choice(["PENDING", "CONFIRMED", "CONFIRMED", "REJECTED"])
                    db.session.add(
                        Defect(
                            inspection_id=inspection.id,
                            defect_type=random.choice(DEFECT_TYPES),
                            severity=severity,
                            confidence=confidence,
                            status=status,
                            confirmed_by=None
                            if status == "PENDING"
                            else random.choice(OPERATORS),
                            reviewed_at=None if status == "PENDING" else inspected_at,
                            area_w=random.randint(50, 260),
                            area_h=random.randint(30, 160),
                            coord_x=random.randint(0, 1920),
                            coord_y=random.randint(0, 1080),
                        )
                    )
                    defect_total += 1

        db.session.commit()
        summary.append(
            f"inspections: {Inspection.query.count()} records, defects: {defect_total} records"
        )

    # ---- AI config + feedback queue ----
    config = AIConfig.get_singleton()
    if config.last_retrained_at is None:
        config.last_retrained_at = utcnow() - timedelta(days=3)
        config.training_samples = 256

    if AIFeedback.query.count() == 0:
        candidates = (
            Defect.query.filter(Defect.status != "PENDING")
            .order_by(Defect.created_at.desc())
            .limit(9)
            .all()
        )
        for defect in candidates:
            wrong = [t for t in DEFECT_TYPES if t != defect.defect_type]
            db.session.add(
                AIFeedback(
                    defect_id=defect.id,
                    board_id=defect.inspection.board_id,
                    ai_prediction=defect.defect_type,
                    human_correction=random.choice(wrong),
                    corrected_by=random.choice(OPERATORS),
                    confidence=defect.confidence,
                    training_status=random.choice(["QUEUE", "SAVED"]),
                )
            )
        summary.append(f"ai feedback: {len(candidates)} records")

    db.session.commit()
    return summary
