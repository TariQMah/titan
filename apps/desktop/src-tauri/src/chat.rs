//! Titan chat from the launcher: channel list, open a channel, the live
//! stream of a channel, poll new messages / page back, send. Same endpoints
//! as the website (`/api/chat/*`), so the answers are handed to the UI as
//! they come (typed in `src/lib/types.ts`), only size-limited.
//!
//! The live stream (`GET /api/chat/stream`, Server-Sent Events) is proxied
//! like `/api/live` (live.rs): the webview's CSP allows only IPC and the
//! session cookie stays here. The webview parses the events, counts failed
//! connects and falls back to polling `chat_messages`, as the website does.

use serde_json::{json, Value};
use tauri::ipc::Channel;
use tauri::State;

use crate::api;
use crate::auth::has_session_for_site;
use crate::error::{AppError, AppResult};
use crate::live::{self, LiveFrame, LiveSlot, LiveStreamEnd};
use crate::state::AppState;

/// The open chat stream (one channel at a time), apart from `/api/live`'s.
#[derive(Default)]
pub struct ChatStreamSlot(pub LiveSlot);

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
        && host.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-')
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
pub fn messages_query(channel: &str, after: Option<&str>, before: Option<&str>, events_after: Option<&str>) -> AppResult<String> {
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
        if at.len() > 40 || !at.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | ':' | '.' | '+')) {
            return Err(AppError::invalid("invalid events cursor"));
        }
        query.append_pair("eventsAfter", at);
    }
    query.append_pair("limit", "50");
    Ok(query.finish())
}

/// A stream cursor the API sent back (`cursor.live`, or an SSE `id:`): the
/// hub's `<epoch>.<sequence>` form, at most 64 characters (`streamQuerySchema`).
pub fn is_stream_cursor(cursor: &str) -> bool {
    (1..=64).contains(&cursor.len()) && cursor.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_' | ':'))
}

/// Path of `GET /api/chat/stream` for `channel`, continuing after `live`.
pub fn stream_path(channel: &str, live: Option<&str>) -> AppResult<String> {
    check_channel(channel)?;
    let mut query = url::form_urlencoded::Serializer::new(String::new());
    query.append_pair("channel", channel);
    if let Some(cursor) = live {
        if !is_stream_cursor(cursor) {
            return Err(AppError::invalid("invalid stream cursor"));
        }
        query.append_pair("live", cursor);
    }
    Ok(format!("/chat/stream?{}", query.finish()))
}

