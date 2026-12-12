//! Content-type detection for `tf/custom` entries and a VPK directory reader
//! (pure logic, unit-tested).

use std::io::Read;
use std::path::Path;

use serde::Serialize;

use crate::content::manifest::STATE_FILE;

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq, PartialOrd, Ord, Hash)]
#[serde(rename_all = "snake_case")]
pub enum ContentType {
    TitanPack,
    Hud,
    Hitsound,
    Map,
    Skin,
    Sound,
    Config,
    Other,
}

const HITSOUND_FILES: [&str; 6] = [
    "sound/ui/hitsound.wav",
    "sound/ui/killsound.wav",
    "sound/ui/hitsound.mp3",
    "sound/ui/killsound.mp3",
    "sound/ui/hitsound.ogg",
    "sound/ui/killsound.ogg",
];

/// Classifies an entry from its (lowercase, `/`-separated) file paths.
pub fn classify<'a>(name: &str, paths: impl IntoIterator<Item = &'a str>) -> ContentType {
    let mut hud = false;
    let mut hitsound = false;
    let mut map = false;
    let mut skin = false;
    let mut sound = false;
    let mut config = false;
    let mut titan = false;
    for path in paths {
        let path = path.trim_start_matches('/');
        if path == STATE_FILE {
            titan = true;
        } else if path.starts_with("resource/ui/")
            || path == "resource/clientscheme.res"
            || path == "scripts/hudlayout.res"
            || path == "scripts/hudanimations_tf.txt"
        {
            hud = true;
        } else if HITSOUND_FILES.contains(&path) {
            hitsound = true;
        } else if path.starts_with("maps/") {
            map = true;
        } else if path.starts_with("materials/")
            || path.starts_with("models/")
            || path.starts_with("particles/")
        {
            skin = true;
        } else if path.starts_with("sound/") {
            sound = true;
        } else if path.starts_with("cfg/") {
            config = true;
        }
    }
    if titan && name.to_ascii_lowercase().starts_with("titan-") {
        ContentType::TitanPack
    } else if hud {
        ContentType::Hud
    } else if hitsound {
        ContentType::Hitsound
    } else if map {
        ContentType::Map
    } else if skin {
        ContentType::Skin
    } else if sound {
        ContentType::Sound
    } else if config {
        ContentType::Config
    } else {
        ContentType::Other
    }
}

/// Files at an entry's root (readme, info.vdf…) never conflict in-game.
pub fn is_conflict_candidate(path: &str) -> bool {
    path.contains('/') && path != STATE_FILE
}

/* ----------------------------------- VPK ---------------------------------- */

const VPK_SIGNATURE: u32 = 0x55aa_1234;
/// Directory trees larger than this are refused (corrupt / hostile files).
const MAX_TREE: u32 = 64 * 1024 * 1024;

#[derive(Debug, PartialEq, Eq)]
pub enum VpkError {
    Io(std::io::ErrorKind),
    NotVpk,
    Corrupt,
}

impl From<std::io::Error> for VpkError {
    fn from(e: std::io::Error) -> Self {
        Self::Io(e.kind())
    }
}

fn u32_at(buf: &[u8], at: usize) -> Option<u32> {
    buf.get(at..at + 4)
        .and_then(|b| b.try_into().ok())
        .map(u32::from_le_bytes)
}

