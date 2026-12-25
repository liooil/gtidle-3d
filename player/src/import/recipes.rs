//! Bind raw save orders to the indexed factory plan, in save/device order.
use super::{Context, INVALID, V};
use serde::Deserialize;
use serde_json::json;
use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex, OnceLock};

type Goods = Vec<(String, u64)>;
type Roll = (String, u64, u32);
type Price = (f64, f64);

// Deserialized as a sequence; field order matches scripts/t2-recipes.mjs.
#[derive(Deserialize)]
struct Recipe {
    id: String,
    circuit: Option<u64>,
    audited: bool,
    bad_slots: bool,
    fuel: u64,
    steam: f64,
    normal: Price,
    fast: Option<Price>,
    rolls: Option<Vec<Roll>>,
    inputs: Goods,
    catalysts: Goods,
    outputs: Goods,
    liquids_in: Goods,
    liquids_out: Goods,
    out: String,
    n: u64,
    // GTOS can unpack an empty chest or glass tank as a machine ingredient.
    #[serde(default)]
    packed_input: bool,
    #[serde(default)]
    clean: bool,
}

struct Catalogue {
    rows: Vec<Recipe>,
    lookup: HashMap<String, usize>,
}

impl Catalogue {
    // Only called for definitions in the embedded catalogue. Per-save numeric
    // item bindings and the selected circuit are deliberately kept out of it.
    fn shared(kind: &str, def: &V, primary: bool) -> Result<Arc<Self>, String> {
        type Tables = HashMap<(String, bool), Arc<Catalogue>>;
        static TABLES: OnceLock<Mutex<Tables>> = OnceLock::new();
        let mut tables = TABLES
            .get_or_init(Default::default)
            .lock()
            .map_err(|_| super::BAD_CATALOG)?;
        let key = (kind.to_owned(), primary);
        if let Some(table) = tables.get(&key) {
            return Ok(table.clone());
        }
        let table = Arc::new(Self::load(def, primary)?);
        tables.insert(key, table.clone());
        Ok(table)
    }
    fn load(def: &V, primary_reactor: bool) -> Result<Self, String> {
        let source = if primary_reactor {
            include_str!("../../data/lcr-rows.json")
        } else {
            def["rows"].as_str().ok_or("missing recipe table")?
        };
        let rows: Vec<Recipe> =
            serde_json::from_str(source).map_err(|e| format!("invalid recipe table: {e}"))?;
        let lookup = rows
            .iter()
            .enumerate()
            .map(|(i, r)| (r.id.clone(), i))
            .collect();
        Ok(Self { rows, lookup })
    }
    fn get(&self, id: &str) -> Option<&Recipe> {
        self.lookup.get(id).map(|&i| &self.rows[i])
    }
}

fn bind(ctx: &mut Context, goods: &Goods) -> Result<Vec<(usize, u64)>, String> {
    goods
        .iter()
        .map(|(id, n)| Ok((ctx.item(id)?, *n)))
        .collect()
}

impl Recipe {
    fn price(&self, d: &V) -> Price {
        if d["config"]["overclock"] == false {
            self.normal
        } else {
            self.fast.unwrap_or(self.normal)
        }
    }
    fn matches(&self, d: &V) -> bool {
        self.circuit.is_none() || self.circuit == d["config"]["circuit"].as_u64()
    }
    fn rolls(&self, ctx: &mut Context) -> Result<Vec<V>, String> {
        self.rolls
            .iter()
            .flatten()
            .map(|(id, n, chance)| {
                let item = ctx.item(id)?;
                Ok(json!({"item":item,"quantity":n,"chance":chance}))
            })
            .collect()
    }
    fn solid_row(&self, ctx: &mut Context, d: &V, rolls: Vec<V>) -> Result<V, String> {
        let kind = d["type"].as_str().ok_or(INVALID)?;
        ctx.recipe_meta
            .entry((kind.to_owned(), self.id.clone()))
            .or_insert_with(|| {
                json!({"output": self.out, "n": self.n, "steam": self.steam,
                   "normal": self.normal.0, "fast": self.fast.unwrap_or(self.normal).0})
            });
        let (seconds, eut) = self.price(d);
        let inputs = bind(ctx, &self.inputs)?;
        let catalysts = bind(ctx, &self.catalysts)?;
        let outputs = bind(ctx, &self.outputs)?;
        Ok(
            json!({"inputs":inputs,"catalysts":catalysts,"outputs":outputs,"rolls":rolls,
            "duration":seconds*20.,"eut":eut}),
        )
    }

