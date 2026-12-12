//! Live updates (`GET /api/live`, Server-Sent Events) for the webview.
//!
//! The webview cannot open the stream itself: its CSP only allows IPC, the
//! API's CORS only trusts the site's own origins, and the session cookie
//! never leaves Rust. So `live_stream` opens the stream here (with the cookie,
//! so the viewer's own hints arrive too) and hands the body to the webview as
//! text over a channel. Parsing, resume (`Last-Event-ID`) and back-off live in
//! the shared TypeScript client (`@hype/contracts/live-connection`), the same
//! one the mobile app uses. One stream at a time: a new `live_stream` ends the
//! previous one, `live_close` ends the one it names.

use std::sync::Mutex;

use futures_util::StreamExt;
use reqwest::header::{CONTENT_TYPE, RETRY_AFTER};
use serde::Serialize;
use tauri::ipc::Channel;
use tauri::State;
use tokio_util::sync::CancellationToken;

use crate::api;
use crate::error::AppResult;
use crate::state::AppState;

/// Frames sent to the webview while a stream is open.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum LiveFrame {
    /// A 2xx `text/event-stream` response started.
    Open,
    /// The next piece of the body.
    Text { text: String },
}

/// How a stream ended. `status` is the HTTP status, 0 without a response.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveStreamEnd {
    pub status: u16,
    /// `Retry-After` of an error response, as sent.
    pub retry_after: Option<String>,
}

impl LiveStreamEnd {
    fn no_response() -> Self {
        Self {
            status: 0,
            retry_after: None,
        }
    }
}

/// The running stream (id chosen by the webview), so the next one or
/// `live_close` can end it.
#[derive(Default)]
pub struct LiveSlot(Mutex<Option<(u32, CancellationToken)>>);

impl LiveSlot {
    /// Registers stream `id`, ending the one running before it.
    pub fn replace(&self, id: u32) -> CancellationToken {
        let token = CancellationToken::new();
        let mut slot = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if let Some((_, previous)) = slot.replace((id, token.clone())) {
            previous.cancel();
        }
        token
    }

    /// Ends stream `id` if it is still the running one (a late close never
    /// ends a newer stream).
    pub fn close(&self, id: u32) {
        let mut slot = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if slot.as_ref().is_some_and(|(current, _)| *current == id) {
            if let Some((_, token)) = slot.take() {
                token.cancel();
            }
        }
    }
}

/// Decodes a byte stream as UTF-8 when a character may be split between
/// chunks: an unfinished sequence at the end waits for the next chunk.
#[derive(Default)]
pub struct Utf8Carry {
    pending: Vec<u8>,
}

impl Utf8Carry {
    pub fn push(&mut self, bytes: &[u8]) -> String {
        self.pending.extend_from_slice(bytes);
        let split = unfinished_tail(&self.pending);
        let rest = self.pending.split_off(split);
        let text = String::from_utf8_lossy(&self.pending).into_owned();
        self.pending = rest;
        text
    }
}

/// Index where an unfinished UTF-8 sequence starts at the end of `bytes`
/// (`bytes.len()` when the end is complete).
fn unfinished_tail(bytes: &[u8]) -> usize {
    let len = bytes.len();
    for i in (len.saturating_sub(3)..len).rev() {
        let byte = bytes[i];
        if byte & 0xC0 == 0x80 {
            continue;
        }
        let needed = match byte {
            0xF0.. => 4,
            0xE0.. => 3,
            0xC0.. => 2,
            _ => 1,
        };
        return if len - i < needed { i } else { len };
    }
    len
}

fn is_event_stream(content_type: Option<&str>) -> bool {
    content_type.is_some_and(|value| {
        value
            .trim_start()
            .to_ascii_lowercase()
            .starts_with("text/event-stream")
    })
}

