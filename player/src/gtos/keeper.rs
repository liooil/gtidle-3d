//! Compact bytes are always the committed checkpoint. A bounded pool keeps
//! decoded working copies that can be moved out and discarded on any error.
use super::profile::measure;
use super::*;
use crate::import;
use std::{
    collections::HashMap,
    panic::{catch_unwind, AssertUnwindSafe},
};

const LIMIT: u64 = 16 << 20;
const MAX_SAVE: usize = 2_500_000;

struct Slot {
    raw: String,
    revision: u64,
}
struct Host<'a> {
    db: &'a V,
    slots: HashMap<String, Slot>,
    cache: Decoded,
}

// Limits apply to acceleration only. Each cache entry is admitted by both
// encoded length and tree size, including sparse/very small JSON values.
const MAX_CACHED: usize = 1024;
const MAX_CACHE_BYTES: usize = 32 << 10;
const MAX_CACHE_NODES: usize = 2048;
const MAX_CACHE_COLLECTIONS: usize = 320;

#[derive(Default)]
struct Decoded(HashMap<String, (u64, V)>);

impl Decoded {
    fn take(&mut self, id: &str, revision: u64) -> Option<V> {
        self.0
            .remove(id)
            .filter(|(rev, _)| *rev == revision)
            .map(|(_, s)| s)
    }

    fn put(&mut self, id: &str, slot: &Slot, state: V) {
        // Small nested objects can still have many hash tables. Bound
        // collection count separately and charge unused array capacity.
        fn fits(v: &V, nodes: &mut usize, collections: &mut usize) -> bool {
            if *nodes == 0 {
                return false;
            }
            *nodes -= 1;
            if !matches!(v, V::Array(_) | V::Object(_)) {
                return true;
            }
            if *collections == 0 {
                return false;
            }
            *collections -= 1;
            match v {
                V::Array(a) => {
                    if a.capacity() > *nodes {
                        return false;
                    }
                    *nodes -= a.capacity() - a.len();
                    a.iter().all(|x| fits(x, nodes, collections))
                }
                V::Object(m) => m.values().all(|x| fits(x, nodes, collections)),
                _ => unreachable!(),
            }
        }
        self.0.remove(id);
        let (mut nodes, mut collections) = (MAX_CACHE_NODES, MAX_CACHE_COLLECTIONS);
        if self.0.len() < MAX_CACHED
            && slot.raw.len() <= MAX_CACHE_BYTES
            && fits(&state, &mut nodes, &mut collections)
        {
            self.0.insert(id.to_owned(), (slot.revision, state));
        }
    }
}

fn supported(s: &V) -> Result<()> {
    if s["machineControlVersion"] != 1
        || !arr(&s["groups"]).is_empty()
        || !s["agriculture"].is_null()
        || !s["forestry"].is_null()
        || !s["space"]["wither"].is_null()
        || !arr(&s["gardens"]["realms"]).is_empty()
    {
        return Err("legacy, group, farming, garden or combat state".into());
    }
    let tables = import::catalog()?;
    // 0.13.12 resolves invalid storage, including packed or cross-dimension
    // destinations, before validation. Only the original engine can redirect
    // prepaid outputs without accidentally applying voidOverflow.
    for j in arr(&s["jobs"]) {
        if j.get("output").is_some() || j["machineOutput"] != true || j["keepOutputs"] == true {
            return Err("job output migration".into());
        }
    }
    for d in arr(&s["devices"]) {
        let k = st(&d["type"]);
        if d.get("output").is_some_and(|v| v != "machine")
            || d["order"].get("output").is_some_and(|v| v != "machine")
            || d["config"]["voidOverflow"] == true
            || !arr(&d["queue"]).is_empty()
        {
            return Err(format!("order output migration on {k}"));
        }
        if d["deployed"] != true {
            continue;
        }
        if !d["pendingOrder"].is_null()
            || !d["groupOrder"].is_null()
            || !arr(&d["config"]["extraBuses"]).is_empty()
            || entries(&d["portFilters"]).next().is_some()
            || (k == "smeltery" && d["casting"]["version"] != 3)
        {
            return Err(format!("special control on {k}"));
        }
        if tables["recipes"][k].is_null()
            && !matches!(
                k,
                "bench"
                    | "stencilTable"
                    | "partBuilder"
                    | "toolStation"
                    | "nasaWorkbench"
                    | "cauldron"
                    | "portal"
                    | "collector"
                    | "smeltery"
                    | "brickBlast"
                    | "cleanroom"
                    | "trashGas"
                    | "trashFluid"
                    | "turbine"
                    | "mvSteamTurbine"
                    | "hvSteamTurbine"
            )
            && !fluid_generator(k)
            && !k.starts_with("batteryBuffer")
            && !k.starts_with("transformer")
        {
            return Err(format!("special device {k}"));
        }
    }
    for e in arr(&s["edges"]) {
        if e["reverse"] == true || !(e["filter"].is_null() || e["filter"] == false) {
            return Err("filtered or reverse route".into());
        }
    }
    Ok(())
}

