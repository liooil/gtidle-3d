//! Compile and overlay GTIdle factory data without executing save or game scripts.
mod grid;
mod recipes;
mod routes;
mod store;

use crate::factory::{Factory, Plan};
use serde_json::{json, Value as V};
use std::collections::{HashMap, HashSet};

const INVALID: &str = "存档结构或数量无效，请用游戏重新导出 JSON。";
const LEGACY: &str = "存档版本不兼容。请先在 GTIdle 0.13.11 中载入并重新导出。";
const BAD_CATALOG: &str = "内嵌游戏数据无法读取，请重新获取测试版。";

#[derive(Default)]
struct Context {
    names: Vec<String>,
    wire_edges: Vec<usize>,
    pipe_edges: Vec<usize>,
    belt_edges: Vec<usize>,
    fuel_ids: HashMap<usize, String>,
    book_ids: Vec<Vec<String>>,
    recipe_meta: HashMap<(String, String), V>,
    known: HashSet<String>,
    ids: HashMap<String, usize>,
    devices: HashMap<String, usize>,
    stores_by_id: HashMap<String, usize>,
    machines_by_id: HashMap<String, usize>,
    dims: HashMap<String, usize>,
    skipped: HashMap<String, usize>,
    stores: Vec<V>,
    tanks: Vec<V>,
    machines: Vec<V>,
    books: Vec<V>,
    cells: Vec<V>,
    wires: Vec<V>,
    pipes: Vec<V>,
    belts: Vec<V>,
    tanks_by_id: HashMap<String, (usize, String)>,
    turbines: HashSet<usize>,
}

impl Context {
    fn name(&self, v: &V) -> Result<&str, String> {
        self.names
            .get(v.as_u64().ok_or(INVALID)? as usize)
            .map(String::as_str)
            .ok_or_else(|| INVALID.into())
    }
    fn unpack(&self, list: &V) -> Result<V, String> {
        let mut out = json!({});
        for e in list.as_array().ok_or(INVALID)? {
            let n = e[1].as_u64().filter(|&x| x < 1 << 53).ok_or(INVALID)?;
            if n > 0 {
                out[self.name(&e[0])?] = json!(n);
            }
        }
        Ok(out)
    }
    fn item(&mut self, id: &str) -> Result<usize, String> {
        if !self.known.contains(id) {
            return Err(LEGACY.into());
        }
        let next = self.ids.len();
        if let Some(i) = self.ids.get(id) {
            return Ok(*i);
        }
        self.names.push(id.into());
        self.ids.insert(id.into(), next);
        Ok(next)
    }
    fn dim(&self, d: &V) -> Result<usize, String> {
        self.dims
            .get(d["dim"].as_str().ok_or(INVALID)?)
            .copied()
            .ok_or_else(|| "设备或容器引用了未声明的维度，请检查存档的花园列表。".into())
    }
    fn stacks(&mut self, map: &V) -> Result<Vec<(usize, u64)>, String> {
        let mut out = vec![];
        if !map.is_null() {
            for (id, n) in map.as_object().ok_or(INVALID)? {
                let qty = n.as_u64().filter(|&v| v < 1 << 53).ok_or(INVALID)?;
                if qty > 0 {
                    out.push((self.item(id)?, qty));
                }
            }
        }
        Ok(out)
    }
}

