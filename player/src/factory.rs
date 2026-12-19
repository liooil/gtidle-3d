//! 20 Hz factory orders. No strings or JS callbacks in the hot path.
mod recipes;
use crate::boiler::Boiler;
use crate::power::{Grid, PowerSpec};
use crate::stock::{Stack, Stock, StockSpec};
use recipes::{Book, Recipe, Roll};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::Arc;

#[derive(Deserialize)]
pub struct Plan {
    #[serde(default)]
    books: Vec<Vec<Recipe>>,
    #[serde(default)]
    rng: u32,
    fuels: Vec<Stack>,
    turn: usize,
    stock: StockSpec,
    power: PowerSpec,
    items: usize,
    machines: Vec<Machine>,
    tanks: Vec<u64>,
    pipes: Vec<Pipe>,
    belts: Vec<Belt>,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Machine {
    // An auto book may also take over when a finite manual order finishes.
    book: Option<usize>,
    selected: Option<usize>,
    #[serde(default)]
    rolls: Vec<Roll>,
    // If chance products exist, stash the entire paid solid payout, not just the bonus.
    payout: Option<Vec<Stack>>,
    boiler: Option<Boiler>,
    furnace: Option<Furnace>,
    steam: Option<Steam>,
    to_store: Option<usize>,
    device: usize,
    dim: usize,
    shared: bool,
    inputs: Vec<Stack>,
    catalysts: Vec<Stack>,
    outputs: Vec<Stack>,
    fluids_in: Vec<Stack>,
    fluids_out: Vec<Stack>,
    input_slots: u64,
    output_slots: u64,
    fluid_slots: usize,
    fluid_limit: u64,
    duration: f64, // pulses per batch, including overclock
    eut: f64,
    remaining: Option<u64>, // None = infinite order
    input: Vec<Stack>,
    output: Vec<Stack>,
    buffer: Vec<Stack>,
    paid: Option<f64>, // remaining pulses; Some(0) = waiting to deliver
    #[serde(default)]
    completed: u64,
    #[serde(default)]
    status: Status,
}

#[derive(Clone, Copy, Default, Debug, Serialize, Deserialize)]
enum Status {
    NoSteam,
    NoFuel,
    Heating,
    Boiling,
    Dry,
    #[default]
    Idle,
    NoPower,
    NoInput,
    Working,
    Full,
    Done,
}

#[derive(Clone, Deserialize, Serialize)]
struct Pipe {
    turbine: Option<usize>,
    #[serde(default)]
    capacity: u64,
    tank: Option<usize>,
    source: Option<usize>,
    dest: Option<usize>,
    fluid: usize,
    rate: u64,   // mB per second
    credit: u64, // twentieths of an mB
}

#[derive(Clone, Deserialize, Serialize)]
struct Belt {
    source: Option<usize>,
    chest: Option<usize>,
    machine: Option<usize>,
    store: Option<usize>,
    interval: u64,
    credit: u64,
    quota: u64,
}

#[derive(Clone, Deserialize, Serialize)]
struct Furnace {
    cost: u64,
    reserve: u64,
}
#[derive(Clone, Deserialize, Serialize)]
struct Steam {
    id: usize,
    rate: f64,
    fraction: f64,
}

#[derive(Default, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Counters {
    #[serde(skip)]
    rng: u32,
    #[serde(skip)]
    roll_count: u64,
    #[serde(skip)]
    auto_batches: u64,
    used_eu: f64,
    boiled_mb: u64,
    water_used_mb: u64,
    steam_used_mb: u64,
    turbine_feed_mb: u64,
    furnace_ticks: u64,
    boiler_batches: u64,
}

fn amount(v: &[Stack], id: usize) -> u64 {
    v.iter().find(|s| s.0 == id).map_or(0, |s| s.1)
}
fn put(v: &mut Vec<Stack>, id: usize, n: u64) {
    if n == 0 {
        return;
    }
    if let Some(s) = v.iter_mut().find(|s| s.0 == id) {
        s.1 += n
    } else {
        v.push((id, n))
    }
}
fn slots(v: &[Stack]) -> u64 {
    v.iter().map(|s| s.1.div_ceil(64)).sum()
}
fn room(v: &[Stack], id: usize, limit: u64) -> u64 {
    let n = amount(v, id);
    limit.saturating_sub(slots(v)) * 64 + n.div_ceil(64) * 64 - n
}

