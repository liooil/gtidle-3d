//! Fixed 120 Hz collision simulation. The CLI chooses among 16 directions
//! and standing still using visible warnings and a short linear prediction.
use std::f64::consts::PI;
const DT: f64 = 1. / 120.;
#[derive(Clone, Copy)]
struct Point(f64, f64);
impl Point {
    fn step(self, v: Self, t: f64) -> Self {
        Self(self.0 + v.0 * t, self.1 + v.1 * t)
    }
    fn direction(angle: f64, speed: f64) -> Self {
        Self(angle.cos() * speed, angle.sin() * speed)
    }
    fn angle(self, to: Self) -> f64 {
        (to.1 - self.1).atan2(to.0 - self.0)
    }
    fn distance(self, p: Self) -> f64 {
        (self.0 - p.0).hypot(self.1 - p.1)
    }
    fn segment(self, from: Self, v: Self, length: f64) -> f64 {
        let dot = (self.0 - from.0) * v.0 + (self.1 - from.1) * v.1;
        self.distance(from.step(v, (dot / (v.0 * v.0 + v.1 * v.1)).clamp(0., length)))
    }
}
#[derive(Clone, Copy)]
struct Bounds(f64, f64, f64, f64);
impl Bounds {
    fn clamp(self, p: Point, r: f64) -> Point {
        Point(
            p.0.clamp(self.0 + r, self.0 + self.2 - r),
            p.1.clamp(self.1 + r, self.1 + self.3 - r),
        )
    }
}
#[derive(Clone, Copy)]
enum Shape {
    Circle(Point, f64),
    Rect(Bounds),
    Beam(Point, f64, f64, f64),
    Spike(bool, f64, f64),
}
struct Hazard {
    start: f64,
    end: f64,
    shape: Shape,
}
impl Hazard {
    fn gap(&self, p: Point, t: f64, b: Bounds) -> f64 {
        if t >= self.end {
            return 1000.;
        }
        let progress = ((t - self.start) / (self.end - self.start)).clamp(0., 1.);
        match self.shape {
            Shape::Circle(center, r) => p.distance(center) - r,
            Shape::Rect(rect) => p.distance(rect.clamp(p, 0.)),
            Shape::Beam(head, a, sweep, width) => {
                p.segment(head, Point::direction(a + sweep * progress, 1.), 680.) - width / 2.
            }
            Shape::Spike(left, y, max) => {
                let w = if t < self.start {
                    max
                } else {
                    max * (PI * progress).sin()
                };
                let x = if left { b.0 } else { b.0 + b.2 - w };
                p.distance(Bounds(x, y, w, 22.).clamp(p, 0.))
            }
        }
    }
}
struct Shot {
    start: f64,
    p: Point,
    v: Point,
    r: f64,
}
#[derive(Default)]
struct Arena {
    bullets: Vec<Shot>,
    hazards: Vec<Hazard>,
    events: Vec<(f64, &'static str, usize)>,
}
impl Arena {
    fn add(&mut self, at: f64, length: f64, shape: Shape) {
        self.hazards.push(Hazard {
            start: at,
            end: at + length,
            shape,
        })
    }
    fn shot(&mut self, start: f64, p: Point, v: Point, r: f64) {
        self.bullets.push(Shot { start, p, v, r })
    }
    fn direction(&self, p: Point, b: Bounds, now: f64, invuln: f64) -> Point {
        let mut best = f64::INFINITY;
        let mut dir = Point(0., 0.);
        for k in 0..=16 {
            let v = Point::direction(k as f64 * PI / 8., if k == 16 { 0. } else { 180. });
            let mut score = 0.;
            for n in 1..=10 {
                let dt = n as f64 * 0.06;
                let q = b.clamp(p.step(v, dt), 6.);
                let mut gap = 55f64;
                for m in &self.bullets {
                    if m.start <= now {
                        let dest = m.p.step(m.v, dt);
                        if (q.0 - dest.0).abs() < 80. && (q.1 - dest.1).abs() < 80. {
                            gap = gap.min(q.distance(dest) - m.r)
                        }
                    }
                }
                for h in &self.hazards {
                    if now + dt >= h.start {
                        gap = gap.min(h.gap(q, now + dt, b))
                    }
                }
                let edge = (q.0 - b.0)
                    .min(b.0 + b.2 - q.0)
                    .min(q.1 - b.1)
                    .min(b.1 + b.3 - q.1);
                score += (42. - edge).max(0.) * 0.05;
                if dt >= invuln {
                    score += if gap < 8. {
                        10000.
                    } else {
                        (55. - gap).powi(2)
                    } / n as f64;
                }
                if score > best {
                    break;
                }
            }
            if score < best {
                best = score;
                dir = v
            }
        }
        dir
    }
}
pub(super) fn dodge(pattern: &str, round: u32, seed: u32, hp: u64) -> u64 {
    let stage = if round <= 2 {
        1
    } else if round <= 4 {
        2
    } else if round >= 8 && hp < 100 {
        4
    } else {
        3
    };
    let salt = seed ^ round.wrapping_add(1).wrapping_mul(2654435761);
    let control = ["wall", "souls", "cage", "sweep"];
    let mut patterns = vec![pattern];
    if stage > 1 {
        let next = if control.contains(&pattern) {
            if pattern == "cage" || salt.is_multiple_of(2) {
                "aimed"
            } else {
                "burst"
            }
        } else if hp > 150 {
            control[(salt % 2) as usize]
        } else if pattern == "burst" {
            ["wall", "souls", "sweep"][(salt % 3) as usize]
        } else {
            control[(salt % 4) as usize]
        };
        patterns.push(next)
    }
    if stage == 4 {
        for k in ["aimed", "burst"] {
            if !patterns.contains(&k) {
                patterns.push(k)
            }
        }
    }
    let mult = if stage >= 3 { 1.3 } else { 1.22 };
    let mut arena = Arena::default();
    let mut cage = None;
    if stage == 2 {
        arena.events.push((4.5, "switch", 0))
    }
    for (j, &name) in patterns.iter().enumerate() {
        let start = if stage == 2 { j as f64 * 4.5 } else { 0. };
        let duration = if stage == 2 { 4.5 } else { 9. };
        let mut series = |kind, first: f64, interval: f64, tail: f64| {
            for i in 0..12 {
                let t = first + interval * i as f64;
                if t > duration - tail + 1e-8 {
                    break;
                }
                arena.events.push((start + t, kind, i));
            }
        };
        match name {
            "aimed" => series(
                "aimed",
                if stage >= 3 { 0.8 } else { 0.25 },
                if stage >= 3 { 1.85 } else { 1.05 },
                if stage == 4 { 2.4 } else { 1.2 },
            ),
            "wall" => series("wall", 0.3, 1.4, 1.5),
            "burst" if stage < 4 => series(
                "burst",
                if stage >= 3 { 1.1 } else { 0.2 },
                if stage >= 3 { 2.65 } else { 1.7 },
                1.75,
            ),
            "souls" => series("souls", 0.2, 1.7, 1.75),
            "cage" => {
                cage = Some((start, duration));
                series("spike", 2.05, 1.3, 1.5)
            }
            "sweep" => series("beam", 0.2, 2.2, 2.15),
            _ => (),
        }
    }
    if stage == 4 {
        let extra: Vec<_> = arena
            .events
            .iter()
            .filter(|e| e.1 == "aimed")
            .map(|&(t, _, i)| {
                (
                    t + 1.01,
                    if i % 2 == 0 || patterns.contains(&"sweep") {
                        "burst"
                    } else {
                        "lance"
                    },
                    i,
                )
            })
            .collect();
        arena.events.extend(extra)
    }
    if hp <= 75 && stage >= 3 {
        arena.events.push(if patterns.contains(&"aimed") {
            (4.35, "aimed", 1)
        } else {
            (4.55, "burst", 1)
        })
    }
    arena.events.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut p = Point(320., 270.);
    let mut v = Point(0., 0.);
    let mut next = 0;
    let mut invuln = 0f64;
    let mut lost = 0;
    for frame in 1..=1080 {
        let t = frame as f64 * DT;
        let mut b = Bounds(16., 34., 608., 310.);
        if let Some((start, span)) = cage {
            let u = t - start;
            let k = (u - 1.).min(span - u).clamp(0., 1.);
            let f = k * k * (3. - 2. * k);
            b = Bounds(
                16. + 91.2 * f,
                34. + 46.5 * f,
                608. - 182.4 * f,
                310. - 93. * f,
            )
        }
        if frame % 12 == 1 {
            v = arena.direction(p, b, t - DT, invuln)
        }
        p = b.clamp(p.step(v, DT), 6.);
        invuln = (invuln - DT).max(0.);
        while next < arena.events.len() && arena.events[next].0 <= t + 1e-8 {
            let (_, kind, i) = arena.events[next];
            next += 1;
            let head = Point([144., 320., 496.][i % 3], 18.);
            match kind {
                "switch" => {
                    arena.bullets.clear();
                    arena.hazards.clear()
                }
                "aimed" => {
                    for (j, x) in [144., 320., 496.].into_iter().enumerate() {
                        arena.shot(
                            t + 0.65 + 0.09 * j as f64,
                            Point(x, 33.),
                            Point::direction(Point(x, 18.).angle(p), 173. * mult),
                            7.,
                        )
                    }
                }
                "wall" => {
                    let gap = 195. + (salt % 41) as f64 + [0., 18., 0., -18.][i % 4];
                    let left = i % 2 == 0;
                    for y in (42..=340).step_by(16).map(|y| y as f64) {
                        if (y - gap).abs() > 39. {
                            arena.shot(
                                t + 0.75,
                                Point(if left { -12. } else { 652. }, y),
                                Point(if left { 185. } else { -185. } * mult, 0.),
                                9.,
                            )
                        }
                    }
                }
                "burst" => {
                    let center = Point(p.0.clamp(72., 568.), p.1.clamp(92., 302.));
                    let compact = stage == 4 && cage.is_some();
                    arena.add(
                        t + 1.05,
                        0.16,
                        Shape::Circle(center, if compact { 28. } else { 43. }),
                    );
                    let n = if compact { 4 } else { 8 };
                    for j in 0..n {
                        arena.shot(
                            t + 1.05,
                            center,
                            Point::direction(
                                PI * ((round % 2) as f64 / 8. + 2. * j as f64 / n as f64),
                                142. * mult,
                            ),
                            8.,
                        )
                    }
                }
                "souls" => {
                    for col in [[0, 3], [1, 4], [0, 2], [2, 4]][i % 4] {
                        arena.add(
                            t + 1.05,
                            0.7,
                            Shape::Rect(Bounds(32. + 120. * col as f64, 38., 96., 302.)),
                        )
                    }
                }
                "spike" => {
                    let left = i % 2 == 0;
                    let y =
                        (p.1 - 11. + if left { -4. } else { 4. }).clamp(b.1 + 16., b.1 + b.3 - 38.);
                    arena.add(t + 0.75, 0.75, Shape::Spike(left, y, b.2 * 0.54))
                }
                "beam" => arena.add(
                    t + 1.,
                    1.15,
                    Shape::Beam(head, [0.95, 1.32, 1.68][i % 3], 0.38, 18.),
                ),
                "lance" => arena.add(t + 1., 0.55, Shape::Beam(head, head.angle(p), 0., 12.)),
                _ => (),
            }
        }
        let mut hit = false;
        for shot in &mut arena.bullets {
            if shot.start <= t + 1e-8 {
                if invuln <= 0. && p.segment(shot.p, shot.v, DT) < 6. + shot.r {
                    hit = true
                }
                shot.p = shot.p.step(shot.v, DT);
            }
        }
        arena
            .bullets
            .retain(|s| s.p.0 > -35. && s.p.0 < 675. && s.p.1 > -35. && s.p.1 < 395.);
        arena.hazards.retain(|h| t < h.end);
        if invuln <= 0.
            && (hit
                || arena
                    .hazards
                    .iter()
                    .any(|h| t >= h.start && h.gap(p, t, b) < 6.))
        {
            lost += 2;
            invuln = 0.8;
            if lost >= 20 {
                break;
            }
        }
    }
    lost
}
