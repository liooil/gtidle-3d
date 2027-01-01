//! Compile-time, stderr-only diagnostics. Timings include nested calls.
#[cfg(feature = "keeper-profile")]
mod enabled {
    use std::{cell::RefCell, collections::BTreeMap, time::Instant};
    thread_local! {
        static TOTALS: RefCell<BTreeMap<&'static str, (u64, u64)>> = const { RefCell::new(BTreeMap::new()) };
    }
    struct Timer(&'static str, Instant);
    impl Drop for Timer {
        fn drop(&mut self) {
            let ns = self.1.elapsed().as_nanos() as u64;
            TOTALS.with_borrow_mut(|map| {
                let (count, total) = map.entry(self.0).or_default();
                *count += 1;
                *total += ns;
            });
        }
    }
    pub fn measure<T>(key: &'static str, f: impl FnOnce() -> T) -> T {
        let _timer = Timer(key, Instant::now());
        f()
    }
    pub fn report() {
        TOTALS.with_borrow_mut(|map| {
            if let Some(&(count, _)) = map.get("simulate") {
                eprintln!("profile: {count} advances, inclusive us/save (calls)");
                for (name, (calls, ns)) in map.iter() {
                    eprintln!("{name}: {:.2} ({calls})", *ns as f64 / count as f64 / 1000.);
                }
            }
            map.clear();
        });
    }
}
#[cfg(feature = "keeper-profile")]
pub(crate) use enabled::*;
#[cfg(not(feature = "keeper-profile"))]
#[inline(always)]
pub(crate) fn measure<T>(_: &'static str, f: impl FnOnce() -> T) -> T {
    f()
}
