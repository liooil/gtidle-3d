#![cfg(feature = "player")]
use serde_json::{json, Value};
use std::{
    fs,
    io::{BufRead, BufReader, Write},
    path::PathBuf,
    process::{Command, Stdio},
    sync::atomic::{AtomicU32, Ordering},
};

struct Save(PathBuf);
impl Save {
    fn new() -> Self {
        static NEXT: AtomicU32 = AtomicU32::new(0);
        let dir = std::env::temp_dir().join(format!(
            "gtos-test-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir(&dir).unwrap();
        Self(dir.join("普通 存档.json"))
    }
    fn cli(&self) -> Command {
        let mut c = Command::new(env!("CARGO_BIN_EXE_gtidle-test"));
        c.current_dir(self.0.parent().unwrap())
            .env("PATH", "")
            .arg(&self.0)
            .args(["--seed", "18"]);
        c
    }
    fn run(&self, ok: bool, args: &[&str]) -> String {
        let out = self.cli().args(args).stdin(Stdio::null()).output().unwrap();
        let result = format!(
            "{}{}",
            String::from_utf8_lossy(&out.stdout),
            String::from_utf8_lossy(&out.stderr)
        );
        assert_eq!(out.status.success(), ok, "{result}");
        result
    }
    fn bytes(&self) -> Vec<u8> {
        fs::read(&self.0).unwrap()
    }
    fn read(&self) -> Value {
        serde_json::from_slice(&self.bytes()).unwrap()
    }
}
impl Drop for Save {
    fn drop(&mut self) {
        let _ = fs::remove_file(self.0.with_extension("gtos"));
        let _ = fs::remove_file(&self.0);
        let _ = fs::remove_dir(self.0.parent().unwrap());
    }
}
// Each fixture belongs to one feature test. A batch is a separate process
// so reload boundaries, optional offline income and script parsing are tested.
#[cfg(all(feature = "gtos-dev", debug_assertions))]
struct Batch<'a> {
    name: &'a str,
    offline: u64,
    commands: &'a str,
}

#[cfg(all(feature = "gtos-dev", debug_assertions))]
fn batches(input: &str) -> impl Iterator<Item = Batch<'_>> {
    input
        .strip_prefix("# batch ")
        .unwrap()
        .split("\n# batch ")
        .map(|block| {
            let (header, commands) = block.split_once('\n').unwrap();
            let (seconds, name) = header.trim_end().split_once(' ').unwrap();
            assert!(!commands.trim().is_empty(), "{name}");
            Batch {
                name,
                offline: seconds.parse().unwrap(),
                commands,
            }
        })
}

#[cfg(all(feature = "gtos-dev", debug_assertions))]
impl Save {
    fn run_batch(&self, at: u64, batch: &Batch<'_>) -> String {
        let path = self.0.with_extension("gtos");
        fs::write(&path, batch.commands).unwrap();
        self.run(
            true,
            &[
                "--now-ms",
                &at.to_string(),
                "--script",
                path.to_str().unwrap(),
            ],
        )
    }
}

const DEV: bool = cfg!(all(feature = "gtos-dev", debug_assertions));
// Published pre-unification snapshots counted automatic boiling only in
// the final advance() and accumulated f64 countdown drift. Compare all fields,
// translating only those representations. The modern split test below also
// compares full state exactly, including both countdowns and lifetime counters.
fn compare_archive(label: &str, state: &Value, old: &Value, last_start: &Value, fields: &[&str]) {
    let mut expected = old.clone();
    // The old runner consumed every weather roll before every standalone
    // blast roll. Pin the new interleaved stream from the first brick blast.
    let weather = match label {
        "04-steel" => Some((17., 18., 16., "clear")),
        "04-mold-metal" => Some((132., 0., 17., "clear")),
        "04-molds" => Some((63., 0., 11., "clear")),
        "04-insulation" => Some((50., 0., 14., "clear")),
        _ => None,
    };
    if let Some((remaining, direction, wind, sky)) = weather {
        let e = &mut expected["environment"];
        e["remaining"] = json!(remaining);
        e["windDirection"] = json!(direction);
        e["wind"] = json!(wind);
        e["weather"] = json!(sky);
    }
    if label == "aluminium" {
        // The persistent 20 Hz plan no longer rounds paid partial EU at
        // each chunk. Pin its exact carry as well as the old physical amount.
        let carry = state["devices"][14]["fluidEnergy"]["eu"].as_f64().unwrap();
        let old_carry = old["devices"][14]["fluidEnergy"]["eu"].as_f64().unwrap();
        assert!((carry - old_carry).abs() < 1e-8);
        expected["devices"][14]["fluidEnergy"]["eu"] = json!(0.14285814722434864);
        // Even an idle device now exports an explicit zero generation rate.
        expected["devices"][18]["generatedRate"] = json!(0);
    }
    for key in ["windRemaining", "remaining"] {
        let a = state["environment"][key].as_f64().unwrap();
        let b = expected["environment"][key].as_f64().unwrap();
        assert!((a - b).abs() < 1e-6, "{label} {key} {a} vs {b}");
        expected["environment"][key] = json!(a);
    }
    for d in expected["devices"].as_array_mut().unwrap() {
        if d["order"]["recipe"] == "boil" && d["order"]["automatic"] == true {
            let previous = last_start["devices"]
                .as_array()
                .unwrap()
                .iter()
                .find(|m| m["id"] == d["id"] && m["order"]["recipe"] == "boil")
                .and_then(|m| m["order"]["done"].as_u64())
                .unwrap_or(0);
            d["order"]["done"] = json!(previous + d["order"]["done"].as_u64().unwrap());
        }
    }
    for &k in fields {
        assert_eq!(state[k], expected[k], "{label} {k}");
    }
}
#[test]
fn turbines_match_four_original_ticks_and_preserve_paid_fractions() {
    let f = Save::new();
    let progress = f.run(true, &["--new", "-c", "progress"]);
    assert!(
        progress.contains("官方进度 0/51")
            && progress.contains("主线 0/34")
            && progress.contains("全节点 0/64")
    );
    assert_eq!(progress.lines().count(), 65);
    f.balance(0.2, true);
    f.run(true,&["-c","give turbine\ndeploy turbine\ngive mvSteamTurbine\ndeploy mvSteamTurbine\ngive hvSteamTurbine\ndeploy hvSteamTurbine"]);
    let mut s = f.read();
    for d in s["devices"].as_array_mut().unwrap() {
        d["buffer"]["steam"] = json!(16000);
    }
    fs::write(&f.0, serde_json::to_vec(&s).unwrap()).unwrap();
    f.run(true, &["-c", "speed on"]);
    let result = f.read();
    for (d, (eu, used, carry)) in result["devices"].as_array().unwrap().iter().zip([
        (128., 299, 1. / 7.),
        (512., 1366, 0.25),
        (2048., 6144, 0.),
    ]) {
        assert_eq!(d["energy"], eu);
        assert_eq!(d["buffer"]["steam"], 16000 - used);
        assert!((d["fluidEnergy"]["eu"].as_f64().unwrap() - carry).abs() < 1e-8);
    }
}
#[cfg(all(feature = "gtos-dev", debug_assertions))]
#[test]
fn prepaid_furnace_reloads_pauses_and_delivers_once() {
    let f = Save::new();
    f.run(true, &["--new", "-c", "status"]);
    f.balance(2000., false);
    let log=f.run(true,&["-c","collect forest log 2\ncollect cave stone 15\ncollect cave coal 2\ncollect river gravel 15\ncraft flint 5\ncraft bench\ndeploy bench\ncraft furnace\ndeploy furnace name='我的 熔炉'\ncraft smoothStone 9\nwait 10\ndisable '我的 熔炉'\nwait 35\njobs"]);
    assert!(log.contains("80.0"), "{log}");
    let s = f.read(); // The unified factory exports only positive stacks, including for a lone furnace.
    assert_eq!(s["inventory"].get("coal"), None);
    assert_eq!(s["jobs"][0]["completed"], 1);
    assert_eq!(s["devices"][1]["itemBuffer"]["out"]["smoothStone"], 1);
    let log = f.run(
        true,
        &[
            "-c",
            "enable d2\nwait 80\ntake furnace smoothStone 9\nprogress",
        ],
    );
    assert!(log.contains("主线 2/34"));
    let s = f.read();
    assert_eq!(s["inventory"]["smoothStone"], 9);
    assert_eq!(s["jobs"], json!([]));
    f.run(false, &["-c", "take furnace smoothStone 1"]);
}
#[test]
fn rollback_read_only_and_creation_collision() {
    let f = Save::new();
    f.run(true, &["--new", "-c", "collect forest log 2"]);
    let bytes = f.bytes();
    for args in [
        &["--new"][..],
        &["--read-only", "-c", "wait 1"],
        &["-c", "collect cave ironOre 1"],
        &["-c", "collect forest log 2400"],
        &["-c", "give diamond 1"],
        &["-c", "speed 10"],
    ] {
        f.run(false, args);
        assert_eq!(f.bytes(), bytes);
    }
    let result = f.run(
        true,
        &["--read-only", "-c", "inventory log\npools forest\nstatus"],
    );
    assert!(result.contains("原木 ×2"));
    assert_eq!(f.bytes(), bytes);
    f.run(
        false,
        &[
            "-c",
            "collect forest log 1\ncraft furnace\ncollect forest log 1",
        ],
    );
    assert_eq!(f.read()["inventory"]["log"], 3);
}
#[test]
fn live_external_edit_is_not_overwritten() {
    let f = Save::new();
    f.run(true, &["--new"]);
    let mut child = f
        .cli()
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    let mut input = child.stdin.take().unwrap();
    writeln!(input, "status").unwrap();
    // Keep the pipe open while the child finishes both lines of status.
    // Closing it after line one can cause a broken-pipe exit before the edit check.
    let mut stdout = BufReader::new(child.stdout.take().unwrap());
    let mut line = String::new();
    assert!(stdout.read_line(&mut line).unwrap() > 0 && line.contains("0.13.12"));
    line.clear();
    assert!(stdout.read_line(&mut line).unwrap() > 0 && line.contains("官方进度"));
    let mut changed = f.bytes();
    changed.push(b' ');
    fs::write(&f.0, &changed).unwrap();
    writeln!(input, "collect forest log 2").unwrap();
    drop(input);
    let out = child.wait_with_output().unwrap();
    assert!(!out.status.success());
    let message = String::from_utf8_lossy(&out.stderr);
    assert!(message.contains("存档已被其他程序修改"), "{message}");
    assert_eq!(f.bytes(), changed);
}
#[test]
fn bottle_charges_only_extra_time_and_preserves_unknown_fields() {
    let f = Save::new();
    f.run(true, &["--new"]);
    let mut s = f.read();
    s["foreign"] = json!({"test":[1,2,3]});
    s["timeBottle"]["seconds"] = json!(123.75);
    s["timeBottle"]["seenAt"] = json!(4102444800000u64);
    fs::write(&f.0, serde_json::to_vec(&s).unwrap()).unwrap();
    f.run(true, &["-c", "speed off"]);
    assert_eq!(f.read()["timeBottle"]["seconds"], 123.75);
    f.run(true, &["-c", "加速 开启"]);
    let saved = f.read();
    assert_eq!(saved["environment"]["elapsed"], 123.75);
    assert_eq!(saved["timeBottle"]["seconds"], 0.0);
    assert_eq!(saved["timeBottle"]["rate"], 1);
    assert_eq!(saved["foreign"], s["foreign"]);
    f.run(false, &["-c", "speed on"]);
}

impl Save {
    fn balance(&self, seconds: f64, sandbox: bool) {
        let mut s = self.read();
        s["timeBottle"]["seconds"] = json!(seconds);
        s["timeBottle"]["seenAt"] = json!(4102444800000u64);
        s["nativeStarter"] = json!(0);
        if sandbox {
            s["mode"] = json!("sandbox");
        }
        fs::write(&self.0, serde_json::to_vec(&s).unwrap()).unwrap();
    }
    fn remaining(&self) -> f64 {
        self.read()["timeBottle"]["seconds"].as_f64().unwrap()
    }
}
#[test]
fn development_switch_and_elapsed_paths() {
    let f = Save::new();
    let help = f.run(true, &["--new", "-c", "help"]);
    assert_eq!(help.contains("wait"), DEV);
    assert_eq!(help.contains("clock tick"), DEV);
    for cmd in ["wait 1", "/WAIT 1", "clock tick", "/ClOcK tick"] {
        f.run(DEV, &["-c", cmd]);
    }
    for cmd in [
        "tick 60",
        "/skip 10",
        "clock normal",
        "/time add 20",
        "speed 10",
        "/speed 999",
        "run NaN",
        "run -1",
    ] {
        f.run(false, &["-c", cmd]);
    }
    f.run(DEV, &["--now-ms", "1800000000000", "-c", "status"]);
    if DEV {
        return;
    }
    f.balance(0., true);
    f.run(true,&["-c","give bench\ndeploy bench\ngive furnace\ndeploy furnace\ngive coal\nsmelt smoothStone\ngive smelter\ndeploy smelter\ngive copper\ngive redstone 4\nprocess smelter redAlloy\nbuild smeltery\ngive faucet\ncasting smeltery install faucet\ngive copper\ncasting smeltery put heat 0=copper"]);
    let s = f.read();
    assert_eq!(s["environment"]["elapsed"], 0);
    assert_eq!(s["jobs"][0]["remaining"], 10.0);
    assert_eq!(s["devices"][2]["order"]["remaining"], 1);
    assert_eq!(s["devices"][3]["casting"]["heat"][0]["progress"], 0);
    for rejected in ["run 1", "pause", "pause d1", "resume d1", "暂停 d1"] {
        f.run(false, &["-c", rejected]);
    }
    let start = std::time::Instant::now();
    f.run(true, &["-c", "@after 0.1"]);
    assert!(start.elapsed().as_secs_f64() >= 0.1);
    assert_eq!(f.read()["environment"]["elapsed"], 0.1);
}
#[test]
fn zero_bottle_can_reach_furnace_but_allowance_is_not_time() {
    let f = Save::new();
    f.run(true,&["--new","-c","collect forest log 2\ncollect cave stone 7\ncollect cave coal 1\ncollect river gravel 15\ncraft flint 5\ncraft bench\ndeploy bench\ncraft furnace\ndeploy furnace\ncraft smoothStone"]);
    let s = f.read();
    assert_eq!(s["environment"]["elapsed"], 0);
    assert_eq!(s["jobs"][0]["coalReserved"], 1);
    assert_eq!(s["timeBottle"]["seconds"], 0);
    assert!(s["nativeStarter"].as_u64().unwrap() < 800);
    f.run(false, &["-c", "gather cave hand 100"]);
}
#[test]
fn gather_presets_reselect_after_wear_and_respect_explicit_tools() {
    let f = Save::new();
    f.run(true, &["--new", "-c", "status"]);
    f.balance(100., true);
    f.run(true, &["-c", "give axe\ngive pick"]);
    let mut s = f.read();
    s["settings"]["gatherTools"] = json!({"axe":"axe","pick":"pick"});
    s["tools"]["axe"] = json!(2);
    s["tinkers"]["tools"][0]["durability"] = json!(2);
    s["pools"]["overworld:forest"] = json!({"item":"log","n":10,"work":0,"hits":0,"next":null});
    fs::write(&f.0, serde_json::to_vec(&s).unwrap()).unwrap();
    let original_pick = s["tools"]["pick"].as_u64().unwrap();
    f.run(true, &["-c", "gather forest hand\ngather forest pick 1"]);
    let after = f.read();
    assert_eq!(after["tools"]["axe"], 2);
    assert_eq!(after["tools"]["pick"], original_pick - 1);
    let old = f.bytes();
    f.run(false, &["-c", "gather forest axe 3"]);
    assert_eq!(f.bytes(), old);
    f.run(false, &["-c", "collect forest log 3 axe"]);
    assert_eq!(f.bytes(), old);
    f.run(true, &["-c", "gather forest 3"]);
    let after = f.read();
    assert_eq!(after["tools"]["axe"], 0);
    assert_eq!(after["tinkers"]["tools"][0]["durability"], 0);
    assert_eq!(after["inventory"]["log"], 2);
    assert_eq!(
        after["pools"]["overworld:forest"]["work"].as_f64(),
        Some(1.)
    );
    assert_eq!(
        after["settings"]["gatherTools"],
        s["settings"]["gatherTools"]
    );
    assert_eq!(f.remaining(), 95.);
}

