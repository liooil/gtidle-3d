//! A packed device cannot become a numeric ingredient. Reserve physical chest
//! slots on the same ledger as ordinary deposits, then issue entities after the
//! pulse in transport/production order. No JSON or chest scans on idle ticks.
use super::Stock;
use std::collections::HashMap;

#[derive(Clone, Default)]
pub(super) struct Deliveries {
    // Index == stack_limits.len() is the one non-recipe slot reservation ID.
    stack_limits: Vec<u64>,
    free: HashMap<(usize, usize), u64>,
    arrivals: Vec<(usize, usize, u64)>,
}

impl Deliveries {
    pub(super) fn deposit(
        &mut self,
        stock: &mut Stock,
        store: usize,
        item: usize,
        n: u64,
        whole: bool,
    ) -> u64 {
        let limit = self.stack_limits.get(item).copied().unwrap_or(0);
        if limit == 0 {
            return if !whole {
                stock.deposit(store, item, n)
            } else if stock.deliver_one(store, item, n) {
                n
            } else {
                0
            };
        }
        let free = self.free.entry((store, item)).or_default();
        let slots = n.saturating_sub(*free).div_ceil(limit);
        let marker = self.stack_limits.len();
        let reserved = if slots == 0 {
            0
        } else if !whole {
            stock.deposit(store, marker, slots * 64) / 64
        } else if stock.deliver_one(store, marker, slots * 64) {
            slots
        } else {
            return 0;
        };
        *free += reserved * limit;
        let count = n.min(*free);
        if count > 0 {
            *free -= count;
            self.arrivals.push((store, item, count));
        }
        count
    }
}

#[cfg(feature = "player")]
#[allow(dead_code)] // Player-only inventory projection.
impl super::Factory {
    pub(crate) fn bind_deliveries(&mut self, limits: Vec<u64>, free: HashMap<(usize, usize), u64>) {
        self.deliveries.stack_limits = limits;
        self.deliveries.free = free;
    }

    pub(crate) fn deliveries(&mut self) -> impl Iterator<Item = (usize, usize, u64)> + '_ {
        self.deliveries.arrivals.drain(..)
    }
}
