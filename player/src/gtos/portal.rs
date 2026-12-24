use super::*;
impl Game<'_> {
    pub(super) fn portal(&mut self, opts: &[&str]) -> Result<String> {
        if !matches!(self.dim.as_str(), "nether" | "overworld") {
            return Err("需要主世界或下界".into());
        }
        let (mut width, mut height, mut label) = (2, 3, None);
        let mut seen = HashSet::new();
        for option in opts {
            let (k, v) = option.split_once('=').ok_or("下界门参数错误")?;
            if !seen.insert(k) {
                return Err("重复参数".into());
            }
            match k {
                "width" => width = quantity(v, 2, 1000)?,
                "height" => height = quantity(v, 3, 1000)?,
                "name" => label = Some(v),
                _ => return Err("下界门参数错误".into()),
            }
        }
        if !self.sandbox() {
            self.consume("obsidian", 2 * (width + height))?;
            self.wear("flintSteel", 1)?;
        }
        let root = self.uid("d");
        let peer = self.uid("d");
        let from = self.dim.clone();
        let to = if from == "overworld" {
            "nether"
        } else {
            "overworld"
        };
        let start = arr(&self.s["devices"]).len();
        for (id, dim, portal) in [
            (
                &root,
                from.as_str(),
                json!({"peer":peer,"peerDim":to,"width":width,"height":height,"nextPort":1,"channels":[]}),
            ),
            (&peer, to, json!({"peer":root,"peerDim":from})),
        ] {
            let d = json!({"id":id,"dim":dim,"portal":portal,"type":"portal","deployed":true,"storage":null,"origin":"工厂建造 · 下界传送门","buffer":{"water":0,"steam":0},"itemBuffer":{"in":{},"out":{}},"energy":0,"progress":0,"paused":false,"status":"跨维度通道","config":{"counts":{}},"output":"machine","queue":[]});
            let idx = arr(&self.s["devices"]).len();
            list(&mut self.s["devices"])?.push(d);
            self.dim = dim.into();
            self.place(("devices", idx), None)?;
        }
        self.dim = from;
        if let Some(label) = label {
            self.rename(("devices", start), label)?;
        }
        add_to(&mut self.s["history"], "portal", 1);
        Ok(format!("下界门 {root} ↔ {peer}"))
    }
    pub(super) fn gate(&mut self, i: usize, a: &[&str]) -> Result<String> {
        let node = &self.s["devices"][i];
        let root = if node["portal"]["channels"].is_array() {
            i
        } else {
            arr(&self.s["devices"])
                .iter()
                .position(|p| p["id"] == node["portal"]["peer"])
                .ok_or("下界门未配对")?
        };
        let p = &mut self.s["devices"][root]["portal"];
        if a.is_empty() {
            return Ok(p.to_string());
        }
        arity(a, 2, 3)?;
        let kind = a[0];
        let fluid = match kind {
            "item" => "items",
            "wire" => "eu",
            "pipe" if a.len() == 3 && self.db["items"][a[2]]["fluid"] == true => a[2],
            _ => return Err("gate 门 item|wire|pipe in|out [流体]".into()),
        };
        if !matches!(a[1], "in" | "out")
            || arr(&p["channels"]).len() as u64 >= num(&p["width"]) * num(&p["height"])
        {
            return Err("方向无效或端口已满".into());
        }
        let dir = if (i == root) == (a[1] == "in") {
            "in"
        } else {
            "out"
        };
        let mut channel = json!({"id":format!("p{}",num(&p["nextPort"])),"kind":kind,"fluid":fluid,"direction":dir});
        if kind == "item" {
            channel["items"] = json!({})
        }
        add_to(p, "nextPort", 1);
        list(&mut p["channels"])?.push(channel);
        Ok(p.to_string())
    }
}
