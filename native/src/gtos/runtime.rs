//! One owner for terminal input, scripts and unattended simulation.
use super::{
    clock::Clock,
    metrics::Metrics,
    player::{self, Options},
    world::World,
    writer::Writer,
    *,
};
use std::{
    sync::{mpsc, Arc},
    thread,
    time::{Duration, Instant},
};

struct Engine<'a> {
    world: World<'a>,
    clock: Clock,
    epoch: Instant,
    stamp: u64,
    fixed: bool,
    writer: Option<Writer>,
    revision: u64,
    submitted: u64,
    period: Duration,
    next_save: Duration,
    metrics: Metrics,
    show: bool,
    faulted: bool,
}

fn project<'a>(world: &World<'a>, clock: Clock, stamp: u64, fixed: bool) -> Result<Game<'a>> {
    let mut g = world.snapshot()?;
    let mark = stamp.saturating_add(if fixed {
        0
    } else {
        clock.wall.as_millis() as u64
    });
    g.s["last"] = json!(mark);
    g.s["timeBottle"]["seenAt"] = json!(num(&g.s["timeBottle"]["seenAt"]).max(mark));
    g.s["nativeFactoryTickRemainder"] = json!(clock.fraction());
    g.s["nativeActionRng"] = json!(g.rng);
    g.s["nativeClockVersion"] = json!(1);
    Ok(g)
}

impl<'a> Engine<'a> {
    fn open(o: &Options, path: PathBuf, db: &'a Arc<V>) -> Result<Self> {
        let original = if o.new {
            None
        } else {
            Some(player::read_save(&path)?)
        };
        let mut s = match &original {
            None => {
                let mut s = db["initial"].clone();
                s["nativeStarter"] = json!(balance::STARTER);
                s
            }
            Some(raw) => validate::decode(raw, db)?,
        };
        let stamp = o.fixed.unwrap_or_else(now);
        if s.get("nativeClockVersion").is_some_and(|x| x != 1) {
            return Err("无法识别的单机时钟版本".into());
        }
        // An old factory export has no trustworthy online/idle boundary.
        // Do not grant a second reward for an unknown period of production.
        let legacy = s.get("nativeClockVersion").is_none()
            && s.get("nativeRecipeRng").is_some()
            && s.get("nativeActionRng").is_none()
            && s.get("nativeStarter").is_none();
        if o.new || legacy {
            if legacy {
                eprintln!("旧工厂档无法区分历史生产与离线间隔，本次保留已有瓶秒，不补发未知间隔。");
            }
            s["last"] = json!(stamp);
            s["timeBottle"]["seenAt"] = json!(if o.new {
                stamp
            } else {
                stamp.max(num(&s["timeBottle"]["seenAt"]))
            });
        }
        let saved = s
            .get("nativeActionRng")
            .and_then(V::as_u64)
            .map(|v| v as u32);
        // Only fixed-time development replays may explicitly reset a stream.
        let rng = if DEV && o.fixed.is_some() {
            o.seed.or(saved)
        } else {
            saved.or(o.seed)
        };
        let rng = rng.unwrap_or(if o.new { stamp as u32 } else { 0x5eed1234 });
        let clock = Clock::restore(real(&s["nativeFactoryTickRemainder"]));
        let dim = if PRE2 { st(&s["orbit"]["playerPlanet"]).to_owned() } else { "overworld".into() };
        let mut g = Game {
            db,
            s,
            dim,
            rng,
        };
        g.login(stamp);
        g.s["nativeActionRng"] = json!(rng);
        g.s["nativeClockVersion"] = json!(1);
        let world = World::build(g)?;
        let writer = if o.read_only {
            None
        } else {
            Some(Writer::start(path, original, db.clone())?)
        };
        let period = Duration::from_secs(o.interval);
        let mut engine = Self {
            world,
            clock,
            epoch: Instant::now(),
            stamp,
            fixed: o.fixed.is_some(),
            writer,
            revision: 0,
            submitted: 0,
            period,
            next_save: period,
            metrics: Metrics::default(),
            faulted: false,
            show: o.no_repl && !o.json,
        };
        if o.new {
            engine.revision = 1;
            engine.save(true)?;
        }
        engine.epoch = Instant::now();
        Ok(engine)
    }

