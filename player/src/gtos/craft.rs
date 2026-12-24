use super::*;
impl Game<'_> {
    fn submit(&mut self, r: &V, n: u64) -> Result<()> {
        let id = st(&r["id"]);
        let out = st(&r["out"]);
        let machine = st(&r["machine"]);
        if r["blocked"] == true
            || r["buildingOnly"] == true
            || r["castingOnly"] == true
            || r["audited"] != true && self.s["settings"]["strict"] == true
        {
            return Err("该配方不可直接制造".into());
        }
        if id != "bench" && r["beforeBench"] != true && !self.deployed("bench") {
            return Err("请先制造并部署工作台".into());
        }
        if r["unique"] == true && (n != 1 || self.count(out, true) > 0) {
            return Err("限造一个".into());
        }
        for (k, q) in entries(&r["catalysts"]) {
            if matches!(
                k.as_str(),
                "stencilTable" | "partBuilder" | "toolStation" | "nasaWorkbench"
            ) && !self.deployed(k)
                || self.count(k, true) < num(q)
            {
                return Err(format!("缺少催化剂或未部署 {k}"));
            }
        }
        let mut outputs = if r["outputs"].is_object() {
            r["outputs"].clone()
        } else {
            json!({(out):r["n"]})
        };
        let free = self.sandbox();
        if r["chanceOutputs"].is_object()
            || real(&r["steam"]) > 0.
            || real(&r["eu"]) > 0.
            || !machine.is_empty() && (machine != "furnace" || num(&r["fuelTicks"]) == 0)
        {
            return Err("请使用相应机器或专用工艺".into());
        }
        let furnace = if machine == "furnace" {
            let d = arr(&self.s["devices"]).iter().find(|d| {
                self.local(d)
                    && d["type"] == "furnace"
                    && d["order"].is_null()
                    && d["active"].is_null()
                    && !arr(&self.s["groups"])
                        .iter()
                        .any(|g| id_in(&g["members"], st(&d["id"])))
                    && !arr(&self.s["jobs"])
                        .iter()
                        .any(|j| id_in(&j["machines"], st(&d["id"])))
            });
            let fid = d.ok_or("缺少空闲普通熔炉")?["id"].clone();
            self.consume("coal", n.div_ceil(8))?;
            Some(fid)
        } else {
            None
        };
        if r["cauldronCraft"] == true {
            self.wash(n)?
        }
        if !free {
            for (k, q) in entries(&r["input"]) {
                self.consume(k, num(q) * n)?
            }
        }
        for (k, q) in entries(&r["tools"]) {
            self.wear(k, num(q) * n)?
        }
        if let Some(fid) = furnace {
            let total = real(&r["seconds"]) * n as f64;
            let batches = vec![outputs.clone(); n as usize];
            for q in outputs.as_object_mut().ok_or("无效产物")?.values_mut() {
                *q = json!(num(q) * n)
            }
            let jid = self.uid("j");
            let mut job = json!({"id":jid,"recipe":id,"n":n,"dim":self.dim,"remaining":total,"total":total,"machines":[fid],"machineOutput":true,"batchVersion":1,"completed":0,"batchOutputs":batches,"coalReserved":n.div_ceil(8),"outputs":outputs});
            if free {
                job["freeInputs"] = json!(true)
            }
            list(&mut self.s["jobs"])?.push(job);
        } else {
            for (k, q) in entries(&outputs) {
                self.gain(k, num(q) * n)?
            }
            add_to(&mut self.s["stats"], "crafted", n)
        }
        Ok(())
    }
    pub(super) fn take(&mut self, index: usize, id: &str, n: u64, side: &str) -> Result<()> {
        let buffer = &mut self.s["devices"][index]["itemBuffer"][side];
        let old = num(&buffer[id]);
        if old < n {
            return Err(format!("{id} 缓存不足，现有 {old}，需要 {n}"));
        }
        if n == old {
            buffer.as_object_mut().ok_or("无缓存")?.remove(id);
        } else {
            buffer[id] = json!(old - n)
        }
        self.gain(id, n)
    }
    fn repair(&mut self, id: &str, full: bool) -> Result<String> {
        if !self.deployed("toolStation") {
            return Err("请先部署工具装配台".into());
        }
        let index = arr(&self.s["tinkers"]["tools"])
            .iter()
            .position(|t| t["id"] == id)
            .ok_or("找不到工具实例")?;
        let t = &self.s["tinkers"]["tools"][index];
        let tool = st(&t["type"]).to_owned();
        let (max, old, times) = (
            num(&t["maxDurability"]),
            num(&t["durability"]),
            num(&t["repairs"]),
        );
        if old >= max || max != num(&self.db["items"][&tool]["durability"]) {
            return Err("请选择损坏的工具".into());
        }
        let mut current = old;
        let mut used = 0;
        while current < max {
            let q = (50 + max * 4 / 5) * (100u64.saturating_sub(times + used)).max(50) / 100;
            current = (current + q).min(max);
            used += 1;
            if !full {
                break;
            }
        }
        self.consume(st(&self.db["items"][&tool]["repairMaterial"]), used)?;
        let t = &mut self.s["tinkers"]["tools"][index];
        t["durability"] = json!(current);
        add_to(t, "repairs", used);
        add_to(&mut self.s["tools"], &tool, current - old);
        Ok(format!("已修复 {id} 耐久 {current}/{max}"))
    }
    pub(super) fn manufacture(&mut self, cmd: &str, a: &[&str]) -> Result<String> {
        if cmd == "jobs" {
            arity(a, 0, 0)?;
            return Ok(rows(
                arr(&self.s["jobs"])
                    .iter()
                    .map(|j| {
                        format!(
                            "{} {} 剩余 {} 秒 {}",
                            st(&j["id"]),
                            st(&j["recipe"]),
                            j["remaining"],
                            st(&j["blocked"])
                        )
                    })
                    .chain(
                        arr(&self.s["devices"])
                            .iter()
                            .filter(|d| d["order"].is_object())
                            .map(|d| format!("{} {}", st(&d["id"]), d["order"])),
                    ),
            ));
        }
        arity(a, 1, 2)?;
        let id = a[0];
        if cmd == "repair" {
            if !matches!(a.get(1), None | Some(&"once") | Some(&"full")) {
                return Err("repair 工具实例 [once|full]".into());
            }
            return self.repair(id, a.get(1) == Some(&"full"));
        }
        let n = quantity(a.get(1).unwrap_or(&"1"), 1, 999)?;
        let recipes = &self.db["recipes"];
        if cmd == "recipe" {
            let scale = |m: &V| {
                entries(m)
                    .map(|(k, q)| format!("{k}×{}", num(q) * n))
                    .collect::<Vec<_>>()
                    .join(" ")
            };
            return Ok(rows(
                entries(recipes)
                    .filter(|(k, r)| {
                        *k == id || r["out"] == id || self.db["items"][st(&r["out"])]["name"] == id
                    })
                    .map(|(k, r)| {
                        format!(
                            "{k} → {} ×{}  原料 {}  工具 {}  保留 {}  {} {} 秒/批",
                            st(&r["out"]),
                            num(&r["n"]) * n,
                            scale(&r["input"]),
                            scale(&r["tools"]),
                            r["catalysts"],
                            st(&r["machine"]),
                            r["seconds"]
                        )
                    }),
            ));
        }
        let r = &recipes[id];
        if r.is_null() {
            return Err(format!("未知配方 {id}"));
        }
        if cmd == "craft" {
            self.submit(r, n)?;
            return Ok(format!("已提交 {id} ×{n}"));
        }
        if r["machine"] != "furnace" || !(1..=64).contains(&num(&r["n"])) {
            return Err("需要普通熔炉配方".into());
        }
        if !DEV {
            if num(&r["n"]) * n > 64 {
                return Err("单次烧制产物不能超过一格，请拆单".into());
            }
            self.submit(r, n)?;
            return Ok(format!(
                "熔炉已接单 {id} ×{n}，使用 run 或 speed on 推进，完成后 take"
            ));
        }
        let mut left = n;
        while left > 0 {
            let batch = left.min(64 / num(&r["n"]));
            self.submit(r, batch)?;
            let job = arr(&self.s["jobs"]).last().ok_or("任务未创建")?;
            let jid = job["id"].clone();
            let fid = job["machines"][0].clone();
            self.advance(real(&job["total"]))?;
            if arr(&self.s["jobs"]).iter().any(|j| j["id"] == jid) {
                return Err("未完成，请检查暂停或缓存容量".into());
            }
            let i = arr(&self.s["devices"])
                .iter()
                .position(|d| d["id"] == fid)
                .ok_or("熔炉不存在")?;
            self.take(i, st(&r["out"]), num(&r["n"]) * batch, "out")?;
            left -= batch;
        }
        Ok(format!(
            "已烧制并取出 {} ×{}  游戏 {} 秒",
            st(&r["out"]),
            num(&r["n"]) * n,
            self.s["environment"]["elapsed"]
        ))
    }
}