fn simulate(raw: &str, cached: Option<V>, db: &V, req: &V) -> Result<(String, V)> {
    let dt = req["ms"]
        .as_u64()
        .filter(|n| (1..=8000).contains(n))
        .ok_or("bad elapsed")?;
    // Legacy activeChunks is ignored, including an empty or partial list.
    let s = measure("decode", || match cached {
        Some(state) => validate::check(&state, db).map(|_| state),
        None => validate::decode(raw.as_bytes(), db),
    })?;
    supported(&s)?;
    let seed = s["nativeActionRng"].as_u64().unwrap_or(num(&req["seed"])) as u32;
    let mut game = Game {
        db,
        s,
        dim: "overworld".into(),
        rng: seed,
    };
    measure("advance", || game.advance_checked(dt as f64 / 1000., true))?;
    if game.rng != seed {
        game.s["nativeActionRng"] = json!(game.rng);
    }
    // Never call Session::open, login, speed, debit or change rate/balance.
    let stamp = req["now"].as_u64().ok_or("missing wall clock")?;
    game.s["last"] = json!(stamp);
    game.s["timeBottle"]["seenAt"] = json!(num(&game.s["timeBottle"]["seenAt"]).max(stamp));
    let out = measure("serialize", || serde_json::to_string(&game.s)).map_err(|e| e.to_string())?;
    check_size(&out)?;
    Ok((out, game.s))
}

