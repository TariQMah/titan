//! Manifest types, path safety and delta planning (pure logic).

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};

/// How `install_content_pack` treats what is already on disk.
#[derive(Debug, Clone, Copy, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum InstallMode {
    /// Install or delta-update using the recorded state.
    #[default]
    Install,
    /// Re-hash files on disk and fix anything missing or corrupted.
    Repair,
    /// Download every file again into staging, ignoring what is on disk, and
    /// swap it in: a clean copy after old content (e.g. the retired Titan 2
    /// DLC) was moved out of tf/custom.
    Fresh,
}

/// File written inside each installed pack folder.
pub const STATE_FILE: &str = ".titan-pack.json";
pub const PACK_PREFIX: &str = "titan-";
const MAX_PATH_LENGTH: usize = 240;
/// Same caps as the server's publish schema.
pub const MAX_PACK_FILES: usize = 20_000;
pub const MAX_FILE_SIZE: u64 = 4 * 1024 * 1024 * 1024;
pub const MAX_PACK_SIZE: u64 = 64 * 1024 * 1024 * 1024;
pub const MAX_URL_LENGTH: usize = 1024;
/// Largest manifest response accepted (20k files × path + URL + hash).
pub const MAX_MANIFEST_BYTES: u64 = 48 * 1024 * 1024;
/// Suffixes the installer uses for its own temporary files.
const RESERVED_SUFFIXES: [&str; 2] = [".part", ".tmp"];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PackSummary {
    pub key: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    pub version: String,
    pub tree_hash: String,
    pub total_size: u64,
    pub file_count: u64,
    pub published_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ManifestFile {
    pub path: String,
    pub size: u64,
    pub sha256: String,
    pub url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Manifest {
    #[serde(flatten)]
    pub summary: PackSummary,
    pub files: Vec<ManifestFile>,
}

/// One installed file as recorded in `.titan-pack.json`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct LocalFile {
    pub path: String,
    pub size: u64,
    pub sha256: String,
}

/// Contents of `.titan-pack.json`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LocalPack {
    pub key: String,
    pub name: String,
    pub version: String,
    pub tree_hash: String,
    pub installed_at: u64,
    pub files: Vec<LocalFile>,
}

impl LocalPack {
    pub fn total_size(&self) -> u64 {
        self.files.iter().map(|f| f.size).fold(0, u64::saturating_add)
    }
}

/// Pack keys become folder names: lowercase slug only.
pub fn is_valid_key(key: &str) -> bool {
    let bytes = key.as_bytes();
    !bytes.is_empty()
        && bytes.len() <= 48
        && bytes[0].is_ascii_alphanumeric()
        && bytes
            .iter()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || *b == b'-')
}

pub fn pack_dir_name(key: &str) -> String {
    format!("{PACK_PREFIX}{key}")
}

/// Mirrors the server's `isSafeContentPath`: relative, `/`-separated, no
/// `.`/`..` or hidden (leading-dot) segments, no drive letters or Windows
/// device names (`con`, `nul.vtf`), no installer temp suffixes
/// (`.part`/`.tmp`), conservative charset.
pub fn is_safe_path(path: &str) -> bool {
    if path.is_empty()
        || path.len() > MAX_PATH_LENGTH
        || path.starts_with('/')
        || path.contains('\\')
        || path.contains(':')
    {
        return false;
    }
    let lower = path.to_ascii_lowercase();
    if RESERVED_SUFFIXES.iter().any(|s| lower.ends_with(s)) {
        return false;
    }
    path.split('/').all(|segment| {
        !segment.is_empty()
            && !segment.starts_with('.')
            && !segment.ends_with('.')
            && !segment.ends_with(' ')
            && !crate::tf2::is_reserved_device_name(segment)
            && segment.chars().all(|c| {
                c.is_ascii_alphanumeric() || matches!(c, '_' | ' ' | '.' | '+' | '(' | ')' | '[' | ']' | '-')
            })
    })
}

/// Download URLs: https with a DNS host, no credentials, default port, at
/// most `MAX_URL_LENGTH`. Debug builds also accept http on loopback (local
/// test servers).
pub fn is_allowed_url(raw: &str) -> bool {
    if raw.len() > MAX_URL_LENGTH {
        return false;
    }
    let Ok(url) = url::Url::parse(raw) else {
        return false;
    };
    if !url.username().is_empty() || url.password().is_some() {
        return false;
    }
    let loopback = match url.host() {
        Some(url::Host::Domain(d)) => d.eq_ignore_ascii_case("localhost"),
        Some(url::Host::Ipv4(ip)) => ip.is_loopback(),
        Some(url::Host::Ipv6(ip)) => ip.is_loopback(),
        None => return false,
    };
    if loopback {
        return cfg!(debug_assertions) && matches!(url.scheme(), "http" | "https");
    }
    url.scheme() == "https" && matches!(url.host(), Some(url::Host::Domain(_))) && url.port().is_none()
}

