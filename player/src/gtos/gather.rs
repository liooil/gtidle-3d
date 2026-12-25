use super::*;

// Matches the UI's resourceSlot. Click pricing uses a different classification.
fn resource_slot(id: &str, item: &V) -> &'static str {
    if real(&item["mobHealth"]) > 0. {
        return "sword";
    }
    if item["fluid"] == true {
        return "bucket";
    }
    match id {
        "log" | "resin" => "axe",
        "dirt" | "sand" | "gravel" | "clay" | "snowBlock" | "aluminiumGravelOre" => "shovel",
        "stick" | "string" | "sugarCane" | "slimeBall" | "wool" | "gunpowder" | "dyeSquidInk"
        | "blaze" | "blazePowder" => "sword",
        _ => "pick",
    }
}

fn click_wear(tool: &V) -> u64 {
    if tool["electric"] == true {
        10
    } else {
        1
    }
}

impl Game<'_> {
    fn preset_tool(&self, id: &str) -> &str {
        let items = &self.db["items"];
        let resource = &items[id];
        if let Some(required) = resource["requiredTool"].as_str() {
            // Forestry takes the first usable candidate in the original catalog order.
            return entries(items)
                .find_map(|(name, tool)| {
                    let role = tool["harvestRole"]
                        .as_str()
                        .unwrap_or_else(|| st(&tool["toolKind"]));
                    (tool["tool"] == true
                        && matches!(role, "scoop" | "grafter")
                        && role == required
                        && num(&self.s["tools"][name]) >= 1)
                        .then_some(name.as_str())
                })
                .unwrap_or("hand");
        }
        let mounted = st(&self.s["settings"]["gatherTools"][resource_slot(id, resource)]);
        let tool = &items[mounted];
        // A bucket is a container and is handled separately by hit().
        if tool["tool"] == true && self.count(mounted, true) >= click_wear(tool) {
            mounted
        } else {
            "hand"
        }
    }
    fn roll(&mut self, key: &str, def: &V, item: &str) {
        let i = &self.db["items"][item];
        let range = if def["itemRanges"][item].is_object() {
            &def["itemRanges"][item]
        } else if id_in(&def["mineralItems"], item) {
            &def["mineralRange"]
        } else {
            def
        };
        let min = num(&range["min"]);
        let max = num(&range["max"]);
        let n = if item.is_empty() {
            0
        } else {
            min + (self.random() * (max + 1 - min) as f64) as u64
        };
        let n = if item == "water" {
            1000
        } else if i["fluid"] == true {
            n * 1000
        } else if key.ends_with(":deep") && item == "stone" {
            1
        } else {
            n
        };
        self.s["pools"][key] = json!({"item":if item.is_empty(){None}else{Some(item)},"n":n,"work":0,"hits":0,"next":null});
    }
    fn explore(&mut self, key: &str, def: &V, discovery: bool) {
        let night =
            self.dim == "overworld" && real(&self.s["environment"]["elapsed"]) % 1200. >= 600.;
        let empty = if night && def["nightEmptyChance"].is_number() {
            real(&def["nightEmptyChance"])
        } else {
            real(&def["emptyChance"])
        };
        if !discovery && empty > 0. && self.random() < empty {
            self.roll(key, def, "");
            return;
        }
        let db = self.db;
        let weights = arr(&def["table"])
            .iter()
            .filter(|row| !discovery || row[0] != def["defaultItem"])
            .map(|row| {
                let id = st(&row[0]);
                let factor = if night && db["items"][id]["mob"] == true {
                    def["nightMobMultiplier"].as_f64().unwrap_or(1.)
                } else {
                    1.
                };
                (id, real(&row[1]) * factor)
            });
        let mut draw = self.random() * weights.clone().map(|(_, w)| w).sum::<f64>();
        for (id, w) in weights {
            draw -= w;
            if draw < 0. {
                self.roll(key, def, id);
                return;
            }
        }
    }
    fn probe_roll(&mut self, key: &str, def: &V, target: &str) -> Result<()> {
        if def["ore"] != true || !arr(&def["table"]).iter().any(|r| r[0] == target) {
            return Err("无效的探矿目标".into());
        }
        self.debit(balance::EXPLORE as f64, false)?;
        self.spend("probe", 1)?;
        self.roll(key, def, target);
        if num(&self.s["tools"]["probe"]) == 0 {
            if let Some(modes) = self.s["settings"]["resourceModes"].as_object_mut() {
                for m in modes.values_mut() {
                    if m.is_object() {
                        m["probeTarget"] = V::Null
                    }
                }
            }
        }
        Ok(())
    }
    fn reset_pool(&mut self, key: &str, def: &V, previous: &str) -> Result<()> {
        let mode = &self.s["settings"]["resourceModes"][key];
        let target = st(&mode["probeTarget"]).to_owned();
        if !target.is_empty() && num(&self.s["tools"]["probe"]) > 0 {
            return self.probe_roll(key, def, &target);
        }
        if def["explorable"] != false && def["infinite"] != true && mode["returnDefault"] == false {
            self.explore(key, def, false)
        } else if previous == def["defaultItem"]
            && real(&def["discoveryChance"]) > 0.
            && self.random() < real(&def["discoveryChance"])
        {
            self.explore(key, def, true)
        } else {
            self.roll(key, def, st(&def["defaultItem"]))
        }
        Ok(())
    }
    fn seek(&mut self, key: &str, def: &V, target: &str) -> Result<()> {
        if !target.is_empty() && def["defaultItem"] == target && def["infinite"] != true {
            self.charge_search(st(&def["id"]))?;
            if key.ends_with(":deep") {
                self.s["settings"]["resourceModes"][key] =
                    json!({"returnDefault":false,"probeTarget":null});
            }
            self.roll(key, def, target);
            return Ok(());
        }
        if def["explorable"] == false {
            return Err("该资源池不可探索，请开采默认资源或使用探矿器".into());
        }
        for _ in 0..10000 {
            self.charge_search(st(&def["id"]))?;
            self.explore(key, def, false);
            if target.is_empty() || self.s["pools"][key]["item"] == target {
                return Ok(());
            }
        }
        Err("探索达到上限".into())
    }
    fn hit(&mut self, key: &str, def: &V, explicit: Option<&str>) -> Result<()> {
        let p = &self.s["pools"][key];
        let id = st(&p["item"]).to_owned();
        let id = id.as_str();
        // Resolve after each roll, then release the borrow on settings before spending.
        let selected;
        let tool = match explicit {
            Some(tool) => tool,
            None => {
                selected = self.preset_tool(id).to_owned();
                selected.as_str()
            }
        };
        let i = &self.db["items"][id];
        let t = &self.db["items"][tool];
        if id.is_empty() {
            return Err("没有发现资源，请探索".into());
        }
        if tool != "hand" && t["tool"] != true {
            return Err("无效工具".into());
        }
        let role = if t["harvestRole"].is_string() {
            st(&t["harvestRole"])
        } else if t["toolKind"].is_string() {
            st(&t["toolKind"])
        } else if tool == "flintHammer" {
            "hammer"
        } else {
            tool
        };
        if i["requiredTool"].is_string() && i["requiredTool"] != role {
            return Err("需要专用采集工具".into());
        }
        let mining = matches!(role, "pick" | "hammer" | "drill");
        let level = num(&i["harvestLevel"]);
        if !matches!(id, "stone" | "coal")
            && i["harvestLevel"].is_number()
            && (!mining || !t["harvestLevel"].is_number() || num(&t["harvestLevel"]) < level)
        {
            return Err(format!("{id} 需要至少 {level} 级镐或采矿锤"));
        }
        let fluid = i["fluid"] == true;
        let bucket = if fluid {
            let kind = &self.s["settings"]["gatherTools"]["bucket"];
            let index = arr(&self.s["containers"])
                .iter()
                .position(|d| {
                    d["type"] == *kind
                        && d["storage"] == "inventory"
                        && d["deployed"] == false
                        && d["content"].is_null()
                })
                .ok_or("请装备桶并保留同类空桶")?;
            let allowed = &self.db["items"][st(kind)]["fluidContainer"]["allowed"];
            if allowed.is_array() && !id_in(allowed, id) {
                return Err("桶不能装入该流体".into());
            }
            Some(index)
        } else {
            None
        };
        let effort = if key.ends_with(":deep") && id == "stone" {
            1.
        } else {
            i["mobHealth"].as_f64().or(i["hard"].as_f64()).unwrap_or(1.)
        };
        let eff = real(&t["eff"]).max(1.);
        let increment = if i["mobHealth"].is_number() {
            if role == "sword" {
                real(&t["attack"]).max(real(&t["damage"])).max(1.)
            } else {
                1.
            }
        } else if i["gatherRole"] == "pick" {
            if mining {
                eff * (1.
                    + num(&t["harvestLevel"]).saturating_sub(level) as f64
                        * real(&self.db["bonus"]))
            } else {
                1.
            }
        } else if id_in(&t["targets"], id)
            || role == "shovel" && matches!(id, "dirt" | "aluminiumGravelOre")
        {
            eff
        } else {
            1.
        };
        let work = real(&p["work"]) + increment;
        self.charge_click(id)?;
        if tool != "hand" {
            self.spend(tool, click_wear(t))?;
        }
        add_to(&mut self.s["stats"], "clicks", 1);
        let p = &mut self.s["pools"][key];
        if work < effort {
            p["work"] = json!(work);
            add_to(p, "hits", 1);
            return Ok(());
        }
        let unit = if fluid { 1000 } else { 1 };
        let mut drop = p["unitDrop"].clone();
        let left = num(&p["n"]).checked_sub(unit).ok_or("剩余资源无效")?;
        let sapling = p["saplingDropped"] == true;
        if id == "clay" {
            drop = json!({"clay":4})
        }
        if id == "redstone" && !matches!(num(&drop[id]), 4 | 5) {
            drop = json!({"redstone":4+(self.random()*2.) as u64})
        }
        if drop.is_null() {
            drop = match id {
                "leaves" => {
                    if self.random() < 0.15 || left == 0 && !sapling {
                        json!({"sapling":1})
                    } else {
                        json!({})
                    }
                }
                "forestry_colony" => json!({"forestry_colony":1,"forestry_comb":1}),
                "witherSkull" => {
                    json!({"bone":(self.random()*3.)as u64,"coal":(self.random()*3.)as u64,"witherSkull":u64::from(self.random()<0.025)})
                }
                "gravel" if self.random() < 0.1 => json!({"flint":1}),
                _ => json!({(id):unit}),
            };
        }
        for (k, q) in entries(&drop).filter(|(_, v)| num(v) > 0) {
            if let Some(idx) = bucket {
                self.s["containers"][idx]["content"] = json!({"id":k,"n":q});
                self.capacity("inventory")?;
                add_to(&mut self.s["history"], k, num(q))
            } else {
                self.gain(k, num(q))?;
            }
        }
        add_to(&mut self.s["stats"], "gathered", unit);
        if left == 0 {
            self.reset_pool(key, def, id)?
        } else {
            let p = &mut self.s["pools"][key];
            p["work"] = json!(0);
            p["hits"] = json!(0);
            p["n"] = json!(left);
            if drop["sapling"] == 1 {
                p["saplingDropped"] = json!(true)
            }
            if let Some(obj) = p.as_object_mut() {
                obj.remove("unitDrop");
                obj.remove("drops");
            }
        }
        Ok(())
    }
    pub(super) fn resources(&mut self, cmd: &str, a: &[&str]) -> Result<String> {
        let pid = a.first().copied().unwrap_or("");
        let arg = a.get(1).copied().unwrap_or("");
        if cmd == "bucket" {
            arity(a, 1, 1)?;
            if self.db["items"][pid]["portableFluid"] != true || self.count(pid, true) == 0 {
                return Err("需要已有的桶".into());
            }
            self.s["settings"]["gatherTools"]["bucket"] = json!(pid);
            return Ok(format!("采集桶 {pid}"));
        }
        let defs = &self.db["dims"][&self.dim]["pools"];
        let def = &defs[pid];
        let key = format!("{}:{pid}", self.dim);
        if pid.is_empty() && cmd == "pools" {
            return Ok(rows(
                entries(defs)
                    .filter(|(id, _)| *id != "snow" || self.s["environment"]["weather"] == "snow")
                    .map(|(k, d)| {
                        format!(
                            "{k} {}  默认 {}  {}",
                            st(&d["name"]),
                            d["defaultItem"],
                            self.s["pools"][format!("{}:{k}", self.dim)]
                        )
                    }),
            ));
        }
        if def.is_null() || pid == "snow" && self.s["environment"]["weather"] != "snow" {
            return Err("当前没有该资源池".into());
        }
        if cmd == "pools" {
            arity(a, 1, 1)?;
            return Ok(format!(
                "{pid} {} {}\n资源 {}",
                st(&def["name"]),
                self.s["pools"][&key],
                arr(&def["table"])
                    .iter()
                    .map(|x| st(&x[0]))
                    .collect::<Vec<_>>()
                    .join(" ")
            ));
        }
        let before = num(&self.s["stats"]["clicks"]);
        if matches!(cmd, "collect" | "explore")
            && !arg.is_empty()
            && !arr(&def["table"]).iter().any(|r| r[0] == arg)
        {
            return Err(format!("池中没有 {arg}"));
        }
        match cmd {
            "explore" => {
                arity(a, 1, 2)?;
                self.seek(&key, def, arg)?
            }
            "default" => {
                arity(a, 1, 1)?;
                self.charge_search(pid)?;
                if pid == "deep" {
                    self.s["settings"]["resourceModes"][&key] =
                        json!({"returnDefault":false,"probeTarget":null})
                }
                self.roll(&key, def, st(&def["defaultItem"]))
            }
            "probe" => {
                arity(a, 2, 2)?;
                if def["ore"] != true {
                    return Err("需要矿脉".into());
                }
                let back = self.s["settings"]["resourceModes"][&key]["returnDefault"]
                    .as_bool()
                    .unwrap_or(pid != "deep");
                self.s["settings"]["resourceModes"][&key] =
                    json!({"returnDefault":back,"probeTarget":if arg=="off"{None}else{Some(arg)}});
                if arg != "off" {
                    self.probe_roll(&key, def, arg)?
                }
            }
            "gather" | "collect" => {
                if self.s["pools"][&key].is_null() {
                    self.roll(&key, def, st(&def["defaultItem"]))
                }
                if cmd == "gather" {
                    arity(a, 1, 3)?;
                    let (tool, times) = if a.len() == 2 && arg.bytes().all(|b| b.is_ascii_digit()) {
                        (None, arg)
                    } else {
                        (a.get(1).copied(), a.get(2).copied().unwrap_or("1"))
                    };
                    for _ in 0..quantity(times, 1, 100000)? {
                        self.hit(&key, def, tool)?;
                    }
                } else {
                    arity(a, 3, 4)?;
                    let target = self.count(arg, true) + quantity(a[2], 1, 1000000)?;
                    while self.count(arg, true) < target {
                        if num(&self.s["stats"]["clicks"]) - before >= 100000 {
                            return Err("超过采集点击上限".into());
                        }
                        if self.s["pools"][&key]["item"] != arg {
                            self.seek(&key, def, arg)?
                        }
                        self.hit(&key, def, a.get(3).copied())?;
                    }
                }
            }
            _ => return Err("未知采集命令".into()),
        }
        Ok(format!(
            "点击 {}  {pid} {}",
            num(&self.s["stats"]["clicks"]) - before,
            self.s["pools"][&key]
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preset_electric_threshold_and_slot_mapping() {
        let mut db = catalog().unwrap();
        // Current catalog has no electric gathering tool. Exercise the host's
        // electric flag separately from electricTool and its charge store.
        db["items"]["testAxe"] = json!({"tool":true,"electric":true,"targets":["log"],"eff":4});
        let mut g = Game {
            db: &db,
            s: db["initial"].clone(),
            dim: "overworld".into(),
            rng: 1,
        };
        g.s["settings"]["gatherTools"] = json!({"axe":"testAxe","bucket":"bucket"});
        g.s["timeBottle"]["seconds"] = json!(100);
        g.s["tools"]["testAxe"] = json!(9);
        assert_eq!(g.preset_tool("log"), "hand");
        g.s["tools"]["testAxe"] = json!(10);
        assert_eq!(g.preset_tool("resin"), "testAxe");
        assert_eq!(g.preset_tool("water"), "hand");
        g.resources("gather", &["forest", "2"]).unwrap();
        assert_eq!(g.s["tools"]["testAxe"], 0);
        assert_eq!(g.s["inventory"]["log"], 1);
        assert_eq!(g.s["pools"]["overworld:forest"]["work"].as_f64(), Some(1.));
        for id in [
            "dirt",
            "sand",
            "gravel",
            "clay",
            "snowBlock",
            "aluminiumGravelOre",
        ] {
            assert_eq!(resource_slot(id, &db["items"][id]), "shovel");
        }
        for id in [
            "stick",
            "string",
            "sugarCane",
            "slimeBall",
            "wool",
            "gunpowder",
            "dyeSquidInk",
            "blaze",
            "blazePowder",
        ] {
            assert_eq!(resource_slot(id, &db["items"][id]), "sword");
        }
        assert_eq!(resource_slot("other", &json!({"mobHealth":10})), "sword");
        assert_eq!(resource_slot("stone", &db["items"]["stone"]), "pick");
        assert_eq!(resource_slot("water", &db["items"]["water"]), "bucket");
    }
}
