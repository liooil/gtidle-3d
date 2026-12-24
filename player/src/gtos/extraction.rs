use super::*;
use crate::factory::Factory;
use std::collections::HashMap;

struct Outlet {
    edge: usize,
    store: usize,
    interval: u64,
    quota: u64,
    credit: u64,
    moved: u64,
}
// Linked furnaces advance in the 20 Hz network exactly once, even if the
// last requested input arrives midway through a call to advance().
pub(super) fn linked_casting(s: &V, d: &V) -> bool {
    arr(&s["edges"]).iter().any(|e| {
        (e["from"] == d["id"] && e["kind"] == "pipe" && e["fluid"] != "lava")
            || (e["to"] == d["id"]
                && (e["kind"] == "item" || (e["kind"] == "pipe" && e["fluid"] == "lava")))
    })
}

#[derive(Default)]
struct FurnaceInputs {
    pumps: Vec<(usize, usize, u64, usize, u64)>, // device, fluid, limit, edge, delivered
    chests: Vec<Outlet>,
    order: Option<(String, usize, u64)>,
    slots: u64,
}

impl FurnaceInputs {
    fn transport(&mut self, d: &mut V, factory: &mut Factory) {
        for (device, fluid, limit, _, moved) in &mut self.pumps {
            let space = 16000u64.saturating_sub(num(&d["buffer"]["lava"]));
            let n = factory.drain_fluid(*device, *fluid, space.min(*limit));
            if n != 0 {
                add_to(&mut d["buffer"], "lava", n);
                *moved += n;
            }
        }
        let Some((name, id, remaining)) = &mut self.order else {
            return;
        };
        for line in &mut self.chests {
            if *remaining == 0 {
                break;
            }
            line.credit += 1;
            if line.credit < line.interval {
                continue;
            }
            line.credit -= line.interval;
            let buf = &mut d["itemBuffer"]["in"];
            let current = num(&buf[name.as_str()]);
            let free = self.slots.saturating_sub(inventory::slots(buf));
            let room = free * 64 + current.div_ceil(64) * 64 - current;
            let count = factory.withdraw_casting_input(
                line.store,
                *id,
                room.min(line.quota).min(*remaining),
            );
            if count > 0 {
                add_to(buf, name, count);
                *remaining -= count;
                line.moved += count;
                if *remaining == 0 {
                    d["casting"].as_object_mut().unwrap().remove("nativeFeed");
                } else {
                    d["casting"]["nativeFeed"]["remaining"] = json!(*remaining);
                }
            }
        }
    }
}
struct WaterTank {
    edge: usize,
    tank: usize,
    capacity: u64,
    limit: u64,
    moved: u64,
}

