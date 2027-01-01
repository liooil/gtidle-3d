//! Acceptance harness only. It copies an unmodified player binary and a recorded
//! save, waits outside the player, then runs ordinary commands in an empty PATH.
#[allow(dead_code)]
#[path = "../src/save_file.rs"]
mod save_file;
use serde_json::Value;
use std::{
    env, fs,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
fn state(bytes: &[u8]) -> Result<Value> {
    let s: Value = serde_json::from_slice(bytes)?;
    if s["mode"] != "demo" || s["timeBottle"]["rate"].as_f64() != Some(1.) {
        return Err("需要普通存档、正常瓶速".into());
    }
    Ok(s)
}
fn number(s: &Value, key: &str) -> Result<u64> {
    s["timeBottle"][key]
        .as_f64()
        .filter(|n| *n >= 0. && n.fract() == 0. && *n <= 1e12 * 10.)
        .map(|n| n as u64)
        .ok_or_else(|| format!("时间之瓶字段无效 {key}").into())
}
fn elapsed(s: &Value) -> Result<f64> {
    s["environment"]["elapsed"]
        .as_f64()
        .ok_or_else(|| "无效游戏时间".into())
}
fn validate(a: &Value, b: &Value, fee: u64, runs: u64) -> Result<()> {
    let income = number(b, "totalOffline")?
        .checked_sub(number(a, "totalOffline")?)
        .ok_or("离线收入倒退")?;
    let span = number(b, "seenAt")?
        .checked_sub(number(a, "seenAt")?)
        .ok_or("时间戳倒退")?;
    if (elapsed(b)? - elapsed(a)? - runs as f64).abs() > 1e-6
        || (runs + income) * 1000 > span + 10
        || number(a, "seconds")? + income != number(b, "seconds")? + fee
    {
        return Err("实耗、游戏时长或离线入账不匹配".into());
    }
    Ok(())
}
fn player(exe: &Path, file: &Path) -> Command {
    let mut c = Command::new(exe);
    c.current_dir(exe.parent().unwrap())
        .env("PATH", "")
        .stdin(Stdio::null())
        .arg(file)
        .args(["--seed", "18"]);
    c
}
fn saved_status(exe: &Path, file: &Path, raw: &[u8]) -> Result<()> {
    let p = player(exe, file)
        .args(["--read-only", "-c", "status"])
        .output()?;
    if !p.status.success() || fs::read(file)? != raw {
        return Err("存档复载失败或文件已改变".into());
    }
    Ok(())
}
fn check_script(script: &str, expected: u64) -> Result<()> {
    let mut seconds = 0u64;
    for line in script
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty() && !l.starts_with('#'))
    {
        let mut words = line.split_whitespace();
        let cmd = words.next().unwrap().trim_start_matches('/').to_lowercase();
        match cmd.as_str() {
            "run" | "wait" | "clock" | "give" | "time" | "date" | "weather" | "wind" | "tp" | "quit"
            | "exit" | "退出" => return Err("发布验收脚本含禁用命令".into()),
            "speed" if words.next().is_some() => return Err("本分支验收按实时时钟运行".into()),
            "@after" => {
                seconds = seconds
                    .checked_add(words.next().ok_or("缺少 @after 参数")?.parse()?)
                    .ok_or("时长过长")?
            }
            _ => {}
        }
    }
    if seconds != expected {
        return Err("脚本时长与清单不符".into());
    }
    Ok(())
}
fn safe_name(name: &str) -> Result<&str> {
    if name.is_empty()
        || !name
            .bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-')
    {
        return Err("清单文件名无效".into());
    }
    Ok(name)
}
fn main() -> Result<()> {
    let verify = match env::args().nth(1).as_deref() {
        Some("--run") => false,
        Some("--check") => true,
        _ => return Err("请指定 --check 或 --run".into()),
    };
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let records = root.join("acceptance/release");
    let scripts = root.join("examples/normal");
    let bin = format!("gtidle-test{}", env::consts::EXE_SUFFIX);
    let src = root.join("target/release").join(&bin);
    let plan = fs::read_to_string(scripts.join("route.txt"))?;
    let mut rows = plan
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty() && !l.starts_with('#'));
    let anchor = safe_name(rows.next().ok_or("缺少起点")?)?;
    let mut last = records.join(format!("{anchor}.json"));
    let mut pending = false;
    for row in rows {
        let fields: Vec<_> = row.split_whitespace().collect();
        let [name, fee, runs] = fields[..] else {
            return Err("清单格式错误".into());
        };
        let name = safe_name(name)?;
        let fee = fee.parse::<u64>()?;
        let runs = runs.parse::<u64>()?;
        let script = fs::read_to_string(scripts.join(format!("{name}.gtos")))?;
        check_script(&script, runs)?;
        let target = records.join(format!("{name}.json"));
        let log = target.with_extension("log");
        if verify && !target.exists() {
            pending = true;
            println!("待运行 {name}");
            continue;
        }
        if pending {
            return Err("发布记录中间存在断档".into());
        }
        let raw = fs::read(&last)?;
        let a = state(&raw)?;
        if target.exists() {
            let finished = fs::read(&target)?;
            validate(&a, &state(&finished)?, fee, runs)?;
            saved_status(&src, &target, &finished)?;
            if !log.is_file() {
                return Err("缺少命令记录".into());
            }
            println!("已验证 {name}");
        } else {
            if log.exists() {
                return Err("已有未配对日志，检查中断记录".into());
            }
            let work = root.join("target").join(format!("ordinary-{name}"));
            let file = work.join("ordinary.json");
            let start = number(&a, "seenAt")?;
            let wait_ms = fee.saturating_sub(number(&a, "seconds")?) * 1000;
            let due = start + wait_ms + 1100;
            loop {
                let now = SystemTime::now().duration_since(UNIX_EPOCH)?.as_millis() as u64;
                if now >= due {
                    break;
                }
                println!("{name} 等待真实离线收入 {} 秒", (due - now).div_ceil(1000));
                thread::sleep(Duration::from_millis((due - now).min(300_000)));
            }
            if fs::read(&last)? != raw || target.exists() {
                return Err("断点已改变".into());
            }
            // Exclusive creation prevents concurrent attempts or replay of a partial stage.
            fs::create_dir(&work)?;
            let exe = work.join(&bin);
            fs::copy(&src, &exe)?;
            save_file::publish_new(&file, &raw)?;
            let args = work.join("stage.gtos");
            save_file::publish_new(&args, script.as_bytes())?;
            let started = Instant::now();
            let out = player(&exe, &file).arg("--script").arg(&args).output()?;
            let duration = started.elapsed();
            fs::write(work.join("stdout.log"), &out.stdout)?;
            fs::write(work.join("stderr.log"), &out.stderr)?;
            if !out.status.success() {
                return Err(format!(
                    "{name} 已停止，现场保留于 {}，{}",
                    work.display(),
                    String::from_utf8_lossy(&out.stderr)
                )
                .into());
            }
            if duration + Duration::from_millis(10) < Duration::from_secs(runs) {
                return Err("墙钟时长不足".into());
            }
            let finished = fs::read(&file)?;
            validate(&a, &state(&finished)?, fee, runs)?;
            saved_status(&exe, &file, &finished)?;
            if fs::read(&last)? != raw {
                return Err("上一份存档已改变".into());
            }
            save_file::publish_new(&log, &out.stdout)?;
            save_file::publish_new(&target, &finished)?;
            println!(
                "{name} 通过，运行 {:.3} 秒，收费 {fee}",
                duration.as_secs_f64()
            );
        }
        last = target;
    }
    Ok(())
}
