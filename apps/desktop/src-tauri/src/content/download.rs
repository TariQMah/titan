//! Resumable, verified downloads with retry + exponential backoff.

use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use futures_util::StreamExt;
use reqwest::header::{CACHE_CONTROL, PRAGMA, RANGE};
use reqwest::StatusCode;
use sha2::{Digest, Sha256};
use tokio::io::AsyncWriteExt;
use tokio_util::sync::CancellationToken;

use super::manifest::ManifestFile;
use crate::api;
use crate::error::{AppError, AppResult};
use crate::fsutil;

pub const MAX_ATTEMPTS: u32 = 5;
/// A checksum mismatch is retried once, bypassing caches; a second mismatch
/// means the server (or a CDN in front of it) serves different bytes.
pub const MAX_CHECKSUM_ATTEMPTS: u32 = 2;
const BASE_BACKOFF_MS: u64 = 500;
const MAX_BACKOFF_MS: u64 = 15_000;
const HASH_BUFFER: usize = 1 << 20;

/// Shared counters read by the progress ticker.
#[derive(Default)]
pub struct Counters {
    /// Bytes of the pending files that are on disk (resumed + fetched).
    pub bytes: AtomicU64,
    /// Part of `bytes` that came from `.part` files of an earlier run (not
    /// downloaded now; excluded from the speed).
    pub resumed: AtomicU64,
    pub files: AtomicU64,
}

fn saturating_sub(counter: &AtomicU64, n: u64) {
    // CAS loop (not `fetch_update`, deprecated in newer toolchains for
    // `try_update`, which is above the MSRV).
    let mut current = counter.load(Ordering::Relaxed);
    while let Err(actual) = counter.compare_exchange_weak(
        current,
        current.saturating_sub(n),
        Ordering::Relaxed,
        Ordering::Relaxed,
    ) {
        current = actual;
    }
}

impl Counters {
    fn add(&self, n: u64) {
        self.bytes.fetch_add(n, Ordering::Relaxed);
    }

    fn add_resumed(&self, n: u64) {
        self.bytes.fetch_add(n, Ordering::Relaxed);
        self.resumed.fetch_add(n, Ordering::Relaxed);
    }

    /// Removes `total` bytes, `resumed` of which were resumed bytes.
    fn sub(&self, total: u64, resumed: u64) {
        saturating_sub(&self.bytes, total);
        saturating_sub(&self.resumed, resumed);
    }

    /// Bytes downloaded by this run.
    pub fn fetched(&self) -> u64 {
        self.bytes
            .load(Ordering::Relaxed)
            .saturating_sub(self.resumed.load(Ordering::Relaxed))
    }
}

/// Exponential backoff with deterministic jitter: 0.5s, 1s, 2s, 4s… (≤ 15s).
pub fn backoff(attempt: u32, salt: u64) -> Duration {
    let exp = BASE_BACKOFF_MS
        .saturating_mul(1u64 << attempt.clamp(1, 10).saturating_sub(1))
        .min(MAX_BACKOFF_MS);
    let jitter = (salt.wrapping_mul(2_654_435_761) >> 7) % (exp / 4 + 1);
    Duration::from_millis(exp + jitter)
}

/// sha256 + size of a file (blocking).
pub fn hash_file_blocking(path: &Path) -> std::io::Result<(String, u64)> {
    let mut file = std::fs::File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; HASH_BUFFER];
    let mut size = 0u64;
    loop {
        let n = file.read(&mut buffer)?;
        if n == 0 {
            break;
        }
        hasher.update(&buffer[..n]);
        size += n as u64;
    }
    Ok((hex::encode(hasher.finalize()), size))
}

pub async fn hash_file(path: PathBuf) -> AppResult<(String, u64)> {
    Ok(tokio::task::spawn_blocking(move || hash_file_blocking(&path)).await??)
}

fn part_path(dest: &Path) -> PathBuf {
    let mut name = dest
        .file_name()
        .map(|n| n.to_os_string())
        .unwrap_or_default();
    name.push(".part");
    dest.with_file_name(name)
}

