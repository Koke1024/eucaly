use super::{desktop, Reply};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    io::{BufRead, BufReader, Write},
    path::PathBuf,
    process::{Child, ChildStdin, Command, Stdio},
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc, Mutex,
    },
    time::Duration,
};
use tauri::{ipc::Channel, menu::MenuItem, AppHandle, Manager};
use tauri_plugin_notification::NotificationExt;
use tokio::sync::oneshot;

pub(super) struct Engine {
    stdin: Mutex<ChildStdin>,
    child: Mutex<Child>,
    pending: Mutex<HashMap<u64, oneshot::Sender<Reply>>>,
    pub(super) channels: Mutex<HashMap<String, Channel<Value>>>,
    pub(super) normal_sizes: Mutex<HashMap<String, (tauri::PhysicalSize<u32>, bool)>>,
    failure: Mutex<Option<String>>,
    sequence: AtomicU64,
    pub(super) quitting: AtomicBool,
    pub(super) stopped: AtomicBool,
}

// Only the private engine pipe may read a stored value. Never return it to the webview.
fn credential_request(request: &Value) -> Option<String> {
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        let _ = request;
        return None;
    }
    #[cfg(any(windows, target_os = "macos"))]
    {
        let reference = request["reference"].as_str()?;
        if reference.len() != 36
            || !reference
                .bytes()
                .all(|b| b.is_ascii_hexdigit() || b == b'-')
        {
            return None;
        }
        let entry = keyring::Entry::new("local.eucaly.command", reference).ok()?;
        match request["action"].as_str()? {
            "get" => entry.get_password().ok(),
            "set" => entry
                .set_password(request["value"].as_str()?)
                .ok()
                .map(|_| String::new()),
            "remove" => match entry.delete_credential() {
                Ok(_) | Err(keyring::Error::NoEntry) => Some(String::new()),
                Err(_) => None,
            },
            _ => None,
        }
    }
}

