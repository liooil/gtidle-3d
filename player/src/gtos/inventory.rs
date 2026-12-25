use super::*;
use std::collections::HashMap;
pub(super) fn slots(map: &V) -> u64 {
    entries(map).map(|(_, q)| num(q).div_ceil(64)).sum()
}
fn stack_limit(id: &str, item: &V) -> u64 {
    if item["portableFluid"] == true {
        return item["emptyStack"].as_u64().unwrap_or(16).max(1);
    }
    if matches!(
        id,
        "chest"
            | "largeChest"
            | "patternChest"
            | "copperChest"
            | "ironChest"
            | "steelChest"
            | "goldChest"
            | "diamondChest"
            | "crystalChest"
            | "obsidianChest"
            | "darkSteelChest"
            | "dirtChest"
    ) {
        64
    } else {
        1
    }
}
#[derive(Default)]
pub(super) struct Packed {
    pub slots: HashMap<String, u64>,
    partial: HashMap<(String, String), u64>,
}

impl Packed {
    pub fn read(game: &Game) -> Self {
        let mut packed = Self::default();
        for d in game.entities().filter(|d| d["deployed"] == false) {
            let storage = st(&d["storage"]);
            if storage == "inventory" || storage.is_empty() {
                continue;
            }
            let kind = st(&d["type"]);
            let limit = stack_limit(kind, &game.db["items"][kind]);
            if limit > 1 && game.empty_entity(d) {
                let free = packed
                    .partial
                    .entry((storage.into(), kind.into()))
                    .or_default();
                if *free > 0 {
                    *free -= 1;
                    continue;
                }
                *free = limit - 1;
            }
            *packed.slots.entry(storage.into()).or_default() += 1;
        }
        packed
    }

