import json
import logging
import re
import secrets
import threading
import time
from pathlib import Path

from flask import Flask, Response, jsonify, render_template, request, session
from fido2.server import Fido2Server
from fido2.utils import websafe_encode
from fido2.webauthn import AttestedCredentialData
from werkzeug.exceptions import HTTPException
from werkzeug.security import check_password_hash, generate_password_hash

BASE = Path(__file__).parent
USERS_FILE = BASE / "users.json"
SECRET_FILE = BASE / ".secret_key"

logging.basicConfig(level=logging.INFO)


def load_secret():
    """Persistent random session secret (so logins survive restarts)."""
    if SECRET_FILE.exists():
        return SECRET_FILE.read_text().strip()
    key = secrets.token_hex(32)
    SECRET_FILE.write_text(key)
    try:
        SECRET_FILE.chmod(0o600)
    except OSError:
        pass
    return key


app = Flask(__name__)
app.config.update(
    SECRET_KEY=load_secret(),
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Lax",
)

# Local development only. Open http://localhost:5000 (NOT 127.0.0.1).
RP_ID = "localhost"
RP_NAME = "KeyLab"
ORIGIN = "http://localhost:5000"

server = Fido2Server(
    {"id": RP_ID, "name": RP_NAME},
    verify_origin=lambda origin: origin == ORIGIN,
    verify_top_origin=lambda top_origin: False,  # reject cross-origin use
)

# ---------------------------------------------------------------------------
# Storage
# users[name] = {
#   "pw_hash": str, "user_id": hex, "created": float,
#   "keys": [{"id": str, "data": hex, "created": float, "last_used": float|None}]
# }
# ---------------------------------------------------------------------------
lock = threading.RLock()


def load_users():
    if USERS_FILE.exists():
        try:
            return json.loads(USERS_FILE.read_text())
        except Exception:
            app.logger.exception("Could not read %s, starting empty", USERS_FILE)
    return {}


def save_users():
    tmp = USERS_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(users, indent=2))
    tmp.replace(USERS_FILE)


users = load_users()

# In-memory WebAuthn challenges, keyed by (session id, purpose).
PENDING = {}

# Very small brute-force throttle: 5 failures / 60 s per (ip, name).
FAILS = {}
MAX_FAILS, WINDOW = 5, 60
DUMMY_HASH = generate_password_hash("not-a-real-password")

NAME_RE = re.compile(r"^[a-z0-9_.-]{3,32}$")


# ---------------------------------------------------------------------------
# Errors / helpers
# ---------------------------------------------------------------------------
class ApiError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.message = message
        self.status = status


@app.errorhandler(Exception)
def on_error(exc):
    if isinstance(exc, ApiError):
        return jsonify({"error": exc.message}), exc.status
    if isinstance(exc, HTTPException):
        return jsonify({"error": exc.description}), exc.code
    app.logger.exception("Unhandled error")
    return jsonify({"error": str(exc)}), 500


def body():
    # Requires Content-Type: application/json (blocks simple cross-site form posts).
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise ApiError("Expected a JSON object", 415)
    return data


def norm_name(value):
    return str(value or "").strip().lower()


def sid():
    if "sid" not in session:
        session["sid"] = secrets.token_hex(16)
    return session["sid"]


def put_state(kind, state):
    PENDING[(sid(), kind)] = state


def pop_state(kind):
    state = PENDING.pop((sid(), kind), None)
    if state is None:
        raise ApiError("No pending request, please try again", 400)
    return state


def throttle_key(name):
    return f"{request.remote_addr}|{name}"


def is_throttled(name):
    key, now = throttle_key(name), time.time()
    FAILS[key] = [t for t in FAILS.get(key, []) if now - t < WINDOW]
    return len(FAILS[key]) >= MAX_FAILS


def note_failure(name):
    FAILS.setdefault(throttle_key(name), []).append(time.time())


def current():
    """Return (name, user) for the fully signed-in session user."""
    name = session.get("user")
    user = users.get(name) if name else None
    if not user:
        raise ApiError("Not signed in", 401)
    return name, user


def user_creds(user):
    return [AttestedCredentialData(bytes.fromhex(k["data"])) for k in user["keys"]]


def fido_user(name, user):
    return {"id": bytes.fromhex(user["user_id"]), "name": name, "displayName": name}


def public_user(name, user):
    return {
        "name": name,
        "created": user["created"],
        "two_step": bool(user["keys"]),
        "keys": [
            {"id": k["id"], "created": k["created"], "last_used": k["last_used"]}
            for k in user["keys"]
        ],
    }


def key_auth_begin(user, kind):
    if not user["keys"]:
        raise ApiError("This account has no security keys", 400)
    options, state = server.authenticate_begin(
        credentials=user_creds(user),
        user_verification="preferred",
    )
    put_state(kind, state)
    return jsonify(dict(options))


def key_auth_complete(user, kind, data):
    state = pop_state(kind)
    try:
        server.authenticate_complete(state, user_creds(user), data)
    except Exception as exc:
        app.logger.exception("Key verification failed")
        raise ApiError(str(exc) or "Verification failed", 400)
    used = data.get("id")
    for k in user["keys"]:
        if k["id"] == used:
            k["last_used"] = time.time()
    save_users()


