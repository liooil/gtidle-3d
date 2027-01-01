//! Build power cells in device order and wire paths in connection order.
use super::{Context, INVALID, V};
use serde_json::json;

fn num(n: &V) -> f64 {
    n.as_f64().unwrap_or_default()
}

fn storage(cell: &mut V, d: &V, tier: &str, db: &V) {
    let mut capacity = 0.0;
    let mut count = 0.0;
    if let Some(batteries) = d["batteries"].as_object() {
        for (id, quantity) in batteries {
            let battery = &db["batteries"][id.as_str()];
            capacity += num(&battery["capacity"]) * num(quantity);
            if battery["tier"] == tier {
                count += num(quantity);
            }
        }
    }
    // Empty chargers retain their built-in capacity but have no usable amps.
    if capacity != 0.0 {
        cell["capacity"] = capacity.into();
    }
    cell["inA"] = (count * 2.0).into();
    cell["outA"] = count.into();
}

fn transformer(cell: &mut V, d: &V, limits: &V) -> Result<(), String> {
    for (key, volts, amps) in [
        ("transformerInput", "inV", "inA"),
        ("transformerOutput", "outV", "outA"),
    ] {
        if let Some(value) = d["config"].get(key) {
            let v = num(value);
            if !(1.0..=num(&limits["maxVoltage"])).contains(&v) {
                return Err(format!("Invalid {key} for {}", d["id"]));
            }
            cell[volts] = value.clone();
            cell[amps] = num(&limits["maxAmps"])
                .min(num(&limits["maxPower"]) / (v * 20.0))
                .into();
        }
    }
    Ok(())
}

fn generator(cell: &mut V, d: &V, row: &V, selected: Option<&str>) -> Option<String> {
    if d["paused"] == true {
        cell["outA"] = row["pausedAmps"].clone();
        return None;
    }
    let reserve = &d["fluidEnergy"];
    let carry = num(&reserve["eu"]);
    let (fluid, value) = if row["steam"].is_number() {
        ("steam", &row["steam"])
    } else {
        let table = &row["fuels"];
        let previous = reserve["fluid"].as_str();
        let fluid = d["buffer"]
            .as_object()
            .and_then(|buffer| {
                buffer.iter().find_map(|(id, n)| {
                    (num(n) > 0.0 && table[id.as_str()].is_number()).then_some(id.as_str())
                })
            })
            .or_else(|| previous.filter(|_|carry > 0.0))
            .or(selected)
            .or(previous)?;
        // Never spend prepaid EU as if it came from a different fuel.
        if !table[fluid].is_number() || (carry != 0.0 && previous != Some(fluid)) {
            return None;
        }
        (fluid, &table[fluid])
    };
    cell["gen"] = row["gen"].clone();
    cell["value"] = value.clone();
    cell["fuel"] = num(&d["buffer"][fluid]).into();
    cell["carry"] = carry.into();
    Some(fluid.to_owned())
}

fn device(ctx: &Context, d: &V, row: &V, db: &V) -> Result<V, String> {
    if d["deployed"] != true {
        return Ok(json!({}));
    }
    if d["type"] == "junction" {
        return Ok(json!({"junction": true}));
    }
    if row["fuseBox"] == true {
        let Some(id) = d["config"]["fuse"].as_str() else {
            return Ok(json!({}));
        };
        let rating = db["fuses"]
            .get(id)
            .ok_or_else(|| format!("Invalid fuse {id}"))?;
        return Ok(json!({"junction": true, "fuse": rating, "fuseHeat": num(&d["fuseHeat"])}));
    }
    let Some(base) = row.get("cell") else {
        return Ok(json!({}));
    };
    let mut cell = base.clone();
    cell["energy"] = num(&d["energy"]).into();
    if matches!(d["type"].as_str(), Some("lvMiner" | "mvMiner" | "hvMiner" | "cleanroom")) {
        // These devices draw from the grid without a recipe book.
        return Ok(cell);
    }
    if row["machine"] == true {
        let Some(&index) = ctx.machines_by_id.get(d["id"].as_str().unwrap_or_default()) else {
            return Ok(json!({}));
        };
        // An idle endpoint (including an unselected auto book) starts at one amp.
        if cell["recipeAmps"] == true && !d["order"].is_null() {
            let eut = d["active"]["euRate"]
                .as_f64()
                .map(|rate| rate / 20.0)
                .unwrap_or_else(|| num(&ctx.machines[index]["eut"]));
            let amps = (2.0 * eut / num(&cell["inV"])).floor() + 1.0;
            cell["inA"] = amps.max(1.0).into();
        }
    } else if let Some(tier) = row["storageTier"].as_str() {
        storage(&mut cell, d, tier, db);
    } else if let Some(limits) = row.get("limits") {
        transformer(&mut cell, d, limits)?;
    }
    Ok(cell)
}

