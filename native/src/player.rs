//! Unified player CLI. No simulation or saving lives in the frontend.
use serde_json::json;
use std::{
    env,
    ffi::OsString,
    fs::File,
    io::{self, IsTerminal, Read, Write},
    path::{Path, PathBuf},
    process::ExitCode,
};
const USAGE: &str =
    "用法：gtidle-test 存档.json [--new] [--seed u32] [--read-only] [--save-interval 秒]
          [-c 命令 | --script 文件]... 或 [--no-repl [--rounds 轮数] [--json]]";
pub(super) use super::edition::TITLE;
const LIMIT: u64 = 32 * 1024 * 1024;
pub(super) const WINDOW: usize = 900;
pub(super) const TICKS: u64 = 80;
use std::sync::atomic::{AtomicBool, Ordering};
static STOP: AtomicBool = AtomicBool::new(false);

#[cfg(windows)]
fn on_interrupt() -> bool {
    extern "system" fn handler(event: u32) -> i32 {
        if event > 1 {
            return 0;
        }
        STOP.store(true, Ordering::Relaxed);
        1
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn SetConsoleCtrlHandler(callback: extern "system" fn(u32) -> i32, add: i32) -> i32;
    }
    // SAFETY: process-lifetime callback; the handler only sets an atomic flag.
    unsafe { SetConsoleCtrlHandler(handler, 1) != 0 }
}

#[cfg(unix)]
fn on_interrupt() -> bool {
    extern "C" fn handler(_: i32) {
        STOP.store(true, Ordering::Relaxed);
    }
    extern "C" {
        fn signal(sig: i32, callback: extern "C" fn(i32)) -> usize;
    }
    // SAFETY: SIGINT handler uses no locks or allocations.
    unsafe { signal(2, handler) != usize::MAX }
}

#[derive(Default)]
pub(super) struct Options {
    pub file: Option<PathBuf>,
    pub new: bool,
    pub seed: Option<u32>,
    pub fixed: Option<u64>,
    pub read_only: bool,
    pub no_repl: bool,
    pub interval: u64,
    pub rounds: Option<u64>,
    pub json: bool,
    pub batches: Vec<String>,
    help: bool,
    licenses: bool,
    version: bool,
}
#[cfg(test)]
impl Options {
    pub(super) fn for_test() -> Self {
        parse(std::iter::empty()).unwrap()
    }
}
fn parse(mut args: impl Iterator<Item = OsString>) -> Result<Options, String> {
    let mut o = Options {
        interval: 60,
        ..Options::default()
    };
    let mut positional = false;
    while let Some(a) = args.next() {
        if !positional {
            let flag = a.to_str().unwrap_or("");
            let (key, inline) = flag
                .split_once('=')
                .map_or((flag, None), |(k, v)| (k, Some(v)));
            let mut value = || {
                inline
                    .map(OsString::from)
                    .or_else(|| args.next())
                    .ok_or_else(|| format!("{key} 缺少参数"))
                    .and_then(|v| v.into_string().map_err(|_| format!("{key} 的参数无效")))
            };
            match flag {
                "--" => {
                    positional = true;
                    continue;
                }
                "-h" | "--help" => {
                    o.help = true;
                    return Ok(o);
                }
                "-V" | "--version" => {
                    o.version = true;
                    return Ok(o);
                }
                "--licenses" => {
                    o.licenses = true;
                    return Ok(o);
                }
                "--new" => {
                    o.new = true;
                    continue;
                }
                "--read-only" => {
                    o.read_only = true;
                    continue;
                }
                "--no-repl" => {
                    o.no_repl = true;
                    continue;
                }
                "--json" => {
                    o.json = true;
                    o.no_repl = true;
                    continue;
                }
                _ => {}
            }
            match key {
                "--rounds" => {
                    o.rounds =
                        Some(super::quantity(&value()?, 1, 900).map_err(|e| format!("{key} {e}"))?);
                    o.no_repl = true;
                    continue;
                }
                "--save-interval" => {
                    o.interval =
                        super::quantity(&value()?, 1, 86400).map_err(|e| format!("{key} {e}"))?;
                    continue;
                }
                "--seed" => {
                    o.seed = Some(value()?.parse().map_err(|_| "种子应为 u32")?);
                    continue;
                }
                "--now-ms" if super::DEV => {
                    o.fixed = Some(super::quantity(&value()?, 1, 9_000_000_000_000_000)?);
                    continue;
                }
                "-c" | "--command" => {
                    o.batches.push(value()?);
                    continue;
                }
                "--script" => {
                    let path = value()?;
                    o.batches.push(
                        std::fs::read_to_string(path).map_err(|e| format!("脚本读取失败：{e}"))?,
                    );
                    continue;
                }
                _ if key.starts_with('-') => {
                    return Err(format!(
                        "未知选项 {key}，请使用 --help。关闭交互请用 --no-repl"
                    ))
                }
                _ => {}
            }
        }
        if a.is_empty() || o.file.replace(a.into()).is_some() {
            return Err(USAGE.into());
        }
    }
    if o.new && o.read_only {
        return Err("--new 不能与 --read-only 同用".into());
    }
    if o.no_repl && !o.batches.is_empty() {
        return Err(
            "--no-repl、--json、--rounds 为无交互性能选项，执行 -c 或 --script 时请移除这些选项"
                .into(),
        );
    }
    Ok(o)
}
pub(super) fn stopped() -> bool {
    STOP.load(Ordering::Relaxed)
}
fn prompt() -> Result<PathBuf, &'static str> {
    print!("请拖入一个游戏导出的 JSON 存档并回车：");
    io::stdout().flush().map_err(|_| USAGE)?;
    let mut input = String::new();
    io::stdin().read_line(&mut input).map_err(|_| USAGE)?;
    let path = input.trim().trim_matches('"');
    if path.is_empty() {
        return Err(USAGE);
    }
    Ok(path.into())
}

