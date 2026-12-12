//! Sign in with Steam via the website + `titan-desktop://auth` deep link,
//! using a one-time code bound to this app (PKCE, RFC 7636 / RFC 8252).
//!
//! 1. `start_sign_in` creates a random `state` and a PKCE verifier (kept in
//!    memory) and opens `${site}/api/auth/steam/sign-in?callbackURL=
//!    titan-desktop://auth?state=<state>&codeChallenge=S256(verifier)`.
//! 2. After Steam OpenID the server redirects to
//!    `titan-desktop://auth?state=<state>&code=<one-time code>` — no session
//!    in the URL, so whoever else sees the link (other apps claiming the
//!    scheme, process lists, browser history) gets nothing usable.
//! 3. Links are ignored unless `state` matches the sign-in this app started.
//!    The app POSTs `{code, codeVerifier}` to `/api/auth/steam/desktop/
//!    exchange` and keeps only the session cookie pair(s) from the response,
//!    stored in the OS keyring together with the origin that issued them.

use std::time::{Duration, Instant};

use base64::Engine;
use reqwest::header::SET_COOKIE;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_opener::OpenerExt;

use crate::api;
use crate::error::{AppError, AppResult};
use crate::state::{AppState, PendingSignIn, Session};

pub const DEEP_LINK_SCHEME: &str = "titan-desktop";
/// Origin sent on API POSTs; matches the server's pinned trusted origin.
pub const DEEP_LINK_ORIGIN: &str = "titan-desktop://auth";
const CALLBACK_URL: &str = "titan-desktop://auth";
const EXCHANGE_PATH: &str = "/auth/steam/desktop/exchange";
const KEYRING_SERVICE: &str = "tf.titan.desktop";
const KEYRING_ACCOUNT: &str = "session";
/// How long a started sign-in accepts its callback.
const SIGN_IN_TTL: Duration = Duration::from_secs(10 * 60);

pub const EVENT_AUTH_CHANGED: &str = "auth://changed";
pub const EVENT_AUTH_ERROR: &str = "auth://error";

/// Extracts `name=value` pairs of Better Auth session cookies from a
/// (possibly comma-joined) `Set-Cookie` header value.
pub fn parse_session_cookies(set_cookie: &str) -> Option<String> {
    let mut pairs: Vec<String> = Vec::new();
    for part in set_cookie.split([';', ',']) {
        let Some((name, value)) = part.trim().split_once('=') else {
            continue;
        };
        let name = name.trim();
        let value = value.trim();
        let is_session = name.ends_with(".session_token") || name.ends_with(".session_data");
        let valid = !value.is_empty()
            && value
                .bytes()
                .all(|b| b.is_ascii_graphic() && b != b';' && b != b',' && b != b'"');
        if is_session && valid && !pairs.iter().any(|p| p.starts_with(&format!("{name}="))) {
            pairs.push(format!("{name}={value}"));
        }
    }
    pairs
        .iter()
        .any(|p| p.contains(".session_token="))
        .then(|| pairs.join("; "))
}

#[derive(Debug, PartialEq, Eq)]
pub enum DeepLinkAuth {
    /// Successful sign-in: one-time code to exchange.
    Code {
        state: String,
        code: String,
    },
    /// Sign-in failed on the server (`error` is a short code).
    Error {
        state: String,
        code: String,
    },
    Ignored,
}

fn is_token(value: &str, min: usize, max: usize) -> bool {
    (min..=max).contains(&value.len()) && value.bytes().all(|b| b.is_ascii_alphanumeric())
}

/// Interprets a `titan-desktop://auth?state=…&code=…` URL. Links without a
/// well-formed `state` are ignored (they can't belong to our sign-in).
pub fn parse_auth_deep_link(raw: &str) -> DeepLinkAuth {
    let Ok(url) = url::Url::parse(raw) else {
        return DeepLinkAuth::Ignored;
    };
    if url.scheme() != DEEP_LINK_SCHEME || url.host_str() != Some("auth") {
        return DeepLinkAuth::Ignored;
    }
    let (mut state, mut code, mut error) = (None, None, None);
    for (key, value) in url.query_pairs() {
        match key.as_ref() {
            "state" => state = Some(value.into_owned()),
            "code" => code = Some(value.into_owned()),
            "error" => error = Some(value.into_owned()),
            _ => {}
        }
    }
    let Some(state) = state.filter(|s| is_token(s, 32, 64)) else {
        return DeepLinkAuth::Ignored;
    };
    if let Some(error) = error {
        let ok = !error.is_empty()
            && error.len() <= 64
            && error
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_');
        let code = if ok {
            error.to_ascii_lowercase()
        } else {
            "unknown".to_owned()
        };
        return DeepLinkAuth::Error { state, code };
    }
    match code.filter(|c| is_token(c, 32, 128)) {
        Some(code) => DeepLinkAuth::Code { state, code },
        None => DeepLinkAuth::Error {
            state,
            code: "missing_code".into(),
        },
    }
}

