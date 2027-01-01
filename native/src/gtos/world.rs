//! One owner for the live factory and the GTOS state outside its indexed plan.
use super::*;
use crate::{factory::Factory, import};
use std::time::{Duration, Instant};

use super::clock::TICK;
const SECONDS: f64 = TICK.as_millis() as f64 / 1000.;

struct Environment {
    elapsed: Duration,
    weather: Duration,
    wind: Duration,
}

impl Environment {
    fn read(e: &V) -> Result<Self> {
        let time = |key: &str| {
            Duration::try_from_secs_f64(real(&e[key]).max(0.))
                .map_err(|_| format!("环境时间无效 {key}"))
        };
        Ok(Self {
            elapsed: time("elapsed")?,
            weather: time("remaining")?,
            wind: time("windRemaining")?,
        })
    }

    fn tick(&mut self, game: &mut Game) {
        // Collectors have already sampled the old weather. Resolve events at
        // their precise offset inside this pulse, wind first on equal times.
        let mut left = TICK;
        while self.wind.min(self.weather) <= left {
            let dt = self.wind.min(self.weather);
            self.elapsed += dt;
            self.wind -= dt;
            self.weather -= dt;
            left -= dt;
            let mut e = game.s["environment"].take();
            if self.wind.is_zero() {
                game.wind_event(&mut e);
                self.wind = Duration::from_millis(6400);
            }
            if self.weather.is_zero() {
                let seconds = game.weather_event(&mut e, self.elapsed.as_secs_f64());
                self.weather = Duration::from_secs(seconds as u64);
            }
            game.s["environment"] = e;
        }
        self.elapsed += left;
        self.wind -= left;
        self.weather -= left;
    }

    fn write(&self, e: &mut V) {
        e["elapsed"] = json!(self.elapsed.as_secs_f64());
        e["remaining"] = json!(self.weather.as_secs_f64());
        e["windRemaining"] = json!(self.wind.as_secs_f64());
    }
}

pub(super) struct World<'a> {
    // Factory-owned balances and counters stay at their import baseline in
    // game. Only independent state (jobs, flight, etc.) is mutated in place.
    game: Game<'a>,
    factory: Factory,
    context: import::Context,
    coverage: V,
    environment: Environment,
    extractors: Vec<extraction::Extractor>,
    blasts: Vec<usize>,
    finite_boilers: Vec<usize>,
    casting: Vec<usize>,
    destinations: Vec<(String, String)>,
    dispatch: production::Dispatch,
    advanced: bool,
}

impl<'a> World<'a> {
    pub(super) fn build(mut game: Game<'a>) -> Result<Self> {
        if PRE2 { orbit::check_simulation(&game.s,game.db)?; }
        let packed = inventory::Packed::read(&game);
        let (mut factory, mut coverage, context) =
            import::compile_state(&mut game.s, &packed.slots)?;
        game.check_jobs(&context)?;
        packed.bind(game.db, &context, &mut factory);
        let mut destinations = vec![Default::default(); num(&coverage["stores"]) as usize];
        for b in arr(&game.s["containers"]) {
            let id = st(&b["id"]);
            if let Some(i) = context.store_index(id) {
                destinations[i] = (id.to_owned(), st(&b["dim"]).to_owned());
            }
        }
        factory.bind_rooms(&game.s)?;
        let environment = Environment::read(&game.s["environment"])?;
        let extractors = game.extractors(&context);
        let mut blasts = Vec::new();
        let mut finite_boilers = Vec::new();
        let mut casting = Vec::new();
        for (i, d) in arr(&game.s["devices"]).iter().enumerate() {
            if d["deployed"] != true || d["paused"] == true {
                continue;
            }
            game.check_source(d, st(&d["order"]["recipe"]))?;
            if d["order"]["recipe"] == "boil"
                && d["order"]["mode"] == "finite"
                && d["order"]["automatic"] != true
            {
                if let Some(machine) = context.machine_index(st(&d["id"])) {
                    finite_boilers.push(machine);
                }
            }
            if d["type"] == "brickBlast" {
                let linked = arr(&game.s["edges"])
                    .iter()
                    .any(|e| e["from"] == d["id"] || e["to"] == d["id"]);
                if !arr(&d["queue"]).is_empty()
                    || !d["pendingOrder"].is_null()
                    || !d["groupOrder"].is_null()
                    || d["output"] != "machine"
                    || linked && d["order"]["automatic"] == true
                {
                    return Err("砖高炉需要本机输出缓存，接管时仅支持显式订单".into());
                }
                if !linked {
                    if d["order"].is_object() {
                        coverage["orders"] = json!(num(&coverage["orders"]) - 1);
                    }
                    blasts.push(i);
                    continue;
                }
            }
            if (d["order"].is_object() || d["active"].is_object())
                && !context.has_machine(st(&d["id"]))
            {
                return Err(format!(
                    "存在内核无法模拟的订单 {} {}",
                    d["id"], coverage["skippedOrders"]
                ));
            }
            if !d["casting"].is_null()
                && game.db["items"][st(&d["type"])]["machineType"] == "smeltery"
                && !(d["casting"]["version"] == 3 && extraction::linked_casting(&game.s, d))
            {
                casting.push(i);
            }
        }
        for edge in extractors.iter().flat_map(|e| e.routes()) {
            let kind = &game.s["edges"][edge]["kind"];
            add_to(
                &mut coverage,
                if kind == "item" {
                    "itemRoutes"
                } else {
                    "fluidRoutes"
                },
                1,
            );
        }
        Ok(Self {
            game,
            factory,
            context,
            coverage,
            environment,
            extractors,
            blasts,
            finite_boilers,
            casting,
            destinations,
            dispatch: Default::default(),
            advanced: false,
        })
    }

