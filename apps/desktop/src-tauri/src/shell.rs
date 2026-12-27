//! Tray icon and windows. Without an open window there is no webview process.

use std::{
    sync::{
        Mutex,
        atomic::{AtomicU64, Ordering},
    },
    time::{Duration, Instant},
};

use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalRect, PhysicalSize, Rect, WebviewUrl,
    WebviewWindow, WebviewWindowBuilder, WindowEvent,
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent},
    webview::PageLoadEvent,
};

use crate::{
    preferences::{Locale, ThemeChoice},
    texts,
};

pub(crate) const DASHBOARD: &str = "main";
pub(crate) const POPOVER: &str = "popover";
const TRAY: &str = "tray";
const DASHBOARD_SIZE: (f64, f64) = (1000.0, 720.0);
const POPOVER_SIZE: (f64, f64) = (360.0, 540.0);
/// Space between the popover and the edges of the screen, before scaling.
const MARGIN: f64 = 8.0;
/// A hidden popover opens at once, but its webview uses memory.
const POPOVER_LIFETIME: Duration = Duration::from_secs(60);
/// The click that closes the popover also arrives at the tray icon.
const SAME_CLICK: Duration = Duration::from_millis(300);

/// When the popover was hidden, to tell apart the clicks and to discard old timers.
#[derive(Debug, Default)]
pub(crate) struct PopoverState {
    hidden_at: Mutex<Option<Instant>>,
    uses: AtomicU64,
}

/// The account that the dashboard must show. A new window reads it when it is ready, and an open one after
/// the event.
#[derive(Debug, Default)]
pub(crate) struct Asked(Mutex<Option<String>>);

impl Asked {
    pub(crate) fn take(&self) -> Option<String> {
        self.0.lock().ok()?.take()
    }
}

