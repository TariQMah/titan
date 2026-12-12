//! Titan backend client. All API traffic goes through Rust so the session
//! cookie never has to live in the webview. The cookie is only attached to
//! requests for the origin that issued it.

use futures_util::StreamExt;
use reqwest::header::{HeaderValue, ACCEPT, CACHE_CONTROL, COOKIE};
use reqwest::{RequestBuilder, Response, StatusCode};
use serde::de::DeserializeOwned;
use serde::Deserialize;

use crate::error::{AppError, AppResult};
use crate::state::AppState;

#[derive(Deserialize)]
struct ErrorBody {
    error: ErrorInner,
}

#[derive(Deserialize)]
struct ErrorInner {
    code: String,
    message: String,
}

/// Better Auth (`/api/auth/*`) answers errors with a top-level
/// `{ code, message }` instead of the API's envelope.
#[derive(Deserialize)]
struct FlatErrorBody {
    code: String,
    #[serde(default)]
    message: String,
}

/// `(code, message)` of an error body: the API's `{ error: { code, message } }`
/// envelope, Better Auth's flat `{ code, message }`, else `HTTP_<status>`.
fn error_parts(status: StatusCode, text: &str) -> (String, String) {
    if let Ok(body) = serde_json::from_str::<ErrorBody>(text) {
        return (body.error.code, body.error.message);
    }
    if let Ok(body) = serde_json::from_str::<FlatErrorBody>(text) {
        if !body.code.is_empty() {
            return (body.code, body.message);
        }
    }
    (
        format!("HTTP_{}", status.as_u16()),
        status
            .canonical_reason()
            .unwrap_or("Request failed")
            .to_owned(),
    )
}

/// Maps non-2xx responses to `AppError::Api` using the server's error body
/// (see `error_parts`).
pub async fn check(response: Response) -> AppResult<Response> {
    let status = response.status();
    if status.is_success() || status == StatusCode::NOT_MODIFIED {
        return Ok(response);
    }
    let text = response.text().await.unwrap_or_default();
    let (code, message) = error_parts(status, &text);
    Err(AppError::Api {
        status: status.as_u16(),
        code,
        message,
    })
}

/// Correlation header the API records as the request's `requestId` and
/// echoes back (also inside error bodies).
pub const REQUEST_ID_HEADER: &str = "x-request-id";

/// A fresh id per request attempt: `desktop-` + 16 random hex chars (matches
/// the API's accepted shape `[A-Za-z0-9._:-]{8,64}`).
pub fn new_request_id() -> String {
    let mut bytes = [0u8; 8];
    if getrandom::fill(&mut bytes).is_err() {
        // Correlation only: a clock-derived id is good enough without an RNG.
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or_default();
        bytes = (nanos as u64).to_le_bytes();
    }
    format!("desktop-{}", hex::encode(bytes))
}

/// Adds a fresh request id, and the session cookie when the session belongs
/// to `origin`.
async fn authed(state: &AppState, origin: &str, request: RequestBuilder) -> RequestBuilder {
    let request = request.header(REQUEST_ID_HEADER, new_request_id());
    match state.session.read().await.as_ref() {
        Some(session) if session.origin == origin => match HeaderValue::from_str(&session.cookie) {
            Ok(mut value) => {
                value.set_sensitive(true);
                request.header(COOKIE, value)
            }
            Err(_) => request,
        },
        _ => request,
    }
}

/// (`${site}/api${path}`, site origin) from the current settings.
async fn target(state: &AppState, path: &str) -> (String, String) {
    let settings = state.settings.read().await;
    (settings.api_url(path), settings.site_origin())
}

/// `GET ${site}/api${path}` → JSON.
pub async fn get_json<T: DeserializeOwned>(state: &AppState, path: &str) -> AppResult<T> {
    let (url, origin) = target(state, path).await;
    let request = authed(state, &origin, state.http.get(url)).await;
    Ok(check(request.send().await?).await?.json::<T>().await?)
}

/// `GET ${site}/api${path}` as a Server-Sent Events stream, resuming after
/// `last_event_id`. The response comes back unchecked, so the caller can read
/// the status and `Retry-After` itself.
pub async fn open_event_stream(
    state: &AppState,
    path: &str,
    last_event_id: Option<&str>,
) -> reqwest::Result<Response> {
    let (url, origin) = target(state, path).await;
    let mut request = state
        .http
        .get(url)
        .header(ACCEPT, "text/event-stream")
        .header(CACHE_CONTROL, "no-cache");
    if let Some(id) = last_event_id.and_then(|id| HeaderValue::from_str(id).ok()) {
        request = request.header("last-event-id", id);
    }
    authed(state, &origin, request).await.send().await
}

/// Like [`get_json`], but refuses bodies larger than `max_bytes`.
pub async fn get_json_limited<T: DeserializeOwned>(
    state: &AppState,
    path: &str,
    max_bytes: u64,
) -> AppResult<T> {
    let (url, origin) = target(state, path).await;
    let request = authed(state, &origin, state.http.get(url)).await;
    let response = check(request.send().await?).await?;
    read_json_limited(response, max_bytes).await
}

