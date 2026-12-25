//! Version 3 Tinkers smeltery. The source of truth is the controller's
//! saved heat cells, molten layers and independent cooling stations.
use super::*;
fn station(c: &mut V, uid: u64) -> Result<&mut V> {
    list(&mut c["stations"])?
        .iter_mut()
        .find(|p| p["id"] == uid)
        .ok_or_else(|| "浇筑口不存在".into())
}
fn mix(db: &V, c: &mut V) -> Result<()> {
    let mut order = std::mem::take(list(&mut c["order"])?);
    for (k, v) in entries(&c["molten"]) {
        if num(v) > 0 && !order.iter().any(|m| m == k) {
            order.push(json!(k))
        }
    }
    // Each reaction takes the maximal integer batch from adjacent layers.
    'scan: loop {
        order.retain(|x| num(&c["molten"][st(x)]) > 0);
        for start in 0..order.len() {
            for r in arr(&db["alloys"]) {
                let ing = &r["input"];
                let count = entries(ing).count();
                let Some(window) = order.get(start..start + count) else {
                    continue;
                };
                if !entries(ing).all(|(k, _)| window.iter().any(|m| m == k)) {
                    continue;
                }
                let n = entries(ing)
                    .map(|(k, q)| num(&c["molten"][k]) / num(q))
                    .min()
                    .unwrap_or(0);
                if n == 0 {
                    continue;
                }
                for (k, q) in entries(ing) {
                    c["molten"][k] = json!(num(&c["molten"][k]) - n * num(q))
                }
                let out = st(&r["out"]);
                if num(&c["molten"][out]) == 0 {
                    order.insert(start, json!(out))
                }
                add_to(&mut c["molten"], out, n * num(&r["n"]));
                continue 'scan;
            }
        }
        break;
    }
    c["order"] = V::Array(order);
    Ok(())
}
fn pour(db: &V, c: &mut V, uid: u64) -> Result<()> {
    mix(db, c)?;
    let metal = st(&c["order"][0]).to_owned();
    if metal.is_empty() {
        return Err("炉内没有熔液".into());
    }
    let p = station(c, uid)?;
    if p["job"].is_object()
        || !p["item"].is_null()
            && (p["outputReady"] == true || !p["cast"].is_null() || p["type"] == "castingBasin")
    {
        return Err("正在冷却或物品格未清空".into());
    }
    let cast = st(&p["cast"]["item"]);
    let mut job = if p["type"] == "castingBasin" {
        arr(&db["basin"])
            .iter()
            .find(|r| r["metal"] == metal)
            .ok_or("该金属不能浇筑到盆")?
            .clone()
    } else if p["type"] == "castingTable" {
        let r = entries(&db["recipes"])
            .map(|(_, r)| r)
            .find(|r| {
                if r["machine"] != "smeltery"
                    || r["smelteryProcess"] == true
                    || r["audited"] != true
                    || r["castVessel"] == "basin"
                    || r["input"][&metal].is_null()
                {
                    return false;
                }
                let needs: Vec<_> = entries(&r["input"])
                    .filter(|(k, _)| *k != &metal)
                    .chain(
                        entries(&r["catalysts"])
                            .filter(|(k, _)| !matches!(k.as_str(), "castingTable" | "faucet")),
                    )
                    .collect();
                if !p["item"].is_null() {
                    let sample = st(&p["item"]["item"]);
                    return r["castGroup"] == "casts"
                        && needs.len() == 1
                        && r["catalysts"][needs[0].0] == 1
                        && (sample == needs[0].0
                            || needs[0].0 == "brick" && id_in(&db["metals"], sample));
                }
                if cast.is_empty() {
                    needs.is_empty() && matches!(st(&r["castGroup"]), "unmolded" | "casts")
                } else {
                    needs.len() == 1
                        && needs[0].0 == cast
                        && num(needs[0].1) <= num(&p["cast"]["n"])
                }
            })
            .ok_or("底层熔液和模具不匹配")?;
        let amount = r["castVolume"]
            .as_u64()
            .unwrap_or(num(&r["input"][&metal]) * 144);
        json!({"recipe":r["id"],"metal":metal,"volume":amount,"out":r["out"],"n":r["n"],"seconds":r["seconds"],"makeCast":r["castGroup"]=="casts","consumeCast":num(&r["input"][cast])})
    } else {
        return Err("请先安装浇筑台或盆".into());
    };
    let n = num(&job["volume"]);
    let old = num(&c["molten"][&metal]);
    if old < n || n == 0 {
        return Err(format!("熔液不足，需要 {n} mB"));
    }
    c["molten"][&metal] = json!(old - n);
    if old == n {
        list(&mut c["order"])?.remove(0);
    }
    let p = station(c, uid)?;
    if num(&job["consumeCast"]) > 0 {
        p["cast"] = V::Null
    }
    job["remaining"] = job["seconds"].clone();
    p["job"] = job;
    p["status"] = json!("浇筑冷却中");
    p["outputReady"] = json!(false);
    Ok(())
}
pub(super) fn tick(db: &V, d: &mut V, dt: f64) -> Result<u64> {
    let input = std::mem::take(&mut d["itemBuffer"]["in"]);
    let mut queue = json!({});
    for (item, n) in entries(&input) {
        let mut count = num(n);
        if !db["melting"][item].is_null() {
            for cell in list(&mut d["casting"]["heat"])?
                .iter_mut()
                .filter(|v| v.is_null())
            {
                if count == 0 {
                    break;
                }
                *cell = json!({"item":item,"n":1,"progress":0,"paid":false});
                count -= 1;
            }
        }
        if count > 0 {
            queue[item] = json!(count)
        }
    }
    d["itemBuffer"]["in"] = queue;
    let mut lava = num(&d["buffer"]["lava"]);
    let c = &mut d["casting"];
    if c["version"] != 3 || !c["job"].is_null() {
        return Err("未支持的旧版浇铸任务".into());
    }
    mix(db, c)?;
    let mut volume = entries(&c["molten"]).map(|(_, v)| num(v)).sum::<u64>();
    let cap = num(&c["layers"]) * 9 * 1440;
    for idx in 0..arr(&c["heat"]).len() {
        let h = &mut c["heat"][idx];
        if h.is_null() {
            continue;
        }
        let r = &db["melting"][st(&h["item"])];
        if r.is_null() {
            return Err("不支持的熔炼材料".into());
        }
        if h["paid"] == false {
            let fuel = num(&r["fuel"]);
            if lava < fuel {
                continue;
            }
            lava -= fuel;
            h["paid"] = json!(true)
        }
        let sec = real(&r["seconds"]);
        let progress = rounded_seconds(real(&h["progress"]) + dt).min(sec);
        h["progress"] = json!(progress);
        let q = num(&r["volume"]);
        if progress >= sec && volume + q <= cap {
            volume += q;
            *h = V::Null;
            let k = st(&r["metal"]);
            if num(&c["molten"][k]) == 0 {
                list(&mut c["order"])?.push(json!(k))
            }
            add_to(&mut c["molten"], k, q);
        }
    }
    mix(db, c)?;
    let mut completed = 0;
    for p in list(&mut c["stations"])? {
        if p["job"].is_null() {
            continue;
        }
        let left = rounded_seconds(real(&p["job"]["remaining"]) - dt).max(0.);
        if left > 0. {
            p["job"]["remaining"] = json!(left);
            continue;
        }
        let job = p["job"].take();
        let mold = job["makeCast"] == true;
        p[if mold { "cast" } else { "item" }] = json!({"item":job["out"],"n":job["n"]});
        p["outputReady"] = json!(!mold);
        p["status"] = json!("浇筑完成");
        completed += 1;
    }
    let ready: Vec<_> = arr(&c["stations"])
        .iter()
        .filter(|p| p["auto"] == true && p["job"].is_null() && p["outputReady"] != true)
        .map(|p| num(&p["id"]))
        .collect();
    for uid in ready {
        if let Err(reason) = pour(db, c, uid) {
            station(c, uid)?["status"] = json!(reason)
        }
    }
    d["buffer"]["lava"] = json!(lava);
    Ok(completed)
}
fn rounded_seconds(value: f64) -> f64 {
    (value * 1e9).round() / 1e9
}

