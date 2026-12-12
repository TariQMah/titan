//! Application error type. Every command returns `AppResult<T>`; errors reach
//! the UI serialized as `{ code, message }`.

use serde::{Serialize, Serializer};

#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),
    #[error("network error: {0}")]
    Http(#[from] reqwest::Error),
    #[error("invalid JSON: {0}")]
    Json(#[from] serde_json::Error),
    #[error("{message}")]
    Api {
        status: u16,
        code: String,
        message: String,
    },
    #[error("Steam installation not found")]
    SteamNotFound,
    #[error("Team Fortress 2 installation not found — set the path in Settings")]
    Tf2NotFound,
    #[error("not a TF2 installation: {0}")]
    InvalidTf2Path(String),
    #[error("unsafe path rejected: {0}")]
    UnsafePath(String),
    #[error("checksum mismatch for {path}")]
    Checksum { path: String },
    #[error("not enough disk space: {needed} bytes needed, {available} available")]
    DiskSpace { needed: u64, available: u64 },
    #[error("operation cancelled")]
    Cancelled,
    #[error("{0} is already in progress")]
    Busy(String),
    #[error("not found: {0}")]
    NotFound(String),
    /// A rename/delete failed because another program holds the files
    /// (TF2 keeps VPKs in `tf/custom` open, antivirus scans new files).
    #[error("{path} is in use by another program — close TF2 and try again ({source})")]
    InUse {
        path: String,
        #[source]
        source: std::io::Error,
    },
    /// A file operation failed; `path` says where.
    #[error("{action} {path}: {source}")]
    Fs {
        action: &'static str,
        path: String,
        #[source]
        source: std::io::Error,
    },
    #[error("already exists: {0}")]
    AlreadyExists(String),
    #[error("not signed in")]
    NotSignedIn,
    #[error("secure storage error: {0}")]
    Keyring(#[from] keyring::Error),
    #[error("zip error: {0}")]
    Zip(#[from] zip::result::ZipError),
    #[error("invalid input: {0}")]
    Invalid(String),
    #[error("updater: {0}")]
    Updater(String),
    #[error(transparent)]
    Tauri(#[from] tauri::Error),
    #[error("background task failed: {0}")]
    Join(#[from] tokio::task::JoinError),
}

impl AppError {
    /// Stable machine-readable code for the UI.
    pub fn code(&self) -> &str {
        match self {
            Self::Io(_) => "IO",
            Self::Http(_) => "NETWORK",
            Self::Json(_) => "JSON",
            Self::Api { code, .. } => code,
            Self::SteamNotFound => "STEAM_NOT_FOUND",
            Self::Tf2NotFound => "TF2_NOT_FOUND",
            Self::InvalidTf2Path(_) => "INVALID_TF2_PATH",
            Self::UnsafePath(_) => "UNSAFE_PATH",
            Self::Checksum { .. } => "CHECKSUM",
            Self::DiskSpace { .. } => "DISK_SPACE",
            Self::Cancelled => "CANCELLED",
            Self::Busy(_) => "BUSY",
            Self::NotFound(_) => "NOT_FOUND",
            Self::InUse { .. } => "IN_USE",
            Self::Fs { .. } => "IO",
            Self::AlreadyExists(_) => "ALREADY_EXISTS",
            Self::NotSignedIn => "NOT_SIGNED_IN",
            Self::Keyring(_) => "KEYRING",
            Self::Zip(_) => "ZIP",
            Self::Invalid(_) => "INVALID",
            Self::Updater(_) => "UPDATER",
            Self::Tauri(_) => "TAURI",
            Self::Join(_) => "TASK",
        }
    }

    pub fn invalid(message: impl Into<String>) -> Self {
        Self::Invalid(message.into())
    }

    /// Transient errors worth retrying (network hiccups, 5xx, 408/429).
    pub fn is_retryable(&self) -> bool {
        match self {
            Self::Http(e) => {
                e.is_timeout()
                    || e.is_connect()
                    || e.is_request()
                    || e.is_body()
                    || e.is_decode()
                    || e.status()
                        .is_some_and(|s| s.is_server_error() || s.as_u16() == 429)
            }
            Self::Api { status, .. } => *status >= 500 || *status == 408 || *status == 429,
            Self::Checksum { .. } => true,
            Self::Io(e) => matches!(
                e.kind(),
                std::io::ErrorKind::ConnectionReset
                    | std::io::ErrorKind::ConnectionAborted
                    | std::io::ErrorKind::TimedOut
                    | std::io::ErrorKind::UnexpectedEof
                    | std::io::ErrorKind::Interrupted
            ),
            _ => false,
        }
    }
}

#[derive(Serialize)]
struct WireError<'a> {
    code: &'a str,
    message: String,
}

impl Serialize for AppError {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        WireError {
            code: self.code(),
            message: self.to_string(),
        }
        .serialize(serializer)
    }
}

pub type AppResult<T> = Result<T, AppError>;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serializes_as_code_and_message() {
        let json = serde_json::to_value(AppError::Cancelled).expect("serialize");
        assert_eq!(json["code"], "CANCELLED");
        assert_eq!(json["message"], "operation cancelled");
        let api = AppError::Api {
            status: 401,
            code: "UNAUTHORIZED".into(),
            message: "Sign in required".into(),
        };
        assert_eq!(
            serde_json::to_value(api).expect("serialize")["code"],
            "UNAUTHORIZED"
        );
    }

    #[test]
    fn retryable_classification() {
        assert!(AppError::Api {
            status: 503,
            code: "X".into(),
            message: String::new()
        }
        .is_retryable());
        assert!(!AppError::Api {
            status: 404,
            code: "X".into(),
            message: String::new()
        }
        .is_retryable());
        assert!(AppError::Checksum { path: "a".into() }.is_retryable());
        assert!(!AppError::Cancelled.is_retryable());
    }
}
