#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod commands;
mod error;
mod keychain;
mod paths;
mod versions;

/// Kennung des eigenen Menüeintrags „Minimieren“ (ohne ⌘M).
const MINIMIZE_ID: &str = "mw-minimize";

/// Das Bildprogramm belegt ⌘M mit „Gradationskurven“ (wie Photoshop). Unter macOS gehört ⌘M aber dem Eintrag „Fenster ›
/// Minimieren“ des Standardmenüs und käme nie im Webview an. Darum ersetzt dieser Eintrag ihn durch einen gleichnamigen ohne
/// Tastenkürzel (das Fenster lässt sich weiter minimieren, nur nicht mit ⌘M). Das übrige Standardmenü bleibt wie es ist.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn free_cmd_m(app: &tauri::AppHandle) -> tauri::Result<()> {
    use tauri::menu::{Menu, MenuItem, MenuItemKind};
    let menu = Menu::default(app)?;
    for kind in menu.items()? {
        let MenuItemKind::Submenu(sub) = kind else {
            continue;
        };
        for (i, item) in sub.items()?.iter().enumerate() {
            let MenuItemKind::Predefined(p) = item else {
                continue;
            };
            if p.text()?.to_lowercase().starts_with("minimi") {
                sub.remove(item)?;
                let own = MenuItem::with_id(app, MINIMIZE_ID, "Minimieren", true, None::<&str>)?;
                sub.insert(&own, i)?;
            }
        }
    }
    app.set_menu(menu)?;
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            #[cfg(target_os = "macos")]
            free_cmd_m(app.handle())?;
            #[cfg(not(target_os = "macos"))]
            let _ = app;
            Ok(())
        })
        .on_menu_event(|app, event| {
            if event.id().as_ref() == MINIMIZE_ID {
                use tauri::Manager;
                if let Some(w) = app.webview_windows().values().next() {
                    let _ = w.minimize();
                }
            }
        })
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            commands::load_state,
            commands::save_state,
            commands::project_dir,
            commands::load_project,
            commands::save_project,
            commands::save_project_version,
            commands::list_project_versions,
            commands::restore_project_version,
            commands::save_state_version,
            commands::load_bild,
            commands::save_bild,
            commands::save_bild_version,
            commands::restore_bild_version,
            commands::load_motion,
            commands::save_motion,
            commands::save_motion_version,
            commands::restore_motion_version,
            commands::clear_render_frames,
            commands::load_ton,
            commands::save_ton,
            commands::save_ton_version,
            commands::restore_ton_version,
            commands::read_image_file,
            commands::pick_image_files,
            commands::pick_media_files,
            commands::import_media,
            commands::pick_library_file,
            commands::import_library_file,
            commands::write_library_file,
            commands::read_library_text,
            commands::remove_library_file,
            commands::read_project_text,
            commands::create_proxy,
            commands::write_file,
            commands::run_ffmpeg,
            commands::analyze,
            commands::extract_frames,
            commands::has_gemini_key,
            commands::set_gemini_key,
            commands::gemini_list_models,
            commands::gemini_generate,
            commands::check_urls,
            commands::reveal_in_finder,
        ])
        .run(tauri::generate_context!())
        .expect("Medienwerkstatt konnte nicht gestartet werden");
}
