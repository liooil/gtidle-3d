use super::{Context, INVALID, V};
use serde_json::json;
use std::collections::HashSet;

// Avoid indexing tank fluids as items: a name gets an index only when a pipe uses it.
fn positive(map: &V) -> impl Iterator<Item = (&String, &V)> {
    map.as_object()
        .into_iter()
        .flatten()
        .filter(|(_, n)| n.as_f64().is_some_and(|q| q > 0.0))
}

pub(super) fn build(ctx: &mut Context, s: &V, db: &V) -> Result<(), String> {
    let backpack = ctx.stacks(&s["inventory"])?;
    ctx.stores.push(json!({"dim": null, "stacks": backpack}));
    let devices = s["devices"].as_array().ok_or("missing devices")?;
    let containers = s["containers"].as_array().ok_or("missing containers")?;
    let occupied: HashSet<_> = devices
        .iter()
        .chain(containers)
        .filter_map(|d| d["storage"].as_str())
        .collect();

    for c in containers.iter().filter(|c| c["deployed"] == true) {
        let id = c["id"].as_str().ok_or("missing container id")?;
        let kind = c["type"].as_str().ok_or("missing container type")?;
        if let Some(compacting) = db["stores"][kind].as_bool() {
            let stacks = ctx.stacks(&c["inventory"])?;
            let mut store = json!({"dim":ctx.dim(c)?, "stacks":stacks});
            if compacting && !stacks.is_empty() {
                let chain = positive(&c["inventory"])
                    .next()
                    .and_then(|(first, _)| db["materials"][first].as_str())
                    .and_then(|material| db["forms"][material].as_array())
                    .ok_or_else(|| format!("Unsupported compacting drawer {id}"))?;
                let mut forms = Vec::with_capacity(chain.len());
                for row in chain {
                    let name = row[0].as_str().ok_or("missing drawer form")?;
                    forms.push((ctx.item(name)?, &row[1]));
                }
                store["forms"] = json!(forms);
            }
            // Occupied and manually split chests contribute stock but cannot accept deposits.
            if kind == "chest" && !occupied.contains(id) {
                let used = c["slotLayout"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter(|v| !v.is_null() && **v != false && **v != 0 && **v != "")
                    .count();
                let needed: u64 = stacks.iter().map(|(_, q)| q.div_ceil(64)).sum();
                if used as u64 <= needed {
                    store["slots"] = db["chestSlots"].clone();
                }
            }
            ctx.stores_by_id.insert(id.to_owned(), ctx.stores.len());
            ctx.stores.push(store);
        }
        if kind == "tank" && c["config"]["tankOutput"] != false {
            let mut liquids = positive(&c["fluids"]);
            if let (Some((fluid, n)), None) = (liquids.next(), liquids.next()) {
                ctx.tanks_by_id
                    .insert(id.to_owned(), (ctx.tanks.len(), fluid.clone()));
                ctx.tanks.push(n.clone());
            }
        }
    }
    Ok(())
}

pub(super) fn export(c: &Context, s: &mut V, x: &V) -> Result<(), String> {
    let stores = x["stores"].as_array().ok_or(INVALID)?;
    let tanks = x["tanks"].as_array().ok_or(INVALID)?;
    if stores.len() != c.stores_by_id.len() + 1 || tanks.len() != c.tanks_by_id.len() {
        return Err(INVALID.into());
    }
    *s.get_mut("inventory").ok_or(INVALID)? = c.unpack(stores.first().ok_or(INVALID)?)?;
    let mut found = 0;
    for container in s
        .get_mut("containers")
        .and_then(V::as_array_mut)
        .ok_or(INVALID)?
    {
        let id = container["id"].as_str().ok_or(INVALID)?;
        let tank = c.tanks_by_id.get(id);
        if let Some(&index) = c.stores_by_id.get(id) {
            let inventory = c.unpack(stores.get(index).ok_or(INVALID)?)?;
            // The game reconciles slotLayout against totals on load. Keep split stacks
            // and stored entity positions, even if a different item changed quantity.
            if inventory != container["inventory"] {
                container["inventory"] = inventory;
            }
            found += 1;
        }
        if let Some((index, fluid)) = tank {
            let amount = tanks
                .get(*index)
                .and_then(V::as_u64)
                .filter(|&n| n < 1 << 53)
                .ok_or(INVALID)?;
            *container["fluids"].get_mut(fluid.as_str()).ok_or(INVALID)? = amount.into();
            found += 1;
        }
    }
    if found != c.stores_by_id.len() + c.tanks_by_id.len() {
        return Err(INVALID.into());
    }
    Ok(())
}
