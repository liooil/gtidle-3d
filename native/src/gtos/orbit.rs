//! New Colossus flight ledger and tower. Physical pad transit is a separate
//! mode in the game. Never transfer its cargo into the ledger.
use super::*;

pub(super) const HELP: &str = "
新巨像 pre2   collect river flint 数量 按砂砾实际掉落计数
routes  destination 航线 [火箭阶数]  fuel [燃料ID]  dungeon
航天使用原版 assembleSpace / launchMoon 台账。实体发射台、降落仓和返航请用 pad / land。
elevator  elevator deliver [构件 [数量]]  elevator refund|build|test|pause|resume
farm expand|rack|plant|cross|uncross|clear|uproot|weed|shade|analyze 地块 [作物/种袋]  seed-bank 品种 [种袋]
pad-build  pad ID destination|install|roundtrip|fuel|launch|take [参数]  pad-info ID  land 降落仓\norbit-stock 物品 数量 in|out  fleet 设备 数量 [return]  fleet-fuel 设备 燃料  fleet-overclock on|off\ncontract 物品 数量 [stock|fleet|study|tower]  contract-action ID pause|resume|first|refresh|cancel  source 物品 [配方]  study 配方 [pause|resume|cancel]\n尚不模拟 ME/OC/红石网络或复杂特殊加工。复杂档可用 --read-only -c 查询。";

pub(super) fn route<'a>(db: &'a V, id: &str) -> Result<&'a V> {
    arr(&db["routes"])
        .iter()
        .find(|r| r["id"] == id)
        .ok_or_else(|| format!("未知航线 {id}"))
}
pub(super) fn vehicle(db: &V, tier: u64) -> Result<&V> {
    arr(&db["routes"])
        .iter()
        .find(|r| r["tier"] == tier)
        .ok_or_else(|| "无效火箭阶数".into())
}
pub(super) fn height(t: u64) -> f64 {
    let n = t.min(150);
    64. + (n * (n + 1)) as f64 / 300. + (t - n) as f64
}
pub(super) fn fuel(cost: u64, t: u64) -> u64 {
    (cost * (1211 - t)).div_ceil(1211)
}

