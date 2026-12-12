//! A window frame that blends into the app, the way Orchard does it
//! (jiaweing/orchard, `UI/WindowCaption.cs`):
//!
//! - Windows 11: the native caption stays (snap layouts, double-click to
//!   maximise, native button states) but DWM paints it in the app's own
//!   frame colour, with dark-mode glyphs, no title text, no icon and no
//!   border line.
//! - Windows 10: the native caption can't be coloured, so the window drops
//!   it and the UI draws its own caption strip with the three buttons
//!   (`src/components/title-bar.tsx`); dragging, Aero snap and double-click
//!   go through Windows itself (`startDragging`).
//! - macOS: the title bar is transparent over the app (`titleBarStyle:
//!   Overlay`, `hiddenTitle` and `trafficLightPosition` in tauri.conf.json),
//!   so the traffic lights sit on the sidebar; the UI leaves room for them and
//!   makes the top strip a drag region.
//! - Linux keeps its native title bar, following the app theme.
//!
//! `TITAN_CAPTION=custom|tinted|native` forces a mode on Windows (tests,
//! screenshots).

use serde::Serialize;
use tauri::{Manager, Runtime, State, Theme, WebviewWindow};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum CaptionMode {
    /// Native caption coloured by DWM (Windows 11).
    Tinted,
    /// No native caption: the UI draws it (Windows 10).
    Custom,
    /// macOS: transparent title bar, traffic lights over the sidebar.
    Overlay,
    /// The platform's own title bar (Linux).
    Native,
}

/// The mode chosen at startup (managed state).
pub struct ChromeSlot(pub CaptionMode);

/// First Windows build whose DWM can colour the caption (Windows 11 21H2).
pub const FIRST_TINTABLE_BUILD: u32 = 22000;

/// Mode for this platform / Windows build, unless `forced` names one.
/// macOS always overlays: its title bar style is fixed in tauri.conf.json.
pub fn choose_mode(windows_build: Option<u32>, macos: bool, forced: Option<&str>) -> CaptionMode {
    if macos {
        return CaptionMode::Overlay;
    }
    match forced.map(str::trim) {
        Some("custom") if windows_build.is_some() => return CaptionMode::Custom,
        Some("tinted") if windows_build.is_some_and(|b| b >= FIRST_TINTABLE_BUILD) => {
            return CaptionMode::Tinted
        }
        Some("native") => return CaptionMode::Native,
        _ => {}
    }
    match windows_build {
        Some(build) if build >= FIRST_TINTABLE_BUILD => CaptionMode::Tinted,
        Some(_) => CaptionMode::Custom,
        None => CaptionMode::Native,
    }
}

/// `#rrggbb` → COLORREF (`0x00BBGGRR`).
pub fn parse_colorref(hex: &str) -> Option<u32> {
    let digits = hex.strip_prefix('#')?;
    if digits.len() != 6 || !digits.chars().all(|c| c.is_ascii_hexdigit()) {
        return None;
    }
    let rgb = u32::from_str_radix(digits, 16).ok()?;
    let (r, g, b) = ((rgb >> 16) & 0xff, (rgb >> 8) & 0xff, rgb & 0xff);
    Some((b << 16) | (g << 8) | r)
}

#[cfg(windows)]
fn windows_build() -> Option<u32> {
    let key = winreg::RegKey::predef(winreg::enums::HKEY_LOCAL_MACHINE)
        .open_subkey("SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion")
        .ok()?;
    let build: String = key.get_value("CurrentBuildNumber").ok()?;
    build.trim().parse().ok()
}

#[cfg(not(windows))]
fn windows_build() -> Option<u32> {
    None
}

#[cfg(windows)]
mod dwm {
    use std::ffi::c_void;

    pub const DWMWA_BORDER_COLOR: u32 = 34;
    pub const DWMWA_CAPTION_COLOR: u32 = 35;
    pub const DWMWA_TEXT_COLOR: u32 = 36;
    pub const DWMWA_USE_IMMERSIVE_DARK_MODE: u32 = 20;
    pub const DWMWA_WINDOW_CORNER_PREFERENCE: u32 = 33;
    /// `DWMWCP_ROUND`: the Windows 11 rounded corners.
    pub const DWMWCP_ROUND: u32 = 2;
    pub const DWMWA_COLOR_NONE: u32 = 0xFFFF_FFFE;
    const WTA_NONCLIENT: i32 = 1;
    const WTNCA_NODRAWCAPTION: u32 = 0x1;
    const WTNCA_NODRAWICON: u32 = 0x2;

    #[repr(C)]
    struct WtaOptions {
        flags: u32,
        mask: u32,
    }

    #[link(name = "dwmapi")]
    extern "system" {
        fn DwmSetWindowAttribute(
            hwnd: *mut c_void,
            attribute: u32,
            value: *const c_void,
            size: u32,
        ) -> i32;
    }

