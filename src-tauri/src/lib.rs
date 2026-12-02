mod lansync;

use tauri::{Runtime, WebviewWindow};
#[cfg(target_os = "windows")]
use tauri::Manager;

/// «Поверх окон» имеет смысл только на ПК; на телефоне команда ничего не делает.
#[tauri::command]
fn set_always_on_top<R: Runtime>(window: WebviewWindow<R>, enabled: bool) -> Result<(), String> {
    #[cfg(desktop)]
    return window.set_always_on_top(enabled).map_err(|error| error.to_string());
    #[cfg(mobile)]
    {
        let _ = (window, enabled);
        Ok(())
    }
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

    builder
        .manage(lansync::LanSync::default())
        .invoke_handler(tauri::generate_handler![
            set_always_on_top,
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
