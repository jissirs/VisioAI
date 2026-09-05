"""Helpers for validating request input.

Written by hand instead of pulling in a big library (marshmallow/pydantic)
to keep things readable and to control error text directly.

Every function raises ValidationError with the offending field named, so the
Frontend can show the error right under the input.
"""
import re

from app.errors import ValidationError

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
USERNAME_RE = re.compile(r"^[A-Za-z0-9._-]{3,64}$")
PIN_RE = re.compile(r"^\d{4}$")

MIN_PASSWORD_LENGTH = 6


def require_json(request):
    """Pull the JSON body out, with a clear error if it isn't JSON."""
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise ValidationError("Request body must be a JSON object")
    return data


def get_str(data, field, *, required=True, default="", strip=True):
    value = data.get(field, default)
    if value is None:
        value = ""
    if not isinstance(value, str):
        raise ValidationError(
            f"Field {field} must be text", fields={field: "must be text"}
        )
    if strip:
        value = value.strip()
    if required and not value:
        raise ValidationError(
            "Please fill in all required fields", fields={field: "This field is required"}
        )
    return value


def validate_username(value):
    if not USERNAME_RE.match(value):
        raise ValidationError(
            "Username must be 3-64 characters using only a-z A-Z 0-9 . _ -",
            fields={"username": "Invalid username format"},
        )
    return value


def validate_email(value):
    if not EMAIL_RE.match(value):
        raise ValidationError(
            "Invalid email format", fields={"email": "Invalid email format"}
        )
    return value.lower()


def validate_password(value, field="password"):
    if len(value) < MIN_PASSWORD_LENGTH:
        raise ValidationError(
            f"Password must be at least {MIN_PASSWORD_LENGTH} characters",
            fields={field: f"At least {MIN_PASSWORD_LENGTH} characters"},
        )
    return value


def validate_pin(value, field="pin"):
    if not PIN_RE.match(value):
        raise ValidationError(
            "PIN must be 4 digits", fields={field: "Must be 4 digits"}
        )
    return value


def validate_match(a, b, message, field):
    if a != b:
        raise ValidationError(message, fields={field: message})


def parse_int(value, default=None, *, minimum=None, maximum=None):
    """Convert to int without raising — safe for query strings a user typed by hand."""
    try:
        result = int(value)
    except (TypeError, ValueError):
        return default
    if minimum is not None:
        result = max(minimum, result)
    if maximum is not None:
        result = min(maximum, result)
    return result