impl Engine {
    pub(super) fn start(
        app: &AppHandle,
        tray_items: ([MenuItem<tauri::Wry>; 3], tauri::menu::Submenu<tauri::Wry>),
    ) -> Result<Arc<Self>, Box<dyn std::error::Error>> {
        let executable = std::env::current_exe()?;
        let mut node = executable.parent().unwrap().join(if cfg!(windows) {
            "eucaly-node.exe"
        } else {
            "eucaly-node"
        });
        let mut engine = app.path().resource_dir()?.join("engine/index.cjs");
        if cfg!(debug_assertions) {
            let root = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
            if !node.exists() {
                node = root.join("binaries").join(format!(
                    "eucaly-node-{}{}",
                    env!("EUCALY_TARGET"),
                    if cfg!(windows) { ".exe" } else { "" }
                ));
            }
            if !engine.exists() {
                engine = root.join("engine/index.cjs");
            }
        }
        let mut command = Command::new(node);
        command
            .arg(engine)
            .env_remove("ELECTRON_RUN_AS_NODE")
            .env_remove("NODE_OPTIONS")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x08000000);
        }
        let mut child = command.spawn()?;
        let stdin = child.stdin.take().unwrap();
        let stdout = child.stdout.take().unwrap();
        let bridge = Arc::new(Self {
            stdin: Mutex::new(stdin),
            child: Mutex::new(child),
            pending: Mutex::new(HashMap::new()),
            channels: Mutex::new(HashMap::new()),
            normal_sizes: Mutex::new(HashMap::new()),
            failure: Mutex::new(None),
            sequence: AtomicU64::new(1),
            quitting: AtomicBool::new(false),
            stopped: AtomicBool::new(false),
        });
        let reader = bridge.clone();
        let handle = app.clone();
        std::thread::spawn(move || {
            for line in BufReader::new(stdout).lines() {
                let message: Value =
                    match line.ok().and_then(|line| serde_json::from_str(&line).ok()) {
                        Some(value) => value,
                        None => {
                            reader.fail("The command engine returned invalid data.".into());
                            break;
                        }
                    };
                if let Some(request) = message.get("credential") {
                    let value = credential_request(request);
                    let answer = json!({"credentialReply":request["request"], "value":value});
                    let mut input = reader.stdin.lock().unwrap();
                    let _ = writeln!(input, "{answer}").and_then(|_| input.flush());
                    continue;
                }
                if let Some(data) = message.get("tray") {
                    let _ = desktop::tray(&handle, &tray_items.1, data);
                    continue;
                }
                if let Some(language) = message.get("language").and_then(Value::as_str) {
                    let labels = if language == "ja" {
                        ["Eucaly を表示", "ウィンドウを隠す", "Eucaly を終了"]
                    } else {
                        ["Show Eucaly", "Hide windows", "Quit Eucaly"]
                    };
                    for (item, label) in tray_items.0.iter().zip(labels) {
                        let _ = item.set_text(label);
                    }
                }
                if let Some(fatal) = message.get("fatal").and_then(Value::as_str) {
                    reader.fail(fatal.to_string());
                }
                if let Some(id) = message.get("id").and_then(Value::as_u64) {
                    if let Some(sender) = reader.pending.lock().unwrap().remove(&id) {
                        let result =
                            if let Some(error) = message.get("error").and_then(Value::as_str) {
                                Err(error.to_string())
                            } else {
                                Ok(message["result"].clone())
                            };
                        let _ = sender.send(result);
                    }
                }
                if let Some(event) = message.get("event") {
                    // Storage is shared by all windows. Perform a request once,
                    // then broadcast its resulting state to all subscribers.
                    if event["type"] == "uiRequest" {
                        let channels = reader.channels.lock().unwrap();
                        if let Some((_, channel)) = channels.iter().min_by_key(|(name, _)| *name) {
                            let _ = channel.send(event.clone());
                        }
                        continue;
                    }
                    reader
                        .channels
                        .lock()
                        .unwrap()
                        .retain(|_, channel| channel.send(event.clone()).is_ok());
                    if message["desktopNotification"] == true
                        && !handle
                            .webview_windows()
                            .values()
                            .any(|window| window.is_focused().unwrap_or(false))
                    {
                        let _ = handle
                            .notification()
                            .builder()
                            .extra("processId", event["processId"].clone())
                            .title(event["title"].as_str().unwrap_or("Eucaly"))
                            .body(event["body"].as_str().unwrap_or(""))
                            .show();
                    }
                }
            }
            reader.fail("The command engine stopped. Restart Eucaly to reconnect.".into());
        });
        Ok(bridge)
    }

    pub(super) async fn shutdown(&self) {
        let _ = self.call("engine.shutdown", json!({})).await;
        // Reap the engine only after its owned processes have been stopped.
        {
            let mut child = self.child.lock().unwrap();
            if child.try_wait().ok().flatten().is_none() {
                let _ = child.kill();
            }
            let _ = child.wait();
        }
        self.stopped.store(true, Ordering::SeqCst);
    }

    fn fail(&self, error: String) {
        let mut failure = self.failure.lock().unwrap();
        if failure.is_none() {
            *failure = Some(error.clone());
        }
        for (_, sender) in self.pending.lock().unwrap().drain() {
            let _ = sender.send(Err(failure.as_ref().unwrap().clone()));
        }
    }

    pub(super) async fn call(&self, method: &str, args: Value) -> Reply {
        if let Some(error) = self.failure.lock().unwrap().clone() {
            return Err(error);
        }
        let id = self.sequence.fetch_add(1, Ordering::Relaxed);
        let message = serde_json::to_vec(&json!({ "id": id, "method": method, "args": args }))
            .map_err(|e| e.to_string())?;
        if message.len() > 2 * 1024 * 1024 {
            return Err("Request too large.".into());
        }
        let (sender, receiver) = oneshot::channel();
        self.pending.lock().unwrap().insert(id, sender);
        let written = {
            let mut stdin = self.stdin.lock().unwrap();
            stdin
                .write_all(&message)
                .and_then(|_| stdin.write_all(b"\n"))
                .and_then(|_| stdin.flush())
        };
        if let Err(error) = written {
            self.pending.lock().unwrap().remove(&id);
            return Err(error.to_string());
        }
        match tokio::time::timeout(Duration::from_secs(60), receiver).await {
            Ok(Ok(result)) => result,
            _ => {
                self.pending.lock().unwrap().remove(&id);
                Err(
                    "Engine request timed out. Read the current state before retrying a change."
                        .into(),
                )
            }
        }
    }
}
