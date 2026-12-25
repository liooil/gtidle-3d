use super::*;
type Entity = (&'static str, usize);
impl Game<'_> {
    pub(super) fn resolve(&self, q: &str) -> Result<Entity> {
        let q = q.trim_start_matches('#');
        let mut hits = vec![];
        for field in ["devices", "containers"] {
            for (i, d) in arr(&self.s[field])
                .iter()
                .enumerate()
                .filter(|(_, d)| self.local(d))
            {
                let id = st(&d["id"]);
                let label = st(&d["label"]);
                let t = st(&d["type"]);
                if id.eq_ignore_ascii_case(q)
                    || if label.is_empty() {
                        id.get(1..) == Some(q)
                    } else {
                        label.eq_ignore_ascii_case(q)
                    }
                {
                    return Ok((field, i));
                }
                if t.eq_ignore_ascii_case(q) || self.db["items"][t]["name"] == q {
                    hits.push((field, i))
                }
            }
        }
        match hits.as_slice() {
            [one] => Ok(*one),
            [] => Err(format!("当前维度找不到 {q}")),
            _ => Err("多个匹配，请使用固定 ID".into()),
        }
    }
    pub(super) fn rename(&mut self, (f, i): Entity, name: &str) -> Result<()> {
        let name = if name == "-" { "" } else { name.trim() };
        if name.encode_utf16().count() > 24
            || name
                .chars()
                .any(|c| c.is_control() || "< >\"'#=".replace(' ', "").contains(c))
            || matches!(name.as_bytes().first(), Some(b'c' | b'C' | b'd' | b'D'))
                && name.len() > 1
                && name[1..].bytes().all(|c| c.is_ascii_digit())
        {
            return Err("编号无效".into());
        }
        let id = st(&self.s[f][i]["id"]);
        let key = if name.is_empty() { &id[1..] } else { name };
        if self.entities().any(|d| {
            let other = st(&d["id"]);
            let label = st(&d["label"]);
            other != id
                && key.eq_ignore_ascii_case(if label.is_empty() { &other[1..] } else { label })
        }) {
            return Err("编号已被使用".into());
        }
        self.s[f][i]["label"] = json!(name);
        Ok(())
    }
    pub(super) fn position_key(&self, d: &V) -> String {
        format!("connection:{}:{}", self.dim, st(&d["id"]))
    }
    fn summary(&self, d: &V) -> String {
        let t = st(&d["type"]);
        let p = &self.s["positions"][self.position_key(d)];
        format!(
            "{} {t} {} #{} {} {}",
            st(&d["id"]),
            st(&self.db["items"][t]["name"]),
            st(&d["label"]),
            if d["paused"] == true {
                "已暂停"
            } else {
                st(&d["status"])
            },
            if p.is_null() {
                "无卡片".into()
            } else {
                p.to_string()
            }
        )
    }
    pub(super) fn place(&mut self, (f, i): Entity, at: Option<(i64, i64)>) -> Result<()> {
        let d = &self.s[f][i];
        let item = &self.db["items"][st(&d["type"])];
        let key = self.position_key(d);
        let attached = self.s["positions"][&key].is_object();
        if at.is_some() && !attached {
            return Err("此设备没有连接卡片".into());
        }
        if arr(&item["ports"]).is_empty() && d["structureId"].is_null() && d["type"] != "portal" {
            return if f == "devices" && at.is_none() {
                Ok(())
            } else {
                Err("没有可用端口".into())
            };
        }
        let bounds = &self.s["boardBounds"][&self.dim];
        let coord = |k: &str| bounds[k].as_i64().ok_or("缺少画布边界");
        let (l, t, r, b) = (
            coord("left")?,
            coord("top")?,
            coord("right")?,
            coord("bottom")?,
        );
        if [l, t, r, b].iter().any(|n| n.unsigned_abs() > 10000000) {
            return Err("画布范围无效".into());
        }
        let (w, h) = (
            num(&item["size"]["width"]) as i64,
            num(&item["size"]["height"]) as i64,
        );
        let h = if d["type"] == "portal" { h.max(720) } else { h };
        let fits = |x: i64, y: i64| {
            if x < l || y < t || x + w > r || y + h > b {
                return false;
            }
            !entries(&self.s["positions"]).any(|(k, p)| {
                if *k == key || !k.starts_with(&format!("connection:{}:", self.dim)) {
                    return false;
                }
                let (px, py) = (real(&p["x"]), real(&p["y"]));
                (x as f64) < px + p["w"].as_f64().unwrap_or(240.)
                    && (x + w) as f64 > px
                    && (y as f64) < py + p["h"].as_f64().unwrap_or(560.)
                    && (y + h) as f64 > py
            })
        };
        let (x, y) = if let Some((x, y)) = at {
            let (x, y) = (
                ((x + 10).div_euclid(20)) * 20,
                ((y + 10).div_euclid(20)) * 20,
            );
            if !fits(x, y) {
                return Err("位置重叠或超出画布".into());
            }
            (x, y)
        } else {
            if attached {
                return Err("卡片已添加".into());
            }
            (t..=b - h)
                .step_by(40)
                .flat_map(|y| (l..=r - w).step_by(40).map(move |x| (x, y)))
                .take(1_000_000)
                .find(|&(x, y)| fits(x, y))
                .ok_or("没有可放置卡片的空间")?
        };
        if f == "containers" && !attached {
            let id = d["id"].clone();
            list(&mut self.s["boardCards"])?.push(id)
        }
        self.s["positions"][key] = json!({"x":x,"y":y,"w":w,"h":h,"fitted":true});
        Ok(())
    }
    fn deploy(&mut self, cmd: &str, a: &[&str]) -> Result<String> {
        arity(a, 1, 2)?;
        let q = a[0];
        let name = a
            .get(1)
            .map(|x| {
                x.strip_prefix("name=")
                    .filter(|v| !v.is_empty())
                    .ok_or("请输入 name=编号")
            })
            .transpose()?;
        let (f, i) = match cmd {
            "deploy" => {
                let mut pick = None;
                for f in ["devices", "containers"] {
                    for (i, d) in arr(&self.s[f])
                        .iter()
                        .enumerate()
                        .filter(|(_, d)| self.carried(d))
                    {
                        let t = st(&d["type"]);
                        let item = &self.db["items"][t];
                        if item["global"] == true
                            || item["equipBackpack"] == true
                            || item["portableFluid"] == true && item["portableDeployable"] != true
                            || item["seedBag"] == true
                            || t == "portal"
                        {
                            continue;
                        }
                        if d["id"] == q
                            || pick.is_none() && (t.eq_ignore_ascii_case(q) || item["name"] == q)
                        {
                            pick = Some((f, i))
                        }
                    }
                }
                pick.ok_or("库存中没有可部署的该设备")?
            }
            "build" => {
                let b = arr(&self.db["structures"])
                    .iter()
                    .find(|b| b["id"] == q || b["out"] == q || b["name"] == q)
                    .ok_or("未知结构")?;
                let out = st(&b["out"]);
                let tank = self.db["items"][out]["rcTank"].is_object();
                if !tank && self.db["items"][out]["device"] != true
                    || matches!(out, "portal" | "gardenPortal")
                {
                    return Err("暂不支持此结构".into());
                }
                if !self.sandbox() {
                    for (k, n) in entries(&b["input"]) {
                        self.consume(k, num(n))?
                    }
                }
                let field = if tank { "containers" } else { "devices" };
                self.gain(out, 1)?;
                let i = arr(&self.s[field]).len() - 1;
                self.s[field][i]["structureId"] = b["id"].clone();
                self.s[field][i]["origin"] = json!(format!("工厂建造 · {}", st(&b["name"])));
                (field, i)
            }
            "node" => {
                let (out, material, tool) = match q {
                    "item" => ("itemJunction", "itemPipe", "wrench"),
                    "wire" => ("junction", "wire", "cutter"),
                    "pipe" => ("fluidJunction", "pipe", "wrench"),
                    _ => return Err("node item|wire|pipe".into()),
                };
                self.consume(material, 1)?;
                self.spend(tool, 1)?;
                self.gain(out, 1)?;
                ("devices", arr(&self.s["devices"]).len() - 1)
            }
            _ => return Err("未知建造操作".into()),
        };
        let item = &self.db["items"][st(&self.s[f][i]["type"])];
        if item["wirelessTransmitter"] == true || item["wirelessCharger"] == true {
            return Err("无线设备请在 GTIdle 0.13.12 原版中部署".into());
        }
        let d = &mut self.s[f][i];
        d["deployed"] = json!(true);
        d["storage"] = V::Null;
        d["dim"] = json!(self.dim);
        d["status"] = json!("空转");
        self.place((f, i), None)?;
        if let Some(name) = name {
            self.rename((f, i), name)?
        }
        Ok(format!("已部署 {}", self.summary(&self.s[f][i])))
    }
    fn transfer(&mut self, cmd: &str, a: &[&str]) -> Result<String> {
        let (from, to, id, n) = if cmd == "stash" {
            arity(a, 1, 2)?;
            ("inventory", a[0], a.get(1).copied().unwrap_or(""), None)
        } else {
            arity(a, 4, 4)?;
            (a[2], a[3], a[0], Some(quantity(a[1], 1, 1000000)?))
        };
        let storage = |q: &str| -> Result<Option<usize>> {
            if q == "inventory" {
                return Ok(None);
            }
            let (f, i) = self.resolve(q)?;
            let item = &self.db["items"][st(&self.s[f][i]["type"])];
            if f != "containers"
                || num(&item["slots"]) == 0
                || item["global"] == true
                || item["drawer"] == true
                || item["patternStorage"] == true
                || item["allowedItems"].is_array()
            {
                return Err("需要普通箱子".into());
            }
            Ok(Some(i))
        };
        let src = storage(from)?;
        let dst = storage(to)?;
        if src == dst {
            return Err("源和目标相同".into());
        }
        // Portable fluids live in entities, not in the stack counts. Moving the
        // entity preserves partial fills and its original id across save/reload.
        if cmd == "transfer" {
            if let Some(i) = arr(&self.s["containers"]).iter().position(|c| {
                c["id"] == id && self.db["items"][st(&c["type"])]["portableFluid"] == true
            }) {
                let key = |index: Option<usize>| {
                    index
                        .map(|j| st(&self.s["containers"][j]["id"]).to_owned())
                        .unwrap_or_else(|| "inventory".to_owned())
                };
                let (source, target) = (key(src), key(dst));
                let c = &self.s["containers"][i];
                if n != Some(1) || !self.carried(c) || c["storage"] != source {
                    return Err("按编号转移的便携容器须在来源中，数量为 1".into());
                }
                let c = &mut self.s["containers"][i];
                c["storage"] = json!(target);
                c["dim"] = json!(self.dim);
                self.capacity(&target)?;
                return Ok(format!("已转移 {id} → {target}"));
            }
        }
        let mut inv = match src {
            Some(i) => self.s["containers"][i]["inventory"].clone(),
            None => self.s["inventory"].clone(),
        };
        let mut changes = 0;
        for (k, q) in inv.as_object_mut().ok_or("无库存")? {
            if (!id.is_empty() && id != k) || num(q) == 0 {
                continue;
            }
            let take = n.unwrap_or(num(q));
            if take > num(q) {
                return Err("库存不足".into());
            }
            *q = json!(num(q) - take);
            let out = match dst {
                Some(i) => &mut self.s["containers"][i]["inventory"],
                None => &mut self.s["inventory"],
            };
            add_to(out, k, take);
            changes += take;
        }
        if changes == 0 && !id.is_empty() {
            return Err("无可转移物品".into());
        }
        match src {
            Some(i) => self.s["containers"][i]["inventory"] = inv,
            None => self.s["inventory"] = inv,
        }
        self.capacity(
            dst.map(|i| st(&self.s["containers"][i]["id"]))
                .unwrap_or("inventory"),
        )?;
        Ok(format!("已转移 {changes}"))
    }
    fn expand(&mut self, a: &[&str]) -> Result<String> {
        arity(a, 1, 2)?;
        let side = a[0];
        let (lo, hi) = match side {
            "left" | "right" => ("top", "bottom"),
            "top" | "bottom" => ("left", "right"),
            _ => return Err("请选择 left、right、top 或 bottom".into()),
        };
        let n = quantity(a.get(1).copied().unwrap_or("1"), 1, 10000)?;
        let b = &self.s["boardBounds"][&self.dim];
        let coord = |k: &str| {
            b[k].as_i64()
                .filter(|v| v.abs_diff(0) <= 12000)
                .ok_or("无效画布边界")
        };
        let mut pos = coord(side)?;
        let width = coord(hi)? - coord(lo)?;
        if width <= 0 || width % 20 != 0 {
            return Err("无效画布跨度".into());
        }
        let units = width as u64 / 20;
        let key = format!("{}:{side}", self.dim);
        let mut done = num(&self.s["boardGrowth"][&key]).min(units);
        let step = if matches!(side, "left" | "top") {
            -400
        } else {
            400
        };
        let mut cost = 0;
        for _ in 0..n {
            if (pos + step).abs() > 12000 {
                return Err("该方向已达到网格上限".into());
            }
            let q = (units - done).min(10);
            cost += q;
            done += q;
            if done == units {
                pos += step;
                done = 0;
            }
        }
        if cost > 0 {
            self.consume("dirt", cost)?;
        }
        self.s["boardGrowth"][key] = json!(done);
        self.s["boardBounds"][&self.dim][side] = json!(pos);
        Ok(format!(
            "{side} {pos}  扩建进度 {done}/{units}  消耗泥土 {cost}"
        ))
    }
    pub(super) fn board(&mut self, cmd: &str, a: &[&str]) -> Result<String> {
        let query = a.join(" ");
        match cmd {
            "storage" => {
                return Ok(rows(
                    arr(&self.s["containers"])
                        .iter()
                        .filter(|d| self.local(d) || self.carried(d))
                        .map(|d| {
                            format!(
                                "{} {} {}",
                                st(&d["id"]),
                                st(&d["type"]),
                                if d["content"].is_object() {
                                    &d["content"]
                                } else {
                                    &d["inventory"]
                                }
                            )
                        }),
                ))
            }
            "stock" | "find" => {
                return Ok(rows(
                    self.entities()
                        .filter(|d| {
                            if cmd == "stock" {
                                self.carried(d)
                                    && self.db["items"][st(&d["type"])]["portableFluid"] != true
                            } else {
                                self.local(d)
                            }
                        })
                        .map(|d| self.summary(d))
                        .filter(|x| matches(x, &query)),
                ))
            }
            "parts" => {
                arity(a, 1, 1)?;
                let b = arr(&self.db["structures"])
                    .iter()
                    .find(|b| b["id"] == a[0] || b["out"] == a[0])
                    .ok_or("未知结构")?;
                return Ok(rows(
                    entries(&b["input"])
                        .map(|(id, n)| format!("{id} {}/{n}", self.count(id, false))),
                ));
            }
            "structures" => {
                return Ok(rows(
                    arr(&self.db["structures"])
                        .iter()
                        .map(|b| format!("{} {} {}", st(&b["id"]), st(&b["name"]), b["input"]))
                        .filter(|x| matches(x, &query)),
                ))
            }
            "materials" => {
                return Ok(rows(
                    entries(&self.db["materials"])
                        .map(|(k, m)| {
                            format!(
                                "{k} {} {} 库存 {}",
                                st(&self.db["items"][k]["name"]),
                                st(&m["kind"]),
                                self.count(k, true)
                            )
                        })
                        .filter(|x| matches(x, &query)),
                ))
            }
            "connect" | "links" | "disconnect" => return self.links(cmd, a),
            "pour" => return self.pour_bucket(a),
            "cell" => return self.exchange_cell(a),
            "build" if matches!(a.first(), Some(&"portal" | &"下界门" | &"下界传送门")) => {
                return self.portal(&a[1..])
            }
            "deploy" | "build" | "node" => return self.deploy(cmd, a),
            "pack" => return self.pack(a),
            "dismantle" => return self.dismantle(a),
            "expand" => return self.expand(a),
            "discard" => {
                arity(a, 2, 3)?;
                if self.db["items"][a[0]]["fluid"] != true {
                    return Err("目前仅支持丢弃流体".into());
                }
                let q = quantity(a[1], 1, 1000000)?;
                if let Some(id) = a.get(2) {
                    let b = list(&mut self.s["containers"])?
                        .iter_mut()
                        .find(|b| {
                            b["id"] == *id
                                && b["storage"] == "inventory"
                                && b["content"]["id"] == a[0]
                        })
                        .ok_or("找不到对应的桶")?;
                    let left = num(&b["content"]["n"])
                        .checked_sub(q)
                        .ok_or("桶内余量不足")?;
                    if left == 0 {
                        b["content"] = V::Null
                    } else {
                        b["content"]["n"] = json!(left)
                    }
                } else {
                    self.consume(a[0], q)?
                }
                return Ok(format!("已丢弃 {query}"));
            }
            "stash" | "transfer" => return self.transfer(cmd, a),
            "give" | "weather" | "time" | "date" | "wind" | "tp" => {
                return self.sandbox_command(cmd, a)
            }
            _ => (),
        }
        arity(a, 1, 20)?;
        let (f, i) = self.resolve(a[0])?;
        let d = &self.s[f][i];
        let item = &self.db["items"][st(&d["type"])];
        match cmd {
            "info" | "locate" | "filter" | "config" if a.len() == 1 || cmd == "filter" => {
                return Ok(format!(
                    "{}\n{d}\n终端仅查询，不打开画布或弹窗",
                    self.summary(d)
                ))
            }
            "channel" if matches!(st(&d["type"]), "trashGas" | "trashFluid") => {
                arity(a, 3, 3)?;
                let item = &self.db["items"][a[2]];
                if a[1] != "fluid"
                    || item["fluid"] != true
                    || (item["transport"]["gas"] == true) != (d["type"] == "trashGas")
                {
                    return Err("介质与垃圾桶不匹配".into());
                }
                if arr(&self.s["edges"]).iter().any(|e| e["to"] == d["id"]) {
                    return Err("请先断开管道".into());
                }
                self.s[f][i]["config"] = json!({"counts":{},"fluid":a[2]});
            }
            "gate" if d["type"] == "portal" => return self.gate(i, &a[1..]),
            "ports" if d["type"] == "portal" => return self.gate(i, &[]),
            "slots" => return self.slots(f, i, &a[1..]),
            "ports" => {
                return Ok(rows(self.ports(d).iter().map(|p| {
                    format!(
                        "{}={} {} {} {}",
                        st(&p["direction"]),
                        st(&p["key"]),
                        st(&p["kind"]),
                        st(&p["fluid"]),
                        st(&p["label"])
                    )
                })))
            }
            "recipes" => {
                return Ok(rows(
                    arr(&item["recipes"])
                        .iter()
                        .map(|id| {
                            let r = &self.db["recipes"][st(id)];
                            format!("{} → {} ×{}", st(id), st(&r["out"]), r["n"])
                        })
                        .filter(|x| matches(x, &a[1..].join(" "))),
                ))
            }
            "rename" => {
                arity(a, 2, 2)?;
                self.rename((f, i), a[1])?
            }
            "move" => {
                arity(a, 3, 3)?;
                let coord = |s: &str| {
                    s.parse::<i64>()
                        .ok()
                        .filter(|x| x.unsigned_abs() <= 10000000)
                        .ok_or("坐标错误")
                };
                self.place((f, i), Some((coord(a[1])?, coord(a[2])?)))?
            }
            "attach" if f == "containers" => {
                arity(a, 1, 1)?;
                self.place((f, i), None)?
            }
            "disable" | "enable" if f == "devices" => {
                arity(a, 1, 1)?;
                self.s[f][i]["paused"] = json!(cmd == "disable");
                if cmd == "disable" && self.s[f][i]["type"] == "cleanroom" {
                    self.s[f][i]["cleanroomOnline"] = json!(false)
                }
            }
            "unload" if f == "devices" => {
                arity(a, 1, 1)?;
                let out = d["itemBuffer"]["out"].clone();
                for (k, q) in entries(&out).filter(|(_, q)| num(q) > 0) {
                    self.take(i, k, num(q), "out")?
                }
            }
            "process" if f == "devices" => return self.process(i, &a[1..]),
            "power" if f == "devices" => {
                return Ok(format!(
                    "{} {} EU  蒸汽 {} mB",
                    a[0], d["energy"], d["buffer"]["steam"]
                ))
            }
            "refill" if f == "devices" => {
                arity(a, 3, 3)?;
                let n = quantity(a[2], 1, 999)?.saturating_sub(num(&d["itemBuffer"]["in"][a[1]]));
                if n > 0 {
                    self.put(i, &[a[1], &n.to_string(), "all"])?;
                }
            }
            "put" if f == "devices" => self.put(i, &a[1..])?,
            "order" if f == "devices" => self.order(i, &a[1..])?,
            "cancel" if f == "devices" => {
                arity(a, 1, 1)?;
                let d = &mut self.s[f][i];
                if !arr(&d["queue"]).is_empty() || d["groupOrder"].is_object() {
                    return Err("请先解除编组或队列".into());
                }
                d.as_object_mut().unwrap().remove("pendingOrder");
                if d["active"].is_object() {
                    d["order"]["mode"] = json!("finite");
                    d["order"]["remaining"] = json!(1);
                    d["paused"] = json!(false);
                    d["status"] = json!("完成当前批次后停止");
                } else {
                    if item["autoOnly"] == true || d["order"]["automatic"] == true {
                        d["paused"] = json!(true)
                    }
                    d["order"] = V::Null;
                    d["progress"] = json!(0);
                    d["status"] = json!("空转");
                }
            }
            "config" => self.config((f, i), &a[1..])?,
            "casting" if f == "devices" => return self.casting(i, &a[1..]),
            "take" if f == "devices" => {
                arity(a, 2, 4)?;
                let side = a.get(3).copied().unwrap_or("out");
                if !matches!(side, "in" | "out") {
                    return Err("请选择 in 或 out".into());
                }
                self.take(i, a[1], quantity(a.get(2).unwrap_or(&"1"), 1, 64)?, side)?;
            }
            _ => return Err(format!("未支持的命令或设备类型 {cmd}")),
        }
        Ok(self.summary(&self.s[f][i]))
    }
}
