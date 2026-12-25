use super::player::{cpu_model, median, memory, TICKS, WINDOW};
use serde_json::{json, Value};
use std::{collections::VecDeque, time::Duration};
#[derive(Default)]
pub(super) struct Metrics {
    pub cursor: u64,
    pub max_lag: u64,
    pub lag: u64,
    pub commands: Duration,
    pub paid: u64,
    pub snapshots: Duration,
    pub completed: u64,
    factory: Duration,
    sim: Duration,
    batches: u64,
    windows: VecDeque<(f64, f64, u64)>,
    overruns: u64,
}
impl Metrics {
    pub fn tick(&mut self, n: u64, core: Duration, sim: Duration, show: bool) {
        self.cursor += 1;
        self.factory += core;
        self.sim += sim;
        self.batches += n;
        self.completed += n;
        if self.cursor.is_multiple_of(TICKS) {
            let f = self.factory.as_secs_f64() * 1000.;
            let s = self.sim.as_secs_f64() * 1000.;
            if self.windows.len() == WINDOW {
                self.windows.pop_front();
            }
            self.windows.push_back((f, s, self.batches));
            if s > 4000. {
                self.overruns += 1
            }
            if show {
                println!("{:>6} s  工厂 {f:>9.3} ms ({:.4}%)  模拟 {s:>9.3} ms ({:.4}%)  完成 {} 批  落后 {} tick",self.cursor/20,f/40.,s/40.,self.batches,self.lag)
            }
            self.factory = Duration::ZERO;
            self.sim = Duration::ZERO;
            self.batches = 0;
        }
    }
    pub fn report(&self) -> Value {
        let f: Vec<_> = self.windows.iter().map(|r| r.0).collect();
        let s: Vec<_> = self.windows.iter().map(|r| r.1).collect();
        let batches: Vec<_> = self.windows.iter().map(|r| r.2).collect();
        let middle = |a: &[f64]| if a.is_empty() { 0. } else { median(a) };
        let ram = memory();
        json!({
            "reportVersion":2,"live":true,"ticks":TICKS,"elapsedTicks":self.cursor,"rounds":self.cursor/TICKS,
            "samplesMs":f,"batches":batches,"medianMs":middle(&f),"maxMs":f.iter().copied().fold(0.,f64::max),
            "factoryMs":middle(&f),"simulationMs":middle(&s),"simulationSamplesMs":s,
            "load":middle(&s)/40.,"factoryLoad":middle(&f)/40.,"simulationLoad":middle(&s)/40.,"overruns":self.overruns,
            "lagTicks":self.lag,"maxLagTicks":self.max_lag,"paidTicks":self.paid,
            "commandMs":self.commands.as_secs_f64()*1000.,"snapshotMs":self.snapshots.as_secs_f64()*1000.,
            "cpu":cpu_model(),"workingSetBytes":ram.map(|r|r.0),"peakWorkingSetBytes":ram.map(|r|r.1)
        })
    }
}
