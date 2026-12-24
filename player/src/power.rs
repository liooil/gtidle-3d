//! One pulse is 1/20 s. Device and wire indices keep the adapter’s order.
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase")]
struct Cell {
    energy: f64,
    capacity: f64,
    in_v: f64,
    in_a: f64,
    #[serde(default)]
    recipe_amps: bool,
    out_v: f64,
    out_a: f64,
    gen: f64,
    fuel: f64,
    value: f64,
    carry: f64, // EU/t, mB, EU/mB, prepaid EU
    junction: bool,
    transformer: bool,
    fuse: f64,
    fuse_heat: f64,
    tripped: bool,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Wire {
    from: usize,
    to: usize,
    voltage: f64,
    amps: f64,
    loss: f64,
    #[serde(default)]
    amp_heat: f64,
    #[serde(default)]
    burnt: bool,
    #[serde(default)]
    current: f64,
    #[serde(default)]
    signed_current: f64,
    #[serde(default)]
    flow: f64,
    #[serde(default)]
    lost: f64,
}

#[derive(Clone, Deserialize, Serialize)]
pub struct PowerSpec {
    cells: Vec<Cell>,
    wires: Vec<Wire>,
    #[serde(default)]
    turn: usize,
    #[serde(default)]
    generated: f64,
    #[serde(default)]
    lost: f64,
}

#[derive(Clone, Copy)]
struct Hop {
    wire: usize,
    dest: usize,
    sign: f64,
}
#[derive(Clone)]
struct Route {
    sink: usize,
    hops: Vec<Hop>,
}
#[derive(Clone)]
struct Source {
    id: usize,
    routes: Vec<Route>,
    stock: f64,
}

// Keep the first BFS path to each passive vertex; retain separate sink faces.
// A battery is always a sink here. Its output is a separate source next pulse.
fn routes(source: usize, adj: &[Vec<Hop>], cells: &[Cell]) -> Vec<Route> {
    let mut paths = Vec::new();
    let mut queue = VecDeque::from([source]);
    let mut parent: Vec<Option<(usize, Hop)>> = vec![None; cells.len()];
    while let Some(at) = queue.pop_front() {
        for &hop in &adj[at] {
            let next = hop.dest;
            if next == source || parent[next].is_some() {
                continue;
            }
            let c = &cells[next];
            if c.junction || c.transformer || c.fuse > 0.0 {
                parent[next] = Some((at, hop));
                queue.push_back(next);
            } else if c.in_a > 0.0 && c.in_v > 0.0 {
                let mut hops = vec![hop];
                let mut prev = at;
                while let Some((id, step)) = parent[prev] {
                    hops.push(step);
                    prev = id;
                }
                hops.reverse();
                paths.push(Route { sink: next, hops });
            }
        }
    }
    paths
}

#[derive(Clone)]
pub struct Grid {
    spec: PowerSpec,
    sources: Vec<Source>,
    generators: Vec<usize>,
    fuses: Vec<usize>,
    used: Vec<f64>, // input current this pulse; transformer output follows the turns ratio
}

impl Grid {
    pub fn new(mut spec: PowerSpec) -> Result<Self, String> {
        let cells = &spec.cells;
        let mut adj = vec![Vec::new(); cells.len()];
        for (i, w) in spec.wires.iter().enumerate() {
            if w.from >= cells.len()
                || w.to >= cells.len()
                || w.from == w.to
                || w.amps <= 0.0
                || w.voltage <= 0.0
                || w.loss < 0.0
                || w.amp_heat < 0.0
            {
                return Err(format!("invalid power wire {i}"));
            }
            if w.burnt || cells[w.from].tripped || cells[w.to].tripped {
                continue;
            }
            adj[w.from].push(Hop {
                wire: i,
                dest: w.to,
                sign: 1.0,
            });
            if cells[w.from].junction && cells[w.to].junction {
                adj[w.to].push(Hop {
                    wire: i,
                    dest: w.from,
                    sign: -1.0,
                });
            }
        }
        let (mut sources, mut generators, mut fuses) = (Vec::new(), Vec::new(), Vec::new());
        for (id, c) in cells.iter().enumerate() {
            if [
                c.energy,
                c.capacity,
                c.in_v,
                c.in_a,
                c.out_v,
                c.out_a,
                c.gen,
                c.fuel,
                c.value,
                c.carry,
                c.fuse,
                c.fuse_heat,
            ]
            .iter()
            .any(|&v| v < 0.0 || !v.is_finite())
                || c.fuse_heat > 1.0
                || (c.transformer && (c.in_v == 0.0 || c.out_v == 0.0))
            {
                return Err(format!("invalid power cell {id}"));
            }
            if c.gen > 0.0 {
                generators.push(id);
            }
            if c.fuse > 0.0 {
                fuses.push(id);
            }
            if !c.tripped && !c.transformer && c.out_v > 0.0 && c.out_a >= 1.0 {
                sources.push(Source {
                    id,
                    routes: routes(id, &adj, cells),
                    stock: 0.0,
                });
            }
        }
        spec.turn %= 1 << 30;
        Ok(Self {
            sources,
            generators,
            fuses,
            used: vec![0.0; cells.len()],
            spec,
        })
    }