pub(super) fn build(ctx: &mut Context, s: &V, db: &V) -> Result<(), String> {
    let devices = s["devices"].as_array().ok_or("Missing devices")?;
    ctx.cells.reserve(devices.len());
    for (i, d) in devices.iter().enumerate() {
        let row = &db["devices"][d["type"].as_str().unwrap_or_default()];
        let mut cell = device(ctx, d, row, db)?;
        if row["solid"].is_object() && cell["energy"].is_number() && d["paused"] != true {
            let solid=&row["solid"];
            let fuel=solid["fuel"].as_str().ok_or(INVALID)?;
            let residue=solid["residue"].as_str().ok_or(INVALID)?;
            let buf=&d["itemBuffer"];
            if buf["in"].as_object().is_none_or(|v|v.iter().any(|(id,n)|id!=fuel&&num(n)>0.))
                || buf["out"].as_object().is_none_or(|v|v.iter().any(|(id,n)|id!=residue&&num(n)>0.))
                || num(&d["fuelReserve"])>num(&solid["eu"]) {return Err(INVALID.into())}
            let room=64u64.saturating_sub(buf["out"][residue].as_u64().unwrap_or_default());
            cell["solid"]=solid.clone();
            cell["gen"]=row["gen"].clone();
            cell["value"]=solid["eu"].clone();
            cell["fuel"]=json!(room.min(buf["in"][fuel].as_u64().unwrap_or_default()));
            cell["carry"]=num(&d["fuelReserve"]).into();
        } else if row["gen"].is_number() && cell["energy"].is_number() {
            // An empty generator with an attached input still needs a power
            // cell so the first delivery can start it without a manual fill.
            let selected = if row["fuels"].is_object() {
                let valid = |fuel: &&str| row["fuels"][*fuel].is_number();
                d["fuelFluid"].as_str().filter(valid).or_else(|| {
                    s["edges"].as_array()?.iter()
                        .filter(|e|e["kind"]=="pipe" && e["to"]==d["id"])
                        .filter_map(|e|e["fluid"].as_str()).find(valid)
                })
            } else { None };
            if let Some(fluid) = generator(&mut cell, d, row, selected) {
                if row["steam"].is_number() {
                    ctx.turbines.insert(i);
                }
                ctx.fuel_ids.insert(i, fluid);
            }
        }
        ctx.cells.push(cell);
    }
    for (index, e) in s["edges"]
        .as_array()
        .ok_or("Missing edges")?
        .iter()
        .enumerate()
    {
        if e["kind"] != "wire" {
            continue;
        }
        let material = e["material"]
            .as_str()
            .filter(|id| !id.is_empty())
            .unwrap_or("wire");
        let spec = db["wires"]
            .get(material)
            .ok_or_else(|| format!("Unknown wire material {material}"))?;
        let endpoint = |id: &V| {
            let &index = ctx.devices.get(id.as_str()?)?;
            (!ctx.cells.get(index)?.as_object()?.is_empty()).then_some(index)
        };
        if let (Some(from), Some(to)) = (endpoint(&e["from"]), endpoint(&e["to"])) {
            ctx.wire_edges.push(index);
            ctx.wires
                .push(json!({"from": from, "to": to, "voltage": spec["voltage"],
                "amps": spec["amps"], "loss": spec["loss"], "ampHeat": num(&e["ampHeat"])}));
        }
    }
    Ok(())
}

fn nonnegative(value: &V) -> Result<f64, String> {
    value
        .as_f64()
        .filter(|&n| n >= 0.0)
        .ok_or_else(|| INVALID.into())
}

