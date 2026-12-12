//! Titan chat from the launcher: channel list, open a channel, poll new
//! messages / page back, send. Same endpoints as the website (`/api/chat/*`),
//! so the answers are handed to the UI as they come (typed in
//! `src/lib/types.ts`), only size-limited.

use serde_json::{json, Value};
use tauri::State;

use crate::api;
use crate::auth::has_session_for_site;
use crate::error::{AppError, AppResult};
use crate::state::AppState;

/// Longest message the API keeps (`CHAT_MESSAGE_MAX`); it accepts twice that
/// before normalising and cutting.
pub const CHAT_MESSAGE_MAX: usize = 500;

/// `"global"` or a server `host:port` (the API's `isValidChannel`).
pub fn is_valid_channel(channel: &str) -> bool {
    if channel == "global" {
        return true;
    }
    let Some((host, port)) = channel.rsplit_once(':') else {
        return false;
    };
    (1..=253).contains(&host.len())
        && host
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-')
        && (1..=5).contains(&port.len())
        && port.chars().all(|c| c.is_ascii_digit())
}

/// A message id from the API (Mongo ObjectId: 24 hex characters).
pub fn is_object_id(id: &str) -> bool {
    id.len() == 24 && id.chars().all(|c| c.is_ascii_hexdigit())
}

fn check_channel(channel: &str) -> AppResult<()> {
    if is_valid_channel(channel) {
        Ok(())
    } else {
        Err(AppError::invalid("unknown chat channel"))
    }
}

async fn require_session(state: &AppState) -> AppResult<()> {
    if has_session_for_site(state).await {
        Ok(())
    } else {
        Err(AppError::NotSignedIn)
    }
}

/// Query string of `GET /api/chat/messages`.
pub fn messages_query(
    channel: &str,
    after: Option<&str>,
    before: Option<&str>,
    events_after: Option<&str>,
) -> AppResult<String> {
    check_channel(channel)?;
    if after.is_some() && before.is_some() {
        return Err(AppError::invalid("use either after or before"));
    }
    let mut query = url::form_urlencoded::Serializer::new(String::new());
    query.append_pair("channel", channel);
    for (key, value) in [("after", after), ("before", before)] {
        if let Some(id) = value {
            if !is_object_id(id) {
                return Err(AppError::invalid("invalid message cursor"));
            }
            query.append_pair(key, id);
        }
    }
    if let Some(at) = events_after {
        // An ISO timestamp the API sent back in `cursor.eventsAfter`.
        if at.len() > 40
            || !at
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | ':' | '.' | '+'))
        {
            return Err(AppError::invalid("invalid events cursor"));
        }
        query.append_pair("eventsAfter", at);
    }
    query.append_pair("limit", "50");
    Ok(query.finish())
}

/// The message as sent: trimmed, at most twice [`CHAT_MESSAGE_MAX`] characters
/// (the API normalises and cuts it to [`CHAT_MESSAGE_MAX`]).
pub fn clean_message(message: &str) -> AppResult<String> {
    let text = message.trim();
    if text.is_empty() {
        return Err(AppError::invalid("message is empty"));
    }
    if text.chars().count() > CHAT_MESSAGE_MAX {
        return Err(AppError::invalid(format!(
            "message is longer than {CHAT_MESSAGE_MAX} characters"
        )));
    }
    Ok(text.to_owned())
}

/// `GET /api/chat/channels`: global plus every server channel.
#[tauri::command]
pub async fn chat_channels(state: State<'_, AppState>) -> AppResult<Value> {
    require_session(&state).await?;
    api::get_json_limited(&state, "/chat/channels", api::MAX_JSON_BYTES).await
}

/// `GET /api/chat/channels/:channel`: the last messages and who is there.
#[tauri::command]
pub async fn chat_open(state: State<'_, AppState>, channel: String) -> AppResult<Value> {
    require_session(&state).await?;
    check_channel(&channel)?;
    let path = format!(
        "/chat/channels/{}",
        url::form_urlencoded::byte_serialize(channel.as_bytes()).collect::<String>()
    );
    api::get_json_limited(&state, &path, api::MAX_JSON_BYTES).await
}

/// `GET /api/chat/messages`: new messages after `after`, or older ones before
/// `before`.
#[tauri::command]
pub async fn chat_messages(
    state: State<'_, AppState>,
    channel: String,
    after: Option<String>,
    before: Option<String>,
    events_after: Option<String>,
) -> AppResult<Value> {
    require_session(&state).await?;
    let query = messages_query(
        &channel,
        after.as_deref(),
        before.as_deref(),
        events_after.as_deref(),
    )?;
    api::get_json_limited(
        &state,
        &format!("/chat/messages?{query}"),
        api::MAX_JSON_BYTES,
    )
    .await
}

/// `POST /api/chat/messages`. The UI makes the idempotency key once per
/// message, so retrying a send that timed out can't post it twice.
#[tauri::command]
pub async fn chat_send(
    state: State<'_, AppState>,
    channel: String,
    message: String,
    key: String,
) -> AppResult<Value> {
    require_session(&state).await?;
    check_channel(&channel)?;
    let message = clean_message(&message)?;
    if !api::is_idempotency_key(&key) {
        return Err(AppError::invalid("invalid idempotency key"));
    }
    let body = json!({ "channel": channel, "message": message });
    api::send_json(
        &state,
        reqwest::Method::POST,
        "/chat/messages",
        Some(&body),
        &key,
    )
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn channels_match_the_api() {
        assert!(is_valid_channel("global"));
        assert!(is_valid_channel("74.91.123.229:27015"));
        assert!(is_valid_channel("us1.titan.tf:27015"));
        assert!(!is_valid_channel("Global"));
        assert!(!is_valid_channel("74.91.123.229"));
        assert!(!is_valid_channel("host:123456"));
        assert!(!is_valid_channel("../core/me:1"));
        assert!(!is_valid_channel("a b:1"));
        assert!(!is_valid_channel(":27015"));
    }

    #[test]
    fn message_queries_are_encoded_and_checked() {
        assert_eq!(
            messages_query("global", Some("6ade8b36c2f1a0b1c2d3e4f5"), None, Some("2026-12-12T10:00:00.000Z")).unwrap(),
            "channel=global&after=6ade8b36c2f1a0b1c2d3e4f5&eventsAfter=2026-12-12T10%3A00%3A00.000Z&limit=50"
        );
        assert_eq!(
            messages_query(
                "1.2.3.4:27015",
                None,
                Some("6ade8b36c2f1a0b1c2d3e4f5"),
                None
            )
            .unwrap(),
            "channel=1.2.3.4%3A27015&before=6ade8b36c2f1a0b1c2d3e4f5&limit=50"
        );
        assert!(messages_query(
            "global",
            Some("6ade8b36c2f1a0b1c2d3e4f5"),
            Some("6ade8b36c2f1a0b1c2d3e4f5"),
            None
        )
        .is_err());
        assert!(messages_query("global", Some("x&channel=1"), None, None).is_err());
        assert!(messages_query("global", None, None, Some("now&limit=1")).is_err());
        assert!(messages_query("nope", None, None, None).is_err());
    }

    #[test]
    fn messages_are_trimmed_and_limited() {
        assert_eq!(clean_message("  gg  \n").unwrap(), "gg");
        assert!(clean_message(" \n ").is_err());
        assert!(clean_message(&"é".repeat(CHAT_MESSAGE_MAX)).is_ok());
        assert!(clean_message(&"a".repeat(CHAT_MESSAGE_MAX + 1)).is_err());
    }
}