#[test]
fn gather_reselects_sword_then_axe_within_one_command() {
    let f = Save::new();
    f.run(true, &["--new", "-c", "status"]);
    f.balance(100., true);
    f.run(true, &["-c", "give axe\ngive tconFlintBroadsword"]);
    let mut s = f.read();
    s["settings"]["gatherTools"] = json!({"axe":"axe","sword":"tconFlintBroadsword"});
    s["pools"]["overworld:forest"] = json!({"item":"stick","n":1,"work":0,"hits":0,"next":null});
    fs::write(&f.0, serde_json::to_vec(&s).unwrap()).unwrap();
    f.run(true, &["-c", "gather forest 2"]);
    let after = f.read();
    for tool in ["tconFlintBroadsword", "axe"] {
        assert_eq!(after["tools"][tool], s["tools"][tool].as_u64().unwrap() - 1);
    }
    assert_eq!(after["inventory"]["stick"], 1);
    assert_eq!(after["inventory"]["log"], 1);
    assert_eq!(f.remaining(), 98.);
}

#[test]
fn gather_presets_follow_current_pool_seek_and_required_tool() {
    let f = Save::new();
    f.run(true, &["--new", "-c", "status"]);
    f.balance(100., true);
    f.run(true, &["-c", "give axe\ngive pick\ngive forestry_scoop"]);
    let mut s = f.read();
    s["settings"]["gatherTools"] = json!({"axe":"axe","pick":"pick","sword":"hand"});
    s["pools"]["overworld:forest"] = json!({"item":"stick","n":2,"work":0,"hits":0,"next":null});
    fs::write(&f.0, serde_json::to_vec(&s).unwrap()).unwrap();
    f.run(
        true,
        &[
            "-c",
            "collect forest log 1\ncollect forest log 1 hand\ngather cave",
        ],
    );
    let mut after = f.read();
    assert_eq!(after["inventory"]["log"], 2);
    assert_eq!(
        after["tools"]["axe"],
        s["tools"]["axe"].as_u64().unwrap() - 1
    );
    assert_eq!(
        after["tools"]["pick"],
        s["tools"]["pick"].as_u64().unwrap() - 1
    );
    assert_eq!(f.remaining(), 84.); // search + one axe + three hand clicks + mining
    after["pools"]["overworld:forest"] =
        json!({"item":"forestry_colony","n":2,"work":0,"hits":0,"next":null});
    fs::write(&f.0, serde_json::to_vec(&after).unwrap()).unwrap();
    let old = f.bytes();
    f.run(false, &["-c", "gather forest hand"]);
    assert_eq!(f.bytes(), old);
    f.run(true, &["-c", "gather forest"]);
    assert_eq!(f.read()["tools"]["forestry_scoop"], 255);
}

#[test]
fn linear_click_roll_and_collect_debits_are_atomic() {
    let f = Save::new();
    f.run(true, &["--new", "-c", "status"]);
    f.balance(100., false);
    f.run(true, &["-c", "/GATHER forest 2\ncollect forest log 2"]);
    assert_eq!(f.remaining(), 94.);
    f.run(
        true,
        &["-c", "explore river\ndefault river\ngather river 3"],
    );
    assert_eq!(f.remaining(), 87.);
    let old = f.bytes();
    f.run(false, &["-c", "collect cave stone 2"]);
    assert_eq!(f.bytes(), old);
    f.run(true, &["-c", "gather cave 6"]);
    assert_eq!(f.remaining(), 27.);
    f.balance(1., false);
    let old = f.bytes();
    for cmd in [
        "explore forest",
        "/Explore forest resin",
        "default cave",
        "gather forest 2",
        "collect forest log 2",
    ] {
        f.run(false, &["-c", cmd]);
        assert_eq!(old, f.bytes());
    }
    f.balance(1000., false);
    f.run(true, &["-c", "collect cave coal 1"]);
    let rolls = (1000. - f.remaining() - 80.) / 2.;
    assert!(rolls >= 1. && rolls.fract() == 0.);
    f.balance(2., false);
    f.run(true, &["-c", "explore river"]);
    assert_eq!(f.remaining(), 0.);
    f.run(false, &["-c", "explore river"]);
}
#[test]
fn wither_costs_each_round_and_rolls_back_summon_and_wear() {
    let f = Save::new();
    f.run(true, &["--new", "-c", "status"]);
    f.balance(59., true);
    f.run(
        true,
        &[
            "-c",
            "give soulSand 4\ngive witherSkull 3\ngive tconSteelSword",
        ],
    );
    let mut s = f.read();
    s["mode"] = json!("demo");
    fs::write(&f.0, serde_json::to_vec(&s).unwrap()).unwrap();
    let before = f.bytes();
    let err = f.run(false, &["-c", "wither fight tconSteelSword"]);
    assert!(err.contains("时间之瓶不足"), "{err}");
    assert_eq!(f.bytes(), before);
    f.balance(60., false);
    let out = f.run(true, &["-c", "wither fight tconSteelSword"]);
    assert!(out.contains("victory") && out.contains("回合 5"), "{out}");
    let s = f.read();
    assert_eq!(f.remaining(), 0.);
    assert_eq!(s["timeBottle"]["rate"], 1);
    assert_eq!(s["tools"]["tconSteelSword"], 745);
    assert_eq!(s["stats"]["clicks"], 5);
    assert_eq!(s["inventory"]["witherSkull"], 0);
    assert_eq!(s["inventory"]["soulSand"], 0);
    assert_eq!(s["environment"]["elapsed"], 0);
    assert!(s["inventory"]["netherStar"].is_null());
    f.run(true, &["-c", "wither claim"]);
    f.run(false, &["-c", "wither claim"]);
    assert_eq!(f.read()["inventory"]["netherStar"], 1);
}
#[test]
fn transfer_sealed_bucket_by_id_preserves_fluid_and_enforces_storage() {
    let f = Save::new();
    f.run(true, &["--new", "-c", "status"]);
    f.balance(0., true);
    f.run(true,&["-c","give chest 2\ndeploy chest name=leftBox\ndeploy chest name=rightBox\ngive bucket\ngive water 375"]);
    let initial = f.read();
    let id = initial["containers"][2]["id"].as_str().unwrap();
    let move_one = |src: &str, dst: &str| format!("transfer {id} 1 {src} {dst}");
    f.run(true, &["-c", &move_one("inventory", "leftBox")]);
    let boxed = f.read();
    assert_eq!(
        boxed["containers"][2]["storage"],
        boxed["containers"][0]["id"]
    );
    assert_eq!(
        boxed["containers"][2]["content"],
        json!({"id":"water","n":375})
    );
    let before = f.bytes();
    for line in [
        move_one("inventory", "rightBox"),
        format!("transfer {id} 2 leftBox inventory"),
        move_one("leftBox", "leftBox"),
    ] {
        f.run(false, &["-c", &line]);
        assert_eq!(f.bytes(), before);
    }
    f.run(true, &["-c", &move_one("leftBox", "rightBox")]);
    f.run(true, &["-c", &move_one("rightBox", "inventory")]);
    assert_eq!(f.read()["containers"], initial["containers"]);
    assert_eq!(f.read()["history"], initial["history"]);
    f.run(true, &["-c", "give log 1728\nstash leftBox log"]);
    let full = f.bytes();
    let err = f.run(false, &["-c", &move_one("inventory", "leftBox")]);
    assert!(err.contains("空间不足"), "{err}");
    assert_eq!(f.bytes(), full);
}
#[test]
fn machine_throughput_beats_automated_hand_actions() {
    let f = Save::new();
    f.run(true, &["--new", "-c", "status"]);
    f.balance(50., true);
    f.run(true,&["-c","give bucket\nbucket bucket\nbuild collector\ngive lvMiner\ndeploy lvMiner\ngive miningPipe\nput lvMiner miningPipe 1"]);
    let mut s = f.read();
    s["mode"] = json!("demo");
    s["devices"][1]["energy"] = json!(10000);
    fs::write(&f.0, serde_json::to_vec(&s).unwrap()).unwrap();
    let old = f.bytes();
    f.run(false, &["-c", "collect ocean water 1000"]);
    assert_eq!(old, f.bytes());
    f.run(true, &["-c", "speed on"]);
    let s = f.read();
    assert_eq!(s["devices"][0]["buffer"]["water"], 1000);
    assert_eq!(s["devices"][1]["energy"], 2000.0);
    let total: u64 = s["devices"][1]["itemBuffer"]["out"]
        .as_object()
        .unwrap()
        .values()
        .map(|v| v.as_u64().unwrap())
        .sum();
    assert!(total >= 6);
    assert_eq!(s["devices"][1]["itemBuffer"]["in"]["miningPipe"], 1);
    assert_eq!(f.remaining(), 0.);
    f.balance(60., false);
    f.run(true, &["-c", "gather ocean"]);
    assert_eq!(f.remaining(), 0.);
    f.balance(50., false);
    f.run(true, &["-c", "gather cave 5"]);
    assert_eq!(f.remaining(), 0.);
    assert_eq!(f.read()["pools"]["overworld:cave"]["hits"], 5);
}
#[test]
fn board_commands_and_sandbox_fence() {
    let f = Save::new();
    f.run(true, &["--new", "-c", "status"]);
    for cmd in [
        "give boiler",
        "weather rain",
        "time night",
        "date 1 2 3",
        "wind 25",
        "tp overworld",
    ] {
        f.run(false, &["-c", cmd]);
    }
    f.balance(0., true);
    let log=f.run(true,&["-c","weather rain\ntime night\ndate 1001 3 1\nwind 25\ntp overworld\ngive boiler\ngive smelter\ngive pipe 2\ngive wrench\nstock\nstructures smeltery\ndeploy boiler name=fire\ndeploy smelter\nnode pipe name=hub\nrename hub split\nfind\ndisable fire\nenable fire\nports fire\nconfig fire valve=70 y=50\nmove fire 1400 400\nconnect fire smelter pipe\nlinks\nmaterials pipe\nlocate fire\nfilter fire waterIn\nrecipes smelter redAlloy\norder smelter redAlloy 2"]);
    assert!(log.contains("steamOut") && log.contains("redAlloy"));
    let s = f.read();
    assert_eq!(s["devices"][0]["config"]["hydraulicValve"], 0.7);
    assert_eq!(s["inventory"]["pipe"], 0);
    let id = s["edges"][0]["id"].as_str().unwrap();
    let before = f.bytes();
    f.run(false, &["-c", "connect fire smelter pipe"]);
    assert_eq!(before, f.bytes());
    f.run(true, &["-c", &format!("disconnect {id}")]);
    assert_eq!(f.read()["inventory"]["pipe"], 1);
}
#[cfg(all(feature = "gtos-dev", debug_assertions))]
#[test]
fn mv_production_persists_across_two_unattended_windows() {
    let f = Save::new();
    fs::write(&f.0, include_bytes!("fixtures/gtos/07-wafer.json")).unwrap();
    let input = f.read();
    assert_eq!(input["timeBottle"]["totalOffline"], 1_000_000.0);
    assert!(f.remaining() > 0.);
    assert_eq!(
        input["containers"]
            .as_array()
            .unwrap()
            .iter()
            .map(|c| c["inventory"]["circuitChipULPIC"].as_u64().unwrap_or(0))
            .sum::<u64>(),
        24
    );
    assert!(input["devices"]
        .as_array()
        .unwrap()
        .iter()
        .any(|d| d["type"] == "mvAssembler" && d["deployed"] == true));
    let scripts: Vec<_> = batches(include_str!("fixtures/gtos/mining.txt")).collect();
    let mut start = Value::Null;
    for (i, batch) in scripts.iter().enumerate() {
        if i + 2 == scripts.len() {
            start = f.read();
        }
        let log = f.run_batch(1_798_000_000_000, batch);
        if i + 2 >= scripts.len() {
            assert_eq!(batch.name, "observe");
            assert!(
                log.contains("官方进度 32/51") && log.contains("主线 23/34"),
                "{log}"
            );
        }
    }
    let end = f.read();
    assert_eq!(start["stats"]["clicks"], end["stats"]["clicks"]);
    assert_eq!(start["timeBottle"], end["timeBottle"]);
    assert!(
        (end["environment"]["elapsed"].as_f64().unwrap()
            - start["environment"]["elapsed"].as_f64().unwrap()
            - 1200.)
            .abs()
            < 0.001
    );
    let cycles = |s: &Value| {
        s["devices"]
            .as_array()
            .unwrap()
            .iter()
            .map(|d| d["nativeMined"].as_u64().unwrap_or(0))
            .sum::<u64>()
    };
    let moved = |s: &Value, id: &str| {
        s["edges"]
            .as_array()
            .unwrap()
            .iter()
            .find(|e| e["id"] == id)
            .unwrap()["nativeMoved"]
            .as_u64()
            .unwrap_or(0)
    };
    let delta = |id| moved(&end, id) - moved(&start, id);
    assert!(cycles(&end) - cycles(&start) >= 270);
    assert!(delta("e381") > 0 && delta("e405") > 0 && delta("e395") > 0);
    assert!(delta("e233") >= 12000);
    assert!(delta("e391") >= 30000 && delta("e390") >= 30000);
    assert!(delta("e392") + delta("e408") >= 9000);
    let ore = delta("e396") + delta("e406");
    assert!(ore >= 30);
    // A partially processed ore can cross either end of the measurement window.
    let batches = |s: &Value| {
        s["devices"]
            .as_array()
            .unwrap()
            .iter()
            .find(|d| d["type"] == "lvMacerator")
            .unwrap()["order"]["done"]
            .as_u64()
            .unwrap()
    };
    let complete = batches(&end) - batches(&start);
    assert!(ore.abs_diff(complete) <= 1);
    assert_eq!(2 * complete, delta("e397"));
    let log = f.run(true, &["--read-only", "-c", "flows"]);
    assert!(log.contains("e405") && log.contains("mvMiner"));
}
#[cfg(all(feature = "gtos-dev", debug_assertions))]
#[test]
fn normal_route_reloads_at_each_stage() {
    let f = Save::new();
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let scripts = root.join("examples/normal");
    let release: Value =
        serde_json::from_str(include_str!("../acceptance/release-report.json")).unwrap();
    let prefix: Value =
        serde_json::from_str(include_str!("../acceptance/preflight/prefix-report.json")).unwrap();
    let rows = prefix["entries"].as_array().unwrap();
    assert_eq!(rows.len(), 50);
    let mut now = 1_700_000_000_000_u64;
    let mut offline = 0;
    for (index, row) in rows.iter().enumerate() {
        let name = row["name"].as_str().unwrap();
        let recorded = &release["report"][index];
        assert_eq!(recorded["name"], name);
        let script = name.trim_end_matches("-queued");
        let source = fs::read_to_string(scripts.join(format!("{script}.gtos"))).unwrap();
        // The recorded masonry job spans two process invocations.
        let commands: Vec<_> = source
            .lines()
            .enumerate()
            .filter(|(i, _)| match name {
                "02-masonry-queued" => *i < 13,
                "02-masonry" => *i >= 13,
                _ => true,
            })
            .map(|(_, line)| line.trim())
            .filter(|line| !line.is_empty() && !line.starts_with('#'))
            .map(|line| {
                line.replacen("@after ", "wait ", 1)
                    .replacen("smelt ", "craft ", 1)
            })
            .collect();
        assert_eq!(
            commands.len() as u64,
            recorded["lines"].as_u64().unwrap(),
            "{name}"
        );
        let gap = recorded["offline"].as_u64().unwrap();
        offline += gap;
        now += gap * 1000;
        let stamp = now.to_string();
        let text = commands.join("\n");
        let mut args = vec!["--now-ms", &stamp, "-c", &text];
        if index == 0 {
            args.push("--new");
        }
        f.run(true, &args);
        let raw = f.bytes();
        let state = f.read();
        assert_eq!(
            state["timeBottle"]["totalOffline"].as_f64(),
            Some(offline as f64),
            "{name}"
        );
        assert_eq!(
            state["timeBottle"]["seconds"].as_f64(),
            recorded["remaining"].as_f64(),
            "{name}"
        );
        assert_eq!(
            state["environment"]["elapsed"].as_f64(),
            row["elapsed"].as_f64(),
            "{name}"
        );
        let log = f.run(true, &["--now-ms", &stamp, "--read-only", "-c", "status"]);
        assert!(
            log.contains("demo") && log.contains("moonLanded=false"),
            "{name} {log}"
        );
        for (key, total) in [("main", 34), ("completed", 51), ("all", 64)] {
            assert!(
                log.contains(&format!("{}/{}", recorded[key], total)),
                "{name} {log}"
            );
        }
        assert_eq!(f.bytes(), raw, "{name}");
    }
    assert_eq!(rows.last().unwrap()["name"], "03-workshop-refill");
}