pub(super) fn read_save(path: &Path) -> Result<Vec<u8>, &'static str> {
    const FAILED: &str = "读取失败。请使用可读取的本地 JSON 存档文件。";
    const LARGE: &str = "文件过大。存档最大 32 MiB。";
    let file = File::open(path).map_err(|_| FAILED)?;
    let meta = file.metadata().map_err(|_| FAILED)?;
    if !meta.is_file() {
        return Err(FAILED);
    }
    if meta.len() > LIMIT {
        return Err(LARGE);
    }
    // Bound the read itself too, even if the file grows after metadata().
    let mut bytes = Vec::with_capacity(meta.len() as usize + 1);
    file.take(LIMIT + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| FAILED)?;
    if bytes.len() as u64 > LIMIT {
        return Err(LARGE);
    }
    Ok(bytes)
}

#[cfg(windows)]
pub(super) fn memory() -> Option<(usize, usize)> {
    // PROCESS_MEMORY_COUNTERS: two DWORDs followed by eight SIZE_T fields.
    #[repr(C)]
    #[derive(Default)]
    struct Counters {
        cb: u32,
        page_faults: u32,
        peak: usize,
        working_set: usize,
        quota_and_pagefile: [usize; 6],
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentProcess() -> *mut std::ffi::c_void;
        fn K32GetProcessMemoryInfo(
            process: *mut std::ffi::c_void,
            counters: *mut Counters,
            size: u32,
        ) -> i32;
    }
    let size = std::mem::size_of::<Counters>() as u32;
    let mut counters = Counters {
        cb: size,
        ..Counters::default()
    };
    // SAFETY: current-process pseudo-handle, writable C-layout buffer of the indicated size.
    let ok = unsafe { K32GetProcessMemoryInfo(GetCurrentProcess(), &mut counters, size) };
    (ok != 0).then_some((counters.working_set, counters.peak))
}

#[cfg(not(windows))]
pub(super) fn memory() -> Option<(usize, usize)> {
    let status = std::fs::read_to_string("/proc/self/status").ok()?;
    let bytes = |key: &str| {
        status
            .lines()
            .find_map(|line| line.strip_prefix(key))?
            .split_whitespace()
            .next()?
            .parse::<usize>()
            .ok()?
            .checked_mul(1024)
    };
    Some((bytes("VmRSS:")?, bytes("VmHWM:")?))
}

pub(super) fn cpu_model() -> String {
    #[cfg(target_arch = "x86_64")]
    #[allow(unused_unsafe)]
    // SAFETY: CPUID is available on x86-64. Check extended leaf support first.
    unsafe {
        use std::arch::x86_64::__cpuid;
        if __cpuid(0x8000_0000).eax >= 0x8000_0004 {
            let mut brand = Vec::with_capacity(48);
            for leaf in 0x8000_0002..=0x8000_0004 {
                let r = __cpuid(leaf);
                for word in [r.eax, r.ebx, r.ecx, r.edx] {
                    brand.extend(word.to_le_bytes());
                }
            }
            let name = String::from_utf8_lossy(&brand);
            let name = name.trim_matches(|c: char| c == '\0' || c.is_whitespace());
            if !name.is_empty() && !name.chars().any(char::is_control) {
                return name.to_owned();
            }
        }
    }
    env::consts::ARCH.to_owned()
}

