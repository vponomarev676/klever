mod lansync;

use tauri::AppHandle;
#[cfg(desktop)]
use tauri::{Emitter, Manager, PhysicalPosition, WebviewUrl, WebviewWindowBuilder, WindowEvent};

/// Маленькое окно заметки поверх остальных программ. rect — прошлое место и размер: x, y, ширина, высота.
/// Команда асинхронная: на Windows создание окна из обычной команды подвешивает программу.
#[tauri::command]
async fn open_mini(app: AppHandle, rect: Option<(i32, i32, u32, u32)>) -> Result<(), String> {
    #[cfg(desktop)]
    return show_mini(&app, rect).map_err(|error| error.to_string());
    #[cfg(mobile)]
    {
        let _ = (app, rect);
        Ok(())
    }
}

#[cfg(desktop)]
fn show_mini(app: &AppHandle, rect: Option<(i32, i32, u32, u32)>) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window("mini") {
        window.unminimize()?;
        return window.set_focus();
    }
    // Прошлое место берём, только если этот экран ещё подключён; иначе — правый верхний угол.
    let monitors = app.available_monitors()?;
    let saved = rect.and_then(|(x, y, w, h)| {
        let middle = x + w as i32 / 2;
        let monitor = monitors.iter().find(|m| {
            let (at, size) = (m.position(), m.size());
            middle > at.x && middle < at.x + size.width as i32 && y >= at.y - 10 && y < at.y + size.height as i32 - 60
        })?;
        let scale = monitor.scale_factor();
        Some((x, y, w as f64 / scale, h as f64 / scale))
    });
    // Размер задаём сразу при создании: set_size у окна без рамки каждый раз прибавлял высоту заголовка.
    let (width, height) = saved.map_or((360.0, 440.0), |(_, _, w, h)| (w, h));
    let window = WebviewWindowBuilder::new(app, "mini", WebviewUrl::App("index.html".into()))
        .title("Клевер — заметка")
        .inner_size(width, height)
        .min_inner_size(260.0, 220.0)
        .decorations(false)
        .shadow(true)
        .maximizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false)
        .build()?;

    if let Some((x, y, _, _)) = saved {
        window.set_position(PhysicalPosition::new(x, y))?;
    } else if let Some(monitor) = window.current_monitor()? {
        let margin = (24.0 * monitor.scale_factor()) as i32;
        let right = monitor.position().x + monitor.size().width as i32;
        let width = window.outer_size()?.width as i32;
        window.set_position(PhysicalPosition::new(right - width - margin, monitor.position().y + margin))?;
    }
    window.show()?;
    window.set_focus()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init()); // напоминания о сроках задач

    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init());

    // Программа закрывается вместе с основным окном, маленькое одно не остаётся.
    #[cfg(desktop)]
    let builder = builder.on_window_event(|window, event| {
        if let WindowEvent::Destroyed = event {
            if window.label() == "main" {
                if let Some(mini) = window.app_handle().get_webview_window("mini") {
                    let _ = mini.destroy();
                }
            } else if window.label() == "mini" {
                let _ = window.app_handle().emit_to("main", "mini-closed", ());
            }
        }
    });

    builder
        .manage(lansync::LanSync::default())
        .invoke_handler(tauri::generate_handler![
            open_mini,
            lansync::lan_sync_start,
            lansync::lan_sync_stop,
            lansync::lan_sync_reply,
            lansync::lan_request
        ])
        .setup(|_app| {
            #[cfg(target_os = "windows")]
            if let Some(window) = _app.get_webview_window("main") {
                // Native Windows acrylic: the desktop remains visible and softly blurred.
                window_vibrancy::apply_acrylic(&window, Some((22, 22, 34, 88))).map_err(|error| error.to_string())?;
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Ошибка запуска Клевера");
}