impl Game<'_> {
    pub(super) fn orbit_recipe(&self, r: &V) -> Result<()> {
        if !self.sandbox() {
            if let Some(id) = r["schematic"].as_str() {
                if self.s["space"]["schematics"][id] != true {
                    return Err(format!("需要航天地牢图纸 {id}"));
                }
            }
            if !r["research"].is_null() && self.s["orbit"]["research"][st(&r["id"])] != true {
                return Err("需先完成航天科研".into());
            }
        }
        if r["requiresLowGravity"] == true && self.db["dims"][&self.dim]["lowGravity"] != true {
            return Err("需要低重力环境".into());
        }
        if r["specialProcess"] == true {
            return Err("轨道机器工艺仅支持查询，请在原版执行".into());
        }
        Ok(())
    }

    fn available(&self, id: &str) -> u64 {
        self.count(id, false) + num(&self.s["orbit"]["stock"][id])
    }
    pub(super) fn pay(&mut self, id: &str, n: u64) -> Result<bool> {
        let stock = &mut self.s["orbit"]["stock"];
        let have = num(&stock[id]);
        let used = have.min(n);
        if used > 0 {
            if used == have {
                stock.as_object_mut().unwrap().remove(id);
            } else {
                stock[id] = json!(have - used);
            }
        }
        if n > used {
            self.consume(id, n - used)?;
        }
        Ok(used > 0)
    }
    fn flight_supply(&mut self, id: &str, n: u64) -> Result<()> {
        if self.pay(id, n)? {
            add_to(&mut self.s["orbit"], "revision", 1)
        }
        Ok(())
    }
    fn assemble(&mut self, id: &str, n: u64) -> Result<()> {
        let r = &self.db["recipes"][id];
        if r.is_null() {
            return Err(format!("找不到航天配方 {id}"));
        }
        self.orbit_recipe(r)?;
        if self.sandbox()
            || !entries(&r["input"]).any(|(k, _)| num(&self.s["orbit"]["stock"][k]) > 0)
        {
            self.manufacture("craft", &[id, &n.to_string()])?;
        } else {
            if !self.deployed("bench")
                || r["catalysts"]["nasaWorkbench"].is_number() && !self.deployed("nasaWorkbench")
            {
                return Err("需先部署相应工作台".into());
            }
            for (k, q) in entries(&r["input"]) {
                self.pay(k, num(q) * n)?;
            }
            add_to(
                &mut self.s["orbit"]["stock"],
                st(&r["out"]),
                n * num(&r["n"]),
            );
            add_to(&mut self.s["history"], st(&r["out"]), n * num(&r["n"]));
            add_to(&mut self.s["orbit"], "revision", 1);
        }
        Ok(())
    }
    fn remember(&mut self) -> Result<()> {
        let f = &self.s["space"];
        if f["padInstalled"] != true {
            return Ok(());
        }
        let mut receipt = json!({"launchPad":true});
        for (k, _) in entries(&f["hangar"]) {
            receipt[st(&vehicle(self.db, num_from_key(k)?)?["rocket"])] = json!(true);
        }
        if f["rocketInstalled"] == true {
            receipt[st(&vehicle(self.db, num(&f["rocketTier"]))?["rocket"])] = json!(true)
        }
        self.s["quests"]["spaceInstalled"] = receipt;
        Ok(())
    }

    pub(super) fn orbit(&mut self, cmd: &str, a: &[&str]) -> Result<String> {
        let db = self.db;
        if cmd == "routes" {
            arity(a, 0, 0)?;
            return Ok(rows(arr(&db["routes"]).iter().map(|r| {
                format!(
                    "{} {} T{} {} {} mB {} landed={}",
                    st(&r["id"]),
                    st(&r["name"]),
                    r["tier"],
                    st(&r["rocket"]),
                    r["fuelCost"],
                    r["fuels"],
                    self.s["space"]["landed"][st(&r["id"])] == true
                )
            })));
        }
        if cmd == "elevator" {
            return self.elevator(a);
        }
        let s = if self.s["space"].is_null() {
            &db["initialSpace"]
        } else {
            &self.s["space"]
        };
        let tier = num(&s["rocketTier"]);
        let v = vehicle(db, tier)?;
        let rocket = st(&v["rocket"]);
        let cost = num(&v["fuelCost"]);
        let current = num(&s["fuel"]);
        if cmd == "space" {
            arity(a, 0, 0)?;
            let mut text=format!("{s}\n所在星球 {}  航天台账  平台 {}/9  {rocket} {}/1  起飞 {current}/{cost} mB  可选 {}\n实体发射台与返航需使用原版",self.s["orbit"]["playerPlanet"],self.available("launchPad"),self.available(rocket),v["fuels"]);
            for d in arr(&self.s["devices"]).iter().filter(|d| {
                d["deployed"] == true && db["items"][st(&d["type"])]["spaceport"] == true
            }) {
                text += &format!(
                    "\n{} {} {}  {} {}",
                    st(&d["dim"]),
                    st(&d["type"]),
                    st(&d["id"]),
                    d["itemBuffer"],
                    d["buffer"]
                );
            }
            return Ok(text);
        }
        if !s["transit"].is_null() || matches!(st(&s["phase"]), "countdown" | "ascent") {
            return Err("飞行尚未结束".into());
        }
        if cmd == "dungeon" {
            arity(a, 0, 0)?;
            let key = route(db, &self.dim)?["schematic"]
                .as_str()
                .ok_or("这里没有图纸")?;
            if s["landed"][&self.dim] != true || s["schematics"][key] == true {
                return Err("尚未着陆或已取得图纸".into());
            }
            self.gain(key, 1)?;
            self.s["space"]["schematics"][key] = json!(true);
            return Ok(format!("取得图纸 {key}"));
        }
        if self.dim != "overworld" {
            return Err("请先在原版返回主世界".into());
        }
        let pad = s["padInstalled"] == true;
        let installed = s["rocketInstalled"] == true;
        if cmd != "destination" && s["phase"] != "idle" {
            return Err("请先选择新航线".into());
        }
        if self.s["space"].is_null() {
            self.s["space"] = db["initialSpace"].clone()
        }
        if cmd != "destination" {
            arity(a, 0, usize::from(cmd == "fuel"))?;
        }
        match cmd {
            "destination" => {
                arity(a, 1, 2)?;
                let dest = route(db, a[0])?;
                let min = num(&dest["tier"]);
                let t = if a.len() == 2 {
                    quantity(a[1], min, 7)?
                } else {
                    min
                };
                let next = vehicle(db, t)?;
                self.remember()?;
                let f = &mut self.s["space"];
                if tier != t {
                    if installed {
                        f["hangar"][tier.to_string()] = json!({"fuel":current,"fuelId":f["fuelId"]})
                    }
                    let parked = f["hangar"]
                        .as_object_mut()
                        .ok_or("机库错误")?
                        .remove(&t.to_string());
                    f["rocketInstalled"] = json!(parked.is_some());
                    let tank =
                        parked.unwrap_or_else(|| json!({"fuel":0,"fuelId":next["fuels"][0]}));
                    f["fuel"] = tank["fuel"].clone();
                    f["fuelId"] = tank["fuelId"].clone();
                    f["rocketTier"] = json!(t);
                }
                f["destination"] = json!(a[0]);
                f["phase"] = json!("idle");
                f["ticks"] = json!(0);
                f["height"] = json!(64);
                f["fraction"] = json!(0);
            }
            "bench" if !self.deployed("nasaWorkbench") => {
                if self.count("nasaWorkbench", false) == 0 {
                    if self.available("nasaWorkbench") > 0 {
                        self.flight_supply("nasaWorkbench", 1)?;
                        self.store_entities("nasaWorkbench", 1, "inventory", "overworld")?;
                    } else {
                        self.manufacture("craft", &["hv_shape_ScriptGalaxySpace_786"])?;
                    }
                }
                self.board("deploy", &["nasaWorkbench"])?;
            }
            "assemble-pad" if !pad && self.available("launchPad") < 9 => {
                let id = "hv_shape_ScriptGalacticraft_108";
                self.assemble(
                    id,
                    (9 - self.available("launchPad")).div_ceil(num(&db["recipes"][id]["n"])),
                )?;
            }
            "assemble-rocket" if !installed && self.available(rocket) == 0 => {
                let id = if tier == 1 {
                    "hv_tier1Rocket".into()
                } else {
                    format!("orbitRocket_rocket{tier}")
                };
                self.assemble(&id, 1)?;
            }
            "deploy-pad" if !pad => {
                self.flight_supply("launchPad", 9)?;
                self.s["space"]["padInstalled"] = json!(true);
                self.remember()?;
            }
            "deploy-rocket" if pad && !installed => {
                self.flight_supply(rocket, 1)?;
                self.s["space"]["rocketInstalled"] = json!(true);
                self.remember()?;
            }
            "fuel" if installed && current < cost => {
                let id = a
                    .first()
                    .copied()
                    .unwrap_or(st(&self.s["space"]["fuelId"]))
                    .to_string();
                if !id_in(&v["fuels"], &id) || current > 0 && self.s["space"]["fuelId"] != id {
                    return Err("不兼容的火箭燃料或混装".into());
                }
                self.flight_supply(&id, cost - current)?;
                self.s["space"]["fuelId"] = json!(id);
                self.s["space"]["fuel"] = json!(cost);
            }
            "launch" if pad && installed && current == cost => {
                self.remember()?;
                let f = &mut self.s["space"];
                f["phase"] = json!("countdown");
                f["countdown"] = json!(400);
                f["fraction"] = json!(0);
                self.s["features"]["stars"] = json!(true);
            }
            _ => return Err("发射条件未满足或重复操作，请用 space 查看".into()),
        }
        Ok(format!("已完成 {cmd}  {}", self.s["space"]))
    }

    pub(super) fn ascent(&mut self, dt: f64) -> Result<()> {
        let Some(f) = self.s.get_mut("space") else {
            return Ok(());
        };
        if !matches!(st(&f["phase"]), "countdown" | "ascent") {
            return Ok(());
        }
        let mut n = if dt == 0.05 {
            1
        } else {
            let total = real(&f["fraction"]) + dt * 20.;
            f["fraction"] = json!(total.fract());
            total.floor() as u64
        };
        let remaining = num(&f["countdown"]);
        f["countdown"] = json!(remaining.saturating_sub(n));
        if n < remaining {
            return Ok(());
        }
        f["phase"] = json!("ascent");
        n -= remaining;
        let ticks = (num(&f["ticks"]) + n).min(1211);
        let cost = num(&vehicle(self.db, num(&f["rocketTier"]))?["fuelCost"]);
        f["ticks"] = json!(ticks);
        f["height"] = json!(height(ticks));
        f["fuel"] = json!(fuel(cost, ticks));
        if ticks == 1211 {
            let dest = st(&f["destination"]).to_owned();
            f["phase"] = json!("landed");
            f["fraction"] = json!(0);
            f["landed"][&dest] = json!(true);
            if dest == "moon" {
                f["moonLanded"] = json!(true);
                self.s["quests"]["moonLanding"] = json!(true);
            }
            if !id_in(&self.s["visited"], &dest) {
                list(&mut self.s["visited"])?.push(json!(dest))
            }
            self.s["orbit"]["playerPlanet"] = json!(dest);
            self.dim = dest;
        }
        Ok(())
    }
}
pub(super) fn num_from_key(key: &str) -> Result<u64> {
    key.parse::<u64>()
        .ok()
        .filter(|n| key == n.to_string())
        .ok_or_else(|| "机库编号错误".into())
}