/// Lists the files in a VPK (v1/v2) from its directory tree, lowercased.
pub fn vpk_paths_from_bytes(header_and_tree: &[u8]) -> Result<Vec<String>, VpkError> {
    if u32_at(header_and_tree, 0) != Some(VPK_SIGNATURE) {
        return Err(VpkError::NotVpk);
    }
    let version = u32_at(header_and_tree, 4).ok_or(VpkError::Corrupt)?;
    let tree_size = u32_at(header_and_tree, 8).ok_or(VpkError::Corrupt)?;
    let header_len = match version {
        1 => 12,
        2 => 28,
        _ => return Err(VpkError::Corrupt),
    };
    let tree = header_and_tree
        .get(header_len..header_len + tree_size as usize)
        .ok_or(VpkError::Corrupt)?;

    let mut pos = 0usize;
    let read_str = |pos: &mut usize| -> Result<String, VpkError> {
        let rest = tree.get(*pos..).ok_or(VpkError::Corrupt)?;
        let end = rest.iter().position(|&b| b == 0).ok_or(VpkError::Corrupt)?;
        let s = String::from_utf8_lossy(&rest[..end]).into_owned();
        *pos += end + 1;
        Ok(s)
    };
    let mut out = Vec::new();
    loop {
        let ext = read_str(&mut pos)?;
        if ext.is_empty() {
            break;
        }
        loop {
            let dir = read_str(&mut pos)?;
            if dir.is_empty() {
                break;
            }
            loop {
                let name = read_str(&mut pos)?;
                if name.is_empty() {
                    break;
                }
                // crc(4) preload(2) archive(2) offset(4) length(4) terminator(2)
                let meta = tree.get(pos..pos + 18).ok_or(VpkError::Corrupt)?;
                let preload = u16::from_le_bytes([meta[4], meta[5]]) as usize;
                pos += 18 + preload;
                let mut path = String::new();
                if dir != " " {
                    path.push_str(dir.trim_matches('/'));
                    path.push('/');
                }
                path.push_str(&name);
                if ext != " " {
                    path.push('.');
                    path.push_str(&ext);
                }
                out.push(path.to_ascii_lowercase());
            }
        }
    }
    Ok(out)
}

/// Reads only the header + directory tree of a VPK file.
pub fn vpk_paths(path: &Path) -> Result<Vec<String>, VpkError> {
    use std::io::{Seek, SeekFrom};

    let mut file = std::fs::File::open(path)?;
    let mut header = [0u8; 12];
    file.read_exact(&mut header).map_err(|_| VpkError::NotVpk)?;
    if u32_at(&header, 0) != Some(VPK_SIGNATURE) {
        return Err(VpkError::NotVpk);
    }
    let tree_size = u32_at(&header, 8).ok_or(VpkError::Corrupt)?;
    if tree_size > MAX_TREE {
        return Err(VpkError::Corrupt);
    }
    let header_len: u64 = if u32_at(&header, 4) == Some(1) {
        12
    } else {
        28
    };
    file.seek(SeekFrom::Start(0))?;
    let mut buf = Vec::with_capacity((header_len + u64::from(tree_size)) as usize);
    file.take(header_len + u64::from(tree_size))
        .read_to_end(&mut buf)?;
    vpk_paths_from_bytes(&buf)
}

/// `foo_dir.vpk` → Some("foo"); chunk files `foo_000.vpk` → None.
pub fn vpk_dir_stem(file_name: &str) -> Option<&str> {
    file_name.strip_suffix("_dir.vpk")
}

/// True when `file` is exactly `<stem>_NNN.vpk` (ASCII case-insensitive), so
/// chunks of `my_dir.vpk` never match `my_hud_000.vpk`.
pub fn is_chunk_of(stem: &str, file: &str) -> bool {
    let file = file.to_ascii_lowercase();
    let stem = stem.to_ascii_lowercase();
    file.strip_prefix(stem.as_str())
        .and_then(|rest| rest.strip_prefix('_'))
        .and_then(|rest| rest.strip_suffix(".vpk"))
        .is_some_and(|n| n.len() == 3 && n.bytes().all(|b| b.is_ascii_digit()))
}

/// True for `foo_123.vpk` data chunks.
pub fn is_vpk_chunk(file_name: &str) -> bool {
    file_name
        .strip_suffix(".vpk")
        .and_then(|s| s.rsplit_once('_'))
        .is_some_and(|(_, n)| n.len() == 3 && n.bytes().all(|b| b.is_ascii_digit()))
}