pub(super) fn busy(d: &V) -> bool {
    let c = &d["casting"];
    arr(&c["heat"]).iter().any(|v| !v.is_null())
        || arr(&c["stations"])
            .iter()
            .any(|p| p["job"].is_object() || p["auto"] == true)
        || entries(&d["itemBuffer"]["in"]).any(|(_, n)| num(n) > 0)
}
impl Game<'_> {
    #[cfg(feature = "keeper")]
    pub(super) fn tick_casting(&mut self, dt: f64) -> Result<()> {
        let mut completed = 0;
        let linked: HashSet<_> = arr(&self.s["devices"])
            .iter()
            .filter(|d| d["casting"]["version"] == 3 && extraction::linked_casting(&self.s, d))
            .map(|d| st(&d["id"]).to_string())
            .collect();
        for d in list(&mut self.s["devices"])? {
            if d["deployed"] != true
                || d["paused"] == true
                || d["casting"].is_null()
                || self.db["items"][st(&d["type"])]["machineType"] != "smeltery"
            {
                continue;
            }
            if linked.contains(st(&d["id"])) {
                continue;
            }
            if !busy(d) {
                continue;
            }
            let mut left = dt;
            while left > 0. {
                let step = left.min(0.25);
                let old = d["casting"].clone();
                completed += tick(self.db, d, step)?;
                left -= step;
                if old == d["casting"] {
                    break;
                }
            }
        }
        if completed > 0 {
            add_to(&mut self.s["stats"], "crafted", completed)
        }
        Ok(())
    }
    pub(super) fn casting(&mut self, i: usize, a: &[&str]) -> Result<String> {
        let d = &self.s["devices"][i];
        if self.db["items"][st(&d["type"])]["machineType"] != "smeltery"
            || !d["order"].is_null()
            || !d["active"].is_null()
        {
            return Err("需要空闲匠魂冶炼炉".into());
        }
        if a.is_empty() {
            return Ok(format!(
                "岩浆 {}  {}",
                num(&d["buffer"]["lava"]),
                d["casting"]
            ));
        }
        let mut c = if d["casting"].is_null() {
            let mut molten = json!({});
            for m in arr(&self.db["metals"]) {
                molten[st(m)] = json!(0)
            }
            json!({"version":3,"layers":1,"expansionBricks":0,"heat":vec![V::Null;9],"order":[],"stations":[],"nextStation":1,"molten":molten,"job":null,"output":{}})
        } else {
            d["casting"].clone()
        };
        if c["version"] != 3 || !c["job"].is_null() {
            return Err("旧版炉体不支持此操作".into());
        }
        match a {
            ["feed", "off"] => {
                c.as_object_mut()
                    .ok_or("炉体数据错误")?
                    .remove("nativeFeed");
            }
            ["feed", item, amount] => {
                if self.db["melting"][*item].is_null() {
                    return Err("请指定可熔炼的物品".into());
                }
                if c["nativeFeed"].is_object() {
                    return Err("已有供料任务，可用 casting 炉 feed off 停止".into());
                }
                let remaining = quantity(amount, 1, 999)?;
                c["nativeFeed"] = json!({"item":item,"remaining":remaining});
            }
            ["install", "faucet"] => {
                if arr(&c["stations"]).len() >= 12 {
                    return Err("最多12个浇筑口".into());
                }
                self.consume("faucet", 1)?;
                let uid = num(&c["nextStation"]);
                add_to(&mut c, "nextStation", 1);
                list(&mut c["stations"])?.push(json!({"id":uid,"type":null,"item":null,"cast":null,"job":null,"auto":false,"status":"请安装浇筑台或浇筑盆"}))
            }
            ["install", kind, uid] if matches!(*kind, "castingTable" | "castingBasin") => {
                let p = station(&mut c, quantity(uid, 1, 1000000000)?)?;
                if !p["type"].is_null() {
                    return Err("已安装".into());
                }
                self.consume(kind, 1)?;
                p["type"] = json!(kind);
                p["status"] = json!("等待浇筑");
            }
            ["lava"] | ["lava", _] => {
                let idx = arr(&self.s["containers"])
                    .iter()
                    .position(|d| {
                        d["storage"] == "inventory"
                            && d["content"]["id"] == "lava"
                            && (a.len() == 1 || d["id"] == a[1])
                    })
                    .ok_or("缺少岩浆桶")?;
                let bucket = &self.s["containers"][idx];
                let n = num(&bucket["content"]["n"]);
                if n + num(&d["buffer"]["lava"]) > 16000 {
                    return Err("岩浆槽已满".into());
                }
                if bucket["type"] == "clayBucket" {
                    list(&mut self.s["containers"])?.remove(idx);
                } else {
                    self.s["containers"][idx]["content"] = V::Null
                }
                add_to(&mut self.s["devices"][i]["buffer"], "lava", n);
            }
            ["put" | "take", area, spec] => {
                let (index, item) = spec.split_once('=').unwrap_or((spec, ""));
                let idx = quantity(index, 0, 1000000000)?;
                let target = if *area == "heat" {
                    list(&mut c["heat"])?
                        .get_mut(idx as usize)
                        .ok_or("加热格无效")?
                } else {
                    let p = station(&mut c, idx)?;
                    if p["type"].is_null()
                        || !p["job"].is_null()
                        || !matches!(*area, "cast" | "item")
                        || *area == "cast" && p["type"] == "castingBasin"
                    {
                        return Err("无可用浇筑格".into());
                    }
                    if *area == "item" {
                        p["outputReady"] = json!(false)
                    }
                    &mut p[*area]
                };
                if a[0] == "put" {
                    if !target.is_null() || num(&self.s["inventory"][item]) < 1 {
                        return Err("目标格已占用或背包没有该物品".into());
                    }
                    if *area == "heat" {
                        if self.db["melting"][item].is_null() {
                            return Err("物品不可熔炼".into());
                        }
                        *target = json!({"item":item,"n":1,"progress":0,"paid":false})
                    } else {
                        if (self.db["items"][item]["cast"] == true) != (*area == "cast") {
                            return Err("模具格不匹配".into());
                        }
                        *target = json!({"item":item,"n":1})
                    }
                    self.consume(item, 1)?;
                    self.s["devices"][i]["paused"] = json!(false);
                } else {
                    if target.is_null() || !item.is_empty() {
                        return Err("格子为空或参数无效".into());
                    }
                    self.gain(st(&target["item"]), num(&target["n"]))?;
                    *target = V::Null;
                }
            }
            ["bottom", m] if num(&c["molten"][*m]) > 0 => {
                let order = list(&mut c["order"])?;
                order.retain(|x| x != m);
                order.insert(0, json!(m))
            }
            ["pour", uid] => {
                pour(self.db, &mut c, quantity(uid, 1, 1000000000)?)?;
                self.s["devices"][i]["paused"] = json!(false);
            }
            ["pour", uid, "auto"] => {
                let uid = quantity(uid, 1, 1000000000)?;
                let p = station(&mut c, uid)?;
                let enable = p["auto"] != true;
                p["auto"] = json!(enable);
                if enable {
                    self.s["devices"][i]["paused"] = json!(false);
                    if p["job"].is_null() {
                        if let Err(reason) = pour(self.db, &mut c, uid) {
                            station(&mut c, uid)?["status"] = json!(reason)
                        }
                    }
                }
            }
            _ => {
                return Err(
                    "casting 炉 install|lava|put|take|bottom|pour|feed 物品 数量|feed off".into(),
                )
            }
        }
        self.s["devices"][i]["casting"] = c;
        Ok(format!("浇铸操作完成 {}", a.join(" ")))
    }
}