    fn snapshot(&self) -> Result<Game<'a>> {
        project(&self.world, self.clock, self.stamp, self.fixed)
    }
    fn save(&mut self, barrier: bool) -> Result<()> {
        if self.writer.is_none() {
            return Ok(());
        }
        if self.revision > self.submitted {
            let start = Instant::now();
            let state = self.snapshot()?.s;
            self.metrics.snapshots += start.elapsed();
            self.writer
                .as_mut()
                .unwrap()
                .submit(self.revision, state, barrier)?;
            self.submitted = self.revision;
            if self.show {
                println!(
                    "{} · 进度 {:.2} 秒",
                    if barrier {
                        "已回写"
                    } else {
                        "已提交保存请求"
                    },
                    self.clock.wall.as_secs_f64()
                )
            }
        } else if barrier {
            self.writer.as_mut().unwrap().poll(true)?
        }
        Ok(())
    }
    fn poll(&mut self) -> Result<()> {
        if let Some(w) = self.writer.as_mut() {
            w.poll(false)?
        }
        Ok(())
    }

    // No callback may advance a partial subsystem or cross a command boundary.
    fn advance_to(&mut self, at: Duration) -> Result<()> {
        self.poll()?;
        let due = self.clock.due(at);
        self.metrics.max_lag = self.metrics.max_lag.max(due.saturating_sub(1));
        for remaining in (0..due).rev() {
            let start = Instant::now();
            let (batches, core) = self
                .world
                .step_one_tick()
                .inspect_err(|_| self.faulted = true)?;
            let elapsed = start.elapsed();
            let boundary = self.clock.next_tick();
            self.clock.consume(boundary);
            self.revision += 1;
            self.metrics.lag = remaining;
            self.metrics.tick(batches, core, elapsed, self.show);
            if self.clock.wall >= self.next_save {
                self.next_save += self.period;
                self.save(false)?;
            }
            if remaining % 80 == 0 {
                self.poll()?;
            }
        }
        if at > self.clock.wall {
            // The sub-tick remainder is part of the durable world too.
            self.clock.consume(at);
            self.revision += 1;
        }
        if self.clock.wall >= self.next_save {
            self.next_save += self.period;
            self.save(false)?;
        }
        Ok(())
    }

    fn run_until(&mut self, target: Duration, condition: Option<&str>) -> Result<()> {
        loop {
            if let Some(q) = condition {
                let g = self.snapshot()?;
                let (f, i) = g.resolve(q)?;
                if f != "devices" {
                    return Err("order-complete 需要设备".into());
                }
                let d = &g.s[f][i];
                if d["order"].is_null()
                    && d["active"].is_null()
                    && arr(&d["queue"]).is_empty()
                    && d["pendingOrder"].is_null()
                    && d["groupOrder"].is_null()
                    && !arr(&g.s["jobs"])
                        .iter()
                        .any(|j| id_in(&j["machines"], st(&d["id"])))
                {
                    return Ok(());
                }
            }
            if self.clock.wall >= target {
                return if condition.is_some() {
                    Err("@until 等待订单超时".into())
                } else {
                    Ok(())
                };
            }
            if player::stopped() {
                return Ok(());
            }
            let deadline = self.clock.next_tick().min(self.next_save).min(target);
            thread::sleep(deadline.saturating_sub(self.epoch.elapsed()));
            self.advance_to(deadline)?;
        }
    }

    fn transaction(&mut self, tokens: &[String]) -> Result<String> {
        let before = self.snapshot()?;
        let mut next = before.clone();
        let mut clock = self.clock;
        let mut paid = 0;
        let word = tokens[0].to_lowercase();
        let output = if matches!(word.as_str(), "speed" | "加速" | "速度" | "时间之瓶")
            && tokens.len() == 2
            && matches!(tokens[1].as_str(), "on" | "开启" | "使用")
        {
            if self.writer.is_none() {
                return Err("只读会话不能修改存档".into());
            }
            let balance = real(&next.s["timeBottle"]["seconds"]);
            if balance <= 0. {
                return Err("空瓶，无法加速".into());
            }
            next.debit(balance, false)?;
            paid = clock.extra(Duration::from_secs_f64(balance));
            let mut fork = World::build(next)?;
            // Keep the published world live during long speculative work.
            // Only the uncharged world may reach periodic snapshots before
            // the transaction succeeds. Poll independently of save cadence.
            let mut checkpoint = self.epoch.elapsed() + Duration::from_secs(1);
            for i in 0..paid {
                if i % 128 == 0 {
                    if player::stopped() {
                        return Err("加速已取消，未扣瓶秒".into());
                    }
                    if !self.fixed && self.epoch.elapsed() >= checkpoint {
                        self.advance_to(checkpoint)?;
                        checkpoint += Duration::from_secs(1);
                    }
                }
                fork.step_one_tick()?;
            }
            // The candidate replaces the original instead of adding its
            // counters. Account for the same wall pulses once on this branch.
            for _ in 0..clock.consume(self.clock.wall) {
                fork.step_one_tick()?;
            }
            if player::stopped() {
                return Err("加速已取消，未扣瓶秒".into());
            }
            next = project(&fork, clock, self.stamp, self.fixed)?;
            format!(
                "游戏 {} 秒  推进 {balance} 秒",
                next.s["environment"]["elapsed"]
            )
        } else {
            let output = next.execute(tokens, self.writer.is_none())?;
            if DEV {
                clock.restore_phase(real(&next.s["nativeFactoryTickRemainder"]));
            }
            output
        };
        if next.s == before.s && next.rng == before.rng {
            self.world.set_dim(next.dim);
            return Ok(output);
        }
        let writer = self.writer.as_mut().ok_or("只读会话不能修改存档")?;
        let debit =
            real(&before.s["timeBottle"]["seconds"]) - real(&next.s["timeBottle"]["seconds"]);
        let allowance =
            num(&before.s["nativeStarter"]).saturating_sub(num(&next.s["nativeStarter"]));
        let mut output = output;
        if debit > 0. || allowance > 0 {
            output += &format!(
                "\n耗瓶 {debit} 秒  开局额度消耗 {allowance}  余瓶 {} 秒",
                next.s["timeBottle"]["seconds"]
            );
        }
        next.s["nativeActionRng"] = json!(next.rng);
        let candidate = World::build(next)?;
        let state = project(&candidate, clock, self.stamp, self.fixed)?.s;
        writer.submit(self.revision + 1, state, true)?;
        self.world = candidate;
        self.clock = clock;
        self.revision += 1;
        self.submitted = self.revision;
        self.metrics.paid += paid;
        Ok(output)
    }

    fn save_command(&mut self) -> Result<String> {
        if self.writer.is_none() {
            return Err("只读会话不能保存".into());
        }
        // Login may have credited offline time or migrated an old clock.
        // Keep zero-tick queries non-writing, but publish that initial projection
        // on explicit save. Further saves only wait for the existing revision.
        if self.revision == 0 {
            self.revision = 1;
        }
        let before = self.writer.as_ref().map_or(0, |w| w.writes);
        self.save(true)?;
        let writes = self.writer.as_ref().map_or(0, |w| w.writes);
        if self.period != Duration::MAX {
            self.next_save = self.clock.wall + self.period;
        }
        Ok(if writes > before {
            format!("已保存 · 游戏 {:.2} 秒", self.clock.wall.as_secs_f64())
        } else {
            format!(
                "当前进度已在磁盘 · 游戏 {:.2} 秒",
                self.clock.wall.as_secs_f64()
            )
        })
    }

    fn autosave_command(&mut self, tokens: &[String]) -> Result<String> {
        if tokens.len() > 2 {
            return Err("用法：autosave [秒|off]".into());
        }
        if tokens.len() == 1 {
            if self.writer.is_none() {
                return Ok("只读会话：自动保存关闭".into());
            }
            if self.period == Duration::MAX {
                return Ok("自动保存已关闭（退出仍补存）".into());
            }
            let left = self.next_save.saturating_sub(self.clock.wall);
            return Ok(format!(
                "自动保存每 {} 秒（本次运行），约 {:.1} 秒后下次保存",
                self.period.as_secs(),
                left.as_secs_f64()
            ));
        }
        if self.writer.is_none() {
            return Err("只读会话不能修改自动保存".into());
        }
        if tokens[1].eq_ignore_ascii_case("off") {
            self.period = Duration::MAX;
            self.next_save = Duration::MAX;
            return Ok("自动保存已关闭（本次运行），退出仍补存".into());
        }
        let seconds = quantity(&tokens[1], 1, 86400)?;
        self.period = Duration::from_secs(seconds);
        self.next_save = self.clock.wall + self.period;
        Ok(format!("自动保存已设为每 {} 秒（本次运行）", seconds))
    }

    fn line(&mut self, line: &str, script: bool) -> Result<bool> {
        let line = line.trim_start_matches('\u{feff}').trim();
        if line.is_empty() || line.starts_with('#') {
            return Ok(true);
        }
        let tokens = words(line)?;
        let name = tokens.first().ok_or("请输入命令")?.as_str();
        if matches!(name, "quit" | "exit" | "退出") {
            return Ok(false);
        }
        if name == "save" {
            println!("{}", self.save_command()?);
            return Ok(true);
        }
        if name == "autosave" {
            println!("{}", self.autosave_command(&tokens)?);
            return Ok(true);
        }
        if name.starts_with('@') {
            if !script {
                return Err("调度指令仅用于 --script 或 -c".into());
            }
            let (seconds, condition) = match name {
                "@after" if tokens.len() == 2 => (&tokens[1], None),
                "@until" if tokens.len() == 4 && tokens[1] == "order-complete" => {
                    (&tokens[3], Some(tokens[2].as_str()))
                }
                _ => return Err("用法：@after 秒 或 @until order-complete 设备 超时秒".into()),
            };
            let dt = seconds
                .strip_suffix('s')
                .unwrap_or(seconds)
                .parse::<f64>()
                .ok()
                .filter(|n| (0.000001..=86400.).contains(n))
                .ok_or("等待时间应为正数，最多 86400 秒")?;
            self.run_until(self.clock.wall + Duration::from_secs_f64(dt), condition)?;
            return Ok(true);
        }
        let start = Instant::now();
        let result = self.transaction(&tokens);
        self.metrics.commands += start.elapsed();
        println!("{}", result?);
        Ok(true)
    }

    // Coalesce disk commits for same-instant development scripts without
    // factory edits. Each command still spends items, durability and bottle
    // time through execute(). If any command rejects before publication,
    // use the normal per-line path to retain the successful prefix.
    fn inventory_batch(&mut self, text: &str) -> Result<bool> {
        if !PRE2 || !DEV || !self.fixed || self.writer.is_none() {
            return Ok(false);
        }
        let lines: Vec<_> = text.lines().collect();
        if !(2..=128).contains(&lines.len()) {
            return Ok(false);
        }
        let mut cmds = vec![];
        for line in lines {
            let Ok(ts) = words(line) else {return Ok(false)};
            match ts.first().map(String::as_str) {
                Some("collect"|"dim"|"repair"|"wither"|"probe")=>{},
                Some("orbit-stock") if ts.get(3).map(String::as_str)==Some("in") => {},
                _=>return Ok(false)
            }
            cmds.push(ts);
        }
        let start = Instant::now();
        let mut next = self.snapshot()?;
        let mut messages=Vec::new();
        for tokens in cmds {
            if player::stopped(){return Err("脚本已停止".into())}
            let before=real(&next.s["timeBottle"]["seconds"]);
            let start_bonus=num(&next.s["nativeStarter"]);
            let Ok(mut message)=next.execute(&tokens,false) else {return Ok(false)};
            let debit=before-real(&next.s["timeBottle"]["seconds"]);
            let allowance=start_bonus.saturating_sub(num(&next.s["nativeStarter"]));
            if debit>0. || allowance>0 {
                message+=&format!("\n耗瓶 {debit} 秒  开局额度消耗 {allowance}  余瓶 {} 秒",next.s["timeBottle"]["seconds"]);
            }
            messages.push(message);
        }
        next.s["nativeActionRng"]=json!(next.rng);
        let candidate=World::build(next)?;
        let state=project(&candidate,self.clock,self.stamp,true)?.s;
        self.writer.as_mut().unwrap().submit(self.revision+1,state,true)?;
        self.world=candidate;
        self.revision+=1;
        self.submitted=self.revision;
        self.metrics.commands+=start.elapsed();
        println!("{}",messages.join("\n"));
        Ok(true)
    }

    fn play(&mut self, o: &Options, tty: bool) -> Result<()> {
        if o.no_repl {
            let stop = o.rounds.map(|n| Duration::from_secs(4 * n));
            loop {
                let at = self.epoch.elapsed().min(stop.unwrap_or(Duration::MAX));
                self.advance_to(at)?;
                if player::stopped() || stop == Some(at) {
                    break;
                }
                thread::sleep(
                    self.clock
                        .next_tick()
                        .min(self.next_save)
                        .min(stop.unwrap_or(Duration::MAX))
                        .saturating_sub(self.epoch.elapsed()),
                );
            }
        } else if !o.batches.is_empty() {
            // Pre-submitted lines in a batch share their submission boundary.
            // Directives move subsequent events to a real monotonic deadline.
            for batch in &o.batches {
                if self.inventory_batch(batch)? {continue;}
                for (n, line) in batch.lines().enumerate() {
                    if player::stopped()
                        || !self
                            .line(line, true)
                            .map_err(|e| format!("第 {} 行 {} — {e}", n + 1, line.trim()))?
                    {
                        return Ok(());
                    }
                }
            }
        } else {
            self.listen(tty)?;
        }
        Ok(())
    }

    fn listen(&mut self, tty: bool) -> Result<()> {
        let epoch = self.epoch;
        let (tx, rx) = mpsc::sync_channel(64);
        thread::Builder::new()
            .name("line-reader".into())
            .spawn(move || {
                let mut input = io::stdin().lock();
                loop {
                    let mut s = String::new();
                    let line = input
                        .read_line(&mut s)
                        .map(|n| if n == 0 { None } else { Some(s) });
                    let end = !matches!(line, Ok(Some(_)));
                    if tx.send((epoch.elapsed(), line)).is_err() || end {
                        break;
                    }
                }
            })
            .map_err(|e| e.to_string())?;
        let prompt = || -> Result<()> {
            if tty {
                print!("gtos> ");
                io::stdout().flush().map_err(|e| e.to_string())?
            }
            Ok(())
        };
        prompt()?;
        while !player::stopped() {
            let boundary = self.clock.next_tick().min(self.next_save);
            match rx.recv_timeout(boundary.saturating_sub(epoch.elapsed())) {
                Ok((when, line)) => {
                    self.advance_to(when)?;
                    let Some(s) = line.map_err(|e| format!("输入失败：{e}"))? else {
                        return Ok(());
                    };
                    match self.line(&s, false) {
                        Ok(true) => {}
                        Ok(false) => return Ok(()),
                        Err(e) if tty => {
                            self.poll()?;
                            eprintln!("错误 {e}")
                        }
                        Err(e) => return Err(e),
                    }
                    prompt()?;
                }
                Err(mpsc::RecvTimeoutError::Timeout) => self.advance_to(boundary)?,
                Err(mpsc::RecvTimeoutError::Disconnected) => return Err("输入线程停止".into()),
            }
        }
        self.advance_to(epoch.elapsed())
    }
}