impl Machine {
    fn prepare_auto(&mut self, book: &Book) -> bool {
        let Some(index) = book.choose(self) else {
            self.status = Status::NoInput;
            return false;
        };
        if self.selected != Some(index) {
            let r = &book.rows[index];
            self.inputs.clone_from(&r.inputs);
            self.catalysts.clone_from(&r.catalysts);
            self.outputs.clone_from(&r.outputs);
            self.rolls.clone_from(&r.rolls);
            self.duration = r.duration;
            self.eut = r.eut;
            self.selected = Some(index);
        }
        self.shared = false;
        self.remaining = Some(1);
        true
    }

    fn roll_batch(&mut self, totals: &mut Counters) {
        if self.rolls.is_empty() {
            return;
        }
        let mut payout = self.outputs.clone();
        for q in &self.rolls {
            totals.roll_count += 1;
            if q.wins(&mut totals.rng) {
                put(&mut payout, q.item, q.quantity);
            }
        }
        self.payout = Some(payout);
    }

    fn fluid_room(&self, id: usize) -> u64 {
        let have = amount(&self.buffer, id);
        if have == 0 && self.buffer.iter().filter(|s| s.1 > 0).count() >= self.fluid_slots {
            return 0;
        }
        self.fluid_limit.saturating_sub(have)
    }

    fn deliver(&mut self, produced: &mut [u64], stock: &mut Stock) {
        if let Some(store) = self.to_store {
            let (id, n) = self.outputs[0];
            if !stock.deliver_one(store, id, n) {
                self.status = Status::Full;
                return;
            }
            produced[id] += n;
        } else {
            // Capacity of the entire batch is checked before writing any one output.
            let outputs = self.payout.as_ref().unwrap_or(&self.outputs);
            let mut used = slots(&self.output);
            for &(id, n) in outputs {
                let old = amount(&self.output, id);
                used += (old + n).div_ceil(64) - old.div_ceil(64);
            }
            let mut occupied = self.buffer.iter().filter(|s| s.1 > 0).count();
            for &(id, n) in &self.fluids_out {
                let old = amount(&self.buffer, id);
                occupied += usize::from(old == 0);
                if old + n > self.fluid_limit {
                    self.status = Status::Full;
                    return;
                }
            }
            if used > self.output_slots || occupied > self.fluid_slots {
                self.status = Status::Full;
                return;
            }
            for &(id, n) in outputs {
                put(&mut self.output, id, n);
                produced[id] += n;
            }
            for &(id, n) in &self.fluids_out {
                put(&mut self.buffer, id, n);
                produced[id] += n;
            }
        }
        self.payout = None;
        self.paid = None;
        self.completed += 1;
        if let Some(n) = &mut self.remaining {
            *n -= 1;
        }
        self.status = if self.remaining == Some(0) {
            Status::Done
        } else {
            Status::Idle
        };
    }

    fn heat(&mut self, fuels: &[Stack], totals: &mut Counters) {
        let b = self.boiler.as_mut().unwrap();
        let mut water = amount(&self.buffer, b.water);
        let mut steam = amount(&self.buffer, b.steam);
        let before = water;
        let credit = b.steam_credit;
        let emitted = b.pulse(
            &mut self.input,
            fuels,
            &mut water,
            &mut steam,
            self.fluid_limit,
            &mut self.remaining,
        );
        totals.water_used_mb += before - water;
        totals.boiled_mb += emitted;
        let batches = (credit + emitted) / 1000;
        self.completed += batches;
        totals.boiler_batches += batches;
        self.buffer.iter_mut().find(|s| s.0 == b.water).unwrap().1 = water;
        self.buffer.iter_mut().find(|s| s.0 == b.steam).unwrap().1 = steam;
        self.status = if self.remaining == Some(0) {
            Status::Done
        } else if b.dry_hot(water) {
            Status::Dry
        } else if emitted > 0 {
            Status::Boiling
        } else if steam >= self.fluid_limit {
            Status::Full
        } else if b.reserve > 0. {
            Status::Heating
        } else {
            Status::NoFuel
        };
    }