    // Ordinary machines have a 1 A idle minimum. Their active limit is a
    // function of the current recipe, not of the order found during import.
    pub fn set_demand(&mut self, device: usize, eut: f64) {
        let c = &mut self.spec.cells[device];
        if c.recipe_amps && c.in_v > 0.0 {
            c.in_a = (2.0 * eut / c.in_v).floor() + 1.0;
        }
    }

    pub fn pulse(&mut self) {
        let PowerSpec {
            cells,
            wires,
            generated,
            lost,
            turn,
        } = &mut self.spec;
        let mut topology_changed = false;
        self.used.fill(0.0);
        for w in wires.iter_mut() {
            w.current = 0.0;
            w.signed_current = 0.0;
            w.flow = 0.0;
            w.lost = 0.0;
        }
        for &id in &self.generators {
            let c = &mut cells[id];
            let eu = c
                .gen
                .min(c.capacity - c.energy)
                .min(c.fuel * c.value + c.carry);
            if c.tripped || eu <= 0.0 {
                continue;
            }
            let units = if c.value > 0.0 {
                ((eu - c.carry) / c.value - 1e-10)
                    .ceil()
                    .max(0.0)
                    .min(c.fuel)
            } else {
                0.0
            };
            c.fuel -= units;
            c.carry = (c.carry + units * c.value - eu).max(0.0);
            c.energy += eu;
            *generated += eu;
        }
        // Do not relay an incoming packet a second time via a battery.
        for s in &mut self.sources {
            s.stock = cells[s.id].energy;
        }
        let n = self.sources.len();
        for k in 0..n {
            let src = &self.sources[(*turn + k) % n];
            let d = &cells[src.id];
            if d.tripped || src.stock < d.out_v || src.routes.is_empty() {
                continue;
            }
            let voltage = d.out_v;
            let mut left = d.out_a.min(src.stock / voltage).floor();
            let len = src.routes.len();
            let start = (*turn + k * len / n) % len;
            'path: for path in src.routes[start..].iter().chain(&src.routes[..start]) {
                if left <= 1e-9 || cells[src.id].tripped {
                    break;
                }
                let sink = &cells[path.sink];
                let room = sink.capacity - sink.energy;
                let input = sink.in_a - self.used[path.sink];
                if room <= 0.0 || input <= 0.0 || sink.tripped {
                    continue;
                }
                let (mut v, mut mult, mut limit) = (voltage, 1.0, left);
                let (mut converted, mut protected) = (false, false);
                for hop in &path.hops {
                    let w = &mut wires[hop.wire];
                    let c = &mut cells[hop.dest];
                    if w.burnt || c.tripped {
                        continue 'path;
                    }
                    if v > w.voltage {
                        w.burnt = true;
                    }
                    v -= w.loss;
                    let max_v = if c.fuse > 0.0 { 512.0 } else { c.in_v };
                    if w.burnt || ((!c.junction || c.fuse > 0.0) && v > max_v) {
                        topology_changed = true;
                        if !w.burnt {
                            c.tripped = true;
                        }
                        let fault = left.min(1.0);
                        cells[src.id].energy = (cells[src.id].energy - voltage * fault).max(0.0);
                        *lost += voltage * fault;
                        left -= fault;
                        continue 'path;
                    }
                    if v <= 0.0 {
                        continue 'path;
                    }
                    protected |= c.fuse > 0.0;
                    if c.transformer {
                        converted = true;
                        let ratio = c.out_v / c.in_v;
                        let amps = c.in_a.min(c.out_a * ratio) - self.used[hop.dest];
                        limit = limit.min(amps / mult);
                        if limit <= 0.0 {
                            continue 'path;
                        }
                        v *= ratio;
                        mult /= ratio;
                    }
                }
                let allowed = limit.min(input / mult);
                let packets = if converted {
                    allowed
                } else {
                    (allowed + 1e-9).floor()
                };
                let delivered = room.min(packets * v * mult);
                if delivered <= 0.0 {
                    continue;
                }
                let share = delivered / (v * mult);
                if protected {
                    let mut amps = share;
                    for hop in &path.hops {
                        let c = &mut cells[hop.dest];
                        if c.fuse > 0.0 && self.used[hop.dest] + amps >= 3.0 * c.fuse - 1e-7 {
                            topology_changed = true;
                            c.tripped = true;
                            c.fuse_heat = 0.0;
                            continue 'path;
                        }
                        if c.transformer {
                            amps /= c.out_v / c.in_v;
                        }
                    }
                }
                left -= if converted {
                    share
                } else {
                    (room / (v * mult)).ceil().min(packets)
                };
                cells[src.id].energy = (cells[src.id].energy - share * voltage).max(0.0);
                cells[path.sink].energy += delivered;
                *lost += (share * voltage - delivered).max(0.0);
                v = voltage;
                let mut amps = share;
                for hop in &path.hops {
                    let w = &mut wires[hop.wire];
                    w.current += amps;
                    w.signed_current += hop.sign * amps;
                    w.lost += w.loss * amps;
                    v -= w.loss;
                    w.flow += amps * v * 20.0;
                    self.used[hop.dest] += amps;
                    let c = &cells[hop.dest];
                    if c.transformer {
                        let ratio = c.out_v / c.in_v;
                        v *= ratio;
                        amps /= ratio;
                    }
                }
            }
        }
        for w in wires {
            if w.burnt {
                continue;
            }
            w.amp_heat = (w.amp_heat + w.current - w.amps).max(0.0);
            if w.amp_heat >= w.amps * 40.0 {
                w.burnt = true;
                topology_changed = true;
            }
        }
        for &id in &self.fuses {
            let c = &mut cells[id];
            if c.tripped {
                continue;
            }
            let ratio = self.used[id] / c.fuse;
            let rate = if ratio > 1.0 + 1e-7 {
                (ratio * ratio - 1.0) / 12.0
            } else {
                -0.125
            };
            c.fuse_heat = (c.fuse_heat + rate * 0.05).max(0.0);
            if c.fuse_heat >= 1.0 - 1e-12 {
                c.tripped = true;
                c.fuse_heat = 0.0;
                topology_changed = true;
            }
        }
        *turn = (*turn + 1) % (1 << 30);
        // Faults are exceptional. Recompile only when connectivity actually changes,
        // so alternate paths after a trip match the graph reconstructed on resume.
        if topology_changed {
            *self = Self::new(self.spec.clone()).expect("power graph was already validated");
        }
    }