impl Game<'_> {
    pub(super) fn auto_craft(&mut self, cmd: &str, args: &[&str]) -> Result<String> {
        arity(args, 1, 2)?;
        let id = args[0];
        let r = &self.db["recipes"][id];
        if r.is_null() {
            return Err("配方不存在".into());
        }
        if cmd == "bookmark" {
            if args.len() == 2 && args[1] != "off" {
                return Err("bookmark 配方 [off]".into());
            }
            if self.s["bookmarks"].is_null() {
                self.s["bookmarks"] = json!({"items":[],"recipes":[]})
            }
            if !self.s["bookmarks"].is_object() {
                return Err("收藏格式错误".into());
            }
            let ids = list(&mut self.s["bookmarks"]["recipes"])?;
            if args.len() == 2 {
                ids.retain(|i| i != id)
            } else if !ids.iter().any(|i| i == id) {
                ids.push(json!(id))
            }
            return Ok(format!("收藏 {ids:?}"));
        }
        let n = quantity(args.get(1).unwrap_or(&"1"), 1, 999)?;
        let mut staged = self.clone();
        let mut steps = vec![];
        staged.hand_tree(r, n, &mut vec![], &mut steps)?;
        if cmd == "auto" {
            *self = staged
        }
        Ok(steps.join("\n"))
    }
    // Walk the player's selected recipes in order. Execute on a private copy
    // even for a plan, so durability, leftovers and stack limits are shared.
    fn hand_tree(
        &mut self,
        r: &V,
        n: u64,
        path: &mut Vec<String>,
        steps: &mut Vec<String>,
    ) -> Result<()> {
        let id = st(&r["id"]);
        if !st(&r["machine"]).is_empty() || n > 999 {
            return Err(format!("{id} 必须单独加工或拆批"));
        }
        if path.iter().any(|i| i == id) || path.len() >= 64 || steps.len() >= 512 {
            return Err("合成循环或计划过大".into());
        }
        path.push(id.to_string());
        for (k, q) in entries(&r["input"]) {
            let missing = (num(q) * n).saturating_sub(self.count(k, false));
            if missing == 0 {
                continue;
            }
            let sub = arr(&self.s["bookmarks"]["recipes"])
                .iter()
                .map(|s| &self.db["recipes"][st(s)])
                .find(|v| v["out"] == *k && num(&v["n"]) > 0 && st(&v["machine"]).is_empty())
                .ok_or_else(|| format!("缺少 {k} ×{missing}，请补充原料或收藏手工配方"))?;
            self.hand_tree(sub, missing.div_ceil(num(&sub["n"])), path, steps)?;
        }
        self.submit(r, n)?;
        path.pop();
        steps.push(format!("craft {id} {n}"));
        Ok(())
    }
}
