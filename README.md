# VisioAI — Defect Detection System

An AI-powered defect detection system for a production line. Built as React
(Frontend) and Flask (Backend) in separate folders, talking over HTTP/JSON.

```
root/
├── Frontend/          React 19 + Vite + React Router
├── Backend/           Flask 3 + SQLAlchemy + JWT + MySQL
├── docs/
│   └── DEVELOPMENT.md  ← full development guide
└── README.md
```

## Quick start

You need **2 terminals** since both sides run at the same time.

### 0. Start MySQL (XAMPP)

1. Open the **XAMPP Control Panel**.
2. Click **Start** next to **MySQL**. It should turn green and show a port
   (default `3306`).

### 1. Backend (port 5000)

```bash
cd Backend
python -m venv .venv
.venv/Scripts/activate          # Windows | macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env            # Windows: Copy-Item .env.example .env
flask --app wsgi create-db      # creates the `visioai` database in MySQL
flask --app wsgi init-db        # creates the tables
flask --app wsgi seed-db --reset
python wsgi.py
```

The default `.env` assumes XAMPP's out-of-the-box MySQL (`root` user, no
password, `127.0.0.1:3306`). If your setup differs, edit the `DB_*` values in
`.env` — see [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md#7-mysql-via-xampp) for details.

`.env` also ships with a working `GROQ_API_KEY` — the Upload Image feature on
the dashboard sends each image to Groq's vision API for real defect
detection. Leave it blank to fall back to a built-in mock inspector instead
(the app runs fine either way). See
[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md#8-ai-inference-groq) for how it works.

### 2. Frontend (port 5173)

```bash
cd Frontend
npm install
npm run dev
```

Open http://localhost:5173

### Test accounts

| Username   | Password       | PIN  | Used to test                        |
| ---------- | -------------- | ---- | ------------------------------------ |
| `demo`     | `demo1234`     | 1234 | the PIN-based forgot-password flow  |
| `operator` | `operator1234` | —    | the 4-digit-code forgot-password flow |

## Common commands

| Command                                | What it does                          |
| --------------------------------------- | -------------------------------------- |
| `npm run dev` (in `Frontend/`)          | run the dev server with hot reload     |
| `npm run build`                         | build production files into `dist/`    |
| `npm run lint`                          | run ESLint                             |
| `python wsgi.py` (in `Backend/`)        | run the Flask dev server               |
| `pytest` (in `Backend/`)                | run all tests (33 tests)               |
| `flask --app wsgi create-db`            | create the MySQL database (XAMPP)      |
| `flask --app wsgi init-db`              | create all tables                      |
| `flask --app wsgi seed-db --reset`      | wipe and reload sample data            |

## Documentation

Read [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) for:

- Architecture and data flow
- Both codebases' structure, with the reasoning behind each design choice
- How Frontend ↔ Backend connect over HTTP (dev proxy / production CORS)
- MySQL/XAMPP setup, connection tuning, and switching to another MySQL host
- A worked example of adding a new feature end-to-end
- Full API reference
- Troubleshooting common issues