    pub fn len(&self) -> usize {
        self.spec.cells.len()
    }
    pub fn energy(&self, i: usize) -> f64 {
        self.spec.cells[i].energy
    }
    pub fn draw(&mut self, i: usize, wanted: f64) -> f64 {
        let c = &mut self.spec.cells[i];
        if c.tripped || !wanted.is_finite() || wanted <= 0.0 {
            return 0.0;
        }
        let drawn = c.energy.min(wanted);
        c.energy -= drawn;
        drawn
    }
    pub fn feed_generator(&mut self, device: usize, n: u64, capacity: u64) -> u64 {
        let cell = &mut self.spec.cells[device];
        let accepted = n.min(capacity.saturating_sub(cell.fuel as u64));
        cell.fuel += accepted as f64;
        accepted
    }
    pub fn generated(&self) -> f64 {
        self.spec.generated
    }
    pub fn lost(&self) -> f64 {
        self.spec.lost
    }
    pub fn spec(&self) -> &PowerSpec {
        &self.spec
    }

    #[cfg(feature = "player")]
    #[allow(dead_code)] // Used by the save importer only.
    pub(crate) fn export_view(&self, original: &[serde_json::Value]) -> serde_json::Value {
        use serde_json::{json, Value};
        let mut view = json!({"turn":self.spec.turn,"wires":self.spec.wires});
        view["cells"] = Value::Array(
            self.spec
                .cells
                .iter()
                .enumerate()
                .map(|(i, c)| {
                    if original
                        .get(i)
                        .and_then(Value::as_object)
                        .is_some_and(|x| x.is_empty())
                    {
                        Value::Null
                    } else {
                        json!({"tripped":c.tripped,"fuseHeat":c.fuse_heat,"energy":c.energy,
                    "fuel":c.fuel,"carry":c.carry})
                    }
                })
                .collect(),
        );
        view
    }

