// App commands get generated `allow-<command>` permissions so the
// capability file can grant exactly what the UI uses (Tauri v2 ACL).
const COMMANDS: &[&str] = &[
    "get_settings",
    "update_settings",
    "detect_game",
    "validate_tf2_path",
    "app_info",
    "open_logs_dir",
    "quit_app",
    "report_client_error",
    "list_content_packs",
    "install_content_pack",
    "verify_content_pack",
    "uninstall_content_pack",
    "cancel_content_operation",
    "list_custom_entries",
    "set_custom_entry_enabled",
    "delete_custom_entry",
    "open_custom_folder",
    "backup_custom_folder",
    "restore_custom_backup",
    "list_backups",
    "scan_legacy_content",
    "remove_legacy_content",
    "restore_legacy_content",
    "list_servers",
    "live_stream",
    "live_close",
    "connect_server",
    "launch_tf2",
    "toggle_favorite",
    "start_sign_in",
    "cancel_sign_in",
    "get_account",
    "get_notifications",
    "sign_out",
    "mark_notifications_read",
    "list_sessions",
    "revoke_session",
    "revoke_other_sessions",
    "open_site",
    "chat_channels",
    "chat_open",
    "chat_messages",
    "chat_send",
    "chat_delete",
    "chat_emotes",
    "chat_stream",
    "chat_stream_close",
    "window_chrome",
    "set_window_chrome",
    "update_status",
    "check_for_update",
    "install_update",
];

fn main() {
    let attributes = tauri_build::Attributes::new()
        .app_manifest(tauri_build::AppManifest::new().commands(COMMANDS));
    if let Err(e) = tauri_build::try_build(attributes) {
        panic!("tauri-build failed: {e:#}");
    }
}
