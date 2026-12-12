//! Persistent user settings (`<app config dir>/settings.json`).

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};

pub const DEFAULT_SITE_URL: &str = "https://hype.titan.tf";
pub const MAX_LAUNCH_OPTIONS: usize = 512;
pub const MAX_CONCURRENCY: u8 = 16;
/// Closing to the tray is opt-in on Linux: many desktops (stock GNOME) show
/// no tray icon, and Tauri emits no tray click there, so a hidden window
/// would leave no visible way back or out (Settings also has a Quit button).
pub const DEFAULT_CLOSE_TO_TRAY: bool = !cfg!(target_os = "linux");

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FavoriteServer {
    pub address: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    /// Manual TF2 install override (game root, e.g. `.../common/Team Fortress 2`).
    pub tf2_path: Option<PathBuf>,
    pub launch_options: String,
    /// Parallel content downloads (1..=16).
    pub concurrency: u8,
    pub auto_update_content: bool,
    pub close_to_tray: bool,
    /// Website / API origin. The API lives at `${site_url}/api`.
    pub site_url: String,
    pub favorites: Vec<FavoriteServer>,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            tf2_path: None,
            launch_options: String::new(),
            concurrency: 4,
            auto_update_content: true,
            close_to_tray: DEFAULT_CLOSE_TO_TRAY,
            site_url: default_site_url(),
            favorites: Vec::new(),
        }
    }
}

/// Site origin baked in at build time (`TITAN_SITE_URL`). CI exports unset
/// repository variables as empty strings, so empty or invalid values fall
/// back to [`DEFAULT_SITE_URL`].
pub fn default_site_url() -> String {
    site_url_or_default(option_env!("TITAN_SITE_URL"))
}

fn site_url_or_default(raw: Option<&str>) -> String {
    raw.filter(|v| !v.trim().is_empty())
        .and_then(|v| validate_site_url(v).ok())
        .unwrap_or_else(|| DEFAULT_SITE_URL.to_owned())
}

/// Partial update sent by the UI (`update_settings`). `tf2Path: null` clears
/// the override; an absent field leaves it unchanged. The site URL is not
/// part of it: the session cookie is bound to that origin, so it can only be
/// changed in `settings.json` (or at build time), never over IPC.
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsPatch {
    #[serde(default, with = "double_option")]
    pub tf2_path: Option<Option<PathBuf>>,
    pub launch_options: Option<String>,
    pub concurrency: Option<u8>,
    pub auto_update_content: Option<bool>,
    pub close_to_tray: Option<bool>,
}

mod double_option {
    use serde::{Deserialize, Deserializer};

    pub fn deserialize<'de, T, D>(deserializer: D) -> Result<Option<Option<T>>, D::Error>
    where
        T: Deserialize<'de>,
        D: Deserializer<'de>,
    {
        Option::<T>::deserialize(deserializer).map(Some)
    }
}

/// Launch options are passed to Steam inside a URL; keep them printable.
pub fn validate_launch_options(options: &str) -> AppResult<()> {
    if options.len() > MAX_LAUNCH_OPTIONS {
        return Err(AppError::invalid("launch options are too long"));
    }
    if options.chars().any(|c| c.is_control()) {
        return Err(AppError::invalid(
            "launch options contain control characters",
        ));
    }
    Ok(())
}

pub fn validate_site_url(raw: &str) -> AppResult<String> {
    let url =
        url::Url::parse(raw.trim()).map_err(|e| AppError::invalid(format!("site URL: {e}")))?;
    let local = matches!(url.host_str(), Some("localhost" | "127.0.0.1"));
    if url.scheme() != "https" && !(url.scheme() == "http" && local) {
        return Err(AppError::invalid("site URL must use https"));
    }
    Ok(url.origin().ascii_serialization())
}

impl Settings {
    pub fn apply(&mut self, patch: SettingsPatch) -> AppResult<()> {
        if let Some(path) = patch.tf2_path {
            self.tf2_path = path;
        }
        if let Some(options) = patch.launch_options {
            validate_launch_options(&options)?;
            self.launch_options = options.trim().to_owned();
        }
        if let Some(concurrency) = patch.concurrency {
            self.concurrency = concurrency.clamp(1, MAX_CONCURRENCY);
        }
        if let Some(v) = patch.auto_update_content {
            self.auto_update_content = v;
        }
        if let Some(v) = patch.close_to_tray {
            self.close_to_tray = v;
        }
        Ok(())
    }

    pub fn api_url(&self, path: &str) -> String {
        format!("{}/api{}", self.site_origin(), path)
    }

    /// Normalised origin of `site_url` (what sessions are bound to).
    pub fn site_origin(&self) -> String {
        validate_site_url(&self.site_url).unwrap_or_else(|_| default_site_url())
    }

