//! Native engineering warehouse. The static tables contain only machine and
//! recipe specifications, never a save or a list of orders.
use super::*;
use std::sync::OnceLock;
pub(super) fn catalog() -> &'static V {
    static C: OnceLock<V> = OnceLock::new();
    C.get_or_init(|| {
        let bytes = miniz_oxide::inflate::decompress_to_vec_zlib_with_limit(
            include_bytes!("../../data/pre2/industry.z"),
            128 << 20,
        )
        .expect("industry.z");
        let v: V = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(v["buildId"], edition::BUILD);
        v
    })
}
fn quantity(s: &str) -> Result<u64> {
    s.parse()
        .ok()
        .filter(|n| (1..=999_999_999_999).contains(n))
        .ok_or("工程数量无效".into())
}
pub(super) fn withdraw(map: &mut V, k: &str, n: u64) -> Result<()> {
    let have = num(&map[k]);
    if have < n {
        return Err(format!("缺少 {k} {have}/{n}"));
    }
    if have == n {
        map.as_object_mut().ok_or("库存格式")?.remove(k);
    } else {
        map[k] = json!(have - n)
    }
    Ok(())
}
impl Game<'_> {
    pub(super) fn receive_cargo(&mut self, id: &str, mut n: u64) -> Result<()> {
        let item = &self.db["items"][id];
        if item["fluid"] != true {
            return self.gain(id, n);
        }
        let transport = &item["transport"];
        for f in ["devices", "containers"] {
            for d in list(&mut self.s[f])? {
                let kind = st(&d["type"]);
                let i = &self.db["items"][kind];
                let cap = num(&i["volume"]);
                let bucket = i["portableFluid"] == true;
                if cap == 0
                    || (!bucket && d["deployed"] != true)
                    || d["dim"] != self.dim && !(bucket && d["storage"] == "inventory")
                    || kind == "cauldron" && id != "water"
                {
                    continue;
                }
                let spec = &i["fluidContainer"];
                if spec.is_object()
                    && (spec["allowed"].is_array() && !id_in(&spec["allowed"], id)
                        || transport["gas"] == true && spec["gasProof"] != true
                        || spec["maxTemperature"].is_number()
                            && real(&transport["temperature"]) > real(&spec["maxTemperature"])
                        || spec["minTemperature"].is_number()
                            && real(&transport["temperature"]) < real(&spec["minTemperature"])
                        || transport["acidic"] == true && spec["acidProof"] != true
                        || transport["plasma"] == true && spec["plasmaProof"] != true)
                {
                    continue;
                }
                let current = if bucket {
                    if !d["content"].is_null() && d["content"]["id"] != id {
                        continue;
                    }
                    num(&d["content"]["n"])
                } else {
                    if entries(&d["fluids"]).any(|(k, v)| k != id && real(v) > 0.)
                        || d["config"]["tankLock"].is_string() && d["config"]["tankLock"] != id
                    {
                        continue;
                    }
                    if real(&d["fluids"][id]).fract() != 0. {
                        continue;
                    }
                    num(&d["fluids"][id])
                };
                let q = n.min(cap.saturating_sub(current));
                if q == 0 {
                    continue;
                }
                if bucket {
                    d["content"] = json!({"id":id,"n":current+q})
                } else {
                    d["fluids"][id] = json!(current + q)
                }
                n -= q;
                if n == 0 {
                    return self.capacity("inventory");
                }
            }
        }
        Err(format!("缺少 {n} mB 的 {id} 储存空间"))
    }
    pub(super) fn discard_machines(&mut self, a: &[&str]) -> Result<String> {
        arity(a, 1, 128)?;
        let mut kits = std::collections::HashMap::new();
        let ids: HashSet<_> = a.iter().copied().collect();
        let selected = |x: &V| ids.contains(st(x));
        let mut machines = Vec::new();
        for d in arr(&self.s["devices"])
            .iter()
            .filter(|d| selected(&d["id"]))
        {
            let kind = st(&d["type"]);
            let key = self.position_key(d);
            if !self.local(d)
                || !self.s["positions"][&key].is_object()
                || matches!(
                    kind,
                    "rocketLander" | "launchStation" | "spaceElevator" | "portal"
                )
                || [
                    "casting",
                    "meCells",
                    "rsPorts",
                    "laser",
                    "forestryHive",
                    "forestryFarm",
                    "portal",
                ]
                .iter()
                .any(|&k| !d[k].is_null())
            {
                return Err(format!("不能批量拆除 {kind}"));
            }
            if d["structureId"].is_string() {
                let b = arr(&self.db["structures"])
                    .iter()
                    .find(|b| b["id"] == d["structureId"] && b["out"] == kind)
                    .ok_or("缺少结构记录")?;
                kits.insert(st(&d["id"]).to_owned(), b["input"].clone());
            }
            machines.push((st(&d["id"]).to_owned(), kind.to_owned(), key));
        }
        if machines.len() != a.len()
            || arr(&self.s["groups"])
                .iter()
                .any(|g| arr(&g["members"]).iter().any(selected))
            || arr(&self.s["jobs"])
                .iter()
                .any(|g| arr(&g["machines"]).iter().any(selected))
        {
            return Err("请核实卡片或先解除任务及编组".into());
        }
        let mut loose = Vec::new();
        list(&mut self.s["edges"])?.retain(|e| {
            if !selected(&e["from"]) && !selected(&e["to"]) {
                return true;
            }
            let item = e["material"]
                .as_str()
                .filter(|k| !k.is_empty())
                .unwrap_or_else(|| {
                    if e["kind"] == "item" {
                        "itemPipe"
                    } else {
                        st(&e["kind"])
                    }
                });
            let id = if kits.contains_key(st(&e["from"])) {
                st(&e["from"])
            } else {
                st(&e["to"])
            };
            if let Some(kit) = kits.get_mut(id) {
                add_to(kit, item, 1)
            } else {
                loose.push(item.to_owned())
            }
            false
        });
        self.rebuild_wires()?;
        for id in loose {
            self.gain(&id, 1)?
        }
        list(&mut self.s["boardCards"])?.retain(|id| !selected(id));
        for d in list(&mut self.s["devices"])? {
            if selected(&d["config"]["cleanroom"]) {
                d["config"].as_object_mut().unwrap().remove("cleanroom");
            }
            if !selected(&d["id"]) {
                continue;
            }
            d["deployed"] = json!(false);
            d["storage"] = json!("inventory");
            d["order"] = V::Null;
            d["active"] = V::Null;
            d["queue"] = json!([]);
            d["energy"] = json!(0);
            d["progress"] = json!(0);
            d["buffer"] = json!({"steam":0,"water":0});
            d["itemBuffer"] = json!({"in":{},"out":{}});
            for k in ["fluids", "inventory", "batteries"] {
                if d[k].is_object() {
                    d[k] = json!({})
                }
            }
            for k in [
                "fuelReserve",
                "pendingOrder",
                "mining",
                "groupOrder",
                "waterDebt",
                "solarRun",
                "steamCredit",
                "waterLevels",
                "fluidWork",
                "fluidEnergy",
                "boilerWaterCredit",
                "fusionHeat",
                "fuseTrip",
                "fuseHeat",
            ] {
                d.as_object_mut().unwrap().remove(k);
            }
            if !d["temperature"].is_null() {
                d["temperature"] = json!(20)
            }
            d["status"] = json!("待部署");
        }
        list(&mut self.s["devices"])?.retain(|d| !kits.contains_key(st(&d["id"])));
        for (id, kind, key) in machines {
            let pos = self.s["positions"]
                .as_object_mut()
                .unwrap()
                .remove(&key)
                .ok_or("无卡片")?;
            if let Some(kit) = kits.remove(&id) {
                let rc = self.crate_for(&kind, 1, kit)?;
                self.s["positions"][format!("connection:{}:{rc}", self.dim)] =
                    json!({"x":pos["x"],"y":pos["y"],"w":220,"h":180});
            }
        }
        self.capacity("inventory")?;
        Ok(format!("拆除 {} 台并销毁其缓存", ids.len()))
    }
    pub(super) fn home_industry(&self) -> Result<()> {
        if self.s["orbit"]["playerPlanet"] != "overworld"
            || self.s["space"]["moonLanded"] != true && !self.sandbox()
        {
            return Err("需先登月并返航".into());
        }
        Ok(())
    }
    fn orbit_store(&mut self, key: &str, n: u64, direction: &str) -> Result<()> {
        self.home_industry()?;
        if !catalog()["sources"][key].is_object() || !self.unlocked(&self.dim) || n == 0 {
            return Err(format!("{key} 不可转移"));
        }
        match direction {
            "in" => {
                self.consume(key, n)?;
                add_to(&mut self.s["orbit"]["stock"], key, n)
            }
            "out" => {
                let i = &self.db["items"][key];
                if (i["device"] == true || i["container"] == true) && n > 64 {
                    return Err("每次至多取出64台".into());
                }
                withdraw(&mut self.s["orbit"]["stock"], key, n)?;
                let history = self.s["history"].clone();
                self.receive_cargo(key, n)?;
                self.s["history"] = history;
            }
            _ => return Err("须指定 in 或 out".into()),
        }
        add_to(&mut self.s["orbit"], "revision", 1);
        Ok(())
    }
    fn crate_for(&mut self, id: &str, n: u64, items: V) -> Result<String> {
        let uid = self.uid("rc");
        if self.s["recoveryCrates"].is_null() {
            self.s["recoveryCrates"] = json!([])
        }
        list(&mut self.s["recoveryCrates"])?
            .push(json!({"id":uid,"type":id,"dim":self.dim,"units":n,"items":items}));
        Ok(uid)
    }
    pub(super) fn engineering(&mut self, cmd: &str, a: &[&str]) -> Result<String> {
        arity(a, 1, 4)?;
        let k = a[0];
        if cmd == "take-item" {
            arity(a, 4, 4)?;
            let (f, i) = self.resolve(k)?;
            if f != "devices"
                || !matches!(a[1], "in" | "out")
                || self.db["items"][st(&self.s[f][i]["type"])]["spaceport"] == true
            {
                return Err("需要普通设备的物品槽".into());
            }
            let h = self.s["history"].clone();
            self.take(i, a[2], quantity(a[3])?, a[1])?;
            self.s["history"] = h;
            return Ok(format!("已取出 {}", a[2]));
        }
        self.home_industry()?;
        let c = catalog();
        match cmd {
            "orbit-stock" => {
                arity(a, 3, 3)?;
                let n = if a[1] == "all" && a[2] == "in" && self.db["items"][k]["fluid"] != true {
                    num(&self.s["inventory"][k])
                } else {
                    quantity(a[1])?
                };
                self.orbit_store(k, n, a[2])?;
                return Ok(format!("{k} {}", num(&self.s["orbit"]["stock"][k])));
            }
            "drain-stock" => {
                arity(a, 3, 3)?;
                let (f, i) = self.resolve(a[1])?;
                let mut total = 0;
                if f != "devices"
                    || self.db["items"][st(&self.s[f][i]["type"])]["spaceport"] == true
                {
                    return Err("请使用普通设备".into());
                }
                for _ in 0..10000 {
                    let before = num(&self.s[f][i]["buffer"][a[2]]);
                    if before == 0 {
                        break;
                    }
                    self.pour_bucket(a)?;
                    let n = before
                        .checked_sub(num(&self.s[f][i]["buffer"][a[2]]))
                        .filter(|&n| n > 0)
                        .ok_or("需要空桶")?;
                    self.orbit_store(a[2], n, "in")?;
                    total += n
                }
                if total == 0 {
                    return Err("没有可回收的流体".into());
                }
                return Ok(format!("转入 {total} mB"));
            }
            "reclaim" => {
                arity(a, 1, 1)?;
                let idx = arr(&self.s["recoveryCrates"])
                    .iter()
                    .position(|r| r["id"] == k && r["dim"] == self.dim)
                    .ok_or("没有此拆除箱")?;
                let row = list(&mut self.s["recoveryCrates"])?.remove(idx);
                for (id, n) in entries(&row["items"]) {
                    if !c["sources"][id].is_object() {
                        return Err(format!("不可转入 {id}"));
                    }
                    add_to(&mut self.s["orbit"]["stock"], id, num(n))
                }
                let key = self.position_key(&row);
                self.s["positions"].as_object_mut().unwrap().remove(&key);
            }
            "fleet" => {
                arity(a, 2, 3)?;
                let n = quantity(a[1])?;
                let f = &c["fleet"][k];
                if f.is_null() || n > 999999 {
                    return Err("无效机型或数量".into());
                }
                let mut bill = f["input"].clone();
                for x in bill.as_object_mut().unwrap().values_mut() {
                    *x = json!(num(x) * n)
                }
                let current = num(&self.s["orbit"]["fleet"][k]);
                match a.get(2).copied().unwrap_or("install") {
                    "install" => {
                        if current + n > 999999 {
                            return Err("同型号超限".into());
                        }
                        for (id, q) in entries(&bill) {
                            self.pay(id, num(q))?;
                        }
                        add_to(&mut self.s["orbit"]["fleet"], k, n);
                        if f["structure"].is_string() {
                            add_to(&mut self.s["history"], k, n)
                        }
                    }
                    "return" => {
                        let busy: u64 = arr(&self.s["orbit"]["contracts"])
                            .iter()
                            .flat_map(|x| arr(&x["work"]))
                            .filter(|w| w["batch"]["type"] == k)
                            .map(|w| num(&w["batch"]["units"]))
                            .sum();
                        if current < busy + n {
                            return Err("空闲设备不足".into());
                        }
                        withdraw(&mut self.s["orbit"]["fleet"], k, n)?;
                        if f["structure"].is_string() {
                            self.crate_for(k, n, bill)?;
                        } else {
                            add_to(&mut self.s["orbit"]["stock"], k, n)
                        }
                    }
                    _ => return Err("fleet 类型 数量 [install|return]".into()),
                }
            }
            "fleet-fuel" | "source" => {
                arity(a, 1, 2)?;
                let fuel = cmd == "fleet-fuel";
                if fuel && (num(&self.s["orbit"]["fleet"][k]) == 0 || c["fuels"][k].is_null())
                    || !fuel && c["sources"][k].is_null()
                {
                    return Err("不可配置".into());
                }
                let m = &mut self.s["orbit"][if fuel { "fuel" } else { "source" }];
                if let Some(&v) = a.get(1) {
                    if c[if fuel { "fuels" } else { "sources" }][k][v].is_null() {
                        return Err("没有该燃料或工艺".into());
                    }
                    m[k] = json!(v)
                } else {
                    m.as_object_mut().unwrap().remove(k);
                }
            }
            "fleet-overclock" if matches!(k, "on" | "off") => {
                self.s["orbit"]["settings"]["overclock"] = json!(k == "on")
            }
            _ => return Err("未知工程动作".into()),
        }
        add_to(&mut self.s["orbit"], "revision", 1);
        Ok(format!("{cmd} {k}"))
    }
}
