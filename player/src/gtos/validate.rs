use super::*;

pub(super) fn encode(s: &V, db: &V) -> Result<Vec<u8>> {
    let bytes = serde_json::to_vec(s).map_err(|e| e.to_string())?;
    decode(&bytes, db)?;
    Ok(bytes)
}
fn bounded(v: &V) -> bool {
    v.as_f64().is_some_and(|x| (0.0..=1e12).contains(&x))
}
fn amounts(v: &V, db: &V, integer: bool) -> Result<()> {
    if !v.is_object() {
        return Err("库存映射格式错误".into());
    }
    let items = &db["items"];
    for (k, x) in entries(v) {
        if items[k].is_null() || !bounded(x) || integer && real(x).fract() != 0. {
            return Err(format!("未知物品或数量错误 {k}"));
        }
    }
    Ok(())
}
pub(super) fn decode(bytes: &[u8], db: &V) -> Result<V> {
    if bytes.len() > MAX_BYTES {
        return Err("存档超过 32 MiB".into());
    }
    let s: V = serde_json::from_slice(bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(bytes))
        .map_err(|e| format!("JSON 无效 {e}"))?;
    check(&s, db)?;
    Ok(s)
}
pub(super) fn check(s: &V, db: &V) -> Result<()> {
    if s["version"] != 1
        || s["storageModel"] != 4
        || !matches!(st(&s["mode"]), "demo" | "sandbox")
        || !s["uid"].is_u64()
        || !(1..=9007199254740991).contains(&num(&s["uid"]))
    {
        return Err("需要 GTIdle 0.13.12 当前格式存档".into());
    }
    for k in [
        "devices",
        "containers",
        "jobs",
        "edges",
        "networks",
        "log",
        "visited",
        "groups",
        "boardCards",
    ] {
        let limit = match k {
            "devices" | "containers" => 16384,
            "edges" => 65536,
            _ => 10000,
        };
        if !s[k].is_array() || arr(&s[k]).len() > limit {
            return Err(format!("无效存档列表 {k}"));
        }
    }
    for k in [
        "pools",
        "settings",
        "stats",
        "environment",
        "positions",
        "boardBounds",
        "timeBottle",
    ] {
        if !s[k].is_object() {
            return Err(format!("缺失或无效字段 {k}"));
        }
    }
    for k in [
        "strict",
        "motion",
        "bgm",
        "powerChart",
        "steamChart",
        "pigTextures",
    ] {
        if !s["settings"][k].is_boolean() {
            return Err(format!("设置错误 {k}"));
        }
    }
    for k in ["gatherTools", "resourceModes"] {
        if !s["settings"][k].is_null() && !s["settings"][k].is_object() {
            return Err(format!("设置错误 {k}"));
        }
    }
    for k in ["inventory", "tools", "history"] {
        amounts(&s[k], db, true)?
    }
    if !s["fluids"].is_object() {
        return Err("缺少流体映射".into());
    }
    for (dim, v) in entries(&s["fluids"]) {
        if db["dims"][dim].is_null() {
            return Err("未知维度".into());
        }
        amounts(v, db, false)?
    }
    for k in ["features", "quests"] {
        if s.get(k).is_some_and(|v| !v.is_object()) {
            return Err(format!("字段错误 {k}"));
        }
    }
    if s.get("nativeFactoryTickRemainder")
        .is_some_and(|x| !x.as_f64().is_some_and(|v| (0.0..1.).contains(&v)))
    {
        return Err("无效的工厂时间余量".into());
    }
    if s.get("nativeActionRng")
        .is_some_and(|x| !x.as_u64().is_some_and(|v| v <= u32::MAX as u64))
    {
        return Err("无效的操作随机状态".into());
    }
    if s.get("nativeStarter")
        .is_some_and(|x| !x.is_u64() || num(x) > balance::STARTER)
    {
        return Err("开局额度错误".into());
    }
    if let Some(space) = s.get("space") {
        check_space(space)?
    }
    for k in ["clicks", "gathered", "crafted"] {
        if !bounded(&s["stats"][k]) {
            return Err(format!("统计值错误 {k}"));
        }
    }
    for k in [
        "elapsed",
        "remaining",
        "wind",
        "windDirection",
        "windRemaining",
        "calendarOffset",
    ] {
        if !s["environment"][k].is_number() {
            return Err(format!("环境值错误 {k}"));
        }
    }
    let b = &s["timeBottle"];
    if !bounded(&s["environment"]["elapsed"])
        || !bounded(&b["seconds"])
        || !bounded(&b["totalOffline"])
        || !b["seenAt"].is_u64()
        || !(1..=100).contains(&num(&b["rate"]))
        || !b["rate"].is_u64()
        || real(&b["seconds"]) == 0. && b["rate"] != 1
    {
        return Err("时间之瓶或游戏时间错误".into());
    }
    for (key, p) in entries(&s["pools"]) {
        let (dim, pid) = key.split_once(':').ok_or("资源池编号错误")?;
        let def = &db["dims"][dim]["pools"][pid];
        if !p.is_object()
            || !bounded(&p["work"])
            || !p["n"].is_u64()
            || !(p["item"].is_null() && p["n"] == 0 && def["defaultItem"].is_null()
                || arr(&def["table"]).iter().any(|r| r[0] == p["item"])
                    && (1..=1000000).contains(&num(&p["n"])))
        {
            return Err(format!("资源池错误 {key}"));
        }
    }
    let uid = num(&s["uid"]);
    let mut ids = HashSet::with_capacity(
        ["devices", "containers", "jobs", "edges", "networks"]
            .iter()
            .map(|&k| arr(&s[k]).len())
            .sum(),
    );
    for (key, prefix) in [
        ("devices", 'd'),
        ("containers", 'c'),
        ("jobs", 'j'),
        ("edges", 'e'),
        ("networks", 'n'),
    ] {
        for d in arr(&s[key]) {
            let id = st(&d["id"]);
            if !ids.insert(id)
                || !id
                    .strip_prefix(prefix)
                    .and_then(|n| n.parse::<u64>().ok())
                    .is_some_and(|n| n > 0 && n < uid)
            {
                return Err(format!("实体编号错误 {id}"));
            }
            match prefix {
                'd' | 'c' => {
                    let item = &db["items"][st(&d["type"])];
                    if item[if prefix == 'd' { "device" } else { "container" }] != true
                        || !d["deployed"].is_boolean()
                    {
                        return Err(format!("设备或容器错误 {id}"));
                    }
                    // A radio link has no edge. Even a paused receiver can take a packet.
                    // Fail before advancing or re-exporting a partially simulated factory.
                    if d["deployed"] == true
                        && (item["wirelessTransmitter"] == true || item["wirelessCharger"] == true)
                    {
                        return Err(format!(
                            "无线设备 wireless device {} requires GTIdle 0.13.12",
                            st(&d["type"])
                        ));
                    }
                    if d["config"].get("wirelessTarget").is_some()
                        || d["config"].get("wirelessMode").is_some()
                    {
                        return Err("wireless config requires GTIdle 0.13.12 validation".into());
                    }
                    if d["active"]["keepOutputs"] == true
                        || (d["config"]["voidOverflow"] == true && d["output"] != "machine")
                    {
                        return Err(
                            "已付款产物 paid batch keepOutputs requires GTIdle 0.13.12".into()
                        );
                    }
                    if let Some(fuel) = d.get("nativeFuelItem") {
                        if !(accepts_solid_fuel(item) || d["type"] == "furnace")
                            || !solid_fuel_key(st(fuel))
                        {
                            return Err("自动燃料筛选无效".into());
                        }
                    }
                    if let Some(limit) = d.get("nativeFuelLimit") {
                        if !accepts_solid_fuel(item)
                            || !limit.as_u64().is_some_and(|n| (1..=64).contains(&n))
                        {
                            return Err("固体锅炉进料上限无效".into());
                        }
                    }
                    if d.get("nativeOrderFeed").is_some_and(|v| !v.is_boolean()) {
                        return Err("订单供料选项无效".into());
                    }
                    for k in ["config", "fluidWork"] {
                        if !d[k].is_null() && !d[k].is_object() {
                            return Err(format!("设备字段无效 {k}"));
                        }
                    }
                    if !d["config"]["counts"].is_null() && !d["config"]["counts"].is_object() {
                        return Err("端口配置无效".into());
                    }
                    if d["type"] == "cleanroom"
                        && !d["cleanliness"].is_null()
                        && !d["cleanliness"]
                            .as_f64()
                            .is_some_and(|v| (0. ..=10000.).contains(&v))
                    {
                        return Err("洁净度无效".into());
                    }
                    if let Some(c) = d.get("casting") {
                        if item["machineType"] != "smeltery"
                            || !c["molten"].is_object()
                            || !c["output"].is_object()
                            || entries(&c["molten"]).any(|(k, v)| {
                                !id_in(&db["metals"], k) || !v.is_u64() || num(v) > 103680
                            })
                        {
                            return Err("熔融金属无效".into());
                        }
                        if c["version"] == 3 {
                            if let Some(feed) = c.get("nativeFeed") {
                                if db["melting"][st(&feed["item"])].is_null()
                                    || !(1..=999).contains(&num(&feed["remaining"]))
                                {
                                    return Err("冶炼炉供料任务无效".into());
                                }
                            }
                            let n = num(&c["layers"]);
                            if !(1..=8).contains(&n)
                                || arr(&c["heat"]).len() != 9 * n as usize
                                || !c["stations"].is_array()
                                || !c["order"].is_array()
                                || arr(&c["stations"]).iter().any(|p| !p.is_object())
                                || entries(&c["molten"]).map(|(_, v)| num(v)).sum::<u64>()
                                    > 12960 * n
                            {
                                return Err("炉体容量或格位错误".into());
                            }
                        }
                    }
                    if prefix == 'd' {
                        amounts(&d["buffer"], db, false)?;
                        for side in ["in", "out"] {
                            amounts(&d["itemBuffer"][side], db, true)?
                        }
                    } else {
                        amounts(&d["inventory"], db, true)?;
                        amounts(&d["fluids"], db, false)?
                    }
                    if !d["content"].is_null()
                        && (db["items"][st(&d["content"]["id"])]["fluid"] != true
                            || !bounded(&d["content"]["n"])
                            || real(&d["content"]["n"]) > real(&item["volume"]))
                    {
                        return Err(format!("容器内容错误 {id}"));
                    }
                }
                'j' => {
                    if db["recipes"][st(&d["recipe"])].is_null()
                        || !bounded(&d["remaining"])
                        || arr(&d["machines"]).is_empty()
                        || arr(&d["machines"]).iter().any(|m| !ids.contains(st(m)))
                        || !(1..=999).contains(&num(&d["n"]))
                        || d["batchVersion"] == 1
                            && (arr(&d["batchOutputs"]).len() != num(&d["n"]) as usize
                                || num(&d["completed"]) >= num(&d["n"]))
                    {
                        return Err(format!("加工任务错误 {id}"));
                    }
                }
                'e' if !ids.contains(st(&d["from"])) || !ids.contains(st(&d["to"])) => {
                    return Err(format!("连接端点错误 {id}"))
                }
                _ => (),
            }
        }
    }
    if !s["tinkers"]["tools"].is_array()
        || arr(&s["tinkers"]["tools"]).len() > 10000
        || !s["tinkers"]["uid"].is_u64()
    {
        return Err("匠魂记录错误".into());
    }
    Ok(())
}