pub(super) fn run(o: Options, path: PathBuf, tty: bool) -> Result<()> {
    let start = Instant::now();
    let db = Arc::new(catalog()?);
    let mut engine = match Engine::open(&o, path.clone(), &db) {
        Ok(engine) => engine,
        Err(reason) if PRE2 && o.read_only && !o.no_repl && !o.batches.is_empty() => {
            // A valid export may contain a factory or transit we cannot tick.
            // Never drop those entities to make a writable snapshot.
            let s = validate::decode(&player::read_save(&path)?, &db)?;
            let dim = st(&s["orbit"]["playerPlanet"]).to_owned();
            let mut g = Game { db:&db, s, dim, rng:0 };
            eprintln!("只读快照，不推进时间。{reason}");
            for line in o.batches.iter().flat_map(|b| b.lines()) {
                let line = line.trim_start_matches('\u{feff}').trim();
                if line.is_empty() || line.starts_with('#') { continue; }
                let tokens = words(line)?;
                match tokens.first().map(String::as_str) {
                    None => return Err("请输入命令".into()),
                    Some("quit"|"exit"|"退出") => return Ok(()),
                    Some(cmd) if cmd.starts_with('@') => return Err("只读快照不能调度".into()),
                    _ => println!("{}", g.execute(&tokens,true)?),
                }
            }
            return Ok(());
        }
        Err(e) => return Err(e),
    };
    let load_ms = start.elapsed().as_secs_f64() * 1000.;
    let coverage = if o.json {
        engine.world.coverage()
    } else {
        V::Null
    };
    if !o.json && (o.no_repl || tty && o.batches.is_empty()) {
        let saves = if o.read_only {
            "只读，不保存".into()
        } else {
            format!("每 {} 秒保存，覆盖原 JSON，不备份", o.interval)
        };
        println!(
            "{} · 实时 1× · 20 tick/s · {saves} · Ctrl+C 安全退出",
            player::TITLE
        );
        if o.no_repl {
            println!("内核和完整模拟分别按每 4 秒预算计时，不是 CPU 使用率。");
        } else {
            println!("输入 help 查看命令；等待输入时持续生产。");
        }
    }
    let result = engine.play(&o, tty);
    if !engine.faulted && player::stopped() && !o.no_repl && !engine.fixed {
        // Includes cancellation of a large paid transaction in a script.
        engine.advance_to(engine.epoch.elapsed())?;
    }
    if !engine.faulted {
        engine.save(true)?
    }
    result?;
    let (writes, save_ms) = engine
        .writer
        .as_ref()
        .map_or((0, 0.), |w| (w.writes, w.time.as_secs_f64() * 1000.));
    let save_interval = if engine.period == Duration::MAX {
        V::Null
    } else {
        json!(engine.period.as_secs())
    };
    if o.json {
        let mut report = engine.metrics.report();
        let meta = json!({"written":writes>0,"writes":writes,"saveMs":save_ms,"saveInterval":save_interval,
            "loadMs":load_ms,"coverage":coverage,"first":engine.world.summary(),"noRepl":true});
        report
            .as_object_mut()
            .unwrap()
            .extend(meta.as_object().unwrap().clone());
        println!("{report}");
    } else if o.no_repl {
        let r = engine.metrics.report();
        println!("工厂中位 {} ms · 完整模拟中位 {} ms · 最多落后 {} tick · {} 批 · 保存 {writes} 次 {save_ms:.2} ms",r["factoryMs"],r["simulationMs"],r["maxLagTicks"],engine.metrics.completed);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn failed_persistence_cannot_publish_candidate_or_rewind_ticks() {
        let db = Arc::new(catalog().unwrap());
        let path =
            std::env::temp_dir().join(format!("gtidle-txn-{}-{}.json", std::process::id(), now()));
        let mut s = db["initial"].clone();
        s["timeBottle"]["seconds"] = json!(1);
        s["timeBottle"]["seenAt"] = json!(4102444800000u64);
        fs::write(&path, serde_json::to_vec(&s).unwrap()).unwrap();
        let mut engine = Engine::open(&player::Options::for_test(), path.clone(), &db).unwrap();
        engine.advance_to(Duration::from_millis(175)).unwrap();
        let earlier = engine.snapshot().unwrap();
        assert_eq!(earlier.s["environment"]["elapsed"], 0.15);
        fs::write(&path, b"external").unwrap();
        assert!(engine.transaction(&words("speed on").unwrap()).is_err());
        assert_eq!(engine.snapshot().unwrap().s, earlier.s);
        assert_eq!(engine.clock.wall, Duration::from_millis(175));
        assert_eq!(engine.metrics.paid, 0);
        assert!(engine.save(true).is_err());
        drop(engine);
        assert_eq!(fs::read(&path).unwrap(), b"external");
        fs::remove_file(path).unwrap();
    }

    #[test]
    fn first_manual_save_checks_the_original_before_any_tick() {
        let db = Arc::new(catalog().unwrap());
        let path = std::env::temp_dir().join(format!(
            "gtidle-zero-save-{}-{}.json",
            std::process::id(),
            now()
        ));
        fs::write(&path, serde_json::to_vec(&db["initial"]).unwrap()).unwrap();
        let mut engine = Engine::open(&player::Options::for_test(), path.clone(), &db).unwrap();
        let before = engine.snapshot().unwrap().s;
        fs::write(&path, b"external").unwrap();
        assert!(engine.line("save", false).is_err());
        assert_eq!(engine.submitted, 0);
        assert_eq!(engine.snapshot().unwrap().s, before);
        drop(engine);
        assert_eq!(fs::read(&path).unwrap(), b"external");
        fs::remove_file(path).unwrap();
    }

    #[test]
    fn save_and_autosave_commands_control_writer_and_schedule() {
        let db = Arc::new(catalog().unwrap());
        let path = std::env::temp_dir().join(format!(
            "gtidle-save-command-{}-{}.json",
            std::process::id(),
            now()
        ));
        let mut s = db["initial"].clone();
        s["timeBottle"]["seconds"] = json!(1);
        s["timeBottle"]["seenAt"] = json!(4102444800000u64);
        fs::write(&path, serde_json::to_vec(&s).unwrap()).unwrap();
        let mut engine = Engine::open(&player::Options::for_test(), path.clone(), &db).unwrap();
        assert_eq!(engine.period, Duration::from_secs(60));
        engine.line("autosave 7", false).unwrap();
        assert_eq!(engine.period, Duration::from_secs(7));
        assert_eq!(engine.next_save, engine.clock.wall + Duration::from_secs(7));
        engine.line("autosave off", false).unwrap();
        assert_eq!(engine.period, Duration::MAX);
        assert_eq!(engine.next_save, Duration::MAX);
        for cmd in ["autosave 0", "autosave 86401", "autosave 5 extra"] {
            assert!(engine.line(cmd, false).is_err());
        }
        engine.advance_to(Duration::from_millis(55)).unwrap();
        let writes = engine.writer.as_ref().unwrap().writes;
        engine.line("save", false).unwrap();
        assert_eq!(engine.writer.as_ref().unwrap().writes, writes + 1);
        let expected = engine.snapshot().unwrap().s;
        assert_eq!(
            validate::decode(&fs::read(&path).unwrap(), &db).unwrap(),
            expected
        );
        drop(engine);
        let mut read_only = player::Options::for_test();
        read_only.read_only = true;
        let mut ro = Engine::open(&read_only, path.clone(), &db).unwrap();
        assert!(ro.line("save", false).is_err());
        assert!(ro.line("autosave 5", false).is_err());
        assert!(ro.line("autosave", false).is_ok());
        drop(ro);
        fs::remove_file(path).unwrap();
    }
}
