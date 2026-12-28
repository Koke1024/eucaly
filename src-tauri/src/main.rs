#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod desktop;
mod engine;
use engine::Engine;
use serde_json::{json, Value};
use std::sync::{
    atomic::{AtomicU64, Ordering},
    Arc,
};
use tauri::{
    ipc::Channel,
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_opener::OpenerExt;

type Reply = Result<Value, String>;
fn trusted(window: &WebviewWindow) -> Result<(), String> {
    if !window.label().starts_with("workspace-") {
        return Err("Untrusted window.".into());
    }
    let url = window.url().map_err(|e| e.to_string())?;
    let allowed = url.scheme() == "tauri"
        || (matches!(url.scheme(), "http" | "https") && url.host_str() == Some("tauri.localhost"))
        || (cfg!(debug_assertions)
            && url.scheme() == "http"
            && url.host_str() == Some("127.0.0.1")
            && url.port() == Some(5174));
    if allowed {
        Ok(())
    } else {
        Err("Untrusted window origin.".into())
    }
}

#[tauri::command]
fn eucaly_subscribe(
    window: WebviewWindow,
    engine: State<'_, Arc<Engine>>,
    channel: Channel<Value>,
) -> Result<String, String> {
    trusted(&window)?;
    engine
        .channels
        .lock()
        .unwrap()
        .insert(window.label().into(), channel);
    Ok(if cfg!(target_os = "macos") {
        "darwin"
    } else if cfg!(windows) {
        "win32"
    } else {
        "linux"
    }
    .into())
}

#[tauri::command]
async fn eucaly_call(
    app: AppHandle,
    window: WebviewWindow,
    engine: State<'_, Arc<Engine>>,
    method: String,
    args: Value,
) -> Reply {
    trusted(&window)?;
    if engine.quitting.load(Ordering::SeqCst) {
        return Err("Application is shutting down.".into());
    }
    match method.as_str() {
        "desktop.get" => desktop::configure(&app, None),
        "desktop.save" => desktop::configure(&app, Some(args)),
        "window.top" => {
            let enabled = args["enabled"].as_bool().ok_or("Invalid window mode.")?;
            window
                .set_always_on_top(enabled)
                .map_err(|e| e.to_string())?;
            Ok(json!(enabled))
        }
        "window.compact" => {
            let enable = args["enabled"].as_bool().ok_or("Invalid window mode.")?;
            let key = window.label().to_string();
            let saved = engine.normal_sizes.lock().unwrap().get(&key).copied();
            let fail = |e: tauri::Error| e.to_string();
            if enable && saved.is_none() {
                let maximized = window.is_maximized().map_err(fail)?;
                if maximized {
                    window.unmaximize().map_err(fail)?;
                }
                let size = window.inner_size().map_err(fail)?;
                window
                    .set_min_size(Some(tauri::LogicalSize::new(320., 180.)))
                    .map_err(fail)?;
                window
                    .set_size(tauri::LogicalSize::new(410., 330.))
                    .map_err(fail)?;
                engine
                    .normal_sizes
                    .lock()
                    .unwrap()
                    .insert(key, (size, maximized));
            } else if let (false, Some((size, maximized))) = (enable, saved) {
                window
                    .set_min_size(Some(tauri::LogicalSize::new(900., 620.)))
                    .map_err(fail)?;
                window.set_always_on_top(false).map_err(fail)?;
                window.set_size(size).map_err(fail)?;
                if maximized {
                    window.maximize().map_err(fail)?;
                }
                engine.normal_sizes.lock().unwrap().remove(&key);
            }
            Ok(json!(enable))
        }
        "preferences.export" => {
            let data = engine.call("library.export", json!({})).await?;
            let text = serde_json::to_vec_pretty(&data).map_err(|e| e.to_string())?;
            if text.len() > 1800000 {
                return Err("Settings file is too large.".into());
            }
            let file = app
                .dialog()
                .file()
                .set_parent(&window)
                .add_filter("JSON", &["json"])
                .set_file_name("eucaly-settings.json")
                .blocking_save_file();
            let Some(file) = file else {
                return Ok(json!(false));
            };
            std::fs::write(file.into_path().map_err(|e| e.to_string())?, text)
                .map_err(|e| e.to_string())?;
            Ok(json!(true))
        }
        "preferences.import" => {
            let file = app
                .dialog()
                .file()
                .set_parent(&window)
                .add_filter("JSON", &["json"])
                .blocking_pick_file();
            let Some(file) = file else {
                return Ok(Value::Null);
            };
            let path = file.into_path().map_err(|e| e.to_string())?;
            let meta = std::fs::metadata(&path).map_err(|e| e.to_string())?;
            if !meta.is_file() || meta.len() > 1800000 {
                return Err("Settings file is too large.".into());
            }
            let data = std::fs::read(path).map_err(|e| e.to_string())?;
            serde_json::from_slice(&data).map_err(|e| e.to_string())
        }
        "logs.export" => {
            let extension = match args["format"].as_str() {
                Some("txt") => "txt",
                Some("json") => "json",
                _ => return Err("Invalid log format.".into()),
            };
            let text = args["text"]
                .as_str()
                .filter(|s| s.len() <= 10 * 1024 * 1024)
                .ok_or("Log export is too large.")?;
            let file = app
                .dialog()
                .file()
                .set_parent(&window)
                .add_filter(extension.to_ascii_uppercase(), &[extension])
                .set_file_name(format!("eucaly-logs.{extension}"))
                .blocking_save_file();
            let Some(file) = file else {
                return Ok(json!(false));
            };
            let path = file.into_path().map_err(|e| e.to_string())?;
            std::fs::write(path, text).map_err(|e| e.to_string())?;
            Ok(json!(true))
        }
        "dialog.directory" => {
            let selected = app
                .dialog()
                .file()
                .set_parent(&window)
                .blocking_pick_folder();
            Ok(selected
                .map(|file| json!(file.to_string()))
                .unwrap_or(Value::Null))
        }
        "clipboard.read" => app
            .clipboard()
            .read_text()
            .map(|text| json!(text))
            .map_err(|e| e.to_string()),
        "clipboard.write" => {
            let text = args["text"]
                .as_str()
                .filter(|value| value.len() <= 10 * 1024 * 1024)
                .ok_or("Invalid clipboard text.")?;
            app.clipboard()
                .write_text(text)
                .map_err(|e| e.to_string())?;
            Ok(Value::Null)
        }
        "link.open" => {
            let url = args["url"]
                .as_str()
                .ok_or("URL required.")?
                .parse::<tauri::Url>()
                .map_err(|e| e.to_string())?;
            if !matches!(url.scheme(), "https" | "http" | "mailto") {
                return Err("Unsupported link protocol.".into());
            }
            app.opener()
                .open_url(url.to_string(), None::<&str>)
                .map_err(|e| e.to_string())?;
            Ok(Value::Null)
        }
        "window.open" => {
            let workspace = engine.call("engine.window", args).await?;
            create_window(&app, workspace.as_str()).map_err(|e| e.to_string())?;
            Ok(Value::Null)
        }
        "project.reveal" | "file.open" => {
            let target = engine.call(&method, args).await?;
            if let Some(path) = target.as_str() {
                app.opener()
                    .reveal_item_in_dir(path)
                    .map_err(|e| e.to_string())?;
            }
            Ok(Value::Null)
        }
        value if value.starts_with("engine.") => Err("Private engine operation.".into()),
        _ => engine.call(&method, args).await,
    }
}

static WINDOW_ID: AtomicU64 = AtomicU64::new(1);
fn create_window(app: &AppHandle, workspace: Option<&str>) -> tauri::Result<WebviewWindow> {
    let page = workspace
        .map(|id| format!("index.html?workspace={id}"))
        .unwrap_or_else(|| "index.html".into());
    let number = WINDOW_ID.fetch_add(1, Ordering::Relaxed);
    let builder = WebviewWindowBuilder::new(
        app,
        format!("workspace-{number}"),
        WebviewUrl::App(page.into()),
    )
    .title("Eucaly")
    // Use HTML drag-and-drop in the project sidebar, including WebView2.
    .disable_drag_drop_handler()
    .inner_size(1360., 880.)
    .min_inner_size(900., 620.)
    .on_navigation(|url| {
        url.scheme() == "tauri"
            || url.host_str() == Some("tauri.localhost")
            || (cfg!(debug_assertions)
                && url.host_str() == Some("127.0.0.1")
                && url.port() == Some(5174))
    });
    #[cfg(feature = "smoke-test")]
    let builder = if number == 1 && std::env::var_os("EUCALY_SMOKE_REPORT").is_some() {
        builder.initialization_script(if std::env::var_os("EUCALY_PROJECT_DRAG_TEST").is_some() {
            include_str!("../tests/project-drag.js")
        } else if std::env::var_os("EUCALY_TRAY_TEST_ONLY").is_some() {
            include_str!("../tests/tray.js")
        } else {
            include_str!("../tests/smoke.js")
        })
    } else {
        builder
    };
    builder.build()
}

const TRAY_ID: &str = "eucaly";

fn show_windows(app: &AppHandle) -> tauri::Result<()> {
    if app.state::<Arc<Engine>>().quitting.load(Ordering::SeqCst) {
        return Ok(());
    }
    let mut windows: Vec<_> = app.webview_windows().into_values().collect();
    // Restore every workspace, with the original window focused last.
    windows.sort_by_key(|window| window.label().to_string());
    if windows.is_empty() {
        create_window(app, None)?;
    } else {
        for window in &windows {
            window.unminimize()?;
            window.show()?;
        }
        windows[0].set_focus()?;
    }
    Ok(())
}

fn handle_menu_action(app: &AppHandle, id: &str) -> tauri::Result<()> {
    match id {
        "eucaly.show" => show_windows(app)?,
        "eucaly.hide" => {
            for window in app.webview_windows().values() {
                window.hide()?;
            }
        }
        // All explicit Quit paths run the existing graceful engine shutdown.
        "eucaly.quit" => app.exit(0),
        id if id.starts_with("eucaly.start.") || id.starts_with("eucaly.stop.") => {
            desktop::run(app, id)
        }
        _ => {}
    }
    Ok(())
}

fn create_tray(
    app: &AppHandle,
) -> tauri::Result<([MenuItem<tauri::Wry>; 3], tauri::menu::Submenu<tauri::Wry>)> {
    let show = MenuItem::with_id(app, "eucaly.show", "Eucaly を表示", true, None::<&str>)?;
    let hide = MenuItem::with_id(app, "eucaly.hide", "ウィンドウを隠す", true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, "eucaly.quit", "Eucaly を終了", true, None::<&str>)?;
    let commands = tauri::menu::Submenu::with_id(app, "eucaly.commands", "コマンド", false)?;
    let menu = Menu::with_items(app, &[&show, &hide, &commands, &separator, &quit])?;
    TrayIconBuilder::with_id(TRAY_ID)
        .icon(
            app.default_window_icon()
                .expect("App icon is bundled")
                .clone(),
        )
        .tooltip("Eucaly")
        .menu(&menu)
        // macOS uses a normal menu-bar menu; Windows left-click restores windows.
        .show_menu_on_left_click(!cfg!(windows))
        .on_tray_icon_event(|tray, event| {
            if cfg!(windows)
                && matches!(
                    event,
                    TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    }
                )
            {
                if let Err(error) = show_windows(tray.app_handle()) {
                    eprintln!("Could not show Eucaly: {error}");
                }
            }
        })
        .build(app)?;
    Ok(([show, hide, quit], commands))
}

