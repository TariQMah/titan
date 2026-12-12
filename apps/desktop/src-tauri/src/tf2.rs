//! TF2 install validation and well-known folders.

use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::error::{AppError, AppResult};
use crate::steam;

/// Folder names under `tf/` used by the app.
pub const CUSTOM_DIR: &str = "custom";
pub const DISABLED_DIR: &str = "custom_disabled";
/// Scratch space for downloads/swaps; on the same volume as `custom/` so
/// renames are atomic. TF2 never mounts it.
pub const STAGING_DIR: &str = "titan_staging";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Tf2Install {
    /// Game root (`.../Team Fortress 2`).
    pub game_dir: PathBuf,
    pub tf_dir: PathBuf,
    pub custom_dir: PathBuf,
    /// `PatchVersion` from `tf/steam.inf`, when present.
    pub patch_version: Option<String>,
    /// `auto` (detected) or `manual` (settings override).
    pub source: &'static str,
}

impl Tf2Install {
    pub fn disabled_dir(&self) -> PathBuf {
        self.tf_dir.join(DISABLED_DIR)
    }

    pub fn staging_dir(&self) -> PathBuf {
        self.tf_dir.join(STAGING_DIR)
    }

    /// Content pack staging (`titan_staging/packs/<key>` and `<key>.old`).
    /// Each use of `titan_staging` has its own sub-folder so a pack key can
    /// never collide with a restore folder.
    pub fn packs_staging_dir(&self) -> PathBuf {
        self.staging_dir().join("packs")
    }

    /// Backup extraction (`titan_staging/restore/<ts>`).
    pub fn restore_staging_dir(&self) -> PathBuf {
        self.staging_dir().join("restore")
    }

    /// Folders replaced by a restore (`titan_staging/pre-restore/<ts>`).
    pub fn pre_restore_dir(&self) -> PathBuf {
        self.staging_dir().join("pre-restore")
    }
}

/// Accepts the game root or its `tf` folder; requires `tf/gameinfo.txt`
/// that parses and names a game.
pub fn validate(path: &Path, source: &'static str) -> AppResult<Tf2Install> {
    let game_dir = if path
        .file_name()
        .is_some_and(|n| n.eq_ignore_ascii_case("tf"))
        && path.join("gameinfo.txt").is_file()
    {
        path.parent()
            .map(Path::to_path_buf)
            .unwrap_or_else(|| path.to_path_buf())
    } else {
        path.to_path_buf()
    };
    let tf_dir = game_dir.join("tf");
    let gameinfo = tf_dir.join("gameinfo.txt");
    let src = std::fs::read_to_string(&gameinfo)
        .map_err(|_| AppError::InvalidTf2Path(format!("{} is missing", gameinfo.display())))?;
    let parsed = steam::vdf::parse(&src)
        .map_err(|e| AppError::InvalidTf2Path(format!("gameinfo.txt: {e}")))?;
    if parsed.get("GameInfo").is_none() {
        return Err(AppError::InvalidTf2Path(
            "gameinfo.txt has no GameInfo block".into(),
        ));
    }
    let patch_version = std::fs::read_to_string(tf_dir.join("steam.inf"))
        .ok()
        .and_then(|inf| parse_patch_version(&inf));
    Ok(Tf2Install {
        custom_dir: tf_dir.join(CUSTOM_DIR),
        game_dir,
        tf_dir,
        patch_version,
        source,
    })
}

fn parse_patch_version(inf: &str) -> Option<String> {
    inf.lines()
        .filter_map(|line| line.split_once('='))
        .find(|(k, _)| k.trim().eq_ignore_ascii_case("PatchVersion"))
        .map(|(_, v)| v.trim().to_owned())
}

/// Manual override first, else the first valid detected install.
pub fn resolve(manual: Option<&Path>) -> AppResult<Tf2Install> {
    if let Some(path) = manual {
        return validate(path, "manual");
    }
    steam::scan()
        .tf2_candidates
        .iter()
        .find_map(|p| validate(p, "auto").ok())
        .ok_or(AppError::Tf2NotFound)
}

/// DOS device names that Windows maps to devices in any folder and with any
/// extension (`nul.vtf`, `com1.vmt`): compared on the part before the first dot.
pub fn is_reserved_device_name(segment: &str) -> bool {
    let base = segment
        .split('.')
        .next()
        .unwrap_or(segment)
        .trim_end()
        .to_ascii_lowercase();
    match base.as_str() {
        "con" | "prn" | "aux" | "nul" | "conin$" | "conout$" | "clock$" => true,
        _ => {
            let bytes = base.as_bytes();
            bytes.len() == 4
                && (base.starts_with("com") || base.starts_with("lpt"))
                && bytes[3].is_ascii_digit()
        }
    }
}

/// Rejects names that could escape a folder or that Windows would resolve to
/// something else: separators, drive prefixes, `.`/`..`, names made only of
/// dots/spaces or ending in a dot/space (Win32 strips those, so `...` would
/// resolve to the folder itself), reserved characters, control characters
/// and DOS device names.
pub fn is_plain_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 255
        && !name.ends_with(['.', ' '])
        && !name.starts_with(' ')
        && !name.chars().all(|c| c == '.' || c == ' ')
        && !name.contains(['/', '\\', ':', '<', '>', '"', '|', '?', '*'])
        && !name.chars().any(char::is_control)
        && !is_reserved_device_name(name)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fake_game(dir: &Path) -> PathBuf {
        let game = dir.join("Team Fortress 2");
        std::fs::create_dir_all(game.join("tf")).expect("mkdir");
        std::fs::write(
            game.join("tf/gameinfo.txt"),
            "\"GameInfo\" { game \"Team Fortress 2\" }",
        )
        .expect("write");
        std::fs::write(
            game.join("tf/steam.inf"),
            "ClientVersion=1\nPatchVersion=9530000\n",
        )
        .expect("write");
        game
    }

    #[test]
    fn validates_game_root_and_tf_dir() {
        let dir = tempfile::tempdir().expect("tempdir");
        let game = fake_game(dir.path());
        let a = validate(&game, "manual").expect("root");
        let b = validate(&game.join("tf"), "manual").expect("tf dir");
        assert_eq!(a.game_dir, b.game_dir);
        assert_eq!(a.custom_dir, game.join("tf/custom"));
        assert_eq!(a.patch_version.as_deref(), Some("9530000"));
        assert!(validate(dir.path(), "manual").is_err());
    }

    #[test]
    fn rejects_bad_gameinfo() {
        let dir = tempfile::tempdir().expect("tempdir");
        std::fs::create_dir_all(dir.path().join("tf")).expect("mkdir");
        std::fs::write(dir.path().join("tf/gameinfo.txt"), "\"Other\" {}").expect("write");
        assert!(matches!(
            validate(dir.path(), "manual"),
            Err(AppError::InvalidTf2Path(_))
        ));
    }

    #[test]
    fn plain_names() {
        assert!(is_plain_name("my-hud"));
        assert!(is_plain_name("hitsound.vpk"));
        assert!(is_plain_name(".hidden"));
        assert!(is_plain_name("console-hud"));
        for bad in [
            "", ".", "..", "...", " ", ". .", "a/b", "a\\b", "C:x", "hud.", "hud ", " hud", "a*b",
            "a?b", "a|b", "a\u{1}b", "con", "NUL.vtf", "com1.vmt", "LPT9", "aux.res",
        ] {
            assert!(!is_plain_name(bad), "{bad:?}");
        }
        assert!(is_reserved_device_name("Com3.txt"));
        assert!(!is_reserved_device_name("com10"));
        assert!(!is_reserved_device_name("console"));
    }
}