fn constant_time_eq(a: &str, b: &str) -> bool {
    a.len() == b.len()
        && a.bytes()
            .zip(b.bytes())
            .fold(0u8, |acc, (x, y)| acc | (x ^ y))
            == 0
}

/// Takes the pending sign-in if `state` matches and it hasn't expired
/// (single use either way once matched).
pub fn take_pending(
    slot: &std::sync::Mutex<Option<PendingSignIn>>,
    state: &str,
) -> Option<PendingSignIn> {
    let mut slot = slot.lock().ok()?;
    let matches = slot
        .as_ref()
        .is_some_and(|p| constant_time_eq(&p.state, state));
    if !matches {
        return None;
    }
    let pending = slot.take()?;
    (pending.started.elapsed() <= SIGN_IN_TTL).then_some(pending)
}

fn random_bytes<const N: usize>() -> AppResult<[u8; N]> {
    let mut bytes = [0u8; N];
    getrandom::fill(&mut bytes)
        .map_err(|e| AppError::invalid(format!("no secure randomness: {e}")))?;
    Ok(bytes)
}

fn b64(bytes: &[u8]) -> String {
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes)
}

/// PKCE S256 challenge of a verifier.
pub fn code_challenge(verifier: &str) -> String {
    b64(&Sha256::digest(verifier.as_bytes()))
}

fn keyring_entry() -> AppResult<keyring::Entry> {
    Ok(keyring::Entry::new(KEYRING_SERVICE, KEYRING_ACCOUNT)?)
}

async fn keyring_get() -> AppResult<Option<String>> {
    tokio::task::spawn_blocking(|| match keyring_entry()?.get_password() {
        Ok(secret) => Ok(Some(secret)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.into()),
    })
    .await?
}

async fn keyring_set(secret: String) -> AppResult<()> {
    tokio::task::spawn_blocking(move || Ok(keyring_entry()?.set_password(&secret)?)).await?
}

async fn keyring_delete() -> AppResult<()> {
    tokio::task::spawn_blocking(|| match keyring_entry()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.into()),
    })
    .await?
}

/// Loads the stored session into memory (startup). Never overwrites a
/// session set meanwhile (e.g. by a sign-in completing at launch).
pub async fn restore_session(state: &AppState) {
    let restored = match keyring_get().await {
        Ok(Some(raw)) => match serde_json::from_str::<Session>(&raw) {
            Ok(session) => Some(session),
            Err(_) => {
                log::info!("discarding a stored session without origin binding");
                None
            }
        },
        Ok(None) => None,
        Err(e) => {
            log::warn!("cannot read session from keyring: {e}");
            None
        }
    };
    let mut current = state.session.write().await;
    if current.is_none() {
        *current = restored;
    }
}

/// True when the stored session belongs to the configured site.
pub(crate) async fn has_session_for_site(state: &AppState) -> bool {
    let origin = state.settings.read().await.site_origin();
    state
        .session
        .read()
        .await
        .as_ref()
        .is_some_and(|s| s.origin == origin)
}

