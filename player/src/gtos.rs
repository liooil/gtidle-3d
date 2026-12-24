//! GTOS lives in the player binary. All state edits, including RNG and time,
//! are made in a fork until the complete command has succeeded.
mod balance;
mod board;
mod casting;
mod craft;
mod dismantle;
mod extraction;
mod gather;
mod inventory;
#[cfg(feature = "keeper")]
pub(crate) mod keeper;
mod links;
mod machines;
mod portal;
pub(crate) mod profile;
mod sandbox;
mod space;
mod steel;
mod time;
mod validate;
mod wither;
use crate::save_file;
use serde_json::{json, Value as V};
use std::{
    collections::HashSet,
    fs,
    io::{self, BufRead, IsTerminal, Read, Write},
    path::{Path, PathBuf},
    process::ExitCode,
    time::{SystemTime, UNIX_EPOCH},
};

type Result<T> = std::result::Result<T, String>;
const DEV: bool = cfg!(all(feature = "gtos-dev", debug_assertions));
const MAX_BYTES: usize = 32 * 1024 * 1024;
const USAGE:&str="gtidle-test gtos [--new] 存档.json [--read-only] [--seed 整数] [-c 命令 | --script 文件] ...\n省略命令可交互或从标准输入逐行执行。每条变更独立提交，脚本遇错即停。";
const HELP:&str="status  progress  goal [目标]  dim [维度]  items 关键词  inventory [关键词]
pools [池]  gather 池 [工具] [点击]  explore 池 [目标]  default 池  probe 池 目标|off
collect 池 物品 数量 [工具]  bucket 桶类型  recipe 物品或配方 [批数]  craft 配方 [批数]
bookmark 配方 [off]  plan 配方 [批数]  auto 配方 [批数]  jobs  run 秒（真实计时）  smelt 配方 [批数]  speed [on|off]（开启立即用完余量）
config 燃气轮机或内燃机 fuelFluid=燃料ID（空槽选择燃料）
config 固体锅炉 fuelLimit=1..64|off（物品管补料上限）
config 固体锅炉或熔炉 fuelItem=coal|any（自动补料可指定一种燃料）
process 机器 配方 [批数]  cancel 机器  casting 设备 [操作]  casting 炉 feed 物品 数量|off  pour 桶ID 机器 流体
cell 单元 机器 流体  power 设备
storage  unload  discard  wither [fight 剑|claim|retry]  fees  flows  expand left|right|top|bottom [次数]
stock  structures  parts  find  info  deploy  build  pack 机器 confirm  dismantle 结构 confirm  node  attach  rename  move  config 机器 cleanroom=洁净室ID|off
pause  resume  recipes  order  materials  ports  slots  gate  connect  links  disconnect
space  bench  assemble-pad  assemble-rocket  deploy-pad  deploy-rocket  fuel  launch
take  put  refill  stash  transfer 物品或便携容器ID 数量 来源 目标  repair  locate  filter  quit
沙盒专用 give weather time date wind tp";
fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}
fn catalog() -> Result<V> {
    let raw = miniz_oxide::inflate::decompress_to_vec_zlib_with_limit(
        include_bytes!("../data/gtos.z"),
        64 << 20,
    )
    .map_err(|_| "内置目录损坏")?;
    serde_json::from_slice(&raw).map_err(|e| e.to_string())
}
fn st(v: &V) -> &str {
    v.as_str().unwrap_or("")
}
fn num(v: &V) -> u64 {
    v.as_u64().unwrap_or_else(|| real(v) as u64)
}
fn real(v: &V) -> f64 {
    v.as_f64().unwrap_or(0.)
}
fn arr(v: &V) -> &[V] {
    v.as_array().map(Vec::as_slice).unwrap_or_default()
}
fn list(v: &mut V) -> Result<&mut Vec<V>> {
    v.as_array_mut().ok_or_else(|| "存档数组格式错误".into())
}
fn entries(v: &V) -> impl Iterator<Item = (&String, &V)> {
    v.as_object().into_iter().flatten()
}
fn add_to(v: &mut V, key: &str, n: u64) {
    v[key] = json!(num(&v[key]) + n)
}
fn quantity(s: &str, min: u64, max: u64) -> Result<u64> {
    s.parse::<u64>()
        .ok()
        .filter(|n| (min..=max).contains(n))
        .ok_or_else(|| format!("请输入 {min}–{max} 的整数"))
}
fn matches(text: &str, q: &str) -> bool {
    text.to_lowercase().contains(&q.to_lowercase())
}
fn rows(it: impl Iterator<Item = String>) -> String {
    let v = it.collect::<Vec<_>>();
    if v.is_empty() {
        "没有匹配项".into()
    } else {
        v.join("\n")
    }
}
fn id_in(v: &V, s: &str) -> bool {
    arr(v).iter().any(|x| x == s)
}
fn arity(a: &[&str], min: usize, max: usize) -> Result<()> {
    if (min..=max).contains(&a.len()) {
        Ok(())
    } else {
        Err("参数数量有误，输入 help 查看用法".into())
    }
}
fn fluid_generator(kind: &str) -> bool {
    matches!(
        kind,
        "lvGasTurbine"
            | "mvGasTurbine"
            | "hvGasTurbine"
            | "lvCombustionGenerator"
            | "mvCombustionGenerator"
            | "hvCombustionGenerator"
    )
}
fn solid_fuel_key(id: &str) -> bool {
    matches!(
        id,
        "coal" | "charcoal" | "coke" | "log" | "plank" | "stick" | "diamond" | "diamondBlock"
    )
}
fn accepts_solid_fuel(item: &V) -> bool {
    item["boiler"] == true
        && arr(&item["ports"])
            .iter()
            .any(|p| p["kind"] == "item" && p["direction"] == "in")
}
fn words(line: &str) -> Result<Vec<String>> {
    let mut out = vec![];
    let mut quote = None;
    let mut current = String::new();
    for ch in line.trim_start_matches('/').chars() {
        if let Some(q) = quote {
            if q == ch {
                quote = None
            } else {
                current.push(ch)
            }
        } else if matches!(ch, '\'' | '"') {
            quote = Some(ch)
        } else if ch.is_whitespace() {
            if !current.is_empty() {
                out.push(std::mem::take(&mut current))
            }
        } else {
            current.push(ch)
        }
    }
    if quote.is_some() {
        return Err("引号未闭合".into());
    }
    if !current.is_empty() {
        out.push(current)
    }
    Ok(out)
}
#[derive(Clone)]
struct Game<'a> {
    db: &'a V,
    s: V,
    dim: String,
    rng: u32,
}
impl<'a> Game<'a> {
    fn random(&mut self) -> f64 {
        // Mulberry32, matching the development simulator's seeded stream.
        self.rng = self.rng.wrapping_add(0x6d2b79f5);
        let mut t = self.rng;
        t = (t ^ (t >> 15)).wrapping_mul(t | 1);
        t ^= t.wrapping_add((t ^ (t >> 7)).wrapping_mul(t | 61));
        (t ^ (t >> 14)) as f64 / 4294967296.
    }
    fn uid(&mut self, prefix: &str) -> String {
        let n = num(&self.s["uid"]);
        self.s["uid"] = json!(n + 1);
        format!("{prefix}{n}")
    }
    fn sandbox(&self) -> bool {
        self.s["mode"] == "sandbox"
    }
    fn unlocked(&self, dim: &str) -> bool {
        match dim {
            "overworld" => true,
            "moon" => self.s["space"]["moonLanded"] == true,
            _ => arr(&self.s["devices"]).iter().any(|d| {
                d["deployed"] == true
                    && d["type"] == self.db["dims"][dim]["unlock"]
                    && (dim != "nether" || d["dim"] == "nether" || d["portal"].is_null())
            }),
        }
    }
    fn progress(&self, cmd: &str, id: &str) -> Result<String> {
        let mut owned = HashSet::new();
        for m in [&self.s["inventory"], &self.s["tools"], &self.s["history"]] {
            for (k, v) in entries(m) {
                if real(v) > 0. {
                    owned.insert(k.as_str());
                }
            }
        }
        for d in self.entities() {
            owned.insert(st(&d["type"]));
            for m in [
                &d["inventory"],
                &d["fluids"],
                &d["buffer"],
                &d["itemBuffer"]["in"],
                &d["itemBuffer"]["out"],
                &d["casting"]["molten"],
            ] {
                for (k, v) in entries(m) {
                    if real(v) > 0. {
                        owned.insert(k.as_str());
                    }
                }
            }
            if real(&d["content"]["n"]) > 0. {
                owned.insert(st(&d["content"]["id"]));
            }
        }
        let space = &self.s["space"];
        let landed = space["moonLanded"] == true;
        if landed || space["rocketInstalled"] == true {
            owned.insert("rocket");
        }
        if space["padInstalled"] == true {
            owned.insert("launchPad");
        }
        let items = &self.db["items"];
        let pick = owned
            .iter()
            .filter(|&&k| items[k]["harvestRole"] == "pick")
            .map(|&k| num(&items[k]["harvestLevel"]))
            .max();
        let done = |m: &V, k: &str| match st(&m["event"]) {
            "moon-landed" => landed,
            "launch-ready" => {
                landed
                    || match k {
                        "rocket" => space["rocketInstalled"] == true,
                        "launchPad" => space["padInstalled"] == true,
                        _ => {
                            num(&space["fuel"]) >= 1000
                                || matches!(st(&space["phase"]), "countdown" | "ascent" | "landed")
                        }
                    }
            }
            _ if m["toolGoals"][k].is_number() => {
                pick.is_some_and(|p| p >= num(&m["toolGoals"][k]))
            }
            _ if m["deviceGoals"][k] == "boiler" => {
                owned.iter().any(|&x| items[x]["boiler"] == true)
            }
            _ if m["alternatives"][k].is_array() => arr(&m["alternatives"][k])
                .iter()
                .any(|x| owned.contains(st(x))),
            _ => owned.contains(k),
        };
        let nodes = arr(&self.db["milestones"]);
        let complete: HashSet<_> = nodes
            .iter()
            .filter(|m| arr(&m["items"]).iter().all(|i| done(m, st(i))))
            .map(|m| st(&m["id"]))
            .collect();
        let main = nodes.iter().filter(|m| m["main"] == true);
        let required = nodes.iter().filter(|m| m["optional"] != true);
        let missing = required
            .clone()
            .filter(|m| !complete.contains(st(&m["id"])));
        let next = missing
            .clone()
            .find(|m| arr(&m["requires"]).iter().all(|x| complete.contains(st(x))))
            .or_else(|| missing.clone().next());
        let mark = |b| if b { "✓" } else { "·" };
        if cmd == "goal" {
            let m = if id.is_empty() {
                let Some(m) = next else {
                    return Ok("非可选目标已全部完成".into());
                };
                m
            } else {
                nodes.iter().find(|m| m["id"] == id).ok_or("未知目标")?
            };
            let mut text = format!("{} {}  {}", st(&m["id"]), st(&m["title"]), st(&m["desc"]));
            for x in arr(&m["requires"]) {
                if !complete.contains(st(x)) {
                    text += &format!("\n前置目标 {}", st(x));
                }
            }
            for x in arr(&m["items"]) {
                text += &format!(
                    "\n{} {} {}",
                    mark(done(m, st(x))),
                    st(x),
                    st(&items[st(x)]["name"])
                );
            }
            return Ok(text);
        }
        let total = required.count();
        let mut text = format!(
            "官方进度 {}/{}（非可选）  主线 {}/{}  全节点 {}/{}  moonLanded={landed}",
            total - missing.count(),
            total,
            main.clone()
                .filter(|m| complete.contains(st(&m["id"])))
                .count(),
            main.count(),
            complete.len(),
            nodes.len()
        );
        if let Some(m) = next {
            text += &format!("  下一目标 {} {}", st(&m["id"]), st(&m["title"]))
        }
        if cmd == "progress" {
            for m in nodes {
                let kind = if m["main"] == true {
                    "主线"
                } else if m["optional"] == true {
                    "可选"
                } else {
                    "必需"
                };
                text += &format!(
                    "\n{} {kind} {} {}",
                    mark(complete.contains(st(&m["id"]))),
                    st(&m["id"]),
                    st(&m["title"])
                );
            }
        }
        if cmd == "status" {
            text = format!(
                "GTIdle {} {} {} 游戏 {} 秒 {}  {}\n{text}",
                st(&self.db["version"]),
                st(&self.s["mode"]),
                self.dim,
                self.s["environment"]["elapsed"],
                st(&self.s["environment"]["weather"]),
                self.s["stats"]
            )
        }
        Ok(text)
    }
    fn execute(&mut self, tokens: &[String], read_only: bool) -> Result<String> {
        let a: Vec<_> = tokens.iter().skip(1).map(String::as_str).collect();
        let a = a.as_slice();
        let arg = a.first().copied().unwrap_or("");
        let word = tokens[0].to_lowercase();
        let cmd = match word.as_str() {
            "帮助" => "help",
            "加速" | "速度" | "时间之瓶" => "speed",
            "管材" => "materials",
            "库存" => "stock",
            "结构" => "structures",
            "列表" | "查找" | "list" => "find",
            "状态" => "info",
            "部署" => "deploy",
            "建造" => "build",
            "节点" => "node",
            "编号" => "rename",
            "定位" => "locate",
            "配置" => "config",
            "过滤" => "filter",
            "接口" => "ports",
            "连接" => "connect",
            "线路" => "links",
            "断开" => "disconnect",
            "暂停" => "pause",
            "启动" | "恢复" => "resume",
            "配方" => "recipes",
            "下单" => "order",
            "添加卡片" => "attach",
            "移动" => "move",
            w => w,
        };
        let query = matches!(
            cmd,
            "help"
                | "status"
                | "progress"
                | "goal"
                | "dim"
                | "items"
                | "inventory"
                | "pools"
                | "recipe"
                | "jobs"
                | "parts"
                | "stock"
                | "structures"
                | "find"
                | "info"
                | "locate"
                | "filter"
                | "ports"
                | "links"
                | "recipes"
                | "materials"
                | "plan"
                | "power"
                | "storage"
                | "space"
        ) || matches!(cmd, "speed" | "wither" | "fees") && a.is_empty()
            || matches!(cmd, "config" | "casting") && a.len() == 1;
        if read_only && !query && cmd != "flows" {
            return Err("只读会话不能修改存档".into());
        }
        match cmd {
            "help" => Ok(if DEV {
                format!("{HELP}\n开发命令 wait 秒、clock tick")
            } else {
                HELP.into()
            }),
            "fees" => Ok(self.fees()),
            "flows" => {
                arity(a, 0, 0)?;
                let mut text = rows(
                    arr(&self.s["edges"])
                        .iter()
                        .filter(|e| e["kind"] != "wire")
                        .map(|e| {
                            format!(
                                "{} {} → {} {} 累计 {} {}",
                                st(&e["id"]),
                                st(&e["from"]),
                                st(&e["to"]),
                                st(&e["fluid"]),
                                num(&e["nativeMoved"]),
                                if e["kind"] == "item" { "件" } else { "mB" }
                            )
                        }),
                );
                for d in arr(&self.s["devices"])
                    .iter()
                    .filter(|d| extraction::rate(st(&d["type"])).is_some())
                {
                    text += &format!(
                        "\n{} {} 采矿 {} 周期  {} EU",
                        st(&d["id"]),
                        st(&d["type"]),
                        num(&d["nativeMined"]),
                        real(&d["energy"])
                    );
                }
                Ok(text)
            }
            "space" | "bench" | "assemble-pad" | "assemble-rocket" | "deploy-pad"
            | "deploy-rocket" | "fuel" | "launch" => self.space(cmd, a),
            "wither" => self.wither(a),
            "status" | "progress" | "goal" => {
                arity(a, 0, usize::from(cmd == "goal"))?;
                self.progress(cmd, arg)
            }
            "dim" => {
                arity(a, 0, 1)?;
                if !arg.is_empty() {
                    if !self.unlocked(arg) {
                        return Err("维度未解锁".into());
                    }
                    self.dim = arg.into()
                }
                Ok(rows(entries(&self.db["dims"]).map(|(k, d)| {
                    format!(
                        "{} {k} {} {}",
                        if k == &self.dim { "*" } else { " " },
                        st(&d["name"]),
                        if self.unlocked(k) { "" } else { "未解锁" }
                    )
                })))
            }
            "speed" => self.speed(a),
            "clock" if DEV && a == ["tick"] => self.advance(0.05),
            "run" | "wait" if cmd == "run" || DEV => {
                arity(a, 1, 1)?;
                let n = arg
                    .parse::<f64>()
                    .ok()
                    .filter(|&n| (0.000001..=86400.).contains(&n))
                    .ok_or("等待秒数须大于零且不超过 86400")?;
                if cmd == "run" {
                    std::thread::sleep(std::time::Duration::from_secs_f64(n));
                }
                self.advance(n)
            }
            "wait" | "clock" => Err("当前构建未启用该开发命令".into()),
            "items" | "inventory" => {
                arity(a, usize::from(cmd == "items"), 1)?;
                Ok(rows(entries(&self.db["items"]).filter_map(|(id, i)| {
                    let label = format!("{id} {}", st(&i["name"]));
                    if !matches(&label, arg) {
                        return None;
                    }
                    if cmd == "items" {
                        return Some(label);
                    }
                    let n = self.count(id, true);
                    (n > 0).then(|| {
                        format!(
                            "{label} ×{n}{}",
                            if i["tool"] == true { " 耐久" } else { "" }
                        )
                    })
                })))
            }
            "pools" | "gather" | "collect" | "probe" | "default" | "explore" | "bucket" => {
                self.resources(cmd, a)
            }
            "bookmark" | "plan" | "auto" => self.auto_craft(cmd, a),
            "recipe" | "craft" | "smelt" | "jobs" | "repair" => self.manufacture(cmd, a),
            _ => self.board(cmd, a),
        }
    }
}
struct Session<'a> {
    persist_rng: bool,
    fixed: Option<u64>,
    path: PathBuf,
    original: Vec<u8>,
    game: Game<'a>,
    read_only: bool,
}
impl<'a> Session<'a> {
    fn open(
        path: PathBuf,
        db: &'a V,
        new: bool,
        read_only: bool,
        seed: Option<u32>,
        fixed: Option<u64>,
    ) -> Result<Self> {
        let now = fixed.unwrap_or_else(now);
        let (original, s) = if new {
            if read_only {
                return Err("只读不能新建存档".into());
            }
            let mut s = db["initial"].clone();
            s["nativeStarter"] = json!(balance::STARTER);
            s["last"] = json!(now);
            s["timeBottle"]["seenAt"] = json!(now);
            let bytes = validate::encode(&s, db)?;
            save_file::publish_new(&path, &bytes)?;
            (bytes, s)
        } else {
            let mut bytes = vec![];
            fs::File::open(&path)
                .and_then(|f| f.take((MAX_BYTES + 1) as u64).read_to_end(&mut bytes))
                .map_err(|e| e.to_string())?;
            let s = validate::decode(&bytes, db)?;
            (bytes, s)
        };
        // An explicit seed starts a replay stream for this invocation. Ordinary sessions
        // resume the action stream independently of the factory recipe roll stream.
        let saved = s
            .get("nativeActionRng")
            .and_then(V::as_u64)
            .map(|n| n as u32);
        let persist_rng = seed.is_none() || saved.is_some();
        let rng = seed.or(saved).unwrap_or(now as u32);
        let mut game = Game {
            db,
            s,
            dim: "overworld".into(),
            rng,
        };
        game.login(now);
        Ok(Self {
            persist_rng,
            fixed,
            path,
            original,
            game,
            read_only,
        })
    }
    fn line(&mut self, line: &str) -> Result<bool> {
        let line = line.trim_start_matches('\u{feff}').trim();
        if line.is_empty() || line.starts_with('#') {
            return Ok(true);
        }
        let tokens = words(line)?;
        if tokens.is_empty() {
            return Err("请输入命令".into());
        }
        if matches!(tokens[0].as_str(), "quit" | "exit" | "退出") {
            return Ok(false);
        }
        let mut next = self.game.clone();
        let output = next.execute(&tokens, self.read_only)?;
        let debit =
            real(&self.game.s["timeBottle"]["seconds"]) - real(&next.s["timeBottle"]["seconds"]);
        let allowance =
            num(&self.game.s["nativeStarter"]).saturating_sub(num(&next.s["nativeStarter"]));
        if next.s != self.game.s {
            if self.read_only {
                return Err("只读会话不能修改存档".into());
            }
            let now = self.fixed.unwrap_or_else(now);
            next.s["last"] = json!(now);
            next.s["timeBottle"]["seenAt"] = json!(num(&next.s["timeBottle"]["seenAt"]).max(now));
            if self.persist_rng && next.rng != self.game.rng {
                next.s["nativeActionRng"] = json!(next.rng);
            }
            let bytes = validate::encode(&next.s, next.db)?;
            save_file::commit(&self.path, &self.original, &bytes)?;
            self.original = bytes;
        }
        self.game = next;
        println!("{output}");
        if debit > 0. || allowance > 0 {
            println!(
                "耗瓶 {debit} 秒  开局额度消耗 {allowance}  余瓶 {} 秒",
                self.game.s["timeBottle"]["seconds"]
            );
        }
        Ok(true)
    }
    fn run(&mut self, mut input: impl BufRead, interactive: bool) -> Result<bool> {
        let mut line = String::new();
        let mut n = 0;
        loop {
            if interactive {
                print!("gtos> ");
                io::stdout().flush().map_err(|e| e.to_string())?;
            }
            line.clear();
            if input.read_line(&mut line).map_err(|e| e.to_string())? == 0 {
                return Ok(true);
            }
            n += 1;
            match self.line(&line) {
                Ok(true) => (),
                Ok(false) => return Ok(false),
                Err(e) if interactive => eprintln!("错误 {e}"),
                Err(e) => return Err(format!("第 {n} 行 {} — {e}", line.trim())),
            }
        }
    }
}
fn run() -> Result<()> {
    let mut args = std::env::args().skip(2).peekable();
    if args.peek().is_none() {
        println!("{USAGE}");
        return Ok(());
    }
    let mut fixed = None;
    let mut path = None;
    let mut commands = vec![];
    let (mut new, mut ro, mut seed) = (false, false, None);
    while let Some(a) = args.next() {
        match a.as_str() {
            "--help" | "-h" => {
                println!("{USAGE}\n{HELP}");
                return Ok(());
            }
            "--new" => new = true,
            "--read-only" => ro = true,
            "--now-ms" if DEV => {
                fixed = Some(quantity(
                    &args.next().ok_or(USAGE)?,
                    1,
                    9_000_000_000_000_000,
                )?)
            }
            "--seed" => {
                seed = Some(
                    args.next()
                        .ok_or(USAGE)?
                        .parse()
                        .map_err(|_| "种子应为 u32")?,
                )
            }
            "-c" | "--command" => commands.push(args.next().ok_or(USAGE)?),
            "--script" => commands.push(
                fs::read_to_string(Path::new(&args.next().ok_or(USAGE)?))
                    .map_err(|e| e.to_string())?,
            ),
            _ if !a.starts_with('-') && path.is_none() => path = Some(PathBuf::from(a)),
            _ => return Err(USAGE.into()),
        }
    }
    let db = catalog()?;
    let mut session = Session::open(path.ok_or(USAGE)?, &db, new, ro, seed, fixed)?;
    if commands.is_empty() {
        let stdin = io::stdin();
        session.run(stdin.lock(), stdin.is_terminal())?;
    }
    for c in commands {
        if !session.run(c.as_bytes(), false)? {
            break;
        }
    }
    Ok(())
}
pub fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("GTOS 错误  {e}");
            ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn invalid_debit_never_mints_time() {
        let mut g = Game {
            db: &V::Null,
            s: json!({"timeBottle":{"seconds":2.25,"rate":1}}),
            dim: "overworld".into(),
            rng: 1,
        };
        for cost in [f64::NAN, f64::INFINITY, -1., 2.5] {
            assert!(g.debit(cost, false).is_err());
            assert_eq!(real(&g.s["timeBottle"]["seconds"]), 2.25)
        }
        g.debit(2.25, false).unwrap();
        assert_eq!(g.s["timeBottle"]["rate"], 1);
        assert!(g.debit(0.01, false).is_err());
    }
    #[test]
    fn current_format_rejects_broken_timing_and_flight() {
        let db = catalog().unwrap();
        for (path, value) in [
            ("nativeFactoryTickRemainder", json!(1.0)),
            ("nativeStarter", json!(801)),
            ("space", V::Null),
        ] {
            let mut s = db["initial"].clone();
            s[path] = value;
            assert!(validate::encode(&s, &db).is_err());
        }
        let mut s = db["initial"].clone();
        s["timeBottle"]["rate"] = json!(10);
        assert!(validate::encode(&s, &db).is_err());
        s["timeBottle"]["seconds"] = json!(20);
        assert!(validate::encode(&s, &db).is_ok());
    }
    #[test]
    fn flight_requires_countdown_and_crossing_the_height_threshold() {
        let db = catalog().unwrap();
        let mut s = db["initial"].clone();
        s["space"] = db["initialSpace"].clone();
        let mut g = Game {
            db: &db,
            s,
            dim: "overworld".into(),
            rng: 1,
        };
        assert!(g.space("launch", &[]).is_err());
        let f = &mut g.s["space"];
        f["padInstalled"] = json!(true);
        f["rocketInstalled"] = json!(true);
        f["fuel"] = json!(1000);
        g.space("launch", &[]).unwrap();
        g.flight(19.95).unwrap();
        assert_eq!(g.s["space"]["countdown"], 1);
        g.flight(60.55).unwrap();
        assert_eq!(g.s["space"]["phase"], "ascent");
        assert_eq!(g.s["space"]["moonLanded"], false);
        g.flight(0.05).unwrap();
        assert_eq!(g.s["space"]["height"], 1200.5);
        assert_eq!(g.s["space"]["fuel"], 597);
        assert_eq!(g.s["space"]["moonLanded"], true);
        validate::encode(&g.s, &db).unwrap();
    }
}