#[test]
fn auto_craft_plans_without_spending_and_rolls_back_on_missing_ingredient() {
    let f = Save::new();
    f.run(
        true,
        &["--new", "-c", "collect river gravel 6\nbookmark flint"],
    );
    let before = f.bytes();
    f.run(false, &["-c", "auto bench"]);
    assert_eq!(f.bytes(), before);
    f.run(true, &["-c", "collect forest log 2"]);
    let before = f.bytes();
    let plan = f.run(true, &["--read-only", "-c", "plan bench"]);
    assert!(plan.contains("craft bench 1"));
    assert_eq!(f.bytes(), before);
    f.run(true, &["-c", "auto bench\ndeploy bench"]);
    assert_eq!(f.read()["devices"][0]["type"], "bench");
    f.run(false, &["-c", "auto smoothStone"]);
    assert_eq!(f.read()["environment"]["elapsed"], 0);
}

#[test]
fn fee_cannot_be_evaded_by_splitting_commands_or_reloading() {
    let one = Save::new();
    let many = Save::new();
    for f in [&one, &many] {
        f.run(true, &["--new"]);
        f.balance(80., false);
    }
    one.run(true, &["-c", "/Gather cave hand 8"]);
    for _ in 0..8 {
        many.run(true, &["-c", "gather cave"]);
    }
    for f in [&one, &many] {
        assert_eq!(f.remaining(), 0.);
        assert_eq!(f.read()["timeBottle"]["rate"], 1);
        assert_eq!(f.read()["stats"]["clicks"], 8);
        let before = f.bytes();
        for cmd in [
            "gather cave",
            "collect cave stone 1",
            "/EXPLORE cave",
            "时间之瓶 使用",
            "速度 100",
            "speed 2",
        ] {
            f.run(false, &["-c", cmd]);
            assert_eq!(f.bytes(), before);
        }
    }
}

#[test]
fn invalid_saves_do_not_enter_command_loop() {
    let f = Save::new();
    f.run(true, &["--new"]);
    let mut s = f.read();
    s["timeBottle"]["seconds"] = json!(-1);
    let bytes = serde_json::to_vec(&s).unwrap();
    fs::write(&f.0, &bytes).unwrap();
    f.run(false, &["-c", "gather cave"]);
    assert_eq!(f.bytes(), bytes);
}

#[test]
fn extending_board_spends_per_click_and_checks_bounds_atomically() {
    let f = Save::new();
    f.run(true, &["--new"]);
    f.balance(200., false);
    f.run(true, &["-c", "collect plains dirt 180\nexpand bottom 17"]);
    let old = f.bytes();
    assert_eq!(f.read()["boardGrowth"]["overworld:bottom"], 170);
    f.run(false, &["-c", "expand bottom 2"]);
    assert_eq!(old, f.bytes());
    f.run(false, &["--read-only", "-c", "expand bottom"]);
    f.run(true, &["-c", "expand bottom"]);
    let s = f.read();
    assert_eq!(s["boardBounds"]["overworld"]["bottom"], 2800);
    assert_eq!(s["boardGrowth"]["overworld:bottom"], 0);
    assert_eq!(s["inventory"]["dirt"], 0);
}