    fn pulse(
        &mut self,
        stock: &mut Stock,
        grid: &mut Grid,
        produced: &mut [u64],
        totals: &mut Counters,
        fuels: &[Stack],
    ) {
        if self.boiler.is_some() {
            self.heat(fuels, totals);
            return;
        }
        if self.remaining == Some(0) {
            return;
        }
        let wanted = self.paid.unwrap_or(self.duration).min(1.);
        let mut steam_payment = None;
        if let Some(s) = &self.steam {
            let due = s.rate * wanted + s.fraction;
            let whole = (due + 1e-9).floor() as u64;
            if amount(&self.buffer, s.id) < whole {
                self.status = Status::NoSteam;
                return;
            }
            steam_payment = Some((whole, (due - whole as f64).max(0.)));
        }
        if self.paid.is_none() {
            if self.eut > 0. && grid.energy(self.device) <= 1e-9 {
                self.status = Status::NoPower;
                return;
            }
            if self
                .fluids_in
                .iter()
                .any(|&(id, n)| amount(&self.buffer, id) < n)
            {
                self.status = Status::NoInput;
                return;
            }
            if let Some(f) = &self.furnace {
                // Furnace has only local fuel. Plan before touching any input.
                let mut missing = f.cost.saturating_sub(f.reserve);
                for &(id, value) in fuels {
                    let spare = amount(&self.input, id).saturating_sub(amount(&self.inputs, id));
                    missing = missing.saturating_sub(spare.saturating_mul(value));
                }
                if missing > 0 {
                    self.status = Status::NoFuel;
                    return;
                }
            }
            if !stock.take(
                self.dim,
                &mut self.input,
                self.shared,
                &self.inputs,
                &self.catalysts,
            ) {
                self.status = Status::NoInput;
                return;
            }
            if let Some(f) = &mut self.furnace {
                for &(id, value) in fuels {
                    if f.reserve >= f.cost {
                        break;
                    }
                    if let Some(row) = self.input.iter_mut().find(|s| s.0 == id) {
                        let n = row.1.min((f.cost - f.reserve).div_ceil(value));
                        row.1 -= n;
                        f.reserve += n * value;
                    }
                }
                f.reserve -= f.cost;
                totals.furnace_ticks += f.cost;
            }
            for &(id, n) in &self.fluids_in {
                self.buffer.iter_mut().find(|s| s.0 == id).unwrap().1 -= n;
            }
            self.paid = Some(self.duration);
            self.roll_batch(totals);
        }
        let left = self.paid.as_mut().unwrap();
        if *left > 0. {
            if let (Some(s), Some((n, fraction))) = (&mut self.steam, steam_payment) {
                if n > 0 {
                    self.buffer.iter_mut().find(|row| row.0 == s.id).unwrap().1 -= n;
                }
                s.fraction = fraction;
                totals.steam_used_mb += n;
            }
            let spend = if self.eut > 0. {
                grid.draw(self.device, wanted * self.eut)
            } else {
                0.
            };
            totals.used_eu += spend;
            let work = if self.eut > 0. {
                spend / self.eut
            } else {
                wanted
            };
            *left = (*left - work).max(0.);
            if *left > 1e-8 {
                self.status = if work > 0. {
                    Status::Working
                } else {
                    Status::NoPower
                };
                return;
            }
            *left = 0.;
        }
        self.deliver(produced, stock);
    }
}

#[derive(Clone)]
pub struct Factory {
    books: Arc<[Book]>,
    grid: Grid,
    stock: Stock,
    machines: Vec<Machine>,
    pipes: Vec<Pipe>,
    outlets: Vec<Vec<usize>>,
    tanks: Vec<u64>,
    belts: Vec<Belt>,
    totals: Counters,
    fuels: Vec<Stack>,
    turn: usize,
    produced: Vec<u64>,
    moved_items: u64,
    moved_mb: u64,
}

