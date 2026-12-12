//! Filesystem helpers shared by content installs and backup restores.

use std::io::ErrorKind;
use std::path::Path;
use std::time::Duration;

use crate::error::{AppError, AppResult};

/// Total time spent retrying a rename that fails because files are open.
const LOCK_RETRY_DELAYS_MS: [u64; 6] = [100, 250, 500, 1000, 2000, 3000];

/// Windows reports "file in use" as ERROR_ACCESS_DENIED (5) or
/// ERROR_SHARING_VIOLATION (32) / ERROR_LOCK_VIOLATION (33).
fn is_lock_error(e: &std::io::Error) -> bool {
    is_lock_error_on(cfg!(windows), e)
}

/// [`is_lock_error`] for a given platform (unit-tested on every OS).
fn is_lock_error_on(windows: bool, e: &std::io::Error) -> bool {
    windows
        && (e.kind() == ErrorKind::PermissionDenied
            || matches!(e.raw_os_error(), Some(5 | 32 | 33)))
}

/// Maps an I/O error to an [`AppError`] that names `path`.
pub fn wrap(action: &'static str, path: &Path, source: std::io::Error) -> AppError {
    let path = path.display().to_string();
    if is_lock_error(&source) {
        AppError::InUse { path, source }
    } else {
        AppError::Fs {
            action,
            path,
            source,
        }
    }
}

/// `rename` that retries briefly while another program (TF2, antivirus,
/// Explorer) holds files inside `from`, then fails with a message naming the
/// path instead of a bare OS error.
pub fn rename_retry(from: &Path, to: &Path) -> AppResult<()> {
    let mut delays = LOCK_RETRY_DELAYS_MS.iter();
    loop {
        match std::fs::rename(from, to) {
            Ok(()) => return Ok(()),
            Err(e) if is_lock_error(&e) => match delays.next() {
                Some(ms) => std::thread::sleep(Duration::from_millis(*ms)),
                None => return Err(wrap("cannot move", from, e)),
            },
            Err(e) => return Err(wrap("cannot move", from, e)),
        }
    }
}

/// Async wrapper around [`rename_retry`].
pub async fn rename_retry_async(from: &Path, to: &Path) -> AppResult<()> {
    let (from, to) = (from.to_path_buf(), to.to_path_buf());
    tokio::task::spawn_blocking(move || rename_retry(&from, &to)).await?
}

/// `remove_file` that also deletes read-only files (Windows' DeleteFileW
/// refuses them; `remove_dir_all` already handles them) and names the path
/// on failure.
pub fn remove_file(path: &Path) -> AppResult<()> {
    let first = std::fs::remove_file(path);
    let Err(e) = first else { return Ok(()) };
    if e.kind() == ErrorKind::PermissionDenied && clear_readonly(path) {
        return std::fs::remove_file(path).map_err(|e| wrap("cannot delete", path, e));
    }
    Err(wrap("cannot delete", path, e))
}

/// Clears the Windows read-only attribute; true when it was set and is now
/// cleared. On Unix, deleting depends on the folder's permissions, not the
/// file's, so there is nothing to clear.
#[cfg(windows)]
fn clear_readonly(path: &Path) -> bool {
    let Ok(meta) = std::fs::symlink_metadata(path) else {
        return false;
    };
    let mut perms = meta.permissions();
    if !perms.readonly() {
        return false;
    }
    #[allow(clippy::permissions_set_readonly_false)]
    // Windows: clears FILE_ATTRIBUTE_READONLY only
    perms.set_readonly(false);
    std::fs::set_permissions(path, perms).is_ok()
}

#[cfg(not(windows))]
fn clear_readonly(_path: &Path) -> bool {
    false
}

/// `remove_dir_all` that treats a missing folder as success.
pub fn remove_dir_if_exists(path: &Path) -> AppResult<()> {
    match std::fs::remove_dir_all(path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
        Err(e) => Err(wrap("cannot remove", path, e)),
    }
}

/// Sets a folder's modified time (tests). Windows opens a folder only with
/// FILE_FLAG_BACKUP_SEMANTICS and changes its times only through a handle with
/// FILE_WRITE_ATTRIBUTES (`File::open` is read-only: "Access is denied").
#[cfg(test)]
pub fn set_dir_modified(path: &Path, time: std::time::SystemTime) -> std::io::Result<()> {
    let mut options = std::fs::OpenOptions::new();
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        const FILE_WRITE_ATTRIBUTES: u32 = 0x0100;
        const FILE_FLAG_BACKUP_SEMANTICS: u32 = 0x0200_0000;
        options
            .access_mode(FILE_WRITE_ATTRIBUTES)
            .custom_flags(FILE_FLAG_BACKUP_SEMANTICS);
    }
    #[cfg(not(windows))]
    options.read(true);
    options.open(path)?.set_modified(time)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lock_errors_are_windows_only() {
        let denied = || std::io::Error::from(ErrorKind::PermissionDenied);
        assert!(is_lock_error_on(true, &denied()));
        assert!(is_lock_error_on(
            true,
            &std::io::Error::from_raw_os_error(32)
        ));
        assert!(is_lock_error_on(
            true,
            &std::io::Error::from_raw_os_error(33)
        ));
        assert!(!is_lock_error_on(
            true,
            &std::io::Error::from(ErrorKind::NotFound)
        ));
        assert!(!is_lock_error_on(false, &denied()));
    }

    #[test]
    fn remove_file_deletes_read_only_files_and_names_missing_ones() {
        let dir = tempfile::tempdir().expect("tempdir");
        let file = dir.path().join("hud.vpk");
        std::fs::write(&file, b"x").expect("write");
        let mut perms = std::fs::metadata(&file).expect("meta").permissions();
        perms.set_readonly(true);
        std::fs::set_permissions(&file, perms).expect("readonly");
        remove_file(&file).expect("read-only file is deleted");
        assert!(!file.exists());
        let err = remove_file(&file).expect_err("missing");
        assert!(err.to_string().contains("hud.vpk"), "{err}");
    }

    #[cfg(windows)]
    #[test]
    fn windows_sharing_violation_is_a_lock_error() {
        assert!(is_lock_error(&std::io::Error::from_raw_os_error(32)));
        let err = wrap(
            "cannot move",
            Path::new(r"C:\tf\custom\x.part"),
            std::io::Error::from_raw_os_error(32),
        );
        assert_eq!(err.code(), "IN_USE", "{err}");
    }

    #[test]
    fn rename_reports_the_path() {
        let dir = tempfile::tempdir().expect("tempdir");
        let missing = dir.path().join("missing");
        let err = rename_retry(&missing, &dir.path().join("x")).expect_err("missing source");
        assert_eq!(err.code(), "IO");
        assert!(err.to_string().contains("missing"), "{err}");
        std::fs::create_dir(dir.path().join("a")).expect("mkdir");
        rename_retry(&dir.path().join("a"), &dir.path().join("b")).expect("rename");
        assert!(dir.path().join("b").is_dir());
        remove_dir_if_exists(&dir.path().join("b")).expect("remove");
        remove_dir_if_exists(&dir.path().join("b")).expect("missing is fine");
        // Files too (download `.part` → destination), replacing the target.
        std::fs::write(dir.path().join("f.part"), b"new").expect("write");
        std::fs::write(dir.path().join("f"), b"old").expect("write");
        rename_retry(&dir.path().join("f.part"), &dir.path().join("f")).expect("rename file");
        assert_eq!(std::fs::read(dir.path().join("f")).expect("read"), b"new");
    }
}