    #[link(name = "uxtheme")]
    extern "system" {
        fn SetWindowThemeAttribute(
            hwnd: *mut c_void,
            kind: i32,
            value: *const c_void,
            size: u32,
        ) -> i32;
    }

    #[link(name = "user32")]
    extern "system" {
        fn SetWindowPos(
            hwnd: *mut c_void,
            after: *mut c_void,
            x: i32,
            y: i32,
            cx: i32,
            cy: i32,
            flags: u32,
        ) -> i32;
        fn CreateIcon(
            instance: *mut c_void,
            width: i32,
            height: i32,
            planes: u8,
            bits_per_pixel: u8,
            and_bits: *const u8,
            xor_bits: *const u8,
        ) -> *mut c_void;
        fn SendMessageW(hwnd: *mut c_void, msg: u32, wparam: usize, lparam: isize) -> isize;
    }
    const WM_SETICON: u32 = 0x0080;
    const ICON_SMALL: usize = 0;
    const SWP_NOSIZE: u32 = 0x1;
    const SWP_NOMOVE: u32 = 0x2;
    const SWP_NOZORDER: u32 = 0x4;
    const SWP_NOACTIVATE: u32 = 0x10;
    const SWP_FRAMECHANGED: u32 = 0x20;

    /// Sets a 4-byte DWM window attribute; false when DWM refuses it.
    pub fn set_u32(hwnd: *mut c_void, attribute: u32, value: u32) -> bool {
        // SAFETY: `hwnd` is the live window handle Tauri gave us and `value`
        // outlives the call; DWM copies the 4 bytes it is told about.
        unsafe { DwmSetWindowAttribute(hwnd, attribute, std::ptr::from_ref(&value).cast(), 4) >= 0 }
    }

    /// A fully transparent 16x16 icon, made once (the handle lives as long as
    /// the process).
    fn blank_icon() -> *mut c_void {
        static ICON: std::sync::OnceLock<usize> = std::sync::OnceLock::new();
        *ICON.get_or_init(|| {
            // Monochrome masks, 2 bytes per row: AND all set and XOR all clear
            // is "transparent" for every pixel.
            let and_bits = [0xFFu8; 32];
            let xor_bits = [0u8; 32];
            // SAFETY: both masks hold 16 rows of 16 bits, as the size says.
            unsafe {
                CreateIcon(
                    std::ptr::null_mut(),
                    16,
                    16,
                    1,
                    1,
                    and_bits.as_ptr(),
                    xor_bits.as_ptr(),
                ) as usize
            }
        }) as *mut c_void
    }

    /// Hides the caption text and icon, keeping the buttons.
    ///
    /// The caption icon is the window's small icon; Windows 11 still draws it
    /// with `WTNCA_NODRAWICON` set, so the small icon is a transparent one too.
    /// The taskbar and Alt+Tab use the big icon, which stays the app's.
    pub fn hide_caption_text_and_icon(hwnd: *mut c_void) -> bool {
        let blank = blank_icon();
        if !blank.is_null() {
            // SAFETY: live window handle; WM_SETICON takes an HICON in lparam.
            unsafe {
                SendMessageW(hwnd, WM_SETICON, ICON_SMALL, blank as isize);
            }
        }
        let options = WtaOptions {
            flags: WTNCA_NODRAWCAPTION | WTNCA_NODRAWICON,
            mask: WTNCA_NODRAWCAPTION | WTNCA_NODRAWICON,
        };
        let size = std::mem::size_of::<WtaOptions>() as u32;
        // SAFETY: as above; `options` is a WTA_OPTIONS-compatible struct.
        let ok = unsafe {
            SetWindowThemeAttribute(
                hwnd,
                WTA_NONCLIENT,
                std::ptr::from_ref(&options).cast(),
                size,
            ) >= 0
        };
        // Redraws the frame so a caption painted before this (with its icon)
        // is replaced now, not on the next resize.
        // SAFETY: same live handle; no move, size or z-order change.
        unsafe {
            SetWindowPos(
                hwnd,
                std::ptr::null_mut(),
                0,
                0,
                0,
                0,
                SWP_NOSIZE | SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
            );
        }
        ok
    }
}

