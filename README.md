# U2F-check-locally

**A lightweight local WebAuthn playground for testing security-key registration and authentication.**

U2F-check-locally (KeyLab) is a small Flask web application that lets you create local accounts, register hardware security keys, and test password + security-key authentication flows using WebAuthn.

It is designed for local development and experimentation, so you can explore how security keys work in a real browser without setting up an external authentication service.

## Features

- **Local account management** – Create accounts and sign in using a username and password.
- **Password hashing** – Passwords are stored as hashes using Werkzeug's password-hashing utilities.
- **Security-key registration** – Register WebAuthn-compatible hardware security keys.
- **Two-step authentication** – Optionally require a registered security key after password authentication.
- **Security-key verification** – Test whether a registered key can successfully authenticate.
- **Multiple security keys** – Register multiple keys for a single account.
- **Key management** – View registered keys, check their last-used timestamps, and remove them.
- **Persistent storage** – Accounts, credentials, and session secrets survive application restarts.
- **Local-only operation** – Runs on `localhost` without requiring an external database or authentication provider.

## How it works

The application uses the WebAuthn standard and the Python `fido2` library to communicate with security keys.

### 1. Account creation

1. Choose an account name and password.
2. The application validates the input.
3. The password is hashed before being stored.
4. A unique WebAuthn user ID is generated.
5. You are signed in automatically.

Security-key registration is optional and can be performed immediately or later.

### 2. Security-key registration

1. Sign in to your account.
2. Select **Add security key**.
3. The browser requests registration options from the Flask backend.
4. The backend generates a WebAuthn registration challenge.
5. The browser calls `navigator.credentials.create()`.
6. You interact with your security key.
7. The resulting credential is sent back to the backend.
8. The backend verifies the registration response and stores the credential data.

### 3. Sign-in with a security key

Once an account has at least one registered security key:

1. Enter your username and password.
2. After successful password authentication, the session enters a pending state.
3. Select **Use security key**.
4. The backend generates an authentication challenge.
5. The browser calls `navigator.credentials.get()`.
6. You interact with your security key.
7. The backend verifies the authentication response.
8. If verification succeeds, you are fully signed in.

### 4. Testing a registered key

From the dashboard, select **Test key** to perform a WebAuthn authentication round-trip without signing out.

This is useful for checking whether your registered security key is still working correctly.

## Requirements

- Python 3.9 or newer (depending on the installed `fido2` version).
- A modern browser with WebAuthn support.
- A WebAuthn-compatible security key or authenticator.
- macOS, Linux, or Windows.

**Important:** WebAuthn requires a secure context. This application is configured specifically for `http://localhost:5000`.

Always access it through `localhost`, not `127.0.0.1`, because the relying party ID and allowed origin are configured explicitly.

## Installation and quick start

Clone the repository:

```bash
git clone <repository-url>
cd U2F-check-locally
```

Create and activate a virtual environment:

```bash
python3 -m venv .venv
```

macOS / Linux:

```bash
source .venv/bin/activate
```

Windows (PowerShell):

```powershell
.venv\Scripts\Activate.ps1
```

Install dependencies:

```bash
pip install --upgrade pip
pip install flask fido2
```

Start the application:

```bash
python3 app.py
```

Open your browser:

**http://localhost:5000**

Create an account and start experimenting with security keys.

## Project structure

```text
U2F-check-locally/
│
├── app.py                  # Flask backend and WebAuthn logic
├── users.json              # Local account and credential storage
├── .secret_key             # Persistent Flask session secret
│
├── templates/
│   └── index.html          # Main application page
│
├── static/
│   ├── app.js              # Frontend logic and WebAuthn API calls
│   └── style.css           # Application styling
│
└── .venv/                  # Python virtual environment
```

`users.json` and `.secret_key` are generated automatically when needed.

## Data storage

The application uses local JSON-based storage instead of a database.

### users.json

Stores account information, including:

| Field | Description |
|---|---|
| `pw_hash` | Hashed account password |
| `user_id` | Unique WebAuthn user identifier |
| `created` | Account creation timestamp |
| `keys` | Registered security-key credentials |

Each registered key contains:

| Field | Description |
|---|---|
| `id` | WebAuthn credential identifier |
| `data` | Serialized credential data |
| `created` | Registration timestamp |
| `last_used` | Last successful authentication timestamp |

### .secret_key

Contains the persistent random secret used by Flask to sign session cookies.

It is generated automatically on the first application startup.

## API endpoints

The Flask backend exposes the following endpoints:

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/me` | Get current session state |
| POST | `/api/signup` | Create an account |
| POST | `/api/login` | Authenticate using a password |
| POST | `/api/logout` | Sign out |
| POST | `/api/login/key/begin` | Begin security-key authentication |
| POST | `/api/login/key/complete` | Complete security-key authentication |
| POST | `/api/keys/register/begin` | Begin security-key registration |
| POST | `/api/keys/register/complete` | Complete security-key registration |
| POST | `/api/keys/test/begin` | Begin security-key verification |
| POST | `/api/keys/test/complete` | Complete security-key verification |
| POST | `/api/keys/delete` | Remove a registered security key |

All POST endpoints expect JSON request bodies.

## Security considerations and limitations

This project is intended for local development, learning, and experimentation.

It is **not production-ready**.

Current implementation details and limitations:

- Accounts and credentials are stored in a local JSON file rather than a database.
- WebAuthn challenges and failed-login counters are kept in memory and are lost when the application restarts.
- Login throttling is a simple in-memory mechanism (five failures per 60 seconds per IP/account combination).
- Session cookies use `HttpOnly` and `SameSite=Lax`.
- The application uses a fixed relying party ID (`localhost`) and origin (`http://localhost:5000`).
- Cross-origin WebAuthn usage is explicitly rejected.
- There is no production deployment configuration, multi-process storage coordination, or comprehensive CSRF protection.

Do not expose this application directly to the internet or use it to protect real user accounts.

For production use, additional security controls, HTTPS configuration, persistent challenge management, robust rate limiting, and a proper database would be necessary.

## Technologies

- **Python** – Backend programming language.
- **Flask** – Web application framework.
- **python-fido2** – WebAuthn server implementation.
- **JavaScript** – Frontend application logic.
- **Web Authentication API (WebAuthn)** – Browser API for interacting with authenticators.
- **HTML / CSS** – User interface.

## Purpose

The main goal of this project is to provide a simple environment for experimenting with WebAuthn and understanding how hardware security keys interact with a web application.

It can be useful for developers who want to:

- Understand WebAuthn registration and authentication.
- Experiment with hardware security keys.
- Learn how challenges and credential verification work.
- Test password + security-key authentication flows.
- Explore the integration between browser WebAuthn APIs and a Python backend.