use super::profile::measure;
use super::*;
use crate::import;

fn boolean(s: &str) -> Result<bool> {
    match s {
        "on" | "true" | "1" | "开启" => Ok(true),
        "off" | "false" | "0" | "关闭" => Ok(false),
        _ => Err("请输入 on 或 off".into()),
    }
}
impl Game<'_> {
    fn check_source(&self, d: &V, id: &str) -> Result<()> {
        let fluid = match id {
            "lv_pump_water" | "pumpWater" => "water",
            "lv_pump_lava" => "lava",
            "lv_pump_oil" => "oil",
            _ => return Ok(()),
        };
        let y = num(&d["config"]["hydraulicElevation"]);
        let valid = match (st(&d["dim"]), fluid) {
            ("overworld", "water") => y < 63,
            ("overworld", "lava") => y < 11,
            ("nether", "lava") => y < 32,
            ("nether", _) => false,
            (_, "oil") => true,
            _ => false,
        };
        if !valid {
            return Err(format!("当前维度或高度不能抽取 {fluid}，Y={y}"));
        }
        Ok(())
    }
    pub(super) fn exchange_cell(&mut self, a: &[&str]) -> Result<String> {
        arity(a, 3, 3)?;
        let (src, fluid) = (a[0], a[2]);
        let (field, i) = self.resolve(a[1])?;
        if field != "devices" || num(&self.s["inventory"][src]) < 1 {
            return Err("请选择背包中的单元和已部署的机器".into());
        }
        let filling = src == "emptyCell";
        let filled = if filling {
            entries(&self.db["items"])
                .find(|(_, v)| v["cellFluid"]["fluid"] == fluid)
                .map(|(k, _)| k.as_str())
                .ok_or("没有对应的普通流体单元")?
        } else {
            src
        };
        let cell = &self.db["items"][filled]["cellFluid"];
        let q = num(&cell["amount"]);
        if q == 0 || cell["fluid"] != fluid {
            return Err("单元和流体不匹配".into());
        }
        let d = &self.s[field][i];
        let item = &self.db["items"][st(&d["type"])];
        let before = real(&d["buffer"][fluid]);
        let after = if filling {
            if before < q as f64 {
                return Err("流体不足一整份单元".into());
            }
            before - q as f64
        } else {
            self.check_fill(i, fluid, q)?;
            before + q as f64
        };
        if item["volume"].is_number() {
            return Err("请指定加工设备".into());
        }
        self.s[field][i]["buffer"][fluid] = if after.fract() == 0. {
            json!(after as u64)
        } else {
            json!(after)
        };
        self.s["inventory"][src] = json!(num(&self.s["inventory"][src]) - 1);
        let dst = if filling { filled } else { "emptyCell" };
        self.gain(dst, 1)?;
        Ok(format!("{src} → {dst}  {fluid} {q} mB"))
    }
    fn check_fill(&self, i: usize, fluid: &str, q: u64) -> Result<()> {
        let d = &self.s["devices"][i];
        let spec = &self.db["items"][st(&d["type"])]["fluidSlots"];
        if fluid_generator(st(&d["type"]))
            && (d["fuelFluid"].is_string() && d["fuelFluid"] != fluid
                || real(&d["fluidEnergy"]["eu"]) > 0. && d["fluidEnergy"]["fluid"] != fluid
                || arr(&self.s["edges"])
                    .iter()
                    .any(|e| e["kind"] == "pipe" && e["to"] == d["id"] && e["fluid"] != fluid))
        {
            return Err("燃料与发电机的管道、余量或配置不一致".into());
        }
        if !id_in(&spec["input"], fluid)
            || real(&d["buffer"][fluid]) + q as f64 > real(&spec["capacity"])
        {
            return Err("流体不匹配或容量不足".into());
        }
        if real(&d["buffer"][fluid]) == 0.
            && entries(&d["buffer"]).filter(|(_, n)| real(n) > 0.).count() as u64
                >= num(&spec["count"])
        {
            return Err("流体槽已满".into());
        }
        if self.db["items"][st(&d["type"])]["boiler"] == true
            && real(&d["temperature"]) >= 100.
            && num(&d["buffer"]["water"]) == 0
        {
            return Err("高温干烧的锅炉注水会爆炸，已取消".into());
        }
        Ok(())
    }
    pub(super) fn factory_tick(
        &mut self,
        seconds: f64,
        until: Option<(usize, u64)>,
    ) -> Result<f64> {
        self.factory_step(seconds, until, false)
    }
    pub(super) fn factory_step(
        &mut self,
        seconds: f64,
        until: Option<(usize, u64)>,
        strict_routes: bool,
    ) -> Result<f64> {
        // Cheap path before the first production line. Prepaid jobs reserve machines
        // separately, and must remain visible to the factory compiler while it runs.
        let active = arr(&self.s["devices"]).iter().any(|d| {
            d["deployed"] == true
                && (d["type"] == "cleanroom"
                    || d["paused"] != true
                        && (d["order"].is_object()
                            || d["active"].is_object()
                            || matches!(st(&d["type"]), "boiler" | "steelBoiler" | "collector")
                            || inventory::slots(&d["itemBuffer"]["in"]) > 0
                            || real(&d["fluidEnergy"]["eu"]) > 0.
                            || entries(&d["buffer"]).any(|(_, q)| real(q) > 0.)))
        });
        if !active
            && arr(&self.s["edges"]).is_empty()
            && (!strict_routes
                || !arr(&self.s["devices"])
                    .iter()
                    .any(|d| d["deployed"] == true && d["paused"] != true))
        {
            self.environment(seconds);
            return Ok(seconds);
        }
        for d in arr(&self.s["devices"])
            .iter()
            .filter(|d| d["deployed"] == true && d["paused"] != true)
        {
            self.check_source(d, st(&d["order"]["recipe"]))?;
        }

        let elapsed_before = real(&self.s["environment"]["elapsed"]);
        let ticks = seconds * 20. + real(&self.s["nativeFactoryTickRemainder"]);
        let mut remaining = (ticks + 1e-9).floor() as u64;
        self.s["nativeFactoryTickRemainder"] = json!((ticks - remaining as f64).max(0.));
        if remaining == 0 {
            self.environment(seconds);
            return Ok(seconds);
        }
        let mut standalone = vec![];
        for i in 0..arr(&self.s["devices"]).len() {
            let d = &self.s["devices"][i];
            if d["type"] == "brickBlast" && d["deployed"] == true && d["paused"] != true {
                // A connected blast furnace must compete for real belt stock at 20 Hz.
                // Keep the original standalone path (including its RNG) for unlinked saves.
                if arr(&self.s["edges"])
                    .iter()
                    .any(|e| e["from"] == d["id"] || e["to"] == d["id"])
                {
                    if !arr(&d["queue"]).is_empty()
                        || !d["pendingOrder"].is_null()
                        || !d["groupOrder"].is_null()
                        || d["output"] != "machine"
                        || d["order"]["automatic"] == true
                    {
                        return Err("接管砖高炉仅支持显式订单与本机输出缓存".into());
                    }
                    continue;
                }
                let d = &mut self.s["devices"][i];
                standalone.push((i, d.clone()));
                d["paused"] = json!(true);
            }
        }
        let mut automatic = vec![];
        for (i, d) in list(&mut self.s["devices"])?.iter_mut().enumerate() {
            let kind = st(&d["type"]);
            if !(matches!(kind, "boiler" | "steelBoiler")
                || kind.starts_with("rcBoiler") && kind.contains("Solid"))
                || d["paused"] == true
                || d["deployed"] != true
            {
                continue;
            }
            // T2 represents a live boiler as an infinite order. Its auto-book flag
            // only applies to recipe machines, so restore the game's flag after export.
            if d["order"].is_null() || d["order"]["automatic"] == true {
                d["order"] =
                    json!({"recipe":"boil","mode":"infinite","remaining":1,"batch":1,"done":0});
                automatic.push(i);
            }
        }
        // The keeper has already decoded and validated its private transaction.
        // The player path retains its original byte-based import and migration.
        let (mut factory, coverage, save, baseline) = if strict_routes {
            let (factory, coverage, ctx) = measure("compile", || {
                import::compile_state(&mut self.s, false, true)
            })?;
            (factory, coverage, ctx, None)
        } else {
            let raw = serde_json::to_vec(&self.s).map_err(|e| e.to_string())?;
            let (factory, coverage, save) = import::compile(&raw, false, true)?;
            (factory, coverage, save.ctx, Some(save.state))
        };
        let initial_environment = self.s["environment"].clone();
        factory.bind_rooms(&self.s)?;
        let mut ext = measure("extractors", || self.extractors(&save));
        if strict_routes {
            let routes: HashSet<_> = save
                .routes()
                .chain(ext.iter().flat_map(|x| x.routes()))
                .collect();
            let missing = arr(&self.s["edges"])
                .iter()
                .enumerate()
                .filter(|(i, _)| !routes.contains(i))
                .map(|(_, e)| st(&e["id"]))
                .collect::<Vec<_>>();
            if !missing.is_empty() {
                return Err(format!(
                    "unbound routes {} {:?}",
                    missing.len(),
                    &missing[..missing.len().min(32)]
                ));
            }
            for d in arr(&self.s["devices"])
                .iter()
                .filter(|d| d["deployed"] == true && d["paused"] != true)
            {
                let def = &import::catalog()?["recipes"][st(&d["type"])];
                if (d["active"].is_object()
                    || def["auto"] == true && d["config"]["autoRecipe"] != false)
                    && !save.has_machine(st(&d["id"]))
                    && !arr(&self.s["jobs"])
                        .iter()
                        .any(|j| id_in(&j["machines"], st(&d["id"])))
                {
                    return Err(format!("unbound machine {}", d["type"]));
                }
            }
        }
        let running = arr(&self.s["devices"])
            .iter()
            .filter(|d| d["deployed"] == true && d["paused"] != true && d["order"].is_object())
            .count();
        if num(&coverage["nativeOrders"]) < running as u64 {
            return Err(format!(
                "存在内核无法模拟的订单，已取消推进 {}",
                coverage["skippedOrders"]
            ));
        }
        let elapsed = if let Some((device, batches)) = until {
            let mut elapsed = 0u64;
            while factory
                .device_completed(device)
                .ok_or("此设备不支持自动加工")?
                < batches
            {
                if remaining < 20 {
                    return Err("加工超时，请核对蒸汽、能源和输出空间".into());
                }
                extraction::advance(self, &mut ext, &mut factory, 20)?;
                remaining -= 20;
                elapsed += 1;
            }
            elapsed as f64
        } else {
            while remaining > 0 {
                let n = remaining.min(1_000_000) as u32;
                measure("ticks", || {
                    extraction::advance(self, &mut ext, &mut factory, n)
                })?;
                remaining -= u64::from(n);
            }
            seconds
        };
        // Only the environment and the independent action RNG change on Game
        // during extraction. Keep the pre-step containers for delivery accounting.
        let before = self.delivery_baseline();
        let mut result = if let Some(state) = baseline {
            validate::decode(
                &import::Save { state, ctx: save }.encode(&factory)?,
                self.db,
            )?
        } else {
            let mut result = self.s.take();
            self.s = json!({});
            self.s["environment"] = result["environment"].take();
            result["environment"] = initial_environment;
            measure("overlay", || save.apply(&mut result, &factory))?;
            measure("postCheck", || validate::check(&result, self.db))?;
            result
        };
        if ext.is_empty() {
            self.environment(elapsed)
        }
        self.s["environment"]["elapsed"] = json!(elapsed_before + elapsed);
        result["environment"] = self.s["environment"].take();
        factory.write_rooms(&mut result);
        for e in ext {
            e.finish(&mut result)
        }
        self.s = result;
        self.unpack_deliveries(&before)?;
        for (i, d) in standalone {
            self.s["devices"][i] = d;
            self.blast(i, elapsed)?;
        }
        for idx in automatic {
            self.s["devices"][idx]["order"]["automatic"] = json!(true)
        }
        Ok(elapsed)
    }
    pub(super) fn order(&mut self, i: usize, a: &[&str]) -> Result<()> {
        arity(a, 1, 2)?;
        let id = a[0];
        let d = &self.s["devices"][i];
        let item = &self.db["items"][st(&d["type"])];
        self.check_source(d, id)?;
        if item["autoOnly"] == true || !id_in(&item["recipes"], id) {
            return Err("该设备无法手动执行此配方".into());
        }
        let r = &self.db["recipes"][id];
        if r["blocked"] == true
            || r["castingOnly"] == true
            || self.s["settings"]["strict"] == true && r["audited"] != true
        {
            return Err("配方被限制".into());
        }
        if d["active"].is_object()
            || !d["order"].is_null() && d["order"]["automatic"] != true
            || arr(&self.s["groups"])
                .iter()
                .any(|g| id_in(&g["members"], st(&d["id"])))
            || arr(&self.s["jobs"])
                .iter()
                .any(|j| id_in(&j["machines"], st(&d["id"])))
        {
            return Err("该机器已有订单或被占用".into());
        }
        let infinite = a.get(1) == Some(&"infinite");
        let n = if infinite {
            1
        } else {
            quantity(a.get(1).unwrap_or(&"1"), 1, 999)?
        };
        let d = &mut self.s["devices"][i];
        d["order"] = json!({"recipe":id,"mode":if infinite{"infinite"}else{"finite"},"remaining":n,"batch":n,"done":0});
        d["output"] = json!("machine");
        d["status"] = json!("等待材料");
        d["paused"] = json!(false);
        Ok(())
    }
    pub(super) fn put(&mut self, i: usize, a: &[&str]) -> Result<()> {
        arity(a, 1, 3)?;
        let id = a[0];
        let n = quantity(a.get(1).unwrap_or(&"1"), 1, 999)?;
        let src = a.get(2).copied().unwrap_or("inventory");
        let d = &self.s["devices"][i];
        let info = &self.db["items"][st(&d["type"])];
        if extraction::rate(st(&d["type"])).is_some() && id != "miningPipe" {
            return Err("采矿机需要采矿管".into());
        }
        let item = &self.db["items"][id];
        let packed = matches!(id, "chest" | "glassTank" | "trashItem")
            && num(&self.db["recipes"][st(&d["order"]["recipe"])]["input"][id]) > 0;
        if !packed
            && (item.is_null()
                || item["fluid"] == true
                || item["tool"] == true
                || item["container"] == true
                || item["device"] == true
                || info["machineType"] == "smeltery"
                    && (self.db["melting"][id].is_null() || d["casting"]["version"] != 3))
        {
            return Err("请选择普通物品及物品输入格".into());
        }
        let mut buf = d["itemBuffer"]["in"].clone();
        add_to(&mut buf, id, n);
        if inventory::slots(&buf) > num(&info["itemSlots"]["in"]) {
            return Err("输入格空间不足".into());
        }
        if packed || src == "all" {
            if packed && src != "inventory" && src != "all" {
                return Err("请从可用库存放入空容器".into());
            }
            self.consume(id, n)?;
            self.s["devices"][i]["itemBuffer"]["in"] = buf;
            return Ok(());
        }
        let inv = if src == "inventory" {
            &mut self.s["inventory"]
        } else {
            let (f, j) = self.resolve(src)?;
            if f != "containers" || self.db["items"][st(&self.s[f][j]["type"])]["drawer"] == true {
                return Err("需要普通箱子".into());
            }
            &mut self.s[f][j]["inventory"]
        };
        let have = num(&inv[id]);
        if have < n {
            return Err(format!("{src} 缺少 {id}，现有 {have}"));
        }
        inv[id] = json!(have - n);
        let d = &mut self.s["devices"][i];
        d["itemBuffer"]["in"] = buf;
        d.as_object_mut()
            .ok_or("机器数据无效")?
            .remove("itemSlotLayout");
        Ok(())
    }
    pub(super) fn pour_bucket(&mut self, a: &[&str]) -> Result<String> {
        arity(a, 2, 3)?;
        let (f, i) = self.resolve(a[1])?;
        let d = &self.s[f][i];
        if f != "devices" {
            return Err("需要机器".into());
        }
        let idx = arr(&self.s["containers"])
            .iter()
            .position(|c| {
                c["id"] == a[0]
                    && c["storage"] == "inventory"
                    && self.db["items"][st(&c["type"])]["portableFluid"] == true
            })
            .ok_or("请指定随身桶 ID")?;
        let bucket = &self.s["containers"][idx];
        if bucket["content"].is_null() {
            let fluid = *a.get(2).ok_or("请指定要抽取的流体")?;
            let spec = &self.db["items"][st(&bucket["type"])];
            let allowed = &spec["fluidContainer"]["allowed"];
            let transport = &self.db["items"][fluid]["transport"];
            let before = num(&d["buffer"][fluid]);
            let q = before.min(num(&spec["volume"]));
            if q == 0
                || transport.is_null()
                || allowed.is_array() && !id_in(allowed, fluid)
                || transport["gas"] == true && spec["fluidContainer"]["gasProof"] != true
            {
                return Err("流体槽为空或容器不兼容".into());
            }
            let left = real(&d["buffer"][fluid]) - q as f64;
            self.s["devices"][i]["buffer"][fluid] = if left.fract() == 0. {
                json!(before - q)
            } else {
                json!(left)
            };
            self.s["containers"][idx]["content"] = json!({"id":fluid,"n":q});
            self.capacity("inventory")?;
            return Ok(format!("已抽取 {fluid} {q} mB"));
        }
        let bucket = &self.s["containers"][idx];
        let fluid = st(&bucket["content"]["id"]).to_string();
        let q = num(&bucket["content"]["n"]);
        if a.get(2).is_some_and(|x| *x != fluid) {
            return Err("流体不匹配".into());
        }
        self.check_fill(i, &fluid, q)?;
        if bucket["type"] == "clayBucket" && fluid == "lava" {
            list(&mut self.s["containers"])?.remove(idx);
        } else {
            self.s["containers"][idx]["content"] = V::Null
        }
        add_to(&mut self.s[f][i]["buffer"], &fluid, q);
        Ok(format!("已注入 {fluid} {q} mB"))
    }
    pub(super) fn config(&mut self, (f, i): (&str, usize), a: &[&str]) -> Result<()> {
        let d = &self.s[f][i];
        let item = &self.db["items"][st(&d["type"])];
        let pipes = arr(&item["ports"]).iter().any(|p| p["kind"] == "pipe");
        let mut next = d["config"].clone();
        if next.is_null() {
            next = json!({"counts":{}})
        }
        if !next.is_object() {
            return Err("配置格式错误".into());
        }
        let mut seen = HashSet::new();
        let mut order_feed = None;
        let mut fuel_limit = None;
        let mut fuel_item = None;
        let mut fuel_fluid = None;
        for opt in a {
            let (k, v) = opt.split_once('=').ok_or("config 设备 参数=值")?;
            if !seen.insert(k) {
                return Err("参数重复".into());
            }
            match k {
                "fuelFluid" if f == "devices" && fluid_generator(st(&d["type"])) => {
                    if !id_in(&item["fluidSlots"]["input"], v) {
                        return Err("该发电机不接受这种燃料".into());
                    }
                    if entries(&d["buffer"]).any(|(fluid, n)| fluid != v && real(n) > 0.)
                        || real(&d["fluidEnergy"]["eu"]) > 0. && d["fluidEnergy"]["fluid"] != v
                    {
                        return Err("请先耗尽原燃料和已付电量".into());
                    }
                    if arr(&self.s["edges"])
                        .iter()
                        .any(|e| e["kind"] == "pipe" && e["to"] == d["id"] && e["fluid"] != v)
                    {
                        return Err("请先断开原燃料管道".into());
                    }
                    fuel_fluid = Some(v);
                }
                "fuelItem" if accepts_solid_fuel(item) || d["type"] == "furnace" => {
                    if v != "any" && !solid_fuel_key(v) {
                        return Err("请指定固体燃料或 any".into());
                    }
                    fuel_item = Some(v);
                }
                "fuelLimit" if accepts_solid_fuel(item) => {
                    fuel_limit = Some(if v == "off" {
                        None
                    } else {
                        Some(quantity(v, 1, 64)?)
                    });
                }
                "feed"
                    if f == "devices"
                        && item["autoOnly"] != true
                        && item["boiler"] != true
                        && !arr(&item["recipes"]).is_empty()
                        && arr(&item["ports"])
                            .iter()
                            .any(|p| p["kind"] == "item" && p["direction"] == "in") =>
                {
                    match v {
                        "order" if d["order"]["automatic"] == true => {
                            return Err("请先结束自动批次".into())
                        }
                        "order" => order_feed = Some(true),
                        "buffer" => order_feed = Some(false),
                        _ => return Err("feed 仅支持 order 或 buffer".into()),
                    }
                }
                "cleanroom"
                    if arr(&item["recipes"])
                        .iter()
                        .any(|r| self.db["recipes"][st(r)]["requiresCleanRoom"] == true) =>
                {
                    if v == "off" {
                        next.as_object_mut()
                            .ok_or("配置格式错误")?
                            .remove("cleanroom");
                    } else {
                        let (field, index) = self.resolve(v)?;
                        let room = &self.s[field][index];
                        if field != "devices"
                            || room["type"] != "cleanroom"
                            || room["dim"] != d["dim"]
                            || room["deployed"] != true
                        {
                            return Err("请选择同维度已部署的洁净室".into());
                        }
                        next["cleanroom"] = room["id"].clone();
                    }
                }
                "auto" if item["auto"] == true => next["autoRecipe"] = json!(boolean(v)?),
                "overclock" if item["overclock"] == true => next["overclock"] = json!(boolean(v)?),
                "valve" if pipes => {
                    next["hydraulicValve"] = json!(quantity(v, 0, 100)? as f64 / 100.)
                }
                "y" if pipes && d["type"] != "fluidJunction" => {
                    next["hydraulicElevation"] = json!(quantity(v, 0, 255)?)
                }
                "circuit"
                    if arr(&item["recipes"])
                        .iter()
                        .any(|r| self.db["recipes"][st(r)]["circuit"].is_number()) =>
                {
                    next["circuit"] = if v == "off" {
                        V::Null
                    } else {
                        json!(quantity(v, 0, 24)?)
                    }
                }
                _ => return Err(format!("此机器不支持配置 {k}")),
            }
        }
        if let Some(fuel) = fuel_fluid {
            self.s[f][i]["fuelFluid"] = json!(fuel);
        }
        if let Some(fuel) = fuel_item {
            let device = self.s[f][i].as_object_mut().ok_or("设备格式错误")?;
            if fuel == "any" {
                device.remove("nativeFuelItem");
            } else {
                device.insert("nativeFuelItem".into(), json!(fuel));
            }
        }
        if let Some(limit) = fuel_limit {
            let device = self.s[f][i].as_object_mut().ok_or("设备格式错误")?;
            if let Some(n) = limit {
                device.insert("nativeFuelLimit".into(), json!(n));
            } else {
                device.remove("nativeFuelLimit");
            }
        }
        if let Some(enabled) = order_feed {
            // The original save format closes config to new keys, but retains device extensions.
            let device = self.s[f][i].as_object_mut().ok_or("设备格式错误")?;
            if enabled {
                device.insert("nativeOrderFeed".into(), json!(true));
            } else {
                device.remove("nativeOrderFeed");
            }
        }
        self.s[f][i]["config"] = next;
        Ok(())
    }
}
