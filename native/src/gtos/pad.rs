//! Physical launch pads. Keep the obsolete flight ledger separate.
use super::*;

fn profile(dim: &str, tier: u64) -> (u64, u64) {
    let thin = tier <= 3 && !matches!(dim, "overworld" | "mars" | "venus");
    let factor = match dim {
        "overworld" => 1.,
        "moon" => 0.7,
        "mars" => 0.9,
        _ => 0.8,
    };
    let step = ((if tier == 1 { 3.0_f64 } else { 2. }) / factor).floor() as u64;
    let ceiling = if matches!(dim, "overworld" | "moon" | "mars") {
        1200.
    } else {
        800.
    };
    let speed = match tier {
        1 => 1.,
        2 => 2.,
        _ => 2.5,
    };
    let cap = match (thin, tier) {
        (true, 1) => 1.6,
        (true, 2) => 1.8,
        (true, 3) => 2.,
        (false, 2) => 1.2,
        (false, 3) => 1.4,
        _ => 1.,
    };
    let rate = if thin { 1.2_f64 / 150. } else { 1. / 150. };
    for t in 1..=2000 {
        let n = (t as f64).min((cap / rate).floor());
        if 64. + speed * (rate * n * (n + 1.) / 2. + cap * (t as f64 - n)) > ceiling {
            return (t, step);
        }
    }
    unreachable!()
}
fn target(db: &V, id: &str) -> Result<u64> {
    if id == "overworld" {
        Ok(1)
    } else {
        Ok(num(&orbit::route(db, id)?["tier"]))
    }
}
fn clear(d: &V) -> bool {
    !entries(&d["buffer"])
        .chain(entries(&d["itemBuffer"]["out"]))
        .any(|(_, q)| real(q) > 0.)
}
fn attached(s: &V, id: &V) -> bool {
    arr(&s["edges"])
        .iter()
        .any(|e| e["from"] == *id || e["to"] == *id)
        || arr(&s["groups"])
            .iter()
            .any(|g| id_in(&g["members"], st(id)))
}
pub(super) fn check_transit(s: &V, db: &V) -> Result<()> {
    let t = &s["space"]["transit"];
    if t.is_null() {
        return Ok(());
    }
    let v = orbit::vehicle(db, num(&t["tier"]))?;
    let (ticks, step) = profile(st(&t["from"]), num(&t["tier"]));
    let n = num(&t["elapsed"]);
    let initial = num(&t["initialFuel"]);
    let landed = t["phase"] == "landed";
    if !matches!(st(&t["phase"]), "countdown" | "ascent" | "landed")
        || n > 40
        || landed != (n == 40)
        || t["from"] == t["to"]
        || target(db, st(&t["to"]))? > num(&v["tier"])
        || s["orbit"]["playerPlanet"] != t[if landed { "to" } else { "from" }]
        || !id_in(&v["fuels"], st(&t["fuelId"]))
        || initial < num(&v["fuelCost"])
        || initial > num(&v["tank"])
        || t["ascentTicks"] != ticks
        || t["burn"] != ticks / step * 5
        || t["ticks"] != n * ticks / 40
        || t["fuel"] != initial.saturating_sub(n * ticks / 40 / step * 5)
        || num(&t["countdown"]) > 400
        || (t["phase"] == "countdown") != (num(&t["countdown"]) > 0)
        || !t["x"].is_i64()
        || !t["y"].is_i64()
    {
        return Err("实体飞行记录无效".into());
    }
    Ok(())
}
impl Game<'_> {
    fn pad_index(&self, id: &str) -> Result<usize> {
        arr(&self.s["devices"])
            .iter()
            .position(|d| {
                d["id"] == id
                    && self.local(d)
                    && matches!(st(&d["type"]), "launchStation" | "rocketLander")
            })
            .ok_or("请在发射台或降落仓所在维度操作".into())
    }
    fn pad_pay(&mut self, key: &str, n: u64) -> Result<()> {
        let o = &mut self.s["orbit"];
        let from_stock = if self.dim == "overworld" {
            num(&o["stock"][key]).min(n)
        } else {
            0
        };
        if from_stock > 0 {
            let left = num(&o["stock"][key]) - from_stock;
            if left == 0 {
                o["stock"].as_object_mut().unwrap().remove(key);
            } else {
                o["stock"][key] = json!(left)
            }
        }
        add_to(o, "revision", 1);
        if n > from_stock {
            self.consume(key, n - from_stock)?
        }
        Ok(())
    }
    fn new_pad(&mut self, kind: &str, dim: &str) -> Result<usize> {
        let id = self.uid("d");
        let d = json!({"id":id,"type":kind,"dim":dim,"deployed":true,"storage":null,"paused":false,"buffer":{"steam":0,"water":0},"itemBuffer":{"in":{},"out":{}},"order":null,"energy":0,"progress":0,"output":"machine","queue":[]});
        let ds = list(&mut self.s["devices"])?;
        if ds.len() >= 10000 {
            return Err("设备数上限".into());
        }
        ds.push(d);
        Ok(ds.len() - 1)
    }
    fn retire_pad(&mut self, i: usize) -> Result<()> {
        let id = self.s["devices"][i]["id"].clone();
        if attached(&self.s, &id) {
            return Err("请先断开管线和设备组".into());
        }
        let key = self.position_key(&self.s["devices"][i]);
        self.s["positions"].as_object_mut().unwrap().remove(&key);
        list(&mut self.s["devices"])?.remove(i);
        Ok(())
    }
    pub(super) fn pad(&mut self, cmd: &str, a: &[&str]) -> Result<String> {
        let db = self.db;
        let t = &self.s["space"]["transit"];
        if cmd == "pad-info" {
            arity(a, 1, 1)?;
            let d = &self.s["devices"][self.pad_index(a[0])?];
            return Ok(format!("{d} {t}"));
        }
        if cmd == "land" {
            arity(a, 1, 1)?;
            if t["phase"] != "landed" || t["landedId"] != a[0] {
                return Err("着陆尚未完成".into());
            }
            self.pad_index(a[0])?;
            self.s["space"].as_object_mut().unwrap().remove("transit");
            return Ok(format!("着陆 {}", self.dim));
        }
        if !t.is_null() || matches!(st(&self.s["space"]["phase"]), "countdown" | "ascent") {
            return Err("飞行尚未结束".into());
        }
        if self.dim != self.s["orbit"]["playerPlanet"] {
            return Err("不在可发射星体".into());
        }
        if cmd == "pad-build" {
            arity(a, 0, 0)?;
            target(db, &self.dim)?;
            if self.s["space"].is_null() {
                self.s["space"] = db["initialSpace"].clone()
            }
            self.pad_pay("launchPad", 9)?;
            let i = self.new_pad("launchStation", &self.dim.clone())?;
            let d = &mut self.s["devices"][i];
            d["structureId"] = json!("launchStation");
            d["destination"] = json!(if self.dim == "overworld" {
                "moon"
            } else {
                "overworld"
            });
            d["status"] = json!("等待安装火箭");
            self.place(("devices", i), None)?;
            add_to(&mut self.s["history"], "launchStation", 1);
            self.s["features"]["stars"] = json!(true);
            return Ok(st(&self.s["devices"][i]["id"]).into());
        }
        arity(a, 2, 3)?;
        let id = a[0];
        let op = a[1];
        let key = a.get(2).copied().unwrap_or("");
        let i = self.pad_index(id)?;
        let d = &self.s["devices"][i];
        let lander = d["type"] == "rocketLander";
        let vehicle = arr(&db["routes"])
            .iter()
            .find(|v| num(&d["itemBuffer"]["in"][st(&v["rocket"])]) > 0);
        let fluid = entries(&d["buffer"])
            .find(|(_, n)| num(n) > 0)
            .map(|(k, _)| k.clone())
            .unwrap_or_default();
        if op == "take" {
            let side = if lander { "out" } else { "in" };
            let liquid = db["items"][key]["fluid"] == true;
            let n = num(if liquid {
                &d["buffer"][key]
            } else {
                &d["itemBuffer"][side][key]
            });
            if n == 0 || db["items"][key].is_null() {
                return Err("无可取物资".into());
            }
            let history = self.s["history"].clone();
            let mut trial = self.clone();
            if let Err(e) = trial.receive_cargo(key, n) {
                if !liquid || self.dim != "overworld" || self.s["space"]["moonLanded"] != true {
                    return Err(e);
                }
                add_to(&mut self.s["orbit"]["stock"], key, n);
                add_to(&mut self.s["orbit"], "revision", 1)
            } else {
                *self = trial;
                self.s["history"] = history;
            }
            let d = &mut self.s["devices"][i];
            (if liquid {
                &mut d["buffer"]
            } else {
                &mut d["itemBuffer"][side]
            })
            .as_object_mut()
            .unwrap()
            .remove(key);
            if lander && clear(d) {
                self.retire_pad(i)?
            }
            return Ok(format!("{key} × {n}"));
        }
        if lander {
            return Err("降落仓仅可取出".into());
        }
        match op {
            "destination" if key != self.dim => {
                target(db, key)?;
                self.s["devices"][i]["destination"] = json!(key)
            }
            "install" if vehicle.is_none() => {
                let v = arr(&db["routes"])
                    .iter()
                    .find(|v| v["rocket"] == key)
                    .ok_or("未知火箭")?;
                if !fluid.is_empty()
                    && (!id_in(&v["fuels"], &fluid) || num(&d["buffer"][&fluid]) > num(&v["tank"]))
                {
                    return Err("燃料不兼容".into());
                }
                self.pad_pay(key, 1)?;
                let i = self.pad_index(id)?;
                self.s["devices"][i]["itemBuffer"]["in"][key] = json!(1);
            }
            "fuel" | "roundtrip" | "launch" => {
                let v = vehicle.ok_or("需先安装火箭")?;
                let tier = num(&v["tier"]);
                let (ticks, step) = profile(&self.dim, tier);
                let burn = ticks / step * 5;
                let cost = num(&v["fuelCost"]);
                let fuel = num(&d["buffer"][&fluid]);
                if op == "launch" {
                    let to = st(&d["destination"]);
                    let p = &self.s["positions"][self.position_key(d)];
                    if d["paused"] == true
                        || target(db, to)? > tier
                        || to == self.dim
                        || fuel < cost
                        || fuel > num(&v["tank"])
                        || !id_in(&v["fuels"], &fluid)
                        || !p["x"].is_i64()
                        || !p["y"].is_i64()
                        || attached(&self.s, &d["id"])
                    {
                        return Err("检查目标、燃料、位置及管线".into());
                    }
                    self.s["space"]["transit"] = json!({"id":id,"from":self.dim,"to":to,"x":p["x"],"y":p["y"],"tier":tier,"fuelId":fluid,"fuel":fuel,"initialFuel":fuel,"phase":"countdown","countdown":400,"elapsed":0,"ticks":0,"fraction":0,"ascentTicks":ticks,"burn":burn});
                    self.s["devices"][i]["status"] = json!("发射倒计时");
                } else {
                    let goal = if op == "roundtrip" && d["destination"] != "overworld" {
                        cost + burn
                    } else {
                        cost
                    };
                    if !id_in(&v["fuels"], key)
                        || (!fluid.is_empty() && key != fluid)
                        || goal > num(&v["tank"])
                        || goal <= fuel
                    {
                        return Err("油箱不兼容或已足量".into());
                    }
                    let mut left = goal - fuel;
                    if self.dim != "overworld" {
                        for j in (0..arr(&self.s["devices"]).len()).rev() {
                            let l = &mut self.s["devices"][j];
                            if l["type"] != "rocketLander"
                                || l["dim"] != self.dim
                                || l["deployed"] != true
                            {
                                continue;
                            }
                            let have = num(&l["buffer"][key]);
                            let q = have.min(left);
                            if q == 0 {
                                continue;
                            }
                            l["buffer"][key] = json!(have - q);
                            left -= q;
                            if clear(l) {
                                self.retire_pad(j)?
                            }
                        }
                    }
                    if left > 0 {
                        self.pad_pay(key, left)?;
                    }
                    let i = self.pad_index(id)?;
                    self.s["devices"][i]["buffer"][key] = json!(goal);
                }
            }
            _ => return Err("pad ID destination|install|roundtrip|fuel|launch|take [物资]".into()),
        }
        Ok(format!("{id} {op} {key}"))
    }

    // Preserve factory indices during a tick batch. Only remove the retired card
    // after the compiled context has written its buffers back to the snapshot.
    pub(super) fn cleanup_launch(&mut self) -> Result<()> {
        if let Some(id) = self
            .s
            .as_object_mut()
            .unwrap()
            .remove("nativeRetiredLaunch")
        {
            let i = arr(&self.s["devices"])
                .iter()
                .position(|d| d["type"] == "launchStation" && d["id"] == id)
                .ok_or("发射台不存在")?;
            let origin = self.s["devices"][i]["dim"].clone();
            self.s["positions"]
                .as_object_mut()
                .unwrap()
                .remove(&format!(
                    "connection:{}:{}",
                    st(&origin),
                    st(&id)
                ));
            list(&mut self.s["devices"])?.remove(i);
        }
        Ok(())
    }
    pub(super) fn pad_tick(&mut self, dt: f64) -> Result<()> {
        let mut t = self.s["space"]["transit"].take();
        if t["phase"] == "landed" {
            self.s["space"]["transit"] = t;
            return Ok(());
        }
        let ticks = real(&t["fraction"]) + dt * 20.;
        t["fraction"] = json!(ticks.fract());
        let mut n = ticks.floor() as u64;
        let tier = num(&t["tier"]);
        let v = orbit::vehicle(self.db, tier)?;
        if t["phase"] == "countdown" {
            let id = st(&t["id"]);
            let i = self.pad_index(id)?;
            let d = &self.s["devices"][i];
            let p = &self.s["positions"][self.position_key(d)];
            if d["paused"] == true
                || d["type"] != "launchStation"
                || attached(&self.s, &d["id"])
                || p["x"] != t["x"]
                || p["y"] != t["y"]
                || d["itemBuffer"]["in"][st(&v["rocket"])] != 1
                || d["buffer"][st(&t["fuelId"])] != t["initialFuel"]
            {
                self.s["space"].as_object_mut().unwrap().remove("transit");
                return Ok(());
            }
            let remaining = num(&t["countdown"]);
            let spent = n.min(remaining);
            n -= spent;
            t["countdown"] = json!(remaining - spent);
            if remaining == spent {
                self.s["nativeRetiredLaunch"] = t["id"].clone();
                t["phase"] = json!("ascent")
            }
        }
        if n > 0 {
            let elapsed = (num(&t["elapsed"]) + n).min(40);
            let (total, step) = profile(st(&t["from"]), tier);
            let k = elapsed * total / 40;
            let fuel = num(&t["initialFuel"])
                .checked_sub(k / step * 5)
                .ok_or("燃料不足")?;
            t["elapsed"] = json!(elapsed);
            t["ticks"] = json!(k);
            t["fuel"] = json!(fuel);
            if elapsed == 40 {
                let to = st(&t["to"]).to_owned();
                let i = self.new_pad("rocketLander", &to)?;
                let l = &mut self.s["devices"][i];
                l["itemBuffer"]["out"] = json!({"launchPad":9,(st(&v["rocket"])):1});
                l["originDim"] = t["from"].clone();
                l["flightTier"] = json!(tier);
                l["status"] = json!("已着陆");
                if fuel > 0 {
                    l["buffer"][st(&t["fuelId"])] = json!(fuel)
                }
                t["landedId"] = l["id"].clone();
                t["phase"] = json!("landed");
                t["fraction"] = json!(0);
                let size = &self.db["items"]["rocketLander"]["size"];
                let (x, y, w, h) = (
                    t["x"].as_i64().ok_or("x")?,
                    t["y"].as_i64().ok_or("y")?,
                    num(&size["width"]) as i64,
                    num(&size["height"]) as i64,
                );
                let b = &mut self.s["boardBounds"][&to];
                for (key, m, low) in [
                    ("left", x, true),
                    ("top", y, true),
                    ("right", x + w, false),
                    ("bottom", y + h, false),
                ] {
                    let old = b[key].as_i64().ok_or("缺少画布边界")?;
                    b[key] = json!(if low { old.min(m) } else { old.max(m) })
                }
                self.s["positions"][format!("connection:{to}:{}", st(&t["landedId"]))] =
                    json!({"x":x,"y":y,"w":w,"h":h,"fitted":true});
                let f = &mut self.s["space"];
                f["hasLanders"] = json!(true);
                if to != "overworld" {
                    f["landed"][&to] = json!(true);
                    f["lastLanded"] = json!(to)
                }
                if to == "moon" {
                    f["moonLanded"] = json!(true);
                    self.s["quests"]["moonLanding"] = json!(true)
                }
                if !id_in(&self.s["visited"], &to) {
                    list(&mut self.s["visited"])?.push(json!(to))
                }
                self.s["orbit"]["playerPlanet"] = json!(to);
                self.dim = to;
            }
        }
        self.s["space"]["transit"] = t;
        Ok(())
    }
}
