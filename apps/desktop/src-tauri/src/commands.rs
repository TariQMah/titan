//! Settings, game detection and app-level commands.

use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_opener::OpenerExt;

use crate::api;
use crate::error::{AppError, AppResult};
use crate::settings::{Settings, SettingsPatch};
use crate::state::AppState;
use crate::steam::{self, Library};
use crate::tf2::{self, Tf2Install};

#[tauri::command]
pub async fn get_settings(state: State<'_, AppState>) -> AppResult<Settings> {
    Ok(state.settings().await)
}

#[tauri::command]
pub async fn update_settings(
    state: State<'_, AppState>,
    patch: SettingsPatch,
) -> AppResult<Settings> {
    if let Some(Some(path)) = &patch.tf2_path {
        let path = path.clone();
        tokio::task::spawn_blocking(move || tf2::validate(&path, "manual")).await??;
    }
    let mut settings = state.settings.write().await;
    let mut next = settings.clone();
    next.apply(patch)?;
    next.save(&state.settings_path).await?;
    *settings = next.clone();
    Ok(next)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameStatus {
    pub steam_roots: Vec<PathBuf>,
    pub libraries: Vec<Library>,
    pub candidates: Vec<PathBuf>,
    pub install: Option<Tf2Install>,
    /// Why the configured/detected path is unusable.
    pub error: Option<String>,
    pub platform: &'static str,
}

/// Scans Steam libraries and resolves the active TF2 install.
#[tauri::command]
pub async fn detect_game(state: State<'_, AppState>) -> AppResult<GameStatus> {
    let manual = state.settings.read().await.tf2_path.clone();
    tokio::task::spawn_blocking(move || {
        let scan = steam::scan();
        let resolved = match &manual {
            Some(path) => tf2::validate(path, "manual"),
            None => scan
                .tf2_candidates
                .iter()
                .find_map(|p| tf2::validate(p, "auto").ok())
                .ok_or(AppError::Tf2NotFound),
        };
        GameStatus {
            error: resolved.as_ref().err().map(ToString::to_string),
            install: resolved.ok(),
            steam_roots: scan.steam_roots,
            libraries: scan.libraries,
            candidates: scan.tf2_candidates,
            platform: std::env::consts::OS,
        }
    })
    .await
    .map_err(AppError::from)
}

/// Validates a folder without saving it.
#[tauri::command]
pub async fn validate_tf2_path(path: PathBuf) -> AppResult<Tf2Install> {
    tokio::task::spawn_blocking(move || tf2::validate(&path, "manual")).await?
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub version: String,
    pub platform: &'static str,
    pub arch: &'static str,
    pub log_dir: Option<PathBuf>,
    pub updater_configured: bool,
}

#[tauri::command]
pub fn app_info(app: AppHandle) -> AppInfo {
    AppInfo {
        version: app.package_info().version.to_string(),
        platform: std::env::consts::OS,
        arch: std::env::consts::ARCH,
        log_dir: app.path().app_log_dir().ok(),
        updater_configured: crate::updater::pubkey().is_some(),
    }
}

/// Quits the app (the tray's Quit, reachable from the window: on desktops
/// without a tray host the hidden window would otherwise be the only way out).
#[tauri::command]
pub fn quit_app(app: AppHandle) {
    app.exit(0);
}

#[tauri::command]
pub async fn open_logs_dir(app: AppHandle) -> AppResult<()> {
    let dir = app.path().app_log_dir()?;
    tokio::fs::create_dir_all(&dir).await?;
    app.opener()
        .open_path(dir.to_string_lossy(), None::<&str>)
        .map_err(|e| AppError::invalid(e.to_string()))
}

/// A crash caught by the UI's root error boundary (`report_client_error`).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientErrorReport {
    pub message: String,
    pub name: Option<String>,
    pub request_id: Option<String>,
    pub route: Option<String>,
    pub stack: Option<String>,
}

/// At most `max` characters (the API trims to the same bounds).
fn clip(value: &str, max: usize) -> String {
    value.chars().take(max).collect()
}

/// The `POST /api/core/client-errors` body for a report of this build.
pub fn client_error_body(report: &ClientErrorReport, version: &str) -> serde_json::Value {
    let message = if report.message.trim().is_empty() {
        "Error"
    } else {
        report.message.as_str()
    };
    let mut body = serde_json::json!({
        "app": "desktop",
        "message": clip(message, 500),
        "version": clip(version, 32),
    });
    let optional = [
        ("name", &report.name, 64),
        ("requestId", &report.request_id, 64),
        ("route", &report.route, 200),
        ("stack", &report.stack, 4000),
    ];
    for (key, value, max) in optional {
        if let Some(value) = value.as_deref().filter(|v| !v.trim().is_empty()) {
            let value = if key == "route" {
                value.split('?').next().unwrap_or_default()
            } else {
                value
            };
            body[key] = serde_json::Value::String(clip(value, max));
        }
    }
    body
}

/// Reports a UI crash to the API (best effort: failures are only logged).
#[tauri::command]
pub async fn report_client_error(
    app: AppHandle,
    state: State<'_, AppState>,
    report: ClientErrorReport,
) -> AppResult<()> {
    let body = client_error_body(&report, &app.package_info().version.to_string());
    if let Err(e) = api::post_json(&state, "/core/client-errors", &body).await {
        log::warn!("client error report failed: {e}");
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{client_error_body, ClientErrorReport};

    #[test]
    fn client_error_body_is_bounded_and_drops_the_query() {
        let report = ClientErrorReport {
            message: "x".repeat(600),
            name: Some("TypeError".into()),
            request_id: None,
            route: Some("/servers?tab=favorites".into()),
            stack: Some(String::new()),
        };
        let body = client_error_body(&report, "0.1.0");
        assert_eq!(body["app"], "desktop");
        assert_eq!(body["message"].as_str().map(str::len), Some(500));
        assert_eq!(body["route"], "/servers");
        assert_eq!(body["version"], "0.1.0");
        assert!(body.get("requestId").is_none());
        assert!(body.get("stack").is_none());
    }
}
