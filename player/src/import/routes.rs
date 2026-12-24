use super::{Context, INVALID, V};
use serde_json::json;
use std::collections::HashSet;

fn has_fluid(stacks: &V, fluid: usize) -> bool {
    stacks
        .as_array()
        .is_some_and(|rows| rows.iter().any(|row| row[0] == fluid))
}

fn truthy(v: &V) -> bool {
    match v {
        V::Null => false,
        V::Bool(b) => *b,
        V::Number(n) => n.as_f64() != Some(0.0),
        V::String(s) => !s.is_empty(),
        _ => true,
    }
}

pub(super) fn build(ctx: &mut Context, s: &V, db: &V) -> Result<(), String> {
    let devices = s["devices"].as_array().ok_or("missing devices")?;
    let containers = s["containers"].as_array().ok_or("missing containers")?;
    let blocked: HashSet<_> = devices
        .iter()
        .chain(containers)
        .filter(|d| {
            d["deployed"] == true && d["portFilters"].as_object().is_some_and(|o| !o.is_empty())
        })
        .filter_map(|d| d["id"].as_str())
        .collect();
    for (index, e) in s["edges"]
        .as_array()
        .ok_or("missing edges")?
        .iter()
        .enumerate()
    {
        let kind = e["kind"].as_str().ok_or("missing edge kind")?;
        if kind == "wire" {
            continue;
        }
        let from = e["from"].as_str().ok_or("missing edge source")?;
        let to = e["to"].as_str().ok_or("missing edge destination")?;
        let material = e["material"]
            .as_str()
            .filter(|m| !m.is_empty())
            .unwrap_or(kind);
        let spec = &db[kind][material];
        if spec.is_null() {
            return Err(format!("Unsupported {kind} material {material}"));
        }
        if truthy(&e["reverse"])
            || truthy(&e["filter"])
            || blocked.contains(from)
            || blocked.contains(to)
        {
            continue;
        }

        let source = ctx.machines_by_id.get(from).copied();
        let dest = ctx.machines_by_id.get(to).copied();
        if kind == "item" {
            let chest = ctx.stores_by_id.get(from).copied();
            let store = ctx.stores_by_id.get(to).copied();
            let plain = |i: usize| ctx.stores[i]["slots"].as_u64().unwrap_or(0) > 0;
            let feed = chest.is_some_and(plain)
                && dest.is_some_and(|i| {
                    let m = &ctx.machines[i];
                    ctx.gtos || !m["furnace"].is_null() || !m["boiler"].is_null()
                });
            if (source.is_none() && !feed) || (dest.is_none() && !store.is_some_and(plain)) {
                continue;
            }
            let interval = spec["interval"].as_u64().ok_or("missing belt interval")?;
            let credit = (e["credit"].as_f64().unwrap_or(0.0) * 20.0).round() as u64;
            ctx.belt_edges.push(index);
            ctx.belts.push(json!({
                "source": source, "chest": chest, "machine": dest, "store": store,
                "interval": interval, "quota": spec["quota"], "credit": credit.min(interval)
            }));
        } else if kind == "pipe" {
            let Some(name) = e["fluid"].as_str().filter(|f| !f.is_empty()) else {
                continue;
            };
            // Index even rejected pipes before checking endpoints, as in compileFactory.
            let fluid = ctx.item(name)?;
            let turbine = ctx.devices.get(to).copied().filter(|i| {
                (name == "steam" && ctx.turbines.contains(i))
                    || (ctx.gtos && ctx.fuel_ids.get(i).is_some_and(|key| key == name))
            });
            let accepts = dest.is_some_and(|i| {
                let m = &ctx.machines[i];
                m["boiler"]["water"] == fluid
                    || m["steam"]["id"] == fluid
                    || has_fluid(&m["fluidsIn"], fluid)
            });
            let reservoir = ctx
                .tanks_by_id
                .get(to)
                .filter(|(_, key)| key == name)
                .and_then(|(i, _)| ctx.tank_limits.get(i).map(|cap| (*i, *cap)));
            if turbine.is_none() && !accepts && reservoir.is_none() {
                continue;
            }
            let tank = ctx.tanks_by_id.get(from).filter(|_| {
                !containers
                    .iter()
                    .any(|c| c["id"] == from && c["config"]["tankOutput"] == false)
            });
            let produces = source.is_some_and(|i| {
                let m = &ctx.machines[i];
                m["boiler"]["steam"] == fluid || has_fluid(&m["fluidsOut"], fluid)
                    // An idle auto book no longer carries its last recipe's outputs.
                    // The actual stored fluid still leaves through its saved port.
                    || (ctx.gtos && has_fluid(&m["buffer"], fluid)
                        && e["fromPort"].as_str().is_some_and(|p|p.starts_with(&format!("{name}Out"))))
            });
            if !produces && !tank.is_some_and(|(_, f)| f == name) {
                continue;
            }
            let capacity = if let Some(i) = turbine {
                let ty = devices[i]["type"].as_str().ok_or("missing turbine type")?;
                if name == "steam" {
                    db["turbines"][ty]
                        .as_u64()
                        .ok_or("missing turbine capacity")?
                } else {
                    // All six 0.13.12 gas and combustion generators have one 16 B tank.
                    16_000
                }
            } else {
                reservoir.map_or(0, |(_, cap)| cap)
            };
            let credit = (e["fluidCredit"].as_f64().unwrap_or(0.0) * 20.0 + 1e-9).floor() as u64;
            ctx.pipe_edges.push(index);
            ctx.pipes.push(json!({
                "tank": tank.map(|t| t.0), "source": source, "dest": dest, "turbine": turbine,
                "reservoir":reservoir.map(|(i,_)|i),
                "fluid": fluid, "rate": spec, "capacity": capacity, "credit": credit
            }));
        }
    }
    Ok(())
}

pub(super) fn export(c: &Context, s: &mut V, x: &V) -> Result<(), String> {
    let edges = s
        .get_mut("edges")
        .and_then(V::as_array_mut)
        .ok_or(INVALID)?;
    for (key, kind, field, indices) in [
        ("pipes", "pipe", "fluidCredit", &c.pipe_edges),
        ("belts", "item", "credit", &c.belt_edges),
    ] {
        let routes = x[key].as_array().ok_or(INVALID)?;
        if routes.len() != indices.len() {
            return Err(INVALID.into());
        }
        for (route, &index) in routes.iter().zip(indices) {
            let edge = edges
                .get_mut(index)
                .filter(|e| e["kind"] == kind)
                .ok_or(INVALID)?;
            let credit = route["credit"].as_u64().ok_or(INVALID)?;
            let max = if kind == "pipe" {
                19
            } else {
                route["interval"].as_u64().ok_or(INVALID)?
            };
            if credit > max {
                return Err(INVALID.into());
            }
            edge[field] = (credit as f64 / 20.0).into();
            if c.gtos {
                let moved = route["moved"].as_u64().ok_or(INVALID)?;
                if moved > 0 {
                    edge["nativeMoved"] = edge["nativeMoved"]
                        .as_u64()
                        .unwrap_or(0)
                        .saturating_add(moved)
                        .into();
                }
            }
        }
    }
    s["nativePipeTurn"] = x["turn"]
        .as_u64()
        .filter(|&n| n < 1 << 53)
        .ok_or(INVALID)?
        .into();
    Ok(())
}
