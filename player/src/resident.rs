//! Trusted local NDJSON interface. Commands are serialized; EOF releases all worlds.
use crate::factory::{Factory, Plan};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::io::{self, BufRead, Write};
use std::time::Instant;

const FORMAT: &str = "gtidle-native-v1";
const MAX_WORLDS: usize = 512;
const MAX_TICKS: u32 = 1200; // keep individual catch-up commands bounded
const MAX_LINE: u64 = 64 * 1024 * 1024;

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Checkpoint<T = Value> {
    format: String,
    binding: String,
    ticks: u64,
    factory: T,
}

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase", deny_unknown_fields)]
enum Command {
    Load {
        id: String,
        binding: String,
        plan: Box<Plan>,
    },
    Restore {
        id: String,
        binding: String,
        checkpoint: Checkpoint,
    },
    Fork {
        id: String,
        targets: Vec<String>,
    },
    Advance {
        ids: Vec<String>,
        ticks: u32,
        expected: Option<u64>,
    },
    Checkpoint {
        id: String,
    },
    Snapshot {
        id: String,
    },
    Release {
        id: String,
    },
    Stats,
}

#[derive(Clone)]
struct World {
    binding: String,
    ticks: u64,
    factory: Factory,
}

#[derive(Default)]
struct Host {
    worlds: HashMap<String, World>,
}

impl Host {
    fn get(&self, id: &str) -> Result<&World, String> {
        self.worlds
            .get(id)
            .ok_or_else(|| format!("unknown world: {id}"))
    }

    fn check_new(&self, id: &str) -> Result<(), String> {
        if id.is_empty() || id.len() > 128 {
            return Err("invalid world id".into());
        }
        if self.worlds.contains_key(id) {
            return Err("duplicate world".into());
        }
        if self.worlds.len() >= MAX_WORLDS {
            return Err("world limit exceeded".into());
        }
        Ok(())
    }

    // The NDJSON envelope must not rebuild the checkpoint as a serde_json::Value.
    fn reply(&mut self, cmd: Command, buf: &mut Vec<u8>) -> Result<(), String> {
        #[derive(Serialize)]
        struct Success<T> {
            result: T,
        }
        if let Command::Checkpoint { id } = cmd {
            let w = self.get(&id)?;
            let point = Checkpoint {
                format: FORMAT.to_owned(),
                binding: w.binding.clone(),
                ticks: w.ticks,
                factory: w.factory.checkpoint(),
            };
            serde_json::to_writer(buf, &Success { result: point })
        } else {
            let result = self.execute(cmd)?;
            serde_json::to_writer(buf, &Success { result })
        }
        .map_err(|e| e.to_string())
    }

    fn execute(&mut self, cmd: Command) -> Result<Value, String> {
        match cmd {
            Command::Stats => {
                Ok(json!({"pid":std::process::id(),"worlds":self.worlds.len(),"format":FORMAT}))
            }
            Command::Load { id, binding, plan } => {
                self.check_new(&id)?;
                if binding.len() != 64 || !binding.bytes().all(|b| b.is_ascii_hexdigit()) {
                    return Err("invalid binding".into());
                }
                let factory = Factory::new(*plan)?;
                self.worlds.insert(
                    id,
                    World {
                        binding,
                        ticks: 0,
                        factory,
                    },
                );
                Ok(json!({"ticks":0}))
            }
            Command::Restore {
                id,
                binding,
                checkpoint: c,
            } => {
                self.check_new(&id)?;
                if c.format != FORMAT || binding != c.binding || binding.len() != 64 {
                    return Err("checkpoint format or binding mismatch".into());
                }
                let factory = Factory::restore(c.factory)?;
                self.worlds.insert(
                    id,
                    World {
                        binding,
                        ticks: c.ticks,
                        factory,
                    },
                );
                Ok(json!({"ticks":c.ticks}))
            }
            Command::Fork { id, targets } => {
                if targets.is_empty() || self.worlds.len() + targets.len() > MAX_WORLDS {
                    return Err("invalid fork size".into());
                }
                let mut seen = HashSet::new();
                for key in &targets {
                    self.check_new(key)?;
                    if !seen.insert(key) {
                        return Err("duplicate target".into());
                    }
                }
                let ticks = self.get(&id)?.ticks;
                for key in targets {
                    let world = self.get(&id)?.clone();
                    self.worlds.insert(key, world);
                }
                Ok(json!({"ticks":ticks,"worlds":self.worlds.len()}))
            }
            Command::Advance {
                ids,
                ticks,
                expected,
            } => {
                if ids.is_empty() || ids.len() > MAX_WORLDS || !(1..=MAX_TICKS).contains(&ticks) {
                    return Err("invalid advance size".into());
                }
                // Validate the entire batch first; a bad tail must not advance a prefix.
                let mut seen = HashSet::new();
                for id in &ids {
                    let w = self.get(id)?;
                    if !seen.insert(id) {
                        return Err("duplicate target".into());
                    }
                    if expected.is_some_and(|n| w.ticks != n) {
                        return Err("stale tick cursor".into());
                    }
                    if w.ticks > (1u64 << 53) - 1 - ticks as u64 {
                        return Err("tick cursor overflow".into());
                    }
                }
                let start = Instant::now();
                let mut completed = 0;
                let mut cursors = Vec::with_capacity(ids.len());
                for id in &ids {
                    let w = self.worlds.get_mut(id).unwrap();
                    completed += w.factory.advance(ticks);
                    w.ticks += ticks as u64;
                    cursors.push(w.ticks);
                }
                Ok(
                    json!({"cursors":cursors,"completed":completed,"nativeMs":start.elapsed().as_secs_f64()*1000.0}),
                )
            }
            Command::Checkpoint { .. } => unreachable!("streamed in reply"),
            Command::Snapshot { id } => {
                let w = self.get(&id)?;
                Ok(
                    json!({"binding":w.binding,"ticks":w.ticks,"first":w.factory.summary(),"snapshot":w.factory.snapshot()}),
                )
            }
            Command::Release { id } => {
                let w = self.worlds.remove(&id).ok_or("unknown world")?;
                Ok(json!({"ticks":w.ticks,"worlds":self.worlds.len()}))
            }
        }
    }
}

pub fn serve() -> io::Result<()> {
    use std::io::Read;
    let mut input = io::stdin().lock();
    let mut output = io::BufWriter::new(io::stdout().lock());
    let mut host = Host::default();
    let mut line = Vec::new();
    let mut buf = Vec::new();
    loop {
        line.clear();
        buf.clear();
        let n = input
            .by_ref()
            .take(MAX_LINE + 1)
            .read_until(b'\n', &mut line)?;
        if n == 0 {
            break;
        }
        let response = if n as u64 > MAX_LINE {
            if !line.ends_with(b"\n") {
                input.skip_until(b'\n')?;
            }
            Err("request too large".to_owned())
        } else {
            serde_json::from_slice(&line)
                .map_err(|e| e.to_string())
                .and_then(|cmd| host.reply(cmd, &mut buf))
        };
        if let Err(error) = response {
            buf.clear();
            serde_json::to_writer(&mut buf, &json!({"error":error}))?;
        }
        output.write_all(&buf)?;
        output.write_all(b"\n")?;
        output.flush()?;
    }
    Ok(())
}