impl Factory {
    pub fn new(p: Plan) -> Result<Self, String> {
        if p.items > 65536 {
            return Err("item table too large".into());
        }
        let count = p.machines.len();
        let books: Arc<[Book]> = p
            .books
            .into_iter()
            .map(|rows| Book::new(rows, p.items))
            .collect::<Result<Vec<_>, _>>()?
            .into();
        let turn = p.turn;
        let grid = Grid::new(p.power)?;
        let mut seen = vec![false; grid.len()];
        for m in &p.machines {
            if m.device >= seen.len() || seen[m.device] {
                return Err("invalid or duplicate machine".into());
            }
            seen[m.device] = true;
            if m.book.is_some_and(|i| {
                i >= books.len()
                    || m.boiler.is_some()
                    || m.furnace.is_some()
                    || m.steam.is_some()
                    || m.to_store.is_some()
                    || !m.fluids_in.is_empty()
                    || !m.fluids_out.is_empty()
            }) || m
                .selected
                .is_some_and(|i| m.book.is_none_or(|b| i >= books[b].rows.len()))
                || m.rolls.iter().any(|r| !r.valid(p.items))
                || (!m.rolls.is_empty() && m.to_store.is_some())
                || m.payout.is_some() != (m.paid.is_some() && !m.rolls.is_empty())
            {
                return Err("invalid automatic or chance batch".into());
            }
            if m.boiler.as_ref().is_some_and(|b| {
                !b.valid(p.items)
                    || ![b.water, b.steam]
                        .iter()
                        .all(|id| m.buffer.iter().any(|s| s.0 == *id))
            }) || m.steam.as_ref().is_some_and(|s| {
                s.id >= p.items || s.rate <= 0. || !(0.0..1.0).contains(&s.fraction)
            }) || (m.to_store.is_some() && (m.outputs.len() != 1 || !m.fluids_out.is_empty()))
            {
                return Err("invalid heat or delivery spec".into());
            }
            if m.duration < 1.
                || m.eut < 0.
                || m.paid
                    .is_some_and(|n| n < 0. || n > m.duration + 1e-6 || m.remaining == Some(0))
            {
                return Err("invalid batch".into());
            }
            for list in [
                &m.inputs,
                &m.catalysts,
                &m.outputs,
                &m.fluids_in,
                &m.fluids_out,
                &m.input,
                &m.output,
                &m.buffer,
                m.payout.as_ref().unwrap_or(&m.outputs),
            ] {
                if list.iter().enumerate().any(|(i, (id, n))| {
                    *id >= p.items || *n > 1_000_000_000_000 || list[..i].iter().any(|s| s.0 == *id)
                }) {
                    return Err("invalid stack".into());
                }
            }
        }
        if p.fuels.iter().any(|&(id, n)| id >= p.items || n == 0) {
            return Err("invalid fuel".into());
        }
        for e in &p.pipes {
            if e.dest.is_some_and(|i| i >= count)
                || e.turbine.is_some_and(|i| i >= grid.len())
                || e.dest.is_some() == e.turbine.is_some()
                || e.fluid >= p.items
                || e.tank.is_some() == e.source.is_some()
                || e.tank.is_some_and(|i| i >= p.tanks.len())
                || e.source.is_some_and(|i| i >= count || Some(i) == e.dest)
                || e.credit >= 20
                || e.rate > 1_000_000_000
            {
                return Err("invalid pipe".into());
            }
        }
        for e in &p.belts {
            if e.source.is_some_and(|i| i >= count)
                || e.chest.is_some() == e.source.is_some()
                || (e.chest.is_some() && e.machine.is_none())
                || e.store.is_some() == e.machine.is_some()
                || e.machine.is_some_and(|i| i >= count || Some(i) == e.source)
                || e.interval == 0
                || e.credit > e.interval
            {
                return Err("invalid belt".into());
            }
        }
        // Pre-group by physical source and fluid. Other pipes must not bias the split.
        let mut groups = std::collections::BTreeMap::new();
        for (i, e) in p.pipes.iter().enumerate() {
            groups
                .entry((e.tank, e.source, e.fluid))
                .or_insert_with(Vec::new)
                .push(i);
        }
        let mut outlets: Vec<Vec<usize>> = groups.into_values().collect();
        outlets.sort_unstable_by_key(|group| group[0]);
        Ok(Self {
            books,
            outlets,
            grid,
            stock: Stock::new(p.stock)?,
            machines: p.machines,
            pipes: p.pipes,
            tanks: p.tanks,
            belts: p.belts,
            totals: Counters {
                rng: p.rng,
                ..Counters::default()
            },
            fuels: p.fuels,
            turn,
            produced: vec![0; p.items],
            moved_items: 0,
            moved_mb: 0,
        })
    }

