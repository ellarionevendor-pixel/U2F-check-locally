
"use strict";

/* ------------------------------------------------------------------ */
/* Elements                                                           */
/* ------------------------------------------------------------------ */
const $ = (id) => document.getElementById(id);

const stage = $("stage");
const statusTitle = $("statusTitle");
const statusDetail = $("statusDetail");
const modeTabs = $("modeTabs");
const signupExtra = $("signupExtra");
const VIEWS = ["auth", "loginkey", "offerkey", "dash"];

/* ------------------------------------------------------------------ */
/* UI state                                                           */
/* ------------------------------------------------------------------ */
function replay(el) {
    el.classList.remove("swap");
    void el.offsetWidth; // restart the CSS animation
    el.classList.add("swap");
}

// state: idle | waiting | working | success | error
function setState(state, title, detail = "") {
    stage.dataset.state = state;
    statusTitle.textContent = title;
    statusDetail.textContent = detail;
    replay(statusTitle);
    replay(statusDetail);
}

function showView(name) {
    VIEWS.forEach((v) => $("view-" + v).classList.toggle("active", v === name));
}

function setBusy(busy) {
    document
        .querySelectorAll(".btn, .tab, .pw-toggle, .key-remove")
        .forEach((el) => (el.disabled = busy));
    $("authFields").disabled = busy;
}

/* ------------------------------------------------------------------ */
/* Helpers                                                            */
/* ------------------------------------------------------------------ */
function decodeBase64URL(value) {
    const base64 = value
        .replace(/-/g, "+")
        .replace(/_/g, "/")
        .padEnd(Math.ceil(value.length / 4) * 4, "=");
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
}

function encodeBase64URL(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function api(url, data, method = "POST") {
    const options = { method, credentials: "same-origin" };
    if (method !== "GET") {
        options.headers = { "Content-Type": "application/json" };
        options.body = JSON.stringify(data === undefined ? {} : data);
    }
    const response = await fetch(url, options);

    let result;
    try {
        result = await response.json();
    } catch (e) {
        throw new Error(`HTTP ${response.status} (invalid JSON response)`);
    }
    if (!response.ok) throw new Error(result.error || `HTTP ${response.status}`);
    return result;
}

function prepareCreationOptions(options) {
    const publicKey = options.publicKey;
    publicKey.challenge = decodeBase64URL(publicKey.challenge);
    publicKey.user.id = decodeBase64URL(publicKey.user.id);
    if (publicKey.excludeCredentials) {
        publicKey.excludeCredentials = publicKey.excludeCredentials.map((item) => ({
            ...item,
            id: decodeBase64URL(item.id),
        }));
    }
    return publicKey;
}

function prepareRequestOptions(options) {
    const publicKey = options.publicKey;
    publicKey.challenge = decodeBase64URL(publicKey.challenge);
    if (publicKey.allowCredentials) {
        publicKey.allowCredentials = publicKey.allowCredentials.map((item) => ({
            ...item,
            id: decodeBase64URL(item.id),
        }));
    }
    return publicKey;
}

function serializeCredential(credential) {
    // Modern browsers provide the exact WebAuthn JSON format.
    if (typeof credential.toJSON === "function") return credential.toJSON();

    const response = credential.response;
    const result = {
        id: credential.id,
        rawId: encodeBase64URL(credential.rawId),
        type: credential.type,
        response: {},
        clientExtensionResults: credential.getClientExtensionResults
            ? credential.getClientExtensionResults()
            : {},
    };
    if (credential.authenticatorAttachment) {
        result.authenticatorAttachment = credential.authenticatorAttachment;
    }
    for (const key of ["clientDataJSON", "attestationObject", "authenticatorData", "signature", "userHandle"]) {
        if (response[key]) result.response[key] = encodeBase64URL(response[key]);
    }
    if (typeof response.getTransports === "function") {
        result.response.transports = response.getTransports();
    }
    return result;
}

function describeError(error) {
    switch (error.name) {
        case "NotAllowedError":
            return "The prompt was cancelled, timed out, or the browser could not find/use a security key.\n" + error.message;
        case "InvalidStateError":
            return "This key is already registered on your account.";
        case "SecurityError":
            return "Origin/RP ID mismatch. Open http://localhost:5000 (not 127.0.0.1).\n" + error.message;
        case "NotSupportedError":
            return "The key doesn't support the requested algorithms.\n" + error.message;
        default:
            return error.message;
    }
}

/* Run a full WebAuthn "get" round-trip against the given endpoints. */
async function keyAssertion(beginUrl, completeUrl) {
    setState("working", "Contacting server…", "Requesting a challenge.");
    const options = await api(beginUrl);

    setState("waiting", "Touch your key", "Touch your security key when it blinks.");
    const credential = await navigator.credentials.get({
        publicKey: prepareRequestOptions(options),
    });
    if (!credential) throw new Error("No credential was returned.");

    setState("working", "Verifying…", "Checking the signature.");
    return api(completeUrl, serializeCredential(credential));
}

/* ------------------------------------------------------------------ */
/* Sign in / create account                                           */
/* ------------------------------------------------------------------ */
let mode = "login";

function setMode(next) {
    mode = next;
    modeTabs.dataset.active = next;
    modeTabs.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.dataset.mode === next));
    signupExtra.classList.toggle("open", next === "signup");
    signupExtra.inert = next !== "signup";
    $("submitButton").textContent = next === "signup" ? "Create account" : "Sign in";
    $("password").autocomplete = next === "signup" ? "new-password" : "current-password";
    setState(
        "idle",
        next === "signup" ? "Create your account" : "Welcome back",
        next === "signup"
            ? "Pick an account name and password. A security key is optional."
            : "Sign in with your password. If your account has a key, you'll touch it next."
    );
}

