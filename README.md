# U2F-check-locally

**A lightweight local WebAuthn playground for testing security-key registration and authentication.**

U2F-check-locally (KeyLab) is a small Flask web application that lets you create local accounts, register hardware security keys, and experiment with password and security-key authentication through a simple browser interface.

The project was created for local testing and experimentation. It provides an easy way to explore how security keys work in a real browser without setting up an external authentication service.

## Features

- **Local account management** – Create an account and sign in using a username and password.
- **Password protection** – Passwords are stored as hashes using Werkzeug's password-hashing utilities.
- **Optional security-key registration** – Add a compatible security key immediately after creating an account, or later from your profile.
- **Browser-based registration** – Register keys through the browser's built-in WebAuthn interface.
- **Two-step sign-in** – Accounts with registered security keys require both a password and a successful security-key authentication.
- **Security-key testing** – Test a registered key directly from the dashboard without signing out.
- **Multiple security keys** – Register more than one security key for the same account.
- **Key management** – View registered keys, check when they were added and last used, and remove them.
- **Persistent local storage** – Account information and registered credentials survive application restarts.
- **Local-only operation** – Runs on `localhost` without an external database or authentication provider.

## User interface

KeyLab provides a graphical interface for managing accounts and security keys.

### 1. Create an account

<text color="secondary" size="sm">Sign-up and sign-in screen</text>

- Switch between **Sign in** and **Create account**.
- Choose an account name and password.
- Confirm your password when creating an account.
- Password visibility can be toggled using the Show/Hide button.

Account names must contain 3–32 characters and use lowercase letters, numbers, dots, dashes, or underscores. Passwords must contain 8–128 characters.

### 2. Add a security key after registration

<text color="secondary" size="sm">Account creation confirmation</text>

After successfully creating an account, KeyLab displays an account-created confirmation screen.

You have two choices:

- **Add a security key** – Start registering a hardware security key immediately.
- **Skip for now** – Continue to your account dashboard and add a key later.

Security-key registration is optional. You can use KeyLab with just a username and password.

### 3. Register a security key

When you select **Add a security key**, KeyLab starts the WebAuthn registration process.

1. The application prepares a registration request.
2. Your browser opens its native security-key prompt.
3. Follow the browser instructions and interact with your security key.
4. KeyLab verifies the registration response.
5. Once registration succeeds, the key is saved to your account.

The application displays the registration result and updates your dashboard.

### 4. Account dashboard

After signing in, you can manage your account from the dashboard.

The dashboard displays:

- Your account name.
- Account creation date.
- Number of registered security keys.
- Whether two-step sign-in is enabled.
- Your registered security keys.

For each registered key, the interface displays its registration date and the time it was last successfully used.

Available actions:

- **Add security key** – Register another key.
- **Test key** – Check whether a registered key can authenticate successfully.
- **Remove** – Remove a registered key from your account. A confirmation step helps prevent accidental removal.
- **Sign out** – End your current session.

### 5. Sign in with a security key

If your account has at least one registered security key, signing in requires an additional verification step.

1. Enter your account name and password.
2. After the password is accepted, KeyLab asks you to complete security-key verification.
3. Select **Use security key**.
4. Follow the browser prompt and interact with your registered key.
5. Once verification succeeds, you are signed in.

Accounts without registered security keys can sign in using only their password.

## Requirements

- Python 3.9 or newer (depending on the installed `fido2` version).
- A modern browser with WebAuthn support.
- A compatible hardware security key or authenticator (optional for account creation, required for key testing).
- Windows, macOS, or Linux.

**Important:** WebAuthn requires a secure context. This application is configured specifically for:

`http://localhost:5000`

Always access it through `localhost`, not `127.0.0.1`, because the relying party ID and allowed origin are explicitly configured.

## Installation and quick start

Clone the repository:

```bash
git clone https://github.com/ellarionevendor-pixel/U2F-check-locally.git
cd U2F-check-locally
```

Create a virtual environment:

```bash
python3 -m venv .venv
```

Activate it:

**macOS / Linux**

```bash
source .venv/bin/activate
```

**Windows (PowerShell)**

```powershell
.venv\Scripts\Activate.ps1
```

Install the dependencies:

```bash
pip install --upgrade pip
pip install flask fido2
```

Start the application:

```bash
python3 app.py
```

Open the application in your browser:

**http://localhost:5000**

Create an account and start experimenting with security keys!

## Project structure

```text
U2F-check-locally/
│
├── app.py                  # Flask backend and WebAuthn logic
├── users.json              # Local account and credential storage
├── .secret_key             # Persistent Flask session secret
│
├── templates/
│   └── index.html          # Main application interface
│
├── static/
│   ├── app.js              # Frontend logic and WebAuthn interactions
│   └── style.css           # Application styling
│
└── .venv/                  # Python virtual environment
```

`users.json` and `.secret_key` are generated automatically when needed.

## Data storage

KeyLab uses local JSON-based storage instead of an external database.

### `users.json`

Stores local account information and registered security-key credentials.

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

### `.secret_key`

Contains the persistent random secret used by Flask to sign session cookies.

It is generated automatically on the first application startup.

## Security considerations and limitations

This project is intended for local development, learning, and experimentation.

It is **not production-ready**.

Current implementation details and limitations:

- Accounts and credentials are stored in a local JSON file rather than a database.
- WebAuthn challenges and failed-login counters are kept in application memory and are lost when the application restarts.
- Login throttling is a simple in-memory mechanism: five failures per 60 seconds for each IP/account combination.
- Passwords are hashed using Werkzeug's password-hashing utilities.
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
- **JavaScript** – Frontend logic and browser interactions.
- **Web Authentication API (WebAuthn)** – Browser API for interacting with authenticators.
- **HTML / CSS** – User interface.

## Purpose

The main goal of this project is to provide a simple environment for experimenting with WebAuthn and understanding how hardware security keys interact with a web application.

It can be useful for developers who want to:

- Understand WebAuthn registration and authentication.
- Experiment with hardware security keys.
- Learn how authentication challenges and credential verification work.
- Test password and security-key authentication flows.
- Explore the integration between browser WebAuthn APIs and a Python backend.

This is a small personal experiment, not a commercial product or a production-ready authentication platform. Feel free to explore the code, experiment with it, or adapt it for your own testing.

**Have fun experimenting with your security keys!**