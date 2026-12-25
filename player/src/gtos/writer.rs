//! A single writer owns the last *durable* byte generation. The simulation
//! never shares mutable state with it. One outstanding snapshot bounds memory.
use super::*;
use std::{
    sync::{mpsc, Arc},
    thread,
    time::{Duration, Instant},
};

struct Snapshot {
    revision: u64,
    state: V,
}

pub(super) struct Writer {
    tx: Option<mpsc::SyncSender<Snapshot>>,
    ack: mpsc::Receiver<Result<(u64, Duration)>>,
    thread: Option<thread::JoinHandle<()>>,
    pending: Option<u64>,
    error: Option<String>,
    pub durable: u64,
    pub writes: u64,
    pub time: Duration,
}

impl Writer {
    pub fn start(path: PathBuf, original: Option<Vec<u8>>, db: Arc<V>) -> Result<Self> {
        let (tx, rx) = mpsc::sync_channel::<Snapshot>(1);
        let (done, ack) = mpsc::channel();
        let thread = thread::Builder::new()
            .name("save-worker".into())
            .spawn(move || {
                let mut original = original;
                while let Ok(Snapshot { revision, state }) = rx.recv() {
                    let start = Instant::now();
                    let result = validate::encode(&state, &db).and_then(|bytes| {
                        if let Some(old) = original.as_deref() {
                            save_file::commit(&path, old, &bytes)?;
                        } else {
                            save_file::publish_new(&path, &bytes)?;
                        }
                        original = Some(bytes);
                        Ok((revision, start.elapsed()))
                    });
                    let failed = result.is_err();
                    if done.send(result).is_err() || failed {
                        break;
                    }
                }
            })
            .map_err(|e| format!("无法启动保存线程：{e}"))?;
        Ok(Self {
            tx: Some(tx),
            ack,
            thread: Some(thread),
            pending: None,
            error: None,
            durable: 0,
            writes: 0,
            time: Duration::ZERO,
        })
    }

    /// Fail closed. After a conflict no subsequent save may overwrite the file.
    pub fn poll(&mut self, block: bool) -> Result<()> {
        if let Some(e) = &self.error {
            return Err(e.clone());
        }
        let Some(expected) = self.pending else {
            return Ok(());
        };
        let result = if block {
            self.ack.recv().ok()
        } else {
            match self.ack.try_recv() {
                Ok(v) => Some(v),
                Err(mpsc::TryRecvError::Empty) => return Ok(()),
                Err(mpsc::TryRecvError::Disconnected) => None,
            }
        };
        self.pending = None;
        match result {
            Some(Ok((rev, elapsed))) if rev == expected && rev > self.durable => {
                self.durable = rev;
                self.writes += 1;
                self.time += elapsed;
                Ok(())
            }
            other => {
                let error = match other {
                    Some(Err(e)) => e,
                    _ => "保存线程停止或版本确认错误".into(),
                };
                self.error = Some(error.clone());
                Err(error)
            }
        }
    }

    pub fn submit(&mut self, revision: u64, state: V, barrier: bool) -> Result<()> {
        self.poll(true)?;
        if revision <= self.durable {
            return Err("拒绝回写旧版本".into());
        }
        self.tx
            .as_ref()
            .unwrap()
            .send(Snapshot { revision, state })
            .map_err(|_| "保存线程已停止")?;
        self.pending = Some(revision);
        if barrier {
            self.poll(true)?
        }
        Ok(())
    }
}

impl Drop for Writer {
    fn drop(&mut self) {
        drop(self.tx.take());
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn ordered_ack_conflict_is_terminal() {
        let db = Arc::new(catalog().unwrap());
        let path = std::env::temp_dir().join(format!(
            "unified-writer-{}-{}.json",
            std::process::id(),
            now()
        ));
        let mut writer = Writer::start(path.clone(), None, db.clone()).unwrap();
        let mut s = db["initial"].clone();
        writer.submit(1, s.clone(), true).unwrap();
        s["foreign"] = json!(42);
        writer.submit(2, s.clone(), false).unwrap();
        s["foreign"] = json!(43);
        writer.submit(3, s.clone(), true).unwrap();
        assert_eq!(writer.durable, 3);
        assert_eq!(writer.writes, 3);
        assert_eq!(validate::decode(&fs::read(&path).unwrap(), &db).unwrap(), s);
        assert!(writer.submit(1, s.clone(), true).is_err());
        fs::write(&path, b"external change").unwrap();
        writer.submit(4, s.clone(), false).unwrap();
        assert!(writer.poll(true).is_err());
        assert!(writer.submit(5, s, true).is_err());
        assert_eq!(writer.durable, 3);
        assert_eq!(fs::read(&path).unwrap(), b"external change");
        fs::remove_file(path).unwrap();
    }
}
