use std::{
    fs,
    io::{self, Write},
    path::PathBuf,
    sync::Mutex,
};
use tauri::{PhysicalSize, State, WebviewWindow};
pub struct Desktop {
    pub dir: PathBuf,
    pub io: Mutex<()>,
    pub prefs: Mutex<(String, String)>,
}
fn write(dir: &PathBuf, name: &str, bytes: &[u8]) -> io::Result<()> {
    let path = dir.join(name);
    let tmp = path.with_extension("tmp");
    let mut f = fs::File::create(&tmp)?;
    f.write_all(bytes)?;
    f.sync_all()?;
    drop(f);
    if path.exists() {
        let backup = path.with_extension("bak.tmp");
        fs::copy(&path, &backup)?;
        fs::rename(backup, path.with_extension("bak"))?;
    }
    fs::rename(tmp, path)
}
#[tauri::command]
pub fn save_snapshot(raw: String, desktop: State<Desktop>) -> Result<(), String> {
    if raw.len() > 8_000_000
        || !serde_json::from_str::<serde_json::Value>(&raw).is_ok_and(|v| v.is_object())
    {
        return Err("快照过大或格式错误".into());
    }
    let _guard = desktop.io.lock().unwrap();
    write(&desktop.dir, "snapshot.json", raw.as_bytes()).map_err(|e| e.to_string())
}
#[tauri::command]
pub fn read_snapshot(desktop: State<Desktop>) -> Result<Option<String>, String> {
    let _guard = desktop.io.lock().unwrap();
    match fs::read_to_string(desktop.dir.join("snapshot.json")) {
        Ok(s) => Ok(Some(s)),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}
fn dimensions(s: &str) -> Option<(u32, u32)> {
    let (w, h) = s.split_once('x')?;
    Some((w.parse().ok()?, h.parse().ok()?))
}
#[tauri::command]
pub async fn display(
    window: WebviewWindow,
    cmd: String,
    desktop: State<'_, Desktop>,
) -> Result<(), String> {
    let update = || -> Result<(), Box<dyn std::error::Error>> {
        let mut prefs = desktop.prefs.lock().unwrap();
        let (choice, prior) = &mut *prefs;
        let current = if window.is_fullscreen()? {
            "full"
        } else if window.is_maximized()? {
            "max"
        } else {
            "window"
        };
        let mon = window.current_monitor()?.ok_or("无屏幕")?;
        let area = mon.work_area().size;
        let (mw, mh) = (
            area.width.saturating_sub(16).max(800),
            area.height.saturating_sub(44).max(450),
        );
        let mut status = "ok";
        let mode = match cmd.as_str() {
            "get" => current,
            "toggle" if current == "full" => prior.as_str(),
            "toggle" | "full" => "full",
            "max" => "max",
            "window" => "window",
            x if x == "auto" || dimensions(x).is_some() => {
                *choice = x.into();
                "window"
            }
            _ => return Err("无效显示指令".into()),
        }
        .to_string();
        if cmd != "get" {
            if mode == "full" {
                if current != "full" {
                    *prior = current.into();
                }
                window.set_fullscreen(true)?;
            } else {
                if current == "full" {
                    window.set_fullscreen(false)?;
                }
                if mode == "max" {
                    window.maximize()?;
                } else {
                    window.unmaximize()?;
                    let (w, h) = dimensions(choice).unwrap_or((1440, 900));
                    window.set_size(PhysicalSize::new(w.clamp(800, mw), h.clamp(450, mh)))?;
                    window.center()?;
                }
            }
            if write(
                &desktop.dir,
                "display.txt",
                format!("{mode} {choice} {prior}").as_bytes(),
            )
            .is_err()
            {
                status = "error";
            }
        }
        let size = window.inner_size()?;
        let line = format!(
            "{mode} {choice} {prior} {} {} {mw} {mh} {status}",
            size.width, size.height
        );
        let payload = serde_json::json!({"display":line}).to_string();
        window.with_webview(move |view| unsafe {
            if let Ok(core) = view.controller().CoreWebView2() {
                let _ = core.PostWebMessageAsJson(&windows_core::HSTRING::from(payload));
            }
        })?;
        Ok(())
    };
    update().map_err(|e| e.to_string())
}
impl Desktop {
    pub fn load(dir: PathBuf) -> (Self, String) {
        let text = fs::read_to_string(dir.join("display.txt")).unwrap_or_default();
        let mut fields = text.split_whitespace();
        let mode = fields
            .next()
            .filter(|s| matches!(*s, "full" | "max" | "window"))
            .unwrap_or("window");
        let choice = fields
            .next()
            .filter(|s| dimensions(s).is_some())
            .unwrap_or("auto");
        let prior = fields.next().filter(|s| *s == "max").unwrap_or("window");
        (
            Self {
                dir,
                io: Mutex::new(()),
                prefs: Mutex::new((choice.into(), prior.into())),
            },
            mode.into(),
        )
    }
}
