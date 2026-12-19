//! Solid-item ledger. A source is a physical balance, never the sum of the
//! projected nugget, ingot and block counts of a compacting drawer.
use serde::Deserialize;

pub type Stack = (usize, u64);
const MAX_COUNT: u64 = (1 << 53) - 1; // JS Number.MAX_SAFE_INTEGER

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct StockSpec {
    items: usize,
    dims: usize,
    stores: Vec<StoreSpec>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct StoreSpec {
    // Explicit null denotes the backpack. Do not silently promote missing dims.
    #[serde(deserialize_with = "Deserialize::deserialize")]
    dim: Option<usize>,
    stacks: Vec<Stack>,
    #[serde(default)]
    forms: Vec<Stack>,
    #[serde(default)]
    slots: u64,
}

#[derive(Clone)]
struct Store {
    dim: Option<usize>,
    slots: u64,
    // Plain: (item, quantity). Compact: (item, ratio) and a single unit pool.
    entries: Vec<Stack>,
    units: u64,
    compact: bool,
}

#[derive(Clone, Copy)]
struct Source {
    store: usize,
    entry: usize,
}

impl Store {
    fn available(&self, entry: usize) -> u64 {
        let n = self.entries[entry].1;
        if self.compact {
            self.units / n
        } else {
            n
        }
    }

    fn adjust(&mut self, entry: usize, n: u64, undo: bool) {
        let (balance, cost) = if self.compact {
            (&mut self.units, n * self.entries[entry].1)
        } else {
            (&mut self.entries[entry].1, n)
        };
        if undo {
            *balance += cost;
        } else {
            *balance -= cost;
        }
    }
}

#[derive(Clone)]
pub struct Stock {
    dims: usize,
    stores: Vec<Store>,
    sources: Vec<Vec<Source>>, // by item, in JS consume order
    undo: Vec<(Source, u64)>,
}

impl Stock {
    pub fn new(spec: StockSpec) -> Result<Self, String> {
        if spec.items > 65536 || spec.dims == 0 {
            return Err("unsupported stock dimensions or item count".into());
        }
        let mut sources = vec![Vec::new(); spec.items];
        let mut stores = Vec::with_capacity(spec.stores.len());
        let mut backpack = false;
        for (store, s) in spec.stores.into_iter().enumerate() {
            let compact = !s.forms.is_empty();
            if s.dim.is_some_and(|d| d >= spec.dims)
                || (s.dim.is_none() && (backpack || compact || s.slots != 0))
                || s.slots > MAX_COUNT / 64
                || (compact && s.slots != 0)
            {
                return Err(format!("invalid store {store}"));
            }
            backpack |= s.dim.is_none();
            for rows in [&s.stacks, &s.forms] {
                for (j, &(id, n)) in rows.iter().enumerate() {
                    if id >= spec.items || n > MAX_COUNT || rows[..j].iter().any(|x| x.0 == id) {
                        return Err(format!("invalid or duplicate item in store {store}"));
                    }
                }
            }
            let mut units = 0u64;
            let entries = if compact {
                if !(2..=3).contains(&s.forms.len())
                    || s.forms
                        .iter()
                        .any(|&(_, ratio)| !matches!(ratio, 1 | 9 | 81))
                    || s.forms.windows(2).any(|w| w[0].1 >= w[1].1)
                {
                    return Err(format!("invalid drawer forms in store {store}"));
                }
                for &(id, n) in &s.stacks {
                    let ratio = s
                        .forms
                        .iter()
                        .find(|f| f.0 == id)
                        .ok_or("unknown drawer form")?
                        .1;
                    units += n * ratio; // at most three distinct JS-safe quantities × 81
                    if units > MAX_COUNT {
                        return Err("drawer units overflow".into());
                    }
                }
                s.forms
            } else {
                if s.slots > 0 && s.stacks.iter().map(|s| s.1.div_ceil(64)).sum::<u64>() > s.slots {
                    return Err(format!("overfilled chest {store}"));
                }
                s.stacks
            };
            for (entry, &(id, _)) in entries.iter().enumerate() {
                sources[id].push(Source { store, entry });
            }
            stores.push(Store {
                dim: s.dim,
                slots: s.slots,
                entries,
                units,
                compact,
            });
        }
        for list in &mut sources {
            list.sort_unstable_by_key(|src| {
                let s = &stores[src.store];
                (s.compact, s.dim.is_some(), src.store)
            });
        }
        Ok(Self {
            dims: spec.dims,
            stores,
            sources,
            undo: Vec::with_capacity(8),
        })
    }

    /// Catalysts are read-only preconditions. Spend shared inputs provisionally
    /// in recipe order so that requests for different forms debit the same units.
    /// Local buffers are changed only after the whole batch succeeds.
    pub fn take(
        &mut self,
        dim: usize,
        local: &mut [Stack],
        shared: bool,
        inputs: &[Stack],
        catalysts: &[Stack],
    ) -> bool {
        if dim >= self.dims
            || local
                .iter()
                .any(|&(id, n)| id >= self.sources.len() || n > MAX_COUNT)
        {
            return false;
        }
        for rows in [inputs, catalysts] {
            for (i, &(id, n)) in rows.iter().enumerate() {
                if id >= self.sources.len()
                    || n == 0
                    || n > MAX_COUNT
                    || rows[..i].iter().any(|s| s.0 == id)
                {
                    return false;
                }
            }
        }
        for (rows, spend) in [(catalysts, false), (inputs, true)] {
            for &(id, mut need) in rows {
                for &(item, n) in local.iter() {
                    if item == id {
                        need = need.saturating_sub(n);
                    }
                }
                if shared && need != 0 {
                    for &src in &self.sources[id] {
                        let s = &mut self.stores[src.store];
                        if s.dim.is_some_and(|d| d != dim) {
                            continue;
                        }
                        let n = need.min(s.available(src.entry));
                        if spend && n != 0 {
                            s.adjust(src.entry, n, false);
                            self.undo.push((src, n));
                        }
                        need -= n;
                        if need == 0 {
                            break;
                        }
                    }
                }
                if need != 0 {
                    for (src, n) in self.undo.drain(..).rev() {
                        self.stores[src.store].adjust(src.entry, n, true);
                    }
                    return false;
                }
            }
        }
        self.undo.clear();
        for &(id, mut need) in inputs {
            for (item, n) in local.iter_mut() {
                if *item == id {
                    let q = need.min(*n);
                    *n -= q;
                    need -= q;
                    if need == 0 {
                        break;
                    }
                }
            }
        }
        true
    }

    /// Withdraw only from an explicitly linked ordinary chest.
    pub fn withdraw(&mut self, store: usize, item: usize, limit: u64) -> u64 {
        let Some(s) = self.stores.get_mut(store) else {
            return 0;
        };
        if s.slots == 0 {
            return 0;
        }
        let Some((_, quantity)) = s.entries.iter_mut().find(|x| x.0 == item) else {
            return 0;
        };
        let n = limit.min(*quantity);
        *quantity -= n;
        n
    }

    pub fn deliver_one(&mut self, store: usize, item: usize, n: u64) -> bool {
        let deposited = self.deposit(store, item, n);
        if deposited == n {
            return true;
        }
        if deposited != 0 {
            self.withdraw(store, item, deposited);
        }
        false
    }

    /// Only plain chests with explicit slot capacity can receive item packets.
    pub fn deposit(&mut self, store: usize, item: usize, amount: u64) -> u64 {
        let Some(s) = self.stores.get_mut(store) else {
            return 0;
        };
        let Some(list) = self.sources.get_mut(item) else {
            return 0;
        };
        if s.slots == 0 || amount == 0 || amount > MAX_COUNT {
            return 0;
        }
        let mut room = s.slots * 64;
        let mut existing = None;
        for (entry, &(id, n)) in s.entries.iter().enumerate() {
            if id == item {
                existing = Some(entry);
                room -= n;
            } else {
                room -= n.div_ceil(64) * 64;
            }
        }
        let accepted = room.min(amount);
        if let Some(entry) = existing {
            s.entries[entry].1 += accepted;
        } else if accepted != 0 {
            let entry = s.entries.len();
            s.entries.push((item, accepted));
            let pos = list.partition_point(|src| {
                let other = &self.stores[src.store];
                other.dim.is_none() || (!other.compact && src.store < store)
            });
            list.insert(pos, Source { store, entry });
        }
        accepted
    }

    /// Keep the physical contents and the conversion rules, including empty drawers.
    pub fn checkpoint(&self) -> serde_json::Value {
        let mut stacks = self.snapshot();
        let stores = self.stores.iter().enumerate().map(|(i, s)| {
            let forms: &[Stack] = if s.compact { &s.entries } else { &[] };
            serde_json::json!({"dim":s.dim,"slots":s.slots,"forms":forms,"stacks":stacks[i].take()})
        }).collect::<Vec<_>>();
        serde_json::json!({"dims":self.dims,"items":self.sources.len(),"stores":stores})
    }

    pub fn snapshot(&self) -> serde_json::Value {
        let mut result = Vec::with_capacity(self.stores.len());
        for s in &self.stores {
            let mut stacks = Vec::new();
            if s.compact {
                let mut left = s.units;
                for &(id, ratio) in s.entries.iter().rev() {
                    if left >= ratio {
                        stacks.push((id, left / ratio));
                    }
                    left %= ratio;
                }
            } else {
                stacks.extend(s.entries.iter().copied().filter(|x| x.1 > 0));
            }
            result.push(stacks);
        }
        serde_json::json!(result)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};

    fn stock(stores: Value) -> Result<Stock, String> {
        let spec = serde_json::from_value(json!({"items":4,"dims":2,"stores":stores}))
            .map_err(|e| e.to_string())?;
        Stock::new(spec)
    }

    #[test]
    fn local_then_backpack_then_same_dim_loose_then_compact() {
        let mut s = stock(json!([
            {"dim":0,"stacks":[[2,1]],"forms":[[0,1],[1,9],[2,81]]},
            {"dim":1,"stacks":[[1,4]]}, {"dim":0,"stacks":[[1,3]]},
            {"dim":null,"stacks":[[1,2],[3,1]]}
        ]))
        .unwrap();
        let mut local = vec![(1, 1), (1, 2)];
        let before = s.snapshot();
        assert!(!s.take(0, &mut local, false, &[(1, 4)], &[]));
        assert!(!s.take(0, &mut local, false, &[(1, 1)], &[(3, 1)]));
        assert_eq!(local, [(1, 1), (1, 2)]);
        assert_eq!(s.snapshot(), before);
        assert!(s.take(0, &mut local, true, &[(1, 4)], &[(3, 1)]));
        assert_eq!(local, [(1, 0), (1, 0)]);
        assert_eq!(
            s.snapshot(),
            json!([[[2, 1]], [[1, 4]], [[1, 3]], [[1, 1], [3, 1]]])
        );
        assert!(s.take(0, &mut local, true, &[(1, 5)], &[(3, 1)]));
        assert_eq!(s.snapshot(), json!([[[1, 8]], [[1, 4]], [], [[3, 1]]]));
        assert!(!s.take(0, &mut local, true, &[(1, 9)], &[]));
        assert!(s.take(1, &mut local, true, &[(1, 4)], &[(3, 1)]));
        assert_eq!(s.snapshot(), json!([[[1, 8]], [], [], [[3, 1]]]));
    }

    #[test]
    fn material_forms_share_one_balance_and_roll_back_together() {
        let mut s =
            stock(json!([{"dim":0,"stacks":[[2,1]],"forms":[[0,1],[1,9],[2,81]]}])).unwrap();
        let mut local = vec![(3, 1)];
        assert!(!s.take(0, &mut local, true, &[(3, 1), (0, 1), (1, 9)], &[]));
        assert_eq!(s.snapshot(), json!([[[2, 1]]]));
        assert_eq!(local, [(3, 1)]);
        assert!(s.take(0, &mut local, true, &[(3, 1), (1, 1), (0, 1)], &[]));
        assert_eq!(s.snapshot(), json!([[[1, 7], [0, 8]]]));
        assert!(!s.take(0, &mut local, true, &[(1, 8)], &[]));
        assert!(s.take(0, &mut local, true, &[(0, 71)], &[]));
        assert_eq!(s.snapshot(), json!([[]]));
    }

    #[test]
    fn deposit_accepts_only_fitting_items_and_updates_source_order() {
        let mut s = stock(json!([
            {"dim":0,"slots":2,"stacks":[]}, {"dim":0,"stacks":[[1,3]]},
            {"dim":0,"forms":[[1,9],[2,81]],"stacks":[[2,1]]}, {"dim":null,"stacks":[[1,1]]}
        ]))
        .unwrap();
        assert_eq!(s.deposit(0, 1, 65), 65);
        assert_eq!(s.deposit(0, 3, 1), 0);
        assert_eq!(s.deposit(0, 1, 64), 63);
        for store in [1, 2, 3, 4] {
            assert_eq!(s.deposit(store, 1, 1), 0);
        }
        assert_eq!(s.deposit(0, 9, 1), 0);
        assert!(!s.take(1, &mut [], true, &[(1, 2)], &[]));
        assert!(s.take(0, &mut [], true, &[(1, 65)], &[]));
        assert_eq!(s.deposit(0, 3, 65), 64);
        assert_eq!(
            s.snapshot(),
            json!([[[1, 64], [3, 64]], [[1, 3]], [[2, 1]], []])
        );
        assert!(s.take(0, &mut [], true, &[(3, 64), (1, 68)], &[]));
        assert_eq!(s.snapshot(), json!([[], [], [[1, 8]], []]));
    }

    #[test]
    fn reject_malformed_data_and_invalid_takes() {
        for invalid in [
            json!({"stacks":[]}),
            json!({"dim":2,"stacks":[]}),
            json!({"dim":0,"stacks":[[0,65]],"slots":1}),
            json!({"dim":0,"stacks":[[1,3],[1,4]]}),
            json!({"dim":0,"stacks":[[1,1]],"forms":[[1,0],[2,9]]}),
            json!({"dim":0,"stacks":[[2,1]],"forms":[[0,1],[1,9]]}),
            json!({"dim":0,"stacks":[[1,MAX_COUNT]],"forms":[[0,1],[1,9]]}),
            json!({"dim":0,"stacks":[[4,1]]}),
        ] {
            assert!(stock(json!([invalid])).is_err(), "{invalid}");
        }
        let mut s = stock(json!([{"dim":null,"stacks":[[1,1]]}])).unwrap();
        assert!(!s.take(2, &mut [], true, &[(1, 1)], &[]));
        assert!(!s.take(0, &mut [], true, &[(1, 1), (4, 1)], &[]));
        assert_eq!(s.snapshot(), json!([[[1, 1]]]));
    }
}