    // Check a paid batch against its startup cost and existing awards. Never reroll.
    fn paid(&self, d: &V, electric: bool, automatic: bool) -> Option<V> {
        let job = &d["active"];
        if job.is_null() {
            return Some(V::Null);
        }
        let (seconds, eut) = self.price(d);
        let total = if automatic {
            seconds * 20. / 20.
        } else {
            seconds
        };
        if job["batches"].as_f64() != Some(1.)
            || job["total"].as_f64() != Some(total)
            || (electric && job["euRate"].as_f64() != Some(eut * 20.))
            || (!electric && job["steamRate"].as_f64().unwrap_or(0.) != self.steam / seconds)
        {
            return None;
        }
        let mut paid = job["outputs"].clone();
        if paid.is_null() {
            paid = json!({(job["output"].as_str().unwrap_or("undefined")):job["n"]});
        }
        let mut maxima = HashMap::new();
        for (id, n) in self.outputs.iter().chain(&self.liquids_out) {
            if paid[id.as_str()].as_u64()? < *n {
                return None;
            }
            maxima.insert(id.as_str(), *n);
        }
        for (id, n, _) in self.rolls.as_ref()? {
            *maxima.entry(id.as_str()).or_default() += *n;
        }
        for (id, q) in paid.as_object()? {
            if q.as_f64().unwrap_or(0.) > 0. && q.as_u64()? > *maxima.get(id.as_str())? {
                return None;
            }
        }
        // Liquid awards are deterministic and are paid through fluidsOut.
        for (id, _) in &self.liquids_out {
            paid.as_object_mut()?.remove(id);
        }
        Some(paid)
    }
}

struct Book {
    id: usize,
    selected: HashMap<String, usize>,
}
type Books = HashMap<(String, Option<u64>, Option<bool>), Option<Book>>;

fn auto_book<'a>(
    ctx: &mut Context,
    books: &'a mut Books,
    cat: &Catalogue,
    d: &V,
    strict: bool,
) -> Result<Option<&'a Book>, String> {
    use std::collections::hash_map::Entry;
    let config = &d["config"];
    let key = (
        d["type"].as_str().unwrap_or_default().to_owned(),
        config["circuit"].as_u64(),
        config["overclock"].as_bool(),
    );
    let slot = match books.entry(key) {
        Entry::Occupied(slot) => return Ok(slot.into_mut().as_ref()),
        Entry::Vacant(slot) => slot,
    };
    let mut rows = Vec::new();
    let mut ids = Vec::new();
    let mut selected = HashMap::new();
    for r in &cat.rows {
        if r.clean
            || r.inputs.is_empty()
            || r.bad_slots
            || r.fuel != 0
            || r.steam != 0.
            || !r.liquids_in.is_empty()
            || !r.liquids_out.is_empty()
            || (strict && !r.audited)
            || !r.matches(d)
            || r.rolls.is_none()
        {
            continue;
        }
        let rolls = r.rolls(ctx)?;
        let (seconds, eut) = r.price(d);
        if (r.outputs.is_empty() && rolls.is_empty()) || eut <= 0. || seconds < 0.05 {
            continue;
        }
        selected.insert(r.id.clone(), rows.len());
        ids.push(r.id.clone());
        rows.push(r.solid_row(ctx, d, rolls)?);
    }
    let book = if rows.is_empty() {
        None
    } else {
        let id = ctx.books.len();
        ctx.books.push(V::Array(rows));
        ctx.book_ids.push(ids);
        Some(Book { id, selected })
    };
    Ok(slot.insert(book).as_ref())
}

