#![cfg(feature = "player")]
// These tests use only new games in isolated temporary directories. Do not
// depend on a source checkout, existing user profile or an interactive console.
use serde_json::{json, Value};
use std::{
    fs,
    io::Write,
    path::PathBuf,
    process::{Command, Stdio},
    sync::atomic::{AtomicUsize, Ordering},
    thread,
    time::{Duration, Instant},
};

struct File(PathBuf);
impl File {
    fn new() -> Self {
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        let dir = std::env::temp_dir().join(format!(
            "gtidle-unified-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir(&dir).unwrap();
        Self(dir.join("合成档.json"))
    }
    fn command(&self) -> Command {
        let mut cmd = Command::new(env!("CARGO_BIN_EXE_gtidle-test"));
        cmd.arg(&self.0)
            .current_dir(self.0.parent().unwrap())
            .stdin(Stdio::null());
        cmd
    }
    fn run(&self, ok: bool, args: &[&str]) -> String {
        let output = self.command().args(args).output().unwrap();
        let result = format!(
            "{}{}",
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        );
        assert_eq!(output.status.success(), ok, "{result}");
        result
    }
    fn create(&self) -> Value {
        self.run(true, &["--new", "--seed", "18", "-c", "status"]);
        let mut s = self.read();
        s["timeBottle"]["seenAt"] = json!(4102444800000u64);
        s["environment"]["remaining"] = json!(0.4);
        s["environment"]["windRemaining"] = json!(0.4);
        self.write(&s);
        s
    }
    fn read(&self) -> Value {
        serde_json::from_slice(&fs::read(&self.0).unwrap()).unwrap()
    }
    fn write(&self, s: &Value) {
        fs::write(&self.0, serde_json::to_vec(s).unwrap()).unwrap();
    }
}
impl Drop for File {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
        let _ = fs::remove_dir(self.0.parent().unwrap());
    }
}

#[test]
fn identical_world_in_headless_and_scheduled_terminal_with_queries() {
    let file = File::new();
    let alias = File::new();
    let mut start = file.create();
    start["nativeFactoryTickRemainder"] = json!(0.5);
    file.write(&start);
    alias.write(&start);
    let child = alias
        .command()
        .args([
            "--seed",
            "27",
            "-c",
            "@after 0.025\nstatus\n@after 0.975\nspeed\n@after 3\nstatus",
        ])
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let out = file.run(
        true,
        &["--no-repl", "--save-interval=1", "--rounds=1", "--json"],
    );
    let r: Value = serde_json::from_str(&out).unwrap();
    assert_eq!(r["elapsedTicks"], 80);
    assert_eq!(r["noRepl"], true);
    assert_eq!(r["writes"], 4);
    for field in [
        "factoryMs",
        "simulationMs",
        "saveMs",
        "lagTicks",
        "simulationLoad",
        "factoryLoad",
        "snapshotMs",
    ] {
        assert!(r[field].is_number(), "{field}")
    }
    assert!(r["simulationMs"].as_f64().unwrap() >= r["factoryMs"].as_f64().unwrap());
    let result = child.wait_with_output().unwrap();
    assert!(result.status.success());
    assert!(!String::from_utf8_lossy(&result.stdout).contains("gtos>"));
    let mut a = file.read();
    let b = alias.read();
    assert_eq!(a["nativeFactoryTickRemainder"], 0.5);
    assert_ne!(a["nativeActionRng"], start["nativeActionRng"]);
    assert_eq!(
        a["environment"]["elapsed"].as_f64().unwrap()
            - start["environment"]["elapsed"].as_f64().unwrap(),
        4.
    );
    a["last"] = b["last"].clone();
    assert_eq!(a, b);
}

#[test]
fn idle_stdin_autosave_matches_eighty_headless_ticks_with_paid_work() {
    let idle = File::new();
    let headless = File::new();
    let mut initial = idle.create();
    initial["mode"] = json!("sandbox");
    idle.write(&initial);
    idle.run(true, &["-c", "give furnace\ndeploy furnace"]);
    let mut start = idle.read();
    start["uid"] = json!(3);
    start["jobs"] = json!([{"id":"j2","recipe":"smoothStone","machines":["d1"],"n":1,
        "completed":0,"batchVersion":1,"machineOutput":true,"outputs":{"smoothStone":1},
        "remaining":2.5,"batchOutputs":[{"smoothStone":1}]}]);
    idle.write(&start);
    headless.write(&start);

    // Keep stdin open without submitting a command. Capture the periodic
    // snapshot before EOF so scheduler jitter on exit is irrelevant.
    let mut terminal = idle
        .command()
        .arg("--save-interval=4")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let perf = headless
        .command()
        .args(["--no-repl", "--rounds", "1", "--json"])
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let deadline = Instant::now() + Duration::from_secs(12);
    let mut actual = loop {
        let s = idle.read();
        if s["environment"]["elapsed"] != start["environment"]["elapsed"] {
            break s;
        }
        assert!(Instant::now() < deadline && terminal.try_wait().unwrap().is_none());
        thread::sleep(Duration::from_millis(40));
    };
    drop(terminal.stdin.take());
    assert!(terminal.wait().unwrap().success());
    assert!(perf.wait_with_output().unwrap().status.success());
    let expected = headless.read();
    assert_eq!(actual["devices"][0]["itemBuffer"]["out"]["smoothStone"], 1);
    assert_eq!(actual["jobs"], json!([]));
    actual["last"] = expected["last"].clone();
    assert_eq!(actual, expected);
}

#[test]
fn input_half_line_does_not_stop_ticks_or_autosaves_and_eof_flushes() {
    let file = File::new();
    let s = file.create();
    let mut child = file
        .command()
        .arg("--save-interval=1")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut input = child.stdin.take().unwrap();
    input.write_all(b"sta").unwrap();
    let deadline = Instant::now() + Duration::from_secs(10);
    let start = s["environment"]["elapsed"].as_f64().unwrap();
    while file.read()["environment"]["elapsed"].as_f64().unwrap() == start {
        assert!(Instant::now() < deadline && child.try_wait().unwrap().is_none());
        thread::sleep(Duration::from_millis(60));
    }
    thread::sleep(Duration::from_millis(210));
    input.write_all(b"tus\n").unwrap();
    drop(input);
    let out = child.wait_with_output().unwrap();
    assert!(out.status.success());
    assert!(String::from_utf8_lossy(&out.stdout).contains("官方进度"));
    assert!(file.read()["environment"]["elapsed"].as_f64().unwrap() - start >= 1.15);
}

#[test]
fn script_deadlines_fail_closed_and_keep_elapsed_production() {
    let file = File::new();
    let mut s = file.create();
    s["mode"] = json!("sandbox");
    file.write(&s);
    file.run(
        true,
        &[
            "-c",
            "give furnace\ndeploy furnace\n@until order-complete d1 1",
        ],
    );
    // A synthetic prepaid order with one tenth of a second remaining.
    let mut s = file.read();
    s["uid"] = json!(3);
    s["jobs"] = json!([{"id":"j2","recipe":"smoothStone","machines":["d1"],"n":1,"completed":0,
        "batchVersion":1,"machineOutput":true,"outputs":{"smoothStone":1},
        "remaining":0.1,"batchOutputs":[{"smoothStone":1}]}]);
    file.write(&s);
    let error = file.run(
        false,
        &[
            "-c",
            "disable d1\n@until order-complete d1 0.15s\nenable d1",
        ],
    );
    assert!(error.contains("超时"), "{error}");
    let stopped = file.read();
    assert_eq!(stopped["devices"][0]["paused"], true);
    assert_eq!(stopped["jobs"], s["jobs"]);
    let error = file.run(
        false,
        &["-c", "enable d1\n@until order-complete d1 2\nnot-a-command"],
    );
    assert!(error.contains("not-a-command"), "{error}");
    let done = file.read();
    assert_eq!(done["devices"][0]["itemBuffer"]["out"]["smoothStone"], 1);
    assert_eq!(done["jobs"], json!([]));
    assert_eq!(
        done["environment"]["elapsed"].as_f64().unwrap()
            - s["environment"]["elapsed"].as_f64().unwrap(),
        0.25
    );
}

#[test]
fn aliases_flags_offline_migration_and_query_only() {
    let file = File::new();
    let mut s = file.create();
    for k in ["nativeStarter", "nativeClockVersion", "nativeActionRng"] {
        s.as_object_mut().unwrap().remove(k);
    }
    s["nativeRecipeRng"] = json!(18);
    s["timeBottle"]["seenAt"] = json!(1000);
    s["timeBottle"]["seconds"] = json!(0.025);
    file.write(&s);
    let raw = fs::read(&file.0).unwrap();
    file.run(true, &["-c", "status"]);
    file.run(true, &["--read-only", "-c", "@after 0.05\nstatus"]);
    for args in [
        &["--read-only", "-c", "speed on"][..],
        &["--read-only", "--new"],
        &["--rounds", "1", "-c", "status"],
        &["--no-repl", "-c", "status"],
    ] {
        file.run(false, args);
    }
    assert_eq!(fs::read(&file.0).unwrap(), raw);
    let log = file.run(true, &["--seed", "18", "-c", "speed on\n@after 0.025"]);
    assert!(log.contains("旧工厂档"), "{log}");
    let next = file.read();
    assert_eq!(
        next["timeBottle"]["totalOffline"],
        s["timeBottle"]["totalOffline"]
    );
    assert_eq!(next["timeBottle"]["seconds"], 0.);
    assert_eq!(next["nativeClockVersion"], 1);
    assert_eq!(next["nativeFactoryTickRemainder"], 0.);
    assert_eq!(
        next["environment"]["elapsed"].as_f64().unwrap()
            - s["environment"]["elapsed"].as_f64().unwrap(),
        0.05
    );
    assert_eq!(next["timeBottle"]["seenAt"], next["last"]);
    assert!(!file.run(true, &["-c", "status"]).contains("旧工厂档"));
}

#[cfg(all(feature = "gtos-dev", debug_assertions))]
#[test]
fn login_grants_only_unsimulated_seconds_and_never_replays_them() {
    let f = File::new();
    f.run(true, &["--new", "--now-ms", "100000", "-c", "status"]);
    let a = f.read();
    f.run(
        true,
        &["--now-ms", "110000", "-c", "wait 0.025\nwait 0.025"],
    );
    let b = f.read();
    assert_eq!(
        b["environment"]["elapsed"].as_f64().unwrap()
            - a["environment"]["elapsed"].as_f64().unwrap(),
        0.05
    );
    assert_eq!(
        b["timeBottle"]["totalOffline"].as_f64().unwrap()
            - a["timeBottle"]["totalOffline"].as_f64().unwrap(),
        10.
    );
    f.run(true, &["--now-ms", "110000", "-c", "clock tick"]);
    assert_eq!(f.read()["timeBottle"], b["timeBottle"]);
}

#[test]
fn save_and_autosave_commands_and_no_gtos_alias() {
    let file = File::new();
    file.create();
    let help = file.run(true, &["--help"]);
    assert!(help.contains("save"), "{help}");
    assert!(help.contains("autosave [秒|off]"), "{help}");
    let log = file.run(
        true,
        &[
            "-c",
            "autosave\nsave\nautosave 5\nautosave\nautosave off\nautosave",
        ],
    );
    assert!(log.contains("自动保存每 60 秒"), "{log}");
    assert!(
        log.contains("已保存") || log.contains("当前进度已在磁盘"),
        "{log}"
    );
    assert!(log.contains("自动保存已设为每 5 秒"), "{log}");
    assert!(log.contains("自动保存已关闭"), "{log}");
    let readonly = file.run(true, &["--read-only", "-c", "autosave"]);
    assert!(readonly.contains("只读会话：自动保存关闭"), "{readonly}");
    assert!(file
        .run(false, &["--read-only", "-c", "save"])
        .contains("只读会话不能保存"));
    assert!(file
        .run(false, &["--read-only", "-c", "autosave 5"])
        .contains("只读会话不能修改自动保存"));
    let alias = Command::new(env!("CARGO_BIN_EXE_gtidle-test"))
        .args([
            "gtos",
            file.0.to_str().unwrap(),
            "--read-only",
            "-c",
            "status",
        ])
        .current_dir(file.0.parent().unwrap())
        .stdin(Stdio::null())
        .output()
        .unwrap();
    assert!(
        !alias.status.success(),
        "gtos alias must be removed: {}",
        String::from_utf8_lossy(&alias.stdout)
    );
}

#[test]
fn two_half_ticks_survive_a_clean_exit_and_reload() {
    let file = File::new();
    let start = file.create();
    file.run(true, &["-c", "@after 0.025"]);
    let half = file.read();
    assert_eq!(half["nativeFactoryTickRemainder"], 0.5);
    assert_eq!(half["environment"], start["environment"]);
    file.run(true, &["-c", "@after 0.025"]);
    let full = file.read();
    assert_eq!(full["nativeFactoryTickRemainder"], 0.);
    assert_eq!(
        full["environment"]["elapsed"].as_f64().unwrap()
            - start["environment"]["elapsed"].as_f64().unwrap(),
        0.05
    );
}

#[test]
fn reject_unpayable_jobs_before_queries_or_simulation() {
    let file = File::new();
    let mut s = file.create();
    s["mode"] = json!("sandbox");
    file.write(&s);
    file.run(true, &["-c", "give furnace\ndeploy furnace"]);
    let mut s = file.read();
    s["uid"] = json!(3);
    s["jobs"] = json!([{"id":"j2","recipe":"smoothStone","machines":["d1"],"n":1,"completed":0,
        "batchVersion":1,"machineOutput":true,"outputs":{"smoothStone":1},
        "remaining":0.1,"batchOutputs":[{"smoothStone":2}]}]);
    file.write(&s);
    let raw = fs::read(&file.0).unwrap();
    for args in [
        &["-c", "status"][..],
        &["--no-repl", "--rounds=1"],
        &["--read-only", "--rounds=1", "--json"],
    ] {
        assert!(file.run(false, args).contains("预付批次"));
        assert_eq!(fs::read(&file.0).unwrap(), raw);
    }
}

#[test]
fn failed_scheduled_command_preserves_earlier_commits_and_production() {
    let file = File::new();
    let start = file.create();
    let script = file.0.with_extension("gtos");
    fs::write(&script,"# first change is durable\ncollect forest log 2\n@after 0.1\ncraft furnace\ncollect forest log 1\n").unwrap();
    let message = file.run(false, &["--script", script.to_str().unwrap()]);
    fs::remove_file(script).unwrap();
    assert!(message.contains("第 4 行"));
    let after = file.read();
    assert_eq!(after["inventory"]["log"], 2);
    assert_eq!(
        after["environment"]["elapsed"].as_f64().unwrap()
            - start["environment"]["elapsed"].as_f64().unwrap(),
        0.1
    );
    assert!(after["devices"].as_array().unwrap().is_empty());
}

#[test]
fn no_repl_does_not_read_stdin_and_reports_zero_writes_in_read_only() {
    let file = File::new();
    file.create();
    let raw = fs::read(&file.0).unwrap();
    let mut child = file
        .command()
        .args([
            "--no-repl",
            "--json",
            "--read-only",
            "--rounds",
            "1",
            "--save-interval",
            "1",
        ])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    child.stdin.as_mut().unwrap().write_all(b"quit\n").unwrap();
    let output = child.wait_with_output().unwrap();
    assert!(output.status.success());
    let r: Value = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(r["elapsedTicks"], 80);
    assert_eq!(r["writes"], 0);
    assert_eq!(r["written"], false);
    assert_eq!(r["commandMs"], 0.);
    assert_eq!(r["load"], r["simulationLoad"]);
    assert_eq!(fs::read(&file.0).unwrap(), raw);
}

#[test]
fn version_identifies_cli_data_and_source_without_a_save() {
    for flag in ["-V", "--version"] {
        let out = Command::new(env!("CARGO_BIN_EXE_gtidle-test"))
            .arg(flag)
            .output()
            .unwrap();
        assert!(out.status.success() && out.stderr.is_empty());
        let line = String::from_utf8(out.stdout).unwrap();
        if cfg!(feature = "legacy-player") {
            assert!(line.contains("GTIdle 0.13.12 · CLI T3.0"));
        } else {
            assert!(line.contains("GTIdle 1.0.0-pre2 · CLI T3.1"));
            assert!(line.contains("15e0b3d7d45d2dad5388ef8029355dd7e7bfbce75098e9ff60f80cc94f319f3a"));
        }
        assert!(line
            .trim()
            .ends_with(option_env!("GTIDLE_BUILD_SHA").unwrap_or("dev/unknown")));
    }
}

#[test]
fn immediate_save_persists_migration_without_ticking_or_granting_unknown_time() {
    let f = File::new();
    let mut s = f.create();
    for k in ["nativeStarter", "nativeClockVersion", "nativeActionRng"] {
        s.as_object_mut().unwrap().remove(k);
    }
    s["nativeRecipeRng"] = json!(18);
    s["timeBottle"]["seenAt"] = json!(1000);
    s["timeBottle"]["seconds"] = json!(0.025);
    s["preserved"] = json!({"extra": true});
    f.write(&s);
    let log = f.run(true, &["-c", "save"]);
    assert!(log.contains("旧工厂档") && log.contains("已保存"), "{log}");
    let migrated = f.read();
    assert_eq!(migrated["nativeClockVersion"], 1);
    assert_eq!(migrated["timeBottle"]["seenAt"], migrated["last"]);
    assert_eq!(migrated["timeBottle"]["seconds"], 0.025);
    assert_eq!(
        migrated["timeBottle"]["totalOffline"],
        s["timeBottle"]["totalOffline"]
    );
    assert_eq!(
        migrated["environment"]["elapsed"],
        s["environment"]["elapsed"]
    );
    assert_eq!(migrated["preserved"], s["preserved"]);
    assert!(!f.run(true, &["-c", "status"]).contains("旧工厂档"));
    assert_eq!(f.read(), migrated);
    f.run(false, &["--new", "-c", "save"]);
    assert_eq!(f.read(), migrated);
}

#[cfg(all(feature = "gtos-dev", debug_assertions))]
#[test]
fn immediate_save_records_one_login_even_when_autosave_was_reconfigured() {
    let f = File::new();
    let new = f.run(true, &["--new", "--now-ms", "100000", "-c", "save"]);
    assert!(new.contains("当前进度已在磁盘"), "{new}");
    let a = f.read();
    let log = f.run(
        true,
        &[
            "--now-ms",
            "110000",
            "-c",
            "autosave off\nautosave 3\nsave\nsave",
        ],
    );
    assert!(
        log.contains("已保存") && log.contains("当前进度已在磁盘"),
        "{log}"
    );
    let b = f.read();
    assert_eq!(b["timeBottle"]["seenAt"], 110000);
    assert_eq!(
        b["timeBottle"]["totalOffline"].as_f64().unwrap()
            - a["timeBottle"]["totalOffline"].as_f64().unwrap(),
        10.
    );
    assert_eq!(b["environment"]["elapsed"], a["environment"]["elapsed"]);
    f.run(true, &["--now-ms", "110000", "-c", "save"]);
    assert_eq!(f.read(), b);
    f.run(true, &["--now-ms", "110000", "-c", "wait 0.05\nsave"]);
    let c = f.read();
    assert_eq!(
        c["timeBottle"]["totalOffline"],
        b["timeBottle"]["totalOffline"]
    );
    assert_eq!(
        c["environment"]["elapsed"].as_f64().unwrap()
            - b["environment"]["elapsed"].as_f64().unwrap(),
        0.05
    );
}