pub(super) fn check_simulation(s: &V, db: &V) -> Result<()> {
    pad::check_transit(s,db)?;
    if s["run"]["kind"] == "race" {
        return Err("竞速档仅可查询".into());
    }
    if s["space"]["migrateOnArrival"] == true {
        return Err("实体发射台航程请在原版完成".into());
    }
    production::validate(s, db)?;
    study::validate(s)?;
    for d in arr(&s["devices"]) {
        if d["config"].get("wirelessMode").is_some() || d["config"].get("wirelessTarget").is_some()
        {
            return Err("无线设备请在原版模拟".into());
        }
        if d["deployed"] != true {
            continue;
        }
        let kind = st(&d["type"]);
        let i = &db["items"][kind];
        if i["spaceport"] == true && !matches!(kind,"launchStation"|"rocketLander")
            || i["wirelessTransmitter"] == true
            || i["wirelessCharger"] == true
            || (i["solidGenerator"].is_object() && arr(&s["edges"]).iter().any(|e|e["kind"]=="item"&&(e["from"]==d["id"]||e["to"]==d["id"])))
            || !i["rsRole"].is_null()
            || !i["ocRole"].is_null()
            || db["recipes"][st(&d["order"]["recipe"])]["specialProcess"] == true
        {
            return Err(format!("当前只支持查询 {kind}，请用原版推进"));
        }
    }
    for e in arr(&s["edges"]) {
        if matches!(st(&e["kind"]), "me" | "redstone" | "oc" | "rs" | "laser") {
            return Err("ME、OC、激光和红石网络请在原版模拟".into());
        }
    }
    Ok(())
}

