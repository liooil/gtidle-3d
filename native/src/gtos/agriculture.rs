//! Pre2 agriculture. Farm crossings use a 15-second snapshot of neighbours;
//! the engineering seed vault can only accept an actual carried seed bag.
use super::industry::catalog;
use super::*;

fn plot() -> V {
    json!({"kind":"soil","crop":null,"ggr":[1,1,1],"progress":0,"water":0,"nutrients":0,"substrate":null,"shade":false,"scanned":false})
}
fn clear(p: &mut V, kind: &str) {
    p["kind"] = json!(kind);
    p["crop"] = V::Null;
    p["ggr"] = json!([1, 1, 1]);
    p["progress"] = json!(0);
    p["scanned"] = json!(false);
}
fn discover(f: &mut V, id: &str) -> Result<()> {
    if !id_in(&f["discovered"], id) {
        list(&mut f["discovered"])?.push(json!(id))
    }
    Ok(())
}
fn neighbours(i: usize, len: usize) -> impl Iterator<Item = usize> {
    [
        i.checked_sub(1).filter(|_| i % 3 > 0),
        (i % 3 < 2).then_some(i + 1),
        i.checked_sub(3),
        (i + 3 < len).then_some(i + 3),
    ]
    .into_iter()
    .flatten()
}
pub(super) fn drops(rng: &mut u32, id: &str, n: u64) -> V {
    let crop = &catalog()["crops"][id];
    let special = arr(&crop["specials"]);
    let mut result = json!({});
    for _ in 0..n {
        let idx = if special.is_empty() {
            0
        } else {
            (next_roll(rng) * (2 * special.len() + 2) as f64) as usize
        };
        let id = st(special.get(idx).unwrap_or(&crop["out"]));
        add_to(&mut result, id, 1);
    }
    result
}
fn carried(b: &V, id: &str) -> bool {
    b["type"] == "seedBag" && b["id"] == id && b["deployed"] == false && b["storage"] == "inventory"
}
impl Game<'_> {
    fn seed_bag(&mut self, genes: &V) -> Result<()> {
        if arr(&self.s["containers"]).len() >= 10000 {
            return Err("种袋超出容器上限".into());
        }
        let id = self.uid("c");
        let bag = json!({"id":id,"type":"seedBag","storage":"inventory","dim":"overworld","deployed":false,"inventory":{},"fluids":{},"origin":"农业采种","crop":genes["crop"],"ggr":genes["ggr"],"scanned":genes["scanned"]});
        list(&mut self.s["containers"])?.push(bag);
        self.capacity("inventory")?;
        add_to(&mut self.s["history"], "seedBag", 1);
        Ok(())
    }
    fn remove_bag(&mut self, id: &str) -> Result<V> {
        let bags = list(&mut self.s["containers"])?;
        let i = bags
            .iter()
            .position(|b| carried(b, id))
            .ok_or("种袋不在背包")?;
        Ok(bags.remove(i))
    }
    pub(super) fn seed_bank(&mut self, a: &[&str]) -> Result<String> {
        arity(a, 1, 2)?;
        self.home_industry()?;
        let crop = a[0];
        if self.dim != "overworld" || !entries(&catalog()["orbit"]["crops"]).any(|(_, x)| x == crop)
        {
            return Err("工程种质库需要在主世界使用支持的品种".into());
        }
        let old = &self.s["orbit"]["seeds"][crop];
        if a.len() == 2 {
            if !old.is_null() {
                return Err("请先取回已有种袋".into());
            }
            let b = self.remove_bag(a[1])?;
            if b["crop"] != crop {
                return Err("种袋品种不符".into());
            }
            self.s["orbit"]["seeds"][crop] =
                json!({"crop":crop,"ggr":b["ggr"],"scanned":b["scanned"]});
        } else {
            if old.is_null()
                || arr(&self.s["orbit"]["contracts"]).iter().any(|c| {
                    arr(&c["work"]).iter().any(|w| {
                        w["batch"].is_object()
                            && catalog()["orbit"]["crops"][st(&w["goal"])] == crop
                    })
                })
            {
                return Err("品种未保存或正在生产".into());
            }
            let b = old.clone();
            self.seed_bag(&b)?;
            self.s["orbit"]["seeds"]
                .as_object_mut()
                .unwrap()
                .remove(crop);
        }
        add_to(&mut self.s["orbit"], "revision", 1);
        Ok(format!("工程种质库 {crop}"))
    }
    pub(super) fn farm(&mut self, a: &[&str]) -> Result<String> {
        arity(a, 2, 3)?;
        if self.dim != "overworld" {
            return Err("先返回主世界".into());
        }
        let i = quantity(a[1], 1, 27)? as usize - 1;
        let arg = a.get(2).copied().unwrap_or("");
        let mut f = self.s["agriculture"].take();
        if f.is_null() {
            f = json!({"version":1,"plots":vec![plot();9],"uid":1,"clock":0,"harvests":0,"discovered":[]})
        }
        let p = f["plots"].get_mut(i).ok_or("地块未开垦")?;
        let ready = p["kind"] == "crop" && real(&p["progress"]) >= 100.;
        let mut discovery = None;
        match a[0] {
            "expand" => {
                let plots = list(&mut f["plots"])?;
                if plots.len() >= 27 {
                    return Err("已扩至27格".into());
                }
                self.consume("plank", 16)?;
                self.consume("dirt", 9)?;
                plots.extend((0..9).map(|_| plot()))
            }
            "rack" if p["kind"] == "soil" => {
                self.consume("stick", 4)?;
                p["kind"] = json!("empty")
            }
            "cross" if p["kind"] == "empty" => {
                self.consume("stick", 4)?;
                p["kind"] = json!("cross")
            }
            "uncross" if p["kind"] == "cross" => clear(p, "empty"),
            "weed" if p["kind"] == "weed" => clear(p, "empty"),
            "clear" if p["kind"] == "crop" => clear(p, "empty"),
            "shade" => p["shade"] = json!(p["shade"] != true),
            "plant" if p["kind"] == "empty" => {
                if let Some(id) = arg.strip_prefix("bag:") {
                    let b = self.remove_bag(id)?;
                    for k in ["crop", "ggr", "scanned"] {
                        p[k] = b[k].clone()
                    }
                } else {
                    let seed = catalog()["crops"][arg]["seed"]
                        .as_str()
                        .ok_or("需要种子或种袋")?;
                    self.consume(seed, 1)?;
                    p["crop"] = json!(arg);
                    p["ggr"] = json!([1, 1, 1]);
                    p["scanned"] = json!(true)
                }
                p["kind"] = json!("crop");
                p["progress"] = json!(0);
                if p["scanned"] == true {
                    discovery = Some(p["crop"].clone())
                }
            }
            "uproot" if ready => {
                if self.random() < (0.65 + real(&p["ggr"][2]) / 100.).min(0.98) {
                    self.seed_bag(p)?
                }
                clear(p, "empty");
            }
            "analyze" => {
                if self.count("mod_IndustrialCraft2_itemCropnalyzer_1", false)
                    + self.count("toolScanner", false)
                    == 0
                {
                    return Err("缺作物分析仪".into());
                }
                let bag = list(&mut self.s["containers"])?
                    .iter_mut()
                    .find(|b| carried(b, arg))
                    .ok_or("缺种袋")?;
                bag["scanned"] = json!(true);
                discovery = Some(bag["crop"].clone())
            }
            _ => return Err("作物状态不允许该操作".into()),
        }
        if let Some(id) = discovery {
            discover(&mut f, st(&id))?
        }
        self.s["agriculture"] = f;
        Ok(format!("农田 {} {}", i + 1, a[0]))
    }

    pub(super) fn agriculture_tick(&mut self) -> Result<()> {
        let rain = matches!(st(&self.s["environment"]["weather"]), "rain" | "thunder");
        let Some(f) = self.s.get_mut("agriculture") else {
            return Ok(());
        };
        if !f.is_object() {return Err("农田状态错误".into())}
        let crops = &catalog()["crops"];
        for p in list(&mut f["plots"])? {
            let water = (real(&p["water"]) - 0.05).max(0.);
            let nutrition = (real(&p["nutrients"]) - 0.025).max(0.);
            if real(&p["water"]) > 0. {
                p["water"] = json!(water)
            }
            if real(&p["nutrients"]) > 0. {
                p["nutrients"] = json!(nutrition)
            }
            if p["kind"] != "crop" || real(&p["progress"]) >= 100. {
                continue;
            }
            let c = &crops[st(&p["crop"])];
            if c.is_null() {
                return Err("未知作物".into());
            }
            let limit = if c["substrate"].is_string() && p["substrate"] != c["substrate"] {
                70.
            } else {
                100.
            };
            if real(&p["progress"]) >= limit
                || c["shade"] == true && p["shade"] != true
                || arr(&p["ggr"]).iter().map(num).sum::<u64>() > 50 && nutrition <= 0.
            {
                continue;
            }
            let humidity = (30. + water / 10. + if rain { 30. } else { 0. }).min(100.);
            let speed = (1. + real(&p["ggr"][0]) / 16.)
                * (1. + humidity / 200. + (30. + nutrition / 10.).min(100.) / 200.);
            p["progress"] = json!((real(&p["progress"])
                + 0.05 / real(&c["seconds"]) * 100. * speed)
                .min(limit));
        }
        let t = real(&f["clock"]) + 0.05;
        if t < 15. {
            f["clock"] = json!(t);
            return Ok(());
        }
        f["clock"] = json!(t - 15.);
        let plots = list(&mut f["plots"])?;
        let old = plots.clone();
        let mut roll = || next_roll(&mut self.rng);
        for (i, p) in old.iter().enumerate() {
            if p["kind"] == "cross" {
                let parents: Vec<_> = neighbours(i, old.len())
                    .map(|k| &old[k])
                    .filter(|v| v["kind"] == "crop" && real(&v["progress"]) >= 100.)
                    .collect();
                if parents.len() >= 2 && roll() < 0.45 {
                    let mut pool: Vec<_> = parents.iter().map(|v| st(&v["crop"])).collect();
                    if roll() < 0.25 {
                        if pool.contains(&"reed") {
                            pool.extend(["stickreed", "stickreed"])
                        }
                        if pool.contains(&"stickreed") {
                            pool.extend(["ferru", "redwheat"])
                        }
                        if pool.contains(&"wheat") || pool.contains(&"rose") {
                            pool.push("redwheat")
                        }
                    }
                    let matched: Vec<_> = entries(crops)
                        .filter(|(_, v)| {
                            v["parents"].is_array()
                                && arr(&v["parents"])
                                    .iter()
                                    .all(|k| parents.iter().any(|v| v["crop"] == *k))
                        })
                        .map(|(k, _)| k.as_str())
                        .collect();
                    let choices = if !matched.is_empty() && roll() < 0.55 {
                        matched
                    } else {
                        pool
                    };
                    let crop = choices[(roll() * choices.len() as f64) as usize];
                    let cur = &mut plots[i];
                    clear(cur, "crop");
                    cur["crop"] = json!(crop);
                    for k in 0usize..3 {
                        let mean = parents.iter().map(|v| real(&v["ggr"][k])).sum::<f64>()
                            / parents.len() as f64;
                        cur["ggr"][k] = json!(
                            (mean.round() + (roll() * 5.).floor() - 2.).clamp(0., 31.) as u64
                        );
                    }
                    continue;
                }
            }
            if matches!(st(&p["kind"]), "cross" | "empty") && roll() < 0.02 {
                clear(&mut plots[i], "weed")
            }
            let invasive = |x: &V| {
                x["kind"] == "weed"
                    || x["kind"] == "crop" && num(&x["ggr"][0]) >= 24 && real(&x["progress"]) >= 25.
            };
            if invasive(p) {
                for j in neighbours(i, old.len()) {
                    let q = &old[j];
                    if q["kind"] != "soil"
                        && !invasive(q)
                        && roll() < 0.035 * (1. - real(&q["ggr"][2]) / 40.)
                    {
                        clear(&mut plots[j], "weed")
                    }
                }
            }
        }
        Ok(())
    }
}