fn array(v: &V) -> &[V] {
    v.as_array().map(Vec::as_slice).unwrap_or_default()
}
fn skip(ctx: &mut Context, key: &str) {
    *ctx.skipped.entry(key.into()).or_default() += 1;
}
fn add(ctx: &mut Context, device: usize, d: &V, def: &V, mut m: V) -> Result<(), String> {
    m["device"] = json!(device);
    if let Some(fuel) = d["nativeFuelItem"]
        .as_str()
        .filter(|_| !m["boiler"].is_null() || !m["furnace"].is_null())
    {
        m["fuelItem"] = json!(ctx.item(fuel)?);
    }
    m["dim"] = json!(ctx.dim(d)?);
    m["inputSlots"] = def["input"].clone();
    m["outputSlots"] = def["output"].clone();
    m["fluidSlots"] = def["fluids"].clone();
    m["fluidLimit"] = def["limit"].clone();
    if d["type"] == "largeChemicalReactor" {
        m["tankOverride"] = json!([ctx.item("oxygen")?, 100_000]);
    }
    m["input"] = json!(ctx.stacks(&d["itemBuffer"]["in"])?);
    if m["boiler"].is_null() {
        m["output"] = json!(ctx.stacks(&d["itemBuffer"]["out"])?);
        m["buffer"] = json!(ctx.stacks(&d["buffer"])?);
        // Missing or invalid time on a paid batch must not trigger another debit.
        if !d["active"].is_null() {
            let left = d["active"]["remaining"].as_f64().ok_or(INVALID)? * 20.;
            if !left.is_finite() || left < 0. {
                return Err(INVALID.into());
            }
            m["paid"] = json!(left);
        }
    }
    ctx.machines_by_id.insert(
        d["id"].as_str().ok_or("missing device id")?.to_owned(),
        ctx.machines.len(),
    );
    ctx.machines.push(m);
    Ok(())
}

fn boiler(ctx: &mut Context, d: &V, def: &V, remaining: Option<u64>) -> Result<V, String> {
    let water = ctx.item("water")?;
    let steam = ctx.item("steam")?;
    let b = json!({
        "temperature":d["temperature"].as_f64().unwrap_or(20.),"reserve":d["fuelReserve"].as_f64().unwrap_or(0.),
        "secondsPerTick":if let Some(n)=def["solidTanks"].as_u64(){crate::boiler::rc_burn_seconds(n,d["type"].as_str().unwrap_or("").contains("HP"))}else if d["type"]=="boiler" {0.23} else {0.1025},"rate":def["rate"],
        "waterCredit":super::uint(d,"boilerWaterCredit",0)?,"steamCredit":super::uint(d,"steamCredit",0)?,
        "fraction":d["fluidWork"]["boilerSteam"].as_f64().unwrap_or(0.),"water":water,"steam":steam
    });
    // add() appends the device, dimension, limits and input. Reserve for
    // the complete machine, and move the boiler instead of re-encoding it.
    let mut m = V::Object(serde_json::Map::with_capacity(23));
    m["boiler"] = b;
    m["shared"] = V::Bool(false);
    for k in [
        "inputs",
        "catalysts",
        "outputs",
        "output",
        "fluidsIn",
        "fluidsOut",
    ] {
        m[k] = V::Array(Vec::new());
    }
    m["buffer"] = json!([
        [water, super::uint(&d["buffer"], "water", 0)?],
        [steam, super::uint(&d["buffer"], "steam", 0)?]
    ]);
    m["duration"] = 1.into();
    m["eut"] = 0.into();
    m["remaining"] = json!(remaining);
    m["paid"] = V::Null;
    Ok(m)
}