async function submitAuth(event) {
    event.preventDefault();

    const username = $("username").value.trim().toLowerCase();
    const password = $("password").value;

    if (mode === "signup") {
        if (!/^[a-z0-9_.-]{3,32}$/.test(username)) {
            return setState("error", "Check account name", "Use 3–32 characters: a–z, 0–9, dot, dash or underscore.");
        }
        if (password.length < 8) {
            return setState("error", "Password too short", "Use at least 8 characters.");
        }
        if (password !== $("confirm").value) {
            return setState("error", "Passwords don't match", "Type the same password twice.");
        }
    } else if (!username || !password) {
        return setState("error", "Missing details", "Enter your account name and password.");
    }

    setBusy(true);
    try {
        setState("working", mode === "signup" ? "Creating account…" : "Signing in…");
        const result = await api(mode === "signup" ? "/api/signup" : "/api/login", { username, password });

        $("password").value = "";
        $("confirm").value = "";

        if (mode === "signup") {
            setState("success", "Account created", "Add a security key for extra protection — it's optional.");
            showView("offerkey");
        } else if (result.state === "pending") {
            setState("idle", "Password accepted", "Touch your security key to finish signing in.");
            showView("loginkey");
        } else {
            setState("success", "Signed in", "Welcome, " + username + ".");
            await refreshDash();
        }
    } catch (error) {
        setState("error", mode === "signup" ? "Sign-up failed" : "Sign-in failed", error.message);
    } finally {
        setBusy(false);
    }
}

async function loginWithKey() {
    setBusy(true);
    try {
        await keyAssertion("/api/login/key/begin", "/api/login/key/complete");
        setState("success", "Signed in", "Security key verified.");
        await refreshDash();
    } catch (error) {
        setState("error", "Key check failed", describeError(error));
    } finally {
        setBusy(false);
    }
}

async function logout() {
    setBusy(true);
    try {
        await api("/api/logout");
        showView("auth");
        setMode("login");
        setState("idle", "Signed out", "See you soon.");
    } catch (error) {
        setState("error", "Sign-out failed", error.message);
    } finally {
        setBusy(false);
    }
}

/* ------------------------------------------------------------------ */
/* Security keys                                                      */
/* ------------------------------------------------------------------ */
async function addKey() {
    setBusy(true);
    try {
        setState("working", "Contacting server…", "Requesting a registration challenge.");
        const options = await api("/api/keys/register/begin");

        setState("waiting", "Touch your key", "Follow your browser's security-key prompt.");
        const credential = await navigator.credentials.create({
            publicKey: prepareCreationOptions(options),
        });
        if (!credential) throw new Error("No credential was returned.");

        setState("working", "Verifying…", "Checking the response from your key.");
        const result = await api("/api/keys/register/complete", serializeCredential(credential));

        setState("success", "Key added", result.message + "\nID: " + result.credential_id.slice(0, 24) + "…");
        await refreshDash();
    } catch (error) {
        setState("error", "Could not add key", describeError(error));
    } finally {
        setBusy(false);
    }
}

async function testKey() {
    setBusy(true);
    try {
        const result = await keyAssertion("/api/keys/test/begin", "/api/keys/test/complete");
        setState("success", "Key works", result.message);
        await refreshDash();
    } catch (error) {
        setState("error", "Key test failed", describeError(error));
    } finally {
        setBusy(false);
    }
}