    pub fn bind(self, db: &V, ctx: &crate::import::Context, factory: &mut crate::factory::Factory) {
        let limits = ctx
            .item_names()
            .iter()
            .map(|&name| {
                let item = &db["items"][name];
                if item["device"] == true || item["container"] == true {
                    stack_limit(name, item)
                } else {
                    0
                }
            })
            .collect();
        let free = self
            .partial
            .into_iter()
            .filter_map(|((store, item), qty)| {
                Some(((ctx.store_index(&store)?, ctx.item_index(&item)?), qty))
            })
            .collect();
        factory.bind_deliveries(limits, free);
    }
}
impl Game<'_> {
    pub(super) fn entities(&self) -> impl Iterator<Item = &V> {
        arr(&self.s["devices"])
            .iter()
            .chain(arr(&self.s["containers"]))
    }
    pub(super) fn local(&self, d: &V) -> bool {
        d["deployed"] == true && d["dim"] == self.dim
    }
    pub(super) fn carried(&self, d: &V) -> bool {
        d["deployed"] == false
            && (d["storage"] == "inventory"
                || d["dim"] == self.dim
                    && arr(&self.s["containers"])
                        .iter()
                        .any(|b| b["id"] == d["storage"] && self.local(b)))
    }
    pub(super) fn deployed(&self, id: &str) -> bool {
        self.entities()
            .any(|d| d["type"] == id && d["deployed"] == true)
    }
    pub(super) fn empty_entity(&self, d: &V) -> bool {
        d["order"].is_null()
            && d["active"].is_null()
            && d["content"].is_null()
            && d["casting"].is_null()
            && real(&d["energy"]) == 0.
            && [
                &d["buffer"],
                &d["inventory"],
                &d["itemBuffer"]["in"],
                &d["itemBuffer"]["out"],
                &d["fluids"],
            ]
            .iter()
            .all(|m| entries(m).all(|(_, x)| real(x) == 0.))
            && !arr(&self.s["edges"])
                .iter()
                .any(|e| e["from"] == d["id"] || e["to"] == d["id"])
            && !self.entities().any(|e| e["storage"] == d["id"])
    }
    fn local_box(&self, b: &V) -> bool {
        let i = &self.db["items"][st(&b["type"])];
        self.local(b) && num(&i["slots"]) > 0 && i["global"] != true && i["drawer"] != true
    }
    pub(super) fn count(&self, id: &str, include_deployed: bool) -> u64 {
        let item = &self.db["items"][id];
        if item["tool"] == true {
            return num(&self.s["tools"][id]);
        }
        if item["fluid"] == true {
            return self
                .entities()
                .filter(|d| {
                    self.local(d)
                        || self.carried(d)
                            && self.db["items"][st(&d["type"])]["portableFluid"] == true
                })
                .map(|d| {
                    if d["content"]["id"] == id {
                        num(&d["content"]["n"])
                    } else {
                        num(&d["fluids"][id])
                    }
                })
                .sum();
        }
        if item["device"] == true || item["container"] == true {
            return self
                .entities()
                .filter(|d| {
                    d["type"] == id
                        && if include_deployed {
                            self.local(d) || self.carried(d)
                        } else {
                            self.carried(d) && self.empty_entity(d)
                        }
                })
                .count() as u64;
        }
        num(&self.s["inventory"][id])
            + arr(&self.s["containers"])
                .iter()
                .filter(|d| self.local_box(d))
                .map(|d| num(&d["inventory"][id]))
                .sum::<u64>()
    }
    pub(super) fn capacity(&self, storage: &str) -> Result<()> {
        let containers = arr(&self.s["containers"]);
        let (inv, max) = if storage == "inventory" {
            let extra = containers
                .iter()
                .map(|d| (d, &self.db["items"][st(&d["type"])]))
                .filter(|(d, i)| d["deployed"] == true && i["global"] == true)
                .map(|(_, i)| num(&i["slots"]))
                .sum::<u64>();
            (
                &self.s["inventory"],
                36 + extra
                    + if self.s["supportRewards"]["follow"] == true {
                        27
                    } else {
                        0
                    },
            )
        } else {
            let b = containers
                .iter()
                .find(|b| b["id"] == storage && self.local_box(b))
                .ok_or("需要已部署的普通箱子")?;
            (
                &b["inventory"],
                num(&self.db["items"][st(&b["type"])]["slots"]),
            )
        };
        let mut stacks = std::collections::HashMap::new();
        let mut used = slots(inv);
        for d in self
            .entities()
            .filter(|d| d["storage"] == storage && d["deployed"] == false)
        {
            let t = st(&d["type"]);
            let limit = stack_limit(t, &self.db["items"][t]);
            if limit == 1 || !self.empty_entity(d) {
                used += 1
            } else {
                *stacks.entry((t, limit)).or_insert(0u64) += 1
            }
        }
        for ((_, limit), n) in stacks {
            used += n.div_ceil(limit)
        }
        if used > max {
            Err(format!("{storage} 空间不足 {used}/{max} 格"))
        } else {
            Ok(())
        }
    }
    pub(super) fn store_entities(
        &mut self,
        id: &str,
        n: u64,
        storage: &str,
        dim: &str,
    ) -> Result<()> {
        let item = &self.db["items"][id];
        if item["seedBag"] == true {
            return Err("暂不支持种袋".into());
        }
        let device = item["device"] == true;
        let field = if device { "devices" } else { "containers" };
        if n + arr(&self.s[field]).len() as u64 > 10000 {
            return Err("设备或容器超过上限".into());
        }
        for _ in 0..n {
            let uid = self.uid(if device { "d" } else { "c" });
            let mut d = if device {
                json!({"order":null,"buffer":{"steam":0,"water":0},"itemBuffer":{"in":{},"out":{}},"energy":0,"progress":0,"paused":false,"status":"待部署","output":"machine"})
            } else {
                json!({"inventory":{},"fluids":{}})
            };
            if device && num(&item["volume"]) > 0 {
                d["fluids"] = json!({})
            }
            if item["portableFluid"] == true {
                d["content"] = V::Null
            }
            d["id"] = json!(uid);
            d["type"] = json!(id);
            d["dim"] = json!(dim);
            d["deployed"] = json!(false);
            d["storage"] = json!(storage);
            d["origin"] = json!(format!("制造 · {}", st(&self.db["dims"][dim]["name"])));
            list(&mut self.s[field])?.push(d)
        }
        Ok(())
    }
    // Factory history already includes the recipe output. A new packed machine
    // arriving by belt must have one entity in its destination chest, not both
    // a numeric inventory entry and a second production credit.
    // Incoming placed entities are detected by the delta in chest inventory.
    // No other parts of the containers are needed after the overlay.
    #[cfg(feature = "keeper")]
    pub(super) fn delivery_baseline(&self) -> Vec<Option<(V, V)>> {
        arr(&self.s["containers"])
            .iter()
            .map(|b| {
                (b["deployed"] == true && matches!(st(&b["type"]), "chest" | "largeChest"))
                    .then(|| (b["id"].clone(), b["inventory"].clone()))
            })
            .collect()
    }
    #[cfg(feature = "keeper")]
    pub(super) fn unpack_deliveries(&mut self, before: &[Option<(V, V)>]) -> Result<()> {
        let mut arrivals = Vec::new();
        for (i, b) in arr(&self.s["containers"]).iter().enumerate() {
            if b["deployed"] != true || !matches!(st(&b["type"]), "chest" | "largeChest") {
                continue;
            }
            let (id, old) = before
                .get(i)
                .and_then(Option::as_ref)
                .ok_or("容器次序发生变化")?;
            if *id != b["id"] {
                return Err("容器次序发生变化".into());
            }
            for (id, q) in entries(&b["inventory"]) {
                let prior = num(&old[id]);
                if num(q) <= prior {
                    continue;
                }
                let item = &self.db["items"][id];
                if item["device"] == true || item["container"] == true {
                    arrivals.push((i, id.clone(), num(q) - prior, prior));
                }
            }
        }
        for (i, id, n, prior) in arrivals {
            let b = &mut self.s["containers"][i];
            let storage = st(&b["id"]).to_owned();
            let dim = st(&b["dim"]).to_owned();
            if prior == 0 {
                b["inventory"]
                    .as_object_mut()
                    .ok_or("箱子格式错误")?
                    .remove(&id);
            } else {
                b["inventory"][&id] = json!(prior);
            }
            self.store_entities(&id, n, &storage, &dim)?;
            let active = std::mem::replace(&mut self.dim, dim);
            let check = self.capacity(&storage);
            self.dim = active;
            check?;
        }
        Ok(())
    }
    pub(super) fn gain(&mut self, id: &str, n: u64) -> Result<()> {
        let item = &self.db["items"][id];
        if item.is_null() || n == 0 || n > 1_000_000_000_000 {
            return Err(format!("物品或数量错误 {id}"));
        }
        if item["fluid"] == true {
            let mut remaining = n;
            for c in list(&mut self.s["containers"])? {
                let bucket = &self.db["items"][st(&c["type"])];
                if c["storage"] != "inventory"
                    || bucket["portableFluid"] != true
                    || !c["content"].is_null() && c["content"]["id"] != id
                {
                    continue;
                }
                let spec = &bucket["fluidContainer"];
                if spec["allowed"].is_array() && !id_in(&spec["allowed"], id)
                    || item["transport"]["gas"] == true && spec["gasProof"] != true
                {
                    continue;
                }
                let old = num(&c["content"]["n"]);
                let q = remaining.min(num(&bucket["volume"]).saturating_sub(old));
                if q == 0 {
                    continue;
                }
                c["content"] = json!({"id":id,"n":old+q});
                remaining -= q;
                if remaining == 0 {
                    break;
                }
            }
            if remaining > 0 {
                return Err(format!("需要更多可存储 {id} 的桶"));
            }
            self.capacity("inventory")?;
            add_to(&mut self.s["history"], id, n);
            return Ok(());
        }
        if item["tool"] == true {
            let max = num(&item["durability"]);
            if !item["repairMaterial"].is_null() {
                if n + arr(&self.s["tinkers"]["tools"]).len() as u64 > 10000 {
                    return Err("匠魂工具超过上限".into());
                }
                let t = &mut self.s["tinkers"];
                for _ in 0..n {
                    let uid = num(&t["uid"]);
                    add_to(t, "uid", 1);
                    list(&mut t["tools"])?.push(json!({"id":format!("t{uid}"),"type":id,"durability":max,"maxDurability":max,"repairs":0}))
                }
            }
            add_to(
                &mut self.s["tools"],
                id,
                max.checked_mul(n).ok_or("耐久超出范围")?,
            );
        } else if item["device"] == true || item["container"] == true {
            self.store_entities(id, n, "inventory", &self.dim.clone())?;
            self.capacity("inventory")?;
        } else {
            add_to(&mut self.s["inventory"], id, n);
            self.capacity("inventory")?;
        }
        add_to(&mut self.s["history"], id, n);
        Ok(())
    }
    pub(super) fn spend(&mut self, id: &str, n: u64) -> Result<()> {
        let mut left = n;
        let have = num(&self.s["tools"][id]);
        if have < n {
            return Err(format!("{id} 工具耐久不足，需要 {n}，现有 {have}"));
        }
        self.s["tools"][id] = json!(have - n);
        if !self.db["items"][id]["repairMaterial"].is_null() {
            for t in list(&mut self.s["tinkers"]["tools"])?
                .iter_mut()
                .filter(|t| t["type"] == id)
            {
                let old = num(&t["durability"]);
                let used = left.min(old);
                t["durability"] = json!(old - used);
                left -= used;
                if left == 0 {
                    break;
                }
            }
        }
        Ok(())
    }
    pub(super) fn wear(&mut self, kind: &str, mut n: u64) -> Result<()> {
        let choices = arr(&self.db["tools"][kind]);
        if choices.is_empty() {
            return self.spend(kind, n);
        }
        for id in choices.iter().map(st) {
            let used = num(&self.s["tools"][id]).min(n);
            if used > 0 {
                self.spend(id, used)?;
                n -= used;
            }
            if n == 0 {
                return Ok(());
            }
        }
        Err(format!("缺少 {kind} 耐久 {n}"))
    }
    pub(super) fn consume(&mut self, id: &str, mut n: u64) -> Result<()> {
        let item = &self.db["items"][id];
        let have = self.count(id, false);
        if have < n {
            return Err(format!("材料不足 {id} 需要 {n}，可用 {have}"));
        }
        if item["fluid"] == true {
            let mut broken = vec![];
            for field in ["containers", "devices"] {
                for d in list(&mut self.s[field])? {
                    if d["deployed"] == true && d["dim"] != self.dim
                        || d["deployed"] == false
                            && d["storage"] != "inventory"
                            && d["dim"] != self.dim
                    {
                        continue;
                    }
                    if d["content"]["id"] == id {
                        let old = num(&d["content"]["n"]);
                        let q = n.min(old);
                        n -= q;
                        if old == q {
                            d["content"] = V::Null;
                            if d["type"] == "clayBucket" && id == "lava" {
                                broken.push(d["id"].clone());
                            }
                        } else {
                            d["content"]["n"] = json!(old - q)
                        }
                    } else if d["deployed"] == true && real(&d["fluids"][id]) >= 1. {
                        let q = num(&d["fluids"][id]).min(n);
                        n -= q;
                        d["fluids"][id] = json!(real(&d["fluids"][id]) - q as f64);
                    }
                    if n == 0 {
                        break;
                    }
                }
                if n == 0 {
                    break;
                }
            }
            list(&mut self.s["containers"])?.retain(|c| !broken.contains(&c["id"]));
            if n > 0 {
                return Err("没有可用流体容器".into());
            }
        } else if item["device"] == true || item["container"] == true {
            let ids: Vec<_> = self
                .entities()
                .filter(|d| d["type"] == id && self.carried(d) && self.empty_entity(d))
                .take(n as usize)
                .map(|d| d["id"].clone())
                .collect();
            for field in ["devices", "containers"] {
                list(&mut self.s[field])?.retain(|d| !ids.contains(&d["id"]));
            }
            list(&mut self.s["boardCards"])?.retain(|d| !ids.contains(d));
        } else {
            if item["tool"] == true {
                return Err("工具只能按耐久消耗".into());
            }
            let old = num(&self.s["inventory"][id]);
            let q = old.min(n);
            if q > 0 {
                self.s["inventory"][id] = json!(old - q);
                n -= q;
            }
            if n > 0 {
                let sources: Vec<_> = arr(&self.s["containers"])
                    .iter()
                    .enumerate()
                    .filter(|(_, b)| self.local_box(b))
                    .map(|(i, _)| i)
                    .collect();
                for i in sources {
                    let m = &mut self.s["containers"][i]["inventory"];
                    let old = num(&m[id]);
                    let q = n.min(old);
                    if q > 0 {
                        m[id] = json!(old - q);
                        n -= q;
                    }
                    if n == 0 {
                        break;
                    }
                }
            }
        }
        Ok(())
    }
}