    fn transport(&mut self) {
        for group in &self.outlets {
            let first = self.turn % group.len();
            for &index in group[first..].iter().chain(&group[..first]) {
                let e = &mut self.pipes[index];
                e.credit += e.rate;
                let mut limit = e.credit / 20;
                e.credit %= 20;
                if let Some(i) = e.dest {
                    let m = &self.machines[i];
                    if let Some(b) = &m.boiler {
                        if b.dry_hot(amount(&m.buffer, b.water)) {
                            continue;
                        }
                    }
                    limit = limit.min(m.fluid_room(e.fluid));
                }
                if limit == 0 {
                    continue;
                }
                let src = if let Some(t) = e.tank {
                    &mut self.tanks[t]
                } else {
                    let Some(s) = self.machines[e.source.unwrap()]
                        .buffer
                        .iter_mut()
                        .find(|s| s.0 == e.fluid)
                    else {
                        continue;
                    };
                    &mut s.1
                };
                let mut n = limit.min(*src);
                if let Some(device) = e.turbine {
                    n = self.grid.feed_steam(device, n, e.capacity);
                    self.totals.turbine_feed_mb += n;
                }
                *src -= n;
                if let Some(i) = e.dest {
                    put(&mut self.machines[i].buffer, e.fluid, n);
                }
                self.moved_mb += n;
            }
        }
        self.turn = self.turn.wrapping_add(1);
        for e in &mut self.belts {
            e.credit += 1;
            if e.credit < e.interval {
                continue;
            }
            e.credit -= e.interval;
            let mut left = e.quota;
            if let Some(store) = e.chest {
                let dest = &mut self.machines[e.machine.unwrap()];
                for &(item, _) in dest.inputs.iter().chain(&dest.catalysts).chain(&self.fuels) {
                    if left == 0 {
                        break;
                    }
                    let n = self.stock.withdraw(
                        store,
                        item,
                        left.min(room(&dest.input, item, dest.input_slots)),
                    );
                    put(&mut dest.input, item, n);
                    self.moved_items += n;
                    left -= n;
                }
                continue;
            }
            let src = e.source.unwrap();
            for k in 0..self.machines[src].output.len() {
                let (item, n) = self.machines[src].output[k];
                if n == 0 {
                    continue;
                }
                let n = left.min(n);
                let accepted = if let Some(i) = e.machine {
                    let dest = &mut self.machines[i];
                    let fuel = (dest.furnace.is_some() || dest.boiler.is_some())
                        && self.fuels.iter().any(|s| s.0 == item);
                    let auto_input = dest.book.is_some_and(|b| {
                        (dest.selected.is_some() || dest.remaining == Some(0))
                            && self.books[b].accepts.binary_search(&item).is_ok()
                    });
                    if !fuel
                        && !auto_input
                        && !dest
                            .inputs
                            .iter()
                            .chain(&dest.catalysts)
                            .any(|s| s.0 == item)
                    {
                        continue;
                    }
                    let accepted = n.min(room(&dest.input, item, dest.input_slots));
                    put(&mut dest.input, item, accepted);
                    accepted
                } else {
                    self.stock.deposit(e.store.unwrap(), item, n)
                };
                self.machines[src].output[k].1 -= accepted;
                self.moved_items += accepted;
                left -= accepted;
                if left == 0 {
                    break;
                }
            }
        }
    }