// The T2 machine plan contains only recipe machines. Miners and rain collectors
// participate in the same pulses but own persistent non-recipe state.
pub(super) struct Extractor {
    inputs: FurnaceInputs,
    index: usize,
    device: V,
    ore: &'static [(String, u64)],
    pipes: Vec<(usize, u64, Option<usize>, String)>,
    produced: V,
    cast: u64,
    outlets: Vec<Outlet>,
    ids: HashMap<&'static str, usize>,
    tanks: Vec<WaterTank>,
    pipe_totals: Vec<(usize, u64)>,
}
pub(super) fn rate(kind: &str) -> Option<(f64, f64)> {
    match kind {
        "lvMiner" => Some((8., 8.)),
        "mvMiner" => Some((4., 32.)),
        "hvMiner" => Some((2., 128.)),
        _ => None,
    }
}
impl Game<'_> {
    // Only the embedded dimension tables define ore order and weights. Keep
    // their original iteration order for the seeded RNG. Item indexes below
    // still belong to each individual factory.
    fn mineral_table(&self, dim: &str) -> &'static [(String, u64)] {
        type Tables = HashMap<String, Vec<(String, u64)>>;
        static TABLES: std::sync::OnceLock<Tables> = std::sync::OnceLock::new();
        TABLES
            .get_or_init(|| {
                entries(&self.db["dims"])
                    .map(|(id, spec)| {
                        let mut ore: Vec<(String, u64)> = vec![];
                        for (_, p) in entries(&spec["pools"]).filter(|(_, p)| p["ore"] == true) {
                            for row in arr(&p["table"]) {
                                let k = st(&row[0]);
                                let item = &self.db["items"][k];
                                if (!id_in(&p["mineralItems"], k) && k != "aluminiumGravelOre")
                                    || ["mob", "fluid", "tool", "device", "container"]
                                        .iter()
                                        .any(|&flag| item[flag] == true)
                                {
                                    continue;
                                }
                                if let Some((_, n)) = ore.iter_mut().find(|(id, _)| id == k) {
                                    *n += num(&row[1])
                                } else {
                                    ore.push((k.to_owned(), num(&row[1])))
                                }
                            }
                        }
                        (id.clone(), ore)
                    })
                    .collect()
            })
            .get(dim)
            .map(Vec::as_slice)
            .unwrap_or_default()
    }
    pub(super) fn extractors(&self, save: &crate::import::Context) -> Vec<Extractor> {
        let devices = arr(&self.s["devices"]);
        devices
            .iter()
            .enumerate()
            .filter(|(_, d)| {
                d["deployed"] == true
                    && d["paused"] != true
                    && (matches!(st(&d["type"]), "collector" | "trashGas" | "trashFluid")
                        || rate(st(&d["type"])).is_some()
                        || d["casting"]["version"] == 3 && linked_casting(&self.s, d))
            })
            .map(|(index, d)| {
                let ore = if rate(st(&d["type"])).is_some() {
                    self.mineral_table(st(&d["dim"]))
                } else {
                    &[]
                };
                let trash = matches!(st(&d["type"]), "trashGas" | "trashFluid");
                let selection =
                    d["config"]["fluid"]
                        .as_str()
                        .unwrap_or(if d["type"] == "trashGas" {
                            "steam"
                        } else {
                            "water"
                        });
                let mut outlets = Vec::new();
                let mut tanks = Vec::new();
                let mut pipe_totals = Vec::new();
                let ids = ore
                    .iter()
                    .filter_map(|(k, _)| save.item_index(k).map(|id| (k.as_str(), id)))
                    .collect();
                let mut inputs = FurnaceInputs::default();
                if d["casting"]["version"] == 3 {
                    let feed = &d["casting"]["nativeFeed"];
                    let name = st(&feed["item"]);
                    inputs.order = save
                        .item_index(name)
                        .map(|id| (name.to_owned(), id, num(&feed["remaining"])));
                    inputs.slots = num(&self.db["items"][st(&d["type"])]["itemSlots"]["in"]);
                }
                let pipes = arr(&self.s["edges"])
                    .iter()
                    .enumerate()
                    .filter(|(_, e)| {
                        e["reverse"] != true
                            && e["filter"].is_null()
                            && entries(&d["portFilters"]).next().is_none()
                    })
                    .filter_map(|(edge, e)| {
                        if e["to"] == d["id"] && d["casting"]["version"] == 3 {
                            let material = &self.db["materials"][st(&e["material"])];
                            let source = |s: &V| {
                                s["id"] == e["from"]
                                    && s["deployed"] == true
                                    && s["dim"] == d["dim"]
                                    && entries(&s["portFilters"]).next().is_none()
                            };
                            if e["kind"] == "pipe"
                                && e["fluid"] == "lava"
                                && e["toPort"] == "lavaIn"
                                && e["fromPort"] == "lavaOut"
                            {
                                let (pump, src) = devices
                                    .iter()
                                    .enumerate()
                                    .find(|(_, p)| source(p) && p["type"] == "pumpLV")?;
                                let valve = src["config"]["hydraulicValve"]
                                    .as_f64()
                                    .unwrap_or(1.)
                                    .min(d["config"]["hydraulicValve"].as_f64().unwrap_or(1.))
                                    .clamp(0., 1.);
                                let limit =
                                    (real(&material["capacity"]) * valve / 20.).floor() as u64;
                                inputs
                                    .pumps
                                    .push((pump, save.item_index("lava")?, limit, edge, 0));
                            } else if e["kind"] == "item" && inputs.order.is_some() {
                                let chest =
                                    arr(&self.s["containers"]).iter().find(|c| source(c))?;
                                let store = save.store_index(st(&chest["id"]))?;
                                let interval = (real(&material["interval"]) * 20.).round() as u64;
                                if interval > 0 {
                                    let credit =
                                        ((real(&e["credit"]) * 20.).round() as u64).min(interval);
                                    inputs.chests.push(Outlet {
                                        edge,
                                        store,
                                        interval,
                                        quota: num(&material["stacks"]) * 64,
                                        credit,
                                        moved: 0,
                                    });
                                }
                            }
                            return None;
                        }
                        if e["from"] == d["id"] {
                            let mat = &self.db["materials"][st(&e["material"])];
                            if let Some(c) = arr(&self.s["containers"]).iter().find(|c| {
                                c["id"] == e["to"]
                                    && c["deployed"] == true
                                    && c["dim"] == d["dim"]
                                    && entries(&c["portFilters"]).next().is_none()
                            }) {
                                if e["kind"] == "item" && rate(st(&d["type"])).is_some() {
                                    let store = save.store_index(st(&e["to"]))?;
                                    let interval = (real(&mat["interval"]) * 20.).round() as u64;
                                    if interval > 0 {
                                        outlets.push(Outlet {
                                            edge,
                                            store,
                                            interval,
                                            quota: num(&mat["stacks"]) * 64,
                                            credit: ((real(&e["credit"]) * 20.).round() as u64)
                                                .min(interval),
                                            moved: 0,
                                        });
                                    }
                                } else if d["type"] == "collector"
                                    && e["kind"] == "pipe"
                                    && e["fluid"] == "water"
                                {
                                    let (tank, capacity) = save.tank(st(&c["id"]), "water")?;
                                    let valve = d["config"]["hydraulicValve"]
                                        .as_f64()
                                        .unwrap_or(1.)
                                        .min(c["config"]["hydraulicValve"].as_f64().unwrap_or(1.));
                                    tanks.push(WaterTank {
                                        edge,
                                        tank,
                                        capacity,
                                        limit: (real(&mat["capacity"]) * valve / 20.) as u64,
                                        moved: 0,
                                    });
                                }
                                return None;
                            }
                        }
                        if e["kind"] != "pipe"
                            || !(if trash {
                                e["to"] == d["id"] && e["fluid"] == selection
                            } else {
                                e["from"] == d["id"]
                                    && (e["fluid"] == "water" || d["casting"]["version"] == 3)
                            })
                        {
                            return None;
                        }
                        let dest = devices.iter().position(|b| {
                            b["id"] == e[if trash { "from" } else { "to" }]
                                && entries(&b["portFilters"]).next().is_none()
                        })?;
                        let cap = num(&self.db["materials"][st(&e["material"])]["capacity"]);
                        let valve = d["config"]["hydraulicValve"].as_f64().unwrap_or(1.).min(
                            devices[dest]["config"]["hydraulicValve"]
                                .as_f64()
                                .unwrap_or(1.),
                        );
                        let fluid = st(&e["fluid"]);
                        pipe_totals.push((edge, 0));
                        Some((
                            dest,
                            (cap as f64 * valve / 20.).floor() as u64,
                            save.item_index(fluid),
                            st(&self.db["molten"][fluid]).into(),
                        ))
                    })
                    .collect();
                Extractor {
                    inputs,
                    index,
                    device: d.clone(),
                    ore,
                    pipes,
                    produced: json!({}),
                    cast: 0,
                    outlets,
                    ids,
                    tanks,
                    pipe_totals,
                }
            })
            .collect()
    }
}
// IndexMut allocates a fresh key even when overwriting a field. The 20 Hz
// loop mostly updates existing fields. Keep insertion semantics on misses.
fn field<'a>(v: &'a mut V, key: &str) -> &'a mut V {
    if v.get(key).is_some() {
        v.get_mut(key).unwrap()
    } else {
        &mut v[key]
    }
}
fn status(d: &mut V, text: &str) {
    if d["status"] != text {
        d["status"] = json!(text);
    }
}
impl Extractor {
    pub(super) fn routes(&self) -> impl Iterator<Item = usize> + '_ {
        self.inputs
            .pumps
            .iter()
            .map(|p| p.3)
            .chain(
                self.outlets
                    .iter()
                    .chain(&self.inputs.chests)
                    .map(|o| o.edge),
            )
            .chain(self.tanks.iter().map(|t| t.edge))
            .chain(self.pipe_totals.iter().map(|p| p.0))
    }
    fn tick(&mut self, game: &mut Game, factory: &mut Factory) -> Result<()> {
        let d = &mut self.device;
        if matches!(st(&d["type"]), "trashGas" | "trashFluid") {
            for ((idx, limit, fluid, _), (_, moved)) in self.pipes.iter().zip(&mut self.pipe_totals)
            {
                if let Some(id) = fluid {
                    let n = factory.drain_fluid(*idx, *id, *limit);
                    *moved += n;
                    if n > 0 {
                        d["voided"] = json!((num(&d["voided"]) + n).min(1_000_000_000_000));
                        d["status"] = json!("销毁已开启")
                    }
                }
            }
            return Ok(());
        }
        if d["type"] == "collector" {
            let rate = if d["dim"] == "overworld" {
                match st(&game.s["environment"]["weather"]) {
                    "clear" => 20.,
                    "rain" => 100.,
                    "thunder" => 150.,
                    _ => 0.,
                }
            } else {
                0.
            };
            let total = real(&d["fluidWork"]["collectorWater"]) + rate / 20.;
            *field(field(d, "fluidWork"), "collectorWater") = json!(total.fract());
            let mut stored = (num(&d["buffer"]["water"]) + total.floor() as u64).min(16000);
            for (&(idx, limit, fluid, _), (_, moved)) in
                self.pipes.iter().zip(&mut self.pipe_totals)
            {
                let q = stored.min(limit);
                let sent = factory.pump_water(idx, q);
                let n = if sent > 0 {
                    sent
                } else {
                    fluid.map_or(0, |id| factory.feed_fluid(idx, id, q))
                };
                stored -= n;
                *moved += n;
            }
            for t in &mut self.tanks {
                let n = factory.receive_water(t.tank, t.capacity, stored.min(t.limit));
                stored -= n;
                t.moved += n;
            }
            *field(field(d, "buffer"), "water") = json!(stored);
            return Ok(());
        }
        if d["casting"]["version"] == 3 {
            self.inputs.transport(d, factory);
            let c = &d["casting"];
            if arr(&c["heat"]).iter().any(|v| !v.is_null())
                || arr(&c["stations"])
                    .iter()
                    .any(|p| p["job"].is_object() || p["auto"] == true)
                || entries(&d["itemBuffer"]["in"]).any(|(_, n)| num(n) > 0)
            {
                self.cast += casting::tick(game.db, d, 0.05)?;
            }
            let c = &mut d["casting"];
            for ((target, limit, fluid, key), (_, moved)) in
                self.pipes.iter().zip(&mut self.pipe_totals)
            {
                let Some(id) = fluid else { continue };
                if c["order"][0] != key.as_str() {
                    continue;
                }
                let amount = num(&c["molten"][key]);
                let sent = factory.feed_fluid(*target, *id, amount.min(*limit));
                *moved += sent;
                if sent > 0 {
                    c["molten"][key] = json!(amount - sent);
                    if sent == amount {
                        list(&mut c["order"])?.remove(0);
                    }
                }
            }
            return Ok(());
        }
        let Some((seconds, eut)) = rate(st(&d["type"])) else {
            return Ok(());
        };
        for out in &mut self.outlets {
            out.credit += 1;
            if out.credit < out.interval {
                continue;
            }
            out.credit -= out.interval;
            let mut left = out.quota;
            for (name, n) in d["itemBuffer"]["out"]
                .as_object_mut()
                .ok_or("矿机输出错误")?
            {
                if left == 0 {
                    break;
                }
                if num(n) == 0 {
                    continue;
                }
                if let Some(&item) = self.ids.get(name.as_str()) {
                    let q = factory.receive_ore(out.store, item, left.min(num(n)));
                    *n = json!(num(n) - q);
                    left -= q;
                    out.moved += q;
                }
            }
        }
        if num(&d["itemBuffer"]["in"]["miningPipe"]) == 0 || self.ore.is_empty() {
            status(d, "等待钻杆或矿源");
            return Ok(());
        }
        let limit = num(&game.db["items"][st(&d["type"])]["itemSlots"]["out"]);
        if d["mining"].is_null() {
            if factory.device_energy(self.index) < 1e-8 {
                status(d, "等待供电");
                return Ok(());
            }
            let out = &d["itemBuffer"]["out"];
            if inventory::slots(out) >= limit
                && entries(out).all(|(_, n)| num(n).is_multiple_of(64))
            {
                status(d, "等待出料");
                return Ok(());
            }
            let mut roll = game.random() * self.ore.iter().map(|(_, n)| n).sum::<u64>() as f64;
            let (item, _) = self
                .ore
                .iter()
                .find(|(_, w)| {
                    roll -= *w as f64;
                    roll < 0.
                })
                .ok_or("矿藏表无效")?;
            let n = if item == "redstone" {
                4 + (game.random() * 2.) as u64
            } else {
                1
            };
            d["mining"] = json!({"item":item,"n":n,"remaining":seconds,"total":seconds});
        }
        let job = &d["mining"];
        let item = st(&job["item"]);
        let n = num(&job["n"]);
        if !self.ore.iter().any(|(id, _)| id == item)
            || real(&job["total"]) != seconds
            || !(0.0..=seconds).contains(&real(&job["remaining"]))
            || if item == "redstone" {
                !matches!(n, 4 | 5)
            } else {
                n != 1
            }
        {
            return Err("采矿任务无效".into());
        }
        let out = &d["itemBuffer"]["out"];
        let old = num(&out[item]);
        if inventory::slots(out) - old.div_ceil(64) + (old + n).div_ceil(64) > limit {
            status(d, "等待出料");
            return Ok(());
        }
        let time = real(&job["remaining"]);
        let energy = factory.drill_energy(self.index, time.min(0.05) * 20. * eut);
        let remaining = (time - energy / (20. * eut)).max(0.);
        if remaining < 1e-8 {
            let item = item.to_owned();
            add_to(d, "nativeMined", 1);
            add_to(&mut d["itemBuffer"]["out"], &item, n);
            add_to(&mut self.produced, &item, n);
            d.as_object_mut().ok_or("采矿机错误")?.remove("mining");
            d["progress"] = json!(0);
        } else {
            *field(field(d, "mining"), "remaining") = json!(remaining);
            *field(d, "progress") = json!(1. - remaining / seconds)
        }
        status(
            d,
            if energy > 0. {
                "采矿中"
            } else {
                "等待供电"
            },
        );
        Ok(())
    }
    pub(super) fn finish(mut self, s: &mut V) {
        for (_, _, _, edge, n) in self.inputs.pumps {
            if n > 0 {
                add_to(&mut s["edges"][edge], "nativeMoved", n)
            }
        }
        for outlet in self.outlets.into_iter().chain(self.inputs.chests) {
            let e = &mut s["edges"][outlet.edge];
            e["credit"] = json!(outlet.credit as f64 / 20.);
            if outlet.moved > 0 {
                add_to(e, "nativeMoved", outlet.moved)
            }
        }
        for (edge, n) in self
            .pipe_totals
            .into_iter()
            .chain(self.tanks.into_iter().map(|t| (t.edge, t.moved)))
        {
            if n > 0 {
                add_to(&mut s["edges"][edge], "nativeMoved", n)
            }
        }
        if self.cast > 0 {
            add_to(&mut s["stats"], "crafted", self.cast)
        }
        self.device["energy"] = s["devices"][self.index]["energy"].clone();
        s["devices"][self.index] = self.device;
        for (k, n) in entries(&self.produced) {
            add_to(&mut s["history"], k, num(n))
        }
    }
}
pub(super) fn advance(
    game: &mut Game,
    ext: &mut [Extractor],
    factory: &mut Factory,
    n: u32,
) -> Result<()> {
    if ext.is_empty() || n == 0 {
        factory.advance(n);
        return Ok(());
    }
    // Collectors read weather, but never its countdown. Keep inert pulses in
    // registers, including their exact 50 ms rounding. Run the original event
    // code at the original pulse, after all the extractor RNG draws.
    let read = |e: &V| {
        (
            real(&e["elapsed"]),
            real(&e["remaining"]),
            real(&e["windRemaining"]),
        )
    };
    let write = |e: &mut V, (elapsed, weather, wind): (f64, f64, f64)| {
        e["elapsed"] = json!(elapsed);
        e["remaining"] = json!(weather);
        e["windRemaining"] = json!(wind);
    };
    let (mut elapsed, mut weather, mut wind) = read(&game.s["environment"]);
    for _ in 0..n {
        for e in ext.iter_mut() {
            e.tick(game, factory)?
        }
        factory.advance(1);
        if weather > 0.05 && wind > 0.05 {
            elapsed += 0.05;
            weather -= 0.05;
            wind -= 0.05;
        } else {
            write(&mut game.s["environment"], (elapsed, weather, wind));
            game.environment(0.05);
            (elapsed, weather, wind) = read(&game.s["environment"]);
        }
    }
    write(&mut game.s["environment"], (elapsed, weather, wind));
    Ok(())
}