/// Exchanges the one-time code (+ PKCE verifier) for the session cookie.
async fn exchange_code(
    state: &AppState,
    pending: &PendingSignIn,
    code: &str,
) -> AppResult<Session> {
    let url = format!("{}/api{EXCHANGE_PATH}", pending.origin);
    let response = state
        .http
        .post(url)
        .header("origin", DEEP_LINK_ORIGIN)
        .json(&serde_json::json!({ "code": code, "codeVerifier": pending.verifier }))
        .send()
        .await?;
    let response = api::check(response).await?;
    let set_cookie = response
        .headers()
        .get_all(SET_COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .collect::<Vec<_>>()
        .join(", ");
    let cookie = parse_session_cookies(&set_cookie)
        .ok_or_else(|| AppError::invalid("sign-in returned no session"))?;
    Ok(Session {
        origin: pending.origin.clone(),
        cookie,
    })
}

async fn complete_sign_in(app: &AppHandle, pending: PendingSignIn, code: String) {
    let state = app.state::<AppState>();
    let session = match exchange_code(&state, &pending, &code).await {
        Ok(session) => session,
        Err(e) => {
            log::warn!("sign-in exchange failed: {e}");
            let _ = app.emit(EVENT_AUTH_ERROR, "exchange_failed");
            return;
        }
    };
    // Revoke the session being replaced (best effort).
    if has_session_for_site(&state).await {
        if let Err(e) = api::post_json(&state, "/auth/sign-out", &serde_json::json!({})).await {
            log::debug!("could not revoke the previous session: {e}");
        }
    }
    let stored = match serde_json::to_string(&session) {
        Ok(json) => keyring_set(json).await,
        Err(e) => Err(e.into()),
    };
    match stored {
        Ok(()) => {
            *state.session.write().await = Some(session);
            log::info!("signed in");
            let _ = app.emit(EVENT_AUTH_CHANGED, true);
        }
        Err(e) => {
            log::error!("cannot store session: {e}");
            let _ = app.emit(EVENT_AUTH_ERROR, "keyring");
        }
    }
    crate::tray::show_main_window(app);
}

/// Handles deep links delivered at launch or via single-instance. Only
/// links answering the sign-in this app started are acted on.
pub fn handle_deep_links(app: &AppHandle, urls: Vec<url::Url>) {
    for url in urls {
        let (link_state, outcome) = match parse_auth_deep_link(url.as_str()) {
            DeepLinkAuth::Ignored => {
                log::debug!("ignoring deep link {}", url.scheme());
                continue;
            }
            DeepLinkAuth::Code { state, code } => (state, Ok(code)),
            DeepLinkAuth::Error { state, code } => (state, Err(code)),
        };
        let Some(pending) = take_pending(&app.state::<AppState>().pending_sign_in, &link_state)
        else {
            log::warn!("ignoring a sign-in link this app did not start (or that expired)");
            continue;
        };
        match outcome {
            Err(code) => {
                log::warn!("sign-in failed: {code}");
                let _ = app.emit(EVENT_AUTH_ERROR, code);
            }
            Ok(code) => {
                let app = app.clone();
                tauri::async_runtime::spawn(
                    async move { complete_sign_in(&app, pending, code).await },
                );
            }
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountUser {
    pub id: String,
    pub name: String,
    pub image: Option<String>,
    pub role: String,
    pub steam_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub user: AccountUser,
    #[serde(default)]
    pub balances: std::collections::BTreeMap<String, f64>,
    #[serde(default)]
    pub unread_notifications: u64,
    #[serde(default)]
    pub plus: bool,
    #[serde(default)]
    pub level: serde_json::Value,
}

#[tauri::command]
pub async fn start_sign_in(app: AppHandle, state: State<'_, AppState>) -> AppResult<()> {
    let settings = state.settings().await;
    let origin = settings.site_origin();
    let verifier = b64(&random_bytes::<32>()?);
    let link_state = hex::encode(random_bytes::<16>()?);
    let mut url = url::Url::parse(&settings.api_url("/auth/steam/sign-in"))
        .map_err(|e| AppError::invalid(e.to_string()))?;
    url.query_pairs_mut()
        .append_pair("callbackURL", &format!("{CALLBACK_URL}?state={link_state}"))
        .append_pair("codeChallenge", &code_challenge(&verifier))
        .append_pair("codeChallengeMethod", "S256");
    if let Ok(mut slot) = state.pending_sign_in.lock() {
        *slot = Some(PendingSignIn {
            state: link_state,
            verifier,
            origin,
            started: Instant::now(),
        });
    }
    app.opener()
        .open_url(url.as_str(), None::<&str>)
        .map_err(|e| AppError::invalid(e.to_string()))
}

/// Drops the sign-in waiting in the browser: a link for it is ignored after.
#[tauri::command]
pub fn cancel_sign_in(state: State<'_, AppState>) {
    if let Ok(mut slot) = state.pending_sign_in.lock() {
        *slot = None;
    }
}

/// The signed-in account, or `null` when signed out / the session expired
/// (or belongs to a different site than the configured one).
#[tauri::command]
pub async fn get_account(state: State<'_, AppState>) -> AppResult<Option<Account>> {
    if !has_session_for_site(&state).await {
        return Ok(None);
    }
    match api::get_json::<Account>(&state, "/core/me").await {
        Ok(account) => Ok(Some(account)),
        Err(AppError::Api { status: 401, .. }) => {
            *state.session.write().await = None;
            keyring_delete().await?;
            Ok(None)
        }
        Err(e) => Err(e),
    }
}

/// Forgets the local session (memory and keyring) and tells the UI.
pub(crate) async fn forget_session(app: &AppHandle, state: &AppState) -> AppResult<()> {
    *state.session.write().await = None;
    keyring_delete().await?;
    let _ = app.emit(EVENT_AUTH_CHANGED, false);
    Ok(())
}

#[tauri::command]
pub async fn sign_out(app: AppHandle, state: State<'_, AppState>) -> AppResult<()> {
    if has_session_for_site(&state).await {
        // Best effort: revoke server-side, always forget locally.
        if let Err(e) = api::post_json(&state, "/auth/sign-out", &serde_json::json!({})).await {
            log::warn!("server sign-out failed: {e}");
        }
    }
    forget_session(&app, &state).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_session_cookies_from_set_cookie() {
        let header = "hype.session_token=abc.def%3D; Max-Age=604800; Path=/; HttpOnly; SameSite=Lax, hype.session_data=xyz; Expires=Wed, 21 Oct 2026 07:28:00 GMT; Path=/, other=1";
        assert_eq!(
            parse_session_cookies(header).as_deref(),
            Some("hype.session_token=abc.def%3D; hype.session_data=xyz")
        );
        let secure = "__Secure-hype.session_token=t0k; Path=/; Secure";
        assert_eq!(
            parse_session_cookies(secure).as_deref(),
            Some("__Secure-hype.session_token=t0k")
        );
        assert_eq!(parse_session_cookies("foo=bar; Path=/"), None);
        assert_eq!(parse_session_cookies("hype.session_data=only"), None);
    }

    const STATE: &str = "0123456789abcdef0123456789abcdef";
    const CODE: &str = "AbCdEfGhIjKlMnOpQrStUvWxYz012345";

    #[test]
    fn interprets_deep_links() {
        assert_eq!(
            parse_auth_deep_link(&format!("titan-desktop://auth?state={STATE}&code={CODE}")),
            DeepLinkAuth::Code {
                state: STATE.into(),
                code: CODE.into()
            }
        );
        assert_eq!(
            parse_auth_deep_link(&format!(
                "titan-desktop://auth?state={STATE}&error=STEAM_STATE_MISMATCH"
            )),
            DeepLinkAuth::Error {
                state: STATE.into(),
                code: "steam_state_mismatch".into()
            }
        );
        assert_eq!(
            parse_auth_deep_link(&format!(
                "titan-desktop://auth?state={STATE}&error=%3Cb%3Ephish%3C%2Fb%3E"
            )),
            DeepLinkAuth::Error {
                state: STATE.into(),
                code: "unknown".into()
            },
            "attacker-chosen text is never shown"
        );
        assert_eq!(
            parse_auth_deep_link(&format!("titan-desktop://auth?state={STATE}")),
            DeepLinkAuth::Error {
                state: STATE.into(),
                code: "missing_code".into()
            }
        );
        // No state: can't be ours. Old cookie hand-off links are ignored.
        assert_eq!(
            parse_auth_deep_link("titan-desktop://auth?cookie=hype.session_token%3Dabc"),
            DeepLinkAuth::Ignored
        );
        assert_eq!(
            parse_auth_deep_link(&format!("titan-desktop://auth?code={CODE}")),
            DeepLinkAuth::Ignored
        );
        assert_eq!(
            parse_auth_deep_link("https://evil/auth?state=x&code=y"),
            DeepLinkAuth::Ignored
        );
        assert_eq!(
            parse_auth_deep_link("titan-desktop://other"),
            DeepLinkAuth::Ignored
        );
    }

    #[test]
    fn pending_sign_in_is_single_use_and_bound_to_state() {
        let pending = |started: Instant| PendingSignIn {
            state: STATE.into(),
            verifier: "v".into(),
            origin: "https://titan.tf".into(),
            started,
        };
        let slot = std::sync::Mutex::new(Some(pending(Instant::now())));
        assert!(
            take_pending(&slot, "ffffffffffffffffffffffffffffffff").is_none(),
            "wrong state"
        );
        assert!(
            slot.lock().expect("lock").is_some(),
            "a forged link doesn't cancel the sign-in"
        );
        assert!(take_pending(&slot, STATE).is_some());
        assert!(take_pending(&slot, STATE).is_none(), "single use");

        let empty = std::sync::Mutex::new(None);
        assert!(take_pending(&empty, STATE).is_none(), "no sign-in started");

        if let Some(old) = Instant::now().checked_sub(SIGN_IN_TTL + Duration::from_secs(1)) {
            let expired = std::sync::Mutex::new(Some(pending(old)));
            assert!(take_pending(&expired, STATE).is_none(), "expired");
        }
    }

    #[test]
    fn pkce_challenge_matches_rfc7636() {
        // RFC 7636 appendix B.
        assert_eq!(
            code_challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
            "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
        );
        let verifier = b64(&random_bytes::<32>().expect("random"));
        assert_eq!(verifier.len(), 43);
    }
}
