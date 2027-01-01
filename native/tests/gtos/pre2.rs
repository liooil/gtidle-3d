use super::*;

fn new_game() -> Save {
    let f = Save::new();
    f.run(true, &["--new", "-c", "status"]);
    f
}
fn write(f: &Save, s: &Value) {
    fs::write(&f.0, serde_json::to_vec(s).unwrap()).unwrap();
}

#[test]
fn flint_uses_actual_drops_and_never_charges_a_failed_request() {
    let f = new_game();
    let mut s = f.read();
    assert_eq!(s["baseInventorySlots"], 63);
    assert_eq!(s["orbit"]["version"], 1);
    assert_eq!(s["recoveryCrates"], json!([]));
    assert!(s.get("space").is_none());
    s["orbit"]["extra"] = json!({"keep":true});
    s["inventory"]["flint"] = json!(2);
    write(&f, &s);
    f.run(true, &["-c", "collect river flint 2"]);
    let s = f.read();
    assert_eq!(s["inventory"]["flint"], 4);
    assert!(s["inventory"]["gravel"].as_u64().unwrap() > 0);
    assert_eq!(
        s["stats"]["clicks"].as_u64().unwrap() + s["nativeStarter"].as_u64().unwrap(),
        800
    );
    assert_eq!(s["orbit"]["extra"]["keep"], true);
    let before = f.bytes();
    for cmd in [
        "collect river flint 10000",
        "explore river flint",
        "collect cave flint 1",
        "dim moon",
        "elevator deliver",
    ] {
        f.run(false, &["-c", cmd]);
        assert_eq!(f.bytes(), before);
    }
}

#[test]
fn pre2_schema_rejects_wrong_edition_and_invalid_receipts() {
    let f = new_game();
    let initial = f.read();
    for (path, value) in [
        ("/version", json!(2)),
        ("/storageModel", json!(5)),
        ("/orbit/version", json!(2)),
        ("/baseInventorySlots", json!(36)),
        ("/orbit/playerPlanet", json!("mars")),
        ("/orbit/site", json!({"hatchEnergyUV":2})),
        ("/orbit/research", json!({"bench":true})),
        ("/orbit/trial", json!({"elapsed":0})),
        ("/recoveryCrates", Value::Null),
    ] {
        let mut s = initial.clone();
        *s.pointer_mut(path).unwrap() = value;
        write(&f, &s);
        let before = f.bytes();
        f.run(false, &["-c", "status"]);
        assert_eq!(before, f.bytes());
    }
    let mut s = initial;
    s["orbit"]["contracts"] = json!([{"id":"opaque"}]);
    write(&f, &s);
    let before = f.bytes();
    f.run(false, &["-c", "gather forest"]);
    assert!(f
        .run(true, &["--read-only", "-c", "status"])
        .contains("只读快照"));
    f.run(false, &["--read-only", "-c", "craft bench"]);
    assert_eq!(before, f.bytes());
}

#[test]
fn orbital_goals_use_receipts_and_preserve_the_selected_planet() {
    let f = new_game();
    let mut s = f.read();
    s["orbit"]["stock"] = json!({"launchPad":9,"rocket":1,"nitroFuel":2499});
    write(&f, &s);
    f.run(true, &["-c", "deploy-pad\ndeploy-rocket"]);
    let before = f.bytes();
    f.run(false, &["-c", "fuel"]);
    f.run(false, &["-c", "launch"]);
    assert_eq!(f.bytes(), before);
    let mut s = f.read();
    s["orbit"]["stock"]["nitroFuel"] = json!(2500);
    write(&f, &s);
    f.balance(80.55, false);
    f.run(true, &["-c", "fuel\nlaunch\nspeed on\ndungeon\nsave"]);
    let mut s = f.read();
    assert_eq!(s["space"]["landed"]["moon"], true);
    assert_eq!(s["space"]["fuel"], 0);
    assert_eq!(s["space"]["height"], 1200.5);
    assert_eq!(s["space"]["schematics"]["rocketSchematic2"], true);
    assert_eq!(s["orbit"]["playerPlanet"], "moon");
    f.run(false, &["-c", "dungeon"]);
    f.run(false, &["-c", "dim overworld"]);
    let log = f.run(
        true,
        &["--read-only", "-c", "routes\npools\ngoal scan-motor"],
    );
    assert!(
        log.contains("vein_moon") && log.contains("pluto") && log.contains("· electricMotorIV"),
        "{log}"
    );
    s["orbit"]["research"]["orbit_gt_AssemblyLineRecipes_53"] = json!(true);
    write(&f, &s);
    let goal = f.run(true, &["--read-only", "-c", "goal scan-motor"]);
    assert!(goal.contains('✓'), "{goal}");
    s["space"]["fuel"] = json!(1000);
    write(&f, &s);
    f.run(false, &["-c", "space"]);
}

