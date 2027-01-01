//! Paid research queue. A station and its computer run in lock-step.
use super::industry::catalog;
use super::*;
fn seconds(r: &V) -> f64 {
    if r["station"].is_string() {
        let capacity = real(&catalog()["orbit"]["computation"]["capacity"]);
        (real(&r["totalComputation"]) * 20. / capacity)
            .ceil()
            .max(1.)
            / 20.
    } else {
        real(&r["ticks"]) / 20.
    }
}
fn materials(r: &V) -> V {
    let mut bill = json!({"dataStick":1,(st(&r["id"])):1});
    if r["fluid"].is_string() {
        bill[st(&r["fluid"])] = r["amount"].clone();
    }
    bill
}
fn machines(s: &V, r: &V, dim: &str, held: &HashSet<usize>) -> Option<Vec<(usize, f64)>> {
    let station = r["station"].is_string();
    let cap = &catalog()["orbit"]["computation"];
    if station && real(&r["minimumComputationPerSec"]) > real(&cap["capacity"]) {
        return None;
    }
    let mut unit = None;
    let mut pc = None;
    let mut best = f64::INFINITY;
    for (i, d) in arr(&s["devices"]).iter().enumerate() {
        let lab = &catalog()["labs"][st(&d["type"])];
        if lab.is_null()
            || held.contains(&i)
            || d["deployed"] != true
            || d["dim"] != dim
            || d["paused"] == true
            || d["active"].is_object()
            || d["pendingOrder"].is_object()
            || !arr(&d["queue"]).is_empty()
            || d["order"].is_object() && d["order"]["automatic"] != true
            || arr(&s["jobs"])
                .iter()
                .any(|j| id_in(&j["machines"], st(&d["id"])))
            || arr(&s["groups"])
                .iter()
                .any(|g| id_in(&g["members"], st(&d["id"])))
        {
            continue;
        }
        match st(&lab["kind"]) {
            "computer" if station && pc.is_none() => pc = Some(i),
            "station" if station && unit.is_none() => unit = Some(i),
            "scanner"
                if !station
                    && real(&lab["maxEut"]) >= real(&r["eut"])
                    && real(&lab["maxEut"]) < best =>
            {
                best = real(&lab["maxEut"]);
                unit = Some(i)
            }
            _ => {}
        }
    }
    let mut units = vec![(unit?, real(&r["eut"]) * real(&r["amperage"]).max(1.))];
    if station {
        units.push((pc?, real(&cap["power"])))
    }
    Some(units)
}
pub(super) fn validate(s: &V) -> Result<()> {
    let mut seen = HashSet::new();
    for job in arr(&s["orbit"]["studies"]) {
        let id = st(&job["id"]);
        let r = &catalog()["research"][id];
        if !seen.insert(id)
            || r.is_null()
            || s["orbit"]["research"][id] == true
            || !job["paused"].is_boolean()
            || !job["dim"].is_string()
            || !job["remaining"]
                .as_f64()
                .is_some_and(|t| (0.0..=seconds(r)).contains(&t))
            || real(&job["total"]) != seconds(r)
            || job["materials"] != materials(r)
        {
            return Err("无效科研记录".into());
        }
    }
    Ok(())
}
impl Game<'_> {
    pub(super) fn study(&mut self, a: &[&str]) -> Result<String> {
        self.home_industry()?;
        arity(a, 1, 2)?;
        let id = a[0];
        let action = a.get(1).copied().unwrap_or("start");
        let r = &catalog()["research"][id];
        if r.is_null() || self.s["orbit"]["research"][id] == true {
            return Err("未知科研或已完成".into());
        }
        let jobs = &self.s["orbit"]["studies"];
        if let Some(i) = arr(jobs).iter().position(|job| job["id"] == id) {
            match action {
                "pause" | "resume" => {
                    self.s["orbit"]["studies"][i]["paused"] = json!(action == "pause")
                }
                "cancel" => {
                    let job = list(&mut self.s["orbit"]["studies"])?.remove(i);
                    for (k, q) in entries(&job["materials"]) {
                        add_to(&mut self.s["orbit"]["stock"], k, num(q))
                    }
                }
                _ => return Err("项目已在队列中".into()),
            }
            for d in list(&mut self.s["devices"])? {
                if d["orbitStudy"] == id {
                    d.as_object_mut().unwrap().remove("orbitStudy");
                }
            }
        } else {
            if action != "start" || !self.unlocked(&self.dim) {
                return Err("不能启动此项目".into());
            }
            let station = r["station"].is_string();
            if machines(&self.s, r, &self.dim, &HashSet::new()).is_none()
                && !arr(jobs).iter().any(|j| {
                    j["dim"] == self.dim
                        && catalog()["research"][st(&j["id"])]["station"].is_string() == station
                })
            {
                return Err("缺少可用扫描仪或同维度研究站与量子计算机".into());
            }
            let bill = materials(r);
            let mut pay = bill.clone();
            if r["fluid"].is_string() {
                if let Some(i) = arr(&self.s["containers"]).iter().position(|c| {
                    c["type"] == r["id"]
                        && self.carried(c)
                        && c["content"]["id"] == r["fluid"]
                        && c["content"]["n"] == r["amount"]
                }) {
                    list(&mut self.s["containers"])?.remove(i);
                    for key in ["id", "fluid"] {
                        pay.as_object_mut().unwrap().remove(st(&r[key]));
                    }
                }
            }
            if station && self.s["orbit"]["stationLink"] != true {
                pay[st(&catalog()["orbit"]["computation"]["link"])] = json!(1)
            }
            for (k, q) in entries(&pay) {
                self.pay(k, num(q))?;
            }
            if station {
                self.s["orbit"]["stationLink"] = json!(true)
            }
            let t = seconds(r);
            list(&mut self.s["orbit"]["studies"])?.push(json!({"id":id,"dim":self.dim,"total":t,"remaining":t,"materials":bill,"paused":false,"status":"排队中"}));
        }
        add_to(&mut self.s["orbit"], "revision", 1);
        Ok(format!("科研 {action} {id}"))
    }
    pub(super) fn study_tick(
        &mut self,
        f: &mut crate::factory::Factory,
        ctx: &crate::import::Context,
    ) -> Result<()> {
        let jobs = std::mem::take(list(&mut self.s["orbit"]["studies"])?);
        let mut held = HashSet::new();
        for mut job in jobs {
            let id = st(&job["id"]).to_owned();
            let r = &catalog()["research"][&id];
            if job["paused"] == true {
                job["status"] = json!("研究已暂停")
            } else if let Some(units) = machines(&self.s, r, st(&job["dim"]), &held) {
                let mut step = real(&job["remaining"]).min(0.05);
                for &(i, rate) in &units {
                    let d = &self.s["devices"][i];
                    if ctx.device_index(st(&d["id"])) != Some(i) {
                        return Err("科研机器尚未接入电网".into());
                    }
                    held.insert(i);
                    step = step.min(f.device_energy(i) / (20. * rate));
                }
                let left = (real(&job["remaining"]) - step).max(0.);
                job["remaining"] = json!(left);
                job["status"] = json!(if step < 1e-9 {
                    "等待供电"
                } else {
                    "研究中"
                });
                for (i, rate) in units {
                    let need = step * 20. * rate;
                    let paid = f.drill_energy(i, need);
                    if (paid - need).abs() > 1e-6 {
                        return Err("科研电力扣减不一致".into());
                    }
                    let d = &mut self.s["devices"][i];
                    d["consumedRate"] = json!(paid * 20.);
                    if left <= 1e-8 {
                        d.as_object_mut().unwrap().remove("orbitStudy");
                        d["status"] = json!("研究完成")
                    } else {
                        d["orbitStudy"] = json!(id);
                        d["status"] = job["status"].clone()
                    }
                }
                if left <= 1e-8 {
                    self.s["orbit"]["research"][&id] = json!(true);
                    add_to(&mut self.s["orbit"], "revision", 1);
                    continue;
                }
            } else {
                job["status"] = json!("等待设备")
            }
            list(&mut self.s["orbit"]["studies"])?.push(job)
        }
        Ok(())
    }
}