pub(super) fn build(ctx: &mut Context, s: &V, db: &V) -> Result<(), String> {
    let sources: HashSet<_> = array(&s["edges"])
        .iter()
        .filter(|e| e["kind"] == "item")
        .filter_map(|e| e["from"].as_str())
        .collect();
    let targets: HashSet<_> = array(&s["edges"])
        .iter()
        .filter(|e| e["kind"] == "item")
        .filter_map(|e| e["to"].as_str())
        .collect();
    let reserved: HashSet<_> = array(&s["jobs"])
        .iter()
        .flat_map(|j| array(&j["machines"]))
        .filter_map(V::as_str)
        .collect();
    let grouped: HashSet<_> = array(&s["groups"])
        .iter()
        .flat_map(|j| array(&j["members"]))
        .filter_map(V::as_str)
        .collect();
    let mut catalogues = HashMap::new();
    let mut books = Books::new();
    let strict = s["settings"]["strict"] == true;
    for (device, d) in array(&s["devices"]).iter().enumerate() {
        let id = d["id"].as_str().ok_or(super::INVALID)?;
        let kind = d["type"].as_str().ok_or(super::INVALID)?;
        // Unlinked blast furnaces use the action RNG and independent control.
        let brick = kind == "brickBlast";
        if brick
            && !array(&s["edges"])
                .iter()
                .any(|e| e["from"] == id || e["to"] == id)
        {
            continue;
        }
        let def = if brick {
            static BRICK: OnceLock<V> = OnceLock::new();
            BRICK.get_or_init(|| {
                json!({"only":true, "input":2, "output":2, "fluids":0, "limit":0,
                "rows":include_str!("../../data/brick-rows.json")})
            })
        } else {
            &db[kind]
        };
        let order = &d["order"];
        if d["deployed"] != true || d["paused"] == true {
            if !order.is_null() {
                skip(ctx, "pausedOrPacked");
            }
            continue;
        }
        let solid = def["boiler"] == true;
        let implicit;
        let order = if solid && (order.is_null() || order["automatic"] == true) {
            implicit = json!({"recipe":"boil","mode":"infinite"});
            &implicit
        } else {
            order
        };
        let fire = def["fire"] == true;
        let steam = def["steam"] == true;
        let electric = def["electric"] == true;
        // A prepaid furnace owns its input debit and timers. Keep its output
        // in the transport plan even after the final job leaves the queue.
        if kind == "furnace"
            && order.is_null()
            && d["active"].is_null()
            && sources.contains(id)
            && d["lastRecipe"].as_str().is_none_or(str::is_empty)
        {
            add(
                ctx,
                device,
                d,
                def,
                json!({
                    "shared":false,"inputs":[],"catalysts":[],"outputs":[],"fluidsIn":[],"fluidsOut":[],
                    "duration":1,"eut":0,"remaining":0
                }),
            )?;
            continue;
        }
        let routable = array(&d["queue"]).is_empty()
            && d["pendingOrder"].is_null()
            && d["groupOrder"].is_null()
            && (!reserved.contains(id)
                || (kind == "furnace"
                    && sources.contains(id)
                    && order.is_null()
                    && d["active"].is_null()));
        let local = d["output"].is_null() || d["output"] == "machine";
        let order_feed = brick || d["nativeOrderFeed"] == true && !solid;
        let auto = routable
            && !order_feed
            && local
            && !grouped.contains(id)
            && def["auto"] == true
            && (def["forced"] == true || d["config"]["autoRecipe"] != false);
        let active = !d["active"].is_null();
        let recipe = order["recipe"].as_str().unwrap_or_default();
        let automatic = order["automatic"] == true;
        let idle = order.is_null()
            && !active
            && (solid
                || brick
                || (!def.is_null() && d["lastRecipe"].as_str().is_some_and(|r| !r.is_empty())));
        if order.is_null() && !idle && !auto {
            continue;
        }
        let primary_reactor = kind == "largeChemicalReactor";
        if primary_reactor && !array(&d["config"]["extraBuses"]).is_empty() {
            return Err("multiple reactor buses unsupported".into());
        }
        if !def.is_null() && !solid && !catalogues.contains_key(kind) {
            catalogues.insert(kind, Catalogue::shared(kind, def, primary_reactor)?);
        }
        if auto && (order.is_null() || automatic) {
            let cat = catalogues.get(kind).ok_or(super::BAD_CATALOG)?;
            if let Some(book) = auto_book(ctx, &mut books, cat, d, strict)? {
                let selected = if active {
                    book.selected.get(recipe).copied()
                } else {
                    None
                };
                if active && selected.is_none() {
                    skip(ctx, "unsupportedAutoBatch");
                    continue;
                }
                // Idle chest pulls must see the same row after a snapshot as
                // after the previous automatic batch.
                let row =
                    selected.or_else(|| book.selected.get(d["lastRecipe"].as_str()?).copied());
                let mut m = ctx.books[book.id][row.unwrap_or(0)].clone();
                let mut paid = V::Null;
                if active {
                    let r = cat.get(recipe).ok_or(super::BAD_CATALOG)?;
                    let Some(products) = r.paid(d, true, true) else {
                        skip(ctx, "legacyPaidBatch");
                        continue;
                    };
                    paid = products;
                }
                m["book"] = json!(book.id);
                m["selected"] = json!(selected);
                m["shared"] = json!(false);
                m["fluidsIn"] = json!([]);
                m["fluidsOut"] = json!([]);
                m["remaining"] = json!(u64::from(active));
                let payout = active && !array(&m["rolls"]).is_empty();
                add(ctx, device, d, def, m)?;
                if payout {
                    let stacks = ctx.stacks(&paid)?;
                    ctx.machines.last_mut().ok_or(super::INVALID)?["payout"] = json!(stacks);
                }
                continue;
            }
        }
        if order.is_null() && !idle {
            continue;
        }
        let to_store = d["output"]
            .as_str()
            .and_then(|k| ctx.stores_by_id.get(k))
            .copied();
        let chest =
            to_store.is_some_and(|i| ctx.stores[i]["slots"].as_u64().unwrap_or_default() > 0);
        let finite = idle || order["mode"] == "finite";
        if automatic
            || !routable
            || (!finite && order["mode"] != "infinite")
            || (!solid && !local && !chest)
        {
            if !idle {
                skip(ctx, "queueOrRouting");
            }
            continue;
        }
        // Idle machines remain powered endpoints and can still deliver old output.
        let recipe = if !idle {
            recipe
        } else if brick {
            // Keep the output belt active after the last finite batch.
            "steel"
        } else if solid {
            "boil"
        } else {
            d["lastRecipe"].as_str().unwrap_or_default()
        };
        let remaining = if idle {
            Some(0)
        } else if finite {
            Some(
                order["remaining"]
                    .as_u64()
                    .filter(|&n| n < 1 << 53)
                    .ok_or(INVALID)?,
            )
        } else {
            None
        };
        if solid && recipe == "boil" {
            let mut m = boiler(ctx, d, def, remaining)?;
            if d.get("nativeFuelLimit").is_some() {
                let limit = d["nativeFuelLimit"]
                    .as_u64()
                    .filter(|n| (1..=64).contains(n))
                    .ok_or(super::INVALID)?;
                m["fuelLimit"] = json!(limit);
            }
            add(ctx, device, d, def, m)?;
            continue;
        }
        if !electric && !steam && !fire && !brick {
            skip(ctx, "nonElectric");
            continue;
        }
        let cat = catalogues.get(kind).ok_or(super::BAD_CATALOG)?;
        let Some(r) = cat.get(recipe) else {
            skip(ctx, "specialRecipe");
            continue;
        };
        if !r.matches(d) {
            skip(ctx, "circuit");
            continue;
        }
        let rolls = r.rolls(ctx)?;
        if r.rolls.is_none() || (!rolls.is_empty() && to_store.is_some()) {
            skip(ctx, "specialRolls");
            continue;
        }
        if (fire && r.fuel == 0) || (steam && r.steam == 0.) {
            skip(ctx, "specialOutput");
            continue;
        }
        if to_store.is_some()
            && (r.outputs.len() + r.liquids_out.len() != 1
                || !bind(ctx, &r.liquids_out)?.is_empty())
        {
            skip(ctx, "specialOutput");
            continue;
        }
        if r.bad_slots && !r.packed_input {
            skip(ctx, "specialSlots");
            continue;
        }
        let Some(products) = r.paid(d, electric, false) else {
            skip(ctx, "legacyPaidBatch");
            continue;
        };
        let payout = if active && !rolls.is_empty() {
            Some(ctx.stacks(&products)?)
        } else {
            None
        };
        let book = if auto && finite {
            auto_book(ctx, &mut books, cat, d, strict)?.map(|b| b.id)
        } else {
            None
        };
        let mut m = r.solid_row(ctx, d, rolls)?;
        if r.clean {
            m["needsClean"] = json!(true);
        }
        m["fluidsIn"] = json!(bind(ctx, &r.liquids_in)?);
        m["fluidsOut"] = json!(bind(ctx, &r.liquids_out)?);
        m["shared"] = json!(!order_feed && !targets.contains(id) && def["only"] != true);
        m["orderFeed"] = json!(order_feed);
        m["book"] = json!(book);
        m["remaining"] = json!(remaining);
        m["toStore"] = json!(to_store);
        m["payout"] = json!(payout);
        if fire {
            m["furnace"] = json!({"cost":r.fuel,"reserve":super::uint(d,"fuelReserve",0)?});
        }
        if steam {
            let (seconds, _) = r.price(d);
            m["steam"] = json!({"id":ctx.item("steam")?,"rate":r.steam/(seconds*20.),"fraction":d["fluidWork"]["steamCost"].as_f64().unwrap_or(0.)});
        }
        add(ctx, device, d, def, m)?;
    }
    Ok(())
}