/// Opens the stream and forwards it to `frames` until it ends or `token` is
/// cancelled.
async fn run(
    state: &AppState,
    token: &CancellationToken,
    last_event_id: Option<&str>,
    frames: &Channel<LiveFrame>,
) -> LiveStreamEnd {
    let response = tokio::select! {
        () = token.cancelled() => return LiveStreamEnd::no_response(),
        response = api::open_event_stream(state, "/live", last_event_id) => response,
    };
    let response = match response {
        Ok(response) => response,
        Err(e) => {
            log::debug!("live stream: {e}");
            return LiveStreamEnd::no_response();
        }
    };
    let status = response.status().as_u16();
    let headers = response.headers();
    let retry_after = headers
        .get(RETRY_AFTER)
        .and_then(|v| v.to_str().ok())
        .map(str::to_owned);
    let streaming = response.status().is_success()
        && is_event_stream(headers.get(CONTENT_TYPE).and_then(|v| v.to_str().ok()));
    if !streaming {
        return LiveStreamEnd {
            status,
            retry_after,
        };
    }
    if frames.send(LiveFrame::Open).is_err() {
        return LiveStreamEnd::no_response();
    }
    let mut body = response.bytes_stream();
    let mut carry = Utf8Carry::default();
    loop {
        let next = tokio::select! {
            () = token.cancelled() => break,
            next = body.next() => next,
        };
        match next {
            Some(Ok(bytes)) => {
                let text = carry.push(&bytes);
                if !text.is_empty() && frames.send(LiveFrame::Text { text }).is_err() {
                    break;
                }
            }
            Some(Err(e)) => {
                log::debug!("live stream dropped: {e}");
                return LiveStreamEnd::no_response();
            }
            None => break,
        }
    }
    LiveStreamEnd {
        status,
        retry_after: None,
    }
}

/// Streams `GET /api/live` to the webview as stream `id`; resolves when it
/// ends (dropped, closed by the server, or ended by `live_close` or the next
/// `live_stream`).
#[tauri::command]
pub async fn live_stream(
    state: State<'_, AppState>,
    slot: State<'_, LiveSlot>,
    id: u32,
    last_event_id: Option<String>,
    on_frame: Channel<LiveFrame>,
) -> AppResult<LiveStreamEnd> {
    let token = slot.replace(id);
    Ok(run(&state, &token, last_event_id.as_deref(), &on_frame).await)
}

