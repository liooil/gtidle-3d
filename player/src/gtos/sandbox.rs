use super::*;
impl Game<'_> {
    pub(super) fn sandbox_command(&mut self, cmd: &str, a: &[&str]) -> Result<String> {
        if !self.sandbox() {
            return Err("该命令仅限沙盒模式".into());
        }
        arity(a, 1, 3)?;
        let e = &mut self.s["environment"];
        match cmd {
            "give" => {
                arity(a, 1, 2)?;
                let id = if self.db["items"][a[0]].is_object() {
                    a[0]
                } else {
                    entries(&self.db["items"])
                        .find(|(_, d)| d["name"] == a[0])
                        .map(|(k, _)| k.as_str())
                        .ok_or("未知物品")?
                };
                self.gain(id, quantity(a.get(1).unwrap_or(&"1"), 1, 999999999999)?)?;
            }
            "weather" => {
                arity(a, 1, 2)?;
                if !matches!(a[0], "clear" | "rain" | "thunder" | "snow") {
                    return Err("天气无效".into());
                }
                e["weather"] = json!(a[0]);
                e["remaining"] = json!(quantity(a.get(1).unwrap_or(&"600"), 1, 86400)?);
            }
            "wind" => {
                arity(a, 1, 2)?;
                e["wind"] = json!(quantity(a[0], 0, 80)?);
                e["windDirection"] = json!(quantity(a.get(1).unwrap_or(&"90"), 0, 359)?);
            }
            "time" => {
                let old = real(&e["elapsed"]);
                let day = (old / 1200.).floor() * 1200.;
                e["elapsed"] = json!(match a {
                    ["day"] => day + 300.,
                    ["night"] => day + 900.,
                    ["add", t] => old + quantity(t, 0, 2400000)? as f64 / 20.,
                    ["set", t] => day + (quantity(t, 0, 2400000)? % 24000) as f64 / 20.,
                    _ => return Err("time day|night|set 刻|add 刻".into()),
                })
            }
            "date" => {
                let parts = if a.len() == 1 {
                    a[0].split('-').collect::<Vec<_>>()
                } else {
                    a.to_vec()
                };
                arity(&parts, 3, 3)?;
                let y = quantity(parts[0], 1, 9999)?;
                let m = quantity(parts[1], 1, 12)?;
                let d = quantity(parts[2], 1, 30)?;
                e["calendarOffset"] = json!(
                    ((y - 1) * 360 + (m - 1) * 30 + d - 1) as i64
                        - (real(&e["elapsed"]) / 1200.).floor() as i64
                );
                if (3..=11).contains(&m) && e["weather"] == "snow" {
                    e["weather"] = json!("clear")
                }
            }
            "tp" => {
                arity(a, 1, 1)?;
                let id = entries(&self.db["dims"])
                    .find(|(k, d)| *k == a[0] || d["name"] == a[0])
                    .map(|(k, _)| k)
                    .ok_or("维度不存在")?;
                if !self.unlocked(id) {
                    return Err("维度未解锁".into());
                }
                self.dim = id.clone()
            }
            _ => return Err("沙盒指令无效".into()),
        }
        Ok(format!("沙盒 {cmd} {}", a.join(" ")))
    }
}
