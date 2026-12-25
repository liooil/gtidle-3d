use super::*;
impl Game<'_> {
    pub(super) fn space(&mut self, cmd: &str, a: &[&str]) -> Result<String> {
        arity(a, 0, 0)?;
        let s = if self.s["space"].is_null() {
            &self.db["initialSpace"]
        } else {
            &self.s["space"]
        };
        if cmd == "space" {
            return Ok(format!(
                "{s}\n库存 平台 {}/9 火箭 {}/1 燃料 {} mB",
                self.count("launchPad", false),
                self.count("rocket", false),
                self.count("nitroFuel", false)
            ));
        }
        if self.dim != "overworld" || s["phase"] != "idle" || s["moonLanded"] != false {
            return Err("仅可在主世界、任务开始前组装或发射".into());
        }
        let pad = s["padInstalled"] == true;
        let rocket = s["rocketInstalled"] == true;
        let fuel = num(&s["fuel"]);
        if self.s["space"].is_null() {
            self.s["space"] = self.db["initialSpace"].clone()
        }
        match cmd {
            "bench" => {
                if self.deployed("nasaWorkbench") {
                    return Err("已部署 NASA 工作台".into());
                }
                if self.count("nasaWorkbench", false) == 0 {
                    self.manufacture("craft", &["hv_shape_ScriptGalaxySpace_786"])?;
                }
                self.board("deploy", &["nasaWorkbench"])?;
            }
            "assemble-pad" if !pad => {
                let n = 9u64
                    .saturating_sub(self.count("launchPad", false))
                    .div_ceil(3);
                if n == 0 {
                    return Err("已有足够平台".into());
                }
                self.manufacture(
                    "craft",
                    &["hv_shape_ScriptGalacticraft_108", &n.to_string()],
                )?;
            }
            "assemble-rocket" if !rocket && self.count("rocket", false) == 0 => {
                self.manufacture("craft", &["hv_tier1Rocket"])?;
            }
            "deploy-pad" if !pad => {
                self.consume("launchPad", 9)?;
                self.s["space"]["padInstalled"] = json!(true)
            }
            "deploy-rocket" if pad && !rocket => {
                self.consume("rocket", 1)?;
                self.s["space"]["rocketInstalled"] = json!(true)
            }
            "fuel" if rocket && fuel < 1000 => {
                self.consume("nitroFuel", 1000 - fuel)?;
                self.s["space"]["fuel"] = json!(1000)
            }
            "launch" if pad && rocket && fuel == 1000 => {
                let flight = &mut self.s["space"];
                flight["phase"] = json!("countdown");
                flight["countdown"] = json!(400);
                flight["ticks"] = json!(0);
                flight["height"] = json!(64);
                flight["fraction"] = json!(0);
                self.s["features"]["stars"] = json!(true)
            }
            _ => return Err("发射条件未满足或重复操作，请用 space 查看".into()),
        }
        Ok(format!("已完成 {cmd}  {}", self.s["space"]))
    }
    pub(super) fn flight(&mut self, dt: f64) -> Result<()> {
        let Some(s) = self.s.get_mut("space") else {
            return Ok(());
        };
        if !matches!(st(&s["phase"]), "countdown" | "ascent") {
            return Ok(());
        }
        // A full player pulse cannot consume a legacy sub-tick a second time.
        let ticks = if dt == 0.05 {
            1
        } else {
            let total = real(&s["fraction"]) + dt * 20.;
            s["fraction"] = json!(total.fract());
            total.floor() as u64
        };
        for _ in 0..ticks {
            if s["phase"] == "countdown" {
                let n = num(&s["countdown"]).saturating_sub(1);
                s["countdown"] = json!(n);
                if n == 0 {
                    s["phase"] = json!("ascent")
                }
                continue;
            }
            add_to(s, "ticks", 1);
            let tick = num(&s["ticks"]);
            let height = real(&s["height"]) + (tick as f64 / 150.).min(1.);
            s["height"] = json!(height);
            if tick.is_multiple_of(3) {
                s["fuel"] = json!(num(&s["fuel"]).saturating_sub(1))
            }
            if height > 1200. {
                s["phase"] = json!("landed");
                s["fraction"] = json!(0);
                s["moonLanded"] = json!(true);
                if !id_in(&self.s["visited"], "moon") {
                    list(&mut self.s["visited"])?.push(json!("moon"))
                }
                self.s["quests"]["moonLanding"] = json!(true);
                break;
            }
        }
        Ok(())
    }
}
