//! CLI-specific prices in seconds, not multipliers. All debits happen on
//! the command's private snapshot, including intermediate exploration rolls.
use super::*;
pub(super) const STARTER: u64 = 800;
pub(super) const ORE: u64 = 10;
pub(super) const FLUID: u64 = 60;
pub(super) const CLICK: u64 = 1;
pub(super) const EXPLORE: u64 = 2;
pub(super) const ROUND: u64 = 12;
impl Game<'_> {
    pub(super) fn fees(&self) -> String {
        format!("手动点击 {CLICK}、采矿点击 {ORE}、装液点击 {FLUID}、探索/换池 {EXPLORE}、凋灵每回合 {ROUND} 瓶秒。开局额度剩余 {}（仅基础资源，制成熔炉即失效）。",self.allowance())
    }
    fn allowance(&self) -> u64 {
        if self.s["mode"] == "demo" && num(&self.s["history"]["furnace"]) == 0 {
            num(&self.s["nativeStarter"]).min(STARTER)
        } else {
            0
        }
    }
    pub(super) fn debit(&mut self, cost: f64, starter: bool) -> Result<()> {
        if !cost.is_finite() || cost < 0. {
            return Err("计费参数错误".into());
        }
        let subsidy = if starter {
            self.allowance().min(cost as u64)
        } else {
            0
        };
        let price = cost - subsidy as f64;
        let balance = real(&self.s["timeBottle"]["seconds"]);
        if balance < price {
            return Err(format!(
                "时间之瓶不足，本次动作需 {price} 秒，剩余 {balance} 秒。整条命令已回滚"
            ));
        }
        if subsidy > 0 {
            self.s["nativeStarter"] = json!(self.allowance() - subsidy)
        }
        if price > 0. {
            self.s["timeBottle"]["seconds"] = json!(balance - price)
        }
        self.s["timeBottle"]["rate"] = json!(1);
        Ok(())
    }
    pub(super) fn charge_search(&mut self, pid: &str) -> Result<()> {
        let starter = self.dim == "overworld" && matches!(pid, "forest" | "river" | "cave");
        self.debit(EXPLORE as f64, starter)
    }
    pub(super) fn charge_click(&mut self, id: &str) -> Result<()> {
        let i = &self.db["items"][id];
        let price = if i["fluid"] == true {
            FLUID
        } else if i["gatherRole"] == "pick" || id == "aluminiumGravelOre" {
            ORE
        } else {
            CLICK
        };
        self.debit(
            price as f64,
            self.dim == "overworld" && matches!(id, "stone" | "coal" | "log" | "gravel" | "flint"),
        )
    }
}
