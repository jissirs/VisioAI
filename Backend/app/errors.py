"""Handle errors so the API always replies with the same JSON shape.

Every error looks like this, so the Frontend can write one error handler:
    { "error": { "code": "VALIDATION_ERROR", "message": "...", "fields": {...} } }
"""
from werkzeug.exceptions import HTTPException


class ApiError(Exception):
    """Exception meant to be raised deliberately from business logic."""

    status_code = 400
    code = "BAD_REQUEST"

    def __init__(self, message, status_code=None, code=None, fields=None):
        super().__init__(message)
        self.message = message
        if status_code is not None:
            self.status_code = status_code
        if code is not None:
            self.code = code
        self.fields = fields or {}

    def to_dict(self):
        payload = {"code": self.code, "message": self.message}
        if self.fields:
            payload["fields"] = self.fields
        return {"error": payload}


class ValidationError(ApiError):
    status_code = 422
    code = "VALIDATION_ERROR"


class NotFoundError(ApiError):
    status_code = 404
    code = "NOT_FOUND"


class ConflictError(ApiError):
    status_code = 409
    code = "CONFLICT"


class UnauthorizedError(ApiError):
    status_code = 401
    code = "UNAUTHORIZED"


def register_error_handlers(app):
    @app.errorhandler(ApiError)
    def handle_api_error(err: ApiError):
        return err.to_dict(), err.status_code

    @app.errorhandler(HTTPException)
    def handle_http_error(err: HTTPException):
        return {
            "error": {
                "code": err.name.upper().replace(" ", "_"),
                "message": err.description,
            }
        }, err.code

    @app.errorhandler(Exception)
    def handle_unexpected(err: Exception):
        # Log the full exception, but never leak a stack trace to the client
        app.logger.exception("Unhandled error: %s", err)
        return {
            "error": {
                "code": "INTERNAL_SERVER_ERROR",
                "message": "An internal server error occurred",
            }
        }, 500
