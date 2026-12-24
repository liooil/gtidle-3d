use super::*;
use std::collections::HashMap;

impl Game<'_> {
    pub(super) fn slots(&mut self, f: &str, i: usize, a: &[&str]) -> Result<String> {
        arity(a, 2, 2)?;
        let d = &self.s[f][i];
        let key = a[0];
        let n = quantity(a[1], 0, 1)?;
        let fluid = key
            .strip_prefix("pipe:")
            .and_then(|x| x.strip_suffix(":out"))
            .ok_or("仅支持冶炼炉熔液出口")?;
        if self.db["items"][st(&d["type"])]["machineType"] != "smeltery"
            || self.db["molten"][fluid].is_null()
        {
            return Err("该设备没有此熔液出口".into());
        }
        if n == 0
            && arr(&self.s["edges"])
                .iter()
                .any(|e| e["from"] == d["id"] && e["fluid"] == fluid)
        {
            return Err("请先断开管道".into());
        }
        self.s[f][i]["config"]["counts"][key] = json!(n);
        Ok(format!("{key} ×{n}"))
    }
    pub(super) fn ports(&self, d: &V) -> Vec<V> {
        let item = &self.db["items"][st(&d["type"])];
        let mut ports = arr(&item["ports"]).to_vec();
        if matches!(st(&d["type"]), "trashGas" | "trashFluid") && d["config"]["fluid"].is_string() {
            let fluid = st(&d["config"]["fluid"]);
            return vec![
                json!({"key":format!("{fluid}In"),"label":self.db["items"][fluid]["name"],"direction":"in","kind":"pipe","fluid":fluid}),
            ];
        }
        if fluid_generator(st(&d["type"])) {
            let fuels = &item["fluidSlots"]["input"];
            let selected = arr(fuels)
                .iter()
                .map(st)
                .find(|k| real(&d["buffer"][*k]) > 0.)
                .or_else(|| d["fuelFluid"].as_str().filter(|k| id_in(fuels, k)));
            if let Some(fluid) = selected {
                ports.retain(|p| p["kind"] != "pipe" || p["direction"] != "in");
                ports.push(
                    json!({"key":format!("{fluid}In"),"label":self.db["items"][fluid]["name"],
                           "kind":"pipe","direction":"in","fluid":fluid}),
                );
            }
        }
        let mut pipe = |fluid: &str, dir: &str| {
            let key = format!("{fluid}{}", if dir == "in" { "In" } else { "Out" });
            if !ports.iter().any(|p| p["key"] == key) {
                ports.push(json!({"key":key,"label":self.db["items"][fluid]["name"],"direction":dir,"kind":"pipe","fluid":fluid}))
            }
        };
        if item["machineType"] == "smeltery" {
            for (fluid, _) in entries(&self.db["molten"]) {
                if num(&d["config"]["counts"][format!("pipe:{fluid}:out")]) > 0 {
                    pipe(fluid, "out")
                }
            }
        } else if let Some(id) = d["order"]["recipe"]
            .as_str()
            .or_else(|| d["lastRecipe"].as_str())
        {
            let r = &self.db["recipes"][id];
            for (key, dir) in [("input", "in"), ("outputs", "out")] {
                for (k, _) in entries(&r[key]) {
                    if self.db["items"][k]["fluid"] == true {
                        pipe(k, dir)
                    }
                }
            }
            let k = st(&r["out"]);
            if self.db["items"][k]["fluid"] == true {
                pipe(k, "out")
            }
        }
        ports
    }
    pub(super) fn links(&mut self, cmd: &str, a: &[&str]) -> Result<String> {
        if cmd == "links" {
            arity(a, 0, 1)?;
            let filter = if let Some(q) = a.first() {
                let (f, i) = self.resolve(q)?;
                Some(&self.s[f][i]["id"])
            } else {
                None
            };
            return Ok(rows(
                arr(&self.s["edges"])
                    .iter()
                    .filter(|e| {
                        self.entities()
                            .any(|d| self.local(d) && d["id"] == e["from"])
                            && filter.is_none_or(|id| *id == e["from"] || *id == e["to"])
                    })
                    .map(|e| {
                        format!(
                            "{} {}.{} → {}.{} {}",
                            st(&e["id"]),
                            st(&e["from"]),
                            st(&e["fromPort"]),
                            st(&e["to"]),
                            st(&e["toPort"]),
                            st(&e["material"])
                        )
                    }),
            ));
        }
        if cmd == "disconnect" {
            arity(a, 1, 1)?;
            let index = arr(&self.s["edges"])
                .iter()
                .position(|e| {
                    e["id"] == a[0]
                        && self
                            .entities()
                            .any(|d| self.local(d) && d["id"] == e["from"])
                })
                .ok_or("没有此连接")?;
            let edge = list(&mut self.s["edges"])?.remove(index);
            let wire = edge["kind"] == "wire";
            let mat = st(&edge["material"]);
            self.wear(if wire { "cutter" } else { "wrench" }, 1)?;
            self.gain(
                if mat.is_empty() {
                    if edge["kind"] == "item" {
                        "itemPipe"
                    } else {
                        st(&edge["kind"])
                    }
                } else {
                    mat
                },
                1,
            )?;
            if wire {
                self.rebuild_wires()?
            }
            return Ok(format!("已断开并回收 {}", a[0]));
        }
        arity(a, 2, 7)?;
        let mut opts = HashMap::new();
        for arg in &a[2..] {
            let (k, v) = if let Some(kv) = arg.split_once('=') {
                kv
            } else {
                let key = ["kind", "material", "out", "in"]
                    .into_iter()
                    .find(|k| !opts.contains_key(k))
                    .ok_or("连接参数过多")?;
                (key, *arg)
            };
            if !matches!(k, "kind" | "material" | "out" | "in" | "fluid")
                || v.is_empty()
                || opts.insert(k, v).is_some()
            {
                return Err(format!("连接参数错误 {k}"));
            }
        }
        opts.retain(|_, v| *v != "-");
        let (f, i) = self.resolve(a[0])?;
        let (g, j) = self.resolve(a[1])?;
        let from = &self.s[f][i];
        let to = &self.s[g][j];
        if from["id"] == to["id"]
            || [from, to]
                .iter()
                .any(|d| self.s["positions"][self.position_key(d)].is_null())
        {
            return Err("请选择两个不同的连接卡片".into());
        }
        let mat = opts.get("material").copied();
        let eligible = |p: &V, dir: &str| {
            p["direction"] == dir
                && opts.get("kind").is_none_or(|k| p["kind"] == *k)
                && opts.get(dir).is_none_or(|k| p["key"] == *k)
                && mat.is_none_or(|k| p["kind"] == self.db["materials"][k]["kind"])
                && opts
                    .get("fluid")
                    .is_none_or(|k| p["kind"] == "pipe" && p["fluid"] == *k)
        };
        let source = &self.db["items"][st(&from["type"])];
        let dest = &self.db["items"][st(&to["type"])];
        let mut pair = None;
        let (src_ports, dst_ports) = (self.ports(from), self.ports(to));
        for out in src_ports.iter().filter(|p| eligible(p, "out")) {
            for input in dst_ports.iter().filter(|p| {
                eligible(p, "in") && p["kind"] == out["kind"] && p["fluid"] == out["fluid"]
            }) {
                if pair.replace((out, input)).is_some() {
                    return Err("多组匹配，请指定 out= 和 in=".into());
                }
            }
        }
        let (out, input) = pair.ok_or("没有匹配的出口和入口")?;
        let kind = st(&out["kind"]);
        let material = mat.unwrap_or(if kind == "item" { "itemPipe" } else { kind });
        if arr(&self.s["edges"]).iter().any(|e| {
            e["from"] == from["id"]
                && e["to"] == to["id"]
                && e["fromPort"] == out["key"]
                && e["toPort"] == input["key"]
        }) {
            return Err("连接已存在".into());
        }
        let spec = &self.db["materials"][material];
        if kind == "pipe" {
            let fluid = &self.db["items"][st(&out["fluid"])]["transport"];
            if fluid["gas"] == true && spec["gasProof"] != true
                || real(&fluid["temperature"]) > real(&spec["temperature"])
            {
                return Err("管材不适合该流体".into());
            }
        }
        if kind == "wire" {
            let volts = match st(&source["voltage"]) {
                "ULV" => 8,
                "LV" => 32,
                "MV" => 128,
                "HV" => 512,
                _ => return Err("暂不支持该电压或变压器".into()),
            };
            if source["voltage"] != dest["voltage"] || num(&spec["voltage"]) < volts {
                return Err("电压不匹配".into());
            }
        }
        let mut e = json!({"kind":kind,"material":material,"from":from["id"],"to":to["id"],"fromPort":out["key"],"toPort":input["key"],"fluid":out["fluid"],"network":null,"flow":0});
        self.consume(material, 1)?;
        self.wear(if kind == "wire" { "cutter" } else { "wrench" }, 1)?;
        let id = self.uid("e");
        e["id"] = json!(id);
        list(&mut self.s["edges"])?.push(e);
        if kind == "wire" {
            self.rebuild_wires()?
        }
        Ok(format!("已连接 {id}  {material} ×1"))
    }
    pub(super) fn rebuild_wires(&mut self) -> Result<()> {
        let mut components: Vec<HashSet<String>> = vec![];
        for e in arr(&self.s["edges"]).iter().filter(|e| e["kind"] == "wire") {
            let mut group = HashSet::from([st(&e["from"]).to_owned(), st(&e["to"]).to_owned()]);
            for i in (0..components.len()).rev() {
                if !components[i].is_disjoint(&group) {
                    group.extend(components.remove(i));
                }
            }
            components.push(group);
        }
        let mut old = std::mem::take(list(&mut self.s["networks"])?);
        for component in components {
            let mut ids: Vec<_> = component.iter().collect();
            ids.sort();
            let mut network = if let Some(i) = old
                .iter()
                .position(|n| ids.iter().any(|id| id_in(&n["devices"], id)))
            {
                old.remove(i)
            } else {
                let d = self
                    .entities()
                    .find(|d| d["id"] == ids[0].as_str())
                    .ok_or("缺少电网端点")?;
                let voltage = st(&self.db["items"][st(&d["type"])]["voltage"]);
                if voltage.is_empty() {
                    return Err("电压未知".into());
                }
                let id = self.uid("n");
                json!({"id":id,"voltage":voltage,"name":format!("{voltage} 电网 {id}")})
            };
            network["devices"] = json!(ids);
            for e in list(&mut self.s["edges"])?
                .iter_mut()
                .filter(|e| e["kind"] == "wire" && component.contains(st(&e["from"])))
            {
                e["network"] = network["id"].clone()
            }
            list(&mut self.s["networks"])?.push(network)
        }
        Ok(())
    }
}
