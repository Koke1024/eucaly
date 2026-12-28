use super::{show_windows, Engine, Reply};
use serde_json::{json, Value};
use std::{
    io::Write,
    path::PathBuf,
    sync::{Arc, Mutex},
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{
    menu::{MenuItem, Submenu},
    AppHandle, Manager,
};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

struct Bindings {
    file: PathBuf,
    shortcuts: Mutex<[String; 2]>,
    error: Mutex<bool>,
}

pub fn send(app: &AppHandle, action: &str, id: &str, message: &str) {
    if show_windows(app).is_err() {
        return;
    }
    let engine = app.state::<Arc<Engine>>();
    let channels = engine.channels.lock().unwrap();
    if let Some((_, channel)) = channels.iter().min_by_key(|(name, _)| *name) {
        let _ =
            channel.send(json!({"type":"desktop","action": action, "id":id, "message":message}));
    }
}

fn register(app: &AppHandle, keys: &[String; 2]) -> Result<(), String> {
    for (i, text) in keys.iter().enumerate() {
        if text.is_empty() {
            continue;
        }
        let key = text
            .parse::<Shortcut>()
            .map_err(|_| "Invalid global shortcut.")?;
        if key.mods.is_empty() {
            return Err("Use a modifier in global shortcuts.".into());
        }
        if app.global_shortcut().is_registered(key) {
            return Err("Global shortcut is already in use.".into());
        }
        app.global_shortcut()
            .on_shortcut(key, move |app, _, event| {
                if event.state == ShortcutState::Pressed {
                    if i == 0 {
                        let _ = show_windows(app);
                    } else {
                        send(app, "palette", "", "");
                    }
                }
            })
            .map_err(|_| "Global shortcut is already in use.")?;
    }
    Ok(())
}

pub fn init(app: &AppHandle) -> tauri::Result<()> {
    let root = match std::env::var_os("EUCALY_HOME") {
        Some(home) => PathBuf::from(home),
        None => app.path().home_dir()?.join(".eucaly"),
    };
    let file = root.join("desktop-shortcuts.json");
    let keys = std::fs::read(&file)
        .ok()
        .and_then(|data| serde_json::from_slice(&data).ok())
        .unwrap_or_default();
    let failed = register(app, &keys).is_err();
    if failed {
        let _ = app.global_shortcut().unregister_all();
    }
    app.manage(Bindings {
        file,
        shortcuts: Mutex::new(keys),
        error: Mutex::new(failed),
    });
    Ok(())
}

pub fn configure(app: &AppHandle, args: Option<Value>) -> Reply {
    let bindings = app.state::<Bindings>();
    let mut keys = bindings.shortcuts.lock().unwrap();
    let login = app.autolaunch().is_enabled().map_err(|e| e.to_string())?;
    if let Some(args) = args {
        let next: [String; 2] = serde_json::from_value(args["shortcuts"].clone())
            .map_err(|_| "Invalid global shortcut.")?;
        let enabled = args["login"].as_bool().ok_or("Invalid login setting.")?;
        let change = *keys != next || *bindings.error.lock().unwrap();
        if change {
            app.global_shortcut()
                .unregister_all()
                .map_err(|e| e.to_string())?;
            if let Err(error) = register(app, &next) {
                let _ = app.global_shortcut().unregister_all();
                let _ = register(app, &keys);
                return Err(error);
            }
        }
        let apply = || -> Result<(), String> {
            if login != enabled {
                if enabled {
                    app.autolaunch().enable()
                } else {
                    app.autolaunch().disable()
                }
                .map_err(|e| e.to_string())?;
            }
            if change {
                let nonce = SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .map(|d| d.as_nanos())
                    .unwrap_or(0);
                let temp = bindings
                    .file
                    .with_extension(format!("{}.{}.tmp", std::process::id(), nonce));
                let write_tmp = || -> std::io::Result<()> {
                    let mut options = std::fs::OpenOptions::new();
                    options.write(true).create_new(true);
                    #[cfg(unix)]
                    {
                        use std::os::unix::fs::OpenOptionsExt;
                        options.mode(0o600);
                    }
                    let mut file = options.open(&temp)?;
                    file.write_all(json!(next).to_string().as_bytes())?;
                    file.sync_all()?;
                    Ok(())
                };
                if let Err(err) = write_tmp().and_then(|_| std::fs::rename(&temp, &bindings.file)) {
                    let _ = std::fs::remove_file(&temp);
                    return Err(err.to_string());
                }
            }
            Ok(())
        };
        if let Err(error) = apply() {
            if change {
                let _ = app.global_shortcut().unregister_all();
                let _ = register(app, &keys);
            }
            if login != enabled {
                if login {
                    let _ = app.autolaunch().enable();
                } else {
                    let _ = app.autolaunch().disable();
                }
            }
            return Err(error);
        }
        *keys = next;
        *bindings.error.lock().unwrap() = false;
        return Ok(Value::Null);
    }
    Ok(json!({"shortcuts": *keys,"login":login,"failed":*bindings.error.lock().unwrap()}))
}

pub fn tray(app: &AppHandle, menu: &Submenu<tauri::Wry>, data: &Value) -> tauri::Result<()> {
    menu.set_text(data["label"].as_str().unwrap_or("Commands"))?;
    for _ in menu.items()? {
        menu.remove_at(0)?;
    }
    if let Some(rows) = data["rows"].as_array() {
        menu.set_enabled(!rows.is_empty())?;
        for row in rows {
            let item = MenuItem::with_id(
                app,
                format!(
                    "eucaly.{}.{}",
                    row["action"].as_str().unwrap_or(""),
                    row["id"].as_str().unwrap_or("")
                ),
                row["label"].as_str().unwrap_or("").replace('&', "&&"),
                row["enabled"] == true,
                None::<&str>,
            )?;
            menu.append(&item)?;
        }
    }
    Ok(())
}

pub fn run(app: &AppHandle, id: &str) {
    let Some((action, source)) = id.strip_prefix("eucaly.").and_then(|s| s.split_once('.')) else {
        return;
    };
    if !matches!(action, "start" | "stop") {
        return;
    }
    let (app, action, source) = (app.clone(), action.to_string(), source.to_string());
    tauri::async_runtime::spawn(async move {
        let engine = app.state::<Arc<Engine>>().inner().clone();
        match engine
            .call("tray.run", json!({"id":source,"action":action}))
            .await
        {
            Ok(v) if v == "confirm" => send(&app, &action, &source, ""),
            Err(message) => send(&app, "open", &source, &message),
            _ => {}
        }
    });
}