fn is_sha256(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

/// Validates a manifest before anything touches disk.
pub fn validate_manifest(manifest: &Manifest) -> AppResult<()> {
    if !is_valid_key(&manifest.summary.key) {
        return Err(AppError::UnsafePath(manifest.summary.key.clone()));
    }
    if manifest.files.len() > MAX_PACK_FILES {
        return Err(AppError::invalid(format!("pack has more than {MAX_PACK_FILES} files")));
    }
    let mut seen = std::collections::HashSet::new();
    let mut total = 0u64;
    for file in &manifest.files {
        if !is_safe_path(&file.path) || file.path.eq_ignore_ascii_case(STATE_FILE) {
            return Err(AppError::UnsafePath(file.path.clone()));
        }
        if !is_sha256(&file.sha256) {
            return Err(AppError::invalid(format!("bad sha256 for {}", file.path)));
        }
        if !is_allowed_url(&file.url) {
            return Err(AppError::invalid(format!("bad URL for {}", file.path)));
        }
        if file.size > MAX_FILE_SIZE {
            return Err(AppError::invalid(format!("{} is too large", file.path)));
        }
        total = total
            .checked_add(file.size)
            .filter(|t| *t <= MAX_PACK_SIZE)
            .ok_or_else(|| AppError::invalid("pack is too large"))?;
        if !seen.insert(file.path.to_ascii_lowercase()) {
            return Err(AppError::invalid(format!("duplicate path {}", file.path)));
        }
    }
    if total != manifest.summary.total_size {
        return Err(AppError::invalid("manifest size does not match its file list"));
    }
    // A path can't be both a file and a folder (`a` and `a/b`).
    for path in &seen {
        let mut prefix = path.as_str();
        while let Some((parent, _)) = prefix.rsplit_once('/') {
            if seen.contains(parent) {
                return Err(AppError::invalid(format!("{parent} is both a file and a folder")));
            }
            prefix = parent;
        }
    }
    Ok(())
}

/// Joins a validated manifest path onto a base directory.
pub fn join_safe(base: &Path, path: &str) -> AppResult<PathBuf> {
    if !is_safe_path(path) {
        return Err(AppError::UnsafePath(path.to_owned()));
    }
    Ok(path.split('/').fold(base.to_path_buf(), |acc, seg| acc.join(seg)))
}

/// What an install/update has to do.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Plan {
    /// Files to fetch (new or changed).
    pub download: Vec<ManifestFile>,
    /// Files already present with the right hash (reused from the install).
    pub keep: Vec<ManifestFile>,
    /// Paths present locally but not in the manifest.
    pub remove: Vec<String>,
}

impl Plan {
    pub fn download_bytes(&self) -> u64 {
        self.download.iter().map(|f| f.size).fold(0, u64::saturating_add)
    }

    pub fn keep_bytes(&self) -> u64 {
        self.keep.iter().map(|f| f.size).fold(0, u64::saturating_add)
    }

    pub fn is_noop(&self) -> bool {
        self.download.is_empty() && self.remove.is_empty()
    }
}