/// Creates the tray icon.
pub(crate) fn create_tray(app: &AppHandle, locale: Locale) -> tauri::Result<()> {
    let mut tray = TrayIconBuilder::with_id(TRAY)
        .tooltip("Argos")
        .menu(&menu(app, locale)?)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => report(open_dashboard(app)),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray: &TrayIcon, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                rect,
                ..
            } = event
            {
                report(toggle_popover(tray.app_handle(), rect));
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

fn menu(app: &AppHandle, locale: Locale) -> tauri::Result<Menu<tauri::Wry>> {
    let texts = texts::load(locale)?.tray;
    let open = MenuItem::with_id(app, "open", texts.open, true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", texts.quit, true, None::<&str>)?;
    Menu::with_items(app, &[&open, &quit])
}

/// Applies a change of theme or language to everything that is already open.
pub(crate) fn apply(app: &AppHandle, theme: ThemeChoice, locale: Locale) -> tauri::Result<()> {
    app.set_theme(theme.native());
    if let Some(tray) = app.tray_by_id(TRAY) {
        tray.set_menu(Some(menu(app, locale)?))?;
    }
    // It reads the preferences only when it is created.
    if let Some(popover) = app.get_webview_window(POPOVER) {
        popover.destroy()?;
    }
    Ok(())
}

/// Shows the dashboard, creating it if needed. Closing it ends its webview.
pub(crate) fn open_dashboard(app: &AppHandle) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window(DASHBOARD) {
        window.unminimize()?;
        window.show()?;
        return window.set_focus();
    }
    let (width, height) = app.primary_monitor()?.map_or(DASHBOARD_SIZE, |monitor| {
        dashboard_size(*monitor.work_area(), monitor.scale_factor())
    });
    WebviewWindowBuilder::new(app, DASHBOARD, WebviewUrl::App("index.html".into()))
        .title("Argos")
        .inner_size(width, height)
        .min_inner_size(width.min(420.0), height.min(480.0))
        // The page draws its own title bar.
        .decorations(false)
        .center()
        .visible(false)
        .on_page_load(show_when_loaded)
        .build()?;
    Ok(())
}

fn dashboard_size(area: PhysicalRect<i32, u32>, scale: f64) -> (f64, f64) {
    let available = area.size.to_logical::<f64>(scale);
    (
        available.width.floor().min(DASHBOARD_SIZE.0),
        available.height.floor().min(DASHBOARD_SIZE.1),
    )
}

/// Shows the dashboard on the page of an account.
pub(crate) fn open_dashboard_on(app: &AppHandle, account: Option<String>) -> tauri::Result<()> {
    let asked = account.is_some();
    if let Ok(mut place) = app.state::<Asked>().0.lock() {
        *place = account;
    }
    open_dashboard(app)?;
    if asked {
        app.emit_to(DASHBOARD, "account_asked", ())?;
    }
    Ok(())
}

/// Avoids an empty white window while the page loads.
#[allow(clippy::needless_pass_by_value)] // The signature that Tauri asks for.
fn show_when_loaded(window: WebviewWindow, payload: tauri::webview::PageLoadPayload<'_>) {
    if payload.event() == PageLoadEvent::Finished {
        report(window.show().and_then(|()| window.set_focus()));
        // The dashboard says more than the popover, so both do not need to use memory.
        if let (DASHBOARD, Some(popover)) = (
            window.label(),
            window.app_handle().get_webview_window(POPOVER),
        ) {
            report(popover.destroy());
        }
    }
}

/// Shows or hides the small window next to the tray icon.
fn toggle_popover(app: &AppHandle, icon: Rect) -> tauri::Result<()> {
    let state = app.state::<PopoverState>();
    let just_hidden = state
        .hidden_at
        .lock()
        .is_ok_and(|at| at.is_some_and(|at| at.elapsed() < SAME_CLICK));
    if just_hidden {
        return Ok(());
    }
    state.uses.fetch_add(1, Ordering::Relaxed);
    if let Some(window) = app.get_webview_window(POPOVER) {
        if window.is_visible()? {
            return hide_popover(app);
        }
        place(&window, icon)?;
        window.show()?;
        return window.set_focus();
    }
    let window =
        WebviewWindowBuilder::new(app, POPOVER, WebviewUrl::App("index.html#popover".into()))
            .title("Argos")
            .inner_size(POPOVER_SIZE.0, POPOVER_SIZE.1)
            .resizable(false)
            .maximizable(false)
            .minimizable(false)
            .decorations(false)
            .skip_taskbar(true)
            .always_on_top(true)
            .visible(false)
            .on_page_load(show_when_loaded)
            .build()?;
    let handle = app.clone();
    window.on_window_event(move |event| {
        if matches!(event, WindowEvent::Focused(false)) {
            report(hide_popover(&handle));
        }
    });
    place(&window, icon)
}

/// Hides the popover, and closes it if nobody opens it again soon.
pub(crate) fn hide_popover(app: &AppHandle) -> tauri::Result<()> {
    let Some(window) = app.get_webview_window(POPOVER) else {
        return Ok(());
    };
    if !window.is_visible()? {
        return Ok(());
    }
    window.hide()?;
    let state = app.state::<PopoverState>();
    if let Ok(mut at) = state.hidden_at.lock() {
        *at = Some(Instant::now());
    }
    let use_number = state.uses.load(Ordering::Relaxed);
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(POPOVER_LIFETIME).await;
        let unused = app.state::<PopoverState>().uses.load(Ordering::Relaxed) == use_number;
        if let (true, Some(window)) = (unused, app.get_webview_window(POPOVER)) {
            report(window.destroy());
        }
    });
    Ok(())
}

fn place(window: &WebviewWindow, icon: Rect) -> tauri::Result<()> {
    let position: PhysicalPosition<f64> = icon.position.to_physical(1.0);
    let size: PhysicalSize<f64> = icon.size.to_physical(1.0);
    let center = (
        position.x + size.width / 2.0,
        position.y + size.height / 2.0,
    );
    let monitor = window.app_handle().monitor_from_point(center.0, center.1)?;
    let Some(monitor) = monitor.or(window.primary_monitor()?) else {
        return Ok(());
    };
    let scale = monitor.scale_factor();
    let size = popover_size(*monitor.work_area(), scale);
    let (x, y) = popover_position(center, size, *monitor.work_area(), MARGIN * scale);
    window.set_position(PhysicalPosition::new(x, y))?;
    // Apply the size after moving, since Windows can change DPI on that move.
    window.set_size(PhysicalSize::new(size.0, size.1))
}