/// Ends stream `id` (no-op when another stream replaced it).
#[tauri::command]
pub fn live_close(slot: State<'_, LiveSlot>, id: u32) {
    slot.close(id);
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;
    use std::sync::{Arc, Mutex as StdMutex};

    use tauri::ipc::InvokeResponseBody;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    use super::*;
    use crate::settings::Settings;

    #[test]
    fn utf8_split_between_chunks_is_kept_whole() {
        let text = "é€😀 ok";
        let bytes = text.as_bytes();
        for cut in 0..=bytes.len() {
            let mut carry = Utf8Carry::default();
            let mut out = carry.push(&bytes[..cut]);
            out.push_str(&carry.push(&bytes[cut..]));
            assert_eq!(out, text, "cut at {cut}");
        }
        let mut carry = Utf8Carry::default();
        let byte_by_byte: String = bytes.iter().map(|b| carry.push(&[*b])).collect();
        assert_eq!(byte_by_byte, text);
    }

    #[test]
    fn invalid_utf8_does_not_stall_the_stream() {
        let mut carry = Utf8Carry::default();
        assert_eq!(carry.push(&[b'a', 0xFF, b'b']), "a\u{FFFD}b");
    }

    #[test]
    fn only_event_stream_responses_are_streams() {
        assert!(is_event_stream(Some("text/event-stream")));
        assert!(is_event_stream(Some("Text/Event-Stream; charset=utf-8")));
        assert!(!is_event_stream(Some("text/html")));
        assert!(!is_event_stream(None));
    }

    #[test]
    fn a_new_stream_ends_the_old_one_and_late_closes_are_ignored() {
        let slot = LiveSlot::default();
        let first = slot.replace(1);
        let second = slot.replace(2);
        assert!(first.is_cancelled());
        slot.close(1);
        assert!(!second.is_cancelled());
        slot.close(2);
        assert!(second.is_cancelled());
    }

    #[test]
    fn frames_and_ends_serialize_as_the_webview_expects() {
        assert_eq!(
            serde_json::to_value(LiveFrame::Open).expect("json"),
            serde_json::json!({ "kind": "open" })
        );
        assert_eq!(
            serde_json::to_value(LiveFrame::Text { text: "x".into() }).expect("json"),
            serde_json::json!({ "kind": "text", "text": "x" })
        );
        let end = LiveStreamEnd {
            status: 429,
            retry_after: Some("30".into()),
        };
        assert_eq!(
            serde_json::to_value(end).expect("json"),
            serde_json::json!({ "status": 429, "retryAfter": "30" })
        );
    }

    /// One-connection HTTP server: answers with `head`, then writes `chunks`
    /// one by one. Returns the site origin and the request head it saw.
    async fn serve(
        head: &'static str,
        chunks: Vec<&'static [u8]>,
    ) -> (String, Arc<StdMutex<String>>) {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
            .await
            .expect("bind");
        let origin = format!(
            "http://127.0.0.1:{}",
            listener.local_addr().expect("addr").port()
        );
        let seen = Arc::new(StdMutex::new(String::new()));
        let log = Arc::clone(&seen);
        tokio::spawn(async move {
            let Ok((mut socket, _)) = listener.accept().await else {
                return;
            };
            let mut buf = vec![0u8; 4096];
            let read = socket.read(&mut buf).await.unwrap_or(0);
            *log.lock().expect("lock") = String::from_utf8_lossy(&buf[..read]).to_ascii_lowercase();
            let _ = socket.write_all(head.as_bytes()).await;
            for chunk in chunks {
                let _ = socket.write_all(chunk).await;
                let _ = socket.flush().await;
                tokio::time::sleep(std::time::Duration::from_millis(20)).await;
            }
            let _ = socket.shutdown().await;
        });
        (origin, seen)
    }

    fn state_for(origin: &str) -> AppState {
        let settings = Settings {
            site_url: origin.to_owned(),
            ..Settings::default()
        };
        AppState::new(settings, PathBuf::from("settings.json")).expect("state")
    }

    type Frames = Arc<StdMutex<Vec<serde_json::Value>>>;

    fn recording_channel() -> (Channel<LiveFrame>, Frames) {
        let frames: Frames = Arc::new(StdMutex::new(Vec::new()));
        let sink = Arc::clone(&frames);
        let channel = Channel::new(move |body: InvokeResponseBody| {
            if let InvokeResponseBody::Json(json) = body {
                sink.lock()
                    .expect("lock")
                    .push(serde_json::from_str(&json).expect("frame json"));
            }
            Ok(())
        });
        (channel, frames)
    }

    #[tokio::test]
    async fn streams_the_body_as_text_frames_with_the_cursor_sent() {
        let (origin, seen) = serve(
            "HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\nconnection: close\r\n\r\n",
            vec![b"event: ready\ndata: {\"x\":\"\xC3", b"\xA9\"}\n\n"],
        )
        .await;
        let state = state_for(&origin);
        let (channel, frames) = recording_channel();
        let end = run(&state, &CancellationToken::new(), Some("41"), &channel).await;
        assert_eq!(
            end,
            LiveStreamEnd {
                status: 200,
                retry_after: None
            }
        );
        let frames = frames.lock().expect("lock").clone();
        assert_eq!(frames[0], serde_json::json!({ "kind": "open" }));
        let text: String = frames[1..]
            .iter()
            .filter_map(|f| f["text"].as_str())
            .collect();
        assert_eq!(text, "event: ready\ndata: {\"x\":\"é\"}\n\n");
        let request = seen.lock().expect("lock").clone();
        assert!(request.starts_with("get /api/live "), "{request}");
        assert!(request.contains("last-event-id: 41"), "{request}");
        assert!(request.contains("accept: text/event-stream"), "{request}");
    }

    #[tokio::test]
    async fn error_responses_end_with_status_and_retry_after() {
        let (origin, _) = serve(
            "HTTP/1.1 429 Too Many Requests\r\nretry-after: 30\r\ncontent-length: 0\r\nconnection: close\r\n\r\n",
            Vec::new(),
        )
        .await;
        let state = state_for(&origin);
        let (channel, frames) = recording_channel();
        let end = run(&state, &CancellationToken::new(), None, &channel).await;
        assert_eq!(
            end,
            LiveStreamEnd {
                status: 429,
                retry_after: Some("30".into())
            }
        );
        assert!(frames.lock().expect("lock").is_empty());
    }

    #[tokio::test]
    async fn a_cancelled_stream_ends_at_once() {
        let (origin, _) = serve(
            "HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\nconnection: close\r\n\r\n",
            vec![b": hi\n\n"],
        )
        .await;
        let state = state_for(&origin);
        let (channel, _) = recording_channel();
        let token = CancellationToken::new();
        token.cancel();
        let end = run(&state, &token, None, &channel).await;
        assert_eq!(end, LiveStreamEnd::no_response());
    }
}
