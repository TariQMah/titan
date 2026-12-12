//! `tf/custom` manager: list entries (folders + VPKs) with type detection,
//! sizes and conflicts; enable/disable (move to `tf/custom_disabled`); open;
//! delete; backup/restore.

pub mod backup;
pub mod detect;

use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::Serialize;
use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;

use self::detect::{
    classify, is_chunk_of, is_conflict_candidate, is_vpk_chunk, vpk_dir_stem, vpk_paths,
    ContentType,
};
use crate::content::manifest::{is_valid_key, PACK_PREFIX};
use crate::error::{AppError, AppResult};
use crate::fsutil;
use crate::state::AppState;
use crate::tf2::{is_plain_name, Tf2Install};

/// Max conflict rows returned to the UI (the total is reported separately).
const MAX_CONFLICTS: usize = 1000;

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum EntryKind {
    Folder,
    Vpk,
    File,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomEntry {
    /// File/folder name inside `custom/` or `custom_disabled/`.
    pub name: String,
    pub kind: EntryKind,
    pub enabled: bool,
    pub content_type: ContentType,
    pub size: u64,
    pub file_count: u64,
    pub modified: Option<u64>,
    /// Extra files moved with the entry (multi-chunk VPK data files).
    pub chunks: Vec<String>,
    /// Number of this entry's files that also exist in another enabled entry.
    pub conflicts: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Conflict {
    pub path: String,
    pub entries: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomOverview {
    pub custom_dir: PathBuf,
    pub disabled_dir: PathBuf,
    pub entries: Vec<CustomEntry>,
    pub conflicts: Vec<Conflict>,
    pub conflict_count: usize,
    pub total_size: u64,
}

struct Scanned {
    entry: CustomEntry,
    paths: Vec<String>,
}

fn modified_secs(meta: &std::fs::Metadata) -> Option<u64> {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
}

fn rel_lower(base: &Path, path: &Path) -> Option<String> {
    path.strip_prefix(base).ok().map(|rel| {
        rel.components()
            .map(|c| c.as_os_str().to_string_lossy().to_ascii_lowercase())
            .collect::<Vec<_>>()
            .join("/")
    })
}

fn scan_folder(path: &Path, name: &str, enabled: bool) -> Scanned {
    let mut size = 0;
    let mut paths = Vec::new();
    for entry in walkdir::WalkDir::new(path)
        .follow_links(false)
        .into_iter()
        .filter_map(Result::ok)
    {
        if !entry.file_type().is_file() {
            continue;
        }
        size += entry.metadata().map(|m| m.len()).unwrap_or(0);
        if let Some(rel) = rel_lower(path, entry.path()) {
            paths.push(rel);
        }
    }
    let modified = std::fs::metadata(path).ok().and_then(|m| modified_secs(&m));
    Scanned {
        entry: CustomEntry {
            name: name.to_owned(),
            kind: EntryKind::Folder,
            enabled,
            content_type: classify(name, paths.iter().map(String::as_str)),
            size,
            file_count: paths.len() as u64,
            modified,
            chunks: Vec::new(),
            conflicts: 0,
        },
        paths,
    }
}

fn scan_vpk(dir: &Path, name: &str, enabled: bool, siblings: &[String]) -> Scanned {
    let path = dir.join(name);
    let meta = std::fs::metadata(&path).ok();
    let lower = name.to_ascii_lowercase();
    let chunks: Vec<String> = vpk_dir_stem(&lower)
        .map(|stem| {
            siblings
                .iter()
                .filter(|s| is_chunk_of(stem, s))
                .cloned()
                .collect()
        })
        .unwrap_or_default();
    let size = meta.as_ref().map_or(0, std::fs::Metadata::len)
        + chunks
            .iter()
            .filter_map(|c| std::fs::metadata(dir.join(c)).ok())
            .map(|m| m.len())
            .sum::<u64>();
    let paths = vpk_paths(&path).unwrap_or_else(|e| {
        log::debug!("cannot read VPK {name}: {e:?}");
        Vec::new()
    });
    Scanned {
        entry: CustomEntry {
            name: name.to_owned(),
            kind: EntryKind::Vpk,
            enabled,
            content_type: classify(name, paths.iter().map(String::as_str)),
            size,
            file_count: paths.len() as u64,
            modified: meta.as_ref().and_then(modified_secs),
            chunks,
            conflicts: 0,
        },
        paths,
    }
}

fn scan_dir(dir: &Path, enabled: bool) -> Vec<Scanned> {
    let Ok(read) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut names: Vec<(String, bool)> = read
        .filter_map(Result::ok)
        .map(|e| {
            // `Path::is_dir` follows symlinks / junctions (common for HUD
            // development); `DirEntry::file_type` would not.
            let is_dir = e.path().is_dir();
            (e.file_name().to_string_lossy().into_owned(), is_dir)
        })
        .collect();
    names.sort_by_key(|a| a.0.to_ascii_lowercase());
    let files: Vec<String> = names
        .iter()
        .filter(|(_, d)| !d)
        .map(|(n, _)| n.clone())
        .collect();
    let vpk_stems: Vec<String> = files
        .iter()
        .filter_map(|f| vpk_dir_stem(&f.to_ascii_lowercase()).map(str::to_owned))
        .collect();
    names
        .iter()
        .filter_map(|(name, is_dir)| {
            let lower = name.to_ascii_lowercase();
            if *is_dir {
                Some(scan_folder(&dir.join(name), name, enabled))
            } else if lower.ends_with(".vpk") {
                // Chunks are listed under their `_dir.vpk`.
                (!is_vpk_chunk(&lower) || !vpk_stems.iter().any(|stem| is_chunk_of(stem, &lower)))
                    .then(|| scan_vpk(dir, name, enabled, &files))
            } else {
                let meta = std::fs::metadata(dir.join(name)).ok();
                Some(Scanned {
                    entry: CustomEntry {
                        name: name.clone(),
                        kind: EntryKind::File,
                        enabled,
                        content_type: ContentType::Other,
                        size: meta.as_ref().map_or(0, std::fs::Metadata::len),
                        file_count: 1,
                        modified: meta.as_ref().and_then(modified_secs),
                        chunks: Vec::new(),
                        conflicts: 0,
                    },
                    paths: Vec::new(),
                })
            }
        })
        .collect()
}

/// Same relative path provided by more than one enabled entry.
pub fn find_conflicts<'a>(
    entries: impl IntoIterator<Item = (&'a str, &'a [String])>,
) -> Vec<Conflict> {
    let mut by_path: BTreeMap<&str, Vec<&str>> = BTreeMap::new();
    for (name, paths) in entries {
        for path in paths.iter().filter(|p| is_conflict_candidate(p)) {
            let owners = by_path.entry(path.as_str()).or_default();
            if !owners.contains(&name) {
                owners.push(name);
            }
        }
    }
    by_path
        .into_iter()
        .filter(|(_, owners)| owners.len() > 1)
        .map(|(path, owners)| Conflict {
            path: path.to_owned(),
            entries: owners.into_iter().map(str::to_owned).collect(),
        })
        .collect()
}

pub fn overview_blocking(tf2: &Tf2Install) -> CustomOverview {
    let mut scanned = scan_dir(&tf2.custom_dir, true);
    scanned.extend(scan_dir(&tf2.disabled_dir(), false));
    let enabled: Vec<(&str, &[String])> = scanned
        .iter()
        .filter(|s| s.entry.enabled)
        .map(|s| (s.entry.name.as_str(), s.paths.as_slice()))
        .collect();
    let conflicts = find_conflicts(enabled);
    let mut per_entry: HashMap<String, u64> = HashMap::new();
    for conflict in &conflicts {
        for name in &conflict.entries {
            *per_entry.entry(name.clone()).or_default() += 1;
        }
    }
    let entries: Vec<CustomEntry> = scanned
        .into_iter()
        .map(|mut s| {
            if s.entry.enabled {
                s.entry.conflicts = per_entry.get(&s.entry.name).copied().unwrap_or(0);
            }
            s.entry
        })
        .collect();
    let conflict_count = conflicts.len();
    CustomOverview {
        custom_dir: tf2.custom_dir.clone(),
        disabled_dir: tf2.disabled_dir(),
        total_size: entries.iter().map(|e| e.size).sum(),
        entries,
        conflicts: conflicts.into_iter().take(MAX_CONFLICTS).collect(),
        conflict_count,
    }
}

#[tauri::command]
pub async fn list_custom_entries(state: State<'_, AppState>) -> AppResult<CustomOverview> {
    let tf2 = state.tf2().await?;
    Ok(tokio::task::spawn_blocking(move || overview_blocking(&tf2)).await?)
}

/// Paths (entry + VPK chunks) that make up an entry.
///
/// `name` must be a plain name *and* exactly match an entry listed in `dir`
/// (so names Windows would normalise, like `...` → the folder itself, can
/// never select the folder). Symlinked entries are handled as links.
fn entry_files(dir: &Path, name: &str) -> AppResult<Vec<PathBuf>> {
    if !is_plain_name(name) {
        return Err(AppError::UnsafePath(name.to_owned()));
    }
    let listed: Vec<(String, PathBuf)> = std::fs::read_dir(dir)
        .map(|read| {
            read.filter_map(Result::ok)
                .map(|e| (e.file_name().to_string_lossy().into_owned(), e.path()))
                .collect()
        })
        .unwrap_or_default();
    let Some((_, main)) = listed.iter().find(|(n, _)| n == name) else {
        return Err(AppError::NotFound(name.to_owned()));
    };
    let mut out = vec![main.clone()];
    if let Some(stem) = vpk_dir_stem(&name.to_ascii_lowercase()) {
        out.extend(
            listed
                .iter()
                .filter(|(file, _)| is_chunk_of(stem, file))
                .map(|(_, path)| path.clone()),
        );
    }
    Ok(out)
}

/// Job key for an entry: Titan packs share the content job of their pack so
/// toggling/deleting one can't race an install; other entries get their own.
fn entry_job_key(name: &str) -> String {
    let lower = name.to_ascii_lowercase();
    match lower.strip_prefix(PACK_PREFIX) {
        Some(key) if is_valid_key(key) => format!("content:{key}"),
        _ => format!("custom:entry:{lower}"),
    }
}

fn dirs_for(tf2: &Tf2Install, enabled: bool) -> (PathBuf, PathBuf) {
    if enabled {
        (tf2.custom_dir.clone(), tf2.disabled_dir())
    } else {
        (tf2.disabled_dir(), tf2.custom_dir.clone())
    }
}

/// Moves an entry between `custom/` and `custom_disabled/`.
#[tauri::command]
pub async fn set_custom_entry_enabled(
    state: State<'_, AppState>,
    name: String,
    enabled: bool,
) -> AppResult<()> {
    let tf2 = state.tf2().await?;
    let _guard = state.begin_job(&entry_job_key(&name))?;
    // Currently in the opposite state.
    let (from, to) = dirs_for(&tf2, !enabled);
    tokio::task::spawn_blocking(move || -> AppResult<()> {
        let files = entry_files(&from, &name)?;
        std::fs::create_dir_all(&to)?;
        for file in &files {
            if let Some(file_name) = file.file_name() {
                if to.join(file_name).exists() {
                    return Err(AppError::AlreadyExists(
                        file_name.to_string_lossy().into_owned(),
                    ));
                }
            }
        }
        for file in files {
            if let Some(file_name) = file.file_name() {
                crate::fsutil::rename_retry(&file, &to.join(file_name))?;
            }
        }
        log::info!(
            "custom: {name} {}",
            if enabled { "enabled" } else { "disabled" }
        );
        Ok(())
    })
    .await?
}

#[tauri::command]
pub async fn delete_custom_entry(
    state: State<'_, AppState>,
    name: String,
    enabled: bool,
) -> AppResult<()> {
    let tf2 = state.tf2().await?;
    let _guard = state.begin_job(&entry_job_key(&name))?;
    let (dir, _) = dirs_for(&tf2, enabled);
    tokio::task::spawn_blocking(move || -> AppResult<()> {
        for file in entry_files(&dir, &name)? {
            // `symlink_metadata`: a symlinked folder is removed as a link,
            // never followed.
            let is_real_dir = std::fs::symlink_metadata(&file).is_ok_and(|m| m.is_dir());
            if is_real_dir {
                std::fs::remove_dir_all(&file)
                    .map_err(|e| fsutil::wrap("cannot delete", &file, e))?;
            } else {
                fsutil::remove_file(&file)?;
            }
        }
        log::info!("custom: deleted {name}");
        Ok(())
    })
    .await?
}

/// Opens `custom/` (or reveals one entry) in the OS file manager.
#[tauri::command]
pub async fn open_custom_folder(
    app: AppHandle,
    state: State<'_, AppState>,
    name: Option<String>,
    enabled: Option<bool>,
) -> AppResult<()> {
    let tf2 = state.tf2().await?;
    let (dir, _) = dirs_for(&tf2, enabled.unwrap_or(true));
    tokio::fs::create_dir_all(&dir).await?;
    let result = match name {
        Some(name) => {
            let files = entry_files(&dir, &name)?;
            let target = files.into_iter().next().ok_or(AppError::NotFound(name))?;
            app.opener().reveal_item_in_dir(target)
        }
        None => app.opener().open_path(dir.to_string_lossy(), None::<&str>),
    };
    result.map_err(|e| AppError::invalid(e.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fake_tf2(root: &Path) -> Tf2Install {
        let tf = root.join("tf");
        std::fs::create_dir_all(tf.join("custom")).expect("mkdir");
        Tf2Install {
            game_dir: root.to_path_buf(),
            custom_dir: tf.join("custom"),
            tf_dir: tf,
            patch_version: None,
            source: "manual",
        }
    }

    fn write(path: &Path, data: &[u8]) {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).expect("mkdir");
        }
        std::fs::write(path, data).expect("write");
    }

    #[test]
    fn lists_types_sizes_and_conflicts() {
        let dir = tempfile::tempdir().expect("tempdir");
        let tf2 = fake_tf2(dir.path());
        let custom = &tf2.custom_dir;
        write(
            &custom.join("myhud/resource/ui/hudplayerhealth.res"),
            b"12345",
        );
        write(&custom.join("myhud/info.vdf"), b"x");
        write(&custom.join("skins/materials/models/a.vtf"), b"abc");
        write(&custom.join("skins/resource/ui/hudplayerhealth.res"), b"1");
        write(
            &custom.join("hits_dir.vpk"),
            &detect::build_vpk(2, &[("wav", "sound/ui", "hitsound")]),
        );
        write(&custom.join("hits_000.vpk"), b"chunkdata");
        write(&custom.join("readme.txt"), b"hi");
        write(&tf2.disabled_dir().join("old/cfg/autoexec.cfg"), b"x");
        write(
            &tf2.disabled_dir()
                .join("old/resource/ui/hudplayerhealth.res"),
            b"x",
        );

        let o = overview_blocking(&tf2);
        let find = |n: &str| o.entries.iter().find(|e| e.name == n).expect(n);
        assert_eq!(
            o.entries.len(),
            5,
            "{:?}",
            o.entries.iter().map(|e| &e.name).collect::<Vec<_>>()
        );
        assert_eq!(find("myhud").content_type, ContentType::Hud);
        assert_eq!(find("myhud").size, 6);
        assert_eq!(find("skins").content_type, ContentType::Hud);
        let hits = find("hits_dir.vpk");
        assert_eq!(hits.kind, EntryKind::Vpk);
        assert_eq!(hits.content_type, ContentType::Hitsound);
        assert_eq!(hits.chunks, ["hits_000.vpk"]);
        assert_eq!(find("readme.txt").kind, EntryKind::File);
        assert!(!find("old").enabled);

        // Disabled entries never conflict; info.vdf at the root is ignored.
        assert_eq!(o.conflict_count, 1);
        assert_eq!(o.conflicts[0].path, "resource/ui/hudplayerhealth.res");
        assert_eq!(o.conflicts[0].entries, ["myhud", "skins"]);
        assert_eq!(find("myhud").conflicts, 1);
    }

    #[test]
    fn entry_files_rejects_traversal_and_collects_chunks() {
        let dir = tempfile::tempdir().expect("tempdir");
        write(&dir.path().join("a_dir.vpk"), b"x");
        write(&dir.path().join("a_000.vpk"), b"x");
        write(&dir.path().join("a_001.vpk"), b"x");
        write(&dir.path().join("ab_000.vpk"), b"x");
        assert_eq!(entry_files(dir.path(), "a_dir.vpk").expect("ok").len(), 3);
        assert!(entry_files(dir.path(), "../x").is_err());
        assert!(matches!(
            entry_files(dir.path(), "missing"),
            Err(AppError::NotFound(_))
        ));
        // Names Windows would normalise to the folder itself.
        for bad in ["...", " ", "a_dir.vpk.", "a_dir.vpk "] {
            assert!(
                matches!(entry_files(dir.path(), bad), Err(AppError::UnsafePath(_))),
                "{bad:?}"
            );
        }
        // Must match a listed entry exactly (no case folding / normalisation).
        assert!(matches!(
            entry_files(dir.path(), "A_DIR.vpk"),
            Err(AppError::NotFound(_))
        ));
    }

    #[test]
    fn overlapping_vpk_stems_keep_their_own_chunks() {
        let dir = tempfile::tempdir().expect("tempdir");
        let tf2 = fake_tf2(dir.path());
        let custom = &tf2.custom_dir;
        let vpk = detect::build_vpk(2, &[("res", "resource/ui", "a")]);
        write(&custom.join("my_dir.vpk"), &vpk);
        write(&custom.join("my_000.vpk"), b"1");
        write(&custom.join("my_hud_dir.vpk"), &vpk);
        write(&custom.join("my_hud_000.vpk"), b"22");
        write(&custom.join("my_hud_001.vpk"), b"333");

        let mut files: Vec<String> = entry_files(custom, "my_dir.vpk")
            .expect("files")
            .iter()
            .map(|p| p.file_name().expect("name").to_string_lossy().into_owned())
            .collect();
        files.sort();
        assert_eq!(files, ["my_000.vpk", "my_dir.vpk"]);
        assert_eq!(
            entry_files(custom, "my_hud_dir.vpk").expect("files").len(),
            3
        );

        let o = overview_blocking(&tf2);
        let names: Vec<&str> = o.entries.iter().map(|e| e.name.as_str()).collect();
        assert_eq!(names, ["my_dir.vpk", "my_hud_dir.vpk"]);
        assert_eq!(o.entries[0].chunks, ["my_000.vpk"]);
        assert_eq!(o.entries[0].size, vpk.len() as u64 + 1);
        assert_eq!(o.entries[1].chunks, ["my_hud_000.vpk", "my_hud_001.vpk"]);
    }

    #[test]
    fn mixed_case_vpk_chunks_are_grouped() {
        let dir = tempfile::tempdir().expect("tempdir");
        let tf2 = fake_tf2(dir.path());
        write(
            &tf2.custom_dir.join("MyHud_DIR.vpk"),
            &detect::build_vpk(1, &[("res", "a", "b")]),
        );
        write(&tf2.custom_dir.join("MyHud_000.vpk"), b"chunk");
        let o = overview_blocking(&tf2);
        assert_eq!(o.entries.len(), 1);
        assert_eq!(o.entries[0].chunks, ["MyHud_000.vpk"]);
    }

    #[test]
    fn titan_pack_entries_share_the_content_job() {
        assert_eq!(entry_job_key("titan-core"), "content:core");
        assert_eq!(entry_job_key("Titan-Maps"), "content:maps");
        assert_eq!(entry_job_key("toonhud"), "custom:entry:toonhud");
        assert_eq!(entry_job_key("titan-"), "custom:entry:titan-");
    }
}