fn popover_size(area: PhysicalRect<i32, u32>, scale: f64) -> (f64, f64) {
    let fit = |wanted: f64, available: u32| {
        (wanted * scale)
            .min(f64::from(available) - 2.0 * MARGIN * scale)
            .max(1.0)
            .floor()
    };
    (
        fit(POPOVER_SIZE.0, area.size.width),
        fit(POPOVER_SIZE.1, area.size.height),
    )
}

/// Centres the popover on the icon and keeps it inside the part of the screen without the taskbar.
/// This works for a taskbar on any side, because the icon is then outside that part.
fn popover_position(
    icon: (f64, f64),
    size: (f64, f64),
    area: PhysicalRect<i32, u32>,
    margin: f64,
) -> (f64, f64) {
    let fit = |wanted: f64, size: f64, start: i32, length: u32| {
        let first = f64::from(start) + margin;
        let last = f64::from(start) + f64::from(length) - size - margin;
        wanted.min(last).max(first)
    };
    (
        fit(
            icon.0 - size.0 / 2.0,
            size.0,
            area.position.x,
            area.size.width,
        ),
        fit(
            icon.1 - size.1 / 2.0,
            size.1,
            area.position.y,
            area.size.height,
        ),
    )
}

/// A window that fails to open must not end the app. The user can try again.
fn report(result: tauri::Result<()>) {
    if let Err(error) = result {
        debug_assert!(false, "window operation failed: {error}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn area(x: i32, y: i32, width: u32, height: u32) -> PhysicalRect<i32, u32> {
        PhysicalRect {
            position: PhysicalPosition::new(x, y),
            size: PhysicalSize::new(width, height),
        }
    }

    #[test]
    #[allow(clippy::float_cmp)]
    fn the_dashboard_opens_with_its_title_bar_inside_the_work_area() {
        assert_eq!(dashboard_size(area(0, 0, 1366, 720), 1.5), (910.0, 480.0));
        assert_eq!(dashboard_size(area(0, 0, 1920, 1040), 1.0), (1000.0, 720.0));
    }

    #[test]
    #[allow(clippy::float_cmp)]
    fn the_popover_fits_short_work_areas_and_recovers_its_size_on_a_larger_screen() {
        assert_eq!(popover_size(area(-1280, 0, 1280, 680), 1.5), (540.0, 656.0));
        assert_eq!(popover_size(area(0, 0, 640, 960), 2.0), (608.0, 928.0));
        assert_eq!(popover_size(area(0, 0, 1920, 1040), 1.0), POPOVER_SIZE);
    }

    #[test]
    #[allow(clippy::float_cmp)] // Whole numbers.
    fn the_popover_stays_next_to_the_taskbar_and_on_the_screen() {
        let place = |icon, area| popover_position(icon, (360.0, 420.0), area, 8.0);
        // Taskbar at the bottom, top, left and right of a 1920x1080 screen.
        assert_eq!(
            place((1700.0, 1060.0), area(0, 0, 1920, 1040)),
            (1520.0, 612.0)
        );
        assert_eq!(
            place((1700.0, 20.0), area(0, 40, 1920, 1040)),
            (1520.0, 48.0)
        );
        assert_eq!(place((30.0, 900.0), area(60, 0, 1860, 1080)), (68.0, 652.0));
        assert_eq!(
            place((1890.0, 900.0), area(0, 0, 1860, 1080)),
            (1492.0, 652.0)
        );
        // Icon at the corner, and a second screen on the left with negative coordinates.
        assert_eq!(
            place((1910.0, 1060.0), area(0, 0, 1920, 1040)),
            (1552.0, 612.0)
        );
        assert_eq!(
            place((-100.0, 1060.0), area(-1920, 0, 1920, 1040)),
            (-368.0, 612.0)
        );
        // A screen that is too small shows the start of the popover.
        assert_eq!(place((100.0, 300.0), area(0, 0, 300, 300)), (8.0, 8.0));
    }
}
