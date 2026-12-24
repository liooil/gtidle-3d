//! Solid-fuel boilers. A pulse is 1/20 second. Fuel buys heat, not steam;
//! water pays for whole mB of production and leftover credit survives a stop.
use crate::stock::Stack;

const DT: f64 = 0.05;
const BOILING: f64 = 100.0;
const CONVERSION: u64 = 160;
const BATCH: u64 = 1000;

#[derive(Clone, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Boiler {
    pub temperature: f64,
    pub reserve: f64,
    pub seconds_per_tick: f64,
    pub rate: f64,
    pub water_credit: u64,
    pub steam_credit: u64,
    pub fraction: f64,
    pub water: usize,
    pub steam: usize,
}

pub fn rc_burn_seconds(tanks: u64, high: bool) -> f64 {
    let count = tanks as f64;
    (if high { 0.4 } else { 0.8 }) / (((if high { 12.8 } else { 10.8 }) - count * 0.1) * count)
}
impl Boiler {
    pub fn valid(&self, items: usize) -> bool {
        (20.0..=500.0).contains(&self.temperature)
            && self.reserve.is_finite()
            && self.reserve >= 0.0
            && (self.seconds_per_tick == 0.23
                || self.seconds_per_tick == 0.1025
                || [1, 8, 12, 16, 18, 27, 36].iter().any(|&n| {
                    [false, true].iter().any(|&hp| {
                        self.seconds_per_tick == rc_burn_seconds(n, hp)
                            && self.rate == (if hp { 800. } else { 200. }) * n as f64
                    })
                }))
            && self.rate.is_finite()
            && self.rate > 0.0
            && self.water_credit < CONVERSION
            && self.steam_credit < BATCH
            && (0.0..1.0).contains(&self.fraction)
            && self.water < items
            && self.steam < items
            && self.water != self.steam
    }

    pub fn dry_hot(&self, water: u64) -> bool {
        self.temperature >= BOILING && water == 0
    }