#[cfg(test)]
pub fn build_vpk(version: u32, files: &[(&str, &str, &str)]) -> Vec<u8> {
    // files: (ext, dir, name) — grouped naively one group per file.
    let mut tree = Vec::new();
    for (ext, dir, name) in files {
        for s in [ext, dir, name] {
            tree.extend_from_slice(s.as_bytes());
            tree.push(0);
        }
        tree.extend_from_slice(&[0u8; 4]); // crc
        tree.extend_from_slice(&2u16.to_le_bytes()); // preload bytes
        tree.extend_from_slice(&0x7fffu16.to_le_bytes());
        tree.extend_from_slice(&[0u8; 8]);
        tree.extend_from_slice(&0xffffu16.to_le_bytes());
        tree.extend_from_slice(b"pp"); // preload data
        tree.push(0); // end names
        tree.push(0); // end dirs
    }
    tree.push(0); // end exts
    let mut out = Vec::new();
    out.extend_from_slice(&VPK_SIGNATURE.to_le_bytes());
    out.extend_from_slice(&version.to_le_bytes());
    out.extend_from_slice(&(tree.len() as u32).to_le_bytes());
    if version == 2 {
        out.extend_from_slice(&[0u8; 16]);
    }
    out.extend_from_slice(&tree);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classifies_common_mods() {
        assert_eq!(
            classify("toonhud", ["resource/ui/hudplayerhealth.res", "info.vdf"]),
            ContentType::Hud
        );
        assert_eq!(
            classify("hits", ["sound/ui/hitsound.wav"]),
            ContentType::Hitsound
        );
        assert_eq!(
            classify("skins", ["materials/models/weapons/c_rocket.vtf"]),
            ContentType::Skin
        );
        assert_eq!(classify("cfgs", ["cfg/autoexec.cfg"]), ContentType::Config);
        assert_eq!(
            classify("m", ["maps/pl_x.bsp", "materials/x.vtf"]),
            ContentType::Map
        );
        assert_eq!(classify("s", ["sound/vo/x.wav"]), ContentType::Sound);
        assert_eq!(
            classify("titan-core", [".titan-pack.json", "materials/a.vtf"]),
            ContentType::TitanPack
        );
        assert_eq!(
            classify("fake", [".titan-pack.json", "materials/a.vtf"]),
            ContentType::Skin
        );
        assert_eq!(classify("x", ["readme.txt"]), ContentType::Other);
    }

    #[test]
    fn parses_vpk_trees() {
        for version in [1, 2] {
            let bytes = build_vpk(
                version,
                &[
                    ("res", "resource/ui", "HudPlayerHealth"),
                    ("wav", "sound/ui", "hitsound"),
                    ("txt", " ", "readme"),
                ],
            );
            let paths = vpk_paths_from_bytes(&bytes).expect("parse");
            assert_eq!(
                paths,
                [
                    "resource/ui/hudplayerhealth.res",
                    "sound/ui/hitsound.wav",
                    "readme.txt"
                ]
            );
        }
        assert_eq!(
            vpk_paths_from_bytes(b"nope nope nope"),
            Err(VpkError::NotVpk)
        );
        let mut truncated = build_vpk(1, &[("res", "a", "b")]);
        truncated.truncate(truncated.len() - 5);
        assert_eq!(vpk_paths_from_bytes(&truncated), Err(VpkError::Corrupt));
    }

    #[test]
    fn reads_vpk_from_disk() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("hud.vpk");
        std::fs::write(&path, build_vpk(2, &[("res", "resource/ui", "a")])).expect("write");
        assert_eq!(vpk_paths(&path).expect("read"), ["resource/ui/a.res"]);
    }

    #[test]
    fn vpk_names() {
        assert_eq!(vpk_dir_stem("hud_dir.vpk"), Some("hud"));
        assert_eq!(vpk_dir_stem("hud.vpk"), None);
        assert!(is_vpk_chunk("hud_000.vpk"));
        assert!(!is_vpk_chunk("hud_dir.vpk"));
        assert!(!is_vpk_chunk("my_hud.vpk"));
        assert!(is_chunk_of("my", "my_000.vpk"));
        assert!(is_chunk_of("MyHud", "myhud_012.VPK"));
        assert!(!is_chunk_of("my", "my_hud_000.vpk"));
        assert!(!is_chunk_of("my", "my_dir.vpk"));
        assert!(!is_chunk_of("my", "my_0000.vpk"));
        assert!(!is_chunk_of("my", "mya_000.vpk"));
    }
}
