//! T2: read one save locally and time only the in-process factory steps.
use serde_json::json;
use std::{
    env,
    ffi::OsString,
    fs::File,
    io::{self, IsTerminal, Read, Write},
    path::{Path, PathBuf},
    process::ExitCode,
    thread,
    time::{Duration, Instant},
};

const TITLE: &str = "GTIdle 单档实时模拟 · T2.3";
const USAGE: &str = "用法：GTIdle-v0.13.11-Test-T2.3-Windows-x64.exe 存档.json [--save-interval 秒] [--read-only] [--rounds 轮数] [--json]";
const LIMIT: u64 = 32 * 1024 * 1024;
const TICKS: u64 = 80;
const WINDOW: usize = 900;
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
struct Options {
    read_only: bool,
    file: Option<PathBuf>,
    json: bool,
    rounds: Option<u64>,
    interval: u64,
}

fn parse(mut args: impl Iterator<Item = OsString>) -> Result<Options, &'static str> {
    let mut options = Options {
        interval: 60,
        ..Options::default()
    };
    let mut positional = false;
    while let Some(arg) = args.next() {
        if !positional {
            let flag = arg.to_str().unwrap_or("");
            let (key, value) = flag
                .split_once('=')
                .map_or((flag, None), |(k, v)| (k, Some(v)));
            match key {
                "--" if value.is_none() => {
                    positional = true;
                    continue;
                }
                "--read-only" if value.is_none() => {
                    options.read_only = true;
                    continue;
                }
                "--json" if value.is_none() => {
                    options.json = true;
                    continue;
                }
                "--save-interval" | "--rounds" => {
                    let next;
                    let raw = if let Some(v) = value {
                        v
                    } else {
                        next = args.next().ok_or(USAGE)?;
                        next.to_str().ok_or(USAGE)?
                    };
                    let n = raw.parse::<u64>().map_err(|_| USAGE)?;
                    if key == "--rounds" {
                        if !(1..=900).contains(&n) {
                            return Err("--rounds 需要 1 到 900 的整数");
                        }
                        options.rounds = Some(n);
                    } else {
                        if !(1..=86400).contains(&n) {
                            return Err("--save-interval 需要 1 到 86400 的整数秒");
                        }
                        options.interval = n;
                    }
                    continue;
                }
                _ if key.starts_with('-') => return Err(USAGE),
                _ => {}
            }
        }
        if arg.is_empty() || options.file.replace(arg.into()).is_some() {
            return Err(USAGE);
        }
    }
    Ok(options)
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

