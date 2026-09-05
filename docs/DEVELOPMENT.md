# Development Guide — VisioAI

This guide covers the Frontend, the Backend, and how they connect over HTTP.

## Table of contents

1. [Architecture overview](#1-architecture-overview)
2. [Prerequisites](#2-prerequisites)
3. [Backend (Flask)](#3-backend-flask)
4. [Frontend (React)](#4-frontend-react)
5. [Connecting over HTTP](#5-connecting-over-http)
6. [MySQL via XAMPP](#6-mysql-via-xampp)
7. [Adding a feature end-to-end](#7-adding-a-feature-end-to-end)
8. [API reference](#8-api-reference)
9. [Troubleshooting](#9-troubleshooting)

---

## 1. Architecture overview

The system is two independent pieces that can be deployed separately, talking
only over HTTP/JSON.

```
┌─────────────────────┐         HTTP/JSON          ┌──────────────────────┐
│      Frontend       │  ───────────────────────▶  │       Backend        │
│  React 19 + Vite    │                            │      Flask 3         │
│  localhost:5173     │  ◀───────────────────────  │   localhost:5000     │
└─────────────────────┘      JSON + JWT token       └──────────┬───────────┘
         │                                                     │
         │ localStorage                                        │ SQLAlchemy
         │  └─ visioai_token (JWT)                             ▼
         │  └─ theme                                  ┌──────────────────┐
         │                                            │   MySQL (XAMPP)   │
         └────────────────────────────────────────    └──────────────────┘
```

**Core principles**

| Principle                         | Why                                                                   |
| ---------------------------------- | ---------------------------------------------------------------------- |
| The Backend never renders HTML     | It's a pure JSON API, so swapping the Frontend or adding a mobile app is easy |
| The Frontend never touches the DB  | Everything goes through the API — auth and validation live in one place |
| Validate on both sides, always     | Client-side for UX, server-side for security (never trust the client alone) |
| One error shape everywhere         | The Frontend writes one error handler for the whole app                |

### Data flow (example: opening the Dashboard)

```
1. The user opens /                    -> RequireAuth checks AuthContext
2. AuthContext has a token in localStorage -> GET /api/auth/me (Bearer token attached)
3. Backend validates the JWT -> returns the user  -> status = 'authenticated'
4. HomePage calls GET /api/dashboard   -> Backend aggregates stats via SQLAlchemy
5. JSON comes back -> setStats() -> React re-renders
6. Repeats every 30 seconds so the numbers stay close to real-time
```

---

## 2. Prerequisites

| Tool     | Minimum version | Check with       |
| -------- | ---------------- | ----------------- |
| Node.js  | 18+              | `node --version`  |
| npm      | 9+               | `npm --version`   |
| Python   | 3.10+            | `python --version` |
| XAMPP    | any recent build | provides MySQL    |

> Developed and tested on Node 20 / Python 3.12.

### First-time setup

```bash
# --- Start MySQL ---
# Open the XAMPP Control Panel and click Start next to MySQL.

# --- Backend ---
cd Backend
python -m venv .venv
.venv/Scripts/activate              # Windows
# source .venv/bin/activate         # macOS / Linux
pip install -r requirements.txt
cp .env.example .env
flask --app wsgi create-db
flask --app wsgi init-db
flask --app wsgi seed-db --reset

# --- Frontend ---
cd ../Frontend
npm install
```

### Day-to-day (2 terminals)

```bash
# terminal 1
cd Backend && python wsgi.py

# terminal 2
cd Frontend && npm run dev
```

---

## 3. Backend (Flask)

### 3.1 Folder structure

```
Backend/
├── app/
│   ├── __init__.py         # create_app() — application factory
│   ├── config.py           # per-environment config, incl. MySQL connection
│   ├── extensions.py       # db, migrate, jwt, cors (created once, centrally)
│   ├── errors.py           # ApiError + a single consistent error handler
│   ├── seed.py             # sample data for dev
│   ├── models/              # database tables (SQLAlchemy)
│   │   ├── user.py         #   User, PasswordResetToken
│   │   ├── inspection.py   #   Inspection (one inspection pass)
│   │   ├── defect.py       #   Defect (one defect found)
│   │   ├── station.py      #   Station (a production-line station)
│   │   └── ai.py           #   AIConfig, AIFeedback
│   ├── api/                # HTTP endpoints (one Blueprint per domain)
│   │   ├── auth.py         #   /api/auth/*
│   │   ├── dashboard.py    #   /api/dashboard
│   │   ├── defects.py      #   /api/defects/*
│   │   ├── status.py       #   /api/status
│   │   ├── ai.py           #   /api/ai/*
│   │   └── inspections.py  #   /api/inspections/*, /api/uploads/*
│   └── utils/
│       └── validators.py   # input validation + error text
├── tests/                  # pytest (33 tests)
├── instance/                # uploaded files (not committed)
├── wsgi.py                 # app entry point
└── requirements.txt
```

### 3.2 Application factory

`create_app()` builds a fresh app every time it's called, instead of a
module-level global.

```python
# app/__init__.py
def create_app(config_name=None):
    app = Flask(__name__, instance_relative_config=True)
    app.config.from_object(get_config(config_name))

    db.init_app(app)          # bind the extension to this app now
    migrate.init_app(app, db)
    jwt.init_app(app)
    cors.init_app(app, resources={r"/api/*": {"origins": app.config["CORS_ORIGINS"]}})

    app.register_blueprint(api_bp)
    register_error_handlers(app)
    return app
```

**Why a factory**

- Tests can build an app with a different config each time (`create_app("testing")` uses an in-memory SQLite DB — no MySQL required to run tests)
- Avoids circular imports — `models` imports `db` from `extensions.py`, not from `app`
- Supports multiple environments from one codebase

### 3.3 Models

Every model has a `to_dict()` that serializes to JSON, converting field names
from `snake_case` (Python convention) to `camelCase` (JavaScript convention).

```python
# app/models/defect.py
def to_dict(self, include_inspection=True):
    data = {
        "id": self.id,
        "type": self.defect_type,        # defect_type -> type
        "confirmedBy": self.confirmed_by, # confirmed_by -> confirmedBy
        ...
    }
```

**Table relationships**

```
User ──┬─< PasswordResetToken       (one user can have many tokens)
       │
Inspection ──< Defect               (one inspection can find many defects)
       │
       └─ station_code ──> Station  (which station this was inspected at)

Defect ──< AIFeedback               (a human corrected the AI's prediction)
AIConfig                            (singleton — exactly one row)
```

**Security notes**

- `password` and `pin` are stored **hashed only** (`werkzeug.security`), never in plain text
- `to_dict()` never returns `password_hash` / `pin_hash`
- A PIN is a credential just like a password, so it's hashed too

### 3.4 API blueprints

Each domain is its own Blueprint, all mounted under `/api`.

```python
# app/api/__init__.py
api_bp = Blueprint("api", __name__, url_prefix="/api")
api_bp.register_blueprint(auth_bp)      # -> /api/auth/*
api_bp.register_blueprint(defects_bp)   # -> /api/defects/*
```

Typical endpoint shape:

```python
@defects_bp.patch("/<int:defect_id>/review")
@jwt_required()                                    # 1. must be signed in
def review_defect(defect_id):
    defect = db.session.get(Defect, defect_id)
    if defect is None:
        raise NotFoundError("Defect not found")     # 2. raise -> JSON error

    data = require_json(request)                   # 3. validate input
    status = get_str(data, "status").upper()
    if status not in REVIEW_STATUSES:
        raise ValidationError("Invalid status", fields={"status": "..."})

    defect.status = status                         # 4. mutate
    db.session.commit()                            # 5. commit
    return {"defect": defect.to_dict()}            # 6. return a dict -> Flask serializes it
```

### 3.5 Error handling

`errors.py` guarantees **every** error has the same shape, no matter where it
came from.

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Password must be at least 6 characters",
    "fields": { "password": "At least 6 characters" }
  }
}
```

| Exception            | HTTP | Used when                        |
| --------------------- | ---- | ---------------------------------- |
| `ValidationError`    | 422  | the submitted data is malformed    |
| `UnauthorizedError`  | 401  | not signed in / wrong credentials  |
| `NotFoundError`      | 404  | the record doesn't exist           |
| `ConflictError`      | 409  | duplicate data (username/email taken) |

`fields` is the key part — the Frontend uses it to show the error right under
the offending input.

> **Note:** the final handler catches every remaining `Exception`, logs it in
> full, but only ever replies `"An internal server error occurred"` — no
> stack trace ever reaches the client.

### 3.6 Authentication (JWT)

Uses JWT via `flask-jwt-extended`.

```python
# on successful login — issue a token
create_access_token(identity=str(user.id))   # identity must be a string per the JWT spec

# protect an endpoint
@jwt_required()
def protected():
    user_id = int(get_jwt_identity())
```

**The forgot-password flow** is 2 steps by design, so a password can never be
changed directly:

```
┌─ user has a PIN set ───────────────────────────────────────────┐
│  POST /auth/forgot-password  {email}                          │
│      -> {requiresPin: true}                                   │
│  POST /auth/verify-pin       {email, pin}                     │
│      -> {resetToken}          <- 15-minute token, single-use  │
│  POST /auth/reset-password   {resetToken, password}           │
└──────────────────────────────────────────────────────────────┘

┌─ user has no PIN ───────────────────────────────────────────────┐
│  POST /auth/forgot-password  {email}                           │
│      -> {requiresPin: false, demoCode: "4821"}                 │
│         ^ dev mode only — production would email this instead  │
│  POST /auth/verify-code      {email, code}  -> {resetToken}    │
│  POST /auth/reset-password   {resetToken, password}            │
└──────────────────────────────────────────────────────────────┘
```

**Security measures built in**

- `/auth/login` replies with the same message whether the user doesn't exist
  or the password is wrong -> prevents user enumeration
- `resetToken` is single-use (`used_at`) and expires after 15 minutes
- Issuing a new token invalidates every still-usable old one

### 3.7 Database

The project uses **MySQL via XAMPP**. See [section 6](#6-mysql-via-xampp)
for full setup, connection tuning, and how to point at a different server.

```bash
flask --app wsgi create-db            # create the `visioai` database
flask --app wsgi init-db              # create all tables
flask --app wsgi seed-db --reset      # wipe and reload sample data

# after changing a model and wanting a real migration (Alembic)
flask --app wsgi db init              # once, ever
flask --app wsgi db migrate -m "add column x"
flask --app wsgi db upgrade
```

> While the schema is still changing often during development, `seed-db
> --reset` is faster than writing migrations. Start using real migrations
> once you deploy.

### 3.8 Testing

```bash
cd Backend
pytest              # run everything
pytest -v           # show each test's name
pytest tests/test_auth.py::test_login_success   # run one test
```

Tests **always** use an isolated in-memory SQLite database — regardless of
what `DATABASE_URL` or the `DB_*` variables are set to — so `pytest` never
touches your real MySQL data and never requires XAMPP to be running.

`conftest.py` provides reusable fixtures:

| Fixture        | Provides                                  |
| -------------- | ------------------------------------------ |
| `app`          | a Flask app + in-memory DB (fresh per test) |
| `client`       | a test client for making requests           |
| `registered`   | one user already registered                 |
| `auth_headers` | an `Authorization: Bearer <token>` header   |

```python
def test_dashboard_computes_stats(client, auth_headers, sample_data):
    body = client.get("/api/dashboard", headers=auth_headers).get_json()
    assert body["yieldRate"] == "33.3%"
```

---

## 4. Frontend (React)

### 4.1 Folder structure

```
Frontend/
├── src/
│   ├── main.jsx            # entry point — wraps in ThemeProvider + AuthProvider
│   ├── App.jsx              # declares every route
│   ├── index.css            # theme variables (CSS custom properties) + base styles
│   ├── AuthContext.jsx      # login state, shared across the whole app
│   ├── ThemeContext.jsx     # light/dark theme toggle
│   ├── api/
│   │   ├── client.js        # the central HTTP client (token, error handling)
│   │   └── endpoints.js     # every API path lives here
│   ├── components/
│   │   ├── Button.jsx       # standard button
│   │   ├── PinInput.jsx     # 4-box PIN entry
│   │   ├── Cards.jsx        # stat cards
│   │   ├── Header.jsx       # top bar + user menu
│   │   └── RequireAuth.jsx  # guards routes that need login
│   └── pages/                # one page = one .jsx file + one .css file
├── vite.config.js           # sets up the /api -> :5000 proxy
└── package.json
```

### 4.2 The API client — the heart of the connection

`src/api/client.js` is the **only** path the Frontend uses to talk to the
Backend. It centralizes everything that would otherwise be repeated on every
request:

```javascript
async function request(path, { method = 'GET', body, isForm } = {}) {
  const token = getToken()
  const config = { method, headers: {} }

  // 1. Attach the token automatically
  if (token) config.headers.Authorization = `Bearer ${token}`

  // 2. Let the browser set Content-Type for FormData (it needs the boundary)
  if (body !== undefined) {
    if (isForm) config.body = body
    else {
      config.headers['Content-Type'] = 'application/json'
      config.body = JSON.stringify(body)
    }
  }

  const response = await fetch(`${BASE_URL}${path}`, config)
  const data = await response.json()

  // 3. Convert Backend errors into an ApiError with code + fields
  if (!response.ok) {
    if (response.status === 401 && !isAuthAttempt) {
      setToken(null)                             // token expired -> clear it
      unauthorizedListeners.forEach(fn => fn())   // tell AuthContext to sign out
    }
    throw new ApiError(data.error.message, {
      code: data.error.code,
      fields: data.error.fields,
    })
  }
  return data
}
```

**Why this file exists** — if every page called `fetch()` directly, attaching
the token and handling errors would be duplicated everywhere. When the
Backend's error shape changes, every page would need a fix.

**How it's actually used** — components never write a path themselves, they
call through `endpoints.js`:

```javascript
import { defectsApi } from '../api/endpoints'

const data = await defectsApi.list({ severity: 'CRITICAL', page: 1 })
await defectsApi.review(defectId, 'CONFIRMED')
```

### 4.3 AuthContext

Keeps login state in one place. Every page reads from this context.

```javascript
const { user, isAuthenticated, isLoading, login, register, logout } = useAuth()
```

**Three states matter** — `isLoading` in particular:

```
'loading'        checking a pending token in localStorage (login state unknown yet)
'authenticated'  signed in, user data available
'anonymous'      not signed in
```

Without `'loading'`, checking only `isAuthenticated` on first render would
flash a signed-in user's screen to `/login` before bouncing them back.

```javascript
// components/RequireAuth.jsx
if (isLoading) return <div className="route-loading">Checking your session…</div>
if (!isAuthenticated) return <Navigate to="/login" state={{ from: location.pathname }} />
return children
```

`state={{ from }}` remembers where the user was trying to go — after a
successful login they're returned there.

### 4.4 Routing

```javascript
// App.jsx
<Route path="/login" element={<LoginPage />} />                          {/* open to everyone */}
<Route path="/" element={<RequireAuth><HomePage /></RequireAuth>} />     {/* requires login */}
```

### 4.5 Light/dark theme

`ThemeContext` writes `data-theme="dark|light"` onto `<html>`, and CSS
variables in `index.css` switch based on it.

```css
:root                { --bg: ...; --panel: #fff;  --text: #6b6375; }
[data-theme="dark"]  { --bg: ...; --panel: ...;   --text: #9ca3af; }
```

**Rule:** every page must use these variables — **never hardcode a color** —
or that page won't follow the theme.

```css
.my-panel { background: var(--panel); color: var(--text); border: 1px solid var(--border); }
```

| Variable            | Used for                    |
| -------------------- | ---------------------------- |
| `--bg`               | page background               |
| `--panel`            | card/box background           |
| `--panel-strong`     | input background              |
| `--text`              | body text                     |
| `--text-h`            | headings (darker/bolder)      |
| `--muted`             | secondary text                |
| `--border`            | borders                       |
| `--accent-strong`     | accent color (primary buttons, links) |

> Semantic colors (red = danger, green = normal) can stay hardcoded — their
> meaning doesn't change with the theme.

---

## 5. Connecting over HTTP

### 5.1 In development — Vite's proxy

The problem: the Frontend runs on `localhost:5173`, the Backend on
`localhost:5000` — different ports mean different origins, and the browser
blocks that with CORS.

The fix used here: let **Vite act as a middleman** and forward requests to
Flask.

```javascript
// Frontend/vite.config.js
server: {
  port: 5173,
  proxy: {
    '/api': {
      target: 'http://127.0.0.1:5000',
      changeOrigin: true,
    },
  },
}
```

```
browser                Vite (5173)              Flask (5000)
   │                        │                        │
   │  GET /api/dashboard    │                        │
   ├───────────────────────▶│  GET /api/dashboard    │
   │                        ├───────────────────────▶│
   │                        │◀───────────────────────┤
   │◀───────────────────────┤        JSON            │
   │       JSON             │
   │
   └─ the browser sees a single origin (5173) -> no CORS issue
```

Because of the proxy, `BASE_URL = '/api'` (a relative path) works as-is in dev.

### 5.2 In production — CORS

Production usually splits the two onto different domains, so it relies on
Flask's CORS setup.

```python
# Backend — app/__init__.py
cors.init_app(app, resources={r"/api/*": {"origins": app.config["CORS_ORIGINS"]}})
```

```bash
# Backend/.env
CORS_ORIGINS=https://visioai.example.com

# Frontend/.env
VITE_API_BASE_URL=https://api.visioai.example.com/api
```

> **Never use `origins: "*"` in production** — that lets any website call the
> API on the user's behalf.

### 5.3 The contract

**Request** — every endpoint that requires login expects this header (the
client attaches it automatically):

```http
GET /api/dashboard HTTP/1.1
Authorization: Bearer eyJhbGciOiJIUzI1NiIs...
Content-Type: application/json
```

**Successful response** — always an object (never a bare array, so new
fields can be added later without breaking anything):

```json
{ "items": [...], "page": 1, "total": 37, "totalPages": 2 }
```

**Error response** — always the same shape:

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "...", "fields": {...} } }
```

**HTTP status summary**

| Status | Meaning                    | What the Frontend should do          |
| ------ | --------------------------- | -------------------------------------- |
| 200    | success                     | use the data                           |
| 201    | created                     | use the data                           |
| 401    | not signed in / expired     | clear the token, redirect to `/login`  |
| 404    | not found                   | show "not found"                        |
| 409    | conflict                    | show the error under the matching field |
| 422    | validation error            | read `fields`, show inline errors       |
| 500    | Backend crashed              | show a generic message, check server logs |

### 5.4 Token handling

```
login succeeds -> Backend returns accessToken
               -> setToken() stores it in localStorage['visioai_token']
               -> every request after this attaches Bearer automatically

token expires (12h) -> Backend replies 401
                     -> client clears the token, calls unauthorizedListeners
                     -> AuthContext switches to 'anonymous'
                     -> RequireAuth redirects to /login automatically
```

> **Security note:** storing the token in `localStorage` is simple and works
> across origins, but is readable by JavaScript — risky if the site ever has
> an XSS bug. A safer alternative is an **httpOnly cookie**, which JavaScript
> can't read, at the cost of also needing CSRF protection. localStorage was
> chosen here for its simplicity given this project's scope — reconsider for
> a production deployment handling sensitive data.

### 5.5 Testing the API without the Frontend

```bash
# log in and get a token
curl -X POST http://127.0.0.1:5000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"demo","password":"demo1234"}'

# use the token
curl http://127.0.0.1:5000/api/dashboard \
  -H "Authorization: Bearer <paste the token here>"

# upload a file
curl -X POST http://127.0.0.1:5000/api/inspections/upload \
  -H "Authorization: Bearer <token>" \
  -F "file=@board.png"
```

---

## 6. MySQL via XAMPP

### 6.1 Why XAMPP

XAMPP bundles Apache, MySQL, and phpMyAdmin into one installer with sane
defaults, so it's a fast way to get a local MySQL server running without
configuring anything by hand.

### 6.2 Setup

1. Install [XAMPP](https://www.apachefriends.org/) if you haven't already.
2. Open the **XAMPP Control Panel** and click **Start** next to **MySQL**.
   It should turn green.
3. (Optional) Open **Admin** next to MySQL to launch phpMyAdmin at
   `http://localhost/phpmyadmin` if you want to browse the database visually.
4. From `Backend/`, create the database and tables:

   ```bash
   flask --app wsgi create-db
   flask --app wsgi init-db
   flask --app wsgi seed-db --reset
   ```

   `create-db` connects to the MySQL server (without selecting a database
   yet) and runs `CREATE DATABASE IF NOT EXISTS visioai`. `init-db` then
   creates every table inside it.

### 6.3 How the connection is configured

`Backend/app/config.py` builds the connection string from individual pieces
so you rarely need to touch a raw connection URL:

```python
def _default_mysql_uri() -> str:
    user = os.environ.get("DB_USER", "root")
    password = os.environ.get("DB_PASSWORD", "")
    host = os.environ.get("DB_HOST", "127.0.0.1")
    port = os.environ.get("DB_PORT", "3306")
    name = os.environ.get("DB_NAME", "visioai")
    ...
```

`Backend/.env`:

```bash
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=root
DB_PASSWORD=
DB_NAME=visioai
```

These match XAMPP's defaults exactly, so a fresh XAMPP install needs no
changes at all. To connect to a different MySQL server (a different port, a
password-protected user, a hosted database), just edit these values — or set
`DATABASE_URL` directly to bypass them completely:

```bash
DATABASE_URL=mysql+pymysql://user:password@host:3306/visioai?charset=utf8mb4
```

### 6.4 Driver and connection pooling

The project uses **PyMySQL** (`mysql+pymysql://...`), a pure-Python driver —
no C compiler or system MySQL headers are needed to install it, which keeps
`pip install` painless on Windows.

MySQL closes idle connections after a timeout (`wait_timeout`, 8 hours by
default, much shorter on some hosts). Without accounting for this, a long-idle
dev server can throw `MySQL server has gone away` on the first request after
a break. `config.py` sets:

```python
SQLALCHEMY_ENGINE_OPTIONS = {"pool_recycle": 280, "pool_pre_ping": True}
```

- `pool_recycle=280` — recycle pooled connections before 5 minutes, well
  under any realistic `wait_timeout`
- `pool_pre_ping=True` — test a connection with a cheap ping before reusing
  it, transparently reconnecting if MySQL already closed it

### 6.5 Tests never touch MySQL

`TestingConfig` (used by `pytest` and by `create_app("testing")`) always
points at an in-memory SQLite database, no matter what's in `.env`. This
keeps the test suite fast, fully isolated, and runnable even when XAMPP is
stopped.

### 6.6 Migrating from SQLite

If you have an existing SQLite database (`instance/visioai.db`) from before
this project switched to MySQL, its data does not transfer automatically.
Options:

- **Start fresh** (recommended for a dev database): run `create-db`,
  `init-db`, and `seed-db --reset` as above.
- **Migrate real data**: export each table from SQLite (e.g. with
  `sqlite3 instance/visioai.db .dump` or a GUI tool like DB Browser for
  SQLite), adjust the SQL for MySQL syntax, and import it via phpMyAdmin or
  the `mysql` CLI. This project doesn't ship an automated migration script
  since the schema is still expected to change during development.

---

## 7. Adding a feature end-to-end

Example: add a **note** field to each defect.

### Step 1 — add the column to the model

```python
# Backend/app/models/defect.py
class Defect(db.Model):
    ...
    note = db.Column(db.Text, nullable=True)

    def to_dict(self, include_inspection=True):
        data = { ..., "note": self.note }
```

### Step 2 — update the schema

```bash
cd Backend
flask --app wsgi db migrate -m "add note to defect"
flask --app wsgi db upgrade
# or during dev: flask --app wsgi seed-db --reset
```

### Step 3 — add the endpoint

```python
# Backend/app/api/defects.py
@defects_bp.patch("/<int:defect_id>/note")
@jwt_required()
def update_note(defect_id):
    defect = db.session.get(Defect, defect_id)
    if defect is None:
        raise NotFoundError("Defect not found")

    data = require_json(request)
    note = get_str(data, "note", required=False)
    if len(note) > 1000:
        raise ValidationError("Note is too long (max 1000 characters)",
                              fields={"note": "Too long"})

    defect.note = note or None
    db.session.commit()
    return {"defect": defect.to_dict()}
```

### Step 4 — write a test

```python
# Backend/tests/test_api.py
def test_update_note(client, auth_headers, sample_data):
    defect_id = client.get("/api/defects", headers=auth_headers).get_json()["items"][0]["id"]
    res = client.patch(f"/api/defects/{defect_id}/note",
                       json={"note": "Needs re-inspection"}, headers=auth_headers)
    assert res.status_code == 200
    assert res.get_json()["defect"]["note"] == "Needs re-inspection"
```

```bash
pytest tests/test_api.py::test_update_note
```

### Step 5 — add it to endpoints.js

```javascript
// Frontend/src/api/endpoints.js
export const defectsApi = {
  ...
  updateNote: (id, note) => api.patch(`/defects/${id}/note`, { note }),
}
```

### Step 6 — use it in a component

```javascript
import { useState } from 'react'
import { defectsApi } from '../api/endpoints'

function NoteEditor({ defect, onSaved }) {
  const [note, setNote] = useState(defect.note || '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const save = async () => {
    setSaving(true)
    setError('')
    try {
      const res = await defectsApi.updateNote(defect.id, note)
      onSaved(res.defect)
    } catch (err) {
      setError(err.fields?.note || err.message)   // prefer the field-specific message
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="note-editor">
      <textarea value={note} onChange={e => setNote(e.target.value)} />
      {error && <div className="error">{error}</div>}
      <button onClick={save} disabled={saving}>
        {saving ? 'Saving…' : 'Save'}
      </button>
    </div>
  )
}
```

**Checklist**

- [ ] Update the model + `to_dict()`
- [ ] Migrate or reset the DB
- [ ] Add the endpoint + validate input
- [ ] Write a test, make it pass
- [ ] Add a function to `endpoints.js`
- [ ] Call it from a component, handling loading/error
- [ ] Use CSS variables so both themes work

---

## 8. API reference

Every endpoint is prefixed with `/api` and requires `Authorization: Bearer
<token>` unless marked 🔓.

### Authentication

| Method | Path                        | Description                       |
| ------ | ---------------------------- | ----------------------------------- |
| POST   | `/auth/register` 🔓          | register -> returns user + token   |
| POST   | `/auth/login` 🔓             | sign in (username or email)         |
| GET    | `/auth/me`                   | the current user                    |
| POST   | `/auth/forgot-password` 🔓   | start the forgot-password flow      |
| POST   | `/auth/verify-pin` 🔓        | verify a PIN -> returns `resetToken` |
| POST   | `/auth/verify-code` 🔓       | verify a 4-digit code -> `resetToken` |
| POST   | `/auth/reset-password` 🔓    | set a new password using `resetToken` |

<details>
<summary>Example: register</summary>

```http
POST /api/auth/register
{ "username": "jsmith", "email": "j@ex.com",
  "password": "secret123", "confirmPassword": "secret123", "pin": "1234" }

201 Created
{ "user": { "id": 3, "username": "jsmith", "hasPin": true },
  "accessToken": "eyJhbGci..." }
```
</details>

### Dashboard & status

| Method | Path         | Description                                       |
| ------ | ------------ | ---------------------------------------------------- |
| GET    | `/dashboard` | all of the home page's stats (computed live from the DB) |
| GET    | `/status`    | line status, diagnostics, root cause, AI recommendation |
| GET    | `/health` 🔓 | check the backend is running                         |

### Defects

| Method | Path                    | Description                                   |
| ------ | ------------------------ | ------------------------------------------------ |
| GET    | `/defects`               | list + search/filter/paginate                    |
| GET    | `/defects/summary`       | the 4 summary numbers                            |
| PATCH  | `/defects/{id}/review`   | set status to PENDING/CONFIRMED/REJECTED         |
| GET    | `/defects/export.csv`    | download CSV of the currently filtered results   |

**Query parameters for `/defects`**

| Parameter  | Accepted values                              | Example              |
| ---------- | --------------------------------------------- | --------------------- |
| `q`        | search by board ID / type / reviewer          | `?q=PCB-1234`         |
| `type`     | `SCRATCH` `CRACK` `DENT` `VOID` … or `ALL`    | `?type=CRACK`         |
| `severity` | `LOW` `MEDIUM` `HIGH` `CRITICAL` or `ALL`     | `?severity=CRITICAL`  |
| `status`   | `PENDING` `CONFIRMED` `REJECTED` or `ALL`     | `?status=PENDING`     |
| `page`     | page number (starts at 1)                     | `?page=2`              |
| `perPage`  | items per page (1-200, default 25)             | `?perPage=50`          |

### Inspections

| Method | Path                     | Description                                  |
| ------ | ------------------------- | ----------------------------------------------- |
| POST   | `/inspections/upload`    | upload an image -> run defect detection (multipart) |
| GET    | `/uploads/{filename}` 🔓 | serve an uploaded image                          |

Accepts `.png .jpg .jpeg .tif .tiff .bmp`, max 16 MB.

### AI Control

| Method | Path               | Description                            |
| ------ | ------------------- | ---------------------------------------- |
| GET    | `/ai/config`        | model config + metrics                   |
| PUT    | `/ai/config`        | update thresholds and toggles            |
| GET    | `/ai/feedback`      | feedback queue (filter with `?status=`)  |
| POST   | `/ai/feedback`      | record a human correction                |
| POST   | `/ai/retrain`       | trigger a retrain from the queue         |
| GET    | `/ai/distribution`  | compare AI-predicted vs human-corrected counts |

---

## 9. Troubleshooting

### `Could not reach the server. Please check that the Backend is running.`

The Backend isn't running, or is running on a different port.

```bash
curl http://127.0.0.1:5000/api/health     # should return {"status":"ok"}
cd Backend && python wsgi.py
```

### `(2003, "Can't connect to MySQL server on '127.0.0.1'")`

XAMPP's MySQL isn't running. Open the XAMPP Control Panel and click **Start**
next to MySQL. If it won't start, another process may already be using port
3306 (a previous MySQL install, or a service) — stop that other process or
change `DB_PORT` in `.env` and in XAMPP's `my.ini` to match.

### `Unknown database 'visioai'`

The database hasn't been created yet.

```bash
cd Backend
flask --app wsgi create-db
flask --app wsgi init-db
```

### `CORS policy: No 'Access-Control-Allow-Origin' header`

- **In dev:** you normally shouldn't see this, since the proxy handles it —
  if you do, some code is calling a full URL (`http://localhost:5000/...`)
  instead of `/api/...`. Check that `VITE_API_BASE_URL` isn't set in `.env`,
  and **restart** `npm run dev` after editing `vite.config.js` (Vite doesn't
  hot-reload its own config file).
- **In production:** add the Frontend's domain to `CORS_ORIGINS` in the
  Backend's `.env`.

### Getting bounced to `/login` on repeat, even right after logging in

```javascript
// check in DevTools Console
localStorage.getItem('visioai_token')   // should be a long string
```

- `null` -> login didn't actually succeed; check the Network tab for what
  `/api/auth/login` returned
- a token exists but you still get bounced -> it expired (12h) or
  `JWT_SECRET_KEY` changed after the token was issued -> sign in again

### `no such table: users` / `Table 'visioai.users' doesn't exist`

The tables haven't been created yet.

```bash
cd Backend
flask --app wsgi create-db   # MySQL/XAMPP only — creates the database itself
flask --app wsgi init-db
flask --app wsgi seed-db --reset
```

### The page doesn't switch with the light/dark theme

Some CSS is hardcoding a color instead of using a variable. Find it with:

```bash
grep -rn "background:\s*#" Frontend/src/pages/
```

Then change it to `var(--panel)` / `var(--bg)` / `var(--text)`.

### `InsecureKeyLengthWarning` when running tests

`JWT_SECRET_KEY` is shorter than 32 characters. Generate a new one with:

```bash
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

### Backend changes don't show up in the app

- The Flask dev server reloads itself when a `.py` file changes — check the
  terminal for `Restarting`
- If it doesn't, press `Ctrl+C` and run `python wsgi.py` again
- The Dashboard refetches every 30 seconds — wait a moment or refresh the page
