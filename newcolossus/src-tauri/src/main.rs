#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod desktop;
mod storage;
use desktop::*;
use std::time::Duration;
use tauri::{webview::NewWindowResponse, Manager, WebviewUrl, WebviewWindowBuilder};

#[tauri::command]
async fn deepseek(
    method: String,
    url: String,
    authorization: String,
    data: Option<String>,
) -> Result<serde_json::Value, String> {
    let chat = match (method.as_str(), url.as_str()) {
        ("POST", "https://api.deepseek.com/chat/completions") => true,
        ("GET", "https://api.deepseek.com/user/balance") => false,
        _ => return Err("不允许的请求".into()),
    };
    if !authorization.starts_with("Bearer ") || authorization.len() > 1024 {
        return Err("授权格式错误".into());
    }
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(if chat { 180 } else { 15 }))
        .build()
        .map_err(|_| "HTTP 初始化失败")?;
    let request = if chat {
        client
            .post(url)
            .header("Content-Type", "application/json")
            .body(data.ok_or("无请求内容")?)
    } else {
        client.get(url)
    };
    let response = request
        .header("Authorization", authorization)
        .send()
        .await
        .map_err(|e| {
            if e.is_timeout() {
                "timeout"
            } else {
                "DeepSeek 网络连接失败"
            }
        })?;
    let status = response.status().as_u16();
    let text = response.text().await.map_err(|_| "响应读取失败")?;
    Ok(serde_json::json!({"status":status,"responseText":text}))
}
#[cfg(feature = "webdav")]
const INJECT: &str = include_str!("../../extensions/inject-webdav.js");
#[cfg(not(feature = "webdav"))]
const INJECT: &str = include_str!("../../extensions/inject.js");

fn main() {
    let mut context = tauri::generate_context!();
    // CDP smoke copies must never activate a player's running window.
    if std::env::var("NC_ISOLATED_SMOKE").as_deref() == Ok("1")
        && std::env::var_os("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").is_some()
        && ["APPDATA", "LOCALAPPDATA"].iter().all(|name| {
            std::env::var_os(name).is_some_and(|path| {
                std::path::Path::new(&path)
                    .iter()
                    .any(|part| part == ".work")
            })
        })
    {
        context.config_mut().identifier.push_str(".smoke");
    }
    tauri::Builder::default()
        .invoke_system(include_str!("ipc.js"))
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .invoke_handler(tauri::generate_handler![
            desktop::read_snapshot,
            desktop::save_snapshot,
            desktop::display,
            deepseek
        ])
        .setup(|app| {
            let paths = storage::open().unwrap_or_else(|e| storage::fatal(&e));
            let (desktop, mode) = Desktop::load(paths.data);
            let choice = desktop.prefs.lock().unwrap().0.clone();
            app.manage(desktop);
            let builder =
                WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                    .title("放置格雷：新巨像 · v1.0.0-pre2")
                    .inner_size(1366., 820.)
                    .center()
                    .data_directory(paths.web);
            #[cfg(feature = "webdav")]
            let builder = builder.additional_browser_args("--disable-web-security");
            let window = builder
                .devtools(false)
                .on_navigation(|u| {
                    u.origin().ascii_serialization() == "http://tauri.localhost"
                        && matches!(u.path(), "/" | "/index.html")
                })
                .on_new_window(|_, _| NewWindowResponse::Deny)
                .initialization_script(include_str!("host.js"))
                .initialization_script(INJECT)
                .build()?;
            tauri::async_runtime::spawn(async move {
                let app = window.app_handle().clone();
                let _ = desktop::display(window.clone(), choice, app.state()).await;
                if mode != "window" {
                    let _ = desktop::display(window, mode, app.state()).await;
                }
            });
            Ok(())
        })
        .run(context)
        .unwrap_or_else(|e| storage::fatal(&e.to_string()));
}