fn status(m: &V) -> Result<&'static str, String> {
    Ok(match m["status"].as_str().ok_or(INVALID)? {
        "NoSteam" => "缺少蒸汽",
        "NoFuel" => "缺少燃料",
        "Heating" => "预热",
        "Boiling" => "产汽中",
        "Dry" => "高温缺水，禁止补水",
        "Idle" | "Done" => "空转",
        "Full" => "输出空间不足",
        "NoPower" => "缺少电力",
        "NoInput" => "缺少原料",
        "Working" => "运行中",
        _ => return Err(INVALID.into()),
    })
}

fn buffers(c: &Context, d: &mut V, m: &V) -> Result<(), String> {
    for key in ["itemBuffer", "buffer"] {
        if !d[key].is_null() && !d[key].is_object() {
            return Err(INVALID.into());
        }
    }
    d["itemBuffer"]["in"] = c.unpack(&m["input"])?;
    // Boilers do not import solid output, so leave that side untouched.
    if m["boiler"].is_null() || d["itemBuffer"]["out"].is_null() {
        d["itemBuffer"]["out"] = c.unpack(&m["output"])?;
    }
    d.as_object_mut().ok_or(INVALID)?.remove("itemSlotLayout");
    // Unlike item stacks, zeroes explicitly clear spent fluids. A boiler only
    // simulates water and steam, so do not discard other keys in its buffer.
    for pair in m["buffer"].as_array().ok_or(INVALID)? {
        let n = pair[1].as_u64().filter(|&n| n < 1 << 53).ok_or(INVALID)?;
        d["buffer"][c.name(&pair[0])?] = json!(n);
    }
    Ok(())
}

