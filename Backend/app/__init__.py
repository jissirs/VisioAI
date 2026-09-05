"""Application factory

Uses the factory pattern (create_app) instead of a module-level app because:
  - Tests can build an app with a different config each time
  - It avoids circular imports
  - It supports multiple environments from one codebase
"""
import os

from dotenv import load_dotenv

# Must run before `app.config` is imported — that module reads env vars at
# class-definition time (e.g. GROQ_API_KEY, SECRET_KEY), so loading .env
# after the import would silently miss everything not already in the shell
# environment.
load_dotenv()

from flask import Flask  # noqa: E402

from app.config import get_config  # noqa: E402
from app.errors import register_error_handlers  # noqa: E402
from app.extensions import cors, db, jwt, migrate  # noqa: E402


def create_app(config_name: str | None = None) -> Flask:
    app = Flask(__name__, instance_relative_config=True)
    app.config.from_object(get_config(config_name))

    os.makedirs(app.instance_path, exist_ok=True)
    os.makedirs(app.config["UPLOAD_FOLDER"], exist_ok=True)

    # ---- extensions ----
    db.init_app(app)
    migrate.init_app(app, db)
    jwt.init_app(app)
    # Restrict CORS to /api/* and only the allowed origins
    cors.init_app(
        app,
        resources={r"/api/*": {"origins": app.config["CORS_ORIGINS"]}},
        supports_credentials=True,
    )

    # Import here so SQLAlchemy knows about every model before create_all/migrate
    from app import models  # noqa: F401
    from app.api import api_bp

    app.register_blueprint(api_bp)
    register_error_handlers(app)
    register_jwt_handlers()
    register_cli(app)

    return app


def register_jwt_handlers():
    """Make JWT errors reply with the same JSON shape as every other error."""

    def _error(message, code):
        return {"error": {"code": code, "message": message}}, 401

    @jwt.unauthorized_loader
    def missing_token(_reason):
        return _error("You must be signed in to do that", "MISSING_TOKEN")

    @jwt.invalid_token_loader
    def invalid_token(_reason):
        return _error("Invalid token", "INVALID_TOKEN")

    @jwt.expired_token_loader
    def expired_token(_header, _payload):
        return _error("Your session has expired, please sign in again", "TOKEN_EXPIRED")


def register_cli(app: Flask):
    """CLI commands: flask create-db / flask init-db / flask seed-db"""
    import click
    from sqlalchemy import text
    from sqlalchemy.engine.url import make_url

    # Keep CLI output pure ASCII — Windows consoles (cp874/cp1252) can't
    # encode characters like U+2714, which would crash the command even
    # though the work had already succeeded.
    @app.cli.command("create-db")
    def create_db():
        """Create the MySQL database itself if it doesn't exist yet.

        Only needed for MySQL/XAMPP — SQLite creates its file automatically.
        Connects without selecting a database, then issues CREATE DATABASE.
        """
        url = make_url(app.config["SQLALCHEMY_DATABASE_URI"])
        if not url.drivername.startswith("mysql"):
            click.echo("[SKIP] Not a MySQL URL - nothing to create")
            return

        db_name = url.database
        # URL.set(database=None) leaves the database unchanged (None means
        # "don't touch this field" there) — _replace is the way to clear it.
        server_url = url._replace(database=None)

        import sqlalchemy

        engine = sqlalchemy.create_engine(server_url)
        try:
            with engine.connect() as conn:
                conn.execute(
                    text(
                        f"CREATE DATABASE IF NOT EXISTS `{db_name}` "
                        "CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
                    )
                )
            click.echo(f"[OK] Database `{db_name}` is ready")
        except Exception as exc:  # noqa: BLE001
            click.echo(f"[FAIL] Could not reach MySQL: {exc}")
            click.echo(
                "       Make sure XAMPP is running and the MySQL module is started."
            )
            raise SystemExit(1) from exc
        finally:
            engine.dispose()

    @app.cli.command("init-db")
    def init_db():
        """Create every table (run once at project start, or after wiping the DB)."""
        db.create_all()
        click.echo("[OK] Tables created")

    @app.cli.command("seed-db")
    @click.option("--reset", is_flag=True, help="Delete all existing data before seeding")
    def seed_db(reset):
        """Insert sample data for development."""
        from app.seed import seed

        db.create_all()
        summary = seed(reset=reset)
        for line in summary:
            click.echo(f"  - {line}")
        click.echo("[OK] Sample data seeded")
