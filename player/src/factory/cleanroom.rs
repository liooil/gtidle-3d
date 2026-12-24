//! A room consumes its own LV packets every pulse. Online is transient and must
//! be earned again after import. No order can infer power from a saved flag.
use super::{json, Factory, Value};

#[derive(Clone)]
pub(super) struct Room {
    device: usize,
    paused: bool,
    clean: f64,
    used: f64,
}

impl Room {
    pub(super) fn ready(&self) -> bool {
        self.used > 0. && self.clean >= 10000.
    }
}

impl Factory {
    #[allow(dead_code)] // The standalone T2 binary has no GTOS session.
    pub(crate) fn bind_rooms(&mut self, state: &Value) -> Result<(), String> {
        let devices = state["devices"].as_array().ok_or("缺少设备列表")?;
        for (device, d) in devices.iter().enumerate() {
            if d["type"] != "cleanroom" || d["deployed"] != true {
                continue;
            }
            let clean = if d["cleanliness"].is_null() {
                0.
            } else {
                d["cleanliness"]
                    .as_f64()
                    .filter(|n| (0. ..=10000.).contains(n))
                    .ok_or("洁净度超出范围")?
            };
            self.rooms.push(Room {
                device,
                paused: d["paused"] == true,
                clean,
                used: 0.,
            });
        }
        for m in self.machines.iter_mut().filter(|m| m.needs_clean) {
            let target = &devices[m.device];
            m.room = self.rooms.iter().position(|room| {
                let d = &devices[room.device];
                d["id"].is_string()
                    && target["config"]["cleanroom"] == d["id"]
                    && d["dim"] == target["dim"]
            });
        }
        Ok(())
    }

    pub(super) fn tick_rooms(&mut self) {
        for r in &mut self.rooms {
            let eut = (40000. / r.clean.max(1000.)).ceil();
            r.used = if r.paused {
                0.
            } else {
                self.grid.draw(r.device, eut)
            };
            if r.used > 0. {
                self.totals.used_eu += r.used;
                r.clean = (r.clean + (100. / 6.75 / 20.) * (r.used / eut)).min(10000.);
            }
        }
    }

    #[allow(dead_code)]
    pub(crate) fn write_rooms(&self, state: &mut Value) {
        for r in &self.rooms {
            let d = &mut state["devices"][r.device];
            d["cleanliness"] = json!(r.clean);
            d["cleanroomOnline"] = json!(r.used > 0.);
            d["consumedRate"] = json!(r.used * 20.);
            d["status"] = json!(if r.used > 0. {
                format!("洁净度 {:.1}% · {:.2} EU/t", r.clean / 100., r.used)
            } else {
                "洁净室缺电或暂停".to_string()
            });
        }
        for m in self
            .machines
            .iter()
            .filter(|m| m.needs_clean && m.remaining != Some(0))
        {
            if !m.room.is_some_and(|i| self.rooms[i].ready()) {
                state["devices"][m.device]["status"] = json!("需要通电且 100% 洁净的洁净室");
            }
        }
    }
}