/// Downloads `file` to `dest` (via `dest.part`), resuming partial data,
/// retrying transient failures and verifying size + sha256.
pub async fn download_file(
    client: &reqwest::Client,
    file: &ManifestFile,
    dest: &Path,
    counters: &Counters,
    cancel: &CancellationToken,
) -> AppResult<()> {
    let mut attempt = 0;
    let mut checksum_failures = 0;
    loop {
        attempt += 1;
        // After a checksum mismatch, ask caches for a fresh copy.
        let fresh = checksum_failures > 0;
        match try_download(client, file, dest, counters, cancel, fresh).await {
            Ok(()) => {
                counters.files.fetch_add(1, Ordering::Relaxed);
                return Ok(());
            }
            Err(e @ AppError::Checksum { .. })
                if checksum_failures + 1 >= MAX_CHECKSUM_ATTEMPTS =>
            {
                return Err(if cancel.is_cancelled() {
                    AppError::Cancelled
                } else {
                    e
                });
            }
            Err(e) if e.is_retryable() && attempt < MAX_ATTEMPTS && !cancel.is_cancelled() => {
                if matches!(e, AppError::Checksum { .. }) {
                    checksum_failures += 1;
                }
                let delay = backoff(attempt, file.size ^ u64::from(attempt));
                log::warn!(
                    "{} failed (attempt {attempt}/{MAX_ATTEMPTS}): {e}; retrying in {delay:?}",
                    file.path
                );
                tokio::select! {
                    () = tokio::time::sleep(delay) => {}
                    () = cancel.cancelled() => return Err(AppError::Cancelled),
                }
            }
            Err(e) => {
                return Err(if cancel.is_cancelled() {
                    AppError::Cancelled
                } else {
                    e
                })
            }
        }
    }
}

