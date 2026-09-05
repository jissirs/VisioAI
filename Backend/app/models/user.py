"""User and the password-reset token.

Security notes:
- password and PIN are hashed with werkzeug (pbkdf2-sha256), never stored in plain text
- a PIN is a credential just like a password, so it's hashed too
"""
from datetime import datetime, timezone

from werkzeug.security import check_password_hash, generate_password_hash

from app.extensions import db


def utcnow():
    return datetime.now(timezone.utc)


class User(db.Model):
    __tablename__ = "users"

    id = db.Column(db.Integer, primary_key=True)
    username = db.Column(db.String(64), unique=True, nullable=False, index=True)
    email = db.Column(db.String(255), unique=True, nullable=False, index=True)
    password_hash = db.Column(db.String(255), nullable=False)
    pin_hash = db.Column(db.String(255), nullable=True)
    display_name = db.Column(db.String(120), nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), default=utcnow, nullable=False)

    reset_tokens = db.relationship(
        "PasswordResetToken",
        back_populates="user",
        cascade="all, delete-orphan",
        lazy="dynamic",
    )

    # ---- password ----
    def set_password(self, raw: str) -> None:
        self.password_hash = generate_password_hash(raw)

    def check_password(self, raw: str) -> bool:
        return check_password_hash(self.password_hash, raw)

    # ---- pin ----
    def set_pin(self, raw: str | None) -> None:
        self.pin_hash = generate_password_hash(raw) if raw else None

    def check_pin(self, raw: str) -> bool:
        if not self.pin_hash:
            return False
        return check_password_hash(self.pin_hash, raw)

    @property
    def has_pin(self) -> bool:
        return bool(self.pin_hash)

    def to_dict(self):
        return {
            "id": self.id,
            "username": self.username,
            "email": self.email,
            "displayName": self.display_name or self.username,
            "hasPin": self.has_pin,
            "createdAt": self.created_at.isoformat() if self.created_at else None,
        }


class PasswordResetToken(db.Model):
    """Short-lived token issued after a user successfully verifies a PIN or 4-digit code.

    Identity must be verified before this token is issued, then it's used to
    reset the password — this prevents calling the reset-password endpoint directly.
    """

    __tablename__ = "password_reset_tokens"

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(
        db.Integer, db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    token = db.Column(db.String(64), unique=True, nullable=False, index=True)
    # 4-digit code for users without a PIN (demo mode: returned in the response)
    code = db.Column(db.String(8), nullable=True)
    expires_at = db.Column(db.DateTime(timezone=True), nullable=False)
    used_at = db.Column(db.DateTime(timezone=True), nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), default=utcnow, nullable=False)

    user = db.relationship("User", back_populates="reset_tokens")

    @property
    def is_expired(self) -> bool:
        expires = self.expires_at
        if expires.tzinfo is None:  # SQLite returns a naive datetime
            expires = expires.replace(tzinfo=timezone.utc)
        return utcnow() > expires

    @property
    def is_usable(self) -> bool:
        return self.used_at is None and not self.is_expired