fn validate(s: &mut V, db: &V, c: &mut Context) -> Result<(), String> {
    if s["version"] != 1
        || s["storageModel"] != 4
        || !matches!(s["machineControlVersion"], V::Null) && s["machineControlVersion"] != 1
    {
        return Err(LEGACY.into());
    }
    if !s["inventory"].is_object() || !s["jobs"].is_array() || !s["settings"].is_object() {
        return Err(INVALID.into());
    }
    c.known = db["items"]
        .as_object()
        .ok_or(BAD_CATALOG)?
        .keys()
        .cloned()
        .collect();
    for (i, dim) in db["dims"].as_array().ok_or(BAD_CATALOG)?.iter().enumerate() {
        c.dims.insert(dim.as_str().ok_or(BAD_CATALOG)?.into(), i);
    }
    // The catalogue contains only the fixed dimensions. Append per-save realms
    // in Game.dimensions order, keeping each garden inventory isolated.
    let realms = &s["gardens"]["realms"];
    if !realms.is_null() {
        for realm in realms.as_array().ok_or("花园维度列表格式错误。")? {
            let id = realm["id"]
                .as_str()
                .filter(|s| !s.is_empty() && s.len() <= 256)
                .ok_or("花园维度编号无效。")?;
            let index = c.dims.len();
            if c.dims.insert(id.to_owned(), index).is_some() {
                return Err("花园维度编号重复。".into());
            }
        }
    }
    let mut ids = HashSet::new();
    for (field, kind) in [("devices", 1), ("containers", 2)] {
        let entities = s[field].as_array().ok_or(INVALID)?;
        if entities.len() > 16384 {
            return Err("设备或容器数超过单档测试上限。".into());
        }
        for (i, d) in entities.iter().enumerate() {
            let id = d["id"]
                .as_str()
                .filter(|id| !id.is_empty() && id.len() <= 256)
                .ok_or(INVALID)?;
            if !ids.insert(id) || !d["deployed"].is_boolean() {
                return Err(INVALID.into());
            }
            if db["items"][d["type"].as_str().ok_or(INVALID)?] != kind {
                return Err("程序无法识别存档中的设备或容器类型。".into());
            }
            if d["deployed"] == true {
                c.dim(d)?;
            }
            if kind == 1 {
                if !d["order"].is_null() && !d["order"].is_object()
                    || !d["active"].is_null() && !d["active"].is_object()
                {
                    return Err(INVALID.into());
                }
                c.devices.insert(id.into(), i);
            }
        }
    }
    let edges = s["edges"].as_array().ok_or(INVALID)?;
    if edges.len() > 65536 {
        return Err("连接数超过单档测试上限。".into());
    }
    for e in edges {
        for key in ["from", "to"] {
            if !ids.contains(e[key].as_str().ok_or(INVALID)?) {
                return Err("存档连接端点不存在。请检查原档。".into());
            }
        }
    }
    // Migration used by GTIdle before orders distinguished manual and automatic control.
    if s["machineControlVersion"].is_null() {
        let automatic = db["automatic"].as_array().ok_or(BAD_CATALOG)?;
        for d in s["devices"].as_array_mut().ok_or(INVALID)? {
            if !automatic.contains(&d["type"]) {
                continue;
            }
            if d["active"].is_null() {
                d["order"] = V::Null;
            } else if d["order"].is_object() {
                d["order"]["mode"] = json!("finite");
                d["order"]["remaining"] = json!(1);
                d["order"]["automatic"] = json!(true);
            }
            d["pendingOrder"] = V::Null;
            d["groupOrder"] = V::Null;
            d["queue"] = json!([]);
        }
        if let Some(groups) = s["groups"].as_array_mut() {
            groups.retain(|g| !automatic.contains(&g["type"]));
        }
        s["machineControlVersion"] = json!(1);
    }
    Ok(())
}

fn uint(s: &V, key: &str, default: u64) -> Result<u64, String> {
    if s[key].is_null() {
        return Ok(default);
    }
    s[key]
        .as_u64()
        .filter(|&n| n < 1 << 53)
        .ok_or_else(|| INVALID.into())
}

pub struct Save {
    state: V,
    ctx: Context,
}

impl Save {
    // Counters and order completions are cumulative since startup. Never apply them
    // to a previous export, otherwise each autosave would double-count production.
    pub fn encode(&self, factory: &Factory) -> Result<Vec<u8>, String> {
        let mut s = self.state.clone();
        let c = &self.ctx;
        let x = factory.snapshot();
        let first = factory.summary();
        recipes::export(c, &mut s, &x)?;
        store::export(c, &mut s, &x)?;
        routes::export(c, &mut s, &x)?;
        grid::export(c, &mut s, &x)?;
        s["nativePipeTurn"] = x["turn"].clone();
        s["nativeRecipeRng"] = x["rng"].clone();
        s["euPacketTurn"] = x["power"]["turn"].clone();
        if !s["history"].is_object() || !s["stats"].is_object() {
            return Err(INVALID.into());
        }
        for entry in first["produced"].as_array().ok_or(INVALID)? {
            let id = c.name(&entry[0])?;
            increment(&mut s["history"], id, entry[1].as_u64().ok_or(INVALID)?)?;
        }
        let count = first["completed"]
            .as_u64()
            .ok_or(INVALID)?
            .checked_sub(first["thermal"]["boilerBatches"].as_u64().ok_or(INVALID)?)
            .ok_or(INVALID)?;
        increment(&mut s["stats"], "crafted", count)?;
        let bytes = serde_json::to_vec(&s).map_err(|_| INVALID)?;
        if bytes.len() > 32 * 1024 * 1024 {
            return Err("结果超过 32 MiB，未回写。".into());
        }
        drop(s);
        drop(x);
        // Finished finite orders may leave no runnable work. Rebuild anyway to validate the saved plan.
        compile(&bytes, false).map_err(|_| "结果未通过原生重新加载校验，未回写。")?;
        Ok(bytes)
    }
}