#[cfg(all(feature = "gtos-dev", debug_assertions))]
#[test]
fn kanthal_uses_real_coolant_heat_and_automatic_feeds() {
    let f = Save::new();
    fs::write(&f.0, include_bytes!("fixtures/gtos/08-coolant.json")).unwrap();
    let mut before = Value::Null;
    for batch in batches(include_str!("fixtures/gtos/kanthal.txt")) {
        let name = batch.name;
        let log = f.run_batch(1_798_000_000_000, &batch);
        if name == "oxygen" {
            before = f.read();
        }
        if name == "quench" {
            let s = f.read();
            assert_eq!(before["stats"]["clicks"], s["stats"]["clicks"]);
            assert_eq!(before["timeBottle"], s["timeBottle"]);
            let bath = s["devices"]
                .as_array()
                .unwrap()
                .iter()
                .find(|d| d["type"] == "mvChemicalBath")
                .unwrap();
            assert_eq!(bath["itemBuffer"]["out"]["kanthal"], 128);
            assert_eq!(bath["buffer"]["ic2Hotcoolant"], 16000);
            let moved = |id: &str| {
                s["edges"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .find(|e| e["id"] == id)
                    .unwrap()["nativeMoved"]
                    .as_u64()
                    .unwrap()
            };
            assert_eq!(moved("e433"), 128);
            assert_eq!(moved("e425"), 32000);
            assert_eq!(moved("e429"), 16000);
            assert_eq!(moved("e435"), 160);
            assert_eq!(moved("e436"), 132);
        }
        if name == "kanthal" {
            assert!(
                log.contains("官方进度 34/51") && log.contains("主线 24/34"),
                "{log}"
            );
            assert!(f.read()["devices"]
                .as_array()
                .unwrap()
                .iter()
                .any(|d| d["type"] == "mvKanthalBlastFurnace"));
        }
    }
}

#[test]
fn cleanroom_draws_lv_power_and_gates_new_and_paid_batches() {
    let f = Save::new();
    f.run(true, &["--new"]);
    f.balance(1., true);
    f.run(true,&["-c","build build_cleanroom name=clean\ngive mvCircuitAssembler\ndeploy mvCircuitAssembler name=chip\nconfig chip cleanroom=clean"]);
    f.run(false, &["-c", "config chip cleanroom=chip"]);
    let mut s = f.read();
    s["mode"] = json!("demo");
    s["devices"][0]["energy"] = json!(800);
    s["devices"][1]["energy"] = json!(20000);
    s["devices"][1]["itemBuffer"]["in"] = json!({"circuitBoardPlasticAdvanced":1,"advancedCircuit":2,"diode":4,"circuitChipRam":8,"electrumFineWire":16,"platinumBolt":16});
    s["devices"][1]["buffer"]["moltenSolderingAlloy"] = json!(144);
    fs::write(&f.0, serde_json::to_vec(&s).unwrap()).unwrap();
    f.run(
        true,
        &[
            "-c",
            "order chip hv_lv_core_CircuitAssemblerRecipes_736\nspeed on",
        ],
    );
    let mut s = f.read();
    assert_eq!(s["devices"][0]["energy"], 0.);
    assert!((s["devices"][0]["cleanliness"].as_f64().unwrap() - 100. / 6.75).abs() < 1e-8);
    assert!(s["devices"][1]["active"].is_null());
    // Even a fully warmed room with a stale online bit has to pay for this pulse.
    s["devices"][0]["cleanliness"] = json!(10000);
    s["devices"][0]["cleanroomOnline"] = json!(true);
    fs::write(&f.0, serde_json::to_vec(&s).unwrap()).unwrap();
    f.balance(1., false);
    f.run(true, &["-c", "speed on"]);
    let mut s = f.read();
    assert_eq!(s["devices"][0]["cleanroomOnline"], false);
    assert_eq!(s["devices"][1]["itemBuffer"]["in"]["advancedCircuit"], 2);
    assert!(s["devices"][1]["active"].is_null());
    s["devices"][0]["energy"] = json!(80);
    fs::write(&f.0, serde_json::to_vec(&s).unwrap()).unwrap();
    f.balance(2., false);
    f.run(true, &["-c", "speed on"]);
    let s = f.read();
    let m = &s["devices"][1];
    assert!((m["active"]["remaining"].as_f64().unwrap() - 19.).abs() < 1e-7);
    assert_eq!(m["energy"], 17600.);
    assert_eq!(s["devices"][0]["cleanroomOnline"], false);
    assert_eq!(m["buffer"]["moltenSolderingAlloy"], 0);
    assert!(m["itemBuffer"]["out"]["circuitEV"].is_null());
}

#[test]
fn storage_to_steel_supply_chain_consumes_the_bottle_and_counts_real_flow() {
    let f = Save::new();
    fs::write(&f.0, include_bytes!("fixtures/gtos/09-iron-start.json")).unwrap();
    f.balance(1200., false);
    let initial = f.read();
    let log = f.run(true, &["-c", "speed on\nflows\nstatus"]);
    let s = f.read();
    let delta = |edge: &str| {
        let count = |state: &Value| {
            state["edges"]
                .as_array()
                .unwrap()
                .iter()
                .find(|e| e["id"] == edge)
                .unwrap()["nativeMoved"]
                .as_u64()
                .unwrap_or(0)
        };
        count(&s) - count(&initial)
    };
    assert_eq!(f.remaining(), 0.);
    assert_eq!(s["timeBottle"]["rate"], 1);
    assert_eq!(s["stats"]["clicks"], initial["stats"]["clicks"]);
    let cycles = |state: &Value| {
        state["devices"]
            .as_array()
            .unwrap()
            .iter()
            .map(|d| d["nativeMined"].as_u64().unwrap_or(0))
            .sum::<u64>()
    };
    assert_eq!(cycles(&s) - cycles(&initial), 450);
    assert!(delta("e500") >= 150 && delta("e501") >= 300);
    assert!(delta("e502") > 0 && delta("e503") > 0);
    assert!(delta("e504") > 0 && delta("e505") >= 186 && delta("e506") >= 186);
    assert_eq!(delta("e507"), 186);
    let iron = &s["containers"]
        .as_array()
        .unwrap()
        .iter()
        .find(|c| c["label"] == "feed")
        .unwrap()["inventory"]["iron"];
    assert_eq!(iron, 186);
    assert!(log.contains("主线 26/34") && log.contains("官方进度 38/51"));
    let before = f.bytes();
    f.run(false, &["-c", "speed on"]);
    assert_eq!(before, f.bytes());
}

#[cfg(all(feature = "gtos-dev", debug_assertions))]
#[test]
fn cleanroom_route_uses_pumped_oil_real_materials_and_a_powered_warmup() {
    let f = Save::new();
    fs::write(&f.0, include_bytes!("fixtures/gtos/09-frames.json")).unwrap();
    for batch in batches(include_str!("fixtures/gtos/cleanroom.txt")) {
        let name = batch.name;
        let log = f.run_batch(1_798_000_000_000, &batch);
        let s = f.read();
        let moved = |id: &str| {
            s["edges"]
                .as_array()
                .unwrap()
                .iter()
                .find(|e| e["id"] == id)
                .unwrap()["nativeMoved"]
                .as_u64()
                .unwrap()
        };
        match name {
            "sulfuric-gas" => {
                assert_eq!(moved("e519"), 24000);
                assert_eq!(moved("e520"), 40000);
                for id in ["e521", "e522", "e523"] {
                    assert_eq!(moved(id), 16000);
                }
            }
            "plascrete" => {
                assert_eq!(moved("e534"), 69);
                assert_eq!(moved("e536"), 69);
                assert_eq!(moved("e535"), 11520);
                assert!(log.contains("blockPlascrete 69/69"));
            }
            "filterfeed" => {
                assert_eq!(moved("e541"), 304);
                assert_eq!(moved("e542"), 1216);
                assert_eq!(s["inventory"]["itemFilter"], 19);
            }
            "clean-warm" => {
                let d = s["devices"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .find(|d| d["type"] == "cleanroom")
                    .unwrap();
                assert_eq!(d["cleanliness"], 10000.);
                assert_eq!(d["consumedRate"], 80.);
                assert_eq!(d["cleanroomOnline"], true);
                assert!(
                    log.contains("官方进度 39/51")
                        && log.contains("主线 27/34")
                        && log.contains("全节点 41/64")
                );
            }
            _ => {}
        }
    }
    let out = f.run(
        true,
        &["--read-only", "--now-ms", "1798000000000", "-c", "status"],
    );
    assert!(out.contains("moonLanded=false"));
}

#[test]
fn ordered_belts_charge_once_across_reload_and_leave_excess_in_the_source() {
    let f = Save::new();
    fs::write(&f.0, include_bytes!("fixtures/gtos/09-boards.json")).unwrap();
    f.balance(1200., false);
    let before = f.bytes();
    f.run(false, &["-c", "config assembler circuit=5 feed=all"]);
    assert_eq!(before, f.bytes());
    f.run(true, &["-c", "config assembler circuit=5 feed=order\norder assembler lv_core_AssemblerRecipes_4214 25\nconnect parts assembler item\nconnect warehouse assembler item"]);
    f.run(true, &["-c", "speed on"]);
    let s = f.read();
    let moved = |id: &str| {
        s["edges"]
            .as_array()
            .unwrap()
            .iter()
            .find(|e| e["id"] == id)
            .unwrap()["nativeMoved"]
            .as_u64()
            .unwrap()
    };
    assert_eq!(moved("e585"), 200);
    assert_eq!(moved("e586"), 25);
    let device = s["devices"]
        .as_array()
        .unwrap()
        .iter()
        .find(|d| d["id"] == "d114")
        .unwrap();
    assert_eq!(device["nativeOrderFeed"], true);
    assert!(device["itemBuffer"]["in"].as_object().unwrap().is_empty());
    assert_eq!(
        s["containers"]
            .as_array()
            .unwrap()
            .iter()
            .find(|d| d["label"] == "warehouse")
            .unwrap()["inventory"]["resistor"],
        200
    );
    f.run(true, &["-c", "config assembler feed=buffer"]);
    assert!(f.read()["devices"]
        .as_array()
        .unwrap()
        .iter()
        .all(|d| d["id"] != "d114" || d.get("nativeOrderFeed").is_none()));
}

#[test]
fn ordered_machine_push_stops_after_one_batch_without_taking_shared_stock() {
    let f = Save::new();
    fs::write(&f.0, include_bytes!("fixtures/gtos/09-transistors.json")).unwrap();
    f.balance(300., false);
    f.run(true,&["-c","disconnect e560\ndisconnect e561\ndisconnect e562\nconfig lvMacerator feed=order\nconfig lvForgeHammer feed=order\norder lvMacerator lv_upgrade_maceratecopper 1\norder lvForgeHammer lv_upgrade_hammerCrushedcopper 1\nconnect lvMacerator lvForgeHammer item\nspeed on"]);
    let check = |s: &Value, id: &str, item: &str| {
        s["devices"]
            .as_array()
            .unwrap()
            .iter()
            .find(|d| d["id"] == id)
            .unwrap()["itemBuffer"]["out"][item]
            .as_u64()
            .unwrap_or(0)
    };
    assert_eq!(check(&f.read(), "d217", "copperCrushed"), 0);
    f.balance(300., false);
    f.run(true, &["-c", "connect north lvMacerator item\nspeed on"]);
    assert_eq!(check(&f.read(), "d217", "copperCrushed"), 1);
    assert_eq!(check(&f.read(), "d324", "copperImpureDust"), 1);
}

#[test]
fn workstation_feed_waits_for_power_and_delivers_exactly_four_after_reload() {
    let f = Save::new();
    fs::write(
        &f.0,
        include_bytes!("fixtures/gtos/09-workstation-feed.json"),
    )
    .unwrap();
    let get = |s: &Value, id: &str| {
        s["devices"]
            .as_array()
            .unwrap()
            .iter()
            .find(|d| d["id"] == id)
            .unwrap()
            .clone()
    };
    let initial = get(&f.read(), "d685");
    assert_eq!(initial["buffer"]["moltenSolderingAlloy"], 576);
    assert_eq!(initial["itemBuffer"]["in"]["platinumBolt"], 64);
    assert_eq!(
        initial["itemBuffer"]["in"]["circuitBoardPlasticAdvanced"],
        4
    );
    f.balance(120., false);
    f.run(true, &["-c", "speed on"]);
    let blocked = get(&f.read(), "d685");
    assert_eq!(blocked["itemBuffer"], initial["itemBuffer"]);
    assert_eq!(blocked["order"]["remaining"], 4);
    assert_eq!(blocked["buffer"], initial["buffer"]);
    assert!(blocked["active"].is_null());
    f.balance(780., false);
    let log = f.run(true, &["-c", "enable clean\nspeed on\nstatus"]);
    assert!(
        log.contains("官方进度 40/51")
            && log.contains("主线 27/34")
            && log.contains("全节点 42/64")
    );
    let s = f.read();
    assert_eq!(get(&s, "d553")["cleanroomOnline"], true);
    assert_eq!(get(&s, "d553")["cleanliness"], 10000.);
    assert!(get(&s, "d685")["order"].is_null());
    assert_eq!(
        s["edges"]
            .as_array()
            .unwrap()
            .iter()
            .find(|e| e["id"] == "e693")
            .unwrap()["nativeMoved"],
        4
    );
    assert_eq!(
        s["containers"]
            .as_array()
            .unwrap()
            .iter()
            .find(|d| d["label"] == "store")
            .unwrap()["inventory"]["circuitEV"],
        4
    );
    let status = f.run(true, &["--read-only", "-c", "status"]);
    assert!(status.contains("hv-computers") && status.contains("moonLanded=false"));
}

#[cfg(all(feature = "gtos-dev", debug_assertions))]
#[test]
fn replay_silicon_to_workstations_and_mainframes_with_physical_flows() {
    let f = Save::new();
    fs::write(&f.0, include_bytes!("fixtures/gtos/09-warm.json")).unwrap();
    for batch in batches(include_str!("fixtures/gtos/electronics.txt")) {
        let name = batch.name;
        let log = f.run_batch(1_798_000_000_000, &batch);
        let s = f.read();
        let flows = |ids: &[&str]| {
            ids.iter()
                .map(|id| {
                    s["edges"]
                        .as_array()
                        .unwrap()
                        .iter()
                        .find(|e| e["id"] == *id)
                        .unwrap()["nativeMoved"]
                        .as_u64()
                        .unwrap_or(0)
                })
                .collect::<Vec<_>>()
        };
        let stock = |label: &str, item: &str| {
            s["containers"]
                .as_array()
                .unwrap()
                .iter()
                .find(|c| c["label"] == label)
                .unwrap()["inventory"][item]
                .as_u64()
                .unwrap_or(0)
        };
        assert!(
            !s["devices"]
                .as_array()
                .unwrap()
                .iter()
                .any(|d| d["dryHot"] == true),
            "{name}"
        );
        match name {
            "semiconductors" => assert_eq!(
                flows(&["e560", "e561", "e562", "e563", "e564"]),
                [16, 16, 16, 128, 96]
            ),
            "copper-line" => assert_eq!(
                flows(&["e565", "e566", "e567", "e568", "e569"]),
                [61, 128, 378, 378, 378]
            ),
            "annealing" => assert_eq!(stock("crushed", "annealedCopper"), 144),
            "resistor-line" => assert_eq!(stock("warehouse", "resistor"), 200),
            "base-circuits" => {
                assert_eq!(flows(&["e613", "e614", "e615", "e616"]), [64, 128, 320, 64])
            }
            "silver-oil" => assert_eq!(flows(&["e625", "e626"]), [20000, 24000]),
            "diode-plant" => assert_eq!(
                flows(&["e628", "e629", "e630", "e631", "e632"]),
                [12800, 3900, 120, 3456, 144]
            ),
            "etched-boards" => assert_eq!(stock("parts", "circuitBoardPlasticAdvanced"), 4),
            "advanced-line" => assert_eq!(stock("parts", "advancedCircuit"), 18),
            "nickel-wash" => assert_eq!(stock("bulk", "nickelPurifiedCrushed"), 512),
            "nickel-refine" => assert_eq!(stock("crushed", "platinumMetallicPowder"), 114),
            "platinum-line" => assert_eq!(
                flows(&["e670", "e671", "e672", "e673", "e674"]),
                [108, 72, 8, 16, 64]
            ),
            "workstation-feed" => assert_eq!(
                flows(&["e688", "e689", "e690", "e691", "e692", "e693"]),
                [576, 12, 16, 96, 64, 0]
            ),
            "workstations" => {
                assert_eq!(stock("store", "circuitEV"), 4);
                assert!(log.contains("官方进度 40/51"));
            }
            "high-assembly" => assert_eq!(stock("store", "circuitEV"), 2),
            "flight-coils" => assert_eq!(flows(&["e720", "e721"]), [1080, 72]),
            "mainframe-feed" => assert_eq!(
                flows(&["e722", "e723", "e724", "e725", "e726", "e727"]),
                [2, 288, 40, 16, 24, 0]
            ),
            "mainframe" | "second-mainframe" => {
                let room = s["devices"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .find(|d| d["type"] == "cleanroom")
                    .unwrap();
                assert_eq!(room["cleanroomOnline"], true);
                assert_eq!(room["cleanliness"], 10000.);
                assert_eq!(
                    stock("warehouse", "circuitIV"),
                    if name == "mainframe" { 1 } else { 2 }
                );
                assert_eq!(
                    flows(&[if name == "mainframe" { "e727" } else { "e766" }]),
                    [1]
                );
                assert!(log.contains("官方进度 41/51") && log.contains("主线 28/34"));
            }
            "second-workstations" => assert_eq!(
                flows(&["e756", "e757", "e758", "e759", "e760", "e761"]),
                [288, 6, 8, 48, 32, 2]
            ),
            "flight-sensor" => {
                assert_eq!(stock("warehouse", "circuitIV"), 2);
                assert_eq!(stock("warehouse", "sensorHV"), 2);
                assert!(
                    log.contains("官方进度 42/51")
                        && log.contains("主线 28/34")
                        && log.contains("全节点 44/64")
                );
            }
            _ => {}
        }
    }
}

#[test]
fn mainframe_finishes_from_existing_inputs_with_paid_time_only() {
    let f = Save::new();
    fs::write(&f.0, include_bytes!("fixtures/gtos/09-mainframe-feed.json")).unwrap();
    f.balance(2040., false);
    let start = f.read();
    f.run(true, &["-c", "enable clean\nspeed on"]);
    let s = f.read();
    assert_eq!(f.remaining(), 0.);
    assert_eq!(s["stats"]["clicks"], start["stats"]["clicks"]);
    assert!(
        (s["environment"]["elapsed"].as_f64().unwrap()
            - start["environment"]["elapsed"].as_f64().unwrap()
            - 2040.)
            .abs()
            < 0.001
    );
    assert_eq!(
        s["edges"]
            .as_array()
            .unwrap()
            .iter()
            .find(|e| e["id"] == "e727")
            .unwrap()["nativeMoved"],
        1
    );
    assert_eq!(
        s["containers"]
            .as_array()
            .unwrap()
            .iter()
            .find(|c| c["label"] == "warehouse")
            .unwrap()["inventory"]["circuitIV"],
        1
    );
    let log = f.run(true, &["--read-only", "-c", "status"]);
    assert!(
        log.contains("官方进度 41/51")
            && log.contains("主线 28/34")
            && log.contains("moonLanded=false")
    );
}

#[cfg(all(feature = "gtos-dev", debug_assertions))]
#[test]
fn space_line_conserves_molten_aluminium_and_coolant_through_reload() {
    let f = Save::new();
    fs::write(&f.0, include_bytes!("fixtures/gtos/09-sensors.json")).unwrap();
    for batch in batches(include_str!("fixtures/gtos/coolant.txt")) {
        let name = batch.name;
        f.run_batch(1_798_000_000_000, &batch);
        let s = f.read();
        let moved = |id: &str| {
            s["edges"]
                .as_array()
                .unwrap()
                .iter()
                .find(|e| e["id"] == id)
                .unwrap()["nativeMoved"]
                .as_u64()
                .unwrap_or(0)
        };
        let stock = |label: &str, item: &str| {
            s["containers"]
                .as_array()
                .unwrap()
                .iter()
                .find(|c| c["label"] == label)
                .unwrap()["inventory"][item]
                .as_u64()
                .unwrap_or(0)
        };
        assert!(
            !s["devices"]
                .as_array()
                .unwrap()
                .iter()
                .any(|d| d["dryHot"] == true),
            "{name}"
        );
        match name {
            "lens-ore" => assert_eq!(moved("e772"), 28),
            "space-mining" => {
                assert!(moved("e783") > 0 && moved("e784") > 0);
                assert_eq!(moved("e788"), 72);
            }
            "lathe-aluminium" => {
                assert_eq!(moved("e796"), 24 * 144);
                assert_eq!(moved("e797"), 24);
                assert_eq!(stock("parts", "aluminiumPlate"), 24);
                assert_eq!(stock("parts", "aluminiumRod"), 16);
            }
            "space-coolant" => {
                assert_eq!(
                    [moved("e808"), moved("e809"), moved("e810"), moved("e811")],
                    [4000, 4000, 4, 4]
                );
                assert_eq!(stock("warehouse", "reactorCoolantNaK1"), 4);
            }
            "chlorine-loop" => {
                assert_eq!(
                    [
                        moved("e829"),
                        moved("e830"),
                        moved("e831"),
                        moved("e832"),
                        moved("e833")
                    ],
                    [256, 128, 128000, 32000, 288]
                );
                assert_eq!(stock("store", "saltDust"), 34);
                assert_eq!(stock("store", "siliconSGDust"), 32);
            }
            "wafer-line" => assert_eq!(
                [moved("e834"), moved("e835"), moved("e836"), moved("e837")],
                [32, 1, 1, 20]
            ),
            "lpic-cut" => {
                assert_eq!([moved("e844"), moved("e845")], [2, 8]);
                assert_eq!(stock("parts", "circuitChipLPIC"), 8);
                assert_eq!(stock("warehouse", "reactorCoolantNaK1"), 4);
            }
            "hatch-billet" => assert_eq!(
                [moved("e848"), moved("e849"), moved("e850"), moved("e851")],
                [40, 40, 2592, 18]
            ),
            "hatch-alloy" => assert_eq!([moved("e853"), moved("e854")], [8, 64]),
            "hatch-power" => {
                assert_eq!([moved("e855"), moved("e857"), moved("e858")], [78, 6, 2]);
                assert_eq!(stock("feed", "hatchEnergyHV"), 2);
            }
            "hatch-upgrade" => {
                let furnace = s["devices"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .find(|d| d["type"] == "hvKanthalBlastFurnace")
                    .unwrap();
                assert_eq!(furnace["energy"].as_f64(), Some(80000.));
                assert_eq!(stock("feed", "hatchEnergyHV"), 0);
                assert_eq!(stock("parts", "circuitChipLPIC"), 4);
                assert_eq!(stock("warehouse", "reactorCoolantNaK1"), 2);
            }
            "frost-cycle" => {
                assert_eq!(
                    [
                        moved("e861"),
                        moved("e864"),
                        moved("e865"),
                        moved("e866"),
                        moved("e867"),
                        moved("e869")
                    ],
                    [25925, 260, 78, 78000, 156000, 104]
                );
                assert_eq!(stock("feed", "aluminiumPlate"), 104);
            }
            "frost-clay" => assert_eq!(
                [moved("e861"), moved("e872"), moved("e873"), moved("e874")],
                [75925, 800, 200, 400]
            ),
            "frost-panels" => {
                assert_eq!(
                    [
                        moved("e881"),
                        moved("e882"),
                        moved("e886"),
                        moved("e887"),
                        moved("e888"),
                        moved("e889")
                    ],
                    [51000, 102000, 26, 24, 104, 22]
                );
                assert_eq!(stock("warehouse", "casingFrostProof"), 22);
                let cell = s["devices"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .find(|d| d["type"] == "mvElectrolyzer")
                    .unwrap();
                assert_eq!(cell["itemBuffer"]["out"]["carbonDust"], 4);
            }
            "lunar-mine" => {
                let mined = |t: &str| {
                    s["devices"]
                        .as_array()
                        .unwrap()
                        .iter()
                        .find(|d| d["type"] == t)
                        .unwrap()["nativeMined"]
                        .as_u64()
                        .unwrap()
                };
                assert_eq!([mined("lvMiner"), mined("mvMiner")], [6661, 12270]);
                assert_eq!(
                    stock("lunarD", "nickelOre") + stock("lunarF", "nickelOre"),
                    124
                );
                assert_eq!(stock("lunarE", "diamondOre"), 17);
                assert_eq!(
                    ["e907", "e910", "e913", "e916", "e919"]
                        .iter()
                        .map(|id| moved(id))
                        .sum::<u64>(),
                    2259
                );
            }
            "lunar-nickel" => {
                assert_eq!([moved("e928"), moved("e929"), moved("e930")], [64, 60, 248]);
                assert_eq!(stock("bulk", "nickelPurifiedCrushed"), 274);
            }
            "lunar-refine" => assert_eq!(stock("crushed", "platinumMetallicPowder"), 86),
            "lunar-platinum" => {
                assert_eq!(
                    [
                        moved("e943"),
                        moved("e944"),
                        moved("e945"),
                        moved("e946"),
                        moved("e947")
                    ],
                    [81, 54, 6, 12, 48]
                );
                assert_eq!(stock("lab", "platinumBolt"), 48);
                assert_eq!(stock("crushed", "platinumMetallicPowder"), 5);
            }
            "frost-gold" => assert_eq!(
                [
                    moved("e951"),
                    moved("e952"),
                    moved("e953"),
                    moved("e954"),
                    moved("e955")
                ],
                [48, 1, 1, 1, 32]
            ),
            "frost-silver" => assert!(["e964", "e965", "e966", "e967"]
                .iter()
                .all(|id| moved(id) > 0)),
            "frost-etch" => assert_eq!(stock("parts", "circuitBoardPlasticAdvanced"), 4),
            "frost-boards" => assert_eq!(
                [
                    moved("e976"),
                    moved("e977"),
                    moved("e978"),
                    moved("e979"),
                    moved("e980")
                ],
                [32, 3, 1, 4, 8]
            ),
            "frost-electrum" => {
                assert_eq!(stock("ingots", "electrumFineWire"), 96);
                assert_eq!(stock("lab", "platinumBolt"), 48);
                assert_eq!(stock("warehouse", "casingFrostProof"), 22);
            }
            "frost-shift" => {
                let done = |t: &str| {
                    s["devices"]
                        .as_array()
                        .unwrap()
                        .iter()
                        .find(|d| d["type"] == t)
                        .unwrap()["order"]["done"]
                        .as_u64()
                        .unwrap()
                };
                assert_eq!(
                    [done("lvMacerator"), done("lvOreWasher"), done("lvSifter")],
                    [4, 8, 8]
                );
                assert_eq!(
                    [moved("e988"), moved("e990"), moved("e992"), moved("e993")],
                    [4, 8, 8, 6]
                );
                assert_eq!(stock("bunker", "diamond"), 4);
                assert_eq!(stock("ingots", "diamond"), 1);
            }
            "lpic-wafer" => {
                assert_eq!(stock("warehouse", "circuitIV"), 2);
                assert_eq!(stock("warehouse", "circuitWaferLPIC"), 2);
                assert_eq!(s["inventory"]["lubricantCell"], 8);
                let bucket = s["containers"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .find(|d| d["id"] == "c812")
                    .unwrap();
                assert_eq!(bucket["content"], json!({"id":"lubricant","n":395}));
            }
            _ => {}
        }
    }
}

#[test]
fn ordinary_release_chain_reloads_without_spending_time_twice() {
    // Isolated copies only. Offline credits and clocked production cannot claim
    // the same wall time. This route uses no bottled acceleration.
    let f = Save::new();
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let mut previous = None;
    let mut charged = 0.;
    let report: Value =
        serde_json::from_slice(&fs::read(root.join("acceptance/release-report.json")).unwrap())
            .unwrap();
    let steps = report["report"].as_array().unwrap();
    assert!(steps.len() >= 24);
    assert_eq!(steps[0]["name"], "01-furnace");
    assert_eq!(steps[23]["name"], "02-tin");
    for row in steps {
        let name = row["name"].as_str().unwrap();
        assert!(name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-'));
        let raw = fs::read(root.join(format!("acceptance/release/{name}.json"))).unwrap();
        fs::write(&f.0, &raw).unwrap();
        let s = f.read();
        assert_eq!(s["mode"], "demo");
        assert!(!s["jobs"]
            .as_array()
            .unwrap()
            .iter()
            .any(|j| j["freeInputs"] == true));
        let t = &s["timeBottle"];
        assert_eq!(t["rate"].as_f64(), Some(1.));
        let seen = t["seenAt"].as_u64().unwrap();
        let game = s["environment"]["elapsed"].as_f64().unwrap();
        let offline = t["totalOffline"].as_f64().unwrap();
        let balance = t["seconds"].as_f64().unwrap();
        assert!((0.0..=offline).contains(&balance), "{name}");
        assert!(offline - balance >= charged, "{name}");
        assert_eq!(
            offline - balance - charged,
            row["charged"].as_f64().unwrap(),
            "{name}"
        );
        assert_eq!(balance, row["remaining"].as_f64().unwrap(), "{name}");
        charged = offline - balance;
        if let Some((last, elapsed, earned)) = previous {
            assert!(
                seen >= last && game >= elapsed && offline >= earned,
                "{name}"
            );
            let wall = (seen - last) as f64 / 1000.;
            assert!(game - elapsed + offline - earned <= wall + 0.01, "{name}");
        }
        previous = Some((seen, game, offline));
        let result = f.run(true, &["--read-only", "-c", "status"]);
        for (key, total) in [("completed", 51), ("main", 34), ("all", 64)] {
            assert!(
                result.contains(&format!("{}/{}", row[key], total)),
                "{name} {result}"
            );
        }
        assert!(
            result.contains(&format!("moonLanded={}", row["moonLanded"])),
            "{name}"
        );
        assert_eq!(f.bytes(), raw, "{name}");
        if name == "03-collector" {
            let water = s["edges"]
                .as_array()
                .unwrap()
                .iter()
                .find(|e| e["id"] == "e64")
                .unwrap();
            assert_eq!(water["fluid"], "water");
            assert_eq!(water["nativeMoved"].as_f64(), Some(600.));
        }
        if name == "02-iron-pick" {
            assert!(result.contains("9/51") && result.contains("7/34") && result.contains("9/64"));
            assert!(s["tools"]["tconIronPick"].as_u64().unwrap() > 0);
            assert_eq!(game, 2286.);
        }
        let script = name.trim_end_matches("-queued");
        let source =
            fs::read_to_string(root.join(format!("examples/normal/{script}.gtos"))).unwrap();
        for line in source
            .lines()
            .map(str::trim)
            .filter(|s| !s.is_empty() && !s.starts_with('#'))
        {
            let cmd = line
                .split_whitespace()
                .next()
                .unwrap()
                .trim_start_matches('/')
                .to_ascii_lowercase();
            assert!(
                !matches!(
                    cmd.as_str(),
                    "give" | "time" | "tp" | "weather" | "wind" | "date" | "wait" | "clock"
                ),
                "{name} {line}"
            );
        }
    }
}

#[cfg(all(feature = "gtos-dev", debug_assertions))]
#[test]
fn freezer_supplies_workstations_from_mined_inputs() {
    let file = Save::new();
    fs::write(&file.0, include_bytes!("fixtures/gtos/10-frost-shift.json")).unwrap();
    let mut now = 1_798_000_000_000_u64;
    let mut checkpoints = 0;
    for batch in batches(include_str!("fixtures/gtos/freezer.txt")) {
        let name = batch.name;
        let gap = batch.offline;
        now += gap * 1000;
        let prior = file.read();
        file.run_batch(now, &batch);
        let s = file.read();
        let offline = |state: &Value| state["timeBottle"]["totalOffline"].as_f64().unwrap();
        assert_eq!(offline(&s) - offline(&prior), gap as f64, "{name}");
        let devices = s["devices"].as_array().unwrap();
        assert!(!devices.iter().any(|d| d["dryHot"] == true), "{name}");
        let moved = |id: &str| {
            s["edges"]
                .as_array()
                .unwrap()
                .iter()
                .find(|e| e["id"] == id)
                .unwrap()["nativeMoved"]
                .as_u64()
                .unwrap_or(0)
        };
        let stock = |label: &str, item: &str| {
            s["containers"]
                .as_array()
                .unwrap()
                .iter()
                .find(|c| c["label"] == label)
                .unwrap()["inventory"][item]
                .as_u64()
                .unwrap_or(0)
        };
        match name {
            "freezer-polymer" => {
                assert_eq!(
                    [moved("e1078"), moved("e1079"), moved("e1082")],
                    [1500, 1440, 16]
                );
                assert_eq!(stock("bulk", "circuitBoard"), 16);
            }
            "freezer-silicon" => {
                assert_eq!(
                    [
                        moved("e1090"),
                        moved("e1091"),
                        moved("e1092"),
                        moved("e1094")
                    ],
                    [4, 4, 4, 32]
                );
                assert_eq!(stock("warehouse", "circuitPartsTransistor"), 28);
            }
            "freezer-advanced" => assert_eq!(stock("parts", "advancedCircuit"), 6),
            "freezer-workstations" => {
                assert_eq!([moved("e1120"), moved("e1125")], [432, 3]);
                assert_eq!(stock("store", "circuitEV"), 3);
            }
            "freezer-shift" | "freezer-mining" => {
                let mined = |state: &Value, label: &str| {
                    state["devices"]
                        .as_array()
                        .unwrap()
                        .iter()
                        .find(|d| d["label"] == label)
                        .unwrap()["nativeMined"]
                        .as_u64()
                        .unwrap()
                };
                for (label, cycles) in [("mine", 3000), ("deepmine", 6000)] {
                    assert_eq!(mined(&s, label) - mined(&prior, label), cycles);
                }
                assert_eq!(s["stats"]["clicks"], prior["stats"]["clicks"]);
                assert_eq!(s["timeBottle"]["seconds"], prior["timeBottle"]["seconds"]);
                assert_eq!(
                    s["environment"]["elapsed"].as_f64().unwrap()
                        - prior["environment"]["elapsed"].as_f64().unwrap(),
                    24000.
                );
            }
            _ => continue,
        }
        checkpoints += 1;
    }
    assert_eq!(checkpoints, 6);
}

#[cfg(all(feature = "gtos-dev", debug_assertions))]
#[test]
fn casting_pipe_preserves_inventory_and_lava_across_ticks_and_reload() {
    let f = Save::new();
    fs::write(&f.0, include_bytes!("fixtures/gtos/10-imploder-build.json")).unwrap();
    let run = |ok, cmd| f.run(ok, &["--now-ms", "1798005100000", "-c", cmd]);
    let furnace = |s: &Value| {
        s["devices"]
            .as_array()
            .unwrap()
            .iter()
            .find(|d| d["type"] == "smeltery")
            .unwrap()
            .clone()
    };
    let ore = |s: &Value| {
        s["containers"]
            .as_array()
            .unwrap()
            .iter()
            .find(|c| c["label"] == "lunarD")
            .unwrap()["inventory"]["aluminiumGravelOre"]
            .as_u64()
            .unwrap()
    };
    let before = f.read();
    run(true, "order oilwell lv_pump_lava 15\nconnect oilwell smeltery pipe fluid=lava\ncasting smeltery feed aluminiumGravelOre 8\nconnect lunarD smeltery item\nwait 1");
    let first = f.read();
    assert_eq!(ore(&first), ore(&before));
    assert_eq!(furnace(&first)["casting"]["nativeFeed"]["remaining"], 8);
    let raw = f.bytes();
    run(false, "casting smeltery feed iron 4");
    assert_eq!(f.bytes(), raw);
    run(true, "wait 4");
    let mid = f.read();
    assert_eq!(ore(&mid), ore(&first) - 8);
    assert!(furnace(&mid)["casting"]["nativeFeed"].is_null());
    // The 6-second melt must not also advance on the standalone casting clock.
    assert_eq!(furnace(&mid)["casting"]["molten"]["aluminium"], 0);
    run(true, "wait 95");
    let after = f.read();
    let melt = furnace(&after);
    assert_eq!(ore(&after), ore(&mid));
    assert_eq!(melt["casting"]["molten"]["aluminium"], 8 * 144);
    assert_eq!(melt["buffer"]["lava"], 16000);
    let pump = after["devices"]
        .as_array()
        .unwrap()
        .iter()
        .find(|d| d["label"] == "oilwell")
        .unwrap();
    assert_eq!(pump["buffer"]["lava"], 15000 + 3100 - 800 - 16000);
    let moved = |id: &str| {
        after["edges"]
            .as_array()
            .unwrap()
            .iter()
            .find(|e| e["id"] == id)
            .unwrap()["nativeMoved"]
            .as_u64()
            .unwrap()
    };
    assert_eq!(moved("e1347"), 13700);
    assert_eq!(moved("e1348"), 8);
    run(
        true,
        "casting smeltery feed aluminiumGravelOre 3\ncasting smeltery feed off\nwait 4",
    );
    assert_eq!(ore(&f.read()), ore(&after));
}

#[cfg(all(feature = "gtos-dev", debug_assertions))]
#[test]
fn imploder_receives_its_first_plate_via_the_assembler_and_fluid_extractor() {
    let file = Save::new();
    fs::write(
        &file.0,
        include_bytes!("fixtures/gtos/10-freezer-build.json"),
    )
    .unwrap();
    let mut now = file.read()["timeBottle"]["seenAt"].as_u64().unwrap();
    for batch in batches(include_str!("fixtures/gtos/imploder.txt")) {
        now += batch.offline * 1000;
        file.run_batch(now, &batch);
    }
    let s = file.read();
    for (edge, qty) in [
        ("e1436", 3),
        ("e1437", 14),
        ("e1438", 8),
        ("e1439", 1),
        ("e1440", 144),
        ("e1441", 3),
        ("e1442", 1),
    ] {
        let e = s["edges"]
            .as_array()
            .unwrap()
            .iter()
            .find(|e| e["id"] == edge)
            .unwrap();
        assert_eq!(e["nativeMoved"].as_f64(), Some(qty as f64), "{edge}");
    }
    let inventory = |label: &str| {
        &s["containers"]
            .as_array()
            .unwrap()
            .iter()
            .find(|c| c["label"] == label)
            .unwrap()["inventory"]
    };
    assert_eq!(inventory("warehouse")["tnt"], 2);
    assert_eq!(inventory("store")["heavyDutyPlateT1"], 1);
    let result = file.run(true, &["--read-only", "-c", "status"]);
    assert!(result.contains("43/51") && result.contains("29/34") && result.contains("45/64"));
    assert!(result.contains("moonLanded=false"));
}

#[cfg(all(feature = "gtos-dev", debug_assertions))]
#[test]
fn single_bus_reactor_runs_from_the_oilwell_and_reuses_empty_cells() {
    let file = Save::new();
    fs::write(
        &file.0,
        include_bytes!("fixtures/gtos/10-refinery-still.json"),
    )
    .unwrap();
    let now = file.read()["timeBottle"]["seenAt"].as_u64().unwrap();
    for batch in batches(include_str!("fixtures/gtos/reactor.txt")) {
        let name = batch.name;
        file.run_batch(now, &batch);
        let s = file.read();
        let machine = |label: &str| {
            s["devices"]
                .as_array()
                .unwrap()
                .iter()
                .find(|d| d["label"] == label)
                .unwrap()
        };
        assert_eq!(machine("steam12")["dryHot"], false);
        let buffer = &machine("LCR")["buffer"];
        let flow = |id: &str| {
            s["edges"]
                .as_array()
                .unwrap()
                .iter()
                .find(|e| e["id"] == id)
                .unwrap()["nativeMoved"]
                .as_f64()
                .unwrap() as u64
        };
        match name {
            "refinery-train" => {
                assert_eq!(
                    [flow("e1701"), flow("e1702"), flow("e1703"), flow("e1704")],
                    [640000, 192000, 192000, 76800]
                );
                assert_eq!([flow("e1707"), flow("e1708"), flow("e1709")], [24; 3]);
                assert_eq!(buffer["hydricSulfide"], 24000);
            }
            "refinery-oxidation" => {
                assert_eq!(buffer["oxygen"], 72000);
                assert_eq!(buffer["sulfuricAcid"], 24000);
                assert_eq!(buffer["hydricSulfide"], 0);
            }
            _ => {
                assert_eq!(
                    [flow("e1724"), flow("e1726"), flow("e1727")],
                    [24, 768, 192]
                );
                assert_eq!(buffer["sulfuricAcid"], 0);
                assert_eq!(buffer["oxygen"], 0);
            }
        }
    }
}

#[cfg(all(feature = "gtos-dev", debug_assertions))]
#[test]
fn flight_plate_batch_uses_buffered_materials_and_no_hand_delivery() {
    let file = Save::new();
    fs::write(
        &file.0,
        include_bytes!("fixtures/gtos/10-refinery-third.json"),
    )
    .unwrap();
    let start = file.read();
    let now = start["timeBottle"]["seenAt"].to_string();
    let path = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/tests/fixtures/gtos/refinery-plates.gtos"
    );
    file.run(true, &["--now-ms", &now, "--script", path]);
    let end = file.read();
    assert_eq!(start["stats"]["clicks"], end["stats"]["clicks"]);
    assert_eq!(start["timeBottle"], end["timeBottle"]);
    for (id, count) in [
        ("e1437", 288),
        ("e1439", 18),
        ("e1440", 2592),
        ("e1441", 108),
        ("e1442", 36),
    ] {
        let flow = |s: &Value| {
            s["edges"]
                .as_array()
                .unwrap()
                .iter()
                .find(|e| e["id"] == id)
                .unwrap()["nativeMoved"]
                .as_f64()
                .unwrap()
        };
        assert_eq!(flow(&end) - flow(&start), count as f64, "{id}");
    }
    let store = end["containers"]
        .as_array()
        .unwrap()
        .iter()
        .find(|c| c["label"] == "store")
        .unwrap();
    assert_eq!(store["inventory"]["heavyDutyPlateT1"], 37);
}

#[cfg(all(feature = "gtos-dev", debug_assertions))]
#[test]
fn guidance_feeds_three_workstations_and_reuses_the_laser_lens() {
    let file = Save::new();
    fs::write(
        &file.0,
        include_bytes!("fixtures/gtos/10-guidance-plastic.json"),
    )
    .unwrap();
    let mut now = file.read()["timeBottle"]["seenAt"].as_u64().unwrap();
    for batch in batches(include_str!("fixtures/gtos/guidance.txt")) {
        let name = batch.name;
        now += batch.offline * 1000;
        file.run_batch(now, &batch);
        let s = file.read();
        let machine = |kind: &str| {
            s["devices"]
                .as_array()
                .unwrap()
                .iter()
                .find(|d| d["type"] == kind || d["label"] == kind)
                .unwrap()
        };
        let stock = |label: &str| {
            &s["containers"]
                .as_array()
                .unwrap()
                .iter()
                .find(|c| c["label"] == label)
                .unwrap()["inventory"]
        };
        assert_eq!(machine("steam12")["dryHot"], false);
        assert_eq!(stock("warehouse")["circuitIV"], 2);
        match name {
            "guidance-workstations" => {
                assert_eq!(machine("clean")["cleanliness"].as_f64(), Some(10000.0));
                assert_eq!(
                    machine("mvCircuitAssembler")["config"]["cleanroom"],
                    machine("clean")["id"]
                );
                assert_eq!(stock("store")["circuitEV"], 3);
                for (edge, n) in [
                    ("e2078", 432),
                    ("e2079", 9),
                    ("e2080", 12),
                    ("e2081", 72),
                    ("e2082", 48),
                    ("e2083", 3),
                ] {
                    let e = s["edges"]
                        .as_array()
                        .unwrap()
                        .iter()
                        .find(|e| e["id"] == edge)
                        .unwrap();
                    assert_eq!(e["nativeMoved"].as_f64(), Some(n as f64), "{edge}");
                }
            }
            "optics-laser" => {
                assert_eq!(
                    machine("hvLaserEngraver")["itemBuffer"]["in"]["reinforcedGlassLense"],
                    1
                );
                assert_eq!(stock("parts")["mod_GalacticraftCore_item_basicItem_13"], 2);
            }
            "optics-arms" => {
                assert_eq!(stock("parts")["mod_GalaxySpace_item_RobotArm_0"], 3);
                assert_eq!(stock("store")["circuitEV"].as_u64().unwrap_or(0), 0);
                assert_eq!(
                    machine("hvLaserEngraver")["itemBuffer"]["in"]["reinforcedGlassLense"]
                        .as_u64()
                        .unwrap_or(0),
                    0
                );
            }
            _ => {}
        }
    }
}

#[test]
fn nasa_needs_an_empty_disconnected_assembler_and_consumes_it_once() {
    let f = Save::new();
    fs::write(
        &f.0,
        include_bytes!("fixtures/gtos/10-optics-computer.json"),
    )
    .unwrap();
    let original = f.bytes();
    for cmd in [
        "bench",
        "pack hvAssembler",
        "pack hvAssembler confirm",
        "pack EBF confirm",
        "pack warehouse confirm",
        "pack smeltery confirm",
    ] {
        f.run(false, &["-c", cmd]);
        assert_eq!(f.bytes(), original, "{cmd}");
    }
    let script = include_str!("fixtures/gtos/optics-nasa.gtos");
    let (disconnect, _) = script.split_once("pack hvAssembler confirm").unwrap();
    f.run(true, &["-c", disconnect]);
    let disconnected = f.bytes();
    let dirty = |cmd: &str| {
        f.run(true, &["-c", cmd]);
        let before = f.bytes();
        f.run(false, &["-c", "pack hvAssembler confirm"]);
        assert_eq!(f.bytes(), before);
        fs::write(&f.0, &disconnected).unwrap();
    };
    dirty("config hvAssembler cleanroom=clean");
    dirty("refill hvAssembler circuit 1");
    dirty("order hvAssembler lv_gt_AssemblerRecipes_3024 1");
    let output = f.run(true, &["-c", "pack hvAssembler confirm"]);
    assert!(output.contains("40000 EU"));
    let packed = f.read();
    let machine = packed["devices"]
        .as_array()
        .unwrap()
        .iter()
        .find(|d| d["id"] == "d490")
        .unwrap();
    assert_eq!(machine["deployed"], false);
    assert_eq!(machine["storage"], "inventory");
    assert_eq!(machine["energy"], 0);
    assert!(packed["positions"]["connection:overworld:d490"].is_null());
    assert!(!packed["boardCards"]
        .as_array()
        .unwrap()
        .contains(&json!("d490")));
    assert!(packed["networks"]
        .as_array()
        .unwrap()
        .iter()
        .all(|n| !n["devices"].as_array().unwrap().contains(&json!("d490"))));
    f.run(true, &["-c", "bench"]);
    let after = f.read();
    assert!(!after["devices"]
        .as_array()
        .unwrap()
        .iter()
        .any(|d| d["type"] == "hvAssembler"));
    assert_eq!(
        after["devices"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|d| d["type"] == "nasaWorkbench" && d["deployed"] == true)
            .count(),
        1
    );
    let done = f.bytes();
    f.run(false, &["-c", "bench"]);
    assert_eq!(f.bytes(), done);
}

#[test]
fn launch_consumes_nine_pads_one_rocket_and_exactly_one_bucket_from_the_tank() {
    let f = Save::new();
    fs::write(&f.0, include_bytes!("fixtures/gtos/11-launch-fuel.json")).unwrap();
    let before = f.bytes();
    for cmd in ["deploy-rocket", "fuel", "launch"] {
        f.run(false, &["-c", cmd]);
        assert_eq!(f.bytes(), before);
    }
    f.run(true, &["-c", include_str!("fixtures/gtos/launch-pad.gtos")]);
    let ready = f.bytes();
    let s = f.read();
    assert_eq!(s["space"]["fuel"], 1000);
    assert_eq!(s["space"]["rocketInstalled"], true);
    assert_eq!(s["space"]["padInstalled"], true);
    assert_eq!(
        s["containers"]
            .as_array()
            .unwrap()
            .iter()
            .find(|c| c["label"] == "propellant")
            .unwrap()["fluids"]["nitroFuel"]
            .as_f64(),
        Some(9000.0)
    );
    for cmd in ["deploy-rocket", "deploy-pad", "fuel"] {
        f.run(false, &["-c", cmd]);
        assert_eq!(f.bytes(), ready);
    }
    f.run(true, &["-c", "launch"]);
    assert_eq!(f.read()["space"]["countdown"], 400);
    let pending = f.bytes();
    f.run(false, &["-c", "launch"]);
    assert_eq!(f.bytes(), pending);
}

#[cfg(all(feature = "gtos-dev", debug_assertions))]
#[test]
fn flight_reloads_inside_countdown_and_one_tick_before_the_moon() {
    let f = Save::new();
    fs::write(&f.0, include_bytes!("fixtures/gtos/11-launch-pad.json")).unwrap();
    let start = f.read();
    let now = start["timeBottle"]["seenAt"].as_u64().unwrap();
    let mut inputs = batches(include_str!("fixtures/gtos/flight.txt"));
    for (step, phase, tick, h, fuel) in [
        ("countdown", "countdown", 0, 64., 1000),
        ("ascent", "ascent", 1210, 1199.5, 597),
        ("moon", "landed", 1211, 1200.5, 597),
    ] {
        let batch = inputs.next().unwrap();
        assert_eq!(batch.name, format!("launch-{step}"));
        f.run_batch(now, &batch);
        let s = f.read();
        let flight = &s["space"];
        assert_eq!(flight["phase"], phase);
        assert_eq!(flight["ticks"], tick);
        assert_eq!(flight["height"].as_f64(), Some(h));
        assert_eq!(flight["fuel"], fuel);
        assert_eq!(flight["moonLanded"], step == "moon");
        assert_eq!(
            s["visited"].as_array().unwrap().contains(&json!("moon")),
            step == "moon"
        );
        assert_eq!(s["quests"]["moonLanding"] == true, step == "moon");
        assert_eq!(s["timeBottle"], start["timeBottle"]);
        let status = f.run(true, &["--read-only", "-c", "status"]);
        assert!(status.contains(if step == "moon" { "51/51" } else { "50/51" }));
    }
}

#[cfg(all(feature = "gtos-dev", debug_assertions))]
#[test]
fn normal_route_queues_the_furnace_and_supplies_the_workshop_from_rc_water() {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let scripts = root.join("examples/normal");
    let plan = fs::read_to_string(scripts.join("route.txt")).unwrap();
    let mut rows = plan
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty() && !l.starts_with('#'));
    let f = Save::new();
    let anchor = rows.next().unwrap();
    let records = root.join("acceptance/release");
    fs::copy(records.join(format!("{anchor}.json")), &f.0).unwrap();
    let mut before = f.read();
    let mut audited = false;
    for row in rows {
        let fields: Vec<_> = row.split_whitespace().collect();
        let [name, fee, duration] = fields[..] else {
            panic!("{row}")
        };
        let fee = fee.parse::<u64>().unwrap();
        let duration = duration.parse::<f64>().unwrap();
        let script = fs::read_to_string(scripts.join(format!("{name}.gtos"))).unwrap();
        // Development smelt is synchronous. The ordinary craft path submits the
        // identical furnace job so the real take, transport and capacity checks run.
        let mut preview = String::new();
        for line in script.lines().map(str::trim) {
            let cmd = line
                .split_whitespace()
                .next()
                .unwrap_or_default()
                .trim_start_matches('/')
                .to_ascii_lowercase();
            assert!(!matches!(
                cmd.as_str(),
                "wait" | "clock" | "time" | "give" | "tp" | "weather" | "date" | "wind" | "process"
            ));
            match cmd.as_str() {
                "@after" => preview.push_str(&line.replacen("@after ", "wait ", 1)),
                "smelt" => preview.push_str(&line.replacen("smelt ", "craft ", 1)),
                _ => preview.push_str(line),
            }
            preview.push('\n');
        }
        let now = before["timeBottle"]["seenAt"].as_u64().unwrap() + fee * 1000;
        let mut last_start = before.clone();
        let output = if let Some((prefix, tail)) = preview.rsplit_once("\nwait ") {
            let mut log = f.run(true, &["--now-ms", &now.to_string(), "-c", prefix]);
            last_start = f.read();
            // Resume the persisted RNG, without the fixed-time seed override.
            let mut cmd = Command::new(env!("CARGO_BIN_EXE_gtidle-test"));
            let out = cmd
                .arg(&f.0)
                .args(["--now-ms", &now.to_string(), "-c", &format!("wait {tail}")])
                .output()
                .unwrap();
            assert!(
                out.status.success(),
                "{name} {}",
                String::from_utf8_lossy(&out.stderr)
            );
            log += &String::from_utf8_lossy(&out.stdout);
            log
        } else {
            f.run(true, &["--now-ms", &now.to_string(), "-c", &preview])
        };
        let after = f.read();
        assert_eq!(
            after["timeBottle"]["seconds"], before["timeBottle"]["seconds"],
            "{name} {output}"
        );
        let elapsed = |s: &Value| s["environment"]["elapsed"].as_f64().unwrap();
        assert_eq!(elapsed(&after) - elapsed(&before), duration, "{name}");
        assert_eq!(after["mode"], "demo");
        assert!(after["jobs"].as_array().unwrap().is_empty());
        let moved = |s: &Value, id: &str| {
            s["edges"]
                .as_array()
                .unwrap()
                .iter()
                .find(|e| e["id"] == id)
                .and_then(|e| e["nativeMoved"].as_u64())
                .unwrap_or(0)
        };
        let boiler = |s: &Value| {
            s["devices"]
                .as_array()
                .unwrap()
                .iter()
                .find(|d| d["type"] == "boiler")
                .unwrap()
                .clone()
        };
        assert_eq!(boiler(&after)["dryHot"], false);
        if let Ok(bytes) = fs::read(records.join(format!("{name}.json"))) {
            let real: Value = serde_json::from_slice(&bytes).unwrap();
            compare_archive(
                name,
                &after,
                &real,
                &last_start,
                &[
                    "devices",
                    "containers",
                    "stats",
                    "inventory",
                    "environment",
                    "edges",
                    "tools",
                    "history",
                ],
            );
        }
        if matches!(name, "04-calcite" | "04-gypsum") {
            assert_eq!(moved(&after, "e102") - moved(&before, "e102"), 36);
            assert_eq!(moved(&after, "e103") - moved(&before, "e103"), 72);
            assert_eq!(moved(&after, "e64") - moved(&before, "e64"), 720);
            assert_eq!(moved(&after, "e85") - moved(&before, "e85"), 115200);
            assert_eq!(boiler(&after)["buffer"]["water"], 16000);
            for id in ["e99", "e100", "e101"] {
                assert_eq!(moved(&after, id), 16000);
            }
        }
        if name == "04-gypsum" {
            assert_eq!(after["inventory"]["calciteDust"], 72);
            assert_eq!(after["inventory"]["gypsumDust"], 72);
        }
        if name == "04-bricks" {
            assert_eq!(moved(&after, "e102"), 265);
            assert_eq!(moved(&after, "e103"), 422);
        }
        if name == "04-firebrick" {
            for id in ["e118", "e119"] {
                assert_eq!(moved(&after, id), 216);
            }
            assert_eq!(after["inventory"]["firebrick"], 216);
        }
        if name == "04-steel" {
            let tanks = ["e99", "e100", "e101"];
            let refilled: u64 = tanks
                .iter()
                .map(|id| moved(&after, id) - moved(&before, id))
                .sum();
            assert_eq!(refilled, 36000);
            let water = |s: &Value| {
                s["containers"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .filter(|c| c["type"] == "glassTank")
                    .map(|c| c["fluids"]["water"].as_f64().unwrap_or(0.))
                    .sum::<f64>()
            };
            assert_eq!((water(&before), water(&after)), (48000., 48000.));
            assert_eq!(after["inventory"]["steel"], 16);
            assert_eq!(after["stats"]["clicks"], before["stats"]["clicks"]);
        }
        if name == "04-circuit" {
            assert_eq!(after["inventory"]["circuit"], 1);
            assert_eq!(moved(&after, "e118"), 224);
            assert_eq!(moved(&after, "e119"), 217);
            assert_eq!(elapsed(&after), 30004.);
            audited = true;
            break;
        }
        before = after;
    }
    assert!(audited);
}

#[test]
fn fuel_limits_preserve_reserves_and_share_fresh_coal_across_reloads() {
    let f = Save::new();
    fs::write(
        &f.0,
        include_bytes!("../acceptance/preflight/05-mine-loop.json"),
    )
    .unwrap();
    // This is an isolated balance fixture, never a release evidence file.
    f.balance(4800., false);
    let before = f.bytes();
    for cmd in [
        "config east fuelLimit=0",
        "config east fuelLimit=65",
        "config east fuelLimit=8 fuelLimit=3",
        "config east fuelLimit=2.5",
        "config dig fuelLimit=1",
        "config west fuelLimit=1 bogus=2",
    ] {
        f.run(false, &["-c", cmd]);
        assert_eq!(f.bytes(), before);
    }
    f.run(true, &["-c", "config west fuelLimit=2"]);
    let get = |s: &Value, label: &str| {
        s["devices"]
            .as_array()
            .unwrap()
            .iter()
            .find(|d| d["label"] == label)
            .unwrap()
            .clone()
    };
    let initial = get(&f.read(), "west");
    assert_eq!(initial["nativeFuelLimit"], 2);
    assert_eq!(initial["itemBuffer"]["in"]["coal"], 33);
    f.run(true, &["-c", "config west fuelLimit=off"]);
    assert!(get(&f.read(), "west").get("nativeFuelLimit").is_none());
    let script =
        include_str!("../examples/normal/05-mine-dual.gtos").replace("@after 4800", "speed on");
    f.run(true, &["-c", &script]);
    let after = f.read();
    assert_eq!(f.remaining(), 0.);
    assert_eq!(after["environment"]["elapsed"].as_f64(), Some(85520.));
    assert_eq!(get(&after, "dig")["nativeMined"], 825);
    for id in ["west", "east"] {
        let b = get(&after, id);
        assert_eq!(b["nativeFuelLimit"], 8);
        assert_eq!(b["itemBuffer"]["in"]["coal"], 8);
        assert_eq!(b["temperature"].as_f64(), Some(500.));
    }
    for (key, qty) in [("e179", 36), ("e180", 4)] {
        let e = after["edges"]
            .as_array()
            .unwrap()
            .iter()
            .find(|e| e["id"] == key)
            .unwrap();
        assert_eq!(e["nativeMoved"], qty);
    }
    let bytes = f.bytes();
    f.run(true, &["--read-only", "-c", "flows"]);
    f.run(false, &["--read-only", "-c", "config west fuelLimit=1"]);
    assert_eq!(f.bytes(), bytes);
}

#[test]
fn piped_brick_blast_rolls_once_and_drains_paid_products_after_a_blockage() {
    let f = Save::new();
    fs::write(
        &f.0,
        include_bytes!("../acceptance/preflight/05-steel-feed.json"),
    )
    .unwrap();
    let furnace = |s: &Value| {
        s["devices"]
            .as_array()
            .unwrap()
            .iter()
            .find(|d| d["type"] == "brickBlast")
            .unwrap()
            .clone()
    };
    let original = f.read();
    let paid = furnace(&original);
    assert_eq!(paid["active"]["outputs"]["steel"], 1);
    assert_eq!(paid["itemBuffer"]["in"], json!({"iron":15,"coal":60}));
    // Saturate both output slots in a temporary fault-injection fixture.
    f.run(true, &["-c", "disconnect e192"]);
    let mut state = f.read();
    let machine = state["devices"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .find(|d| d["type"] == "brickBlast")
        .unwrap();
    machine["itemBuffer"]["out"] = json!({"steel":64,"darkAshDust":64});
    fs::write(&f.0, serde_json::to_vec(&state).unwrap()).unwrap();
    for seconds in [182., 5.] {
        f.balance(seconds, false);
        f.run(true, &["-c", "speed on"]);
        let blocked = furnace(&f.read());
        assert_eq!(blocked["active"]["remaining"].as_f64(), Some(0.));
        assert_eq!(blocked["active"]["outputs"], paid["active"]["outputs"]);
        assert_eq!(blocked["itemBuffer"]["in"], paid["itemBuffer"]["in"]);
        assert_eq!(blocked["order"]["remaining"], 16);
    }
    f.run(
        true,
        &[
            "-c",
            "take brickBlast steel 64\ntake brickBlast darkAshDust 64",
        ],
    );
    f.balance(0.05, false);
    f.run(true, &["-c", "speed on"]);
    let completed = furnace(&f.read());
    assert_eq!(completed["itemBuffer"]["out"], paid["active"]["outputs"]);
    assert_eq!(completed["order"]["remaining"], 15);
    assert_eq!(completed["itemBuffer"]["in"], paid["itemBuffer"]["in"]);
}

#[test]
fn miner_overflow_drains_to_second_box_without_rolling_another_ore() {
    let f = Save::new();
    fs::write(
        &f.0,
        include_bytes!("../acceptance/preflight/05-mine-dual.json"),
    )
    .unwrap();
    let dig = |s: &Value| {
        s["devices"]
            .as_array()
            .unwrap()
            .iter()
            .find(|d| d["label"] == "dig")
            .unwrap()
            .clone()
    };
    let before = dig(&f.read());
    f.balance(6., false);
    let script =
        include_str!("../examples/normal/05-mine-overflow.gtos").replace("@after 6", "speed on");
    f.run(true, &["-c", &script]);
    let after = f.read();
    let miner = dig(&after);
    let spill = after["containers"]
        .as_array()
        .unwrap()
        .iter()
        .find(|d| d["label"] == "mineSpill")
        .unwrap();
    assert_eq!(miner["nativeMined"], before["nativeMined"]);
    assert_eq!(
        spill["inventory"]
            .as_object()
            .unwrap()
            .values()
            .map(|v| v.as_u64().unwrap())
            .sum::<u64>(),
        15
    );
    for (id, count) in before["itemBuffer"]["out"].as_object().unwrap() {
        if count != 0 {
            assert_eq!(spill["inventory"][id], *count);
        }
        assert_eq!(miner["itemBuffer"]["out"][id], 0);
    }
}

#[test]
fn ordered_furnace_reserves_ore_space_and_reuses_paid_fuel_after_reload() {
    let f = Save::new();
    fs::write(
        &f.0,
        include_bytes!("../acceptance/preflight/05-steel-return.json"),
    )
    .unwrap();
    let furnace = |s: &Value| {
        s["devices"]
            .as_array()
            .unwrap()
            .iter()
            .find(|m| m["type"] == "furnace")
            .unwrap()
            .clone()
    };
    let moved = |s: &Value, key: &str| {
        s["edges"]
            .as_array()
            .unwrap()
            .iter()
            .find(|e| e["id"] == key)
            .unwrap()["nativeMoved"]
            .as_u64()
            .unwrap_or(0)
    };
    let first =
        include_str!("../examples/normal/05-foundry.gtos").replace("@after 240", "speed on");
    f.balance(240., false);
    f.run(true, &["-c", &first]);
    let a = f.read();
    assert_eq!(
        furnace(&a)["itemBuffer"]["in"],
        json!({"ironOre":64,"coal":9})
    );
    assert_eq!(furnace(&a)["order"]["done"], 23);
    assert_eq!(furnace(&a)["active"]["remaining"], 1.95);
    assert_eq!(
        [moved(&a, "e193"), moved(&a, "e194"), moved(&a, "e195")],
        [88, 12, 23]
    );
    f.balance(728., false);
    f.run(true, &["-c", "speed on"]);
    let b = f.read();
    assert_eq!(
        [moved(&b, "e193"), moved(&b, "e194"), moved(&b, "e195")],
        [96, 12, 96]
    );
    assert!(furnace(&b)["order"].is_null());
    let mut n = 108;
    for (recipe, sec, added, fuel) in [("zinc 20", 212., 23, 800), ("copper 4", 48., 4, 0)] {
        f.balance(sec, false);
        f.run(true, &["-c", &format!("order furnace {recipe}\nspeed on")]);
        let s = f.read();
        n += added;
        assert_eq!(moved(&s, "e193") + moved(&s, "e194"), n);
        assert_eq!(furnace(&s)["fuelReserve"], fuel);
        assert_eq!(furnace(&s)["itemBuffer"], json!({"in":{},"out":{}}));
    }
    assert_eq!(moved(&f.read(), "e195"), 120);
}

#[test]
fn automatic_fuel_filter_reloads_without_burning_mined_diamonds() {
    // A controlled shortage on a disposable copy, never on the evidence file.
    let f = Save::new();
    let mut s: Value =
        serde_json::from_slice(include_bytes!("../acceptance/preflight/06-coil-shop.json"))
            .unwrap();
    for b in s["containers"].as_array_mut().unwrap() {
        if let Some(stock) = b["inventory"].as_object_mut() {
            stock.remove("coal");
        }
    }
    for m in s["devices"].as_array_mut().unwrap() {
        if m["type"] == "boiler" || m["type"] == "furnace" {
            m["itemBuffer"]["in"] = json!({});
            m["fuelReserve"] = json!(0);
        }
    }
    fs::write(&f.0, serde_json::to_vec(&s).unwrap()).unwrap();
    f.balance(2., false);
    let original = f.bytes();
    for command in [
        "config east fuelItem=iron",
        "config dig fuelItem=coal",
        "config furnace fuelItem=coal fuelItem=any",
        "config boiler fuelLimit=1 fuelItem=no",
    ] {
        f.run(false, &["-c", command]);
        assert!(f.bytes() == original, "{command}");
    }
    f.run(true,&["-c","disable dig\nconfig boiler fuelItem=coal\nconfig furnace fuelItem=coal\nconnect mineSpill boiler item\norder furnace iron 1"]);
    f.run(true, &["-c", "speed on"]);
    let stock = |s: &Value| {
        s["containers"]
            .as_array()
            .unwrap()
            .iter()
            .find(|b| b["label"] == "mineSpill")
            .unwrap()["inventory"]["diamond"]
            .as_u64()
            .unwrap_or(0)
    };
    let after = f.read();
    assert_eq!(stock(&after), 7);
    for m in after["devices"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|m| m["type"] == "boiler" || m["type"] == "furnace")
    {
        assert_eq!(m["nativeFuelItem"], "coal");
        assert!(m["itemBuffer"]["in"]["diamond"].is_null());
    }
    f.balance(2., false);
    f.run(
        true,
        &[
            "-c",
            "config boiler fuelItem=any\nconfig furnace fuelItem=any\nspeed on",
        ],
    );
    assert!(stock(&f.read()) < 7);
}

#[test]
fn two_aluminium_batches_finish_on_metered_power_without_hand_feeding() {
    let f = Save::new();
    fs::write(
        &f.0,
        include_bytes!("../acceptance/preflight/06-alumina.json"),
    )
    .unwrap();
    let start = f.read();
    let target: Value =
        serde_json::from_slice(include_bytes!("../acceptance/preflight/06-aluminium.json"))
            .unwrap();
    let moved = |s: &Value, id: &str| {
        s["edges"]
            .as_array()
            .unwrap()
            .iter()
            .find(|e| e["id"] == id)
            .unwrap()["nativeMoved"]
            .as_u64()
            .unwrap_or(0)
    };
    assert_eq!((moved(&start, "e402"), moved(&start, "e403")), (20, 48));
    assert_eq!(moved(&start, "e404"), 0);
    // The temporary fixture pays for both spans. Interrupt in the middle of the first batch.
    let mut fixture = start.clone();
    fixture["nativeActionRng"] = json!(18);
    fs::write(&f.0, serde_json::to_vec(&fixture).unwrap()).unwrap();
    let mut first = Value::Null;
    for interval in [30., 1070.] {
        f.balance(interval, false);
        let out = Command::new(env!("CARGO_BIN_EXE_gtidle-test"))
            .current_dir(f.0.parent().unwrap())
            .env("PATH", "")
            .arg(&f.0)
            .args(["-c", "speed on"])
            .output()
            .unwrap();
        assert!(
            out.status.success(),
            "{}",
            String::from_utf8_lossy(&out.stderr)
        );
        assert_eq!(f.remaining(), 0.);
        if first.is_null() {
            first = f.read();
        }
    }
    assert_ne!(first["nativeActionRng"], 18);
    let mut s = f.read();
    assert_ne!(first["nativeActionRng"], s["nativeActionRng"]);
    let continuous = Save::new();
    fs::write(&continuous.0, serde_json::to_vec(&fixture).unwrap()).unwrap();
    continuous.balance(1100., false);
    continuous.run(true, &["-c", "speed on"]);
    let one = continuous.read();
    s["last"] = one["last"].clone();
    assert_eq!(s, one, "split and uninterrupted worlds differ");
    assert_eq!(moved(&s, "e404"), 8);
    assert_eq!(s["stats"]["clicks"], start["stats"]["clicks"]);
    compare_archive(
        "aluminium",
        &s,
        &target,
        &start,
        &[
            "history",
            "inventory",
            "containers",
            "environment",
            "edges",
            "devices",
        ],
    );
    assert!(f
        .run(true, &["--read-only", "-c", "status"])
        .contains("24/51"));
}

#[test]
fn assembler_belt_turns_a_packed_machine_into_one_usable_stored_entity() {
    let f = Save::new();
    fs::write(
        &f.0,
        include_bytes!("../acceptance/preflight/07-mv-assembler.json"),
    )
    .unwrap();
    let script = include_str!("../examples/normal/07-exhaust.gtos");
    let (a, b) = script.split_once("@after 580").unwrap();
    let (b, c) = b.split_once("@after 2080").unwrap();
    f.balance(520. + 580., false);
    f.run(true, &["-c", &format!("{a}speed on")]);
    assert_eq!(f.remaining(), 0.);
    f.balance(2080., false);
    f.run(true, &["-c", &format!("{b}speed on")]);
    let delivered = f.read();
    let stock = delivered["containers"]
        .as_array()
        .unwrap()
        .iter()
        .find(|b| b["label"] == "stockB")
        .unwrap();
    let entities = |s: &Value| {
        s["devices"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|d| d["type"] == "trashFluid")
            .cloned()
            .collect::<Vec<_>>()
    };
    let boxed = entities(&delivered);
    assert_eq!(boxed.len(), 1);
    assert_eq!(boxed[0]["storage"], stock["id"]);
    assert_eq!(boxed[0]["deployed"], false);
    assert!(stock["inventory"]["trashFluid"].is_null());
    assert_eq!(delivered["history"]["trashFluid"], 1);
    f.run(true, &["-c", c]);
    let result = f.read();
    assert!(entities(&result).is_empty());
    assert_eq!(result["history"]["trashFluid"], 1);
    assert_eq!(result["history"]["trashGas"], 1);
    let bytes = f.bytes();
    f.run(false, &["-c", "craft trashGas"]);
    assert!(bytes == f.bytes());
}

#[test]
fn refinery_feeds_empty_generators_and_conserves_paid_energy_across_reloads() {
    for (kind, circuit, fuel, value) in [
        ("lvGasTurbine", 4, "sulfuricGas", 23.75),
        ("mvCombustionGenerator", 2, "sulfuricLightFuel", 36.0),
    ] {
        let f = Save::new();
        f.run(true, &["--new", "-c", "status"]);
        f.balance(0.5, true);
        f.run(true,&["-c",&format!("give lvDistillery\ngive {kind}\ngive pipe\ngive wrench\ndeploy lvDistillery\ndeploy {kind} name=engine\nconfig lvDistillery circuit={circuit}\norder lvDistillery lv_distill_658_{circuit} 1\nconfig engine fuelFluid={fuel}\nconnect lvDistillery engine pipe fluid={fuel}")]);
        let mut s = f.read();
        // The still cannot produce more fuel. Only its existing output can flow.
        s["devices"][0]["buffer"][fuel] = json!(1000);
        fs::write(&f.0, serde_json::to_vec(&s).unwrap()).unwrap();
        for step in 0..2 {
            if step == 1 {
                f.balance(0.5, true);
            }
            f.run(true, &["-c", "speed on"]);
            let s = f.read();
            let engine = &s["devices"][1];
            let remaining = s["devices"][0]["buffer"][fuel].as_u64().unwrap();
            let delivered = 1000 - remaining;
            assert_eq!(s["edges"][0]["nativeMoved"], delivered);
            let spent = delivered - engine["buffer"][fuel].as_u64().unwrap();
            let eu = engine["energy"].as_f64().unwrap();
            let credit = engine["fluidEnergy"]["eu"].as_f64().unwrap();
            assert!(eu > 0.0 && credit >= 0.0 && credit < value);
            assert!((eu + credit - spent as f64 * value).abs() < 1e-7);
            assert_eq!(engine["fluidEnergy"]["fluid"], fuel);
            assert_eq!(engine["fuelFluid"], fuel);
            let before = f.bytes();
            let switch = if circuit == 4 { "methane" } else { "octane" };
            f.run(false, &["-c", &format!("config engine fuelFluid={switch}")]);
            f.run(false, &["-c", "config engine fuelFluid=water"]);
            assert_eq!(f.bytes(), before);
        }
    }
}

// Recorded normal-route inputs only. Each transition goes through a fresh CLI process.
fn ordinary_checkpoint(label: &str) -> Vec<u8> {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("acceptance/preflight")
        .join(format!("11-{label}.json"));
    fs::read(path).unwrap()
}

#[test]
fn normal_rocket_requires_the_built_pad_and_deducts_the_isolated_fuel_once() {
    let f = Save::new();
    fs::write(&f.0, ordinary_checkpoint("watch-reload")).unwrap();
    let before = f.bytes();
    for cmd in ["launch", "fuel", "deploy-rocket", "assemble-rocket"] {
        f.run(false, &["-c", cmd]);
        assert_eq!(f.bytes(), before);
    }
    f.run(
        true,
        &[
            "-c",
            include_str!("../examples/normal/11-ready-to-launch.gtos"),
        ],
    );
    let s = f.read();
    let space = &s["space"];
    assert_eq!(space["fuel"], 1000);
    assert_eq!(space["phase"], "idle");
    assert_eq!(space["padInstalled"], true);
    assert_eq!(space["rocketInstalled"], true);
    let tank = s["containers"]
        .as_array()
        .unwrap()
        .iter()
        .find(|c| c["label"] == "propellant")
        .unwrap();
    assert_eq!(tank["fluids"]["nitroFuel"].as_f64(), Some(9000.));
    assert!(!s["devices"]
        .as_array()
        .unwrap()
        .iter()
        .any(|m| m["type"] == "rocket"));
    let paid = f.bytes();
    for cmd in ["fuel", "deploy-pad", "deploy-rocket"] {
        f.run(false, &["-c", cmd]);
        assert_eq!(f.bytes(), paid);
    }
}

#[test]
fn normal_approach_lands_in_real_time_and_reloads_read_only() {
    let f = Save::new();
    fs::write(&f.0, ordinary_checkpoint("ascent")).unwrap();
    let a = f.read();
    assert_eq!(a["space"]["phase"], "ascent");
    assert_eq!(a["space"]["height"], 1189.5);
    assert_eq!(a["space"]["moonLanded"], false);
    let start = std::time::Instant::now();
    f.run(
        true,
        &["-c", include_str!("../examples/normal/11-moon.gtos")],
    );
    assert!(start.elapsed() >= std::time::Duration::from_millis(999));
    let s = f.read();
    assert_eq!(
        s["environment"]["elapsed"].as_f64().unwrap(),
        a["environment"]["elapsed"].as_f64().unwrap() + 1.
    );
    assert_eq!(s["stats"]["clicks"], a["stats"]["clicks"]);
    assert_eq!(s["space"]["phase"], "landed");
    assert_eq!(s["space"]["ticks"], 1211);
    assert_eq!(s["space"]["fuel"], 597);
    assert_eq!(s["space"]["height"], 1200.5);
    assert_eq!(s["space"]["moonLanded"], true);
    assert_eq!(s["quests"]["moonLanding"], true);
    let landed = f.bytes();
    let out = f.run(true, &["--read-only", "-c", "status"]);
    for piece in ["51/51", "34/34", "53/64", "moonLanded=true"] {
        assert!(out.contains(piece), "{out}");
    }
    f.run(false, &["-c", "launch"]);
    assert_eq!(f.bytes(), landed);
}

#[cfg(all(feature = "gtos-dev", debug_assertions))]
#[test]
fn normal_shift_and_propellant_have_no_hand_supply_or_extra_time() {
    let f = Save::new();
    fs::write(&f.0, ordinary_checkpoint("distill")).unwrap();
    let initial = f.read();
    let now = initial["timeBottle"]["seenAt"]
        .as_u64()
        .unwrap()
        .to_string();
    for (name, script) in [
        ("fuel", include_str!("../examples/normal/11-fuel.gtos")),
        (
            "watch-ready",
            include_str!("../examples/normal/11-watch-ready.gtos"),
        ),
        ("watch", include_str!("../examples/normal/11-watch.gtos")),
        (
            "watch-reload",
            include_str!("../examples/normal/11-watch-reload.gtos"),
        ),
    ] {
        let mut preview = String::new();
        for line in script
            .lines()
            .map(str::trim)
            .filter(|l| !l.is_empty() && !l.starts_with('#'))
        {
            let op = line.split_whitespace().next().unwrap();
            if name == "watch" || name == "watch-reload" {
                assert!(matches!(
                    op,
                    "@after" | "info" | "inventory" | "flows" | "status" | "space" | "speed"
                ));
            }
            assert!(!matches!(
                op,
                "wait"
                    | "clock"
                    | "process"
                    | "put"
                    | "take"
                    | "pour"
                    | "refill"
                    | "transfer"
                    | "collect"
            ));
            if op == "speed" {
                assert_eq!(line, "speed");
            }
            preview.push_str(&line.replacen("@after ", "wait ", 1));
            preview.push('\n');
        }
        let mut prior = f.read();
        if let Some((prefix, tail)) = preview.rsplit_once("\nwait ") {
            f.run(true, &["--now-ms", &now, "-c", prefix]);
            prior = f.read();
            let out = Command::new(env!("CARGO_BIN_EXE_gtidle-test"))
                .arg(&f.0)
                .args(["--now-ms", &now, "-c", &format!("wait {tail}")])
                .output()
                .unwrap();
            assert!(
                out.status.success(),
                "{name} {}",
                String::from_utf8_lossy(&out.stderr)
            );
        } else {
            f.run(true, &["--now-ms", &now, "-c", &preview]);
        }
        let actual = f.read();
        let expected: Value = serde_json::from_slice(&ordinary_checkpoint(name)).unwrap();
        compare_archive(
            name,
            &actual,
            &expected,
            &prior,
            &[
                "stats",
                "environment",
                "devices",
                "containers",
                "networks",
                "edges",
                "space",
                "timeBottle",
            ],
        );
        assert_eq!(actual["stats"]["clicks"], initial["stats"]["clicks"]);
        assert_eq!(actual["timeBottle"], initial["timeBottle"]);
    }
}
