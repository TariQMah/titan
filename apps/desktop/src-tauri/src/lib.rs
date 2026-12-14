//! Titan Desktop — TF2 custom content manager for titan.tf.
//!
//! Modules:
//! - `steam`    Steam + library discovery, VDF parser
//! - `tf2`      TF2 install validation / folders
//! - `content`  Titan content packs (manifest diffing, downloads, atomic installs)
//! - `custom`   `tf/custom` manager (types, conflicts, enable/disable, backups)
//! - `launcher` server list, favorites, steam:// connect + launch
//! - `live`     live update stream (`GET /api/live`) handed to the webview
//! - `auth`     Sign in with Steam via deep link, session in the OS keyring
//! - `account`  notifications, signed-in devices, site links
//! - `chat`     Titan chat (channels, messages, send)
//! - `window_chrome` caption that blends into the app (Orchard's approach)
//! - `tray`, `updater`, `settings`, `commands` (settings / detection / app info)

pub mod account;
pub mod api;
pub mod auth;
pub mod chat;
pub mod commands;
pub mod content;
pub mod custom;
pub mod error;
pub mod fsutil;
pub mod launcher;
pub mod live;
pub mod settings;
pub mod state;
pub mod steam;
pub mod tf2;
pub mod tray;
pub mod updater;
pub mod window_chrome;

use tauri::{Emitter, Manager, WindowEvent};
use tauri_plugin_deep_link::DeepLinkExt;
use tauri_plugin_log::{RotationStrategy, Target, TargetKind};

use crate::settings::Settings;
use crate::state::AppState;

fn log_plugin<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri_plugin_log::Builder::new()
        .targets([
            Target::new(TargetKind::Stdout),
            Target::new(TargetKind::LogDir { file_name: None }),
        ])
        .level(if cfg!(debug_assertions) {
            log::LevelFilter::Debug
        } else {
            log::LevelFilter::Info
        })
        // Chatty dependencies.
        .level_for("reqwest", log::LevelFilter::Warn)
        .level_for("hyper_util", log::LevelFilter::Warn)
        .level_for("zbus", log::LevelFilter::Warn)
        .level_for("keyring", log::LevelFilter::Info)
        .max_file_size(5_000_000)
        .rotation_strategy(RotationStrategy::KeepOne)
        .build()
}

fn setup(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let settings_path = app.path().app_config_dir()?.join("settings.json");
    let settings = tauri::async_runtime::block_on(Settings::load(&settings_path));
    let favorites = settings.favorites.clone();
    let site = settings.site_origin();
    app.manage(AppState::new(settings, settings_path)?);
    app.manage(live::LiveSlot::default());
    app.manage(chat::ChatStreamSlot::default());
    app.manage(updater::UpdaterSlot::default());

    tray::init(app.handle(), &favorites)?;
    match app.get_webview_window("main") {
        Some(window) => {
            window_chrome::init(&window);
        }
        None => {
            app.manage(window_chrome::ChromeSlot(window_chrome::CaptionMode::Native));
        }
    }

    // Deep links: register the scheme at runtime on Windows/Linux (needed in
    // dev and for AppImage); macOS registers via the bundle's Info.plist.
    #[cfg(any(windows, target_os = "linux"))]
    if let Err(e) = app.deep_link().register_all() {
        log::warn!("deep link registration failed: {e}");
    }
    let handle = app.handle().clone();
    app.deep_link()
        .on_open_url(move |event| auth::handle_deep_links(&handle, event.urls()));
    let launch_urls = match app.deep_link().get_current() {
        Ok(urls) => urls.unwrap_or_default(),
        Err(e) => {
            log::warn!("cannot read launch deep link: {e}");
            Vec::new()
        }
    };

    // Session from the OS keyring (off the main thread); the launch deep
    // link is handled only after it, so a restore can't undo a sign-in.
    let handle = app.handle().clone();
    tauri::async_runtime::spawn(async move {
        let state = handle.state::<AppState>();
        auth::restore_session(&state).await;
        let signed_in = state.session.read().await.is_some();
        let _ = handle.emit(auth::EVENT_AUTH_CHANGED, signed_in);
        if !launch_urls.is_empty() {
            auth::handle_deep_links(&handle, launch_urls);
        }
    });
    updater::spawn_background_checks(app.handle());
    log::info!("Titan Desktop {} started (site {site})", app.package_info().version);
    Ok(())
}

pub fn run() {
    let mut context = tauri::generate_context!();
    // Before the builder: the updater plugin reads its install mode at start.
    updater::configure(&mut context);
    let mut builder = tauri::Builder::default();
    #[cfg(desktop)]
    {
        // Must be first: a second launch (e.g. from a deep link) focuses this
        // instance; the deep-link feature forwards the URL to `on_open_url`.
        builder = builder
            .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
                tray::show_main_window(app);
            }))
            .plugin(tauri_plugin_updater::Builder::new().build());
    }
    let app = builder
        .plugin(tauri_plugin_deep_link::init())
        .plugin(log_plugin())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init())
        .setup(setup)
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let state = window.state::<AppState>();
                let to_tray = state
                    .settings
                    .try_read()
                    .map(|s| s.close_to_tray)
                    .unwrap_or(settings::DEFAULT_CLOSE_TO_TRAY);
                if to_tray {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_settings,
            commands::update_settings,
            commands::detect_game,
            commands::validate_tf2_path,
            commands::app_info,
            commands::open_logs_dir,
            commands::quit_app,
            commands::report_client_error,
            content::list_content_packs,
            content::install_content_pack,
            content::verify_content_pack,
            content::uninstall_content_pack,
            content::cancel_content_operation,
            custom::list_custom_entries,
            custom::set_custom_entry_enabled,
            custom::delete_custom_entry,
            custom::open_custom_folder,
            custom::backup::backup_custom_folder,
            custom::backup::restore_custom_backup,
            custom::backup::list_backups,
            custom::legacy::scan_legacy_content,
            custom::legacy::cleanup::remove_legacy_content,
            custom::legacy::cleanup::restore_legacy_content,
            launcher::list_servers,
            live::live_stream,
            live::live_close,
            launcher::connect_server,
            launcher::launch_tf2,
            launcher::toggle_favorite,
            auth::start_sign_in,
            auth::cancel_sign_in,
            auth::get_account,
            account::get_notifications,
            auth::sign_out,
            account::mark_notifications_read,
            account::list_sessions,
            account::revoke_session,
            account::revoke_other_sessions,
            account::open_site,
            chat::chat_channels,
            chat::chat_open,
            chat::chat_messages,
            chat::chat_send,
            chat::chat_delete,
            chat::chat_emotes,
            chat::chat_stream,
            chat::chat_stream_close,
            window_chrome::window_chrome,
            window_chrome::set_window_chrome,
            updater::update_status,
            updater::check_for_update,
            updater::install_update,
        ])
        .build(context);
    let app = match app {
        Ok(app) => app,
        Err(e) => {
            eprintln!("Titan Desktop failed to start: {e}");
            std::process::exit(1);
        }
    };
    app.run(|_app, _event| {
        // macOS: clicking the Dock icon brings back a window hidden to the tray.
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Reopen { .. } = _event {
            tray::show_main_window(_app);
        }
    });
}