fn check_space(s: &V) -> Result<()> {
    let bound = |k: &str, max: f64| s[k].as_f64().is_some_and(|v| (0.0..=max).contains(&v));
    let phase = st(&s["phase"]);
    if !matches!(phase, "idle" | "countdown" | "ascent" | "landed")
        || !bound("fuel", 1000.)
        || !bound("countdown", 400.)
        || !s["countdown"].is_u64()
        || !bound("ticks", 1400.)
        || !s["ticks"].is_u64()
        || !bound("height", 1202.)
        || real(&s["height"]) < 64.
        || !bound("fraction", 1.)
        || real(&s["fraction"]) >= 1.
        || ["rocketInstalled", "padInstalled", "moonLanded"]
            .iter()
            .any(|&k| !s[k].is_boolean())
        || (phase != "idle" || real(&s["fuel"]) > 0.) && s["rocketInstalled"] != true
        || s["rocketInstalled"] == true && s["padInstalled"] != true
        || s["moonLanded"] != (phase == "landed")
    {
        return Err("航天状态错误".into());
    }
    let b = &s["wither"];
    if b.is_null() {
        return Ok(());
    }
    let c = &b["combat"];
    let phase = st(&c["phase"]);
    if !matches!(st(&b["dim"]), "nether" | "overworld")
        || !bounded(&b["hp"])
        || real(&b["hp"]) > 300.
        || !bounded(&b["spawn"])
        || real(&b["spawn"]) > 11.
        || !bounded(&b["regen"])
        || real(&b["regen"]) >= 1.
        || c["version"] != 1
        || !matches!(
            phase,
            "intro" | "dodge" | "counter" | "transition" | "victory" | "defeat"
        )
        || !bounded(&c["elapsed"])
        || real(&c["elapsed"])
            >= match phase {
                "counter" => 3.,
                "transition" => 2.,
                _ => 0.00001,
            }
        || !c["round"].is_u64()
        || !(1..=1_000_000).contains(&num(&c["round"]))
        || !c["seed"].is_u64()
        || !(1..=u32::MAX as u64).contains(&num(&c["seed"]))
        || !c["playerHp"].is_u64()
        || num(&c["playerHp"]) > 20
        || !c["enraged"].is_boolean()
        || !matches!(
            st(&c["pattern"]),
            "cage" | "sweep" | "burst" | "souls" | "wall" | "aimed"
        )
        || (phase == "victory") != (real(&b["hp"]) == 0.)
        || (phase == "defeat") != (num(&c["playerHp"]) == 0)
        || (phase == "intro") != (real(&b["spawn"]) > 0.)
        || real(&b["hp"]) > 0. && real(&b["hp"]) <= 150. && c["enraged"] != true
    {
        return Err("凋灵战斗状态错误".into());
    }
    Ok(())
}