fn increment(map: &mut V, key: &str, delta: u64) -> Result<(), String> {
    let n = uint(map, key, 0)?
        .checked_add(delta)
        .filter(|&x| x < 1 << 53)
        .ok_or(INVALID)?;
    map[key] = json!(n);
    Ok(())
}

pub fn load(bytes: &[u8]) -> Result<(Factory, V, Save), String> {
    compile(bytes, true)
}

fn compile(bytes: &[u8], require_work: bool) -> Result<(Factory, V, Save), String> {
    let mut s: V = serde_json::from_slice(bytes.strip_prefix(&[239, 187, 191]).unwrap_or(bytes))
        .map_err(|_| INVALID)?;
    let data = miniz_oxide::inflate::decompress_to_vec_zlib_with_limit(
        include_bytes!("../target/t2-catalog.z"),
        64 * 1024 * 1024,
    )
    .map_err(|_| BAD_CATALOG)?;
    let db: V = serde_json::from_slice(&data).map_err(|_| BAD_CATALOG)?;
    drop(data);
    let mut c = Context::default();
    validate(&mut s, &db, &mut c)?;
    let rng = u32::try_from(uint(&s, "nativeRecipeRng", 0x5eed1234)?).map_err(|_| INVALID)?;
    let pipe_turn = uint(&s, "nativePipeTurn", 0)?;
    let turn = uint(&s, "euPacketTurn", 0)?;
    store::build(&mut c, &s, &db["store"]).map_err(|_| "背包、储罐或仓库数据不兼容。")?;
    recipes::build(&mut c, &s, &db["recipes"]).map_err(|_| "机器、原料或配方数据不兼容。")?;
    grid::build(&mut c, &s, &db["grid"]).map_err(|_| "电网数据不兼容。")?;
    routes::build(&mut c, &s, &db["routes"]).map_err(|_| "物流数据不兼容。")?;
    let fuels=c.stacks(&json!({"coal":1600,"charcoal":1600,"coke":3200,"log":300,"plank":300,"stick":100,"diamond":102400,"diamondBlock":1024000})).map_err(|_|BAD_CATALOG)?;
    let devices = s["devices"].as_array().ok_or(INVALID)?;
    let orders = devices.iter().filter(|d| d["order"].is_object()).count();
    let native_orders = devices
        .iter()
        .filter(|d| {
            d["order"].is_object()
                && c.machines_by_id
                    .contains_key(d["id"].as_str().unwrap_or_default())
        })
        .count();
    let auto = c.machines.iter().filter(|m| m["book"].is_number()).count();
    if require_work && native_orders == 0 && auto == 0 {
        return Err("没有可模拟的订单或自动机器，请导出正在生产的工厂。".into());
    }
    let coverage = json!({"gameVersion":db["version"],"devices":devices.len(),"orders":orders,"nativeOrders":native_orders,
        "autoMachines":auto,"skippedOrders":c.skipped,"autoBooks":c.books.len(),
        "edges":s["edges"].as_array().ok_or(INVALID)?.len(),"wires":c.wires.len(),"itemRoutes":c.belts.len(),
        "fluidRoutes":c.pipes.len(),"stores":c.stores.len()});
    drop(db);
    let items = c.ids.len();
    let mut plan = json!({"items":items,"rng":rng,"turn":pipe_turn,"fuels":fuels,
        "stock":{"dims":c.dims.len(),"items":items},"power":{"turn":turn}});
    plan["stock"]["stores"] = V::Array(std::mem::take(&mut c.stores));
    plan["power"]["cells"] = V::Array(c.cells.clone());
    plan["power"]["wires"] = V::Array(std::mem::take(&mut c.wires));
    plan["machines"] = V::Array(std::mem::take(&mut c.machines));
    plan["books"] = V::Array(std::mem::take(&mut c.books));
    plan["belts"] = V::Array(std::mem::take(&mut c.belts));
    plan["tanks"] = V::Array(std::mem::take(&mut c.tanks));
    plan["pipes"] = V::Array(std::mem::take(&mut c.pipes));
    let p: Plan = serde_json::from_value(plan).map_err(|_| "工厂参数无效，无法生成执行计划。")?;
    let factory =
        Factory::new(p).map_err(|_| "原生工厂检查未通过，请在游戏内确认机器与库存配置。")?;
    Ok((factory, coverage, Save { state: s, ctx: c }))
}
