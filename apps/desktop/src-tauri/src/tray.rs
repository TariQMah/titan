//! System tray: open window, quick connect to favorites, launch TF2, quit.

use tauri::image::Image;
use tauri::menu::{Menu, MenuBuilder, MenuItem, PredefinedMenuItem, SubmenuBuilder};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, Runtime};

use crate::settings::FavoriteServer;
use crate::state::AppState;

const TRAY_ID: &str = "main";
const CONNECT_PREFIX: &str = "connect:";

/// The tray icon, drawn pixel by pixel for each size the notification area
/// uses: 16 px at 100 % display scale, 20 at 125 %, 24 at 150 %, 32 at 200 %.
/// Handing Windows the exact size keeps the sword sharp; a bigger picture
/// shrunk to fit blurs to grey. Made by scripts/installer-art/render.mjs.
const TRAY_ICONS: [(u32, &[u8]); 4] = [
    (16, include_bytes!("../icons/tray-16.png")),
    (20, include_bytes!("../icons/tray-20.png")),
    (24, include_bytes!("../icons/tray-24.png")),
    (32, include_bytes!("../icons/tray-32.png")),
];

/// The tray picture for the main display's scale, or None if it fails to decode.
fn tray_icon<R: Runtime>(app: &AppHandle<R>) -> Option<Image<'static>> {
    let scale = app
        .primary_monitor()
        .ok()
        .flatten()
        .map_or(1.0, |monitor| monitor.scale_factor());
    let wanted = (16.0 * scale).round() as u32;
    let (_, bytes) = TRAY_ICONS
        .iter()
        .find(|(size, _)| *size >= wanted)
        .unwrap_or(&TRAY_ICONS[TRAY_ICONS.len() - 1]);
    Image::from_bytes(bytes).ok()
}

pub fn show_main_window<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn build_menu<R: Runtime>(
    app: &AppHandle<R>,
    favorites: &[FavoriteServer],
) -> tauri::Result<Menu<R>> {
    let mut quick = SubmenuBuilder::new(app, "Quick connect");
    if favorites.is_empty() {
        quick = quick.item(&MenuItem::with_id(
            app,
            "none",
            "No favorites yet",
            false,
            None::<&str>,
        )?);
    } else {
        for fav in favorites.iter().take(15) {
            let label = if fav.name.is_empty() {
                fav.address.clone()
            } else {
                format!("{} — {}", fav.name, fav.address)
            };
            quick = quick.item(&MenuItem::with_id(
                app,
                format!("{CONNECT_PREFIX}{}", fav.address),
                label,
                true,
                None::<&str>,
            )?);
        }
    }
    MenuBuilder::new(app)
        .item(&MenuItem::with_id(
            app,
            "open",
            "Open Titan Desktop",
            true,
            None::<&str>,
        )?)
        .item(&quick.build()?)
        .item(&MenuItem::with_id(
            app,
            "launch",
            "Launch TF2",
            true,
            None::<&str>,
        )?)
        .item(&PredefinedMenuItem::separator(app)?)
        .item(&MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?)
        .build()
}

pub fn init(app: &AppHandle, favorites: &[FavoriteServer]) -> tauri::Result<()> {
    let menu = build_menu(app, favorites)?;
    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("Titan Desktop")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| {
            let id = event.id().as_ref();
            if let Some(address) = id.strip_prefix(CONNECT_PREFIX) {
                if let Err(e) = crate::launcher::connect(app, address) {
                    log::error!("tray connect failed: {e}");
                }
                return;
            }
            match id {
                "open" => show_main_window(app),
                "launch" => {
                    let app = app.clone();
                    tauri::async_runtime::spawn(async move {
                        let state = app.state::<AppState>();
                        if let Err(e) = crate::launcher::launch(&app, &state).await {
                            log::error!("tray launch failed: {e}");
                        }
                    });
                }
                "quit" => app.exit(0),
                _ => {}
            }
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        });
    if let Some(icon) = tray_icon(app) {
        builder = builder.icon(icon);
    } else if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(())
}

/// Rebuilds the menu after favorites change.
pub fn refresh(app: &AppHandle, favorites: &[FavoriteServer]) {
    let Some(tray) = app.tray_by_id(TRAY_ID) else {
        return;
    };
    match build_menu(app, favorites) {
        Ok(menu) => {
            if let Err(e) = tray.set_menu(Some(menu)) {
                log::warn!("tray menu update failed: {e}");
            }
        }
        Err(e) => log::warn!("tray menu build failed: {e}"),
    }
}