/* ------------------------------------------------------------------ */
/* Dashboard                                                          */
/* ------------------------------------------------------------------ */
function countUp(el, target, duration = 700) {
    const start = performance.now();
    function frame(now) {
        const t = Math.min((now - start) / duration, 1);
        el.textContent = Math.round(target * (1 - Math.pow(1 - t, 3)));
        if (t < 1) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
}

function formatDate(seconds) {
    return new Date(seconds * 1000).toLocaleDateString([], { dateStyle: "medium" });
}

function formatTime(seconds) {
    return new Date(seconds * 1000).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}

function relativeTime(seconds) {
    const diff = Math.round(seconds - Date.now() / 1000);
    const abs = Math.abs(diff);
    const rtf = new Intl.RelativeTimeFormat([], { numeric: "auto" });
    if (abs < 60) return rtf.format(diff, "second");
    if (abs < 3600) return rtf.format(Math.round(diff / 60), "minute");
    if (abs < 86400) return rtf.format(Math.round(diff / 3600), "hour");
    return rtf.format(Math.round(diff / 86400), "day");
}

const KEY_SVG =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="7.5" cy="15.5" r="5.5"/>' +
    '<path d="m21 2-9.6 9.6M15.5 7.5l3 3L22 7l-3-3"/></svg>';

function buildKeyItem(key, index) {
    const li = document.createElement("li");
    li.className = "key-item";
    li.style.setProperty("--i", index);

    const badge = document.createElement("div");
    badge.className = "key-badge";
    badge.innerHTML = KEY_SVG; // static markup only

    const info = document.createElement("div");
    info.className = "key-info";

    const title = document.createElement("div");
    title.className = "key-title";
    title.textContent = "Security key #" + (index + 1);

    const meta = document.createElement("div");
    meta.className = "key-meta";
    meta.textContent =
        "Added " + formatTime(key.created) +
        " · Used " + (key.last_used ? relativeTime(key.last_used) : "never");
    meta.title = key.id;

    info.append(title, meta);

    const remove = document.createElement("button");
    remove.className = "key-remove";
    remove.textContent = "Remove";

    let timer = null;
    remove.addEventListener("click", async () => {
        if (!remove.classList.contains("confirm")) {
            remove.classList.add("confirm");
            remove.textContent = "Sure?";
            timer = setTimeout(() => {
                remove.classList.remove("confirm");
                remove.textContent = "Remove";
            }, 3000);
            return;
        }
        clearTimeout(timer);
        try {
            await api("/api/keys/delete", { id: key.id });
            li.classList.add("removing");
            li.addEventListener("animationend", refreshDash, { once: true });
        } catch (error) {
            setState("error", "Could not remove key", error.message);
        }
    });

    li.append(badge, info, remove);
    return li;
}

function renderDash(user) {
    $("avatar").textContent = user.name.charAt(0).toUpperCase();
    $("profileName").textContent = user.name;
    $("profileSince").textContent = "Member since " + formatDate(user.created);

    countUp($("statKeys"), user.keys.length);

    const twoStep = $("statTwoStep");
    twoStep.textContent = user.two_step ? "On" : "Off";
    twoStep.classList.toggle("on", user.two_step);

    $("keyList").replaceChildren(...user.keys.map(buildKeyItem));
    $("emptyKeys").hidden = user.keys.length > 0;
    $("testKeyButton").hidden = user.keys.length === 0;
    $("addKeyButton").textContent = user.keys.length ? "Add another key" : "Add security key";
}

async function refreshDash() {
    const me = await api("/api/me", undefined, "GET");
    if (me.state === "authenticated") {
        renderDash(me.user);
        showView("dash");
    } else {
        showView("auth");
    }
}

/* ------------------------------------------------------------------ */
/* Init                                                               */
/* ------------------------------------------------------------------ */
modeTabs.querySelectorAll(".tab").forEach((t) =>
    t.addEventListener("click", () => setMode(t.dataset.mode))
);

$("authForm").addEventListener("submit", submitAuth);

$("togglePw").addEventListener("click", () => {
    const input = $("password");
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    $("confirm").type = show ? "text" : "password";
    $("togglePw").textContent = show ? "Hide" : "Show";
});

$("loginKeyButton").addEventListener("click", loginWithKey);
$("loginKeyCancel").addEventListener("click", logout);
$("offerAddButton").addEventListener("click", addKey);
$("offerSkipButton").addEventListener("click", async () => {
    setState("idle", "All set", "You can add a security key any time from your profile.");
    await refreshDash();
});
$("addKeyButton").addEventListener("click", addKey);
$("testKeyButton").addEventListener("click", testKey);
$("logoutButton").addEventListener("click", logout);

async function init() {
    const webauthnOk = window.isSecureContext && window.PublicKeyCredential && navigator.credentials;
    if (!webauthnOk) {
        $("addKeyButton").disabled = true;
        $("offerAddButton").disabled = true;
    }

    try {
        const me = await api("/api/me", undefined, "GET");
        if (me.state === "authenticated") {
            setState("idle", "Welcome back", "You're signed in as " + me.user.name + ".");
            renderDash(me.user);
            showView("dash");
        } else if (me.state === "pending") {
            setState("idle", "Almost there", "Touch your security key to finish signing in.");
            showView("loginkey");
        } else {
            showView("auth");
        }
    } catch (error) {
        showView("auth");
        setState("error", "Server unreachable", error.message);
    }

    if (!webauthnOk) {
        setState("error", "WebAuthn unavailable", "Security keys need a supported browser and localhost/HTTPS. Password accounts still work.");
    }
}

init();
