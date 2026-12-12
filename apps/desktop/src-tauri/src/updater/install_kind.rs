//! How the Windows installer runs for an update.
//!
//! The setup from titan.tf installs per user (NSIS `currentUser`, under
//! `%LOCALAPPDATA%`), where the installer needs no elevation, so it runs
//! quiet (`/S`): no window at all, and it opens the app again when done.
//! An NSIS install in a folder the user cannot write, or an MSI install,
//! keeps the passive mode (a small progress bar), because a quiet run there
//! would fail on the elevation prompt it cannot show. The updater picks
//! the matching bundle itself (`windows-x86_64-nsis` or `-msi` in
//! latest.json, by the bundle type compiled into the exe).
//!
//! The minisign check and the pubkey are not touched here.

use std::path::Path;

use serde_json::Value;

/// The installer mode for this install, as the updater config names it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum InstallMode {
    Quiet,
    Passive,
}

impl InstallMode {
    fn name(self) -> &'static str {
        match self {
            Self::Quiet => "quiet",
            Self::Passive => "passive",
        }
    }
}

/// Quiet only for an NSIS install (its `uninstall.exe` sits beside the exe)
/// in a folder the user can write.
pub fn install_mode(has_nsis_uninstaller: bool, dir_writable: bool) -> InstallMode {
    if has_nsis_uninstaller && dir_writable {
        InstallMode::Quiet
    } else {
        InstallMode::Passive
    }
}

/// Whether a file can be created in `dir` without elevation: create one with
/// a name of our own and delete it again. Any error means no.
fn dir_writable(dir: &Path) -> bool {
    let probe = dir.join(format!(".titan-update-probe-{}", std::process::id()));
    match std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&probe)
    {
        Ok(file) => {
            drop(file);
            std::fs::remove_file(&probe).is_ok()
        }
        Err(_) => false,
    }
}

fn detect_install_mode() -> InstallMode {
    let dir = tauri::utils::platform::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(Path::to_path_buf));
    let Some(dir) = dir else {
        return InstallMode::Passive;
    };
    let has_uninstaller = dir.join("uninstall.exe").is_file();
    // The write probe only matters for an NSIS install.
    install_mode(has_uninstaller, has_uninstaller && dir_writable(&dir))
}

/// Writes the Windows install mode into the updater plugin's JSON config.
/// Returns false when there is no updater config to change.
pub fn apply_install_mode(updater: &mut Value, mode: InstallMode) -> bool {
    let Some(config) = updater.as_object_mut() else {
        return false;
    };
    let windows = config
        .entry("windows")
        .or_insert_with(|| Value::Object(serde_json::Map::new()));
    match windows.as_object_mut() {
        Some(windows) => {
            windows.insert("installMode".into(), Value::String(mode.name().into()));
            true
        }
        None => false,
    }
}

/// Called before the Tauri builder starts, so the updater plugin reads the
/// mode for this install. Only Windows reads it.
pub fn configure<R: tauri::Runtime>(context: &mut tauri::Context<R>) {
    if !cfg!(windows) {
        return;
    }
    let mode = detect_install_mode();
    let plugins = &mut context.config_mut().plugins.0;
    let changed = plugins
        .get_mut("updater")
        .is_some_and(|updater| apply_install_mode(updater, mode));
    // Runs before the log plugin exists, hence stderr.
    if changed {
        eprintln!("[updater] updates install {}", mode.name());
    } else {
        eprintln!("[updater] no updater config to change");
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn quiet_only_for_a_writable_nsis_install() {
        assert_eq!(install_mode(true, true), InstallMode::Quiet);
        assert_eq!(install_mode(true, false), InstallMode::Passive);
        assert_eq!(install_mode(false, true), InstallMode::Passive);
        assert_eq!(install_mode(false, false), InstallMode::Passive);
    }

    #[test]
    fn write_probe_leaves_nothing_behind() {
        let dir = tempfile::tempdir().unwrap();
        assert!(dir_writable(dir.path()));
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0);
        assert!(!dir_writable(&dir.path().join("missing")));
    }

    #[test]
    fn mode_is_written_and_the_rest_kept() {
        let mut updater = json!({
            "pubkey": "KEY",
            "endpoints": ["https://downloads.titan.tf/launcher/latest.json"],
            "windows": { "installMode": "passive" }
        });
        assert!(apply_install_mode(&mut updater, InstallMode::Quiet));
        assert_eq!(updater["windows"]["installMode"], "quiet");
        assert_eq!(updater["pubkey"], "KEY");
        assert_eq!(updater["endpoints"].as_array().unwrap().len(), 1);

        let mut bare = json!({ "pubkey": "KEY" });
        assert!(apply_install_mode(&mut bare, InstallMode::Passive));
        assert_eq!(bare["windows"]["installMode"], "passive");

        assert!(!apply_install_mode(&mut json!(null), InstallMode::Quiet));
        assert!(!apply_install_mode(
            &mut json!({ "windows": 1 }),
            InstallMode::Quiet
        ));
    }
}