fn heat_state(d: &mut V, m: &V) -> Result<(), String> {
    let b = &m["boiler"];
    if !b.is_null() || !m["steam"].is_null() {
        if !d["fluidWork"].is_null() && !d["fluidWork"].is_object() {
            return Err(INVALID.into());
        }
        let (source, key) = if b.is_null() {
            (&m["steam"], "steamCost")
        } else {
            (b, "boilerSteam")
        };
        let fraction = source["fraction"]
            .as_f64()
            .filter(|n| (0.0..1.0).contains(n))
            .ok_or(INVALID)?;
        d["fluidWork"][key] = json!(fraction);
    }
    if !b.is_null() {
        let temp = b["temperature"]
            .as_f64()
            .filter(|n| (20.0..=500.0).contains(n))
            .ok_or(INVALID)?;
        d["temperature"] = json!(temp);
        d["progress"] = json!(temp / 500.);
        d["fuelReserve"] = json!(b["reserve"].as_f64().filter(|n| *n >= 0.).ok_or(INVALID)?);
        d["boilerWaterCredit"] = json!(b["waterCredit"]
            .as_u64()
            .filter(|&n| n < 160)
            .ok_or(INVALID)?);
        d["steamCredit"] = json!(b["steamCredit"]
            .as_u64()
            .filter(|&n| n < 1000)
            .ok_or(INVALID)?);
        d["dryHot"] = json!(temp >= 100. && d["buffer"]["water"] == 0);
        d["status"] = json!(status(m)?);
        d["generatedRate"] = json!(0);
    } else if !m["furnace"].is_null() {
        d["fuelReserve"] = json!(m["furnace"]["reserve"]
            .as_u64()
            .filter(|&n| n < 1 << 53)
            .ok_or(INVALID)?);
    }
    Ok(())
}

