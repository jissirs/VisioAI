"""Authentication API

Covers the whole flow the web app uses:
  register -> log in -> forgot password -> verify PIN/code -> set new password

The forgot-password flow has 2 steps by design, so a password can never be
changed directly:
  1. Verify identity (PIN or 4-digit code) -> get a short-lived resetToken
  2. Send resetToken + new password to /reset-password
"""
import secrets
from datetime import timezone

from flask import Blueprint, current_app, request
from flask_jwt_extended import create_access_token, get_jwt_identity, jwt_required

from app.errors import ConflictError, NotFoundError, UnauthorizedError, ValidationError
from app.extensions import db
from app.models.user import PasswordResetToken, User, utcnow
from app.utils.validators import (
    get_str,
    require_json,
    validate_email,
    validate_match,
    validate_password,
    validate_pin,
    validate_username,
)

auth_bp = Blueprint("auth", __name__, url_prefix="/auth")


def _issue_reset_token(user: User, code: str | None = None) -> PasswordResetToken:
    """Invalidate any still-usable old tokens, then issue a fresh one (no duplicates in play)."""
    PasswordResetToken.query.filter_by(user_id=user.id, used_at=None).update(
        {"used_at": utcnow()}
    )
    token = PasswordResetToken(
        user_id=user.id,
        token=secrets.token_urlsafe(32),
        code=code,
        expires_at=utcnow() + current_app.config["RESET_TOKEN_EXPIRES"],
    )
    db.session.add(token)
    return token


def _access_token_for(user: User) -> str:
    # identity must be a string per the JWT spec (the `sub` claim)
    return create_access_token(identity=str(user.id))


@auth_bp.post("/register")
def register():
    data = require_json(request)

    username = validate_username(get_str(data, "username"))
    email = validate_email(get_str(data, "email"))
    password = validate_password(get_str(data, "password"))
    confirm = get_str(data, "confirmPassword", required=False)
    pin = get_str(data, "pin", required=False)

    if confirm:
        validate_match(
            password, confirm, "Passwords do not match", "confirmPassword"
        )
    if pin:
        validate_pin(pin)

    if User.query.filter_by(username=username).first():
        raise ConflictError(
            "This username is already taken", fields={"username": "Username already in use"}
        )
    if User.query.filter_by(email=email).first():
        raise ConflictError(
            "This email is already in use", fields={"email": "Email already in use"}
        )

    user = User(username=username, email=email)
    user.set_password(password)
    user.set_pin(pin or None)

    db.session.add(user)
    db.session.commit()

    return {"user": user.to_dict(), "accessToken": _access_token_for(user)}, 201


@auth_bp.post("/login")
def login():
    data = require_json(request)
    identifier = get_str(data, "username")
    password = get_str(data, "password")

    # Allow login with either username or email
    user = User.query.filter(
        (User.username == identifier) | (User.email == identifier.lower())
    ).first()

    # Same error message whether the user doesn't exist or the password is wrong,
    # so an attacker can't tell which usernames exist (user enumeration).
    if user is None or not user.check_password(password):
        raise UnauthorizedError(
            "Invalid username or password", code="INVALID_CREDENTIALS"
        )

    return {"user": user.to_dict(), "accessToken": _access_token_for(user)}


@auth_bp.get("/me")
@jwt_required()
def me():
    user = db.session.get(User, int(get_jwt_identity()))
    if user is None:
        raise NotFoundError("User not found")
    return {"user": user.to_dict()}


@auth_bp.post("/forgot-password")
def forgot_password():
    """First step of the forgot-password flow.

    - If the user has a PIN set -> respond requiresPin=true, go collect the PIN
    - If not -> generate a 4-digit code
      (a real system would email this — demo mode returns it in the response for testing)
    """
    data = require_json(request)
    email = validate_email(get_str(data, "email"))

    user = User.query.filter_by(email=email).first()
    if user is None:
        raise NotFoundError(
            "No account found with this email", fields={"email": "No account found with this email"}
        )

    if user.has_pin:
        db.session.commit()
        return {"email": user.email, "requiresPin": True}

    code = f"{secrets.randbelow(10000):04d}"
    _issue_reset_token(user, code=code)
    db.session.commit()

    response = {"email": user.email, "requiresPin": False}
    if current_app.debug or current_app.testing:
        # Demo mode only — production should remove this and email the real code
        response["demoCode"] = code
    return response


@auth_bp.post("/verify-pin")
def verify_pin():
    data = require_json(request)
    email = validate_email(get_str(data, "email"))
    pin = validate_pin(get_str(data, "pin"))

    user = User.query.filter_by(email=email).first()
    if user is None or not user.check_pin(pin):
        raise UnauthorizedError("Incorrect PIN", code="INVALID_PIN")

    token = _issue_reset_token(user)
    db.session.commit()
    return {"resetToken": token.token}


@auth_bp.post("/verify-code")
def verify_code():
    data = require_json(request)
    email = validate_email(get_str(data, "email"))
    code = get_str(data, "code")

    user = User.query.filter_by(email=email).first()
    if user is None:
        raise UnauthorizedError("Incorrect code", code="INVALID_CODE")

    token = (
        PasswordResetToken.query.filter_by(user_id=user.id, code=code, used_at=None)
        .order_by(PasswordResetToken.created_at.desc())
        .first()
    )
    if token is None or not token.is_usable:
        raise UnauthorizedError("Incorrect or expired code", code="INVALID_CODE")

    return {"resetToken": token.token}


@auth_bp.post("/reset-password")
def reset_password():
    data = require_json(request)
    reset_token = get_str(data, "resetToken")
    new_password = validate_password(get_str(data, "password"))
    confirm = get_str(data, "confirmPassword", required=False)

    if confirm:
        validate_match(
            new_password, confirm, "Passwords do not match", "confirmPassword"
        )

    token = PasswordResetToken.query.filter_by(token=reset_token).first()
    if token is None or not token.is_usable:
        raise UnauthorizedError(
            "This reset link has expired or was already used", code="INVALID_RESET_TOKEN"
        )

    token.user.set_password(new_password)
    token.used_at = utcnow()
    db.session.commit()

    return {"message": "Password changed successfully"}
