//! Only whole 50 ms pulses enter the simulation. Wall time is sampled by the
//! owner, never by a device, a command, or the save thread.
use std::time::Duration;

pub(super) const TICK: Duration = Duration::from_millis(50);
const NS: u64 = TICK.as_nanos() as u64;

#[derive(Debug, Copy, Clone, Default, PartialEq, Eq)]
pub(super) struct Clock {
    // Last consumed instant relative to the monotonic epoch. Paid work does
    // not move this cursor; it contributes to the very same fractional pulse.
    pub wall: Duration,
    remainder_ns: u64,
}

impl Clock {
    pub fn restore(remainder: f64) -> Self {
        Self {
            wall: Duration::ZERO,
            remainder_ns: ((remainder * NS as f64).round() as u64).min(NS - 1),
        }
    }

    pub fn restore_phase(&mut self, fraction: f64) {
        self.remainder_ns = Self::restore(fraction).remainder_ns;
    }

    pub fn fraction(&self) -> f64 {
        self.remainder_ns as f64 / NS as f64
    }

    pub fn next_tick(&self) -> Duration {
        self.wall + Duration::from_nanos(NS - self.remainder_ns)
    }

    pub fn due(&self, target: Duration) -> u64 {
        ((target.saturating_sub(self.wall).as_nanos() + self.remainder_ns as u128) / NS as u128)
            as u64
    }

    /// Only commit a wall boundary after the corresponding world ticks succeeded.
    pub fn consume(&mut self, target: Duration) -> u64 {
        let count = self.extra(target.saturating_sub(self.wall));
        self.wall = self.wall.max(target);
        count
    }

    pub fn extra(&mut self, dt: Duration) -> u64 {
        let ns = dt.as_nanos() + self.remainder_ns as u128;
        self.remainder_ns = (ns % NS as u128) as u64;
        (ns / NS as u128) as u64
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn partial_time_is_not_sent_to_subsystems_twice() {
        let mut c = Clock::default();
        assert_eq!(c.consume(TICK / 2), 0);
        assert_eq!(c.next_tick(), TICK);
        let mut restored = Clock::restore(c.fraction());
        assert_eq!(restored.consume(TICK / 2), 1);
        assert_eq!(c.consume(TICK), 1);
        assert_eq!(c.consume(TICK), 0);
        assert_eq!(c.consume(TICK / 2), 0);
        assert_eq!(c.wall, TICK);
        assert_eq!(c.fraction(), 0.);
    }

    #[test]
    fn grouping_and_saves_do_not_change_the_number_of_pulses() {
        let mut c = Clock::default();
        let mut ticks = 0;
        for ms in [1, 25, 49, 50, 1501, 1999, 3000, 4000] {
            let at = Duration::from_millis(ms);
            let due = c.due(at);
            assert_eq!(c.consume(at), due);
            ticks += due;
        }
        assert_eq!(ticks, 80);
        assert_eq!(c, {
            let mut t = Clock::default();
            assert_eq!(t.consume(TICK * 80), 80);
            t
        });
    }

    #[test]
    fn paid_ticks_share_phase_but_never_move_the_wall_cursor() {
        let mut c = Clock::default();
        assert_eq!(c.consume(TICK / 2), 0);
        assert_eq!(c.extra(TICK / 2), 1);
        assert_eq!(c.extra(Duration::from_secs(60)), 1200);
        assert_eq!(c.wall, TICK / 2);
        assert_eq!(c.consume(TICK * 2), 1);
        assert_eq!(c.fraction(), 0.5);
    }
}