fn check_size(raw: &str) -> Result<()> {
    if raw.len() > MAX_SAVE && raw.encode_utf16().count() > MAX_SAVE {
        return Err("WorldRoom save limit exceeded".into());
    }
    Ok(())
}
fn input(req: &V) -> Result<(String, V)> {
    let raw = req["saveJson"].as_str().ok_or("missing saveJson")?;
    check_size(raw)?;
    let s: V = serde_json::from_str(raw).map_err(|e| e.to_string())?;
    if s["version"] != 1
        || !s["devices"].is_array()
        || !s["containers"].is_array()
        || !s["edges"].is_array()
    {
        return Err("invalid save envelope".into());
    }
    Ok((raw.to_owned(), s))
}
fn isolate(f: impl FnOnce() -> Result<V>) -> V {
    match catch_unwind(AssertUnwindSafe(f)) {
        Ok(Ok(result)) => result,
        Ok(Err(error)) => json!({"error":error}),
        Err(_) => json!({"error":"engine panic; transaction discarded"}),
    }
}
impl Host<'_> {
    fn one(&mut self, op: &str, req: &V) -> Result<V> {
        let id = req["id"]
            .as_str()
            .filter(|s| !s.is_empty() && s.len() <= 256)
            .ok_or("bad id")?;
        if op == "load" {
            if self.slots.contains_key(id) {
                return Err("duplicate owner".into());
            }
            let (raw, state) = input(req)?;
            let slot = Slot { raw, revision: 0 };
            self.cache.put(id, &slot, state);
            self.slots.insert(id.to_owned(), slot);
            return Ok(json!({"rev":0}));
        }
        let slot = self.slots.get_mut(id).ok_or("unknown owner")?;
        if req["rev"].as_u64() != Some(slot.revision) {
            return Err("stale revision".into());
        }
        let mut out = json!({});
        match op {
            "drop" => {
                self.cache.0.remove(id);
                self.slots.remove(id);
                return Ok(json!({"dropped":true}));
            }
            "read" => (),
            "advance" | "replace" => {
                let (raw, state) = if op == "advance" {
                    let cached = self.cache.take(id, slot.revision);
                    measure("simulate", || simulate(&slot.raw, cached, self.db, req))?
                } else {
                    input(req)?
                };
                // Both operations commit once. A failed advance can always
                // resume from the previous raw bytes at the same revision.
                slot.raw = raw;
                slot.revision += 1;
                measure("cache", || self.cache.put(id, slot, state));
            }
            _ => return Err("unknown operation".into()),
        }
        out["rev"] = json!(slot.revision);
        if op == "read" || req["view"] == true {
            out["saveJson"] = V::String(slot.raw.clone())
        }
        Ok(out)
    }
    fn dispatch(&mut self, req: &V) -> Result<V> {
        match st(&req["op"]) {
            "pair" => {
                // A single room queue owns both revisions. Validate both new
                // saves before replacing either one, including the size bound.
                let a = &req["source"];
                let b = &req["target"];
                let (left, right) = (st(&a["id"]), st(&b["id"]));
                if left == right {
                    return Err("same owner".into());
                }
                let prepare = |id: &str, row: &V| -> Result<(Slot, V)> {
                    let slot = self.slots.get(id).ok_or("unknown owner")?;
                    if row["rev"].as_u64() != Some(slot.revision) {
                        return Err("stale revision".into());
                    }
                    let (raw, state) = input(row)?;
                    Ok((
                        Slot {
                            raw,
                            revision: slot.revision + 1,
                        },
                        state,
                    ))
                };
                let (source, ls) = prepare(left, a)?;
                let (target, rs) = prepare(right, b)?;
                let reply = json!({"source":source.revision,"target":target.revision});
                self.cache.put(left, &source, ls);
                self.cache.put(right, &target, rs);
                self.slots.insert(left.into(), source);
                self.slots.insert(right.into(), target);
                Ok(reply)
            }
            "stats" => Ok(
                json!({"pid":std::process::id(),"slots":self.slots.len(),"version":self.db["version"],"allChunks":true,
                "bytes":self.slots.values().map(|s|s.raw.len()).sum::<usize>()}),
            ),
            "batch" => {
                let rows = req["rows"]
                    .as_array()
                    .filter(|a| a.len() <= 256)
                    .ok_or("bad batch")?;
                let mut seen = HashSet::new();
                for r in rows {
                    let id = st(&r["id"]);
                    if !seen.insert(id) {
                        return Err("duplicate batch owner".into());
                    }
                }
                let mut replies = Vec::with_capacity(rows.len());
                let mut bytes = 0;
                for r in rows {
                    // Large saves can always be fetched separately at their new revision.
                    let mut row = r.clone();
                    if bytes >= 2 << 20 {
                        row["view"] = json!(false);
                    }
                    let result = isolate(|| self.one("advance", &row));
                    bytes += st(&result["saveJson"]).len();
                    replies.push(result);
                }
                let mut out = json!({});
                out["rows"] = V::Array(replies);
                Ok(out)
            }
            op => self.one(op, req),
        }
    }
}