impl Game<'_> {
    fn elevator(&mut self, a: &[&str]) -> Result<String> {
        let db = self.db;
        let spec = &db["elevator"];
        let bill = &spec["bill"];
        let o = &self.s["orbit"];
        let tower = arr(&self.s["devices"]).iter().find(|d| {
            d["type"] == "spaceElevator"
                && d["dim"] == "overworld"
                && d["deployed"] == true
                && (d["structureId"] == "spaceElevator" || self.sandbox())
        });
        if a.is_empty() {
            let stage = if o["online"] == true {
                "online"
            } else if o["trial"].is_object() {
                "testing"
            } else if tower.is_some() {
                "ready"
            } else if entries(&o["site"]).next().is_some() {
                "building"
            } else {
                "preview"
            };
            let paid = if tower.is_some() {
                num(&spec["total"])
            } else {
                entries(&o["site"]).map(|(_, v)| num(v)).sum()
            };
            let lines = rows(entries(bill).map(|(id, n)| {
                format!(
                    "{id} {}/{}  工程仓 {}  本地 {}",
                    if tower.is_some() {
                        num(n)
                    } else {
                        num(&o["site"][id])
                    },
                    n,
                    num(&o["stock"][id]),
                    self.count(id, false)
                )
            }));
            return Ok(format!(
                "太空电梯 {stage}  {paid}/{}  {} EU/t × {} 秒  试车 {}\n{lines}",
                spec["total"], spec["eut"], spec["seconds"], o["trial"]
            ));
        }
        if self.dim != "overworld" || !self.sandbox() && self.s["space"]["moonLanded"] != true {
            return Err("首次登月后回主世界操作太空电梯".into());
        }
        match a {
            ["test"] if o["online"] == false && o["trial"].is_null() => {
                let id = tower.ok_or("请先建造主塔")?["id"].clone();
                self.s["orbit"]["trial"] =
                    json!({"id":id,"elapsed":0,"paused":false,"status":"等待 UV 供电"});
            }
            ["pause" | "resume"] if o["trial"].is_object() => {
                self.s["orbit"]["trial"]["paused"] = json!(a[0] == "pause");
            }
            ["refund"] if entries(&o["site"]).next().is_some() => {
                let site = self.s["orbit"]["site"].take();
                for (k, n) in entries(&site) {
                    add_to(&mut self.s["orbit"]["stock"], k, num(n))
                }
                self.s["orbit"]["site"] = json!({});
            }
            ["deliver", ..] if tower.is_none() => {
                arity(a, 1, 3)?;
                let limit = if a.len() == 3 {
                    quantity(a[2], 1, 999999999999)?
                } else {
                    u64::MAX
                };
                let mut moved = 0;
                for (id, n) in entries(bill) {
                    if a.len() >= 2 && id != a[1] {
                        continue;
                    }
                    let mut q = (num(n) - num(&self.s["orbit"]["site"][id])).min(limit);
                    if !self.sandbox() {
                        q = q.min(self.available(id));
                        if q > 0 {
                            self.pay(id, q)?;
                        }
                    }
                    if q > 0 {
                        add_to(&mut self.s["orbit"]["site"], id, q);
                        moved += q;
                    }
                }
                if moved == 0 {
                    return Err("没有可交付的材料".into());
                }
            }
            ["build"] if tower.is_none() => {
                if entries(bill).any(|(k, n)| o["site"][k] != *n) {
                    return Err("主塔构件尚未交齐".into());
                }
                self.store_entities("spaceElevator", 1, "inventory", "overworld")?;
                let idx = arr(&self.s["devices"]).len() - 1;
                let d = &mut self.s["devices"][idx];
                d["deployed"] = json!(true);
                d["storage"] = V::Null;
                d["origin"] = json!("航天工程 · 太空电梯");
                d["structureId"] = json!("spaceElevator");
                self.place(("devices", idx), None)?;
                self.s["orbit"]["site"] = json!({});
                add_to(&mut self.s["history"], "spaceElevator", 1);
            }
            _ => return Err("未知电梯操作或当前阶段不允许该操作".into()),
        }
        add_to(&mut self.s["orbit"], "revision", 1);
        for index in 0..arr(&self.s["orbit"]["contracts"]).len(){
            let c=&self.s["orbit"]["contracts"][index];
            if c["mode"]=="tower"{
                let goals=production::tower_goals(self.db,&self.s,st(&c["target"]));
                self.s["orbit"]["contracts"][index]["goals"]=goals;
            }
        }
        self.elevator(&[])
    }

    pub(super) fn tower_tick(
        &mut self,
        factory: &mut crate::factory::Factory,
        ctx: &crate::import::Context,
    ) -> Result<()> {
        let spec = &self.db["elevator"];
        let trial = &self.s["orbit"]["trial"];
        let idx = ctx.device_index(st(&trial["id"])).ok_or("试车主塔不存在")?;
        let elapsed = real(&trial["elapsed"]);
        let duration = real(&spec["seconds"]);
        let dt = (duration - elapsed).clamp(0., 0.05);
        let need = real(&spec["eut"]) * 20. * dt;
        let mut rate = 0.;
        let status = if trial["paused"] == true || self.s["devices"][idx]["paused"] == true {
            "试车已暂停"
        } else if factory.device_energy(idx) + 1e-6 < need
            || factory.drill_energy(idx, need) + 1e-6 < need
        {
            "等待 1 A UV 连续供电，进度保留"
        } else {
            rate = need * 20.;
            if elapsed + dt + 1e-8 >= duration {
                let o = &mut self.s["orbit"];
                o["online"] = json!(true);
                o["trial"] = V::Null;
                o["wonAt"] = json!(now());
                add_to(o, "revision", 1);
                "太空电梯已通航"
            } else {
                self.s["orbit"]["trial"]["elapsed"] = json!(elapsed + dt);
                "试车中"
            }
        };
        if !self.s["orbit"]["trial"].is_null() {
            self.s["orbit"]["trial"]["status"] = json!(status)
        }
        self.s["devices"][idx]["status"] = json!(status);
        self.s["devices"][idx]["consumedRate"] = json!(rate);
        Ok(())
    }
}