fn batch(c: &Context, d: &mut V, m: &V, recipe: &str) -> Result<(), String> {
    d["lastRecipe"] = json!(recipe);
    d["status"] = json!(status(m)?);
    d["consumedRate"] = json!(0);
    if m["paid"].is_null() {
        d["active"] = V::Null;
        d["progress"] = json!(0);
        return Ok(());
    }
    // Some(0) is still a paid batch blocked on delivery. Keep even an empty
    // rolled payout: neither ingredients nor chance rolls may be repeated.
    let kind = d["type"].as_str().ok_or(INVALID)?;
    let meta = c
        .recipe_meta
        .get(&(kind.to_owned(), recipe.to_owned()))
        .ok_or(INVALID)?;
    let speed = if d["config"]["overclock"] == false {
        "normal"
    } else {
        "fast"
    };
    let seconds = meta[speed].as_f64().filter(|&n| n > 0.).ok_or(INVALID)?;
    let duration = m["duration"].as_f64().ok_or(INVALID)?;
    let left = m["paid"]
        .as_f64()
        .filter(|&v| v >= 0. && v <= duration + 1e-6)
        .ok_or(INVALID)?;
    if duration != seconds * 20.
        || m["remaining"] == 0
        || m["payout"].is_null() != m["rolls"].as_array().ok_or(INVALID)?.is_empty()
    {
        return Err(INVALID.into());
    }
    let solids = if m["payout"].is_null() {
        &m["outputs"]
    } else {
        &m["payout"]
    };
    let mut outputs = c.unpack(solids)?;
    let fluids = c.unpack(&m["fluidsOut"])?;
    for (name, n) in fluids.as_object().ok_or(INVALID)? {
        outputs[name] = n.clone();
    }
    let total = if m["selected"].is_null() {
        seconds
    } else {
        duration / 20.
    };
    let mut active = json!({"total":total,"remaining":left/20.,"batches":1,
                            "output":meta["output"],"n":meta["n"],"outputs":outputs});
    if kind == "brickBlast" || !m["furnace"].is_null() || !m["steam"].is_null() {
        active["steamRate"] = json!(meta["steam"].as_f64().ok_or(INVALID)? / seconds);
    } else {
        active["euRate"] = json!(m["eut"].as_f64().ok_or(INVALID)? * 20.);
    }
    d["active"] = active;
    d["progress"] = json!(1. - left / duration);
    Ok(())
}

