//! Account management for the signed-in player, the same as on titan.tf:
//! notifications (list, mark read), signed-in devices (sign one out, or all but
//! this one) and links to pages of the site in the system browser.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;

use crate::api;
use crate::auth::{forget_session, has_session_for_site};
use crate::chat::is_object_id;
use crate::error::{AppError, AppResult};
use crate::state::AppState;

async fn require_session(state: &AppState) -> AppResult<()> {
    if has_session_for_site(state).await {
        Ok(())
    } else {
        Err(AppError::NotSignedIn)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Notification {
    /// The API sends `id` (`toNotificationDto`); `_id` is accepted for old
    /// servers that still spread the document.
    #[serde(alias = "_id")]
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub message: String,
    #[serde(default)]
    pub category: String,
    pub created_at: String,
    #[serde(default)]
    pub read: bool,
    /// Site path the notification points to (e.g. `/market/123`), if any.
    #[serde(default)]
    pub href: Option<String>,
}

#[derive(Debug, Deserialize)]
struct NotificationPage {
    items: Vec<Notification>,
}

/// The latest notifications, read and unread.
#[tauri::command]
pub async fn get_notifications(state: State<'_, AppState>) -> AppResult<Vec<Notification>> {
    require_session(&state).await?;
    let page: NotificationPage = api::get_json(&state, "/core/notifications?limit=20").await?;
    Ok(page.items)
}

fn check_ids(ids: &[String]) -> AppResult<()> {
    if ids.is_empty() || ids.len() > 200 || !ids.iter().all(|id| is_object_id(id)) {
        return Err(AppError::invalid("invalid notification ids"));
    }
    Ok(())
}

#[derive(Debug, Deserialize)]
struct Updated {
    #[serde(default)]
    updated: u64,
}

/// `POST /api/core/notifications/read`: the given ids, or every notification
/// with `all`. Returns how many changed.
#[tauri::command]
pub async fn mark_notifications_read(
    state: State<'_, AppState>,
    ids: Option<Vec<String>>,
    all: Option<bool>,
) -> AppResult<u64> {
    require_session(&state).await?;
    let body = if all == Some(true) {
        json!({ "all": true })
    } else {
        let ids = ids.unwrap_or_default();
        check_ids(&ids)?;
        json!({ "ids": ids })
    };
    let key = api::new_idempotency_key();
    let result: Updated = api::send_json(
        &state,
        reqwest::Method::POST,
        "/core/notifications/read",
        Some(&body),
        &key,
    )
    .await?;
    Ok(result.updated)
}

/// `GET /api/core/sessions`: every signed-in device of this account.
#[tauri::command]
pub async fn list_sessions(state: State<'_, AppState>) -> AppResult<Value> {
    require_session(&state).await?;
    api::get_json_limited(&state, "/core/sessions", api::MAX_JSON_BYTES).await
}

#[derive(Debug, Deserialize, Serialize)]
pub struct Revoked {
    #[serde(default)]
    pub current: bool,
}

/// `DELETE /api/core/sessions/:id`. Signing out this launcher's own session
/// also forgets it here.
#[tauri::command]
pub async fn revoke_session(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> AppResult<Revoked> {
    require_session(&state).await?;
    if !is_object_id(&id) {
        return Err(AppError::invalid("invalid session id"));
    }
    let key = api::new_idempotency_key();
    let path = format!("/core/sessions/{id}");
    let result: Revoked =
        api::send_json(&state, reqwest::Method::DELETE, &path, None, &key).await?;
    if result.current {
        forget_session(&app, &state).await?;
    }
    Ok(result)
}

#[derive(Debug, Deserialize)]
struct RevokedCount {
    #[serde(default)]
    revoked: u64,
}

/// `POST /api/core/sessions/revoke-others`: signs out every other device.
#[tauri::command]
pub async fn revoke_other_sessions(state: State<'_, AppState>) -> AppResult<u64> {
    require_session(&state).await?;
    let key = api::new_idempotency_key();
    let result: RevokedCount = api::send_json(
        &state,
        reqwest::Method::POST,
        "/core/sessions/revoke-others",
        Some(&json!({})),
        &key,
    )
    .await?;
    Ok(result.revoked)
}

/// `${site}${path}` for a site-relative path (`/notifications`), refusing
/// anything that would leave the configured site.
pub fn site_url(origin: &str, path: &str) -> AppResult<url::Url> {
    let bad = || AppError::invalid("not a titan.tf page");
    if !path.starts_with('/')
        || path.starts_with("//")
        || path.len() > 512
        || path.chars().any(|c| c == '\\' || c.is_control())
    {
        return Err(bad());
    }
    let base = url::Url::parse(origin).map_err(|_| bad())?;
    let url = base.join(path).map_err(|_| bad())?;
    if url.origin() != base.origin() {
        return Err(bad());
    }
    Ok(url)
}

/// Opens a page of the configured site in the system browser.
#[tauri::command]
pub async fn open_site(app: AppHandle, state: State<'_, AppState>, path: String) -> AppResult<()> {
    let origin = state.settings.read().await.site_origin();
    let url = site_url(&origin, &path)?;
    app.opener()
        .open_url(url.as_str(), None::<&str>)
        .map_err(|e| AppError::invalid(e.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Recorded `GET /api/core/notifications?limit=2` body (demo seed).
    const NOTIFICATIONS_BODY: &str = r#"{"items":[{"category":"activity","createdAt":"2026-10-25T22:58:01.123Z","href":null,"id":"6ade8b36c2f1a0b1c2d3e4f5","message":"liked your post","payload":{},"read":false,"sender":null,"title":"New like","type":"post-like","viewed":false},{"category":"market","createdAt":"2026-10-25T21:00:00.000Z","href":"/market","id":"6ade8b36c2f1a0b1c2d3e4f6","message":"","read":false,"title":"Item sold","type":"listing-sold","viewed":true}],"nextCursor":"eyJ2IjoxfQ"}"#;

    #[test]
    fn deserializes_the_notifications_api_body() {
        let page: NotificationPage =
            serde_json::from_str(NOTIFICATIONS_BODY).expect("API body parses");
        assert_eq!(page.items.len(), 2);
        assert_eq!(page.items[0].id, "6ade8b36c2f1a0b1c2d3e4f5");
        assert_eq!(page.items[0].title, "New like");
        assert_eq!(page.items[1].category, "market");
        // The UI receives camelCase `id` / `createdAt`.
        let ui = serde_json::to_value(&page.items[0]).expect("serialize");
        assert_eq!(ui["id"], "6ade8b36c2f1a0b1c2d3e4f5");
        assert_eq!(ui["createdAt"], "2026-10-25T22:58:01.123Z");
        // Legacy `_id` bodies still parse.
        let legacy: Notification =
            serde_json::from_str(r#"{"_id":"a","title":"t","createdAt":"x"}"#).expect("legacy");
        assert_eq!(legacy.id, "a");
    }

    #[test]
    fn site_links_stay_on_the_site() {
        let origin = "https://titan.tf";
        assert_eq!(
            site_url(origin, "/notifications").unwrap().as_str(),
            "https://titan.tf/notifications"
        );
        assert_eq!(
            site_url(origin, "/market/123?tab=bids#top")
                .unwrap()
                .as_str(),
            "https://titan.tf/market/123?tab=bids#top"
        );
        for path in [
            "//evil.example/x",
            "https://evil.example",
            "notifications",
            "/\\evil.example",
            "/a\nb",
            "",
        ] {
            assert!(site_url(origin, path).is_err(), "{path:?} must be refused");
        }
    }

    #[test]
    fn notification_ids_are_checked() {
        assert!(check_ids(&["6ade8b36c2f1a0b1c2d3e4f5".into()]).is_ok());
        assert!(check_ids(&[]).is_err());
        assert!(check_ids(&["../me".into()]).is_err());
        assert!(check_ids(&vec!["6ade8b36c2f1a0b1c2d3e4f5".to_owned(); 201]).is_err());
    }
}