    fn completed(&self) -> u64 {
        self.machines.iter().map(|m| m.completed).sum()
    }
    pub fn advance(&mut self, ticks: u32) -> u64 {
        let before = self.completed();
        for _ in 0..ticks {
            self.transport();
            for m in &mut self.machines {
                if let Some(book) = m.book {
                    if m.remaining == Some(0) {
                        m.prepare_auto(&self.books[book]);
                    }
                }
                let eut = if m.remaining == Some(0) { 0.0 } else { m.eut };
                self.grid.set_demand(m.device, eut);
            }
            self.grid.pulse();
            for m in &mut self.machines {
                let before = m.completed;
                m.pulse(
                    &mut self.stock,
                    &mut self.grid,
                    &mut self.produced,
                    &mut self.totals,
                    &self.fuels,
                );
                if m.selected.is_some() {
                    self.totals.auto_batches += m.completed - before;
                }
            }
        }
        self.completed() - before
    }
    pub fn summary(&self) -> Value {
        let mut counts = std::collections::BTreeMap::new();
        for m in &self.machines {
            *counts.entry(format!("{:?}", m.status)).or_insert(0) += 1;
        }
        json!({"completed":self.completed(),"autoBatches":self.totals.auto_batches,"rollCount":self.totals.roll_count,"usedEU":self.totals.used_eu,"thermal":self.totals,"generatedEU":self.grid.generated(),
           "lostEU":self.grid.lost(),"itemsMoved":self.moved_items,"fluidMovedMB":self.moved_mb,"statuses":counts,
           "produced":self.produced.iter().enumerate().filter(|(_,n)|**n!=0).collect::<Vec<_>>()})
    }
    // Unlike a player-facing snapshot, this contains everything necessary to
    // rebuild lookup tables. Never serialize transient BFS paths or indexes.
    pub fn checkpoint(&self) -> impl Serialize + '_ {
        // Serialize borrowed tables directly; a JSON tree per machine and wire is costly.
        #[derive(Serialize)]
        struct PlanView<'a> {
            books: Vec<&'a [Recipe]>,
            items: usize,
            rng: u32,
            fuels: &'a [Stack],
            turn: usize,
            machines: &'a [Machine],
            power: &'a PowerSpec,
            stock: Value,
            pipes: &'a [Pipe],
            tanks: &'a [u64],
            belts: &'a [Belt],
        }
        #[derive(Serialize)]
        #[serde(rename_all = "camelCase")]
        struct SavedView<'a> {
            plan: PlanView<'a>,
            totals: &'a Counters,
            rolls: u64,
            automatic: u64,
            produced: &'a [u64],
            moved_items: u64,
            moved_mb: u64,
        }
        SavedView {
            plan: PlanView {
                books: self.books.iter().map(|b| b.rows.as_slice()).collect(),
                items: self.produced.len(),
                rng: self.totals.rng,
                fuels: &self.fuels,
                turn: self.turn,
                machines: &self.machines,
                power: self.grid.spec(),
                stock: self.stock.checkpoint(),
                pipes: &self.pipes,
                tanks: &self.tanks,
                belts: &self.belts,
            },
            totals: &self.totals,
            rolls: self.totals.roll_count,
            automatic: self.totals.auto_batches,
            produced: &self.produced,
            moved_items: self.moved_items,
            moved_mb: self.moved_mb,
        }
    }

    pub fn restore(value: Value) -> Result<Self, String> {
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase", deny_unknown_fields)]
        struct Saved {
            plan: Plan,
            totals: Counters,
            rolls: u64,
            automatic: u64,
            produced: Vec<u64>,
            moved_items: u64,
            moved_mb: u64,
        }
        let saved: Saved = serde_json::from_value(value).map_err(|e| e.to_string())?;
        if saved.produced.len() != saved.plan.items {
            return Err("item table mismatch".into());
        }
        let mut world = Self::new(saved.plan)?;
        world.totals = Counters {
            rng: world.totals.rng,
            roll_count: saved.rolls,
            auto_batches: saved.automatic,
            ..saved.totals
        };
        world.produced = saved.produced;
        world.moved_items = saved.moved_items;
        world.moved_mb = saved.moved_mb;
        Ok(world)
    }

    pub fn snapshot(&self) -> Value {
        json!({"rng":self.totals.rng,"turn":self.turn,"machines":self.machines,"stores":self.stock.snapshot(),"power":self.grid.snapshot(),
             "pipes":self.pipes,"tanks":self.tanks,"belts":self.belts})
    }
}