    pub(super) fn step_one_tick(&mut self) -> Result<(u64, Duration)> {
        let game = &mut self.game;
        for e in &mut self.extractors {
            e.tick(game, &mut self.factory)?;
        }
        // A finished manual boil order is visible for one command boundary.
        // On the next pulse it resumes the same implicit order as a reload.
        self.finite_boilers
            .retain(|&m| !self.factory.resume_boiler(m));
        let start = Instant::now();
        let completed = self.factory.advance(1);
        let elapsed = start.elapsed();
        self.environment.tick(game);
        for (store, item, n) in self.factory.deliveries() {
            let (id, dim) = &self.destinations[store];
            game.store_entities(self.context.item_names()[item], n, id, dim)?;
        }
        for &i in &self.blasts {
            game.blast(i, SECONDS)?;
        }
        game.flight(SECONDS)?;
        if PRE2 {game.agriculture_tick()?;game.industry_tick(&mut self.dispatch)?;
            if !arr(&game.s["orbit"]["studies"]).is_empty(){game.study_tick(&mut self.factory,&self.context)?;}
        }
        if PRE2 && !game.s["orbit"]["trial"].is_null() {
            game.tower_tick(&mut self.factory, &self.context)?;
        }
        game.manufacturing(SECONDS, Some((&self.context, &mut self.factory)))?;
        for &i in &self.casting {
            let d = &mut game.s["devices"][i];
            if casting::busy(d) {
                let n = casting::tick(game.db, d, SECONDS)?;
                if n != 0 {
                    add_to(&mut game.s["stats"], "crafted", n);
                }
            }
        }
        self.advanced = true;
        Ok((completed, elapsed))
    }

    pub(super) fn snapshot(&self) -> Result<Game<'a>> {
        let mut game = self.game.clone();
        if self.advanced {
            self.context.overlay(&mut game.s, &self.factory)?;
            self.factory.write_rooms(&mut game.s);
            for e in &self.extractors {
                e.finish(&mut game.s);
            }
            self.environment.write(&mut game.s["environment"]);
            if PRE2 { game.cleanup_launch()?; }
        }
        Ok(game)
    }

    pub(super) fn coverage(&self) -> V {
        let mut v = self.coverage.clone();
        let native = self.factory.order_count() as u64;
        let standalone = self
            .blasts
            .iter()
            .filter(|&&i| self.game.s["devices"][i]["order"].is_object())
            .count() as u64;
        v["devices"] = json!(arr(&self.game.s["devices"]).len());
        v["orders"] = json!(num(&v["orders"]) - num(&v["nativeOrders"]) + native + standalone);
        v["nativeOrders"] = json!(native);
        v
    }

    pub(super) fn summary(&self) -> V {
        self.factory.summary()
    }

    pub(super) fn set_dim(&mut self, dim: String) {
        self.game.dim = dim;
    }
}