pub(super) fn export(c: &Context, s: &mut V, x: &V) -> Result<(), String> {
    let power = &x["power"];
    let cells = power["cells"].as_array().ok_or(INVALID)?;
    let wires = power["wires"].as_array().ok_or(INVALID)?;
    let s_lander = s["space"]["transit"]["landedId"].clone();
    let devices = s
        .get_mut("devices")
        .and_then(V::as_array_mut)
        .ok_or(INVALID)?;
    if cells.len() != c.cells.len()
        // Packed devices delivered after compilation are appended, never
        // inserted into the live grid. They have no electrical state.
        || devices.len() < cells.len()
        // A newly arrived lander has no power cell or connections either.
        || devices[cells.len()..].iter().any(|d| d["deployed"] != false && !(d["type"]=="rocketLander" && d["id"]==s_lander))
        || wires.len() != c.wire_edges.len()
    {
        return Err(INVALID.into());
    }
    for (i, ((original, cell), d)) in c.cells.iter().zip(cells).zip(devices).enumerate() {
        if original.as_object().ok_or(INVALID)?.is_empty() {
            continue;
        }
        if !d.is_object() {
            return Err(INVALID.into());
        }
        let tripped = cell["tripped"].as_bool().ok_or(INVALID)?;
        if original["fuse"].is_number() {
            if tripped {
                d["config"]
                    .as_object_mut()
                    .ok_or(INVALID)?
                    .remove("fuse")
                    .ok_or(INVALID)?;
                d["fuseHeat"] = 0.into();
            } else {
                d["fuseHeat"] = nonnegative(&cell["fuseHeat"])?.into();
            }
        } else if tripped {
            return Err(format!("设备 {} 发生过压故障，无法安全写回存档。", d["id"]));
        }
        d["energy"] = nonnegative(&cell["energy"])?.into();
        d["generatedRate"] = 0.into();
        if let Some(spec)=original.get("solid") {
            let fuel=spec["fuel"].as_str().ok_or(INVALID)?;
            let residue=spec["residue"].as_str().ok_or(INVALID)?;
            let used=num(&original["fuel"])-nonnegative(&cell["fuel"])?;
            if used.fract()!=0. || !(0.0..=64.).contains(&used) {return Err(INVALID.into())}
            let buf=&mut d["itemBuffer"];
            if used>0. {
                buf["in"][fuel]=buf["in"][fuel].as_u64().ok_or(INVALID)?
                    .checked_sub(used as u64).ok_or(INVALID)?.into();
                buf["out"][residue]=(buf["out"][residue].as_u64().unwrap_or_default()+used as u64).into();
            }
            d["fuelReserve"]=nonnegative(&cell["carry"])?.into();
        } else if let Some(fluid) = c.fuel_ids.get(&i) {
            for key in ["buffer", "fluidEnergy"] {
                if d[key].is_null() {
                    d[key] = json!({});
                } else if !d[key].is_object() {
                    return Err(INVALID.into());
                }
            }
            let fuel = nonnegative(&cell["fuel"])?;
            if fuel.fract() != 0.0 || fuel >= (1u64 << 53) as f64 {
                return Err(INVALID.into());
            }
            d["buffer"][fluid.as_str()] = (fuel as u64).into();
            d["fluidEnergy"]["fluid"] = json!(fluid);
            d["fluidEnergy"]["eu"] = nonnegative(&cell["carry"])?.into();
        }
    }
    let edges = s
        .get_mut("edges")
        .and_then(V::as_array_mut)
        .ok_or(INVALID)?;
    for (wire, &index) in wires.iter().zip(&c.wire_edges) {
        let edge = edges
            .get_mut(index)
            .filter(|e| e["kind"] == "wire")
            .ok_or(INVALID)?;
        if wire["burnt"].as_bool().ok_or(INVALID)? {
            return Err(format!("电线 {} 已烧毁，无法安全写回存档。", edge["id"]));
        }
        for key in ["ampHeat", "flow", "current"] {
            edge[key] = nonnegative(&wire[key])?.into();
        }
        edge["signedCurrent"] = wire["signedCurrent"].as_f64().ok_or(INVALID)?.into();
        let loss = nonnegative(&wire["lost"])? * 20.0;
        if !loss.is_finite() {
            return Err(INVALID.into());
        }
        edge["loss"] = loss.into();
    }
    s["euPacketTurn"] = power["turn"]
        .as_u64()
        .filter(|&n| n < 1 << 53)
        .ok_or(INVALID)?
        .into();
    Ok(())
}