#[cfg(feature = "smoke-test")]
#[tauri::command]
async fn eucaly_smoke_window(app: AppHandle, window: WebviewWindow, action: String) -> Reply {
    trusted(&window)?;
    match action.as_str() {
        "close-all" => {
            for window in app.webview_windows().values() {
                window.close().map_err(|e| e.to_string())?;
            }
        }
        "minimize" => {
            // Reproduce the user's minimize button on the active workspace;
            // the WebView running this script can be behind a second window.
            let target = app
                .webview_windows()
                .into_values()
                .find(|candidate| candidate.is_focused().unwrap_or(false))
                .unwrap_or_else(|| window.clone());
            target.minimize().map_err(|e| e.to_string())?;
        }
        "show" | "hide" => {
            handle_menu_action(&app, &format!("eucaly.{action}")).map_err(|e| e.to_string())?
        }
        "status" => {}
        _ => return Err("Unknown smoke action.".into()),
    }
    let windows: Vec<_> = app
        .webview_windows()
        .values()
        .map(|window| {
            json!({
                "label": window.label(), "title": window.title().ok(),
                "visible": window.is_visible().ok(), "minimized": window.is_minimized().ok(),
                "focused": window.is_focused().ok(), "fullscreen": window.is_fullscreen().ok(),
            })
        })
        .collect();
    Ok(
        json!({ "tray": app.tray_by_id(TRAY_ID).is_some(), "caller": window.label(), "windows": windows }),
    )
}