pub async fn read_json_limited<T: DeserializeOwned>(
    response: Response,
    max_bytes: u64,
) -> AppResult<T> {
    let too_large = || AppError::invalid(format!("response is larger than {max_bytes} bytes"));
    if response.content_length().is_some_and(|n| n > max_bytes) {
        return Err(too_large());
    }
    let mut body = Vec::new();
    let mut stream = response.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk?;
        if (body.len() + chunk.len()) as u64 > max_bytes {
            return Err(too_large());
        }
        body.extend_from_slice(&chunk);
    }
    Ok(serde_json::from_slice(&body)?)
}

/// `POST ${site}/api${path}` with a JSON body, sending the desktop origin so
/// the server's CSRF / Better Auth origin checks accept it.
pub async fn post_json(state: &AppState, path: &str, body: &serde_json::Value) -> AppResult<()> {
    let (url, origin) = target(state, path).await;
    let request = authed(state, &origin, state.http.post(url))
        .await
        .header("origin", crate::auth::DEEP_LINK_ORIGIN)
        .json(body);
    check(request.send().await?).await?;
    Ok(())
}

/// Header the API's `idempotent()` routes read: a retry with the same key is
/// answered from the first attempt instead of running twice.
pub const IDEMPOTENCY_HEADER: &str = "idempotency-key";

/// Largest JSON body read from the account and chat endpoints.
pub const MAX_JSON_BYTES: u64 = 4 * 1024 * 1024;

/// A random RFC 4122 version 4 UUID (the API's idempotency key format).
pub fn new_idempotency_key() -> String {
    let mut bytes = [0u8; 16];
    if getrandom::fill(&mut bytes).is_err() {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or_default();
        bytes = nanos.to_le_bytes();
    }
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    let hex = hex::encode(bytes);
    format!(
        "{}-{}-{}-{}-{}",
        &hex[0..8],
        &hex[8..12],
        &hex[12..16],
        &hex[16..20],
        &hex[20..32]
    )
}

/// True for a key in the shape [`new_idempotency_key`] makes (lowercase or
/// uppercase hex UUID), so a key from the UI can be forwarded as is.
pub fn is_idempotency_key(key: &str) -> bool {
    key.len() == 36
        && key.char_indices().all(|(i, c)| match i {
            8 | 13 | 18 | 23 => c == '-',
            _ => c.is_ascii_hexdigit(),
        })
}

/// A mutating call (`POST`, `PATCH`, `DELETE`) with the desktop origin and an
/// idempotency key; the JSON answer is read (at most [`MAX_JSON_BYTES`]).
pub async fn send_json<T: DeserializeOwned>(
    state: &AppState,
    method: reqwest::Method,
    path: &str,
    body: Option<&serde_json::Value>,
    idempotency_key: &str,
) -> AppResult<T> {
    let (url, origin) = target(state, path).await;
    let mut request = authed(state, &origin, state.http.request(method, url))
        .await
        .header("origin", crate::auth::DEEP_LINK_ORIGIN)
        .header(IDEMPOTENCY_HEADER, idempotency_key);
    if let Some(body) = body {
        request = request.json(body);
    }
    let response = check(request.send().await?).await?;
    read_json_limited(response, MAX_JSON_BYTES).await
}

#[cfg(test)]
mod tests {
    use super::{error_parts, is_idempotency_key, new_idempotency_key, new_request_id};

    #[test]
    fn idempotency_keys_are_v4_uuids() {
        let a = new_idempotency_key();
        assert_ne!(a, new_idempotency_key());
        assert!(is_idempotency_key(&a));
        assert_eq!(&a[14..15], "4");
        assert!(matches!(&a[19..20], "8" | "9" | "a" | "b"));
        assert!(is_idempotency_key("0B2F4C7E-1D3A-4E5F-9A8B-7C6D5E4F3A2B"));
        assert!(!is_idempotency_key("not-a-key"));
        assert!(!is_idempotency_key("0b2f4c7e-1d3a-4e5f-9a8b-7c6d5e4f3a2\n"));
        assert!(!is_idempotency_key("0b2f4c7e11d3a-4e5f-9a8b-7c6d5e4f3a2b"));
    }
    use reqwest::StatusCode;

    #[test]
    fn reads_api_and_better_auth_error_bodies() {
        let api = r#"{"error":{"code":"RATE_LIMITED","message":"Slow down","requestId":"r1"}}"#;
        assert_eq!(
            error_parts(StatusCode::TOO_MANY_REQUESTS, api),
            ("RATE_LIMITED".into(), "Slow down".into())
        );
        let better_auth = r#"{"message":"Invalid code","code":"INVALID_CODE"}"#;
        assert_eq!(
            error_parts(StatusCode::BAD_REQUEST, better_auth),
            ("INVALID_CODE".into(), "Invalid code".into())
        );
        assert_eq!(
            error_parts(StatusCode::NOT_FOUND, ""),
            ("HTTP_404".into(), "Not Found".into())
        );
    }

    #[test]
    fn request_ids_are_fresh_and_accepted_by_the_api() {
        let a = new_request_id();
        let b = new_request_id();
        assert_ne!(a, b);
        assert!(a.starts_with("desktop-"));
        assert_eq!(a.len(), 24);
        assert!(a.chars().all(|c| c.is_ascii_alphanumeric() || c == '-'));
    }
}