# ---------------------------------------------------------------------------
# Pages
# ---------------------------------------------------------------------------
@app.route("/")
def index():
    return render_template("index.html")


@app.route("/favicon.ico")
def favicon():
    return Response(status=204)


# ---------------------------------------------------------------------------
# Session / account
# ---------------------------------------------------------------------------
@app.route("/api/me")
def me():
    name = session.get("user")
    if name and name in users:
        return jsonify({"state": "authenticated", "user": public_user(name, users[name])})
    pending = session.get("pending")
    if pending and pending in users:
        return jsonify({"state": "pending", "username": pending})
    return jsonify({"state": "anonymous"})


@app.route("/api/signup", methods=["POST"])
def signup():
    data = body()
    name = norm_name(data.get("username"))
    password = str(data.get("password") or "")

    if not NAME_RE.match(name):
        raise ApiError("Account name must be 3-32 characters: a-z, 0-9, dot, dash, underscore.")
    if not 8 <= len(password) <= 128:
        raise ApiError("Password must be 8-128 characters.")

    with lock:
        if name in users:
            raise ApiError("That account name is already taken.", 409)
        users[name] = {
            "pw_hash": generate_password_hash(password),
            "user_id": secrets.token_hex(16),
            "created": time.time(),
            "keys": [],
        }
        save_users()

    session.clear()
    session["user"] = name
    app.logger.info("Account created: %s", name)
    return jsonify({"state": "authenticated"})


@app.route("/api/login", methods=["POST"])
def login():
    data = body()
    name = norm_name(data.get("username"))
    password = str(data.get("password") or "")

    if is_throttled(name):
        raise ApiError("Too many attempts. Wait a minute and try again.", 429)

    user = users.get(name)
    # Always run a hash check so timing doesn't reveal whether the name exists.
    valid = check_password_hash(user["pw_hash"] if user else DUMMY_HASH, password)
    if not user or not valid:
        note_failure(name)
        raise ApiError("Invalid account name or password.", 401)

    session.clear()
    if user["keys"]:
        session["pending"] = name  # password OK, security key still required
        return jsonify({"state": "pending"})

    session["user"] = name
    return jsonify({"state": "authenticated"})


@app.route("/api/login/key/begin", methods=["POST"])
def login_key_begin():
    name = session.get("pending")
    if not name or name not in users:
        raise ApiError("Enter your password first", 401)
    return key_auth_begin(users[name], "login")


@app.route("/api/login/key/complete", methods=["POST"])
def login_key_complete():
    name = session.get("pending")
    if not name or name not in users:
        raise ApiError("Enter your password first", 401)
    if is_throttled(name):
        raise ApiError("Too many attempts. Wait a minute and try again.", 429)
    try:
        with lock:
            key_auth_complete(users[name], "login", body())
    except ApiError:
        note_failure(name)
        raise
    session.clear()
    session["user"] = name
    return jsonify({"state": "authenticated"})


@app.route("/api/logout", methods=["POST"])
def logout():
    PENDING.pop((session.get("sid"), "login"), None)
    session.clear()
    return jsonify({"state": "anonymous"})


# ---------------------------------------------------------------------------
# Security keys (signed-in users)
# ---------------------------------------------------------------------------
@app.route("/api/keys/register/begin", methods=["POST"])
def key_register_begin():
    name, user = current()
    options, state = server.register_begin(
        user=fido_user(name, user),
        credentials=user_creds(user),  # becomes excludeCredentials
        user_verification="preferred",
    )
    put_state("register", state)
    return jsonify(dict(options))


@app.route("/api/keys/register/complete", methods=["POST"])
def key_register_complete():
    name, user = current()
    state = pop_state("register")
    try:
        auth_data = server.register_complete(state, body())
    except Exception as exc:
        app.logger.exception("Registration failed")
        raise ApiError(str(exc) or "Registration failed", 400)

    credential = auth_data.credential_data
    if credential is None:
        raise ApiError("No credential data returned", 400)

    key_id = websafe_encode(credential.credential_id)
    with lock:
        if not any(k["id"] == key_id for k in user["keys"]):
            user["keys"].append({
                "id": key_id,
                "data": bytes(credential).hex(),
                "created": time.time(),
                "last_used": None,
            })
            save_users()
    app.logger.info("Key registered for %s: %s", name, key_id)
    return jsonify({"success": True, "message": "Security key added", "credential_id": key_id})


@app.route("/api/keys/test/begin", methods=["POST"])
def key_test_begin():
    _, user = current()
    return key_auth_begin(user, "test")


@app.route("/api/keys/test/complete", methods=["POST"])
def key_test_complete():
    _, user = current()
    with lock:
        key_auth_complete(user, "test", body())
    return jsonify({"success": True, "message": "Security key verified"})


@app.route("/api/keys/delete", methods=["POST"])
def key_delete():
    _, user = current()
    key_id = body().get("id")
    with lock:
        before = len(user["keys"])
        user["keys"] = [k for k in user["keys"] if k["id"] != key_id]
        if len(user["keys"]) == before:
            raise ApiError("Key not found", 404)
        save_users()
    return jsonify({"success": True, "message": "Key removed"})


if __name__ == "__main__":
    app.run(host="localhost", port=5000, debug=False)