/// The message as sent: trimmed, at most twice [`CHAT_MESSAGE_MAX`] characters
/// (the API normalises and cuts it to [`CHAT_MESSAGE_MAX`]).
pub fn clean_message(message: &str) -> AppResult<String> {
    let text = message.trim();
    if text.is_empty() {
        return Err(AppError::invalid("message is empty"));
    }
    if text.chars().count() > CHAT_MESSAGE_MAX {
        return Err(AppError::invalid(format!("message is longer than {CHAT_MESSAGE_MAX} characters")));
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
    let path = format!("/chat/channels/{}", url::form_urlencoded::byte_serialize(channel.as_bytes()).collect::<String>());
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
    let query = messages_query(&channel, after.as_deref(), before.as_deref(), events_after.as_deref())?;
    api::get_json_limited(&state, &format!("/chat/messages?{query}"), api::MAX_JSON_BYTES).await
}

/// `POST /api/chat/messages`. The UI makes the idempotency key once per
/// message, so retrying a send that timed out can't post it twice.
#[tauri::command]
pub async fn chat_send(state: State<'_, AppState>, channel: String, message: String, key: String) -> AppResult<Value> {
    require_session(&state).await?;
    check_channel(&channel)?;
    let message = clean_message(&message)?;
    if !api::is_idempotency_key(&key) {
        return Err(AppError::invalid("invalid idempotency key"));
    }
    let body = json!({ "channel": channel, "message": message });
    api::send_json(&state, reqwest::Method::POST, "/chat/messages", Some(&body), &key).await
}

/// `DELETE /api/chat/messages/:id`: staff only (the server checks the role).
#[tauri::command]
pub async fn chat_delete(state: State<'_, AppState>, id: String) -> AppResult<Value> {
    require_session(&state).await?;
    if !is_object_id(&id) {
        return Err(AppError::invalid("invalid message id"));
    }
    let path = format!("/chat/messages/{id}");
    api::send_json(&state, reqwest::Method::DELETE, &path, None, &api::new_idempotency_key()).await
}

/// `GET /api/chat/emotes`: the whole catalogue, for the composer's emote menu.
#[tauri::command]
pub async fn chat_emotes(state: State<'_, AppState>) -> AppResult<Value> {
    require_session(&state).await?;
    api::get_json_limited(&state, "/chat/emotes", api::MAX_JSON_BYTES).await
}

/// Streams `GET /api/chat/stream` of `channel` to the webview as stream `id`;
/// resolves when it ends (dropped, closed by the server, or ended by
/// `chat_stream_close` or the next `chat_stream`). `live` is the channel's
/// first-load cursor, `last_event_id` the last event seen (resume).
#[tauri::command]
pub async fn chat_stream(
    state: State<'_, AppState>,
    slot: State<'_, ChatStreamSlot>,
    id: u32,
    channel: String,
    live: Option<String>,
    last_event_id: Option<String>,
    on_frame: Channel<LiveFrame>,
) -> AppResult<LiveStreamEnd> {
    let path = stream_path(&channel, live.as_deref())?;
    let resume = last_event_id.filter(|cursor| is_stream_cursor(cursor));
    let token = slot.0.replace(id);
    if !has_session_for_site(&state).await {
        // The API would answer 401; the webview treats it as a failed connect.
        return Ok(LiveStreamEnd {
            status: 401,
            retry_after: None,
        });
    }
    Ok(live::run(&state, &token, &path, resume.as_deref(), &on_frame).await)
}

/// Ends chat stream `id` (no-op when another stream replaced it).
#[tauri::command]
pub fn chat_stream_close(slot: State<'_, ChatStreamSlot>, id: u32) {
    slot.0.close(id);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::live::tests::{recording_channel, serve, state_for};
    use tokio_util::sync::CancellationToken;

    #[test]
    fn stream_paths_are_encoded_and_checked() {
        assert_eq!(stream_path("global", None).unwrap(), "/chat/stream?channel=global");
        assert_eq!(
            stream_path("1.2.3.4:27015", Some("29bf2616.0")).unwrap(),
            "/chat/stream?channel=1.2.3.4%3A27015&live=29bf2616.0"
        );
        assert!(stream_path("global", Some("x&channel=1")).is_err());
        assert!(stream_path("global", Some(&"1".repeat(65))).is_err());
        assert!(stream_path("nope", None).is_err());
        assert!(is_stream_cursor("29bf2616.41"));
        assert!(!is_stream_cursor(""));
        assert!(!is_stream_cursor("a\nb"));
    }

    #[tokio::test]
    async fn the_chat_stream_is_forwarded_with_its_channel_and_cursor() {
        let (origin, seen) = serve(
            "HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\nconnection: close\r\n\r\n",
            vec![b"event: ready\ndata: {\"live\":\"a.1\",\"resumed\":true}\n\n"],
        )
        .await;
        let state = state_for(&origin);
        let (channel, frames) = recording_channel();
        let path = stream_path("global", Some("a.0")).unwrap();
        let end = live::run(&state, &CancellationToken::new(), &path, Some("a.1"), &channel).await;
        assert_eq!(end.status, 200);
        let frames = frames.lock().expect("lock").clone();
        assert_eq!(frames[0], serde_json::json!({ "kind": "open" }));
        let text: String = frames[1..].iter().filter_map(|f| f["text"].as_str()).collect();
        assert!(text.starts_with("event: ready\n"), "{text}");
        let request = seen.lock().expect("lock").clone();
        assert!(request.starts_with("get /api/chat/stream?channel=global&live=a.0 "), "{request}");
        assert!(request.contains("last-event-id: a.1"), "{request}");
    }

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
            messages_query("1.2.3.4:27015", None, Some("6ade8b36c2f1a0b1c2d3e4f5"), None).unwrap(),
            "channel=1.2.3.4%3A27015&before=6ade8b36c2f1a0b1c2d3e4f5&limit=50"
        );
        assert!(messages_query("global", Some("6ade8b36c2f1a0b1c2d3e4f5"), Some("6ade8b36c2f1a0b1c2d3e4f5"), None).is_err());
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
