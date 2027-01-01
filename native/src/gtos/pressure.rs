//! A chamber belongs either to the idle pool or to a paid batch.
//! Voluntarily wait for cold capacity rather than launching degraded hot work.
use super::industry::catalog;
use super::*;
const PRESS: &str = "industrialCompressor";
fn merge(v: &mut Vec<V>, row: V) {
    if num(&row["n"]) == 0 {
        return;
    }
    if let Some(prior) = v.iter_mut().find(|x| {
        x["hipHeat"] == row["hipHeat"]
            && x["hipCooling"] == row["hipCooling"]
            && x["hipHot"] == row["hipHot"]
    }) {
        add_to(prior, "n", num(&row["n"]));
    } else {
        v.push(row)
    }
}
pub(super) fn update(rows: &mut V, worked: bool) {
    if let Some(rows) = rows.as_array_mut() {
        for row in rows {
            let prev = real(&row["hipHeat"]);
            let mut cooling = real(&row["hipCooling"]);
            let heat = if worked {
                cooling = 0.;
                (prev + 5. * 0.9f64.powf(real(&catalog()["fleet"][PRESS]["hipCoilTier"]))).min(100.)
            } else {
                let h = (prev - 2. - cooling).max(0.);
                cooling = if h > 0. { cooling + 2. } else { 0. };
                h
            };
            if heat >= 100. {
                row["hipHot"] = json!(true);
                cooling = 0.
            }
            if heat == 0. {
                row.as_object_mut().unwrap().remove("hipHot");
            }
            row["hipHeat"] = json!(heat);
            row["hipCooling"] = json!(cooling);
        }
    }
}
pub(super) struct Pool(Vec<V>);
impl Pool {
    pub(super) fn new(o: &V, used: &V) -> Self {
        let mut remaining = num(&o["fleet"][PRESS]).saturating_sub(num(&used[PRESS]));
        let mut pool = Vec::new();
        for row in arr(&o["hip"]) {
            let n = num(&row["n"]).min(remaining);
            if n == 0 {
                continue;
            }
            let mut item = row.clone();
            item["n"] = json!(n);
            pool.push(item);
            remaining -= n;
        }
        if remaining > 0 {
            pool.push(json!({"n":remaining,"hipHeat":0,"hipCooling":0}))
        }
        pool.sort_by(|a, b| real(&a["hipHeat"]).total_cmp(&real(&b["hipHeat"])));
        Self(pool)
    }
    pub(super) fn available(&self) -> u64 {
        self.0
            .iter()
            .filter(|r| r["hipHot"] != true)
            .map(|r| num(&r["n"]))
            .sum()
    }
    pub(super) fn take(&mut self, mut n: u64) -> Result<V> {
        let mut assigned = vec![];
        for row in &mut self.0 {
            if n == 0 {
                break;
            }
            if row["hipHot"] == true {
                continue;
            }
            let part = num(&row["n"]).min(n);
            if part == 0 {
                continue;
            }
            let mut item = row.clone();
            item["n"] = json!(part);
            row["n"] = json!(num(&row["n"]) - part);
            assigned.push(item);
            n -= part;
        }
        if n > 0 {
            return Err("热等静压机分配不足".into());
        }
        Ok(V::Array(assigned))
    }
    pub(super) fn finish(self, o: &mut V) {
        let mut rows = vec![];
        for row in self.0 {
            if real(&row["hipHeat"]) > 0. {
                merge(&mut rows, row)
            }
        }
        if rows.is_empty() {
            o.as_object_mut().unwrap().remove("hip");
        } else {
            o["hip"] = V::Array(rows)
        }
    }
    pub(super) fn cool(&mut self) {
        let mut rows = V::Array(std::mem::take(&mut self.0));
        update(&mut rows, false);
        self.0 = std::mem::take(rows.as_array_mut().unwrap());
    }
    pub(super) fn release(&mut self, b: &V) {
        for row in arr(&b["hip"]) {
            merge(&mut self.0, row.clone())
        }
    }
}
pub(super) fn refund(o: &mut V, b: &V) {
    if !b["hip"].is_array() {
        return;
    }
    if o["hip"].is_null() {
        o["hip"] = json!([])
    }
    for row in arr(&b["hip"]) {
        if real(&row["hipHeat"]) > 0. {
            merge(o["hip"].as_array_mut().unwrap(), row.clone())
        }
    }
}
