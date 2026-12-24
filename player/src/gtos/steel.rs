use super::*;
impl Game<'_> {
    pub(super) fn wash(&mut self, n: u64) -> Result<()> {
        if n > 64 {
            return Err("每次最多洗一叠".into());
        }
        let idx = arr(&self.s["devices"])
            .iter()
            .position(|d| d["type"] == "cauldron" && self.local(d))
            .ok_or("请部署炼药锅")?;
        let pot = &self.s["devices"][idx];
        let work = real(&pot["fluidWork"]["cauldronWash"]) + 1000. / 3.;
        let q = (work + 1e-9).floor() as u64;
        if num(&pot["fluids"]["water"]) < q {
            self.consume("water", 1000)?;
            add_to(&mut self.s["devices"][idx]["fluids"], "water", 1000)
        }
        let d = &mut self.s["devices"][idx];
        d["fluidWork"]["cauldronWash"] = json!((work - q as f64).max(0.));
        d["fluids"]["water"] = json!(num(&d["fluids"]["water"]) - q);
        Ok(())
    }
    // Brick blast furnaces have no steam or electric cost. The prepaid active
    // batch owns rolled by-products, including while its output is blocked.
    pub(super) fn blast(&mut self, i: usize, seconds: f64) -> Result<()> {
        let mut d = self.s["devices"][i].take();
        if !arr(&d["queue"]).is_empty()
            || !d["pendingOrder"].is_null()
            || !d["groupOrder"].is_null()
            || d["output"] != "machine"
            || arr(&self.s["edges"])
                .iter()
                .any(|e| e["from"] == d["id"] || e["to"] == d["id"])
        {
            return Err("砖高炉仅支持独立机器缓存订单".into());
        }
        let mut budget = seconds;
        while budget > 1e-9 {
            if d["order"].is_null() {
                let Some(r) = arr(&self.db["items"]["brickBlast"]["recipes"])
                    .iter()
                    .map(|x| &self.db["recipes"][st(x)])
                    .find(|r| {
                        entries(&r["input"]).all(|(k, q)| num(&d["itemBuffer"]["in"][k]) >= num(q))
                    })
                else {
                    break;
                };
                d["order"] = json!({"recipe":r["id"],"mode":"finite","batch":1,"remaining":1,"done":0,"automatic":true});
            }
            let r = &self.db["recipes"][st(&d["order"]["recipe"])];
            if r["machine"] != "brickBlast"
                || !matches!(st(&d["order"]["mode"]), "finite" | "infinite")
            {
                return Err("砖高炉订单不兼容".into());
            }
            if d["active"].is_null() {
                let input = &mut d["itemBuffer"]["in"];
                if entries(&r["input"]).any(|(k, q)| num(&input[k]) < num(q)) {
                    d["status"] = json!("缺少材料");
                    break;
                }
                for (k, q) in entries(&r["input"]) {
                    input[k] = json!(num(&input[k]) - num(q))
                }
                let mut outputs = json!({(st(&r["out"])):r["n"]});
                for (k, chance) in entries(&r["chanceOutputs"]) {
                    if self.random() * 10000. < real(&chance["chance"]) {
                        outputs[k] = chance["n"].clone()
                    }
                }
                d["active"] = json!({"remaining":r["seconds"],"total":r["seconds"],"output":r["out"],"n":r["n"],"outputs":outputs,"steamRate":0,"batches":1})
            }
            let job = &mut d["active"];
            let step = real(&job["remaining"]).min(budget);
            let left = real(&job["remaining"]) - step;
            budget -= step;
            job["remaining"] = json!(left);
            if left > 1e-8 {
                d["progress"] = json!(1. - left / real(&r["seconds"]));
                d["status"] = json!("运行中");
                break;
            }
            let mut buf = d["itemBuffer"]["out"].clone();
            for (k, q) in entries(&d["active"]["outputs"]) {
                add_to(&mut buf, k, num(q))
            }
            if inventory::slots(&buf) > 2 {
                d["status"] = json!("输出缓存已满");
                d["progress"] = json!(1);
                break;
            }
            d["itemBuffer"]["out"] = buf;
            for (k, q) in entries(&d["active"]["outputs"]) {
                add_to(&mut self.s["history"], k, num(q))
            }
            add_to(&mut self.s["stats"], "crafted", 1);
            d["active"] = V::Null;
            d["progress"] = json!(0);
            d["status"] = json!("空转");
            add_to(&mut d["order"], "done", 1);
            if d["order"]["mode"] == "finite" {
                let n = num(&d["order"]["remaining"])
                    .checked_sub(1)
                    .ok_or("订单数量无效")?;
                if n == 0 {
                    d["order"] = V::Null
                } else {
                    d["order"]["remaining"] = json!(n)
                }
            }
        }
        self.s["devices"][i] = d;
        Ok(())
    }
}
