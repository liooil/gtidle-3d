//! Engineering dispatch. The dependency walk only plans work; it cannot
//! create inventory. A receipt is funded at booking, not at completion.
use super::industry::{catalog, withdraw};
use super::*;
use std::collections::{HashMap, HashSet};
const TIERS: [&str; 10] = [
    "ULV", "LV", "MV", "HV", "EV", "IV", "LuV", "ZPM", "UV", "UHV",
];
fn tier(m: &str) -> usize {
    let v = st(&catalog()["fleet"][m]["voltage"]);
    TIERS.iter().position(|&k| k == v).unwrap_or(0)
}
// A world is recompiled on every player transaction. Installed capacity
// stays constant between transactions; fuel, credit and availability do not.
#[derive(Default)]
pub(super) struct Dispatch {
    grid: Option<Grid>,
    plans: HashMap<String, Template>,
    machines: HashMap<String, HashMap<String, Vec<(&'static str, &'static V, V)>>>,
}
impl Dispatch {
    fn machines(&mut self, o: &V, goal: &str, key: &str) -> &[(&'static str, &'static V, V)] {
        if !self.machines.get(goal).is_some_and(|v| v.contains_key(key)) {
            let variants = arr(&catalog()["sources"][goal][key])
                .iter()
                .map(st)
                .filter(|&m| num(&o["fleet"][m]) > 0)
                .map(|m| {
                    let r = recipe(key, m);
                    (m, r, fixed(r, m))
                })
                .collect();
            self.machines
                .entry(goal.to_owned())
                .or_default()
                .insert(key.to_owned(), variants);
        }
        &self.machines[goal][key]
    }
}
#[derive(Clone)]
struct Grid {
    sources: Vec<(String, usize, f64, Vec<String>)>,
    links: [f64; 10],
}
impl Grid {
    fn new(o: &V) -> Self {
        let c = catalog();
        let mut g = Self {
            sources: vec![],
            links: [0.; 10],
        };
        for (m, n) in entries(&o["fleet"]) {
            let f = &c["fleet"][m];
            let i = tier(m);
            if f["link"].is_number() {
                g.links[i] += real(&f["link"]) * real(n)
            }
            if f["kind"] == "generator" {
                let keys = if let Some(k) = o["fuel"][m].as_str() {
                    vec![k.to_owned()]
                } else {
                    entries(&c["fuels"][m]).map(|(k, _)| k.clone()).collect()
                };
                g.sources
                    .push((m.clone(), i, real(&f["generatorEut"]) * 20. * real(n), keys));
            }
        }
        g
    }
    fn reachable(&self, o: &V, v: usize) -> bool {
        self.sources.iter().any(|(m, k, _, fuels)| {
            (v.min(*k) + 1..=v.max(*k)).all(|i| self.links[i] > 0.)
                && (real(&o["reserve"][m]) > 0. || fuels.iter().any(|id| num(&o["stock"][id]) > 0))
        })
    }
    fn take(&mut self, o: &mut V, h: &mut V, v: usize, amount: f64) -> Result<f64> {
        let mut rest = amount;
        let mut order: Vec<_> = (0..self.sources.len()).collect();
        order.sort_by_key(|&i| v.abs_diff(self.sources[i].1));
        for idx in order {
            let (m, k, cap, fuels) = &mut self.sources[idx];
            let path = v.min(*k) + 1..=v.max(*k);
            let mut budget = rest.min(*cap);
            for i in path.clone() {
                budget = budget.min(self.links[i])
            }
            if budget < 1e-8 {
                continue;
            }
            let mut credit = real(&o["reserve"][&*m]);
            for id in fuels {
                if credit + 1e-8 >= budget {
                    break;
                }
                let price = real(&catalog()["fuels"][&*m][&*id]);
                if price <= 0. {
                    continue;
                }
                let n = num(&o["stock"][&*id]).min(((budget - credit) / price).ceil() as u64);
                if n == 0 {
                    continue;
                }
                withdraw(&mut o["stock"], id, n)?;
                if let Some(res) = catalog()["fleet"][&*m]["solidGenerator"]["residue"].as_str() {
                    add_to(&mut o["stock"], res, n);
                    add_to(h, res, n)
                }
                credit += n as f64 * price;
            }
            let paid = credit.min(budget);
            o["reserve"][&*m] = json!((credit - paid).max(0.));
            *cap -= paid;
            rest -= paid;
            for i in path {
                self.links[i] -= paid
            }
            if rest < 1e-8 {
                break;
            }
        }
        Ok(amount - rest)
    }
}
fn recipe(key: &str, m: &str) -> &'static V {
    let c = catalog();
    &c["recipes"][st(&c["types"][key][m][0])]
}
fn speed(key: &str, m: &str, oc: bool, degree: u64) -> (f64, f64, u64) {
    let list = arr(&catalog()["types"][key][m][1][oc as usize]);
    let n = list.len().min(degree as usize);
    if n == 0 {
        return (0., 0., 0);
    }
    let v = &list[n - 1];
    (real(&v[0]), real(&v[1]), num(&v[2]))
}
fn net(r: &V, id: &str) -> f64 {
    let mut q = if r["outputs"].is_object() {
        real(&r["outputs"][id])
    } else if r["out"] == id {
        real(&r["n"])
    } else {
        0.
    };
    if r["waterTier"].is_number() && r["out"] == id {
        q *= real(&r["purificationChance"]) / 100.
    }
    for row in arr(&r["rolls"]) {
        if row["id"] == id {
            q += real(&row["n"]) * real(&row["chance"]) / 10000.
        }
    }
    if r["siteDrop"].is_object() && r["out"] == id {
        q = real(&r["siteDrop"]["mean"])
    }
    q - real(&r["input"][id])
}
fn preferred(s: &V, id: &str) -> String {
    let a = &catalog()["orbit"];
    let o = &s["orbit"];
    if let Some(k) = o["source"][id].as_str() {
        return k.into();
    }
    let station = || format!("@{id}");
    for (group, pre) in entries(&a["bootstrap"]) {
        if !pre[id].is_null()
            && !group.split('|').any(|m| {
                num(&o["fleet"][m]) > 0
                    || arr(&s["devices"])
                        .iter()
                        .any(|d| d["type"] == m && d["deployed"] == true && d["dim"] == "overworld")
            })
        {
            return if st(&pre[id]).is_empty() {
                station()
            } else {
                st(&pre[id]).into()
            };
        }
    }
    let stage = arr(&a["routes"])
        .iter()
        .filter(|r| s["space"]["landed"][st(&r["id"])] == true)
        .map(|r| num(&r["tier"]))
        .max()
        .unwrap_or(0);
    let early = &a["earlyPreferred"][stage.to_string()];
    if !early[id].is_null() {
        return if st(&early[id]).is_empty() {
            station()
        } else {
            st(&early[id]).into()
        };
    }
    for (dim, p) in entries(&a["planetFallback"]) {
        if s["space"]["landed"][dim] != true && p[id].is_string() {
            return st(&p[id]).into();
        }
    }
    let k = st(&a["preferred"][id]);
    if k.is_empty() && (!a["rawSources"][id].is_null() || !a["crops"][id].is_null()) {
        station()
    } else {
        k.into()
    }
}
fn fixed(r: &V, m: &str) -> V {
    let mut f = if r["catalysts"].is_object() {
        r["catalysts"].clone()
    } else {
        json!({})
    };
    if r["machine"].is_null() {
        f.as_object_mut().unwrap().remove(m);
    }
    f
}
type Requirements = Vec<(String, String, String, V, V)>;
// Only cache the dependency traversal, never recipe counts or inventory.
// A transaction (including source, research, fleet or dimension changes)
// replaces World. Within a world, dispatch can change generator reachability
// and cross the thresholds for requesting a goal or a reusable catalyst.
struct Template {
    energized: [bool; 10],
    tests: Vec<(String, u64, bool)>,
    order: Requirements,
}
struct Plan<'a> {
    tests: Vec<(String, u64, bool)>,
    s: &'a V,
    grid: Grid,
    seen: HashSet<String>,
    order: Requirements,
}
impl Plan<'_> {
    fn walk(&mut self, id: &str, key: String, depth: usize) -> Result<()> {
        if !self.seen.insert(id.to_owned()) {
            return Ok(());
        }
        if depth > 384 {
            return Err("原料路径过深".into());
        }
        let o = &self.s["orbit"];
        let c = catalog();
        let machines = arr(&c["sources"][id][&key]);
        if machines.is_empty() {
            return Ok(());
        }
        let mut m = st(&machines[0]);
        let mut best = (-1, 0.);
        for k in machines.iter().map(st) {
            if num(&o["fleet"][k]) == 0 {
                continue;
            }
            let r = recipe(&key, k);
            let (sec, _, p) = speed(&key, k, o["settings"]["overclock"] == true, 1000000);
            let rank = 2 * i32::from(real(&r["eut"]) <= 0. || self.grid.reachable(o, tier(k)))
                + i32::from(
                    r["site"].is_string()
                        && c["orbit"]["extraction"][id]["preferDry"] == true
                        && r["input"]["drillingFluid"].is_null(),
                );
            let score = (rank, net(r, id) * real(&o["fleet"][k]) * p as f64 / sec);
            if score > best {
                best = score;
                m = k
            }
        }
        if num(&o["fleet"][m]) == 0 && c["orbit"]["extraction"][id]["bootstrapManual"] == true {
            return Ok(());
        }
        let r = recipe(&key, m);
        let mut cost = r["input"].clone();
        let mut held = fixed(r, m);
        for (k, q) in entries(&r["input"]) {
            let ret = num(q).min(num(&r["outputs"][k]));
            if ret > 0 {
                cost[k] = json!(num(q) - ret);
                add_to(&mut held, k, ret)
            }
        }
        if m == "autoFurnace" {
            cost["coal"] = json!(real(&cost["coal"]) + 0.125)
        }
        if r["fertilizer"].is_number() {
            cost["forestry_fertilizer"] = json!(real(&r["fertilizer"]) / 750.)
        }
        for (k, q) in entries(&held) {
            let uses = real(&c["wear"][k]);
            if uses > 0. && c["fleet"][m]["catalystUses"] != V::Null {
                cost[k] = json!(real(&cost[k]) + real(q) / uses)
            }
        }
        for (k, q) in entries(&cost) {
            if real(q) > 0. {
                self.walk(k, preferred(self.s, k), depth + 1)?
            }
        }
        for (k, q) in entries(&held) {
            let short = num(&o["stock"][k]) < num(q);
            self.tests.push((k.clone(), num(q), short));
            if short {
                self.walk(k, preferred(self.s, k), depth + 1)?
            }
        }
        self.order.push((id.into(), key, m.into(), cost, held));
        Ok(())
    }
}
pub(super) fn tower_goals(db: &V, s: &V, target: &str) -> V {
    let mut g = json!({});
    if arr(&s["devices"]).iter().any(|d| {
        d["deployed"] == true
            && d["type"] == "spaceElevator"
            && d["structureId"] == "spaceElevator"
            && d["dim"] == "overworld"
    }) {
        return g;
    }
    for (id, n) in entries(&db["elevator"]["bill"]) {
        if target != "spaceElevator" && id != target {
            continue;
        }
        let remaining = num(n).saturating_sub(num(&s["orbit"]["site"][id]));
        if remaining > 0 {
            g[id] = json!(remaining)
        }
    }
    g
}
fn plan(db: &V, s: &V, goals: &V, id: &str, cache: &mut Dispatch) -> Result<Vec<V>> {
    let o = &s["orbit"];
    let stock = &o["stock"];
    let grid = cache.grid.get_or_insert_with(|| Grid::new(o)).clone();
    let energized = std::array::from_fn(|i| grid.reachable(o, i));
    if let Some(t) = cache.plans.get(id) {
        if t.energized == energized
            && t.tests
                .iter()
                .all(|(k, n, short)| (num(&stock[k]) < *n) == *short)
        {
            return quantities(db, stock, goals, &t.order);
        }
    }
    let mut pl = Plan {
        s,
        grid,
        tests: vec![],
        seen: HashSet::new(),
        order: vec![],
    };
    for (k, q) in entries(goals) {
        let short = num(&stock[k]) < num(q);
        pl.tests.push((k.clone(), num(q), short));
        if short {
            pl.walk(k, preferred(s, k), 0)?
        }
    }
    let result = quantities(db, stock, goals, &pl.order)?;
    cache.plans.insert(
        id.into(),
        Template {
            energized,
            tests: pl.tests,
            order: pl.order,
        },
    );
    Ok(result)
}
// orbitVatRuns: only solids benefit from culture growth.  Planning assumes
// fresh broth; actual booking still caps amplification by available fluids.
fn vat_runs(r: &V, m: &str, mut left: u64) -> u64 {
    if r["bioVat"] != true {
        return left;
    }
    let half = num(&catalog()["fleet"][m]["fluidCapacity"]) / 2;
    let (mut amount, mut cycles) = (0, 0);
    while left > 0 {
        let factor = vat_factor(r, m, amount);
        if amount >= half {
            return cycles + left.div_ceil(factor);
        }
        cycles += 1;
        left = left.saturating_sub(factor);
        amount = half.min(amount + num(&r["n"]).max(1) * factor);
    }
    cycles
}
#[test]
fn culture_solid_budget_matches_pre2() {
    let r = recipe("orbitBio_medium_IV", "bacterialVat");
    assert_eq!(vat_runs(r, "bacterialVat", 4159821) * 4, 16732);
    assert_eq!(vat_runs(r, "bacterialVat", 0), 0);
    assert_eq!(vat_runs(r, "bacterialVat", 1), 1);
}
fn quantities(db: &V, stock: &V, goals: &V, order: &Requirements) -> Result<Vec<V>> {
    let mut need = goals.clone();
    let mut required = json!({});
    let mut recovery = 0u64;
    let mut work: Vec<V> = vec![];
    let mut used = HashMap::<&str, usize>::new();
    for _ in 0..16 {
        let mut updated = false;
        for (id, key, m, cost, held) in order.iter().rev() {
            let demand = num(&need[id]) + num(&required[id]);
            let left = demand.saturating_sub(num(&stock[id])).saturating_sub(
                if id == "emptyCell" && goals[id].is_null() {
                    recovery.saturating_sub(64)
                } else {
                    0
                },
            );
            if left == 0 {
                continue;
            }
            let r = recipe(key, m);
            let runs = (left as f64 / net(r, id) - 1e-10).ceil() as u64;
            if runs > 9_007_199_254_740_991 {
                return Err(format!("配方数量溢出 {id}"));
            }
            let ix = *used.entry(key).or_insert_with(|| {
                work.push(json!({"key":key,"goal":id,"type":m,"total":0}));
                work.len() - 1
            });
            let old = num(&work[ix]["total"]);
            if runs <= old {
                continue;
            }
            updated = true;
            work[ix]["total"] = json!(runs);
            work[ix]["remaining"] = json!(runs);
            if id != "emptyCell" {
                recovery += num(&r["outputs"]["emptyCell"]) * (runs - old)
            }
            for (k, q) in entries(cost) {
                let (runs, old) = if r["bioVat"] == true && db["items"][k]["fluid"] != true {
                    (vat_runs(r, m, runs), vat_runs(r, m, old))
                } else {
                    (runs, old)
                };
                let extra = (runs as f64 * real(q)).ceil() - (old as f64 * real(q)).ceil();
                if extra > 0. {
                    add_to(&mut need, k, extra as u64)
                }
            }
            for (k, q) in entries(held) {
                if real(&cost[k]) == 0. || num(&r["input"][k]) > 0 && num(&r["outputs"][k]) > 0 {
                    required[k] = json!(num(&required[k]).max(num(q)))
                }
            }
        }
        if !updated {
            break;
        }
    }
    work.reverse();
    Ok(work)
}
// Reopen only an already paid-down upstream row. This adjusts a plan,
// never a receipt or an inventory balance.
fn replenish(db: &V, c: &mut V, s: &V) {
    let mut want = std::collections::BTreeSet::<String>::new();
    for w in arr(&c["work"]) {
        if num(&w["remaining"]) > 0 && w["batch"].is_null() {
            let status = st(&w["status"]);
            if let Some(id) = status
                .strip_prefix("缺 ")
                .or_else(|| status.strip_prefix("缺催化物 "))
            {
                want.insert(id.into());
            }
        }
    }
    if want.is_empty() {
        return;
    }
    // Index completed suppliers and outstanding consumers once. Most waiting
    // tasks are simply behind an active supplier, not missing a plan.
    let mut available = HashMap::<String, Vec<usize>>::new();
    for (i, w) in arr(&c["work"]).iter().enumerate() {
        if num(&w["remaining"]) == 0 && w["batch"].is_null() {
            let r = recipe(st(&w["key"]), st(&w["type"]));
            for id in std::iter::once(st(&w["goal"]))
                .chain(entries(&r["outputs"]).map(|(id, _)| id.as_str()))
                .chain(arr(&r["rolls"]).iter().map(|row| st(&row["id"])))
            {
                if want.contains(id) && net(r, id) > 0. {
                    available.entry(id.to_owned()).or_default().push(i);
                }
            }
        }
    }
    for id in want {
        let Some(suppliers) = available.get(&id) else {
            continue;
        };
        let preferred_key = preferred(s, &id);
        if c["target"] == id {
            continue;
        }
        let Some(index) = suppliers.iter().copied().find(|&i| {
            let w = &c["work"][i];
            num(&w["remaining"]) == 0 && (w["goal"] == id || w["key"] == preferred_key)
        }) else {
            continue;
        };
        let (mut demand, mut held, mut incoming) = (0u64, 0u64, 0u64);
        for w in arr(&c["work"]) {
            if num(&w["remaining"]) == 0 {
                continue;
            }
            let r = recipe(st(&w["key"]), st(&w["type"]));
            let b = &w["batch"];
            let n = num(&w["remaining"]).saturating_sub(num(&b["count"]) * num(&b["factor"]));
            let q = num(&r["input"][&id]);
            if n > 0 {
                demand += q * if r["bioVat"] == true && db["items"][&id]["fluid"] != true {
                    vat_runs(r, st(&w["type"]), n)
                } else {
                    n
                };
                held = held.max(q.min(num(&r["outputs"][&id])));
                if r["machine"].is_string() || w["type"] != id {
                    held = held.max(num(&r["catalysts"][&id]))
                }
            }
            let output = if r["outputs"].is_object() {
                num(&r["outputs"][&id])
            } else if r["out"] == id {
                num(&r["n"])
            } else {
                0
            };
            incoming += num(&b["held"][&id]) + num(&b["outputs"][&id]) + output * n;
        }
        if id == "emptyCell" {
            incoming = incoming.saturating_sub(64)
        }
        let gap = (demand + held).saturating_sub(num(&s["orbit"]["stock"][&id]) + incoming);
        if gap > 0 {
            let w = &mut c["work"][index];
            let r = recipe(st(&w["key"]), st(&w["type"]));
            let runs = (gap as f64 / net(r, &id) - 1e-10).ceil() as u64;
            add_to(w, "total", runs);
            w["remaining"] = json!(runs)
        }
    }
}
fn release(o: &mut V, h: &mut V, b: &V, cancel: bool) {
    for (k, n) in entries(&b["held"]) {
        add_to(&mut o["stock"], k, num(n))
    }
    for (k, n) in entries(&b[if cancel { "input" } else { "outputs" }]) {
        // A fully retained vat batch delivers no goods to storage.
        if num(n) == 0 {
            continue;
        }
        add_to(&mut o["stock"], k, num(n));
        if !cancel {
            add_to(h, k, num(n))
        }
    }
}
#[test]
fn fully_retained_batch_has_no_stock_entry() {
    let mut o = json!({"stock":{}});
    let mut history = json!({"product":500});
    let b = json!({"outputs":{"product":0,"coProduct":2},"held":{"tool":1}});
    release(&mut o, &mut history, &b, false);
    assert_eq!(o["stock"], json!({"coProduct":2,"tool":1}));
    assert_eq!(history, json!({"product":500,"coProduct":2}));
}
// The plant shares its LuV input limit between all active water units.
// Reserve against the maximum bill; only the sampled consumables are debited.
fn vat_factor(r: &V, m: &str, broth: u64) -> u64 {
    if r["bioVat"] != true || broth == 0 {
        return 1;
    }
    let cap = num(&catalog()["fleet"][m]["fluidCapacity"]).max(1);
    let f = (broth as f64 / cap as f64).min(1.);
    (1 + (4000. * f * (1. - f)).ceil().clamp(1., 1000.) as u64)
        .min(cap.saturating_sub(broth) / num(&r["n"]))
        .max(1)
}
fn batch_input(r: &V, db: &V, count: u64, factor: u64) -> V {
    let mut bill = scaled(&r["input"], count);
    if factor > 1 {
        for (id, n) in entries(&r["input"]) {
            if db["items"][id]["fluid"] == true {
                bill[id] = json!(num(n) * factor * count)
            }
        }
    }
    bill
}
fn fusion(b: &V) -> bool {
    num(&catalog()["fleet"][st(&b["type"])]["fusionTier"]) > 0
}
fn power_need(b: &V) -> f64 {
    let ignition = real(&b["ignition"]);
    if ignition > 0. {
        ignition.min(20. * real(&catalog()["fleet"][st(&b["type"])]["maxEut"]) * real(&b["units"]))
    } else {
        real(&b["rate"]) * real(&b["remaining"]).min(1.)
    }
}
fn cool(o: &mut V, w: &mut V) {
    if w["hot"].is_string() {
        w["hot"] = V::Null;
        w["hotUnits"] = json!(0)
    }
    if !fusion(&w["batch"]) {
        return;
    }
    if real(&w["batch"]["ignition"]) > 0. {
        w["batch"]["ignition"] = json!(
            num(&recipe(st(&w["key"]), st(&w["type"]))["startup"]) * num(&w["batch"]["units"])
        );
    } else {
        let b = w["batch"].take();
        for (id, q) in entries(&b["held"]) {
            add_to(&mut o["stock"], id, num(q))
        }
        w["status"] = json!("聚变失电，反应物已消耗，需重新点火");
    }
}
fn water_input(r: &V, n: u64, actual: &V) -> bool {
    let expected = scaled(&r["input"], n);
    if !actual.is_object()
        || entries(actual).any(|(id, q)| !q.is_u64() || num(q) > num(&expected[id]))
    {
        return false;
    }
    if r["purificationPH"] == true {
        let acid = num(&actual["hydrochloricAcid"]);
        if acid % 10 != 0 || acid / 10 + num(&actual["sodiumHydroxideDust"]) > 250 * n {
            return false;
        }
    }
    let valid = entries(&expected).all(|(id, q)| {
        num(&actual[id]) == num(q)
            || (id == "activatedCarbonFilterMesh" && real(&r["filterWear"]) > 0.)
            || (r["purificationPH"] == true
                && matches!(id.as_str(), "hydrochloricAcid" | "sodiumHydroxideDust"))
    });
    valid
}
fn scaled(v: &V, n: u64) -> V {
    let mut x = json!({});
    for (k, q) in entries(v) {
        if num(q) > 0 {
            x[k] = json!(num(q) * n)
        }
    }
    x
}
impl Game<'_> {
    pub(super) fn contract(&mut self, cmd: &str, args: &[&str]) -> Result<String> {
        self.home_industry()?;
        arity(args, 2, 3)?;
        let target = args[0];
        let a = args[1];
        if cmd == "contract-action" {
            let mut o = self.s["orbit"].take();
            let i = arr(&o["contracts"])
                .iter()
                .position(|r| r["id"] == target)
                .ok_or("未知合同")?;
            let mut c = list(&mut o["contracts"])?.remove(i);
            if matches!(a, "pause" | "cancel") {
                for w in list(&mut c["work"])? {
                    if a == "pause" || fusion(&w["batch"]) && real(&w["batch"]["ignition"]) == 0. {
                        cool(&mut o, w);
                    }
                    if a == "cancel" && num(&w["broth"]) > 0 {
                        add_to(&mut o["stock"], st(&w["goal"]), num(&w["broth"]))
                    }
                }
            }
            match a {
                "pause" | "resume" => {
                    c["paused"] = json!(a == "pause");
                    list(&mut o["contracts"])?.insert(i, c)
                }
                "first" => {
                    for w in list(&mut c["work"])? {
                        w["dispatchTurn"] = json!(0);
                    }
                    list(&mut o["contracts"])?.insert(0, c)
                }
                "refresh" if c["mode"] != "batch" => {
                    c["refresh"] = json!(true);
                    c["paused"] = json!(false);
                    c["status"] = json!("本批结束后重新计算");
                    list(&mut o["contracts"])?.insert(i, c)
                }
                "cancel" => {
                    for w in arr(&c["work"]) {
                        if w["batch"].is_object() {
                            pressure::refund(&mut o, &w["batch"]);
                            release(&mut o, &mut self.s["history"], &w["batch"], true)
                        }
                    }
                }
                _ => return Err("未知合同操作".into()),
            }
            add_to(&mut o, "revision", 1);
            self.s["orbit"] = o;
            return Ok(format!("{target} {a}"));
        }
        let n = a
            .parse::<u64>()
            .ok()
            .filter(|x| (1..=999_999_999_999).contains(x))
            .ok_or("数量无效")?;
        let spec = catalog();
        let mode = args.get(2).copied().unwrap_or("stock");
        let goals = match mode {
            "tower" if n == 1 => tower_goals(self.db, &self.s, target),
            "stock" if spec["sources"][target].is_object() => json!({(target):n}),
            "fleet" if n <= 999999 && spec["fleet"][target].is_object() => {
                scaled(&spec["fleet"][target]["input"], n)
            }
            "study" if spec["research"][target].is_object() => {
                let r = &spec["research"][target];
                let mut g = json!({"dataStick":1,(st(&r["id"])):1});
                if r["fluid"].is_string() {
                    g[st(&r["fluid"])] = r["amount"].clone()
                }
                if r["station"].is_string() && self.s["orbit"]["stationLink"] != true {
                    g[st(&spec["orbit"]["computation"]["link"])] = json!(1)
                }
                g
            }
            _ => return Err("不支持的工程目标".into()),
        };
        let work = plan(self.db, &self.s, &goals, "", &mut Dispatch::default())?;
        if work.is_empty() {
            return Err(format!("无需生产或没有可自动安排的路线 {goals}"));
        }
        let o = &mut self.s["orbit"];
        if arr(&o["contracts"]).len() >= 64
            || arr(&o["contracts"])
                .iter()
                .map(|c| arr(&c["work"]).len())
                .sum::<usize>()
                + work.len()
                > 18000
        {
            return Err("合同队列已满".into());
        }
        let id = format!("p{}", num(&o["serial"]));
        add_to(o, "serial", 1);
        add_to(o, "revision", 1);
        list(&mut o["contracts"])?.push(json!({"id":id,"target":target,"mode":mode,"n":n,"recipe":"","direct":false,"equip":false,"keep":false,"goals":goals,"work":work,"pass":1,"paused":false,"produced":0,"status":"等待调度"}));
        Ok(format!("{id} {target} {n}"))
    }
    fn allowed_work(&self, r: &V, m: &str) -> bool {
        let s = &self.s;
        let c = catalog();
        let f = &c["fleet"][m];
        let o = &s["orbit"];
        let dim = r["site"]
            .as_str()
            .or_else(|| r["drillingDimension"].as_str())
            .unwrap_or(if r["requiresLowGravity"] == true {
                "moon"
            } else {
                "overworld"
            });
        let unlocked = |k: &str| s["space"]["landed"][k] == true || self.unlocked(k);
        (unlocked(dim)
            || r["site"].is_string()
                && arr(&c["orbit"]["alternateSources"][st(&r["out"])])
                    .iter()
                    .any(|k| unlocked(st(k))))
            && (s["settings"]["strict"] != true || r["audited"] == true || r["site"].is_string())
            && (r["requiresLowGravity"] != true || self.db["dims"][dim]["lowGravity"] == true)
            && (r["crop"].is_null() || o["seeds"][st(&r["crop"])].is_object())
            && (r["research"].is_null() || o["research"][st(&r["id"])] == true)
            && (r["schematic"].is_null() || s["space"]["schematics"][st(&r["schematic"])] == true)
            && (f["requiresPlant"].is_null() || num(&o["fleet"][st(&f["requiresPlant"])]) > 0)
            && (r["requiresCleanRoom"] != true && r["cleanroom"] != true
                || o["cleanOnline"] == true && real(&o["clean"]) >= 10000.)
    }
    fn book_work(
        &mut self,
        w: &mut V,
        used: &mut V,
        grid: &Grid,
        share: u64,
        water: &mut u64,
        chambers: &mut pressure::Pool,
        cache: &mut Dispatch,
    ) -> Result<()> {
        let key = st(&w["key"]);
        let goal = st(&w["goal"]);
        let c = catalog();
        let o = &self.s["orbit"];
        let stock = &o["stock"];
        let oc = o["settings"]["overclock"] == true;
        let mut best = None;
        let mut score = (-1, 0.);
        let mut reason = String::from("等待机器或解锁");
        for &(m, r, ref fixed) in cache.machines(o, goal, key) {
            let mut free = num(&o["fleet"][m]).saturating_sub(num(&used[m]));
            if m == "industrialCompressor" {
                free = free.min(chambers.available());
            }
            if num(&r["waterTier"]) > 0 {
                free = free.min(*water / num(&r["eut"]).max(1));
            }
            if free == 0 || !self.allowed_work(r, m) {
                continue;
            }
            let mut count = num(&w["remaining"]).min(if num(&r["waterTier"]) > 0 {
                2048
            } else if r["siteDrop"].is_object() || r["chanceOutputs"].is_object() {
                16384
            } else {
                999999999999
            });
            for (k, q) in entries(&r["input"]) {
                if num(q) == 0 {
                    continue;
                }
                count = count.min(num(&stock[k]).saturating_sub(num(&fixed[k])) / num(q));
                if count == 0 {
                    reason = format!("缺 {k}");
                    break;
                }
            }
            if !c["fleet"][m]["catalystUses"].is_null() {
                for (k, q) in entries(&fixed) {
                    let limit = num(&c["wear"][k]);
                    if limit > 0 && num(q) > 0 {
                        count = count.min(
                            (num(&stock[k]).saturating_sub(num(&r["input"][k])) * limit)
                                .saturating_sub(num(&o["wear"][k]))
                                / num(q),
                        )
                    }
                }
            }
            if m == "autoFurnace" {
                count = count.min(
                    (num(&stock["coal"]) * 8 + num(&o["coalCredit"]))
                        / (1 + 8 * num(&r["input"]["coal"])),
                )
            }
            if num(&r["fertilizer"]) > 0 {
                count = count.min(
                    (num(&stock["forestry_fertilizer"]) * 750 + num(&o["fertilizerCredit"]))
                        / num(&r["fertilizer"]),
                )
            }
            if count == 0 {
                continue;
            }
            for (kind, wear) in entries(&r["toolCosts"]) {
                if num(wear) == 0 {
                    continue;
                }
                let choices = arr(&self.db["tools"][kind]);
                let available = if choices.is_empty() {
                    num(&self.s["tools"][kind])
                } else {
                    choices.iter().map(|id| num(&self.s["tools"][st(id)])).sum()
                };
                count = count.min(available / num(wear));
                if count == 0 {
                    reason = format!("工具耐久不足 {kind}");
                }
            }
            if count == 0 {
                continue;
            }
            let mut units = free.min(count).min(share);
            for (k, q) in entries(&fixed) {
                if num(q) == 0 {
                    continue;
                }
                units =
                    units.min(num(&stock[k]).saturating_sub(num(&r["input"][k]) * count) / num(q));
                if units == 0 {
                    reason = format!("缺催化物 {k}");
                    break;
                }
            }
            if units == 0 {
                continue;
            }
            let broth = num(&w["broth"]);
            let mut factor = vat_factor(r, m, broth);
            if r["bioVat"] == true {
                if broth < num(&c["fleet"][m]["fluidCapacity"]) / 2 {
                    count = 1
                }
                for (id, q) in entries(&r["input"]) {
                    if self.db["items"][id]["fluid"] == true {
                        factor = factor.min(num(&stock[id]) / num(q));
                    }
                }
                for (id, q) in entries(&r["input"]) {
                    if self.db["items"][id]["fluid"] == true {
                        count = count.min(num(&stock[id]) / (num(q) * factor));
                    }
                }
                count = count.min(num(&w["remaining"]).div_ceil(factor));
                units = units.min(count);
            }
            let (sec, eut, p) = speed(key, m, oc, count.div_ceil(units));
            if p == 0 || !sec.is_finite() || sec <= 0. {
                return Err(format!("缺少机器时间 {key} {m}"));
            }
            let runs = if num(&r["waterTier"]) > 0
                || num(&r["startup"]) > 0
                || r["bioVat"] == true
                || !c["fleet"][m]["catalystUses"].is_null()
            {
                1
            } else {
                (1. / sec).floor() as u64
            };
            let cycles = (count / (units * p)).min(runs).max(1);
            count = count.min(units * p * cycles);
            let total = cycles as f64 * sec;
            let rate = eut * 20. * count as f64 / (p * cycles) as f64;
            let rank = 2 * i32::from(rate == 0. || grid.reachable(o, tier(m)))
                + i32::from(
                    r["site"].is_string()
                        && c["orbit"]["extraction"][goal]["preferDry"] == true
                        && r["input"]["drillingFluid"].is_null(),
                );
            let value = (rank, count as f64 * net(r, goal) / total);
            if value > score {
                score = value;
                best = Some((m, r, units, count, total, rate, fixed, factor))
            }
        }
        let Some((m, r, units, count, total, rate, fixtures, factor)) = best else {
            w["status"] = json!(reason);
            return Ok(());
        };
        if !c["fleet"][m]["compressionTier"].is_null() && m != "industrialCompressor" {
            return Err(format!("暂不支持特殊工艺 {key} {m}"));
        }
        let mut input = batch_input(r, self.db, count, factor);
        let mut runs = count;
        let mut rejects = json!({});
        if num(&r["waterTier"]) > 0 {
            let rng = &mut self.rng;
            let chance = real(&r["purificationChance"]) * 100.;
            let filter = real(&r["filterWear"]);
            let ph = r["purificationPH"] == true;
            if filter > 0. {
                input
                    .as_object_mut()
                    .unwrap()
                    .remove("activatedCarbonFilterMesh");
            }
            if ph {
                for id in ["hydrochloricAcid", "sodiumHydroxideDust"] {
                    input.as_object_mut().unwrap().remove(id);
                }
            }
            for _ in 0..count {
                if filter > 0. && next_roll(rng) * 100. < filter {
                    add_to(&mut input, "activatedCarbonFilterMesh", 1)
                }
                if ph {
                    let steps =
                        (((next_roll(rng) * 2000.).floor() - 1000.) / 4. + 0.5).floor() as i64;
                    if steps > 0 {
                        add_to(&mut input, "hydrochloricAcid", 10 * steps as u64)
                    }
                    if steps < 0 {
                        add_to(&mut input, "sodiumHydroxideDust", (-steps) as u64)
                    }
                }
                if (next_roll(rng) * 10000.).floor() <= chance {
                    continue;
                }
                runs -= 1;
                if next_roll(rng) < 0.5 {
                    continue;
                }
                for id in arr(&r["purificationFailsTo"]) {
                    if next_roll(rng) >= 0.5 {
                        add_to(&mut rejects, st(id), num(&r["n"]));
                        break;
                    }
                }
            }
        }
        let mut held = scaled(&fixtures, units);
        let mut wear = o["wear"].clone();
        let mut empty = 0;
        let mut bill = input.clone();
        if !c["fleet"][m]["catalystUses"].is_null() {
            for (k, q) in entries(&fixtures) {
                let limit = num(&c["wear"][k]);
                if limit == 0 || self.db["items"][k]["device"] == true {
                    continue;
                }
                let total = num(&wear[k]) + num(q) * count;
                let spent = total / limit;
                wear[k] = json!(total % limit);
                if spent > 0 {
                    let loss = spent.min(num(&held[k]));
                    withdraw(&mut held, k, loss)?;
                    add_to(&mut bill, k, spent);
                    if limit == 50 && k != "millingBallAlumina" {
                        empty += spent
                    }
                }
            }
        }
        let fertilizer = count * num(&r["fertilizer"]);
        let credit = num(&o["fertilizerCredit"]);
        let extra = fertilizer.saturating_sub(credit).div_ceil(750);
        if extra > 0 {
            add_to(&mut bill, "forestry_fertilizer", extra)
        }
        for (k, q) in entries(&held) {
            add_to(&mut bill, k, num(q))
        }
        let mut coal = num(&o["coalCredit"]);
        if m == "autoFurnace" {
            let n = count.saturating_sub(coal).div_ceil(8);
            coal = coal + n * 8 - count;
            if n > 0 {
                add_to(&mut bill, "coal", n)
            }
        }
        if entries(&bill).any(|(k, q)| num(&stock[k]) < num(q)) {
            return Ok(());
        }
        self.s["orbit"]["wear"] = wear;
        if fertilizer > 0 {
            self.s["orbit"]["fertilizerCredit"] = json!(credit + extra * 750 - fertilizer)
        }
        for (k, q) in entries(&r["toolCosts"]) {
            self.wear(k, num(q) * count)?
        }
        for (k, q) in entries(&bill) {
            withdraw(&mut self.s["orbit"]["stock"], k, num(q))?
        }
        if m == "autoFurnace" {
            self.s["orbit"]["coalCredit"] = json!(coal)
        }
        let id = st(&r["out"]);
        let mut outputs = if r["outputs"].is_object() {
            scaled(&r["outputs"], runs)
        } else {
            json!({(id):num(&r["n"])*runs})
        };
        if num(&r["waterTier"]) > 0 {
            *water = water
                .checked_sub((rate / 20.).ceil() as u64)
                .ok_or("净水厂容量不足")?;
            if runs == 0 {
                outputs = json!({})
            }
            for (k, q) in entries(&rejects) {
                add_to(&mut outputs, k, num(q))
            }
            if let Some(q) = r["outputs"]["flocculationWasteLiquid"].as_u64() {
                outputs["flocculationWasteLiquid"] = json!(q * count)
            }
        }
        if factor > 1 {
            outputs[id] = json!(num(&outputs[id]) * factor)
        }
        if empty > 0 {
            add_to(&mut outputs, "emptyCatalyst", empty)
        }
        for row in arr(&r["rolls"]) {
            for _ in 0..runs {
                if self.random() * 10000. < real(&row["chance"]) {
                    add_to(&mut outputs, st(&row["id"]), num(&row["n"]))
                }
            }
        }
        if let Some(crop) = r["crop"].as_str() {
            let gain = 2 + num(&self.s["orbit"]["seeds"][crop]["ggr"][1]) / 6;
            outputs = agriculture::drops(&mut self.rng, crop, gain * count)
        } else if r["siteDrop"].is_object() {
            let drop = &r["siteDrop"];
            let mut total = 0;
            for _ in 0..count {
                let q = if id == "redstone" {
                    4 + (self.random() * 2.) as u64
                } else {
                    1
                };
                total += q
                    * (num(&drop["min"])
                        + (self.random() * (real(&drop["max"]) - real(&drop["min"]) + 1.)) as u64)
            }
            outputs[id] = json!(total)
        }
        w["type"] = json!(m);
        add_to(used, m, units);
        let hot = w["hot"] == m && num(&w["hotUnits"]) >= units;
        let ignition = if hot { 0 } else { num(&r["startup"]) * units };
        if num(&r["startup"]) > 0 {
            w["hot"] = V::Null;
            w["hotUnits"] = json!(0)
        }
        w["batch"] = json!({"type":m,"units":units,"count":count,"factor":factor,"rate":rate,"total":total,"remaining":total,"ignition":ignition,"input":input,"outputs":outputs,"held":held});
        if m == "industrialCompressor" {
            w["batch"]["hip"] = chambers.take(units)?
        }
        Ok(())
    }
    pub(super) fn industry_tick(&mut self, cache: &mut Dispatch) -> Result<()> {
        let o = &mut self.s["orbit"];
        if arr(&o["contracts"]).is_empty() && num(&o["fleet"]["cleanroom"]) == 0 {
            return Ok(());
        }
        let seconds = real(&o["elapsed"]) + 0.05;
        if seconds < 1. - 1e-8 {
            o["elapsed"] = json!(seconds);
            return Ok(());
        }
        o["elapsed"] = json!((seconds - 1.).max(0.));
        let mut grid = cache.grid.get_or_insert_with(|| Grid::new(o)).clone();
        let mut history = self.s["history"].take();
        let o = &mut self.s["orbit"];
        if num(&o["fleet"]["cleanroom"]) > 0 {
            let rate = 20. * (40000. / real(&o["clean"]).max(1000.)).ceil();
            let step = grid.take(o, &mut history, 1, rate)? / rate;
            o["clean"] = json!((real(&o["clean"]) + 100. * step / 6.75).min(10000.));
            o["cleanOnline"] = json!(step + 1e-7 >= 1.);
        }
        let mut contracts = std::mem::take(list(&mut o["contracts"])?);
        for c in &mut contracts {
            if c["paused"] == true || c["refresh"] == true || arr(&c["work"]).len() < 2 {
                continue;
            }
            if num(&c["recheck"]) >= 11 {
                c["recheck"] = json!(0);
                replenish(self.db, c, &self.s)
            } else {
                add_to(c, "recheck", 1)
            }
        }
        let mut used = json!({});
        let mut water = num(&self.s["orbit"]["fleet"]["purificationPlant"])
            * num(&catalog()["fleet"]["purificationPlant"]["maxEut"]);
        for c in &contracts {
            for w in arr(&c["work"]) {
                if w["batch"].is_object() {
                    if catalog()["fleet"][st(&w["type"])]["requiresPlant"] == "purificationPlant" {
                        water =
                            water.saturating_sub((real(&w["batch"]["rate"]) / 20.).ceil() as u64);
                    }
                    add_to(&mut used, st(&w["type"]), num(&w["batch"]["units"]))
                }
            }
        }
        let mut chambers = pressure::Pool::new(&self.s["orbit"], &used);
        let mut demand = [0.; 10];
        let mut sustain = [0.; 10];
        let mut charge = |b: &V| {
            let v = tier(st(&b["type"]));
            let amount = power_need(b);
            demand[v] += amount;
            if fusion(b) && real(&b["ignition"]) == 0. {
                sustain[v] += amount
            }
        };
        let mut pending = vec![];
        let mut claims = HashMap::<String, u64>::new();
        for (ci, c) in contracts.iter().enumerate() {
            if c["paused"] == true {
                continue;
            }
            let drain = c["refresh"] == true
                || entries(&c["goals"]).all(|(k, q)| num(&self.s["orbit"]["stock"][k]) >= num(q));
            for (wi, w) in arr(&c["work"]).iter().enumerate() {
                if num(&w["remaining"]) == 0 {
                    continue;
                }
                let b = &w["batch"];
                if b.is_object() {
                    charge(b)
                } else if !drain {
                    *claims.entry(st(&w["type"]).into()).or_default() += 1;
                    pending.push((num(&w["dispatchTurn"]), ci, wi));
                }
            }
        }
        pending.sort_unstable();
        for (_, ci, wi) in pending {
            let w = &mut contracts[ci]["work"][wi];
            let m = st(&w["type"]);
            let n = claims.get_mut(m).unwrap();
            let available = num(&self.s["orbit"]["fleet"][m]).saturating_sub(num(&used[m]));
            let share = if available == 0 {
                u64::MAX
            } else {
                available.div_ceil(*n)
            };
            *n -= 1;
            self.book_work(w, &mut used, &grid, share, &mut water, &mut chambers, cache)?;
            let b = &w["batch"];
            if b.is_object() {
                charge(b);
                add_to(&mut self.s["orbit"], "dispatchTurn", 1);
                w["dispatchTurn"] = self.s["orbit"]["dispatchTurn"].clone();
            }
        }
        chambers.cool();
        let mut share = [1.; 10];
        for (i, amount) in demand.iter().enumerate() {
            if *amount > 0. {
                let paid = grid.take(&mut self.s["orbit"], &mut history, i, *amount)?;
                let ordinary = amount - sustain[i];
                share[i] = if ordinary > 1e-8 {
                    ((paid - sustain[i]) / ordinary).clamp(0., 1.)
                } else {
                    0.
                };
                sustain[i] = sustain[i].min(paid);
            }
        }
        for mut c in contracts {
            if c["paused"] == true {
                for w in list(&mut c["work"])? {
                    if w["batch"]["hip"].is_array() {
                        pressure::update(&mut w["batch"]["hip"], false)
                    }
                }
            } else {
                let mut pending = false;
                let mut active = false;
                let mut outage = false;
                for w in list(&mut c["work"])? {
                    let b = &mut w["batch"];
                    if !b.is_object() {
                        if w["hot"].is_string() {
                            w["hot"] = V::Null;
                            w["hotUnits"] = json!(0)
                        }
                        pending |= num(&w["remaining"]) > 0;
                        continue;
                    }
                    let dt = if real(&b["rate"]) > 0. {
                        share[tier(st(&b["type"]))]
                    } else {
                        1.
                    };
                    if b["hip"].is_array() {
                        pressure::update(&mut b["hip"], dt > 0.)
                    }
                    let t = real(&b["remaining"]);
                    let next = if real(&b["ignition"]) > 0. {
                        let left = (real(&b["ignition"]) - dt * power_need(b)).max(0.);
                        b["ignition"] = json!(if left < 1e-7 { 0. } else { left });
                        if left >= 1e-7 {
                            active = true;
                            pending = true;
                            w["status"] = json!("聚变点火中");
                            continue;
                        }
                        t - 0.05
                    } else if fusion(b) {
                        let need = power_need(b);
                        let reserve = &mut sustain[tier(st(&b["type"]))];
                        if *reserve + 1e-7 < need {
                            *reserve = 0.;
                            outage = true;
                            continue;
                        }
                        *reserve -= need;
                        t - t.min(1.)
                    } else {
                        t - t.min(1.) * dt
                    };
                    active = true;
                    if next <= 1e-8 {
                        let mut batch = b.take();
                        chambers.release(&batch);
                        let remaining = num(&w["remaining"])
                            .saturating_sub(num(&batch["count"]) * num(&batch["factor"]));
                        let m = st(&batch["type"]);
                        if fusion(&batch) && remaining > 0 {
                            w["hot"] = json!(m);
                            w["hotUnits"] = batch["units"].clone()
                        }
                        if recipe(st(&w["key"]), m)["bioVat"] == true {
                            let goal = st(&w["goal"]).to_owned();
                            let prev = num(&w["broth"]);
                            let sum = prev + num(&batch["outputs"][&goal]);
                            let next = if remaining == 0 {
                                0
                            } else {
                                sum.min(num(&catalog()["fleet"][m]["fluidCapacity"]) / 2)
                            };
                            w["broth"] = json!(next);
                            batch["outputs"][&goal] = json!(sum - next);
                            history[&goal] = json!(num(&history[&goal])
                                .saturating_add(next)
                                .saturating_sub(prev));
                        }
                        release(&mut self.s["orbit"], &mut history, &batch, false);
                        w["remaining"] = json!(remaining);
                        pending |= remaining > 0;
                        w["status"] = json!("完成批次")
                    } else {
                        b["remaining"] = json!(next);
                        w["status"] = json!(if dt > 0. { "生产中" } else { "等待供电" });
                        pending = true
                    }
                }
                if outage {
                    c["paused"] = json!(true);
                    c["status"] = json!("聚变失电，反应物已消耗。恢复后需重新点火");
                    for w in list(&mut c["work"])? {
                        cool(&mut self.s["orbit"], w)
                    }
                    list(&mut self.s["orbit"]["contracts"])?.push(c);
                    continue;
                }
                let ready =
                    entries(&c["goals"]).all(|(k, q)| num(&self.s["orbit"]["stock"][k]) >= num(q));
                let drained = arr(&c["work"]).iter().all(|w| !w["batch"].is_object());
                if drained && (ready || !pending || c["refresh"] == true) {
                    for w in list(&mut c["work"])? {
                        if num(&w["broth"]) > 0 {
                            add_to(
                                &mut self.s["orbit"]["stock"],
                                st(&w["goal"]),
                                num(&w["broth"]),
                            );
                            w["broth"] = json!(0);
                        }
                    }
                    c["refresh"] = json!(false);
                    pending = false;
                }
                if ready && drained {
                    continue;
                }
                if !pending || !active && num(&c["stalled"]) >= 7 {
                    let next = plan(self.db, &self.s, &c["goals"], st(&c["id"]), cache)?;
                    if !pending
                        || next.iter().any(|task| {
                            !arr(&c["work"])
                                .iter()
                                .any(|old| old["key"] == task["key"] && num(&old["remaining"]) > 0)
                        })
                    {
                        c["work"] = V::Array(next);
                        add_to(&mut c, "pass", 1);
                    }
                    c["stalled"] = json!(0)
                } else if !active {
                    add_to(&mut c, "stalled", 1)
                } else {
                    c["stalled"] = json!(0)
                }
            }
            list(&mut self.s["orbit"]["contracts"])?.push(c)
        }
        chambers.finish(&mut self.s["orbit"]);
        self.s["history"] = history;
        Ok(())
    }
}
pub(super) fn validate(s: &V, db: &V) -> Result<()> {
    let o = &s["orbit"];
    if arr(&o["contracts"]).is_empty() {
        return Ok(());
    }
    if s["space"]["moonLanded"] != true {
        return Err("未解锁工程区".into());
    }
    let mut used = json!({});
    for c in arr(&o["contracts"]) {
        for w in arr(&c["work"]) {
            let k = st(&w["key"]);
            let m = st(&w["type"]);
            let goal = st(&w["goal"]);
            if !id_in(&catalog()["sources"][goal][k], m) || num(&w["remaining"]) > num(&w["total"])
            {
                return Err("无效工程工艺".into());
            }
            let b = &w["batch"];
            if b.is_null() {
                continue;
            }
            let n = num(&b["count"]);
            let u = num(&b["units"]);
            let r = recipe(k, m);
            add_to(&mut used, m, u);
            if u == 0
                || n < u
                || n > num(&w["remaining"])
                || num(&used[m]) > num(&o["fleet"][m])
                || b["type"] != m
                || m == "industrialCompressor"
                    && arr(&b["hip"]).iter().map(|x| num(&x["n"])).sum::<u64>() != u
                || !(1..=vat_factor(r, m, num(&w["broth"]))).contains(&num(&b["factor"]))
                || !real(&b["ignition"]).is_finite()
                || real(&b["ignition"]) < 0.
                || real(&b["ignition"]) > real(&r["startup"]) * u as f64
                || if num(&r["waterTier"]) > 0 {
                    !water_input(r, n, &b["input"])
                } else {
                    b["input"] != batch_input(r, db, n, num(&b["factor"]))
                }
                || !b["held"].is_object()
                || entries(&b["held"])
                    .any(|(id, q)| !q.is_u64() || num(q) > num(&fixed(r, m)[id]) * u)
                || entries(&fixed(r, m)).any(|(id, q)| {
                    let limit = num(&catalog()["wear"][id]);
                    let spent = if limit > 0 && !catalog()["fleet"][m]["catalystUses"].is_null() {
                        (num(q) * n).div_ceil(limit)
                    } else {
                        0
                    };
                    num(&b["held"][id]) < (num(q) * u).saturating_sub(spent)
                })
                || !b["outputs"].is_object()
                || !b["waves"].is_null()
                || real(&b["remaining"]) > real(&b["total"])
            {
                return Err("无效或不支持的加工凭据".into());
            }
            let valid = [false, true].into_iter().any(|oc| {
                let (sec, eut, p) = speed(k, m, oc, n.div_ceil(u));
                if p == 0 {
                    return false;
                }
                let cycles = n.div_ceil(u * p);
                let total = sec * cycles as f64;
                (cycles == 1 || total <= 1.0000001 && n == u * p * cycles)
                    && (total - real(&b["total"])).abs() < 1e-7
                    && (eut * 20. * n as f64 / (p * cycles) as f64 - real(&b["rate"])).abs() < 1e-6
            });
            if !valid {
                return Err("工程时间或功率不符".into());
            }
            let id = st(&r["out"]);
            if let Some(crop) = r["crop"].as_str() {
                let gain = 2 + num(&o["seeds"][crop]["ggr"][1]) / 6;
                let def = &catalog()["crops"][crop];
                if !o["seeds"][crop].is_object()
                    || entries(&b["outputs"]).any(|(id, q)| {
                        !q.is_u64() || def["out"] != id.as_str() && !id_in(&def["specials"], id)
                    })
                    || entries(&b["outputs"]).map(|(_, n)| num(n)).sum::<u64>() != gain * n
                {
                    return Err("农场票据不符".into());
                }
                continue;
            }
            let mut base = if r["outputs"].is_object() {
                scaled(&r["outputs"], n)
            } else {
                json!({(id):num(&r["n"])*n})
            };
            if r["bioVat"] == true {
                base[id] = json!(num(&base[id]) * num(&b["factor"]))
            }
            let mut max = base.clone();
            if num(&r["waterTier"]) > 0 {
                base.as_object_mut()
                    .unwrap()
                    .retain(|k, _| k == "flocculationWasteLiquid");
                let mut total = 0;
                for item in std::iter::once(id).chain(arr(&r["purificationFailsTo"]).iter().map(st))
                {
                    max[item] = json!(num(&r["n"]) * n);
                    let q = num(&b["outputs"][item]);
                    if q % num(&r["n"]) != 0 {
                        return Err("净水凭据数量错误".into());
                    }
                    total += q
                }
                if total > num(&r["n"]) * n {
                    return Err("净水产率错误".into());
                }
            }
            if !catalog()["fleet"][m]["catalystUses"].is_null() {
                for (id, q) in entries(&r["catalysts"]) {
                    if num(&catalog()["wear"][id]) == 50 && id != "millingBallAlumina" {
                        add_to(&mut max, "emptyCatalyst", (num(q) * n).div_ceil(50))
                    }
                }
            }
            if r["siteDrop"].is_object() {
                base[id] =
                    json!(num(&r["siteDrop"]["min"]) * n * if id == "redstone" { 4 } else { 1 });
                max[id] =
                    json!(num(&r["siteDrop"]["max"]) * n * if id == "redstone" { 5 } else { 1 })
            }
            for row in arr(&r["rolls"]) {
                add_to(&mut max, st(&row["id"]), num(&row["n"]) * n)
            }
            if entries(&b["outputs"]).any(|(id, v)| !v.is_u64() || num(v) > num(&max[id]))
                || entries(&base).any(|(id, v)| num(v) > num(&b["outputs"][id]))
            {
                return Err("工程产物不符".into());
            }
        }
    }
    Ok(())
}