async fn try_download(
    client: &reqwest::Client,
    file: &ManifestFile,
    dest: &Path,
    counters: &Counters,
    cancel: &CancellationToken,
    fresh: bool,
) -> AppResult<()> {
    if let Some(parent) = dest.parent() {
        tokio::fs::create_dir_all(parent).await?;
    }
    let part = part_path(dest);

    // Resume: hash what we already have.
    let mut hasher = Sha256::new();
    let mut offset = match tokio::fs::metadata(&part).await {
        Ok(meta) if meta.len() <= file.size => meta.len(),
        Ok(_) => {
            tokio::fs::remove_file(&part).await?;
            0
        }
        Err(_) => 0,
    };
    if offset > 0 {
        let part_clone = part.clone();
        let (prefix_hasher, read) =
            tokio::task::spawn_blocking(move || -> std::io::Result<(Sha256, u64)> {
                let mut f = std::fs::File::open(&part_clone)?;
                let mut h = Sha256::new();
                let mut buf = vec![0u8; HASH_BUFFER];
                let mut total = 0u64;
                loop {
                    let n = f.read(&mut buf)?;
                    if n == 0 {
                        break;
                    }
                    h.update(&buf[..n]);
                    total += n as u64;
                }
                Ok((h, total))
            })
            .await??;
        hasher = prefix_hasher;
        offset = read;
    }
    // Bytes of this file currently counted in the progress total (and the
    // resumed part of them).
    let mut counted = offset;
    let mut counted_resumed = offset;
    counters.add_resumed(offset);

    let result = async {
        if offset < file.size || file.size == 0 {
            let mut request = client.get(&file.url);
            if offset > 0 {
                request = request.header(RANGE, format!("bytes={offset}-"));
            }
            if fresh {
                request = request
                    .header(CACHE_CONTROL, "no-cache")
                    .header(PRAGMA, "no-cache");
            }
            let response = tokio::select! {
                r = request.send() => r?,
                () = cancel.cancelled() => return Err(AppError::Cancelled),
            };
            if response.status() == StatusCode::RANGE_NOT_SATISFIABLE {
                tokio::fs::remove_file(&part).await?;
                return Err(AppError::Checksum {
                    path: file.path.clone(),
                });
            }
            let response = api::check(response).await?;
            let resumed = offset > 0 && response.status() == StatusCode::PARTIAL_CONTENT;
            if offset > 0 && !resumed {
                // Server ignored the range: start over.
                hasher = Sha256::new();
                counters.sub(counted, counted_resumed);
                counted = 0;
                counted_resumed = 0;
                offset = 0;
            }
            let mut out = tokio::fs::OpenOptions::new()
                .create(true)
                .write(true)
                .append(resumed)
                .truncate(!resumed)
                .open(&part)
                .await?;
            let mut stream = response.bytes_stream();
            let mut written = offset;
            loop {
                let chunk = tokio::select! {
                    c = stream.next() => c,
                    () = cancel.cancelled() => {
                        out.flush().await?;
                        return Err(AppError::Cancelled);
                    }
                };
                let Some(chunk) = chunk else { break };
                let chunk = chunk?;
                written += chunk.len() as u64;
                if written > file.size {
                    drop(out);
                    tokio::fs::remove_file(&part).await?;
                    return Err(AppError::Checksum {
                        path: file.path.clone(),
                    });
                }
                out.write_all(&chunk).await?;
                hasher.update(&chunk);
                counters.add(chunk.len() as u64);
                counted += chunk.len() as u64;
            }
            out.flush().await?;
            out.sync_all().await?;
        }
        let digest = hex::encode(hasher.finalize());
        let size = tokio::fs::metadata(&part)
            .await
            .map(|m| m.len())
            .unwrap_or(0);
        if size != file.size || digest != file.sha256 {
            tokio::fs::remove_file(&part).await?;
            return Err(AppError::Checksum {
                path: file.path.clone(),
            });
        }
        // Antivirus scanners briefly lock freshly written files on Windows.
        fsutil::rename_retry_async(&part, dest).await?;
        Ok(())
    }
    .await;

    if let Err(e) = &result {
        // Keep partial bytes counted only when we stopped for cancellation
        // (they will be resumed); otherwise roll back this file's progress.
        if !matches!(e, AppError::Cancelled) {
            counters.sub(counted, counted_resumed);
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn backoff_grows_and_caps() {
        let d1 = backoff(1, 0).as_millis();
        let d2 = backoff(2, 0).as_millis();
        let d3 = backoff(3, 0).as_millis();
        assert!(d1 >= 500 && d2 >= 1000 && d3 >= 2000);
        assert!(backoff(20, 12345).as_millis() <= u128::from(MAX_BACKOFF_MS + MAX_BACKOFF_MS / 4));
        assert!(backoff(20, 0).as_millis() >= u128::from(MAX_BACKOFF_MS));
    }

    #[test]
    fn hashes_files_and_part_paths() {
        let dir = tempfile::tempdir().expect("tempdir");
        let path = dir.path().join("a.txt");
        std::fs::write(&path, "hello").expect("write");
        let (sha, size) = hash_file_blocking(&path).expect("hash");
        assert_eq!(
            sha,
            "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"
        );
        assert_eq!(size, 5);
        assert_eq!(part_path(&path), dir.path().join("a.txt.part"));
    }

    #[derive(Clone, Copy)]
    enum Mode {
        /// Honours `Range: bytes=N-` with 206; optionally 500s the first request.
        Normal { fail_first: bool },
        /// Always answers 200 with the whole body.
        IgnoreRange,
        /// Sends headers + the first `n` bytes, then stalls.
        Stall(usize),
    }

    struct Served {
        url: String,
        hits: std::sync::Arc<std::sync::atomic::AtomicUsize>,
        /// Lower-cased request heads, in order.
        requests: std::sync::Arc<std::sync::Mutex<Vec<String>>>,
    }

    impl Served {
        fn request(&self, i: usize) -> String {
            self.requests.lock().expect("lock")[i].clone()
        }
    }

    /// Minimal HTTP/1.1 test server.
    async fn serve(body: &'static [u8], mode: Mode) -> Served {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
            .await
            .expect("bind");
        let addr = listener.local_addr().expect("addr");
        let hits = std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let requests = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let (counter, log) = (
            std::sync::Arc::clone(&hits),
            std::sync::Arc::clone(&requests),
        );
        tokio::spawn(async move {
            loop {
                let Ok((mut socket, _)) = listener.accept().await else {
                    return;
                };
                let n = counter.fetch_add(1, Ordering::SeqCst);
                let mut buf = vec![0u8; 4096];
                let read = socket.read(&mut buf).await.unwrap_or(0);
                let request = String::from_utf8_lossy(&buf[..read]).to_ascii_lowercase();
                log.lock().expect("lock").push(request.clone());
                let start = request
                    .lines()
                    .find_map(|l| l.strip_prefix("range: bytes="))
                    .and_then(|r| r.trim().trim_end_matches('-').parse::<usize>().ok())
                    .unwrap_or(0);
                let head = |status: &str, len: usize| {
                    format!(
                        "HTTP/1.1 {status}\r\ncontent-length: {len}\r\nconnection: close\r\n\r\n"
                    )
                    .into_bytes()
                };
                match mode {
                    Mode::Normal { fail_first: true } if n == 0 => {
                        let _ = socket
                            .write_all(b"HTTP/1.1 500 Internal Server Error\r\ncontent-length: 0\r\nconnection: close\r\n\r\n")
                            .await;
                    }
                    Mode::Normal { .. } => {
                        let (status, part) = if start > 0 {
                            ("206 Partial Content", &body[start..])
                        } else {
                            ("200 OK", body)
                        };
                        let mut out = head(status, part.len());
                        out.extend_from_slice(part);
                        let _ = socket.write_all(&out).await;
                    }
                    Mode::IgnoreRange => {
                        let mut out = head("200 OK", body.len());
                        out.extend_from_slice(body);
                        let _ = socket.write_all(&out).await;
                    }
                    Mode::Stall(first) => {
                        let mut out = head("200 OK", body.len());
                        out.extend_from_slice(&body[..first]);
                        let _ = socket.write_all(&out).await;
                        let _ = socket.flush().await;
                        tokio::time::sleep(Duration::from_secs(60)).await;
                    }
                }
                let _ = socket.shutdown().await;
            }
        });
        Served {
            url: format!("http://{addr}/file.bin"),
            hits,
            requests,
        }
    }

    fn manifest_file(url: String, body: &[u8]) -> ManifestFile {
        ManifestFile {
            path: "materials/file.bin".into(),
            size: body.len() as u64,
            sha256: hex::encode(Sha256::digest(body)),
            url,
        }
    }

    const BODY: &[u8] = b"0123456789abcdefghijklmnopqrstuvwxyz";

    /// `dest` with an existing 10-byte `.part` from an earlier run.
    fn partial_dest(dir: &Path) -> PathBuf {
        let dest = dir.join("materials/file.bin");
        std::fs::create_dir_all(dest.parent().expect("parent")).expect("mkdir");
        std::fs::write(part_path(&dest), &BODY[..10]).expect("write part");
        dest
    }

    #[tokio::test]
    async fn downloads_with_retry_and_resume() {
        let server = serve(BODY, Mode::Normal { fail_first: true }).await;
        let dir = tempfile::tempdir().expect("tempdir");
        let dest = partial_dest(dir.path());
        let counters = Counters::default();
        let file = manifest_file(server.url.clone(), BODY);
        download_file(
            &reqwest::Client::new(),
            &file,
            &dest,
            &counters,
            &CancellationToken::new(),
        )
        .await
        .expect("download");
        assert_eq!(std::fs::read(&dest).expect("read"), BODY);
        assert!(!part_path(&dest).exists());
        assert_eq!(
            server.hits.load(Ordering::SeqCst),
            2,
            "one 500, then one ranged request"
        );
        // The retry really resumed: it asked for the remaining bytes only.
        assert!(
            server.request(1).contains("range: bytes=10-"),
            "{}",
            server.request(1)
        );
        assert_eq!(counters.bytes.load(Ordering::Relaxed), BODY.len() as u64);
        assert_eq!(counters.resumed.load(Ordering::Relaxed), 10);
        assert_eq!(
            counters.fetched(),
            BODY.len() as u64 - 10,
            "speed excludes resumed bytes"
        );
        assert_eq!(counters.files.load(Ordering::Relaxed), 1);
    }

    #[tokio::test]
    async fn restarts_when_the_server_ignores_ranges() {
        let server = serve(BODY, Mode::IgnoreRange).await;
        let dir = tempfile::tempdir().expect("tempdir");
        let dest = partial_dest(dir.path());
        let counters = Counters::default();
        let file = manifest_file(server.url.clone(), BODY);
        download_file(
            &reqwest::Client::new(),
            &file,
            &dest,
            &counters,
            &CancellationToken::new(),
        )
        .await
        .expect("download");
        assert_eq!(std::fs::read(&dest).expect("read"), BODY);
        assert!(server.request(0).contains("range: bytes=10-"));
        assert_eq!(counters.bytes.load(Ordering::Relaxed), BODY.len() as u64);
        assert_eq!(counters.resumed.load(Ordering::Relaxed), 0);
        assert_eq!(counters.fetched(), BODY.len() as u64);
    }

    #[tokio::test]
    async fn rejects_checksum_mismatch_after_one_fresh_retry() {
        const SERVED: &[u8] = b"tampered content";
        let server = serve(SERVED, Mode::Normal { fail_first: false }).await;
        let dir = tempfile::tempdir().expect("tempdir");
        let dest = dir.path().join("x.bin");
        let mut file = manifest_file(server.url.clone(), SERVED);
        file.sha256 = "0".repeat(64);
        let counters = Counters::default();
        let result = download_file(
            &reqwest::Client::new(),
            &file,
            &dest,
            &counters,
            &CancellationToken::new(),
        )
        .await;
        assert!(matches!(result, Err(AppError::Checksum { .. })));
        assert!(!dest.exists());
        assert!(!part_path(&dest).exists());
        assert_eq!(
            server.hits.load(Ordering::SeqCst),
            MAX_CHECKSUM_ATTEMPTS as usize
        );
        assert!(!server.request(0).contains("cache-control"));
        assert!(
            server.request(1).contains("cache-control: no-cache"),
            "{}",
            server.request(1)
        );
        assert_eq!(
            counters.bytes.load(Ordering::Relaxed),
            0,
            "failed bytes are rolled back"
        );
    }

    #[tokio::test]
    async fn cancellation_before_start() {
        let token = CancellationToken::new();
        token.cancel();
        let dir = tempfile::tempdir().expect("tempdir");
        let file = manifest_file("http://127.0.0.1:9/never".into(), b"abc");
        let result = download_file(
            &reqwest::Client::new(),
            &file,
            &dir.path().join("a"),
            &Counters::default(),
            &token,
        )
        .await;
        assert!(matches!(result, Err(AppError::Cancelled)));
    }

    #[tokio::test]
    async fn cancellation_mid_stream_keeps_partial_data() {
        let server = serve(BODY, Mode::Stall(8)).await;
        let dir = tempfile::tempdir().expect("tempdir");
        let dest = dir.path().join("materials/file.bin");
        let file = manifest_file(server.url.clone(), BODY);
        let counters = std::sync::Arc::new(Counters::default());
        let token = CancellationToken::new();
        let task = {
            let (counters, token, dest) = (
                std::sync::Arc::clone(&counters),
                token.clone(),
                dest.clone(),
            );
            tokio::spawn(async move {
                download_file(&reqwest::Client::new(), &file, &dest, &counters, &token).await
            })
        };
        let deadline = std::time::Instant::now() + Duration::from_secs(10);
        while counters.bytes.load(Ordering::Relaxed) < 8 {
            assert!(
                std::time::Instant::now() < deadline,
                "first chunk never arrived"
            );
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        token.cancel();
        let result = task.await.expect("join");
        assert!(matches!(result, Err(AppError::Cancelled)), "{result:?}");
        assert_eq!(
            std::fs::read(part_path(&dest)).expect("part kept"),
            &BODY[..8]
        );
        assert!(!dest.exists());
        assert_eq!(
            counters.bytes.load(Ordering::Relaxed),
            8,
            "partial bytes stay counted"
        );
    }
}