// This entry point and the embedded test script are absent from normal builds.
#[cfg(feature = "smoke-test")]
#[tauri::command]
fn eucaly_smoke_report(app: AppHandle, window: WebviewWindow, result: Value) -> Result<(), String> {
    trusted(&window)?;
    let file = std::env::var("EUCALY_SMOKE_REPORT").map_err(|e| e.to_string())?;
    let mut result = result;
    result["windowCount"] = json!(app.webview_windows().len());
    std::fs::write(file, serde_json::to_vec_pretty(&result).unwrap()).map_err(|e| e.to_string())?;
    if result["ok"] == true {
        handle_menu_action(&app, "eucaly.quit").map_err(|e| e.to_string())?;
    } else {
        app.exit(1);
    }
    Ok(())
}

fn main() {
    let builder = tauri::Builder::default()
        .menu(|app| {
            // The native macOS Quit item invokes NSApplication.terminate directly.
            // Route Quit through app.exit so owned processes stop before the host exits.
            let menu = tauri::menu::Menu::default(app)?;
            #[cfg(any(target_os = "macos", windows))]
            if let Some(tauri::menu::MenuItemKind::Submenu(submenu)) = menu.items()?.first() {
                let count = submenu.items()?.len();
                submenu.remove_at(count - 1)?;
                submenu.append(&tauri::menu::MenuItem::with_id(
                    app,
                    "eucaly.quit",
                    "Quit Eucaly",
                    true,
                    Some("CmdOrCtrl+Q"),
                )?)?;
            }
            Ok(menu)
        })
        .on_menu_event(|app, event| {
            if let Err(error) = handle_menu_action(app, event.id().as_ref()) {
                eprintln!("Eucaly menu action failed: {error}");
            }
        })
        .plugin(tauri_plugin_autostart::Builder::new().build())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            let tray_items = create_tray(app.handle())?;
            let engine = Engine::start(app.handle(), tray_items)?;
            app.manage(engine);
            desktop::init(app.handle())?;
            let notifications = app.handle().clone();
            app.notification().on_action(move |action| {
                if action.action_id() == "tap" {
                    if let Some(id) = action
                        .notification()
                        .and_then(|n| n.extra().get("processId"))
                        .and_then(Value::as_str)
                    {
                        desktop::send(&notifications, "open", id, "");
                    } else {
                        let _ = show_windows(&notifications);
                    }
                }
            })?;
            let handle = app.handle().clone();
            ctrlc::set_handler(move || handle.exit(0))?;
            create_window(app.handle(), None)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            #[cfg(windows)]
            if matches!(event, tauri::WindowEvent::Resized(_)) {
                let app = window.app_handle();
                if app.tray_by_id(TRAY_ID).is_some()
                    && !app.state::<Arc<Engine>>().quitting.load(Ordering::SeqCst)
                    && window.is_minimized().unwrap_or(false)
                    && window.is_visible().unwrap_or(false)
                {
                    // Keep the window and PTYs alive, but remove its taskbar
                    // button until the tray's Show action restores it.
                    if let Err(error) = window.hide() {
                        eprintln!("Could not hide minimized Eucaly: {error}");
                    }
                }
            }
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                let app = window.app_handle();
                if app.tray_by_id(TRAY_ID).is_some()
                    && !app.state::<Arc<Engine>>().quitting.load(Ordering::SeqCst)
                {
                    // Retain the WebView, PTY, event channel and draft UI state.
                    api.prevent_close();
                    if let Err(error) = window.hide() {
                        eprintln!("Could not hide Eucaly: {error}");
                    }
                }
            }
            if matches!(event, tauri::WindowEvent::Destroyed) {
                if let Some(engine) = window.app_handle().try_state::<Arc<Engine>>() {
                    engine.channels.lock().unwrap().remove(window.label());
                    engine.normal_sizes.lock().unwrap().remove(window.label());
                }
            }
        });
    #[cfg(feature = "smoke-test")]
    let builder = builder.invoke_handler(tauri::generate_handler![
        eucaly_call,
        eucaly_subscribe,
        eucaly_smoke_window,
        eucaly_smoke_report
    ]);
    #[cfg(not(feature = "smoke-test"))]
    let builder = builder.invoke_handler(tauri::generate_handler![eucaly_call, eucaly_subscribe]);
    let app = builder
        .build(tauri::generate_context!())
        .expect("Could not start Eucaly");
    app.run(|app, event| match event {
        tauri::RunEvent::ExitRequested { api, code, .. } => {
            if code.is_none() && app.tray_by_id(TRAY_ID).is_some() {
                api.prevent_exit();
                return;
            }
            let engine = app.state::<Arc<Engine>>().inner().clone();
            if engine.stopped.load(Ordering::SeqCst) {
                return;
            }
            api.prevent_exit();
            if !engine.quitting.swap(true, Ordering::SeqCst) {
                let app = app.clone();
                tauri::async_runtime::spawn(async move {
                    engine.shutdown().await;
                    app.exit(code.unwrap_or(0));
                });
            }
        }
        #[cfg(target_os = "macos")]
        tauri::RunEvent::Reopen { .. } => {
            if let Err(error) = show_windows(app) {
                eprintln!("Could not reopen Eucaly: {error}");
            }
        }
        _ => {}
    });
}