pub(super) fn export(c: &Context, s: &mut V, x: &V) -> Result<(), String> {
    let devices = s
        .get_mut("devices")
        .and_then(V::as_array_mut)
        .ok_or(INVALID)?;
    let machines = x["machines"].as_array().ok_or(INVALID)?;
    if machines.len() != c.machines_by_id.len() {
        return Err(INVALID.into());
    }
    for (i, m) in machines.iter().enumerate() {
        let device = m["device"].as_u64().ok_or(INVALID)? as usize;
        let d = devices.get_mut(device).ok_or(INVALID)?;
        if c.machines_by_id.get(d["id"].as_str().ok_or(INVALID)?) != Some(&i) {
            return Err(INVALID.into());
        }
        buffers(c, d, m)?;
        let boiler = !m["boiler"].is_null();
        let resumed = boiler
            && m["remaining"].is_null()
            && d["order"]["mode"] == "finite"
            && d["order"]["automatic"] != true;
        let previous = if resumed {
            super::uint(&d["order"], "remaining", 0)?
        } else {
            0
        };
        if boiler && (resumed || d["order"].is_null() || d["order"]["automatic"] == true) {
            let done = if resumed {
                0
            } else {
                super::uint(&d["order"], "done", 0)?
            };
            d["order"] = json!({"recipe":"boil","mode":"infinite","remaining":1,
                "batch":1,"done":done,"automatic":true});
        }
        if boiler || !d["order"].is_null() {
            heat_state(d, m)?;
        }
        // A manual finite job may hand off to an auto book during this run.
        // Only a selected row supersedes that manual job.
        if !m["selected"].is_null()
            || (!m["book"].is_null() && (d["order"].is_null() || d["order"]["automatic"] == true))
        {
            let book = m["book"]
                .as_u64()
                .and_then(|b| c.book_ids.get(b as usize))
                .ok_or(INVALID)?;
            if !m["selected"].is_null() {
                let recipe = m["selected"]
                    .as_u64()
                    .and_then(|r| book.get(r as usize))
                    .ok_or(INVALID)?;
                d["lastRecipe"] = json!(recipe);
                if !m["paid"].is_null() {
                    d["order"] = json!({"recipe":recipe,"automatic":true,"mode":"finite","batch":1,"remaining":1,"done":0});
                    batch(c, d, m, recipe)?;
                    continue;
                }
            }
            if !m["paid"].is_null() {
                return Err(INVALID.into());
            }
            d["order"] = V::Null;
            d["active"] = V::Null;
            d["progress"] = json!(0);
            d["status"] = json!(status(m)?);
            d["consumedRate"] = json!(0);
            continue;
        }
        if d["order"].is_null() {
            continue;
        }
        let recipe = d["order"]["recipe"].as_str().ok_or(INVALID)?.to_owned();
        let completed = m["completed"]
            .as_u64()
            .ok_or(INVALID)?
            .checked_sub(previous)
            .ok_or(INVALID)?;
        let done = super::uint(&d["order"], "done", 0)?
            .checked_add(completed)
            .filter(|&n| n < 1 << 53)
            .ok_or(INVALID)?;
        d["order"]["done"] = json!(done);
        if !m["remaining"].is_null() {
            let remaining = m["remaining"].as_u64().ok_or(INVALID)?;
            if remaining == 0 {
                d["order"] = V::Null;
            } else {
                d["order"]["remaining"] = json!(remaining);
            }
        }
        if !boiler {
            batch(c, d, m, &recipe)?;
        }
    }
    Ok(())
}