    pub fn snapshot(&self) -> serde_json::Value {
        serde_json::json!(self.spec)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};

    fn grid(cells: Value, pairs: &[(usize, usize)], loss: f64) -> Grid {
        let wires: Vec<_> = pairs
            .iter()
            .map(|(a, b)| {
                json!({
                    "from":a,"to":b,"loss":loss,"voltage":128,"amps":4
                })
            })
            .collect();
        Grid::new(serde_json::from_value(json!({"cells":cells,"wires":wires})).unwrap()).unwrap()
    }

    #[test]
    fn bounded_fuel_carry_and_resume() {
        let mut g = grid(
            json!([
                {"gen":32,"fuel":1,"value":95,"capacity":128,"outV":32,"outA":1},
                {"inV":32,"inA":1,"capacity":200}
            ]),
            &[(0, 1)],
            1.0,
        );
        g.pulse();
        assert_eq!(g.energy(1), 31.0);
        assert_eq!(g.spec.cells[0].carry, 63.0);
        let mut resumed = Grid::new(serde_json::from_value(g.snapshot()).unwrap()).unwrap();
        for _ in 0..8 {
            g.pulse();
            resumed.pulse();
        }
        assert_eq!(g.snapshot(), resumed.snapshot());
        assert_eq!(g.generated(), 95.0);
        assert_eq!(g.lost(), 2.0);
        let drawn = g.draw(1, 100.0);
        assert_eq!(drawn, 62.0);
        assert_eq!(drawn + g.energy(0) + g.lost(), g.generated());
    }

    #[test]
    fn battery_never_relays_new_charge_in_same_pulse() {
        let mut g = grid(
            json!([
                {"energy":32,"outV":32,"outA":1},
                {"inV":32,"inA":1,"outV":32,"outA":1,"capacity":64},
                {"inV":32,"inA":1,"capacity":16}
            ]),
            &[(0, 1), (1, 2)],
            0.0,
        );
        g.pulse();
        assert_eq!((g.energy(1), g.energy(2)), (32.0, 0.0));
        g.pulse();
        assert_eq!((g.energy(1), g.energy(2)), (16.0, 16.0));
        assert_eq!(g.spec.wires[1].current, 0.5);
    }

