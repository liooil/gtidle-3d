use super::*;

impl Game<'_> {
    // A packed machine is the same entity, never a new item or a refund of its ingredients.
    pub(super) fn pack(&mut self, a: &[&str]) -> Result<String> {
        arity(a, 2, 2)?;
        if a[1] != "confirm" {
            return Err("收回会损失储能，请用 pack 机器 confirm".into());
        }
        let (field, i) = self.resolve(a[0])?;
        let d = &self.s[field][i];
        let item = &self.db["items"][st(&d["type"])];
        if field != "devices"
            || !d["structureId"].is_null()
            || item["device"] != true
            || item["machineType"].is_null()
            || item["global"] == true
            || item["autoOnly"] == true
            || arr(&item["recipes"]).is_empty()
            || arr(&self.db["structures"])
                .iter()
                .any(|b| b["out"] == d["type"])
        {
            return Err("只能收回普通单机，多方块结构请用 dismantle".into());
        }
        let id = st(&d["id"]).to_owned();
        let energy = real(&d["energy"]);
        let key = self.position_key(d);
        let mut packed = d.clone();
        packed["energy"] = json!(0);
        if !self.empty_entity(&packed)
            || !arr(&d["queue"]).is_empty()
            || !d["pendingOrder"].is_null()
            || real(&d["progress"]) > 0.
            || real(&d["fuelReserve"]) > 0.
            || !d["config"]["cleanroom"].is_null()
            || arr(&self.s["groups"])
                .iter()
                .any(|g| id_in(&g["members"], &id))
            || arr(&self.s["jobs"])
                .iter()
                .any(|j| id_in(&j["machines"], &id))
            || self
                .entities()
                .any(|other| other["config"]["cleanroom"] == id)
        {
            return Err("请先断开连线、完成订单、清空缓存并解除编组和洁净室关联".into());
        }
        packed["deployed"] = json!(false);
        packed["storage"] = json!("inventory");
        packed["status"] = json!("未部署");
        self.s[field][i] = packed;
        self.capacity("inventory")?;
        list(&mut self.s["boardCards"])?.retain(|x| x != &id);
        self.s["positions"]
            .as_object_mut()
            .ok_or("卡片布局错误")?
            .remove(&key);
        self.rebuild_wires()?;
        Ok(format!("已收回 {id}，损失 {energy} EU"))
    }

    // Only expand a verified bill of materials. Never turn a loose
    // controller or an unidentified legacy structure into a complete kit.
    pub(super) fn dismantle(&mut self, a: &[&str]) -> Result<String> {
        arity(a, 2, 2)?;
        if a[1] != "confirm" {
            return Err("拆建会损失储能，需指定 confirm".into());
        }
        let (field, i) = self.resolve(a[0])?;
        let d = &self.s[field][i];
        let bill = arr(&self.db["structures"])
            .iter()
            .find(|b| b["id"] == d["structureId"] && b["out"] == d["type"])
            .ok_or("只能拆除有完整建造记录的多方块结构")?;
        let id = st(&d["id"]).to_owned();
        if d["type"] == "cleanroom"
            && arr(&self.s["devices"])
                .iter()
                .any(|machine| machine["config"]["cleanroom"] == id)
        {
            return Err("请先对关联机器执行 config 机器 cleanroom=off".into());
        }
        if d["active"].is_object()
            || !d["order"].is_null()
            || d["casting"].is_object()
            || !arr(&d["queue"]).is_empty()
            || d["pendingOrder"].is_object()
            || arr(&self.s["groups"])
                .iter()
                .any(|g| id_in(&g["members"], &id))
            || arr(&self.s["jobs"])
                .iter()
                .any(|j| id_in(&j["machines"], &id))
            || [
                &d["buffer"],
                &d["fluids"],
                &d["inventory"],
                &d["itemBuffer"]["in"],
                &d["itemBuffer"]["out"],
            ]
            .iter()
            .any(|map| entries(map).any(|(_, q)| real(q) > 0.))
        {
            return Err("请先完成订单，清空缓存并解除编组。暂不支持拆除带铸造附件的结构".into());
        }
        let key = self.position_key(d);
        let energy = real(&d["energy"]);
        let mut returns = bill["input"].clone();
        list(&mut self.s["edges"])?.retain(|e| {
            if e["from"] != id && e["to"] != id {
                return true;
            }
            let material = st(&e["material"]);
            add_to(
                &mut returns,
                if !material.is_empty() {
                    material
                } else if e["kind"] == "item" {
                    "itemPipe"
                } else {
                    st(&e["kind"])
                },
                1,
            );
            false
        });
        list(&mut self.s[field])?.remove(i);
        list(&mut self.s["boardCards"])?.retain(|x| x != &id);
        self.s["positions"]
            .as_object_mut()
            .ok_or("卡片布局错误")?
            .remove(&key);
        self.rebuild_wires()?;
        for (k, n) in entries(&returns) {
            self.gain(k, num(n))?
        }
        Ok(format!("已拆除 {id}，损失 {energy} EU，回收 {returns}"))
    }
}
