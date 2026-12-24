//! Wither fights have a separate clock. Only geometry is transient, as in
//! 0.13.12. Summon materials, HP, weapon wear and the reward are save data.
use super::*;
mod arena;

fn next_pattern(previous: &str, enraged: bool) -> &'static str {
    let order: &[&str] = if enraged {
        &["cage", "sweep", "burst", "souls", "wall", "aimed"]
    } else {
        &["aimed", "wall", "burst", "souls"]
    };
    order[order
        .iter()
        .position(|p| *p == previous)
        .map_or(0, |i| (i + 1) % order.len())]
}
impl Game<'_> {
    fn summon(&mut self) -> Result<()> {
        if !matches!(self.dim.as_str(), "overworld" | "nether") {
            return Err("请在主世界或下界召唤".into());
        }
        if !self.sandbox() {
            self.consume("soulSand", 4)?;
            self.consume("witherSkull", 3)?
        }
        if self.s["space"].is_null() {
            self.s["space"] = self.db["initialSpace"].clone()
        }
        let seed = (self.random() * 4294967295.) as u64 + 1;
        self.s["space"]["wither"] = json!({"hp":300,"dim":self.dim,"spawn":11,"regen":0,
 "combat":{"version":1,"phase":"intro","elapsed":0,"round":1,"playerHp":20,"seed":seed,"enraged":false,"pattern":"aimed"}});
        Ok(())
    }
    pub(super) fn wither(&mut self, a: &[&str]) -> Result<String> {
        let b = &self.s["space"]["wither"];
        let phase = st(&b["combat"]["phase"]);
        if a.is_empty() {
            return Ok(if b.is_null() {
                "凋灵 idle".into()
            } else {
                b.to_string()
            });
        }
        if !b.is_null() && b["dim"] != self.dim {
            return Err("请先返回召唤维度".into());
        }
        let sword = match a {
            ["claim"] if phase == "victory" && b["hp"] == 0 => {
                self.gain("netherStar", 1)?;
                self.s["space"]["wither"] = V::Null;
                return Ok("领取下界之星 ×1".into());
            }
            ["retry"] if phase == "defeat" => {
                self.summon()?;
                return Ok("已重新召唤".into());
            }
            ["fight", s] if !matches!(phase, "victory" | "defeat") => *s,
            _ => return Err("需要可战斗状态与剑，胜利用 wither claim，失败用 wither retry".into()),
        };
        let item = &self.db["items"][sword];
        if item["toolKind"] != "sword" || item["tool"] != true {
            return Err("请选择已有的剑".into());
        }
        let cost = if item["electric"] == true { 10 } else { 1 };
        let attack = item["attack"]
            .as_f64()
            .or(item["damage"].as_f64())
            .unwrap_or(1.);
        if b.is_null() {
            self.summon()?
        }
        let mut b = self.s["space"]["wither"].take();
        let mut rounds = 0;
        loop {
            if num(&self.s["tools"][sword]) < cost {
                if rounds > 0 {
                    break;
                } else {
                    return Err("剑的耐久不足".into());
                }
            }
            let c = &mut b["combat"];
            if !matches!(
                st(&c["phase"]),
                "intro" | "dodge" | "counter" | "transition"
            ) {
                return Err("不支持的战斗状态".into());
            }
            if c["phase"] == "transition" {
                c["phase"] = json!("dodge");
                c["pattern"] = json!("cage");
                add_to(c, "round", 1);
            }
            let hp = num(&b["hp"]);
            self.debit(balance::ROUND as f64, false)?;
            rounds += 1;
            b["spawn"] = json!(0);
            let c = &mut b["combat"];
            let late = if c["phase"] == "counter" {
                (real(&c["elapsed"]) - 1.5).max(0.)
            } else {
                let loss = arena::dodge(
                    st(&c["pattern"]),
                    num(&c["round"]) as u32,
                    num(&c["seed"]) as u32,
                    hp,
                );
                let player = num(&c["playerHp"]).saturating_sub(loss);
                c["playerHp"] = json!(player);
                if player == 0 {
                    c["phase"] = json!("defeat");
                    c["elapsed"] = json!(0);
                    break;
                }
                0.
            };
            self.spend(sword, cost)?;
            add_to(&mut self.s["stats"], "clicks", 1);
            let damage = (attack * 4. * (1. + 0.5 * (1. - late / 1.5).max(0.)))
                .round()
                .max(1.) as u64;
            let left = hp.saturating_sub(damage);
            b["hp"] = json!(left);
            let c = &mut b["combat"];
            c["elapsed"] = json!(0);
            if left == 0 {
                c["phase"] = json!("victory");
                break;
            }
            if c["enraged"] == false && left <= 150 {
                c["enraged"] = json!(true);
                c["phase"] = json!("transition");
            } else {
                add_to(c, "round", 1);
                c["pattern"] = json!(next_pattern(st(&c["pattern"]), c["enraged"] == true));
                c["phase"] = json!("dodge");
            }
        }
        let msg = format!(
            "{}  回合 {rounds}  玩家生命 {}  凋灵生命 {}",
            st(&b["combat"]["phase"]),
            b["combat"]["playerHp"],
            b["hp"]
        );
        self.s["space"]["wither"] = b;
        Ok(msg)
    }
}
