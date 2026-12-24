use super::*;
impl Game<'_> {
    pub(super) fn login(&mut self, now: u64) {
        let b = &mut self.s["timeBottle"];
        let seen = num(&b["seenAt"]);
        let offline = (now.saturating_sub(seen) / 1000) as f64;
        if offline > 0. {
            for k in ["seconds", "totalOffline"] {
                b[k] = json!((real(&b[k]) + offline).min(1e12))
            }
        }
        b["seenAt"] = json!(now.max(seen));
        b["rate"] = json!(1);
    }
    pub(super) fn speed(&mut self, a: &[&str]) -> Result<String> {
        let balance = real(&self.s["timeBottle"]["seconds"]);
        match a {
            [] => (),
            ["on" | "开启" | "使用"] if balance > 0. => {
                self.debit(balance, false)?;
                return self.advance(balance);
            }
            ["on" | "开启" | "使用"] => return Err("空瓶，无法加速".into()),
            ["off" | "关闭" | "不使用"] => (),
            _ => return Err("speed [on|off]".into()),
        }
        Ok(format!("不使用时间之瓶，余量 {balance} 秒；on 将立即用尽"))
    }
    pub(super) fn environment(&mut self, seconds: f64) {
        let mut e = self.s["environment"].take();
        let mut elapsed = real(&e["elapsed"]);
        let mut weather = real(&e["remaining"]);
        let mut wind = real(&e["windRemaining"]);
        let mut left = seconds;
        // Jump over inert intervals. Wind precedes weather on coincident events.
        while left > 0. {
            let dt = wind.min(weather).max(0.).min(left);
            left -= dt;
            elapsed += dt;
            weather -= dt;
            wind -= dt;
            if wind <= 0. {
                let change = if self.random() < 0.25 {
                    -1.
                } else if self.random() < 0.35 {
                    1.
                } else {
                    0.
                };
                e["wind"] = json!((real(&e["wind"]) + change).clamp(0., 80.));
                e["windDirection"] = json!(
                    (real(&e["windDirection"]) + 342. + 18. * (self.random() * 3.).floor()) % 360.
                );
                wind = 6.4;
            }
            if weather <= 0. {
                let month =
                    ((elapsed / 1200.).floor() + real(&e["calendarOffset"])).rem_euclid(360.) / 30.;
                let r = self.random();
                e["weather"] = json!(if r < 0.6 {
                    "clear"
                } else if !(2.0..11.0).contains(&month) {
                    "snow"
                } else if r < 0.9 {
                    "rain"
                } else {
                    "thunder"
                });
                weather = 90. + (self.random() * 150.).floor();
            }
        }
        e["elapsed"] = json!(real(&e["elapsed"]) + seconds);
        e["remaining"] = json!(weather);
        e["windRemaining"] = json!(wind);
        self.s["environment"] = e;
    }
    fn manufacturing(&mut self, seconds: f64) -> Result<()> {
        let mut jobs = std::mem::take(list(&mut self.s["jobs"])?);
        for j in &mut jobs {
            let r = &self.db["recipes"][st(&j["recipe"])];
            if r["machine"] != "furnace"
                || j["batchVersion"] != 1
                || j["machineOutput"] != true
                || !j["stopAt"].is_null()
                || !j["outputs"].is_object()
            {
                return Err("暂不支持此类加工任务，已取消推进".into());
            }
            let idx = arr(&self.s["devices"])
                .iter()
                .position(|d| {
                    d["id"] == j["machines"][0] && d["type"] == "furnace" && d["deployed"] == true
                })
                .ok_or("熔炉不存在")?;
            let d = &self.s["devices"][idx];
            if d["paused"] == true {
                continue;
            }
            let mut budget = seconds;
            let n = num(&j["n"]);
            let mut done = num(&j["completed"]);
            while done < n {
                let boundary = real(&r["seconds"]) * (n - done - 1) as f64;
                let remaining = real(&j["remaining"]);
                let step = budget.min((remaining - boundary).max(0.));
                budget -= step;
                j["remaining"] = json!((remaining - step).max(0.));
                if remaining - step > boundary + 1e-8 {
                    break;
                }
                let out = &j["batchOutputs"][done as usize];
                let mut buf = self.s["devices"][idx]["itemBuffer"]["out"].clone();
                for (k, q) in entries(out) {
                    add_to(&mut buf, k, num(q))
                }
                if inventory::slots(&buf) > 1 {
                    j["blocked"] = json!("输出缓存已满");
                    break;
                }
                self.s["devices"][idx]["itemBuffer"]["out"] = buf;
                let out = j["batchOutputs"][done as usize].take();
                for (k, q) in entries(&out) {
                    add_to(&mut self.s["history"], k, num(q));
                    let left = num(&j["outputs"][k])
                        .checked_sub(num(q))
                        .ok_or("批次产物错误")?;
                    if left == 0 {
                        j["outputs"].as_object_mut().ok_or("批次错误")?.remove(k);
                    } else {
                        j["outputs"][k] = json!(left)
                    }
                }
                j["batchOutputs"][done as usize] = json!({});
                done += 1;
                j["completed"] = json!(done);
                j.as_object_mut().ok_or("任务无效")?.remove("blocked");
                add_to(&mut self.s["stats"], "crafted", 1);
            }
        }
        jobs.retain(|j| num(&j["completed"]) < num(&j["n"]));
        self.s["jobs"] = V::Array(jobs);
        Ok(())
    }
    pub(super) fn process(&mut self, i: usize, a: &[&str]) -> Result<String> {
        arity(a, 1, 3)?;
        let n = quantity(a.get(1).unwrap_or(&"1"), 1, 999)?;
        let timeout = quantity(a.get(2).unwrap_or(&"86400"), 1, 86400)?;
        let d = &self.s["devices"][i];
        if inventory::slots(&d["itemBuffer"]["out"]) != 0 {
            return Err("请先清空产物".into());
        }
        let brick = d["type"] == "brickBlast";
        self.order(i, &a[..a.len().min(2)])?;
        let r = &self.db["recipes"][a[0]];
        let mut needs = json!({});
        for (k, q) in entries(&r["catalysts"]) {
            add_to(&mut needs, k, num(q))
        }
        for (k, q) in entries(&r["input"]) {
            add_to(&mut needs, k, num(q) * n)
        }
        let mut buf = self.s["devices"][i]["itemBuffer"]["in"].clone();
        for (id, q) in entries(&needs) {
            if self.db["items"][id]["fluid"] == true {
                continue;
            }
            let missing = num(q).saturating_sub(num(&buf[id]));
            if missing > 0 {
                self.consume(id, missing)?;
                add_to(&mut buf, id, missing);
            }
        }
        let d = &mut self.s["devices"][i];
        if inventory::slots(&buf) > num(&self.db["items"][st(&d["type"])]["itemSlots"]["in"]) {
            return Err("输入空间不足".into());
        }
        d["itemBuffer"]["in"] = buf;
        d.as_object_mut()
            .ok_or("设备无效")?
            .remove("itemSlotLayout");
        if !DEV {
            return Ok(format!(
                "已提交 {} ×{n}，使用 run 实时运行或 speed on 耗瓶，完成后 unload",
                a[0]
            ));
        }
        if brick {
            let time = real(&r["seconds"]) * n as f64;
            if time > timeout as f64 {
                return Err("加工超时".into());
            }
            self.advance(time)?;
            if self.s["devices"][i]["order"].is_object() {
                return Err("加工未完成".into());
            }
        }
        let order = &self.s["devices"][i]["order"];
        if order.is_object() && order["automatic"] != true {
            let left = num(&order["remaining"]);
            let elapsed = self.factory_tick(timeout as f64, Some((i, left)))?;
            self.flight(elapsed)?;
            self.manufacturing(elapsed)?;
            self.tick_casting(elapsed)?;
        }
        let outputs = self.s["devices"][i]["itemBuffer"]["out"].clone();
        for (id, q) in entries(&outputs).filter(|(_, q)| num(q) > 0) {
            self.take(i, id, num(q), "out")?
        }
        Ok(format!(
            "加工 {} ×{n}，取出 {outputs}，游戏 {} 秒",
            a[0], self.s["environment"]["elapsed"]
        ))
    }
    pub(super) fn advance(&mut self, dt: f64) -> Result<String> {
        self.advance_checked(dt, false)
    }
    pub(super) fn advance_checked(&mut self, dt: f64, strict_routes: bool) -> Result<String> {
        self.factory_step(dt, None, strict_routes)?;
        self.flight(dt)?;
        self.manufacturing(dt)?;
        self.tick_casting(dt)?;
        Ok(format!(
            "游戏 {} 秒  推进 {dt} 秒",
            self.s["environment"]["elapsed"]
        ))
    }
}