/// Picks the caption mode and prepares the main window for it (setup).
pub fn init<R: Runtime>(window: &WebviewWindow<R>) -> CaptionMode {
    let forced = std::env::var("TITAN_CAPTION").ok();
    let mode = choose_mode(
        windows_build(),
        cfg!(target_os = "macos"),
        forced.as_deref(),
    );
    match mode {
        CaptionMode::Custom => {
            if let Err(e) = window.set_decorations(false) {
                log::warn!("cannot remove the native caption: {e}");
                return CaptionMode::Native;
            }
            // Keeps the drop shadow (and the Windows 10 1px frame) around
            // the undecorated window.
            let _ = window.set_shadow(true);
        }
        CaptionMode::Tinted =>
        {
            #[cfg(windows)]
            if let Ok(hwnd) = window.hwnd() {
                if !dwm::hide_caption_text_and_icon(hwnd.0) {
                    log::debug!("caption text could not be hidden");
                }
                if !dwm::set_u32(
                    hwnd.0,
                    dwm::DWMWA_WINDOW_CORNER_PREFERENCE,
                    dwm::DWMWCP_ROUND,
                ) {
                    log::debug!("DWM refused the corner preference");
                }
            }
        }
        CaptionMode::Overlay | CaptionMode::Native => {}
    }
    window.manage(ChromeSlot(mode));
    log::info!("window caption: {mode:?}");
    mode
}

/// How the window frame is drawn: the UI draws its own caption strip only for
/// `custom`.
#[tauri::command]
pub fn window_chrome(slot: State<'_, ChromeSlot>) -> CaptionMode {
    slot.0
}

/// Follows the app theme: `dark` for the caption glyphs (and the native title
/// bar elsewhere), `caption` = the frame colour (`#rrggbb`) DWM paints the
/// Windows 11 caption with, `system` = the theme follows the OS.
#[tauri::command]
pub fn set_window_chrome<R: Runtime>(
    window: WebviewWindow<R>,
    slot: State<'_, ChromeSlot>,
    dark: bool,
    caption: String,
    system: Option<bool>,
) -> crate::error::AppResult<()> {
    let colour = parse_colorref(&caption)
        .ok_or_else(|| crate::error::AppError::invalid("caption must be #rrggbb"))?;
    let theme = if system == Some(true) {
        None
    } else if dark {
        Some(Theme::Dark)
    } else {
        Some(Theme::Light)
    };
    // Keeps the webview's `prefers-color-scheme` on the OS while the app
    // follows the system theme.
    window.set_theme(theme)?;
    #[cfg(windows)]
    if slot.0 == CaptionMode::Tinted {
        let hwnd = window.hwnd()?.0;
        // Again once the page is up: the window icon is set (and the caption
        // painted) after setup, which brought the icon back.
        dwm::hide_caption_text_and_icon(hwnd);
        let text = if dark { 0x00FF_FFFF } else { 0x0000_0000 };
        let ok = dwm::set_u32(hwnd, dwm::DWMWA_USE_IMMERSIVE_DARK_MODE, u32::from(dark))
            && dwm::set_u32(hwnd, dwm::DWMWA_CAPTION_COLOR, colour)
            && dwm::set_u32(hwnd, dwm::DWMWA_TEXT_COLOR, text)
            && dwm::set_u32(hwnd, dwm::DWMWA_BORDER_COLOR, dwm::DWMWA_COLOR_NONE);
        if !ok {
            log::debug!("DWM refused a caption attribute");
        }
    }
    #[cfg(not(windows))]
    let _ = (slot, colour);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mode_follows_the_windows_build() {
        assert_eq!(choose_mode(Some(26100), false, None), CaptionMode::Tinted);
        assert_eq!(choose_mode(Some(22000), false, None), CaptionMode::Tinted);
        assert_eq!(choose_mode(Some(19045), false, None), CaptionMode::Custom);
        assert_eq!(choose_mode(None, false, None), CaptionMode::Native);
    }

    #[test]
    fn macos_always_overlays_the_title_bar() {
        assert_eq!(choose_mode(None, true, None), CaptionMode::Overlay);
        assert_eq!(
            choose_mode(None, true, Some("native")),
            CaptionMode::Overlay
        );
        assert_eq!(
            choose_mode(None, false, Some("overlay")),
            CaptionMode::Native
        );
    }

    #[test]
    fn a_forced_mode_needs_a_platform_that_can_draw_it() {
        assert_eq!(
            choose_mode(Some(26100), false, Some("custom")),
            CaptionMode::Custom
        );
        assert_eq!(
            choose_mode(Some(26100), false, Some("native")),
            CaptionMode::Native
        );
        assert_eq!(
            choose_mode(Some(19045), false, Some("tinted")),
            CaptionMode::Custom
        );
        assert_eq!(
            choose_mode(None, false, Some("custom")),
            CaptionMode::Native
        );
        assert_eq!(
            choose_mode(Some(26100), false, Some("bogus")),
            CaptionMode::Tinted
        );
    }

    #[test]
    fn colours_become_colorrefs() {
        assert_eq!(parse_colorref("#112233"), Some(0x0033_2211));
        assert_eq!(parse_colorref("#FFFFFF"), Some(0x00FF_FFFF));
        assert_eq!(parse_colorref("112233"), None);
        assert_eq!(parse_colorref("#11223"), None);
        assert_eq!(parse_colorref("#11223g"), None);
    }
}