    // The transport layer must refuse an inlet when dry_hot is true.
    pub fn pulse(
        &mut self,
        input: &mut [Stack],
        fuels: &[Stack],
        water: &mut u64,
        steam: &mut u64,
        capacity: u64,
        remaining: &mut Option<u64>,
    ) -> u64 {
        if *remaining == Some(0) {
            self.temperature = (self.temperature - DT / 2.0).max(20.0);
            return 0;
        }
        if self.reserve <= 1e-9 {
            for &(id, ticks) in fuels {
                if ticks == 0 {
                    continue;
                }
                if let Some((_, n)) = input.iter_mut().find(|s| s.0 == id && s.1 > 0) {
                    *n -= 1;
                    self.reserve = ticks as f64 * self.seconds_per_tick;
                    break;
                }
            }
        }
        let heated = DT.min(self.reserve);
        self.reserve -= heated;
        let cooling = DT - heated;
        // Integrate only the part of each interval at or above boiling.
        let warm = (heated - ((BOILING - self.temperature) / 5.0).max(0.0)).max(0.0);
        let peak = (self.temperature + heated * 5.0).min(500.0);
        let residual = cooling.min(((peak - BOILING) * 2.0).max(0.0));
        self.temperature = (peak - cooling / 2.0).max(20.0);
        if warm + residual <= 0.0 {
            return 0;
        }

        // Only fractional work carries over; no backlog of whole mB while blocked.
        let work = self.fraction + self.rate * (warm + residual);
        let whole = (work + 1e-9).floor();
        self.fraction = (work - whole).max(0.0);
        let mut emitted = (whole as u64).min(capacity.saturating_sub(*steam)).min(
            water
                .saturating_mul(CONVERSION)
                .saturating_add(self.water_credit),
        );
        if let Some(n) = *remaining {
            emitted = emitted.min(n.saturating_mul(BATCH).saturating_sub(self.steam_credit));
        }
        let debit = emitted
            .saturating_sub(self.water_credit)
            .div_ceil(CONVERSION);
        *water -= debit;
        self.water_credit = self.water_credit + debit * CONVERSION - emitted;
        *steam += emitted;
        self.steam_credit += emitted;
        if let Some(n) = remaining {
            *n -= self.steam_credit / BATCH;
        }
        self.steam_credit %= BATCH;
        emitted
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn boiler() -> Boiler {
        Boiler {
            temperature: 100.0,
            reserve: 0.0,
            seconds_per_tick: 0.23,
            rate: 200.0,
            water_credit: 0,
            steam_credit: 0,
            fraction: 0.0,
            water: 0,
            steam: 1,
        }
    }

    #[test]
    fn cold_start_crossing_and_local_fuel_priority() {
        let mut b = boiler();
        b.temperature = 99.875;
        let mut input = [(2, 2), (3, 1)];
        let (mut water, mut steam) = (3, 0);
        let n = b.pulse(
            &mut input,
            &[(3, 100), (2, 50)],
            &mut water,
            &mut steam,
            100,
            &mut None,
        );
        assert_eq!(
            (input, n, steam, water, b.water_credit),
            ([(2, 2), (3, 0)], 5, 5, 2, 155)
        );
        assert!((b.reserve - 22.95).abs() < 1e-9);
        assert_eq!(b.temperature, 100.125);
    }

    #[test]
    fn cooling_emits_until_crossing_and_never_refuels_without_input() {
        let mut b = boiler();
        b.temperature = 100.0125;
        let (mut water, mut steam) = (1, 0);
        for expected in [5, 0] {
            assert_eq!(
                b.pulse(&mut [], &[(2, 100)], &mut water, &mut steam, 100, &mut None),
                expected
            );
        }
        assert!(!b.dry_hot(water));
        assert_eq!(b.reserve, 0.0);
    }

    #[test]
    fn full_buffer_heats_but_does_not_hoard_whole_steam() {
        let mut b = boiler();
        b.reserve = 1.0;
        let (mut water, mut steam) = (1, 100);
        assert_eq!(
            b.pulse(&mut [], &[], &mut water, &mut steam, 100, &mut None),
            0
        );
        assert_eq!((water, b.temperature, b.steam_credit), (1, 100.25, 0));
        steam = 0;
        assert_eq!(
            b.pulse(&mut [], &[], &mut water, &mut steam, 100, &mut None),
            10
        );
    }

    #[test]
    fn water_credit_and_fraction_survive_reload_and_finite_stop() {
        let mut b = boiler();
        b.reserve = 2.0;
        b.rate = 210.0;
        b.steam_credit = 983;
        let (mut water, mut steam, mut left) = (1, 0, Some(1));
        assert_eq!(
            b.pulse(&mut [], &[], &mut water, &mut steam, 1000, &mut left),
            10
        );
        assert_eq!((water, b.water_credit, b.fraction), (0, 150, 0.5));
        assert!(b.dry_hot(water));
        let mut b: Boiler = serde_json::from_value(serde_json::json!(b)).unwrap();
        assert!(b.valid(2));
        assert_eq!(
            b.pulse(&mut [], &[], &mut water, &mut steam, 1000, &mut left),
            7
        );
        assert_eq!(
            (left, steam, b.steam_credit, b.water_credit),
            (Some(0), 17, 0, 143)
        );
        let reserve = b.reserve;
        let temperature = b.temperature;
        assert_eq!(
            b.pulse(&mut [], &[], &mut water, &mut steam, 1000, &mut left),
            0
        );
        assert!(b.temperature < temperature);
        assert_eq!(b.reserve, reserve);
        for _ in 0..20 {
            b.pulse(&mut [], &[], &mut water, &mut steam, 1000, &mut None);
        }
        assert_eq!((water, steam, b.water_credit), (0, 160, 0));
    }
}