pub(crate) fn serve() -> Result<()> {
    let db = catalog()?;
    if db["version"] != "0.13.12" || import::catalog()?["version"] != db["version"] {
        return Err("catalog mismatch".into());
    }
    let mut host = Host {
        db: &db,
        slots: HashMap::new(),
        cache: Decoded::default(),
    };
    let mut input = io::stdin().lock();
    let mut output = io::stdout().lock();
    let mut response = Vec::new();
    let mut line = Vec::new();
    loop {
        line.clear();
        let n = input
            .by_ref()
            .take(LIMIT + 1)
            .read_until(b'\n', &mut line)
            .map_err(|e| e.to_string())?;
        if n == 0 {
            return Ok(());
        }
        let reply = if n as u64 > LIMIT {
            if !line.ends_with(b"\n") {
                input.skip_until(b'\n').map_err(|e| e.to_string())?;
            }
            json!({"error":"line too long"})
        } else {
            isolate(|| {
                let req: V = serde_json::from_slice(&line).map_err(|e| e.to_string())?;
                #[cfg(feature = "keeper-profile")]
                if req["op"] == "stats" {
                    profile::report();
                }
                if req["op"] == "batch" {
                    measure("batch", || host.dispatch(&req))
                } else {
                    host.dispatch(&req)
                }
            })
        };
        response.clear();
        let mut encode = || -> Result<()> {
            serde_json::to_writer(&mut response, &reply).map_err(|e| e.to_string())?;
            response.push(b'\n');
            Ok(())
        };
        let batch = reply["rows"].is_array();
        if batch {
            measure("encodeReply", encode)?
        } else {
            encode()?
        }
        let mut write = || {
            output
                .write_all(&response)
                .and_then(|_| output.flush())
                .map_err(|e| e.to_string())
        };
        if batch {
            measure("pipe", write)?
        } else {
            write()?
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn db() -> &'static V {
        static DB: std::sync::OnceLock<V> = std::sync::OnceLock::new();
        DB.get_or_init(|| catalog().unwrap())
    }
    fn host() -> Host<'static> {
        Host {
            db: db(),
            slots: HashMap::new(),
            cache: Decoded::default(),
        }
    }
    #[test]
    fn edition_and_wireless_fallback_are_atomic() {
        let tables = import::catalog().unwrap();
        assert_eq!(db()["version"], "0.13.12");
        assert_eq!(db()["version"], tables["version"]);
        assert_eq!(entries(&db()["items"]).count(), 4378);
        assert_eq!(entries(&db()["recipes"]).count(), 10557);
        let mut h = host();
        let mut s = db()["initial"].clone();
        s["uid"] = json!(2);
        let mut count = 0;
        for (k, item) in entries(&db()["items"]) {
            if item["wirelessTransmitter"] != true && item["wirelessCharger"] != true {
                continue;
            }
            count += 1;
            assert_eq!(tables["wireless"][k], true);
            s["devices"] = json!([{"id":"d1","type":k,"dim":"overworld","deployed":true,
                "buffer":{},"itemBuffer":{"in":{},"out":{}},"output":"machine","energy":30000}]);
            let raw = s.to_string();
            h.one("load", &json!({"id":k,"saveJson":raw})).unwrap();
            let req = json!({"id":k,"rev":0,"ms":4000,"now":1800000000000u64,"activeChunks":["overworld:0,0"]});
            assert!(h
                .one("advance", &req)
                .unwrap_err()
                .contains("wireless device"));
            assert_eq!(h.slots[k].revision, 0);
            assert_eq!(h.slots[k].raw, raw);
        }
        assert_eq!(count, 10);
    }
    #[test]
    fn cache_limits_never_limit_ownership() {
        let mut h = host();
        let tiny = json!({"version":1,"devices":[],"containers":[],"edges":[]}).to_string();
        for i in 0..MAX_CACHED {
            h.one("load", &json!({"id":i.to_string(),"saveJson":tiny}))
                .unwrap();
        }
        let raw = db()["initial"].to_string();
        h.one("load", &json!({"id":"extra","saveJson":raw}))
            .unwrap();
        assert_eq!(h.slots.len(), MAX_CACHED + 1);
        assert_eq!(h.cache.0.len(), MAX_CACHED);
        assert!(!h.cache.0.contains_key("extra"));
        let step = json!({"id":"extra","rev":0,"ms":10,"now":100,"activeChunks":[],"view":true});
        assert_eq!(h.one("advance", &step).unwrap()["rev"], 1);
        h.one("drop", &json!({"id":"0","rev":0})).unwrap();
        assert!(!h.cache.0.contains_key("0"));
        let mut s = db()["initial"].clone();
        for (i, ext) in [
            json!("z".repeat(MAX_CACHE_BYTES)),
            json!(vec![0; MAX_CACHE_NODES]),
            json!(vec![json!({}); MAX_CACHE_COLLECTIONS]),
        ]
        .into_iter()
        .enumerate()
        {
            s["extension"] = ext;
            let rev = 1 + i * 2;
            h.one(
                "replace",
                &json!({"id":"extra","rev":rev,"saveJson":s.to_string()}),
            )
            .unwrap();
            assert!(!h.cache.0.contains_key("extra"));
            let mut r = step.clone();
            r["rev"] = json!(rev + 1);
            let out = h.one("advance", &r).unwrap();
            let read: V = serde_json::from_str(st(&out["saveJson"])).unwrap();
            assert_eq!(read["extension"], s["extension"]);
        }
    }
    #[test]
    fn failed_hot_step_discards_mutations_and_retry_matches_cold() {
        let mut h = host();
        let raw = include_str!("../../acceptance/preflight/05-mine-loop.json");
        let mut s: V = serde_json::from_str(raw).unwrap();
        s["environment"]["windRemaining"] = json!(0.05);
        s["environment"]["remaining"] = json!(0.05);
        let mut committed = s.to_string();
        h.one("load", &json!({"id":"a","saveJson":committed}))
            .unwrap();
        for (rev, ms) in [1, 49, 4000, 8000, 57, 50, 4000].into_iter().enumerate() {
            let mut step = json!({"id":"a","rev":rev,"ms":ms,"seed":46,"view":true});
            assert!(h.cache.0.contains_key("a"));
            if rev == 2 {
                // This error is raised after advancing the factory and RNG.
                assert_eq!(h.one("advance", &step).unwrap_err(), "missing wall clock");
                assert_eq!(h.slots["a"].revision, rev as u64);
                assert_eq!(h.slots["a"].raw, committed);
                assert!(!h.cache.0.contains_key("a"));
            }
            step["now"] = json!(1800000000000u64 + rev as u64 * 8000);
            let (expected, _) = simulate(&committed, None, h.db, &step).unwrap();
            assert_eq!(h.one("advance", &step).unwrap()["saveJson"], expected);
            committed = expected;
        }
    }
    #[test]
    fn pair_and_replace_never_reuse_an_old_decoded_state() {
        let mut h = host();
        let mut s = db()["initial"].clone();
        for id in ["a", "b"] {
            h.one("load", &json!({"id":id,"saveJson":s.to_string()}))
                .unwrap();
        }
        s["label"] = json!("left");
        let a = json!({"id":"a","rev":0,"saveJson":s.to_string()});
        s["label"] = json!("right");
        let b = json!({"id":"b","rev":0,"saveJson":s.to_string()});
        let mut pair = json!({"op":"pair","source":a,"target":b});
        pair["target"]["saveJson"] = json!("bad");
        assert!(h.dispatch(&pair).is_err());
        assert_eq!(h.slots["a"].revision, 0);
        assert!(h.cache.0["a"].1["label"].is_null());
        pair["target"] = b;
        h.dispatch(&pair).unwrap();
        assert!(h.one("replace", &a).is_err());
        for (id, tag) in [("a", "left"), ("b", "right")] {
            let out = h
                .one(
                    "advance",
                    &json!({"id":id,"rev":1,"ms":4000,"now":100,"activeChunks":[],"view":true}),
                )
                .unwrap();
            let state: V = serde_json::from_str(st(&out["saveJson"])).unwrap();
            assert_eq!(state["label"], tag);
        }
        s["uid"] = json!(0);
        h.one(
            "replace",
            &json!({"id":"a","rev":2,"saveJson":s.to_string()}),
        )
        .unwrap();
        assert!(h.cache.0.contains_key("a"));
        assert!(h
            .one(
                "advance",
                &json!({"id":"a","rev":3,"ms":1,"now":101,"activeChunks":[]})
            )
            .is_err());
        assert_eq!(h.slots["a"].revision, 3);
    }
    #[test]
    fn batch_isolation_and_revision_fence() {
        let db = db();
        let mut h = Host {
            db,
            slots: HashMap::new(),
            cache: Decoded::default(),
        };
        let mut s = db["initial"].clone();
        let mut rows = vec![];
        for id in ["a", "b", "c"] {
            s["groups"] = if id == "b" { json!([{}]) } else { json!([]) };
            let req = json!({"op":"load","id":id,"saveJson":s.to_string()});
            h.dispatch(&req).unwrap();
            assert!(h.dispatch(&req).is_err());
            rows.push(json!({"id":id,"rev":0,"ms":4000,"now":1800000000000u64,"activeChunks":[]}));
        }
        assert!(h
            .dispatch(&json!({"op":"batch","rows":[rows[0],rows[0]]}))
            .is_err());
        let r = h.dispatch(&json!({"op":"batch","rows":rows})).unwrap();
        assert_eq!(r["rows"][0]["rev"], 1);
        assert!(r["rows"][1]["error"].is_string());
        assert_eq!(r["rows"][2]["rev"], 1);
        assert!(h.one("advance", &rows[0]).is_err());
        assert_eq!(h.slots["b"].revision, 0);
        assert_eq!(h.slots["a"].revision, 1);
        assert!(std::ptr::eq(
            import::catalog().unwrap(),
            import::catalog().unwrap()
        ));
    }
    #[test]
    fn time_is_elapsed_only_and_does_not_mint_or_spend() {
        for (balance, rate) in [(0., 1), (32.5, 10)] {
            let mut s = db()["initial"].clone();
            s["timeBottle"] = json!({"seconds":balance,"rate":rate,"totalOffline":500,"seenAt":1,"custom":"keep"});
            let t = 1800000000000u64;
            let step = json!({"ms":1234,"now":t,"activeChunks":[]});
            let (raw, _) = simulate(&s.to_string(), None, db(), &step).unwrap();
            let out = validate::decode(raw.as_bytes(), db()).unwrap();
            assert_eq!(real(&out["environment"]["elapsed"]), 1.234);
            s["timeBottle"]["seenAt"] = json!(t);
            assert_eq!(s["timeBottle"], out["timeBottle"]);
            assert_eq!(out["last"], t);
        }
    }
    #[test]
    fn all_coordinates_run_with_or_without_legacy_chunk_lists_and_manual_pause_survives() {
        let mut s = db()["initial"].clone();
        s["devices"] = json!([{"type":"collector","deployed":true,"id":"d1","dim":"overworld",
            "paused":false,"buffer":{"water":0},"itemBuffer":{"in":{},"out":{}}}]);
        s["uid"] = json!(2);
        s["positions"]["connection:overworld:d1"] = json!({"x":-81,"y":-160});
        let req = json!({"ms":4000,"now":1800000000000u64});
        let (run, _) = simulate(&s.to_string(), None, db(), &req).unwrap();
        for chunks in [
            json!([]),
            json!(["overworld:0,0"]),
            json!(["overworld:-1,0"]),
        ] {
            let mut legacy = req.clone();
            legacy["activeChunks"] = chunks;
            assert_eq!(
                simulate(&s.to_string(), None, db(), &legacy).unwrap().0,
                run
            );
        }
        let mut state = validate::decode(run.as_bytes(), db()).unwrap();
        assert_eq!(state["devices"][0]["buffer"]["water"], 80);
        state["devices"][0]["paused"] = json!(true);
        let (paused, _) = simulate(&state.to_string(), None, db(), &req).unwrap();
        assert_eq!(
            validate::decode(paused.as_bytes(), db()).unwrap()["devices"],
            state["devices"]
        );
    }
}