impl Game<'_> {
    // DEV process historically returns on the next whole-second boundary.
    pub(super) fn process_until(
        &mut self,
        device: usize,
        batches: u64,
        timeout: u64,
    ) -> Result<()> {
        let mut world = World::build(self.clone())?;
        for second in 0..=timeout {
            if world
                .factory
                .device_completed(device)
                .ok_or("此设备不支持自动加工")?
                >= batches
            {
                *self = world.snapshot()?;
                return Ok(());
            }
            if second < timeout {
                for _ in 0..20 {
                    world.step_one_tick()?;
                }
            }
        }
        Err("加工超时，请核对蒸汽、能源和输出空间".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn new_game() -> Game<'static> {
        static DB: std::sync::OnceLock<V> = std::sync::OnceLock::new();
        let db = DB.get_or_init(|| catalog().unwrap());
        Game {
            db,
            s: db["initial"].clone(),
            dim: "overworld".into(),
            rng: 46,
        }
    }

    fn device(id: &str, kind: &str) -> V {
        json!({"id":id,"type":kind,"dim":"overworld","deployed":true,"paused":false,
            "output":"machine","energy":0,"buffer":{},"itemBuffer":{"in":{},"out":{}}})
    }

    fn container(id: &str, kind: &str) -> V {
        json!({"id":id,"type":kind,"dim":"overworld","deployed":true,"inventory":{},"fluids":{}})
    }

    fn reload(world: &World<'static>) -> World<'static> {
        let mut game = world.snapshot().unwrap();
        let bytes = validate::encode(&game.s, game.db).unwrap();
        game.s = validate::decode(&bytes, game.db).unwrap();
        World::build(game).unwrap()
    }

    fn compare(a: &World, b: &World) {
        let x = a.snapshot().unwrap();
        let y = b.snapshot().unwrap();
        assert_eq!(x.rng, y.rng);
        assert_eq!(x.dim, y.dim);
        for key in ["devices", "containers", "edges"] {
            assert_eq!(arr(&x.s[key]).len(), arr(&y.s[key]).len());
            for (i, d) in arr(&x.s[key]).iter().enumerate() {
                assert_eq!(d, &y.s[key][i], "{key}[{i}]");
            }
        }
        assert_eq!(x.s, y.s);
    }

    #[test]
    fn empty_world_queries_and_reloads_do_not_advance() {
        let mut game = new_game();
        game.s["nativeFactoryTickRemainder"] = json!(0.375);
        game.s["environment"]["elapsed"] = json!(123456.001);
        let mut plain = World::build(game.clone()).unwrap();
        assert_eq!(plain.snapshot().unwrap().s, game.s);
        assert_eq!(plain.coverage()["nativeOrders"], 0);
        let mut split = World::build(game).unwrap();
        for i in 1..=80 {
            assert_eq!(plain.step_one_tick().unwrap().0, 0);
            split.step_one_tick().unwrap();
            if i == 37 {
                split = reload(&split);
            }
            compare(&plain, &split);
        }
        assert_eq!(plain.summary(), split.summary());
        let before = plain.snapshot().unwrap();
        assert_eq!(before.s["environment"]["elapsed"], 123460.001);
        assert_eq!(before.s["nativeFactoryTickRemainder"], 0.375);
        plain.set_dim("nether".to_owned());
        let after = plain.snapshot().unwrap();
        assert_eq!(after.dim, "nether");
        assert_eq!(after.s, before.s);
        assert_eq!(after.rng, before.rng);
    }

    #[test]
    fn collector_samples_weather_before_coincident_wind_and_weather_events() {
        let mut g = new_game();
        g.s["uid"] = json!(10);
        g.s["devices"] = json!([device("d1", "collector")]);
        g.s["containers"] = json!([container("c2", "glassTank")]);
        g.s["edges"] = json!([{"id":"e3","kind":"pipe","from":"d1","to":"c2",
            "material":"pipe","fluid":"water","nativeMoved":10}]);
        let e = &mut g.s["environment"];
        e["weather"] = json!("thunder");
        e["windRemaining"] = json!(0.05);
        e["remaining"] = json!(0.05);
        let mut w = World::build(g.clone()).unwrap();
        let mut e = g.s["environment"].take();
        g.wind_event(&mut e);
        g.weather_event(&mut e, 0.05);
        w.step_one_tick().unwrap();
        let a = w.snapshot().unwrap();
        assert_eq!(a.rng, g.rng);
        assert_eq!(a.s["environment"]["weather"], e["weather"]);
        assert_eq!(a.s["environment"]["windRemaining"], 6.4);
        assert_eq!(a.s["containers"][0]["fluids"]["water"], 7);
        assert_eq!(a.s["devices"][0]["fluidWork"]["collectorWater"], 0.5);
        let mut resumed = reload(&w);
        for _ in 1..80 {
            resumed.step_one_tick().unwrap();
            w.step_one_tick().unwrap();
            let a = w.snapshot().unwrap();
            assert_eq!(a.s, w.snapshot().unwrap().s);
        }
        compare(&w, &resumed);
        let s = w.snapshot().unwrap().s;
        assert_eq!(
            num(&s["edges"][0]["nativeMoved"]),
            10 + num(&s["containers"][0]["fluids"]["water"])
        );
    }

    fn mixed() -> Game<'static> {
        let mut g = new_game();
        g.s["uid"] = json!(100);
        g.s["environment"]["windRemaining"] = json!(0.25);
        g.s["environment"]["remaining"] = json!(0.25);
        g.s["space"] = g.db["initialSpace"].clone();
        let f = &mut g.s["space"];
        f["rocketInstalled"] = json!(true);
        f["padInstalled"] = json!(true);
        f["fuel"] = json!(if PRE2 { 2500 } else { 1000 });
        f["phase"] = json!("countdown");
        f["countdown"] = json!(5);
        g.s["devices"] = json!([
            device("d1", "hvMiner"),
            device("d2", "collector"),
            device("d3", "boiler"),
            device("d4", "cleanroom"),
            device("d5", "pumpLV"),
            device("d6", "furnace"),
            device("d7", "brickBlast"),
            device("d8", "smeltery"),
            device("d9", "smeltery"),
            device("d10", "lvMacerator"),
            device("d11", "brickBlast"),
            device("d20", "turbine")
        ]);
        let d = &mut g.s["devices"];
        d[0]["energy"] = json!(20000);
        d[0]["itemBuffer"]["in"] = json!({"miningPipe":1});
        d[2]["temperature"] = json!(110);
        d[2]["steamCredit"] = json!(900);
        d[2]["itemBuffer"]["in"] = json!({"coal":1});
        d[2]["buffer"] = json!({"water":40});
        d[3]["energy"] = json!(8000);
        d[3]["cleanliness"] = json!(9990);
        d[4]["energy"] = json!(1000);
        d[4]["order"] = json!({"recipe":"lv_pump_water","mode":"infinite","done":5});
        for i in [6, 10] {
            d[i]["itemBuffer"]["in"] = json!({"iron":1,"coal":4});
            d[i]["order"] =
                json!({"recipe":"steel","mode":"finite","batch":2,"remaining":2,"done":0});
            d[i]["active"] = json!({"remaining":0.35,"total":360,"batches":1,"steamRate":0,
                "output":"steel","n":1,"outputs":{"steel":1}});
        }
        for i in [7, 8] {
            d[i]["buffer"] = json!({"lava":200});
            d[i]["casting"] = json!({"version":3,"layers":1,"heat":vec![V::Null;9],
                "order":[],"stations":[],"molten":{},"output":{}});
        }
        d[7]["itemBuffer"]["in"] = json!({"iron":1});
        d[7]["casting"]["stations"] = json!([{"id":1,"type":"castingTable",
            "job":{"remaining":1.0,"out":"iron","n":1}}]);
        d[8]["casting"]["nativeFeed"] = json!({"item":"iron","remaining":1});
        d[9]["energy"] = json!(1000);
        d[9]["itemBuffer"]["in"] = json!({"sugarCane":2});
        d[10]["itemBuffer"]["out"] = json!({"bench":2,"chest":3});
        g.s["containers"] = json!([
            container("c12", "glassTank"),
            container("c13", "chest"),
            container("c14", "chest")
        ]);
        g.s["containers"][1]["inventory"] = json!({"iron":1});
        g.s["edges"] = json!([
            {"id":"e15","kind":"pipe","from":"d2","to":"c12","material":"pipe","fluid":"water"},
            {"id":"e16","kind":"item","from":"c13","to":"d9","material":"hopper"},
            {"id":"e17","kind":"item","from":"d11","to":"c14","material":"hopper"},
            {"id":"e18","kind":"item","from":"d1","to":"c14","material":"hopper"},
            {"id":"e21","kind":"pipe","from":"d3","to":"d20","material":"pipe","fluid":"steam"},
            {"id":"e22","kind":"wire","from":"d20","to":"d4","material":"wire"}
        ]);
        g.s["jobs"] = json!([{"id":"j19","machines":["d6"],"recipe":"iron","remaining":1.25,
            "n":1,"completed":0,"batchVersion":1,"machineOutput":true,"batchOutputs":[{"iron":1}],
            "outputs":{"iron":1}}]);
        validate::check(&g.s, g.db).unwrap();
        g
    }

    #[test]
    fn packed_deliveries_reserve_real_slots_and_do_not_credit_history_twice() {
        let mut g = new_game();
        g.s["uid"] = json!(4);
        g.s["devices"] = json!([device("d1", "furnace")]);
        g.s["devices"][0]["itemBuffer"]["out"] = json!({"bench":2});
        g.s["history"] = json!({"bench":2});
        g.s["containers"] = json!([container("c2", "chest")]);
        g.s["containers"][0]["inventory"] = json!({"iron":26*64});
        g.s["edges"] = json!([{"id":"e3","kind":"item","from":"d1","to":"c2","material":"hopper"}]);
        let mut w = World::build(g).unwrap();
        for _ in 0..8 {
            w.step_one_tick().unwrap();
        }
        let mut split = reload(&w);
        for _ in 8..80 {
            w.step_one_tick().unwrap();
            split.step_one_tick().unwrap();
        }
        compare(&w, &split);
        let g = w.snapshot().unwrap();
        assert_eq!(g.s["devices"][0]["itemBuffer"]["out"]["bench"], 1);
        assert_eq!(g.s["devices"][1]["storage"], "c2");
        assert_eq!(g.s["uid"], 5);
        assert_eq!(g.s["edges"][0]["nativeMoved"], 1);
        assert_eq!(g.s["history"]["bench"], 2);
        assert_eq!(g.s["containers"][0]["inventory"], json!({"iron":26*64}));
        g.capacity("c2").unwrap();
    }

    #[test]
    fn prepaid_output_follows_transport_and_a_blocked_batch_is_paid_once() {
        let mut g = new_game();
        g.s["uid"] = json!(10);
        g.s["devices"] = json!([device("d1", "furnace")]);
        g.s["devices"][0]["itemBuffer"]["out"] = json!({"iron":64});
        g.s["containers"] = json!([container("c2", "chest")]);
        g.s["edges"] = json!([{"id":"e3","kind":"item","from":"d1","to":"c2","material":"hopper"}]);
        g.s["jobs"] = json!([{"id":"j4","machines":["d1"],"recipe":"iron","remaining":0.05,
            "n":1,"completed":0,"batchVersion":1,"machineOutput":true,"batchOutputs":[{"iron":1}],
            "outputs":{"iron":1}}]);
        let mut w = World::build(g).unwrap();
        for _ in 0..7 {
            w.step_one_tick().unwrap();
        }
        let blocked = w.snapshot().unwrap().s;
        assert!(blocked["jobs"][0]["blocked"].is_string());
        assert_eq!(blocked["stats"]["crafted"], 0);
        let mut split = reload(&w);
        for i in 8..=16 {
            w.step_one_tick().unwrap();
            split.step_one_tick().unwrap();
            compare(&w, &split);
            let s = w.snapshot().unwrap().s;
            assert_eq!(s["stats"]["crafted"], 1);
            assert_eq!(s["history"]["iron"], 1);
            assert!(arr(&s["jobs"]).is_empty());
            assert_eq!(
                s["containers"][0]["inventory"]["iron"],
                if i == 16 { 65 } else { 64 }
            );
            if i == 8 {
                split = reload(&split);
            }
        }
    }

    #[test]
    fn partial_power_keeps_identical_paid_progress_while_stalled() {
        let mut g = new_game();
        g.s["uid"] = json!(2);
        g.s["devices"] = json!([device("d1", "lvMacerator")]);
        g.s["devices"][0]["energy"] = json!(0.02);
        g.s["devices"][0]["itemBuffer"]["in"] = json!({"sugarCane":1});
        let mut w = World::build(g).unwrap();
        w.step_one_tick().unwrap();
        let mut resumed = reload(&w);
        w.step_one_tick().unwrap();
        resumed.step_one_tick().unwrap();
        compare(&w, &resumed);
        let d = &w.snapshot().unwrap().s["devices"][0];
        assert!(d["active"].is_object());
        assert_eq!(d["energy"], 0.);
        assert!(d["itemBuffer"]["in"]["sugarCane"].is_null());
    }

    #[cfg(all(feature = "gtos-dev", debug_assertions))]
    #[test]
    fn dev_process_runs_the_same_world_until_completion() {
        let mut g = new_game();
        g.s["uid"] = json!(3);
        g.s["devices"] = json!([device("d1", "furnace"), device("d2", "collector")]);
        g.s["devices"][0]["itemBuffer"]["in"] = json!({"coal":1});
        g.s["inventory"] = json!({"ironOre":1});
        g.process(0, &["iron", "1", "10"]).unwrap();
        assert_eq!(g.s["inventory"]["iron"], 1);
        assert_eq!(g.s["devices"][1]["buffer"]["water"], 200);
        assert_eq!(g.s["environment"]["elapsed"], 10.);
    }

    #[test]
    fn finite_order_to_automatic_chest_feed_keeps_the_last_recipe() {
        let mut g = new_game();
        g.s["uid"] = json!(10);
        g.s["devices"] = json!([device("d1", "lvMacerator")]);
        let d = &mut g.s["devices"][0];
        d["energy"] = json!(3000);
        d["order"] =
            json!({"recipe":"lv_gt_Pulverizer_611","mode":"finite","batch":1,"remaining":1});
        d["active"] = json!({"batches":1,"remaining":0.05,"total":20,
            "euRate":40,"outputs":{"blazePowder":3}});
        g.s["containers"] = json!([container("c2", "chest")]);
        g.s["containers"][0]["inventory"] = json!({"blaze":3,"sugarCane":2});
        g.s["edges"] = json!([{"id":"e3","kind":"item","from":"c2","to":"d1","material":"hopper"}]);
        let mut w = World::build(g).unwrap();
        assert_eq!(w.step_one_tick().unwrap().0, 1);
        let mut resumed = reload(&w);
        for _ in 1..80 {
            w.step_one_tick().unwrap();
            resumed.step_one_tick().unwrap();
        }
        compare(&w, &resumed);
        let s = w.snapshot().unwrap().s;
        assert_eq!(s["devices"][0]["order"]["automatic"], true);
        assert_eq!(s["devices"][0]["order"]["recipe"], "lv_gt_Pulverizer_611");
        assert_eq!(s["history"]["blazePowder"], 3);
        assert_eq!(s["containers"][0]["inventory"]["sugarCane"], 2);
    }

    #[test]
    fn fluid_manual_order_hands_off_to_a_solid_book_without_a_reload() {
        let mut g = new_game();
        g.s["uid"] = json!(4);
        g.s["containers"] = json!([container("c2", "chest")]);
        g.s["edges"] = json!([{"id":"e3","kind":"item","from":"d1","to":"c2","material":"hopper"}]);
        g.s["devices"] = json!([device("d1", "lvMixer")]);
        let d = &mut g.s["devices"][0];
        d["energy"] = json!(3000);
        d["order"] = json!({"recipe":"hv_lv_core_MixerRecipes_1083","mode":"finite","batch":1,"remaining":1});
        d["active"] = json!({"batches":1,"remaining":0.05,"total":10,
            "euRate":320,"outputs":{"grout":8}});
        d["itemBuffer"]["in"] = json!({"brickDust":1,"clayDust":1});
        let mut w = World::build(g).unwrap();
        assert_eq!(w.step_one_tick().unwrap().0, 1);
        let mut split = reload(&w);
        for _ in 0..210 {
            w.step_one_tick().unwrap();
            split.step_one_tick().unwrap();
        }
        compare(&w, &split);
        assert_eq!(
            w.snapshot().unwrap().s["containers"][0]["inventory"]["grout"],
            8
        );
        assert_eq!(w.snapshot().unwrap().s["history"]["fireclayDust"], 2);
    }

    #[test]
    fn finite_boiler_rejoins_automatic_control_at_the_next_pulse() {
        let mut g = new_game();
        g.s["uid"] = json!(2);
        g.s["devices"] = json!([device("d1", "boiler")]);
        let b = &mut g.s["devices"][0];
        b["order"] = json!({"recipe":"boil","mode":"finite","remaining":1,"batch":1});
        b["temperature"] = json!(120);
        b["fuelReserve"] = json!(40);
        b["buffer"] = json!({"water":40});
        b["steamCredit"] = json!(994);
        let mut w = World::build(g).unwrap();
        assert_eq!(w.step_one_tick().unwrap().0, 1);
        let mut split = reload(&w);
        for _ in 0..200 {
            w.step_one_tick().unwrap();
            split.step_one_tick().unwrap();
        }
        compare(&w, &split);
        let s = w.snapshot().unwrap().s;
        assert_eq!(s["devices"][0]["order"]["done"], 1);
        assert_eq!(s["stats"]["crafted"], 0);
    }

    #[test]
    fn mixed_80_ticks_match_queries_and_repeated_reload() {
        let mut plain = World::build(mixed()).unwrap();
        let mut queried = World::build(mixed()).unwrap();
        let mut split = World::build(mixed()).unwrap();
        let mut batches = 0;
        for i in 1..=80 {
            let n = plain.step_one_tick().unwrap().0;
            batches += n;
            assert_eq!(queried.step_one_tick().unwrap().0, n);
            assert_eq!(split.step_one_tick().unwrap().0, n);
            let a = queried.snapshot().unwrap();
            assert_eq!(queried.snapshot().unwrap().s, a.s);
            assert_eq!(queried.summary()["completed"], batches);
            assert_eq!(queried.coverage()["devices"], arr(&a.s["devices"]).len());
            if [1, 5, 7, 8, 17, 37, 40, 50, 51, 79].contains(&i) {
                split = reload(&split);
            }
            compare(&queried, &split);
        }
        compare(&plain, &queried);
        assert_eq!(plain.summary(), queried.summary());
        let s = plain.snapshot().unwrap().s;
        assert_eq!(s["environment"]["elapsed"], 4.0);
        assert_eq!(s["devices"][0]["nativeMined"], 2);
        assert_eq!(s["devices"][2]["order"]["done"], 1);
        assert_eq!(s["devices"][3]["cleanliness"], 10000.);
        assert_eq!(s["devices"][4]["buffer"]["water"], 1000);
        assert!(arr(&s["jobs"]).is_empty());
        assert_eq!(s["devices"][5]["itemBuffer"]["out"]["iron"], 1);
        assert_eq!(s["devices"][6]["order"]["done"], 1);
        for i in [7, 8] {
            assert_eq!(s["devices"][i]["casting"]["molten"]["iron"], 144);
        }
        assert_eq!(s["history"]["sugarDust"], 1);
        assert_eq!(s["history"]["steel"], 2);
        assert_eq!(s["stats"]["crafted"], 6);
        assert_eq!(s["space"]["ticks"], 75);
        assert_eq!(s["uid"], 105);
        assert_eq!(s["containers"][2]["inventory"]["steel"], 1);
        assert!(s["containers"][2]["inventory"]["bench"].is_null());
        assert_eq!(s["edges"][2]["nativeMoved"], 6);
        assert!(num(&s["edges"][4]["nativeMoved"]) > 0);
        assert!(real(&plain.summary()["generatedEU"]) > 0.);
        assert!(real(&plain.summary()["lostEU"]) > 0.);
        validate::encode(&s, plain.game.db).unwrap();
    }
}
