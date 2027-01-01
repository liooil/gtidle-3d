//! Solid-input electric selection. A book is shared by all identical machine configurations.
use super::{amount, slots, Machine, Stack};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Clone, Deserialize, Serialize)]
pub(super) struct Roll {
    pub item: usize,
    pub quantity: u64,
    pub chance: u32,
}
impl Roll {
    pub fn valid(&self, items: usize) -> bool {
        self.item < items && (1..=1_000_000).contains(&self.quantity) && self.chance <= 10000
    }
    pub fn wins(&self, rng: &mut u32) -> bool {
        // Full-period 32-bit state, saved as an exact JSON integer. Use the high bits.
        *rng = rng.wrapping_mul(1664525).wrapping_add(1013904223);
        (*rng as u64) * 10000 < (self.chance as u64) << 32
    }
}

#[derive(Deserialize, Serialize)]
pub(super) struct Recipe {
    pub inputs: Vec<Stack>,
    pub catalysts: Vec<Stack>,
    pub outputs: Vec<Stack>,
    pub rolls: Vec<Roll>,
    pub duration: f64,
    pub eut: f64,
}

pub(super) struct Book {
    pub rows: Vec<Recipe>,
    by_first: HashMap<usize, Vec<usize>>,
    pub accepts: Vec<usize>,
}

impl Book {
    pub fn new(rows: Vec<Recipe>, items: usize) -> Result<Self, String> {
        let mut by_first = HashMap::<usize, Vec<usize>>::new();
        let mut accepts = Vec::new();
        for (i, r) in rows.iter().enumerate() {
            if r.inputs.is_empty()
                || r.duration < 1.
                || r.eut <= 0.
                || r.rolls.iter().any(|q| !q.valid(items))
            {
                return Err("invalid automatic recipe".into());
            }
            for list in [&r.inputs, &r.catalysts, &r.outputs] {
                for (j, &(id, n)) in list.iter().enumerate() {
                    if id >= items
                        || !(1..=1_000_000).contains(&n)
                        || list[..j].iter().any(|s| s.0 == id)
                    {
                        return Err("invalid automatic stack".into());
                    }
                }
            }
            by_first.entry(r.inputs[0].0).or_default().push(i);
            accepts.extend(r.inputs.iter().chain(&r.catalysts).map(|s| s.0));
        }
        accepts.sort_unstable();
        accepts.dedup();
        Ok(Self {
            rows,
            by_first,
            accepts,
        })
    }

    pub fn choose(&self, m: &Machine) -> Option<usize> {
        // Preserve catalogue priority regardless of the physical order of the inputs.
        let mut best = None;
        for &(id, n) in &m.input {
            if n == 0 {
                continue;
            }
            let Some(indices) = self.by_first.get(&id) else {
                continue;
            };
            for &i in indices {
                if best.is_some_and(|prev| i >= prev) {
                    break;
                }
                let r = &self.rows[i];
                if r.inputs
                    .iter()
                    .chain(&r.catalysts)
                    .any(|&(id, n)| amount(&m.input, id) < n)
                {
                    continue;
                }
                if r.inputs
                    .iter()
                    .any(|&(id, n)| amount(&m.input, id) - n < amount(&r.catalysts, id))
                {
                    continue;
                }
                // Reserve space for every possible byproduct before spending ingredients.
                let mut used = slots(&m.output);
                for &(id, n) in &r.outputs {
                    let extra: u64 = r
                        .rolls
                        .iter()
                        .filter(|q| q.item == id)
                        .map(|q| q.quantity)
                        .sum();
                    let old = amount(&m.output, id);
                    used += (old + n + extra).div_ceil(64) - old.div_ceil(64);
                }
                for (j, q) in r.rolls.iter().enumerate() {
                    if amount(&r.outputs, q.item) > 0
                        || r.rolls[..j].iter().any(|x| x.item == q.item)
                    {
                        continue;
                    }
                    let extra: u64 = r.rolls[j..]
                        .iter()
                        .filter(|x| x.item == q.item)
                        .map(|x| x.quantity)
                        .sum();
                    let old = amount(&m.output, q.item);
                    used += (old + extra).div_ceil(64) - old.div_ceil(64);
                }
                if used <= m.output_slots {
                    best = Some(i);
                    break;
                }
            }
        }
        best
    }
}