// Validate the records the player consumes. Opaque UI/industry extensions
// stay in the original JSON tree and are never reconstructed from a DTO.
pub(super) fn check_save(s: &V, db: &V) -> Result<()> {
    let o = &s["orbit"];
    if s["baseInventorySlots"] != db["initial"]["baseInventorySlots"]
        || o["version"] != 1
        || s["machineControlVersion"] != 1
        || !s["recoveryCrates"].is_array()
    {
        return Err("需要 GTIdle 1.0.0-pre2 当前导出档。旧档请先在原版迁移并重新导出".into());
    }
    let valid_int = |v: &V| v.as_u64().is_some_and(|n| n < 1 << 53);
    if !o["playerPlanet"].is_string()
        || !o["online"].is_boolean()
        || !o["stationLink"].is_boolean()
        || !o["settings"]["overclock"].is_boolean()
        || !o["elapsed"]
            .as_f64()
            .is_some_and(|n| (0.0..=1.).contains(&n))
        || !["serial", "revision", "wonAt"]
            .iter()
            .all(|&k| valid_int(&o[k]))
        || o["serial"] == 0
        || ![
            "stock", "fleet", "site", "research", "fuel", "reserve", "source", "wear", "seeds",
        ]
        .iter()
        .all(|&k| o[k].is_object())
        || !["studies", "contracts"]
            .iter()
            .all(|&k| o[k].is_array() && arr(&o[k]).iter().all(V::is_object))
    {
        return Err("工程仓 orbit 格式错误".into());
    }
    for key in ["stock", "fleet", "site"] {
        for (k, n) in entries(&o[key]) {
            if db["items"][k].is_null()
                || !valid_int(n)
                || num(n) == 0
                || key == "site" && num(n) > num(&db["elevator"]["bill"][k])
                || key == "stock" && db["items"][k]["noOrbitStock"] == true
                || key == "fleet" && (num(n) > 999999 || db["items"][k]["fleet"] != true)
            {
                return Err(format!("工程仓 {key} 数量或物品错误 {k}"));
            }
        }
    }
    for (k, v) in entries(&o["research"]) {
        let r = &db["recipes"][k];
        if v != true || r["research"].is_null() || r["blocked"] == true {
            return Err(format!("无效科研记录 {k}"));
        }
    }
    let t = &o["trial"];
    if !t.is_null()
        && (o["online"] == true
            || !t["paused"].is_boolean()
            || !t["status"].is_string()
            || !t["elapsed"]
                .as_f64()
                .is_some_and(|n| (0.0..=real(&db["elevator"]["seconds"])).contains(&n))
            || !arr(&s["devices"]).iter().any(|d| {
                d["type"] == "spaceElevator"
                    && d["deployed"] == true
                    && d["dim"] == "overworld"
                    && d["id"] == t["id"]
            }))
    {
        return Err("电梯试车记录错误".into());
    }
    let planet = st(&o["playerPlanet"]);
    let f = &s["space"];
    if planet != "overworld" && (route(db, planet).is_err() || f["landed"][planet] != true) {
        return Err("玩家所在星球尚未着陆".into());
    }
    if s["quests"]["moonLanding"] == true && f["landed"]["moon"] != true
        || arr(&s["visited"])
            .iter()
            .any(|x| db["dims"][st(x)]["rocketTier"].is_number() && f["landed"][st(x)] != true)
    {
        return Err("缺少着陆记录".into());
    }
    if s.get("space").is_none() {
        if s["quests"]
            .get("spaceInstalled")
            .is_some_and(|v| !v.is_object() || entries(v).next().is_some())
        {
            return Err("缺少航天部署记录".into());
        }
        return Ok(());
    }
    let tier = num(&f["rocketTier"]);
    let v = vehicle(db, tier)?;
    let target = route(db, st(&f["destination"]))?;
    let tank_ok = |v: &V, b: &V| {
        id_in(&v["fuels"], st(&b["fuelId"]))
            && valid_int(&b["fuel"])
            && num(&b["fuel"]) <= num(&v["fuelCost"])
    };
    let phase = st(&f["phase"]);
    let ticks = num(&f["ticks"]);
    let cost = num(&v["fuelCost"]);
    if f["flightVersion"] != 1
        || !f["rocketTier"].is_u64()
        || tier < num(&target["tier"])
        || !tank_ok(v, f)
        || !["landed", "schematics", "hangar"]
            .iter()
            .all(|&k| f[k].is_object())
        || !["moonLanded", "padInstalled", "rocketInstalled"]
            .iter()
            .all(|&k| f[k].is_boolean())
        || !valid_int(&f["ticks"])
        || ticks > 1211
        || !valid_int(&f["countdown"])
        || num(&f["countdown"]) > 400
        || !f["height"]
            .as_f64()
            .is_some_and(|n| (n - height(ticks)).abs() < 0.00001)
        || !f["fraction"]
            .as_f64()
            .is_some_and(|n| (0.0..1.).contains(&n))
        || f["moonLanded"] != (f["landed"]["moon"] == true)
        || (phase != "idle" || f["fuel"] != 0) && f["rocketInstalled"] != true
        || f["rocketInstalled"] == true && f["padInstalled"] != true
        || (phase == "countdown") != (num(&f["countdown"]) > 0)
        || !match phase {
            "idle" => ticks == 0,
            "countdown" => ticks == 0 && f["fuel"] == cost,
            "ascent" => ticks < 1211 && f["fuel"] == fuel(cost, ticks),
            "landed" => {
                ticks == 1211
                    && f["landed"][st(&target["id"])] == true
                    && (f["fuel"] == 0
                        || tier == 1 && f["fuelId"] == "nitroFuel" && f["fuel"] == 597)
            }
            _ => false,
        }
    {
        return Err("航天状态错误".into());
    }
    for (k, n) in entries(&f["landed"]) {
        if n != true || route(db, k).is_err() {
            return Err("无效着陆记录".into());
        }
    }
    for (k, n) in entries(&f["schematics"]) {
        if n != true
            || !arr(&db["routes"])
                .iter()
                .any(|r| r["schematic"] == *k && f["landed"][st(&r["id"])] == true)
        {
            return Err("无效航天图纸".into());
        }
    }
    for (k, b) in entries(&f["hangar"]) {
        let parked = num_from_key(k)?;
        if parked == tier || f["padInstalled"] != true || !tank_ok(vehicle(db, parked)?, b) {
            return Err("机库状态错误".into());
        }
    }
    if let Some(receipt) = s["quests"].get("spaceInstalled") {
        if !receipt.is_object()
            || entries(receipt).any(|(id, flag)| {
                flag != true
                    || f["padInstalled"] != true
                    || id != "launchPad"
                        && !arr(&db["routes"]).iter().any(|r| {
                            r["rocket"] == *id
                                && (f["rocketInstalled"] == true && r["tier"] == tier
                                    || f["hangar"][r["tier"].to_string()].is_object())
                        })
            })
        {
            return Err("航天部署记录错误".into());
        }
    }
    Ok(())
}
