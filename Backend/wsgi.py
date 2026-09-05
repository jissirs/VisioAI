"""Application entry point

development:  flask --app wsgi run --debug --port 5000
production:   gunicorn "wsgi:app" --bind 0.0.0.0:5000 --workers 4
"""
from app import create_app

app = create_app()

if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=True)