/// Delta plan: compares the manifest with what is installed (by sha256+size).
pub fn plan(manifest: &Manifest, local: &[LocalFile]) -> Plan {
    let local: HashMap<&str, &LocalFile> = local.iter().map(|f| (f.path.as_str(), f)).collect();
    let mut out = Plan::default();
    for file in &manifest.files {
        match local.get(file.path.as_str()) {
            Some(l) if l.sha256 == file.sha256 && l.size == file.size => out.keep.push(file.clone()),
            _ => out.download.push(file.clone()),
        }
    }
    let wanted: std::collections::HashSet<&str> = manifest.files.iter().map(|f| f.path.as_str()).collect();
    out.remove = local
        .keys()
        .filter(|p| !wanted.contains(*p))
        .map(|p| (*p).to_owned())
        .collect();
    out.remove.sort();
    out
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum PackStatus {
    NotInstalled,
    Installed,
    Outdated,
    Disabled,
    /// Installed but no longer offered by the server.
    Removed,
}

pub fn status(remote: Option<&PackSummary>, local: Option<&LocalPack>, disabled: bool) -> PackStatus {
    match (remote, local) {
        (_, None) => PackStatus::NotInstalled,
        (_, Some(_)) if disabled => PackStatus::Disabled,
        (None, Some(_)) => PackStatus::Removed,
        (Some(r), Some(l)) if r.tree_hash == l.tree_hash => PackStatus::Installed,
        (Some(_), Some(_)) => PackStatus::Outdated,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mf(path: &str, sha: char, size: u64) -> ManifestFile {
        ManifestFile {
            path: path.into(),
            size,
            sha256: sha.to_string().repeat(64),
            url: format!("https://cdn/{path}"),
        }
    }

    fn lf(path: &str, sha: char, size: u64) -> LocalFile {
        LocalFile {
            path: path.into(),
            size,
            sha256: sha.to_string().repeat(64),
        }
    }

    fn manifest(files: Vec<ManifestFile>) -> Manifest {
        Manifest {
            summary: PackSummary {
                key: "core".into(),
                name: "Core".into(),
                description: String::new(),
                version: "1".into(),
                tree_hash: "t".into(),
                total_size: files.iter().map(|f| f.size).sum(),
                file_count: files.len() as u64,
                published_at: String::new(),
            },
            files,
        }
    }

    #[test]
    fn safe_paths() {
        for ok in ["materials/a.vtf", "sound/kill (1).wav", "models/a[b]/c+d.mdl"] {
            assert!(is_safe_path(ok), "{ok}");
        }
        for bad in ["", "/a", "../a", "a/../b", "a/./b", "a//b", "a\\b", "C:/a", "a/b.", "a/b ", "a/<b>", "a/ü"] {
            assert!(!is_safe_path(bad), "{bad}");
        }
        // Windows device names, hidden files and the installer's temp names.
        for bad in [
            "materials/con.vtf",
            "materials/NUL",
            "aux/a.vmt",
            "com1.vmt",
            ".titan-pack.json",
            ".titan-pack.json.tmp",
            "a/.hidden",
            "a/x.vtf.part",
            "a/x.TMP",
        ] {
            assert!(!is_safe_path(bad), "{bad}");
        }
        assert!(is_safe_path("materials/console/a.vtf"));
        assert!(is_safe_path("a/x.part.vtf"));
        let base = Path::new("/base");
        assert_eq!(join_safe(base, "a/b.vtf").expect("ok"), Path::new("/base/a/b.vtf"));
        assert!(join_safe(base, "../x").is_err());
    }

    #[test]
    fn keys() {
        assert!(is_valid_key("core"));
        assert!(is_valid_key("maps-2026"));
        assert!(!is_valid_key("-x"));
        assert!(!is_valid_key("Core"));
        assert!(!is_valid_key("a/b"));
        assert!(!is_valid_key(""));
    }

    #[test]
    fn validates_manifest() {
        assert!(validate_manifest(&manifest(vec![mf("a/b", 'a', 1)])).is_ok());
        assert!(validate_manifest(&manifest(vec![mf("../b", 'a', 1)])).is_err());
        assert!(validate_manifest(&manifest(vec![mf("a", 'a', 1), mf("A", 'b', 1)])).is_err());
        assert!(validate_manifest(&manifest(vec![mf(STATE_FILE, 'a', 1)])).is_err());
        let mut bad_hash = mf("a", 'a', 1);
        bad_hash.sha256 = "xyz".into();
        assert!(validate_manifest(&manifest(vec![bad_hash])).is_err());
        for url in [
            "file:///etc/passwd",
            "http://cdn.example.com/a",
            "https://user:pw@cdn.example.com/a",
            "https://192.168.1.1/cgi-bin/reboot",
            "https://cdn.example.com:8443/a",
        ] {
            let mut bad_url = mf("a", 'a', 1);
            bad_url.url = url.into();
            assert!(validate_manifest(&manifest(vec![bad_url])).is_err(), "{url}");
        }
        let mut long_url = mf("a", 'a', 1);
        long_url.url = format!("https://cdn.example.com/{}", "a".repeat(MAX_URL_LENGTH));
        assert!(validate_manifest(&manifest(vec![long_url])).is_err());
        // File + folder with the same name.
        assert!(validate_manifest(&manifest(vec![mf("a", 'a', 1), mf("a/b", 'b', 1)])).is_err());
        assert!(validate_manifest(&manifest(vec![mf("A/b", 'a', 1), mf("a/b/c", 'b', 1)])).is_err());
        assert!(validate_manifest(&manifest(vec![mf("a/b", 'a', 1), mf("a/c", 'b', 1)])).is_ok());
    }

    #[test]
    fn rejects_oversized_or_overflowing_manifests() {
        // Sizes that would wrap a u64 sum to a tiny number.
        let mut m = manifest(vec![mf("a", 'a', 1), mf("b", 'b', 1)]);
        m.files[0].size = 1 << 63;
        m.files[1].size = 1 << 63;
        m.summary.total_size = 0;
        assert!(validate_manifest(&m).is_err());
        let huge = manifest(vec![mf("a", 'a', MAX_FILE_SIZE + 1)]);
        assert!(validate_manifest(&huge).is_err());
        let many = manifest((0..=MAX_PACK_FILES).map(|i| mf(&format!("f{i}"), 'a', 0)).collect());
        assert!(validate_manifest(&many).is_err());
        let mut lying = manifest(vec![mf("a", 'a', 5)]);
        lying.summary.total_size = 1;
        assert!(validate_manifest(&lying).is_err());
        let plan = Plan {
            download: vec![mf("a", 'a', u64::MAX), mf("b", 'b', 2)],
            ..Plan::default()
        };
        assert_eq!(plan.download_bytes(), u64::MAX, "saturates instead of wrapping");
    }

    #[test]
    fn delta_plan_only_changed_files() {
        let m = manifest(vec![mf("same", 'a', 1), mf("changed", 'b', 2), mf("resized", 'c', 3), mf("new", 'd', 4)]);
        let local = vec![lf("same", 'a', 1), lf("changed", 'x', 2), lf("resized", 'c', 99), lf("gone", 'e', 5)];
        let p = plan(&m, &local);
        let names = |v: &[ManifestFile]| v.iter().map(|f| f.path.clone()).collect::<Vec<_>>();
        assert_eq!(names(&p.keep), ["same"]);
        assert_eq!(names(&p.download), ["changed", "resized", "new"]);
        assert_eq!(p.remove, ["gone"]);
        assert_eq!(p.download_bytes(), 9);
        assert!(!p.is_noop());

        let fresh = plan(&m, &[]);
        assert_eq!(fresh.download.len(), 4);
        let same = plan(&manifest(vec![mf("same", 'a', 1)]), &[lf("same", 'a', 1)]);
        assert!(same.is_noop());
    }

    #[test]
    fn pack_status() {
        let remote = manifest(vec![]).summary;
        let local = LocalPack {
            key: "core".into(),
            name: "Core".into(),
            version: "1".into(),
            tree_hash: "t".into(),
            installed_at: 0,
            files: vec![],
        };
        assert_eq!(status(Some(&remote), None, false), PackStatus::NotInstalled);
        assert_eq!(status(Some(&remote), Some(&local), false), PackStatus::Installed);
        assert_eq!(status(Some(&remote), Some(&local), true), PackStatus::Disabled);
        assert_eq!(status(None, Some(&local), false), PackStatus::Removed);
        let old = LocalPack { tree_hash: "old".into(), ..local };
        assert_eq!(status(Some(&remote), Some(&old), false), PackStatus::Outdated);
    }

    #[test]
    fn manifest_json_shape() {
        let json = r#"{"key":"core","name":"Core","description":"","version":"2026.01.01-abcd","treeHash":"t","totalSize":5,"fileCount":1,"publishedAt":"2026-01-01T00:00:00.000Z","files":[{"path":"a","size":5,"sha256":"aa","url":"https://x/a"}]}"#;
        let m: Manifest = serde_json::from_str(json).expect("parse");
        assert_eq!(m.summary.total_size, 5);
        assert_eq!(m.files[0].path, "a");
    }

    #[test]
    fn install_modes_parse_from_the_ui() {
        let mode = |s: &str| serde_json::from_str::<InstallMode>(s).expect("mode");
        assert_eq!(mode("\"install\""), InstallMode::Install);
        assert_eq!(mode("\"repair\""), InstallMode::Repair);
        assert_eq!(mode("\"fresh\""), InstallMode::Fresh);
        assert_eq!(InstallMode::default(), InstallMode::Install);
    }

    #[test]
    fn a_fresh_plan_downloads_every_file() {
        let plan = plan(&manifest(vec![mf("a", 'a', 1), mf("b", 'b', 2)]), &[]);
        assert_eq!(plan.download.len(), 2);
        assert!(plan.keep.is_empty() && plan.remove.is_empty());
    }
}