fn read_save(path: &Path) -> Result<Vec<u8>, &'static str> {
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
fn memory() -> Option<(usize, usize)> {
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
fn memory() -> Option<(usize, usize)> {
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

fn cpu_model() -> String {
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

fn median(samples: &[f64]) -> f64 {
    let mut sorted = samples.to_vec();
    sorted.sort_unstable_by(f64::total_cmp);
    (sorted[(sorted.len() - 1) / 2] + sorted[sorted.len() / 2]) / 2.0
}

fn run(options: Options, interactive: bool) -> Result<(), String> {
    let Options {
        read_only,
        file,
        interval,
        json,
        rounds,
    } = options;
    if !json {
        let behavior = if read_only {
            "只读"
        } else {
            "将覆盖原 JSON，不备份，请自行保留原档"
        };
        println!("{TITLE}  |  纯 Rust · 仅本地 · 部分工厂模拟 · {behavior}");
    }
    let path = match file {
        Some(path) => path,
        None if interactive => prompt()?,
        None => return Err(USAGE.into()),
    };
    if !json {
        println!("正在校验并加载工厂，大型存档请稍候…");
    }
    let start = Instant::now();
    let mut bytes = read_save(&path)?;
    let (mut factory, coverage, save) = crate::import::load(&bytes)?;
    let load_ms = start.elapsed().as_secs_f64() * 1000.0;
    let count = |key: &str| coverage[key].as_u64().unwrap_or(0);
    let scope = format!(
        "设备 {} | 订单映射 {}/{} | 自动候选机 {} | 连线映射 {}/{}",
        count("devices"),
        count("nativeOrders"),
        count("orders"),
        count("autoMachines"),
        count("wires") + count("itemRoutes") + count("fluidRoutes"),
        count("edges")
    );
    if !json {
        println!("{scope}");
    }
    if count("nativeOrders") == 0 && count("autoMachines") == 0 {
        return Err("没有可模拟的订单或自动机器。请换一份正在生产的工厂存档。".into());
    }
    if !on_interrupt() {
        return Err("无法注册安全停止处理程序。".into());
    }
    let load_s = load_ms / 1000.;
    if !json {
        let period = if read_only {
            "只读，不保存".into()
        } else {
            format!("每 {interval} 秒回写原文件，不备份")
        };
        let duration = rounds.map_or_else(|| "持续运行".into(), |n| format!("运行 {} 秒", n * 4));
        println!("加载 {load_s:.2} 秒 | 实时 1× · {duration} | {period}");
        println!("Ctrl+C 正常停止。时间负载为内核耗时 / 4 秒，不是 CPU 使用率。");
        println!("游戏时间      本轮内核       时间负载      完成批次");
    }
    let mut samples = std::collections::VecDeque::with_capacity(WINDOW);
    let mut batches = std::collections::VecDeque::with_capacity(WINDOW);
    let (mut elapsed, mut done) = (0.0, 0u64);
    let (mut cursor, mut completed, mut overruns) = (0u64, 0u64, 0u64);
    let (mut last_saved, mut writes, mut save_ms) = (0u64, 0u64, 0.0);
    let period = interval * 20;
    let mut next_save = if read_only { u64::MAX } else { period };
    let end = rounds.map_or(u64::MAX, |n| n * TICKS);
    let epoch = Instant::now();
    loop {
        // Both schedules use the same monotonic origin. An odd save interval
        // splits a reporting round, never changes the number of factory ticks.
        let boundary = ((cursor / TICKS + 1) * TICKS).min(next_save);
        let target = Duration::from_millis(boundary * 50);
        while epoch.elapsed() < target && !STOP.load(Ordering::Relaxed) {
            thread::sleep(
                target
                    .saturating_sub(epoch.elapsed())
                    .min(Duration::from_millis(100)),
            );
        }
        let stop = STOP.load(Ordering::Relaxed);
        let until = if stop {
            boundary.min((epoch.elapsed().as_millis() / 50) as u64)
        } else {
            boundary
        };
        if until > cursor {
            let t = Instant::now();
            let n = factory.advance((until - cursor) as u32);
            elapsed += t.elapsed().as_secs_f64() * 1000.;
            cursor = until;
            done += n;
            completed += n;
            if cursor.is_multiple_of(TICKS) {
                if samples.len() == WINDOW {
                    samples.pop_front();
                    batches.pop_front();
                }
                samples.push_back(elapsed);
                batches.push_back(done);
                if elapsed > 4000. {
                    overruns += 1;
                }
                if !json {
                    println!(
                        "{:>6} s   {elapsed:>10.3} ms   {:>10.4}%   {done:>10}",
                        cursor / 20,
                        elapsed / 40.
                    );
                }
                elapsed = 0.;
                done = 0;
            }
        }
        let exiting = stop || cursor >= end;
        if !read_only && cursor > last_saved && (cursor >= next_save || exiting) {
            let start = Instant::now();
            let updated = save.encode(&factory)?;
            crate::save_file::commit(&path, &bytes, &updated)?;
            bytes = updated;
            last_saved = cursor;
            writes += 1;
            next_save += period;
            let ms = start.elapsed().as_secs_f64() * 1000.;
            save_ms += ms;
            if !json {
                println!(
                    "已回写原 JSON · 第 {writes} 次 · 进度 {:.2} 秒 · 保存 {ms:.1} ms",
                    cursor as f64 / 20.
                );
            }
        }
        if exiting {
            break;
        }
    }
    let rounds = cursor / TICKS;
    let seconds = cursor as f64 / 20.;
    let samples = Vec::from(samples);
    let ram = memory();
    let cpu = cpu_model();
    let mid = if samples.is_empty() {
        0.
    } else {
        median(&samples)
    };
    let slowest = samples.iter().copied().fold(0., f64::max);
    if json {
        let report = json!({
            "written":writes>0,"writes":writes,"saveMs":save_ms,"saveInterval":interval,"elapsedTicks":cursor,
            "coverage":coverage, "loadMs":load_ms, "samplesMs":samples, "batches":batches,
            "first":factory.summary(), "rounds":rounds, "ticks":TICKS, "live":true,
            "medianMs":mid, "maxMs":slowest, "overruns":overruns, "cpu":cpu,
            "workingSetBytes":ram.map(|r| r.0), "peakWorkingSetBytes":ram.map(|r| r.1)
        });
        println!("{report}");
    } else {
        let version = coverage["gameVersion"].as_str().unwrap_or("未知");
        let memory = match ram {
            Some((current, peak)) => format!(
                "内存 {:.1} MiB / 峰值 {:.1} MiB",
                current as f64 / 1048576.0,
                peak as f64 / 1048576.0
            ),
            None => "内存不可用".to_owned(),
        };
        let warning = if completed == 0 {
            "（无完工，不代表生产负载）"
        } else {
            ""
        };
        if read_only {
            println!("只读结束，未写入文件。");
        } else if writes == 0 {
            println!("尚未推进，未写入文件。");
        } else {
            println!("已停止，累计回写 {writes} 次。可将该 JSON 导入游戏核对生产结果。");
        }
        println!("\n负载仅统计工厂推进，不含读档和保存。CPU 型号可自行删去。");
        println!("—— 群反馈：只需复制下面五行，无需发送存档 ——");
        println!("{TITLE} | 核心 {version} | {cpu}");
        println!("{scope}");
        println!("实时 {seconds:.2} 秒 | {completed} 批{warning} | 加载 {load_s:.2} 秒");
        println!(
            "最近 {} 轮中位 {mid:.3} ms | 最慢 {slowest:.3} ms | 超时 {overruns}/{rounds} 轮",
            samples.len()
        );
        println!("预算占用中位 {:.4}% | {memory}", mid / 40.0);
    }
    Ok(())
}

pub fn main() -> ExitCode {
    let args: Vec<_> = env::args_os().skip(1).collect();
    let has = |flag: &str| args.iter().take_while(|s| *s != "--").any(|s| s == flag);
    if has("--licenses") {
        print!("{}", include_str!("../target/t2-licenses.txt"));
        return ExitCode::SUCCESS;
    }
    if has("--help") || has("-h") {
        println!("{TITLE}\n{USAGE}");
        println!("将单个存档拖到程序上，或双击后拖入窗口并回车。默认每 60 秒覆盖原 JSON，不备份，--read-only 不保存，最大 32 MiB。");
        println!("固定实时运行，Ctrl+C 保存并停止。--save-interval 1到86400秒，--rounds 可限制运行轮数，每轮4秒。");
        println!("--json 仅输出一个 JSON 对象。--licenses 显示第三方许可。");
        return ExitCode::SUCCESS;
    }
    let json = has("--json");
    let interactive = !json && io::stdin().is_terminal() && io::stdout().is_terminal();
    let result = parse(args.into_iter())
        .map_err(String::from)
        .and_then(|o| run(o, interactive));
    if let Err(msg) = &result {
        if json {
            println!("{}", json!({"error": msg}));
        } else {
            eprintln!("未完成：{msg}");
        }
    }
    if interactive && !STOP.load(Ordering::Relaxed) {
        println!("按回车退出。");
        let _ = io::stdin().read_line(&mut String::new());
    }
    if result.is_ok() {
        ExitCode::SUCCESS
    } else {
        ExitCode::FAILURE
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
