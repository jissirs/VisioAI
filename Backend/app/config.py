"""App configuration — everything is read from environment variables.

Split into one class per environment so testing is easy (TestingConfig uses
an in-memory SQLite DB, independent of whatever DATABASE_URL is set).
"""
import os
from datetime import timedelta
from pathlib import Path
from urllib.parse import quote_plus

BASE_DIR = Path(__file__).resolve().parent.parent


def _int_env(name: str, default: int) -> int:
    """Read an env var as int; fall back to default if empty or unparsable."""
    raw = os.environ.get(name, "")
    try:
        return int(raw)
    except (TypeError, ValueError):
        return default


def _default_mysql_uri() -> str:
    """Default connection string for a local XAMPP MySQL server.

    XAMPP's MySQL ships with a `root` user and no password by default, and
    listens on 127.0.0.1:3306. Override any piece via env vars, or set
    DATABASE_URL directly to bypass this entirely.
    """
    user = os.environ.get("DB_USER", "root")
    password = quote_plus(os.environ.get("DB_PASSWORD", ""))
    host = os.environ.get("DB_HOST", "127.0.0.1")
    port = os.environ.get("DB_PORT", "3306")
    name = os.environ.get("DB_NAME", "visioai")
    auth = f"{user}:{password}@" if password else f"{user}@"
    return f"mysql+pymysql://{auth}{host}:{port}/{name}?charset=utf8mb4"


class BaseConfig:
    SECRET_KEY = os.environ.get("SECRET_KEY", "dev-secret-change-me")

    # Defaults to MySQL via XAMPP. Set DATABASE_URL to override completely,
    # or DB_USER/DB_PASSWORD/DB_HOST/DB_PORT/DB_NAME to tweak just one piece.
    SQLALCHEMY_DATABASE_URI = os.environ.get("DATABASE_URL") or _default_mysql_uri()
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    # Recycle connections periodically — MySQL closes idle connections after
    # a while (wait_timeout), which would otherwise surface as random errors.
    SQLALCHEMY_ENGINE_OPTIONS = {"pool_recycle": 280, "pool_pre_ping": True}

    JWT_SECRET_KEY = os.environ.get("JWT_SECRET_KEY", SECRET_KEY)
    JWT_ACCESS_TOKEN_EXPIRES = timedelta(
        minutes=_int_env("JWT_ACCESS_TOKEN_MINUTES", 720)
    )
    RESET_TOKEN_EXPIRES = timedelta(minutes=_int_env("RESET_TOKEN_MINUTES", 15))

    CORS_ORIGINS = [
        o.strip()
        for o in os.environ.get(
            "CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
        ).split(",")
        if o.strip()
    ]

    UPLOAD_FOLDER = str(
        BASE_DIR / os.environ.get("UPLOAD_FOLDER", "instance/uploads")
    )
    MAX_CONTENT_LENGTH = _int_env("MAX_CONTENT_LENGTH_MB", 16) * 1024 * 1024
    ALLOWED_UPLOAD_EXTENSIONS = {"png", "jpg", "jpeg", "tif", "tiff", "bmp"}

    # ---- Groq (real defect detection on uploaded images) ----
    # Leave unset to fall back to the deterministic mock in
    # app/api/inspections.py — the app still runs fine either way.
    # qwen/qwen3.8-27b is the vision-capable model verified against this
    # account's live model list (`GET /openai/v1/models`) — Groq's catalog
    # changes over time, so re-check there before picking a different one.
    GROQ_API_KEY = os.environ.get("GROQ_API_KEY", "")
    GROQ_MODEL = os.environ.get("GROQ_MODEL", "qwen/qwen3.8-27b")


class DevelopmentConfig(BaseConfig):
    DEBUG = True


class TestingConfig(BaseConfig):
    TESTING = True
    # Tests always use an isolated in-memory DB, regardless of DATABASE_URL —
    # fast, and never touches your real MySQL data.
    SQLALCHEMY_DATABASE_URI = "sqlite:///:memory:"
    SQLALCHEMY_ENGINE_OPTIONS = {}
    # Must be >= 32 bytes per RFC 7518 for HMAC-SHA256
    JWT_SECRET_KEY = "testing-key-not-for-production-use-0123456789"
    # Force the mock inference path — tests must never make real network
    # calls, even if a real GROQ_API_KEY is sitting in .env.
    GROQ_API_KEY = ""


class ProductionConfig(BaseConfig):
    DEBUG = False


CONFIG_MAP = {
    "development": DevelopmentConfig,
    "testing": TestingConfig,
    "production": ProductionConfig,
}


def get_config(name: str | None = None):
    name = name or os.environ.get("FLASK_ENV", "development")
    return CONFIG_MAP.get(name, DevelopmentConfig)