#[test]
fn paid_ev_alloy_recipe_and_me_controller_round_trip() {
    let f = new_game();
    f.balance(2.5, true);
    f.run(true,&["-c","give bench\ndeploy bench\ncraft ae_meController_hand\ndeploy meController\ngive machineEVAlloySmelter\ndeploy machineEVAlloySmelter name=alloy\nconfig alloy overclock=off\norder alloy orbit_bridge_silver"]);
    let mut s = f.read();
    s["mode"] = json!("demo");
    s["devices"][2]["energy"] = json!(800);
    s["devices"][2]["itemBuffer"]["in"] = json!({"silver":1,"electrotineDust":4});
    write(&f, &s);
    let log = f.run(
        true,
        &[
            "-c",
            "ports meController\nrecipes alloy orbit_bridge_silver\nspeed on",
        ],
    );
    assert!(log.contains("meOut") && log.contains("blueAlloy"));
    let s = f.read();
    assert_eq!(s["devices"][2]["itemBuffer"]["out"]["blueAlloy"], 1);
    assert_eq!(s["devices"][2]["energy"].as_f64(), Some(0.));
    assert_eq!(s["history"]["blueAlloy"], 1);
    assert!(s["devices"][2]["itemBuffer"]["in"]["silver"].is_null());
    f.run(true, &["-c", "take alloy blueAlloy 1"]);
    assert_eq!(f.read()["inventory"]["blueAlloy"], 1);
}

#[test]
fn tower_requires_payment_and_power_before_online() {
    let f = new_game();
    f.balance(0.15, true);
    f.run(true, &["-c", "elevator deliver spaceElevatorCable"]);
    f.run(false, &["-c", "elevator build"]);
    f.run(false, &["-c", "build spaceElevator"]);
    f.run(
        true,
        &[
            "-c",
            "elevator deliver\nelevator build\nelevator test\nelevator pause",
        ],
    );
    let mut s = f.read();
    s["devices"][0]["energy"] = json!(524288);
    write(&f, &s);
    f.run(true, &["-c", "speed on"]);
    assert_eq!(f.read()["devices"][0]["energy"].as_f64(), Some(524288.));
    f.balance(0.15, true);
    f.run(true, &["-c", "elevator resume\nspeed on"]);
    let mut s = f.read();
    assert_eq!(s["orbit"]["trial"]["elapsed"], 0.05);
    assert_eq!(s["orbit"]["online"], false);
    assert_eq!(s["devices"][0]["energy"].as_f64(), Some(0.));
    s["devices"][0]["energy"] = json!(524288);
    s["orbit"]["trial"]["elapsed"] = json!(59.95);
    write(&f, &s);
    f.balance(0.05, true);
    let out = f.run(true, &["-c", "speed on\ngoal lift-online\nstatus"]);
    assert!(out.contains('✓') && out.contains("elevatorOnline=true"));
    let s = f.read();
    assert_eq!(s["orbit"]["online"], true);
    assert_eq!(s["orbit"]["trial"], Value::Null);
    f.run(false, &["-c", "elevator test"]);
}