    /// Reads settings; a missing or corrupt file yields defaults (logged).
    pub async fn load(path: &Path) -> Self {
        match tokio::fs::read(path).await {
            Ok(bytes) => match serde_json::from_slice::<Settings>(&bytes) {
                Ok(mut settings) => {
                    settings.concurrency = settings.concurrency.clamp(1, MAX_CONCURRENCY);
                    settings.site_url = validate_site_url(&settings.site_url)
                        .unwrap_or_else(|_| default_site_url());
                    settings
                }
                Err(e) => {
                    log::warn!("settings file is corrupt ({e}); using defaults");
                    Self::default()
                }
            },
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Self::default(),
            Err(e) => {
                log::warn!("cannot read settings ({e}); using defaults");
                Self::default()
            }
        }
    }

    /// Atomic write: temp file + rename.
    pub async fn save(&self, path: &Path) -> AppResult<()> {
        if let Some(dir) = path.parent() {
            tokio::fs::create_dir_all(dir).await?;
        }
        let tmp = path.with_extension("json.tmp");
        tokio::fs::write(&tmp, serde_json::to_vec_pretty(self)?).await?;
        tokio::fs::rename(&tmp, path).await?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn patch_semantics() {
        let mut s = Settings {
            tf2_path: Some("/games/tf2".into()),
            ..Settings::default()
        };
        let patch: SettingsPatch = serde_json::from_str(r#"{"concurrency": 99}"#).expect("json");
        s.apply(patch).expect("apply");
        assert_eq!(s.concurrency, MAX_CONCURRENCY);
        assert!(s.tf2_path.is_some(), "absent field keeps the override");

        let patch: SettingsPatch = serde_json::from_str(r#"{"tf2Path": null}"#).expect("json");
        s.apply(patch).expect("apply");
        assert!(s.tf2_path.is_none(), "null clears the override");
    }

    #[test]
    fn close_to_tray_is_opt_in_on_linux() {
        let s: Settings = serde_json::from_str("{}").expect("json");
        assert_eq!(s.close_to_tray, !cfg!(target_os = "linux"));
        assert_eq!(Settings::default().close_to_tray, DEFAULT_CLOSE_TO_TRAY);
        // An explicit choice in settings.json is kept on every platform.
        let s: Settings = serde_json::from_str(r#"{"closeToTray": true}"#).expect("json");
        assert!(s.close_to_tray);
    }

    #[test]
    fn validates_launch_options_and_site() {
        assert!(validate_launch_options("-novid -high +exec autoexec").is_ok());
        assert!(validate_launch_options("a\nb").is_err());
        assert!(validate_launch_options(&"x".repeat(600)).is_err());
        assert_eq!(
            validate_site_url("https://titan.tf/foo").expect("ok"),
            "https://titan.tf"
        );
        assert!(validate_site_url("http://titan.tf").is_err());
        assert!(validate_site_url("http://localhost:3001").is_ok());
    }

    #[test]
    fn empty_build_time_site_url_falls_back() {
        assert_eq!(DEFAULT_SITE_URL, "https://hype.titan.tf");
        assert_eq!(site_url_or_default(Some("")), DEFAULT_SITE_URL);
        assert_eq!(site_url_or_default(Some("  ")), DEFAULT_SITE_URL);
        assert_eq!(site_url_or_default(Some("ftp://x")), DEFAULT_SITE_URL);
        assert_eq!(site_url_or_default(None), DEFAULT_SITE_URL);
        assert_eq!(
            site_url_or_default(Some("https://beta.titan.tf/")),
            "https://beta.titan.tf"
        );
        let defaults = Settings::default();
        assert!(validate_site_url(&defaults.site_url).is_ok());
        assert!(defaults.api_url("/content/packs").starts_with("http"));
    }

    #[test]
    fn site_url_is_not_patchable() {
        let mut s = Settings::default();
        let patch: SettingsPatch =
            serde_json::from_str(r#"{"siteUrl": "https://evil.example"}"#).expect("json");
        s.apply(patch).expect("apply");
        assert_eq!(s.site_url, Settings::default().site_url);
    }

    #[tokio::test]
    async fn invalid_site_url_on_disk_falls_back() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("settings.json");
        tokio::fs::write(&path, br#"{"siteUrl": ""}"#)
            .await
            .expect("write");
        assert_eq!(Settings::load(&path).await.site_url, default_site_url());
        tokio::fs::write(&path, br#"{"siteUrl": "http://localhost:3001/"}"#)
            .await
            .expect("write");
        assert_eq!(
            Settings::load(&path).await.site_url,
            "http://localhost:3001"
        );
    }

    #[tokio::test]
    async fn roundtrip_and_corrupt_file() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("settings.json");
        assert_eq!(Settings::load(&path).await, Settings::default());
        let s = Settings {
            launch_options: "-novid".into(),
            ..Settings::default()
        };
        s.save(&path).await.expect("save");
        assert_eq!(Settings::load(&path).await, s);
        tokio::fs::write(&path, b"{nope").await.expect("write");
        assert_eq!(Settings::load(&path).await, Settings::default());
    }
}