pub(super) fn median(samples: &[f64]) -> f64 {
    let mut sorted = samples.to_vec();
    sorted.sort_unstable_by(f64::total_cmp);
    (sorted[(sorted.len() - 1) / 2] + sorted[sorted.len() / 2]) / 2.0
}

fn help(headless: bool) {
    println!(
        "{TITLE}
{USAGE}
-V 或 --version 显示游戏数据版本、CLI 版本与构建提交。
默认实时运行 20 tick/s，等输入时持续生产。
默认每 60 秒覆盖原 JSON，不备份；--save-interval 1..86400。Ctrl+C 或 quit 补存并退出。
--read-only 仅在内存模拟，允许查询，拒绝修改命令。--licenses 查看许可。最大 32 MiB。
--no-repl 不启动交互，仍完整模拟和保存。--rounds 1..900（每轮 4 秒）或 --json 隐含 --no-repl。
--json 结束时仅输出一个诊断对象，性能测试请配合 --read-only。
--new 不覆盖已有文件。--seed 初始化随机流，旧档优先恢复已保存状态。"
    );
    if !headless {
        println!(
            "-c 与 --script 可重复，逐行提交，失败即停。脚本支持 @after 秒、@until order-complete 设备 超时秒。
命令 save 立即保存并等待落盘；autosave [秒|off] 查看或设置本次运行的自动保存间隔（1..86400）。
{}",
            format_args!("{}{}",super::HELP,if super::PRE2{super::orbit::HELP}else{""})
        );
        if super::DEV {
            println!("开发调试：--now-ms、wait 秒、clock tick")
        }
    }
}
pub(crate) fn main() -> ExitCode {
    let raw: Vec<_> = env::args_os().skip(1).collect();
    let json = raw.iter().take_while(|s| *s != "--").any(|s| s == "--json");
    let outcome = (|| -> Result<(), String> {
        let mut o = parse(raw.into_iter())?;
        if o.version {
            let sha = option_env!("GTIDLE_BUILD_SHA").unwrap_or("dev/unknown");
            let build = if super::PRE2 { format!(" · build-id {}", super::edition::BUILD) } else { String::new() };
            println!("{TITLE}{build} · commit {sha}");
            return Ok(());
        }
        if o.licenses {
            print!("{}", super::edition::LICENSES);
            return Ok(());
        }
        if o.help {
            help(o.no_repl);
            return Ok(());
        }
        let tty = io::stdin().is_terminal() && io::stdout().is_terminal();
        if o.file.is_none() && tty && !o.no_repl && o.batches.is_empty() && !o.new {
            o.file = Some(prompt()?);
        }
        let file = o.file.take().ok_or(USAGE)?;
        if !on_interrupt() {
            return Err("无法注册安全停止处理程序".into());
        }
        super::runtime::run(o, file, tty)
    })();
    match outcome {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            if json {
                println!("{}", json!({"error":e}))
            } else {
                eprintln!("GTIdle 错误：{e}");
            }
            ExitCode::FAILURE
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn single_save_options() {
        let args = |items: &[&str]| parse(items.iter().map(OsString::from));
        let opt = args(&["小档.json"]).unwrap();
        assert_eq!(opt.rounds, None);
        assert_eq!(opt.interval, 60);
        assert!(!opt.read_only && !opt.json);
        let cap = args(&[
            "--save-interval=7",
            "测试 1.json",
            "--rounds",
            "900",
            "--json",
        ])
        .unwrap();
        assert_eq!((cap.interval, cap.rounds, cap.json), (7, Some(900), true));
        for bad in [
            "--live",
            "--rounds=0",
            "--rounds=901",
            "--save-interval=0",
            "--save-interval=86401",
        ] {
            assert!(args(&[bad]).is_err());
        }
        assert!(args(&["one.json", "two.json"]).is_err());
    }

    #[test]
    fn median_preserves_sample_order() {
        let samples = [4.0, 1.0, 2.0, 9.0];
        assert_eq!(median(&samples), 3.0);
        assert_eq!(median(&samples[..3]), 2.0);
        assert_eq!(median(&samples[..1]), 4.0);
    }
}
