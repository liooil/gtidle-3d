//! Batch host. JSON is only used at the load/checkpoint boundary.
mod boiler;
mod factory;
mod power;
mod resident;
mod stock;

use factory::{Factory, Plan};
use serde::Deserialize;
use serde_json::json;
use std::time::Instant;

#[derive(Deserialize)]
struct Request {
    plan: Plan,
    ticks: u32,
    copies: usize,
    rounds: usize,
    warmup: usize,
    snapshot: bool,
}

fn main() -> Result<(), String> {
    if std::env::args().nth(1).as_deref() == Some("--resident") {
        return resident::serve().map_err(|e| e.to_string());
    }
    let t = Instant::now();
    let request: Request =
        serde_json::from_reader(std::io::stdin().lock()).map_err(|e| e.to_string())?;
    let Request {
        plan,
        ticks,
        copies,
        rounds,
        warmup,
        snapshot,
    } = request;
    if !(1..=512).contains(&copies)
        || !(1..=10000).contains(&rounds)
        || warmup > 1000
        || ticks == 0
        || ticks > 1_728_000
    {
        return Err("invalid batch size, steps or rounds".into());
    }
    let first = Factory::new(plan)?;
    let mut worlds = vec![first; copies];
    let setup_ms = t.elapsed().as_secs_f64() * 1000.;
    let mut samples = Vec::with_capacity(rounds);
    let mut batches = Vec::with_capacity(rounds);
    // Warm up on a scratch world; do not drain the actual sample before measuring.
    if warmup > 0 {
        let mut scratch = worlds[0].clone();
        for _ in 0..warmup {
            scratch.advance(ticks);
        }
        std::hint::black_box(scratch);
    }
    for _ in 0..rounds {
        let t = Instant::now();
        let mut completed = 0;
        for world in &mut worlds {
            completed += world.advance(ticks);
        }
        samples.push(t.elapsed().as_secs_f64() * 1000.);
        batches.push(completed);
    }
    let t = Instant::now();
    let checkpoint = snapshot.then(|| worlds[0].snapshot());
    let checkpoint_ms = t.elapsed().as_secs_f64() * 1000.;
    let report = json!({"setupMs":setup_ms,"samplesMs":samples,"batches":batches,
        "first": worlds[0].summary(),"snapshot":checkpoint,"checkpointMs":checkpoint_ms});
    serde_json::to_writer(std::io::stdout().lock(), &report).map_err(|e| e.to_string())
}