    #[test]
    fn passive_branch_rotates_sinks_and_respects_reverse_link() {
        let mut g = grid(
            json!([
                {"energy":64,"outV":32,"outA":1},{"junction":true},{"junction":true},
                {"inV":32,"inA":1,"capacity":80},{"inV":32,"inA":1,"capacity":80}
            ]),
            &[(0, 1), (2, 1), (2, 3), (2, 4)],
            1.0,
        );
        g.pulse();
        assert_eq!(g.spec.wires[1].signed_current, -1.0);
        assert_eq!((g.energy(3), g.energy(4)), (29.0, 0.0));
        g.pulse();
        assert_eq!((g.energy(3), g.energy(4), g.lost()), (29.0, 29.0, 6.0));
    }

    #[test]
    fn winding_ratio_converts_current_and_voltage_after_cable_loss() {
        let mut g = grid(
            json!([
                {"energy":128,"outV":128,"outA":1},
                {"transformer":true,"inV":128,"inA":1,"outV":32,"outA":4},
                {"inV":32,"inA":2,"capacity":500}
            ]),
            &[(0, 1), (1, 2)],
            1.0,
        );
        g.pulse();
        assert_eq!((g.energy(0), g.energy(2), g.lost()), (64.0, 61.5, 2.5));
        assert_eq!(
            (g.spec.wires[0].current, g.spec.wires[1].current),
            (0.5, 2.0)
        );
    }

    #[test]
    fn fuse_trips_before_surge_or_after_thermal_overload() {
        let mut g = grid(
            json!([
                {"energy":10000,"outV":32,"outA":3},{"junction":true,"fuse":1},
                {"inV":32,"inA":3,"capacity":10000}
            ]),
            &[(0, 1), (1, 2)],
            0.0,
        );
        let mut slow = g.clone();
        g.pulse();
        assert!(g.spec.cells[1].tripped);
        assert_eq!(g.energy(0), 10000.0);
        slow.spec.cells[0].out_a = 2.0;
        for _ in 0..79 {
            slow.pulse();
        }
        assert!(!slow.spec.cells[1].tripped);
        slow.pulse();
        assert!(slow.spec.cells[1].tripped);
        slow.pulse();
        assert_eq!(slow.energy(2), 80.0 * 64.0);
    }

    #[test]
    fn outage_rebuilds_alternate_branch_identically_on_resume() {
        let mut g = grid(
            json!([
                {"energy":96,"outV":32,"outA":1},{"junction":true},{"junction":true},
                {"inV":32,"inA":1,"capacity":256}
            ]),
            &[(0, 1), (0, 2), (2, 1), (1, 3)],
            0.0,
        );
        g.spec.wires[0].voltage = 16.0;
        g.pulse();
        let mut resumed = Grid::new(serde_json::from_value(g.snapshot()).unwrap()).unwrap();
        g.pulse();
        resumed.pulse();
        assert_eq!(g.snapshot(), resumed.snapshot());
        assert_eq!((g.energy(0), g.energy(3), g.lost()), (32.0, 32.0, 32.0));
    }

    #[test]
    fn overvoltage_consumes_one_fault_packet_and_isolates_wire() {
        let mut g = grid(
            json!([
                {"energy":256,"outV":128,"outA":1},{"inV":128,"inA":1,"capacity":256}
            ]),
            &[(0, 1)],
            0.0,
        );
        g.spec.wires[0].voltage = 32.0;
        g.pulse();
        g.pulse();
        assert!(g.spec.wires[0].burnt);
        assert_eq!((g.energy(0), g.energy(1), g.lost()), (128.0, 0.0, 128.0));
    }
}
