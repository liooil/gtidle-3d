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
            ["off" | "关闭" | "不使用"] => (),
            _ => return Err("speed [on|off]".into()),
        }
        Ok(format!("不使用时间之瓶，余量 {balance} 秒；on 将立即用尽"))
    }
    pub(super) fn wind_event(&mut self, e: &mut V) {
        let change = if self.random() < 0.25 {
            -1.
        } else if self.random() < 0.35 {
            1.
        } else {
            0.
        };
        e["wind"] = json!((real(&e["wind"]) + change).clamp(0., 80.));
        e["windDirection"] =
            json!((real(&e["windDirection"]) + 342. + 18. * (self.random() * 3.).floor()) % 360.);
    }
    pub(super) fn weather_event(&mut self, e: &mut V, elapsed: f64) -> f64 {
        let month = ((elapsed / 1200.).floor() + real(&e["calendarOffset"])).rem_euclid(360.) / 30.;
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
        90. + (self.random() * 150.).floor()
    }
    #[cfg(feature = "keeper")]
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
                self.wind_event(&mut e);
                wind = 6.4;
            }
            if weather <= 0. {
                weather = self.weather_event(&mut e, elapsed);
            }
        }
        e["elapsed"] = json!(real(&e["elapsed"]) + seconds);
        e["remaining"] = json!(weather);
        e["windRemaining"] = json!(wind);
        self.s["environment"] = e;
    }
    // Validate prepaid work once when binding a player world. No command may
    // commit an order that would make the first real-time pulse fail.
    pub(super) fn check_jobs(&self, ctx: &crate::import::Context) -> Result<()> {
        let mut owners = HashSet::new();
        for j in arr(&self.s["jobs"]) {
            let fid = st(&j["machines"][0]);
            let i = ctx.device_index(fid).ok_or("熔炉不存在")?;
            let d = &self.s["devices"][i];
            if arr(&j["machines"]).len() != 1
                || !owners.insert(fid)
                || d["type"] != "furnace"
                || d["deployed"] != true
                || !d["active"].is_null()
                || !d["order"].is_null()
                || self.db["recipes"][st(&j["recipe"])]["machine"] != "furnace"
                || j["batchVersion"] != 1
                || j["machineOutput"] != true
                || !j["stopAt"].is_null()
                || !j["outputs"].is_object()
            {
                return Err(format!("暂不支持此类加工任务 {}", j["id"]));
            }
            let mut pending = json!({});
            for batch in arr(&j["batchOutputs"])
                .iter()
                .skip(num(&j["completed"]) as usize)
            {
                if !batch.is_object() {
                    return Err("预付批次产物无效".into());
                }
                for (key, q) in entries(batch) {
                    if ctx.item_index(key).is_none()
                        || self.db["items"][key].is_null()
                        || !q
                            .as_u64()
                            .is_some_and(|n| (1..=1_000_000_000_000).contains(&n))
                    {
                        return Err("预付批次产物无效".into());
                    }
                    add_to(&mut pending, key, num(q));
                }
            }
            if pending != j["outputs"] {
                return Err("预付批次与待交付数量不符".into());
            }
        }
        Ok(())
    }
    pub(super) fn manufacturing(
        &mut self,
        seconds: f64,
        mut network: Option<(&crate::import::Context, &mut crate::factory::Factory)>,
    ) -> Result<()> {
        if arr(&self.s["jobs"]).is_empty() {
            return Ok(());
        }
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
            let fid = st(&j["machines"][0]);
            let idx = match &network {
                Some((ctx, _)) => ctx.device_index(fid),
                None => arr(&self.s["devices"]).iter().position(|d| d["id"] == fid),
            }
            .ok_or("熔炉不存在")?;
            let d = &self.s["devices"][idx];
            if d["type"] != "furnace" || d["deployed"] != true {
                return Err("熔炉不存在".into());
            }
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
                let target = network.as_mut().and_then(|(ctx, factory)| {
                    let machine = ctx.machine_index(st(&j["machines"][0]))?;
                    Some((*ctx, &mut **factory, machine))
                });
                let delivered = if let Some((ctx, factory, machine)) = target {
                    let mut goods = Vec::new();
                    for (k, q) in entries(out) {
                        goods.push((ctx.item_index(k).ok_or("批次产物错误")?, num(q)))
                    }
                    factory.prepaid_output(machine, &goods)
                } else {
                    let mut buf = self.s["devices"][idx]["itemBuffer"]["out"].clone();
                    for (k, q) in entries(out) {
                        add_to(&mut buf, k, num(q))
                    }
                    if inventory::slots(&buf) > 1 {
                        false
                    } else {
                        self.s["devices"][idx]["itemBuffer"]["out"] = buf;
                        true
                    }
                };
                if !delivered {
                    j["blocked"] = json!("输出缓存已满");
                    break;
                }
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
                "已提交 {} ×{n}，等待生产或使用 speed on 加速，完成后 unload",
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
            self.process_until(i, left, timeout)?;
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
        // Compatibility for DEV commands that still submit a duration directly.
        let mut phase = clock::Clock::restore(real(&self.s["nativeFactoryTickRemainder"]));
        let ticks =
            phase.extra(std::time::Duration::try_from_secs_f64(dt).map_err(|_| "无效的开发时长")?);
        if ticks > 0 {
            let mut world = world::World::build(self.clone())?;
            for _ in 0..ticks {
                world.step_one_tick()?;
            }
            *self = world.snapshot()?;
        }
        self.s["nativeFactoryTickRemainder"] = json!(phase.fraction());
        Ok(format!(
            "游戏 {} 秒  推进 {dt} 秒",
            self.s["environment"]["elapsed"]
        ))
    }
    #[cfg(feature = "keeper")]
    pub(super) fn advance_checked(&mut self, dt: f64, strict_routes: bool) -> Result<String> {
        if !strict_routes {
            return self.advance(dt);
        }
        self.keeper_factory_step(dt)?;
        self.flight(dt)?;
        self.manufacturing(dt, None)?;
        self.tick_casting(dt)?;
        Ok(format!(
            "游戏 {} 秒  推进 {dt} 秒",
            self.s["environment"]["elapsed"]
        ))
    }
}
