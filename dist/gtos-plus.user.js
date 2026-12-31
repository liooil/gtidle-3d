// ==UserScript==
// @name         放置格雷 GTIdle GTOS+ 完整命令行
// @namespace    https://github.com/liooil/gtidle-3d/gtos-plus
// @version      1.2.0
// @description  为《放置格雷 GTIdle》原版 GTOS 增加进度、采集、制造、工厂、航天、凋灵与时间之瓶命令，独立运行。
// @author       liooil
// @license      MIT
// @homepageURL  https://github.com/liooil/gtidle-3d
// @supportURL   https://github.com/liooil/gtidle-3d/issues
// @match        https://www.bilibili.com/toy/GTIdle/*
// @match        https://*.bilibilitoy.com/toy/GTIdle/*
// @grant        none
// @sandbox      raw
// @run-at       document-idle
// ==/UserScript==

(function() {
  "use strict";
  function factoryHelp(define2) {
    define2("refill 设备 物品ID 数量", "从背包及当前维度箱子按顺序补足机器输入，数量为补足后的目标");
    define2("smelt 配方ID [批数]", "提交熔炉任务，关窗后实时生产，用 jobs 查看、unload 取出");
    define2("stash 箱子 [物品ID]", "将背包中的普通材料转存到箱子，无参数时转存所有普通材料");
    define2("take 设备 物品ID [数量] [out|in]", "从机器物品格取到背包");
    define2("unload 设备", "将所有固体成品和副产品从输出格取回");
    define2("put 设备 物品ID [数量] [库存ID]", "从背包或箱子投料（部分堆叠需要一个空格）");
    define2("process 设备 配方ID [批数]", "空闲机器下单并补齐固体。关窗后实时生产，需自行供电和供液，用 unload 取出");
    define2("storage [库存ID]", "列出库存、随身桶和工具实例，指定 inventory 或箱子 ID 查看格子");
    define2("transfer 物品ID 数量 源 目标 [实例ID]", "背包 inventory 和箱子间转移");
    define2("discard 物品ID 数量 [实例ID]", "丢弃指定物资或工具耐久，不可撤回");
    define2("bucket 桶类型ID", "选择采集流体用的桶，例如 bucket clayBucket");
    define2("pour 桶实例ID 设备 [流体ID] [槽号]", "与机器或储罐交换流体，槽号从 0 起");
    define2("cell 单元物品ID 设备 [流体ID] [槽号]", "用随身的流体单元交换流体，空单元用 emptyCell");
    define2("slots 设备 [接口组] [数量]", "查询/设置接口数量，如 slots d7 wire:eu:in 2");
    define2("rule 设备 接口 [白名单|黑名单|off|物品ID] [ID列表]", "使用螺丝刀修改接口过滤，列表用逗号隔开。不带规则只查询");
    define2("gate 传送门 item|pipe|wire|remove in|out|接口ID [流体ID]", "增删下界门成对接口");
    define2("expand left|right|top|bottom [次数]", "消耗泥土推进工厂边界扩张");
    define2("transform 设备 输入电压 输出电压", "设置变压器");
    define2("battery 设备 电池ID [数量|off]", "安装电池，off 取下一个");
    define2("fuse 设备 保险丝ID|off", "装入或取出保险丝");
    define2("bookmark 配方ID [off]", "收藏自动合成子配方，off 删除收藏");
    define2("parts 结构ID", "查看多方块材料和库存");
    define2("pack 设备", "回收已清空的设备");
    define2("dismantle 设备 [confirm]", "预览拆除与返还。confirm 允许损失余电和余热，拒绝丢弃物资、未完工订单或溢出返还物");
    define2("cancel 设备或任务ID", "取消机器订单或停止未完成的加工批次");
    define2("room 设备 洁净室ID|off", "设置所用的洁净室");
    define2("channel 设备 item|fluid 物品ID|off", "设置节点物品或流体");
    define2("power 设备", "电气参数、能量、洁净度和机器缓存");
    define2("repair 工具实例ID [once|full]", "在工具装配台修复匠魂工具");
    define2("casting 冶炼炉 [操作] [参数] [参数]", "不带操作查看炉况。install faucet 或 install castingTable|castingBasin 浇注口号，lava [桶ID]，put heat|cast|item 格号=物品ID，take heat|cast|item 格号，pour 浇注口号 [auto]，bottom 金属。加热格从 0 起，模具和铸件格用浇注口号。");
  }
  function sourceCell(g, storage, item) {
    const index = g.storageCells(storage).findIndex((c) => c?.item === item);
    if (index < 0) throw Error(storage + " 没有 " + item);
    return index;
  }
  function insert(g, d, item, n, storage) {
    while (n > 0) {
      let index = sourceCell(g, storage, item);
      const source = g.storageCells(storage)[index];
      if (!source || !(source.n > 0)) throw Error("库存格无效");
      const slots = g.machineItemCells(d, "in");
      let target = slots.findIndex((c) => c?.item === item && c.n < 64);
      if (target < 0) target = slots.indexOf(null);
      if (target < 0) throw Error("机器输入格已满");
      const count = Math.min(n, source.n, 64 - (slots[target]?.n || 0));
      if (count < source.n) index = g.splitStorageCell(storage, index, count);
      g.putStorageCellInMachine(storage, index, d.id, "in", target);
      n -= count;
    }
  }
  function unload(g, d) {
    const outputs = { ...d.itemBuffer?.out };
    for (const [item, count] of Object.entries(outputs))
      for (let left = count; left > 0; left -= 64) g.takeMachineItem(d.id, "out", item, Math.min(64, left));
    return outputs;
  }
  function processOrder(api, d, id, n) {
    const { game: g } = api;
    const recipe = g.machineRecipes(d.type).find((r) => r.id === id);
    if (!recipe || g.automaticOnlyMachine(d.type)) throw Error("请用 recipes 查看可下单的配方");
    if (d.active || d.order && !d.order.automatic || d.queue?.length || g.state.groups.some((x) => x.members.includes(d.id)))
      throw Error("请选择空闲且未编组的机器");
    if (Object.values(d.itemBuffer?.out || {}).some((v) => v > 0)) throw Error("请先清空机器输出格");
    if (g.state.jobs.some((job) => job.machines.includes(d.id))) throw Error("该机器仍有加工任务");
    api.gtos("order " + d.id + " " + id + " " + n);
    const needs = { ...recipe.catalysts };
    for (const [item, count] of Object.entries(recipe.input ?? {})) needs[item] = (needs[item] || 0) + count * n;
    fillInputs(api, d, needs);
    return `已下单 ${d.id} · ${id} ×${n}，关闭 GTOS 后实时运行，完成后用 unload ${d.id} 取出`;
  }
  function fillInputs(api, d, needs) {
    const { game: g, items, ui: { dim } } = api;
    for (const [item, count] of Object.entries(needs)) {
      if (items[item].fluid) continue;
      let missing = count - (d.itemBuffer?.in[item] || 0);
      for (const source of ["inventory", ...g.storagePools(dim).map((box) => box.id)]) {
        if (missing <= 0) break;
        const available = items[item].container || items[item].device ? g.storageCells(source, dim).reduce((sum, cell) => sum + (cell?.item === item ? cell.n : 0), 0) : g.storedCount(item, source, dim);
        const amount = Math.min(available, missing);
        if (amount > 0) insert(g, d, item, amount, source);
        missing -= amount;
      }
      if (missing > 0) throw Error("还缺 " + item + " ×" + missing);
    }
  }
  function smelt(api, id, batches) {
    const { game: g, recipes, ui: { dim } } = api;
    const r = recipes.find((r2) => r2.id === id && r2.machine === "furnace" && r2.fuelTicks);
    if (!r) throw Error("请选择普通熔炉配方");
    if (r.n * batches > 64) throw Error("成品超过单格容量，请分批烧制并取出");
    g.craft(id, batches, dim);
    const job = g.state.jobs.at(-1);
    if (!job || job.recipe !== id) throw Error("未能提交熔炉任务");
    return `已提交 ${job.id} · ${r.out} ×${r.n * batches}，关闭 GTOS 后实时烧制，完成后用 unload ${job.machines[0]} 取出`;
  }
  function casting(g, d, [op, arg, value], number2) {
    const info = () => JSON.stringify({ ...g.smelteryInfo(d.id), lava: d.buffer.lava, casting: d.casting });
    if (!op) return { text: info() };
    switch (op) {
      case "install":
        g.installSmeltery(d.id, arg, value == null ? void 0 : number2(value));
        break;
      case "lava": {
        const bucket = arg || g.state.containers.find((c) => c.storage === "inventory" && c.content?.id === "lava")?.id;
        g.fillSmelteryLava(d.id, bucket);
        break;
      }
      case "put": {
        const [idx, item] = (value || "").split("=");
        if (!item) throw Error("例如 casting d5 put heat 0=copper");
        g.putSmelterySlot(d.id, arg, number2(idx, 999, 0), "inventory", sourceCell(g, "inventory", item));
        break;
      }
      case "take":
        g.takeSmelterySlot(d.id, arg, number2(value, 999, 0));
        break;
      case "pour":
        g.runSmelteryFaucet(d.id, number2(arg), value === "auto");
        break;
      case "bottom":
        g.selectSmelteryMetal(d.id, arg);
        break;
      default:
        throw Error("未知操作，请输入 help casting");
    }
    return { text: info(), changed: true };
  }
  function factory(api, cmd, args, number2) {
    const { game: g, ui: { dim }, items, recipes } = api;
    const s = g.state;
    const [a, b, c, d, e] = args;
    const read2 = (text) => ({ text });
    const done = (text = "已执行 " + cmd + " " + args.join(" ")) => ({ text, changed: true });
    function entity(ref) {
      const id = api.gtos('info "' + ref + '"').text.split(" ")[0];
      const found = g.node(id);
      if (!found) throw Error("找不到设备，请用 find 查看编号");
      return found;
    }
    function check(item) {
      if (!Object.hasOwn(items, item)) throw Error("未知物品 " + item);
    }
    switch (cmd) {
      case "refill":
        check(b);
        if (items[b].fluid) throw Error("流体请用管道或 pour");
        fillInputs(api, entity(a), { [b]: number2(c, 999) });
        break;
      case "process":
        return done(processOrder(api, entity(a), b, number2(c ?? 1)));
      case "smelt":
        return done(smelt(api, a, number2(b ?? 1)));
      case "storage": {
        if (a) {
          const cells = g.storageCells(a, dim);
          const lines = cells.flatMap((cell, i) => cell ? [`格 ${i} · ${cell.item} ${items[cell.item]?.name || ""} ×${cell.n}${cell.entity ? " · " + cell.entity : ""}`] : []);
          return read2([`${a} 已用 ${lines.length}/${cells.length} 格`, ...lines].join("\n"));
        }
        const pack = g.storage("inventory", dim);
        return read2([
          "inventory 背包 " + pack.used + "/" + pack.slots,
          ...s.containers.filter((x) => x.storage === "inventory" || x.dim === dim).map((x) => x.id + " " + x.type + " " + (x.storage || "已部署") + " " + JSON.stringify(x.content || x.fluids)),
          ...g.tinkersTools().map((t) => t.id + " " + t.type + " " + t.durability + "/" + t.maxDurability)
        ].join("\n"));
      }
      case "put":
        check(b);
        insert(g, entity(a), b, number2(c ?? 1), d || "inventory");
        break;
      case "take":
        check(b);
        g.takeMachineItem(entity(a).id, d || "out", b, number2(c ?? 1, 64));
        break;
      case "unload":
        return done("取出 " + JSON.stringify(unload(g, entity(a))));
      case "stash": {
        const box = entity(a);
        if (b) check(b);
        for (const [id, n] of Object.entries(s.inventory)) {
          if (n > 0 && (!b || b === id)) g.transfer(id, n, "inventory", box.id, dim);
        }
        break;
      }
      case "transfer":
        check(a);
        g.transfer(a, number2(b, 1e6), c, d, dim, e);
        break;
      case "discard":
        check(a);
        g.discard(a, number2(b, 1e6), dim, c);
        break;
      case "bucket":
        if (!g.isBucket(a) || !g.count(a)) throw Error("请指定已有的桶类型");
        (s.settings.gatherTools ??= {}).bucket = a;
        break;
      case "bookmark": {
        if (!recipes.some((r) => r.id === a)) throw Error("配方不存在");
        if (b && b !== "off") throw Error("用 bookmark 配方ID [off] 收藏或取消");
        const list = (s.bookmarks ??= { items: [], recipes: [] }).recipes;
        if (b === "off") s.bookmarks.recipes = list.filter((id) => id !== a);
        else if (!list.includes(a)) list.push(a);
        break;
      }
      case "pour":
      case "cell": {
        const target = entity(b);
        const slot = d == null ? null : number2(d, 999, 0);
        const container = items[target.type].container || target.type === "cauldron";
        if (cmd === "cell") {
          const i = sourceCell(g, "inventory", a);
          if (container) g.useFluidCellOnContainer("inventory", i, target.id, dim);
          else g.useFluidCellOnMachine("inventory", i, target.id, c, dim, slot);
        } else if (container) g.useBucketOnContainer(a, target.id, dim);
        else g.useBucketOnMachine(a, target.id, c, dim, slot);
        break;
      }
      case "slots": {
        const x = entity(a);
        const limits = g.portLimits(x.id).filter((t) => !b || t.key === b);
        if (!limits.length) throw Error("没有该接口组");
        if (!c) return read2(limits.map((t) => t.key + " " + t.count + "/" + t.max).join("\n"));
        const counts = { ...x.config?.counts, [b]: number2(c, limits[0].max, 0) };
        g.configureNode(x.id, { ...x.config, counts });
        break;
      }
      case "rule": {
        const x = entity(a);
        if (!g.ports(x.id).some((p) => p.key === b && p.kind !== "wire")) throw Error("请用 ports 查询物流接口");
        if (!c) return read2(JSON.stringify(x.portFilters?.[b] ?? null));
        let filter = null;
        if (["白名单", "黑名单"].includes(c)) {
          if (!d) throw Error("请给出逗号分隔的 ID 列表");
          filter = { mode: c === "白名单" ? "whitelist" : "blacklist", items: d.split(/[,，]/) };
          filter.items.forEach(check);
        } else if (c !== "off") {
          check(c);
          filter = c;
        }
        return done(g.configureToolPort(x.id, b, "filter", filter).message);
      }
      case "gate":
        if (b === "remove") g.editPortalPort(entity(a).id, null, c);
        else g.editPortalPort(entity(a).id, { kind: b, direction: c, fluid: d });
        break;
      case "expand": {
        if (!["left", "right", "top", "bottom"].includes(a)) throw Error("请选择工厂边界方向");
        const n = number2(b ?? 1);
        for (let i = 0; i < n; i++) g.growBoard(dim, a);
        return done(JSON.stringify(g.boardBounds(dim)) + " " + JSON.stringify(g.boardGrowthInfo(dim, a)));
      }
      case "transform":
        g.setTransformer(entity(a).id, number2(b, 1e7), number2(c, 1e7));
        break;
      case "battery":
        check(b);
        if (c === "off") g.removeBattery(entity(a).id, b);
        else g.installBattery(entity(a).id, b, number2(c ?? 1));
        break;
      case "fuse":
        if (b === "off") g.removeFuse(entity(a).id);
        else {
          check(b);
          g.installFuse(entity(a).id, b);
        }
        break;
      case "parts": {
        if (!api.structures.some((r) => r.id === a)) throw Error("请用 structures 查找结构 ID");
        return read2(Object.entries(g.structureInputs(a, {})).map(([id, n]) => id + " " + items[id].name + " " + g.count(id) + "/" + n).join("\n"));
      }
      case "pack":
        g.pack(entity(a).id);
        break;
      case "dismantle": {
        const ids = [entity(a).id];
        const preview = g.dismantle(ids, { preview: true });
        if (!b) return read2(JSON.stringify(preview));
        if (b !== "confirm") throw Error("请用 dismantle 设备 confirm 确认拆除");
        if (preview.overflow || preview.processing || Object.keys(preview.destroyed ?? {}).length || Object.keys(preview.unfinished ?? {}).length)
          throw Error("请先清空设备、完成加工并确保背包空间足够");
        const result = g.dismantle(ids, { discardContents: true, contentsKey: preview.contentsKey });
        if (!result.completed) throw Error("拆除未完成");
        return done("已拆除，返还 " + JSON.stringify(result.returned) + "，损失余电 " + result.energy + " EU、余热 " + result.heat);
      }
      case "cancel":
        if (s.jobs.some((job) => job.id === a)) g.cancelJob(a);
        else g.cancel(entity(a).id);
        break;
      case "room":
      case "channel": {
        const x = entity(a);
        const config = { counts: {}, ...x.config };
        if (cmd === "room") {
          if (b === "off") delete config.cleanroom;
          else {
            const room = entity(b);
            if (!items[room.type].cleanroom) throw Error("请选择洁净室");
            config.cleanroom = room.id;
          }
        } else {
          if (b !== "item" && b !== "fluid") throw Error("请选择 item 或 fluid");
          if (c === "off") delete config[b];
          else {
            check(c);
            config[b] = c;
          }
        }
        g.configureNode(x.id, config);
        break;
      }
      case "power": {
        const x = entity(a);
        const info = [x.id + " " + items[x.type].name + " · " + (x.status ?? "待机")];
        if (items[x.type].wirelessTransmitter && g.wirelessInfo) {
          const link = g.wirelessInfo(x);
          info.push(link.target ? `送电目标 ${link.target.id} · ${link.distance} 格 · 损耗 ${link.loss} EU · 送达 ${link.delivered} EU/t` : "未指定受电设备，使用 config " + x.id + " target=设备");
          info.push("可选目标 " + (g.wirelessTargets?.(x).map((d2) => d2.id).join(" ") || "无"));
        }
        if (items[x.type].wirelessCharger && g.wirelessChargerInfo) {
          const w = g.wirelessChargerInfo(x);
          info.push(`充电 mode=${w.mode} · 距原点 ${Math.floor(w.distance)} 格 · 上轮 ${w.charged} EU · ${w.status}`);
        }
        info.push(JSON.stringify({ ...x, electric: g.electricDeviceInfo(x) }));
        return read2(info.join("\n"));
      }
      case "repair":
        if (b && !["once", "full"].includes(b)) throw Error("修复模式请选择 once 或 full");
        g.repairTinker(a, b);
        break;
      case "casting":
        return casting(g, entity(a), args.slice(1), number2);
      default:
        throw Error("未知终端命令");
    }
    return done();
  }
  const STARTER = 800;
  const ordinary = 1, mining = 10, fluid = 60, search = 2, round = 12;
  const basic = /* @__PURE__ */ new Set(["stone", "coal", "log", "gravel", "flint"]);
  const openingPools = /* @__PURE__ */ new Set(["forest", "river", "cave"]);
  const seconds = (value) => +value.toFixed(6);
  function initializeStarter(state) {
    if (state.mode === "demo" && state.nativeStarter === void 0 && !state.stats.clicks && !state.stats.gathered && !state.stats.crafted && !Object.keys(state.history).length) state.nativeStarter = STARTER;
  }
  function allowance(state) {
    if (state.mode !== "demo" || state.history.furnace) return 0;
    const left = state.nativeStarter ?? 0;
    return Number.isSafeInteger(left) ? Math.max(0, Math.min(STARTER, left)) : 0;
  }
  function fees(state) {
    return `普通点击 ${ordinary}、采矿 ${mining}、装液 ${fluid}、探索/换池/探矿 ${search}、凋灵每回合 ${round} 瓶秒。
时间之瓶剩余 ${seconds(state.timeBottle.seconds)} 秒，开局额度 ${allowance(state)}/${STARTER}。
普通档限主世界 log、stone、coal、gravel、flint 采集及 forest、river、cave 探索/换池，制成熔炉后失效。
原版加速每额外推进 1 游戏秒耗 1 瓶秒，不能抵用开局额度。`;
  }
  function debit(g, cost, eligible = false) {
    const s = g.state;
    const credit = eligible ? Math.min(allowance(s), cost) : 0;
    const price = cost - credit;
    const bottle = s.timeBottle;
    if (!Number.isFinite(bottle.seconds) || bottle.seconds < price)
      throw Error(`时间之瓶不足，此动作需 ${price} 秒，剩余 ${seconds(bottle.seconds)} 秒。整条命令已回滚`);
    if (credit) s.nativeStarter = allowance(s) - credit;
    bottle.seconds -= price;
    if (bottle.seconds === 0 && bottle.rate !== 1) g.setTimeRate(1);
  }
  function chargeClick(g, dim, items, id) {
    const item = items[id];
    if (!item) throw Error("这里暂时没有发现资源，请探索");
    const cost = item.fluid ? fluid : item.gatherRole === "pick" || id === "aluminiumGravelOre" ? mining : ordinary;
    debit(g, cost, dim === "overworld" && basic.has(id));
  }
  function chargeSearch(g, dim, pool) {
    debit(g, search, dim === "overworld" && !!pool && openingPools.has(pool));
  }
  function chargeRound(g) {
    debit(g, round);
  }
  const directions = [{ x: 0, y: 0 }, ...Array.from({ length: 16 }, (_, i) => ({ x: Math.cos(i * Math.PI / 8), y: Math.sin(i * Math.PI / 8) }))];
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  function distance(x, y, shape, time) {
    if (shape.type === "rect") {
      return Math.hypot(x - clamp(x, shape.x, shape.x + shape.w), y - clamp(y, shape.y, shape.y + shape.h));
    }
    if (shape.type === "circle") return Math.hypot(x - shape.x, y - shape.y) - shape.r;
    if (shape.type === "beam") {
      const angle = shape.startAngle + shape.sweep * (time - shape.birth) / (shape.until - shape.birth);
      const u = Math.cos(angle), v = Math.sin(angle);
      const projection = clamp((x - shape.x) * u + (y - shape.y) * v, 0, shape.length);
      return Math.hypot(x - shape.x - projection * u, y - shape.y - projection * v) - shape.width / 2;
    }
    return Infinity;
  }
  function dodge({ player: p, bounds: b, time, bullets, hazards, warnings }) {
    let best = Infinity, choice = directions[0];
    for (const dir of directions) {
      let cost = 0;
      for (let i = 1; i <= 10; i++) {
        const dt = i * 0.06;
        const x = clamp(p.x + dir.x * 180 * dt, b.x + p.r, b.x + b.w - p.r);
        const y = clamp(p.y + dir.y * 180 * dt, b.y + p.r, b.y + b.h - p.r);
        let gap = 55;
        for (const m of bullets) {
          const dx = x - m.x - m.vx * dt, dy = y - m.y - m.vy * dt;
          if (Math.abs(dx) < 80 && Math.abs(dy) < 80) gap = Math.min(gap, Math.hypot(dx, dy) - m.r);
        }
        for (const h of hazards) {
          if (time + dt < h.until) gap = Math.min(gap, distance(x, y, h, time + dt));
        }
        for (const w of warnings) {
          if (time + dt >= w.until) gap = Math.min(gap, distance(x, y, w, time + dt));
        }
        const edge = Math.min(x - b.x, b.x + b.w - x, y - b.y, b.y + b.h - y);
        cost += Math.max(0, 42 - edge) * 0.05;
        if (dt >= p.invuln) cost += (gap < p.r + 2 ? 1e4 : (55 - gap) ** 2) / i;
        if (cost > best) break;
      }
      if (cost < best) {
        best = cost;
        choice = dir;
      }
    }
    return choice;
  }
  function fightWither(g, items, tool) {
    const wear = items[tool]?.electric ? 10 : 1;
    if (items[tool]?.toolKind !== "sword" || g.count(tool) < wear) throw Error("请指定已有的剑，例如 wither fight tconSteelSword");
    const start = g.witherBattleInfo();
    if (!start.active) g.summonWither();
    else if (start.phase === "defeat") throw Error("上次战斗已失败。用 wither retry 重新消耗召唤材料");
    else if (start.phase === "victory") throw Error("已获胜，请用 wither claim 领奖");
    g.witherBattleAction("resume");
    let attacks = 0, paidRound = 0, move;
    for (let frame = 0; frame < 12e3; frame++) {
      const battle = g.witherBattleInfo();
      if (battle.phase === "victory" || battle.phase === "defeat") {
        return `${battle.phase === "victory" ? "胜利" : "战败"} · 反击 ${attacks} 次，剩余生命 ${battle.playerHp}，` + (battle.phase === "victory" ? "用 wither claim 领取下界之星" : "本次召唤材料已消耗");
      }
      if (battle.phase !== "transition" && paidRound !== battle.round) {
        if (g.count(tool) < wear) {
          g.witherBattleAction("pause");
          return "剑的耐久已耗尽，更换武器后用 wither fight 继续";
        }
        chargeRound(g);
        paidRound = battle.round;
        move = void 0;
      }
      if (battle.phase === "counter" && battle.elapsed >= 1.49) {
        g.attackWither(tool);
        attacks++;
      } else {
        if (battle.phase === "dodge" && (!move || frame % 2 === 0)) move = dodge(battle.arena);
        g.stepWitherBattle(0.05, move);
      }
    }
    g.witherBattleAction("pause");
    return "战斗已暂停，用 wither fight 继续";
  }
  const rates = [1, 2, 5, 10];
  const choices = rates.map((rate) => rate + "x");
  const speedUsage = "speed [" + choices.join("|") + "|off]";
  const speedHint = "speed 查看倍率和余额，" + choices.join(" / ") + " 可选。关窗后按原版倍率运行，speed off 恢复常速。";
  function speed(game, args, commit) {
    const { rate, seconds: balance } = game.state.timeBottle;
    const status = (value2) => `原版倍率 ${value2}x，时间之瓶剩余 ${seconds(balance)} 秒`;
    if (!args.length) return { text: status(rate) + "。可选 " + choices.join(" / ") + "。" };
    const option = args[0].toLowerCase();
    const value = ["off", "关闭", "不使用"].includes(option) ? "1" : option.replace(/[x×]$/, "");
    const requested = rates.find((n) => String(n) === value);
    if (args.length !== 1 || requested === void 0)
      throw Error("请指定原版档位，例 speed 5x。用法 " + speedUsage);
    if (requested > 1 && (!Number.isFinite(balance) || balance <= 0)) throw Error("空瓶，无法加速");
    if (rate === requested) return { text: status(rate) };
    return commit(() => {
      const applied = game.setTimeRate(requested);
      if (applied !== requested || game.state.timeBottle.rate !== requested)
        throw Error("原版未接受该倍率，已回滚");
      return { text: status(applied), changed: true };
    });
  }
  const assembly = ["bench", "assemble-pad", "assemble-rocket", "deploy-pad", "deploy-rocket", "fuel"];
  const speedAliases = ["rate", "加速", "倍率", "速度", "时间之瓶"];
  function commandName(word) {
    const name = word.toLowerCase();
    if (name === "帮助") return "help";
    return speedAliases.includes(name) ? "speed" : name;
  }
  function parseCommand(line) {
    if (/[\r\n\0]/.test(line)) throw Error("请每次输入一条命令");
    const source = line.trim().replace(/^\//, "");
    const tokens = source.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) || [];
    if (!tokens.length || tokens.join("").replace(/\s/g, "") !== source.replace(/\s/g, ""))
      throw Error("请输入命令并检查引号，输入 help 查看帮助");
    const [word, ...args] = tokens.map((t) => t.replace(/["']/g, ""));
    const cmd = commandName(word);
    if (["wait", "clock", "tick", "run", "等待", "快进", "时钟"].includes(cmd))
      throw Error("网页版使用原版实时时钟，请关闭 GTOS 继续运行");
    return { cmd, args };
  }
  const help = /* @__PURE__ */ new Map();
  function define(usage, desc) {
    help.set(usage.split(" ")[0], usage + "  " + desc);
  }
  function gtosPlusCommandNames() {
    return [.../* @__PURE__ */ new Set(["help", ...help.keys()])].sort();
  }
  define("status", "当前模式、维度、游戏秒数、下一目标");
  define("progress", "查看主线、非可选、全节点进度及下一目标。主线包含在非可选进度内");
  define("goal [目标ID]", "查看下一目标或指定里程碑的条件，包括尚未完成的前置任务");
  define("dim [维度ID]", "列出维度或切换到已解锁维度（本会话）");
  define("inventory [关键词]", "可用物品、流体及工具耐久");
  define("items 关键词", "查物品 ID 或中文名");
  define("pools [池ID]", "本维度资源和可探索目标");
  define("gather 池ID [工具ID|hand] [次数]", "每次点击按当前资源选采集预设，不可用时空手。gather forest 2 用预设点击两次，hand 指定空手");
  define("explore 池ID [目标ID]", "探索一次，指定目标时最多探索 10000 次");
  define("default 池ID", "返回默认资源");
  define("probe 池ID 目标ID|off", "使用探矿器锁定目标，off 取消");
  define("collect 池ID 物品ID 数量 [工具ID|hand]", "探索后逐次选采集预设，显式工具或 hand 全程优先。液体按 mB 计，仍需装备桶");
  define("recipe 物品ID或配方ID [批数]", "查看对应配方、按批计算的原料和可用机器");
  define("craft 配方ID [批数]", "手工或熔炉制造，耗时任务关窗运行，用 jobs 查看");
  define("auto 配方ID [批数]", "按收藏配方自动合成");
  define("plan 配方ID [批数]", "检查自动合成步骤和缺料");
  define("jobs", "列出加工任务和机器订单");
  factoryHelp(define);
  define(speedUsage, speedHint + "也可用数字 1、2、5、10。关闭或不使用等同 off。每额外推进 1 游戏秒耗 1 瓶秒。别名 " + speedAliases.join("、"));
  define("fees", "查看自动操作费用、时间之瓶余额及开局额度");
  define("space", "航天工作台、平台、火箭和发射需求");
  define("wither [fight|claim|retry] [剑ID]", "查询凋灵。fight 剑ID 消耗召唤材料开始战斗或继续已有挑战，自动闪避与反击。胜利后 claim 领奖，失败后 retry 重新消耗材料召唤。");
  for (const [i, desc] of ["制造并部署 NASA 工作台", "制造 9 块所需的平台", "组装一级火箭", "部署平台", "部署火箭", "加注燃料"].entries())
    define(assembly[i], desc);
  define("launch", "启动登月倒计时，关窗后按原版倍率飞行，可用 speed 10x 设置倍率");
  define("quit", "关闭 GTOS，恢复实时模拟");
  const read = (text) => ({ text: String(text) });
  const write$1 = (text) => ({ text: String(text), changed: true });
  const rows = (lines) => lines.join("\n") || "没有匹配项";
  const match = (a, b) => a.toLowerCase().includes(b.toLowerCase());
  function number(str, max = 999, min = 1) {
    const n = Number(str);
    if (!Number.isSafeInteger(n) || n < min || n > max) throw Error("请输入 " + min + " 到 " + max + " 的整数");
    return n;
  }
  function describePlan(plan, items) {
    return [
      plan.ready ? "可以自动合成" : "暂时无法自动合成",
      ...plan.errors,
      ...plan.missing.map((m) => `缺少 ${m.id} ${items[m.id]?.name ?? ""} ×${m.n} ${m.unit}（${m.reason}）`),
      ...plan.pending.map((p) => `需${p.reason} · ${p.recipe} ×${p.batches} 批`),
      ...plan.steps.map((step, i) => `${i + 1}. ${step.recipe} ×${step.n}`)
    ].join("\n");
  }
  function progress(g, view, id) {
    const { nodes, next, completed, total } = g.progression();
    const main = nodes.filter((n) => n.main);
    const count = (list) => list.filter((n) => n.done).length + "/" + list.length;
    const brief = "主线 " + count(main) + " · 非可选 " + completed + "/" + total + " · 全节点 " + count(nodes) + (g.state.space?.moonLanded ? " · 已登月" : "");
    const target = next ? "下一目标 " + next.id + " " + next.title + " · " + next.desc : "非可选目标已全部完成";
    const label = (n) => (n.optional ? "可选" : n.main ? "主线" : "必需") + " · " + n.id + " " + n.title;
    if (view === "status") return brief + "\n" + target;
    if (view === "progress") return [brief, target, ...nodes.map((n) => (n.done ? "✓ " : "· ") + label(n))].join("\n");
    const node = id ? nodes.find((n) => n.id === id) : next;
    if (!node) return brief + "\n" + (id ? "找不到里程碑，请用 progress 查节点 ID" : target);
    const pre = node.requires.map((k) => nodes.find((n) => n.id === k)).filter((n) => n !== void 0).filter((n) => !n.done);
    return [
      brief,
      label(node),
      node.desc,
      ...pre.map((n) => "前置目标 " + n.id + " " + n.title),
      ...node.goals.map((t) => (t.done ? "✓ " : "· ") + t.id + " " + t.label)
    ].join("\n");
  }
  function flight(g) {
    const info = g.spaceAssemblyInfo();
    const state = g.spaceState();
    const need = (list) => list.map(({ id, n, have }) => id + " " + have + "/" + n).join("，");
    return [
      "NASA 工作台 " + (info.bench ? "已部署" : "未部署，请用 recipe nasaWorkbench 查看材料"),
      "平台 " + (state.padInstalled ? "已部署" : info.padCount + "/9  " + need(info.pad)),
      "火箭 " + (state.rocketInstalled ? "已部署" : info.rocketCount + "/1  " + need(info.rocket)),
      "燃料 " + state.fuel + "/1000 mB  库存 " + info.fuel + " mB  高度 " + state.height.toFixed(1),
      state.moonLanded ? "已在月面着陆，可用 dim moon 进入月球" : state.phase === "idle" ? "发射需求 " + (need(g.launchRequirements()) || "已满足") : "任务进行中，关闭 GTOS 后继续飞行"
    ].join("\n");
  }
  function resourceSlot(items, id) {
    if (items[id]?.mobHealth) return "sword";
    if (items[id]?.fluid) return "bucket";
    if (["log", "resin"].includes(id)) return "axe";
    if (["dirt", "sand", "gravel", "clay", "snowBlock", "aluminiumGravelOre"].includes(id)) return "shovel";
    if (["stick", "string", "sugarCane", "slimeBall", "wool", "gunpowder", "dyeSquidInk", "blaze", "blazePowder"].includes(id))
      return "sword";
    return "pick";
  }
  function gatherTool(g, items, id, explicit) {
    if (items[id]?.requiredTool) {
      const required = g.forestryGatherTool?.(id);
      if (required && explicit !== void 0 && explicit !== required)
        throw Error("该资源需要专用工具 " + required);
      return explicit ?? (required && items[required]?.tool ? required : "hand");
    }
    if (explicit !== void 0) return explicit;
    const mounted = g.state.settings.gatherTools?.[resourceSlot(items, id)];
    if (!mounted || mounted === "hand") return "hand";
    const item = items[mounted];
    return item?.tool && g.count(mounted) >= (item.electric ? 10 : 1) ? mounted : "hand";
  }
  function resources(g, items, dim, cmd, a) {
    const [pid, arg, amount, tool] = a;
    const defs = g.pools(dim);
    const describe = (d) => {
      const at = g.state.pools[dim + ":" + d.id];
      return d.id + " " + d.name + "  " + (at ? (at.item || "空") + " ×" + at.n + "  进度 " + at.work : "初始 " + (d.defaultItem || "空")) + (pid ? "\n资源 " + d.table.map((t) => t[0]).join(" ") : "");
    };
    if (cmd === "pools" && !pid) return read(rows(defs.map(describe)));
    const def = defs.find((p) => p.id === pid);
    if (!def) throw Error("请用 pools 查看本维度资源池");
    if (cmd === "pools") return read(describe(def));
    const pool = () => g.pool(dim, pid);
    const roll = (useDefault = false) => {
      chargeSearch(g, dim, pid);
      if (useDefault) g.defaultResource(dim, pid);
      else g.skip(dim, pid);
    };
    const seek = (target) => {
      if (target && !def.table.some(([id]) => id === target)) throw Error("资源池中没有 " + target);
      if (!target) return roll();
      if (target === def.defaultItem && !def.infinite) return roll(true);
      for (let i = 0; i < 1e4; i++) {
        roll();
        if (pool().item === target) return;
      }
      throw Error("探索达到上限");
    };
    const before = g.state.stats.clicks;
    const hit = (explicit) => {
      const resource = pool().item;
      const id = gatherTool(g, items, resource, explicit);
      if (id !== "hand" && !items[id]?.tool) throw Error("工具 ID 无效");
      chargeClick(g, dim, items, resource);
      const charges = g.state.tools.probe || 0;
      g.gather(dim, pid, id);
      if ((g.state.tools.probe || 0) < charges) chargeSearch(g, dim);
    };
    if (cmd === "default") roll(true);
    if (cmd === "probe") {
      if (arg !== "off") chargeSearch(g, dim);
      g.probe(dim, pid, arg === "off" ? null : arg);
    }
    if (cmd === "explore") seek(arg);
    if (cmd === "gather") {
      const bare = amount === void 0 && /^\d+$/.test(arg);
      const n = number(bare ? arg : amount ?? 1, 1e5);
      for (let i = 0; i < n; i++) hit(bare ? void 0 : arg);
    }
    if (cmd === "collect") {
      const n = number(amount, 1e6);
      if (!def.table.some(([id]) => id === arg)) throw Error("资源池中没有 " + arg);
      const total = g.count(arg) + n;
      for (let i = 0; g.count(arg) < total; i++) {
        if (i >= 1e5) throw Error("超过单次采集点击上限");
        if (pool().item !== arg) seek(arg);
        hit(tool);
      }
    }
    return write$1("点击 " + (g.state.stats.clicks - before) + " · " + describe(def).split("\n")[0]);
  }
  const overview = [
    "查询  status progress goal dim inventory items recipe storage power space jobs fees",
    "资源  pools gather explore default probe collect bucket",
    "制造  craft auto plan bookmark smelt process cancel",
    "物品  put take unload refill stash transfer discard pack dismantle",
    "工厂  pour cell casting parts slots rule gate expand transform battery fuse room channel repair",
    "航天  " + assembly.join(" ") + " launch",
    "其他  wither speed quit"
  ].join("\n");
  function execute(api, line, { cmd, args }) {
    const { game: g, ui: { dim }, items, recipes } = api;
    const s = g.state;
    const [id, amount] = args;
    if (cmd === "help") {
      if (id) return read(help.get(commandName(id)) ?? api.gtos(line).text);
      return read("GTOS+ · help 命令名 查看用法，fees 查看费用\n" + overview + "\n开局可试 collect forest log 2。\n" + speedHint + "\n\n原版 GTOS\n" + api.gtos("help").text);
    }
    const usage = help.get(cmd);
    if (!usage) return api.gtos(line);
    const terms = usage.split("  ")[0].split(" ").slice(1);
    if (args.length > terms.length || args.length < terms.filter((t) => !t.startsWith("[")).length)
      throw Error(usage);
    const label = (key) => key + " " + (items[key]?.name || "");
    const desc = (map) => Object.entries(map || {}).map(([k, v]) => k + "×" + v).join(" ");
    const time = () => "游戏 " + +s.environment.elapsed.toFixed(3) + " 秒";
    const space = () => "航天 " + (s.space?.phase || "idle") + (s.space?.moonLanded ? " 已登月" : " 尚未登月");
    switch (cmd) {
      case "status":
        return read("GTIdle " + api.version + "  " + (s.mode === "demo" ? "普通" : "沙盒") + " (" + s.mode + ")  " + dim + "  " + time() + "  " + s.environment.weather + "\n" + desc(s.stats) + "  " + space() + "\n" + progress(g, cmd));
      case "fees":
        return read(fees(s) + "\n" + speedHint);
      case "progress":
      case "goal":
        return read(progress(g, cmd, id));
      case "dim": {
        if (id) {
          const d = g.dimensions().find((d2) => [d2.name, d2.id].includes(id));
          if (!d || !g.unlocked(d.id)) throw Error("无效或尚未解锁的维度");
          api.dimension(d.id);
        }
        return read(rows(g.dimensions().map((d) => (d.id === api.ui.dim ? "* " : "  ") + d.id + " " + d.name + (g.unlocked(d.id) ? "" : " 未解锁"))));
      }
      case "items":
        return read(rows(Object.keys(items).filter((k) => match(label(k) + " " + (items[k].searchAliases ?? ""), id)).map(label)));
      case "inventory": {
        const map = { ...g.inventory(dim), ...s.tools, ...g.allFluid(dim) };
        return read(rows(Object.keys(map).filter((k) => map[k] > 0 && match(label(k), id || "")).map((k) => label(k) + " ×" + map[k] + (items[k]?.tool ? " 耐久" : "") + (items[k]?.electricTool && s.inventory[k] ? ` · 电量 ${s.toolCharge?.[k] ?? items[k].maxCharge}/${items[k].maxCharge} EU` : ""))));
      }
      case "recipe": {
        const count = number(amount ?? 1);
        const scaled = (map) => Object.entries(map || {}).map(([k, v]) => k + "×" + v * count).join(" ");
        const matches = recipes.filter((r) => r.id === id || r.out === id || items[r.out]?.name === id);
        const output = matches[0]?.out ?? (Object.hasOwn(items, id) ? id : Object.keys(items).find((k) => items[k].name === id));
        const item = output && items[output];
        const notes = item && item.wirelessSandboxOnly ? [
          label(output) + " · 普通模式材料链尚未齐全。" + (item.device ? "沙盒可用 /build " + output : ""),
          ...item.nativeWirelessRecipe ? ["原版配方参考 · " + item.nativeWirelessRecipe] : []
        ] : [];
        return read(rows(notes.concat(matches.map((r) => r.id + " → " + label(r.out) + " ×" + r.n * count + "  原料 " + scaled(r.input) + (scaled(r.tools) ? "  工具 " + scaled(r.tools) : "") + (desc(r.catalysts) ? "  保留 " + desc(r.catalysts) : "") + (r.machine ? "  机器 " + g.recipeMachineTypes(r).join("/") + " " + r.seconds + "秒/批" : "") + (r.eut ? " " + r.eut + " EU/t" : "") + (r.steam ? " 蒸汽 " + r.steam * count : "") + (r.requiresCleanRoom ? " 需洁净室" : "") + (r.circuit != null ? " 电路 " + r.circuit : "") + "  " + (g.craftError(r, count, dim) || "可制造")))));
      }
      case "craft":
      case "auto":
      case "plan": {
        if (!recipes.some((r) => r.id === id)) throw Error("配方不存在，请用 recipe 查询");
        const n = number(amount ?? 1);
        if (cmd === "plan") return read(describePlan(g.autoCraftPlan(id, n, dim), items));
        if (cmd === "craft") g.craft(id, n, dim);
        else {
          const plan = g.autoCraft(id, n, dim);
          if (!plan.completed) throw Error(describePlan(plan, items));
        }
        return write$1("已提交 " + id + " ×" + n);
      }
      case "jobs": {
        const jobs = s.jobs.map((j) => `${j.id} ${j.recipe} · ${j.machines.join("/")} 剩余 ${seconds(j.remaining)} 秒`);
        for (const { id: id2, status, order } of s.devices) {
          if (!order) continue;
          const remaining = order.automatic ? "自动" : order.mode === "infinite" ? "无限" : `剩余 ${order.remaining} 批`;
          jobs.push(`${id2} ${status || ""} · ${order.recipe || "等待配方"} · ${remaining}`);
        }
        return read(jobs.join("\n") || "没有加工任务或机器订单");
      }
      case "wither": {
        if (!id) {
          const { phase, hp, playerHp } = g.witherBattleInfo();
          return read(`凋灵 ${phase}，生命 ${hp}，玩家生命 ${playerHp}`);
        }
        if (id === "fight" && amount) return write$1(fightWither(g, items, amount));
        if (amount || !["claim", "retry"].includes(id)) throw Error(usage);
        g.witherBattleAction(id);
        return write$1(id === "claim" ? "已领取下界之星 ×1" : "已重新召唤，用 wither fight 剑ID 开始战斗");
      }
      case "space":
        return read(space() + "\n" + flight(g));
      case "launch":
        g.launchMoon();
        return write$1(space());
      case "quit":
        return { text: "已关闭 GTOS", close: true };
    }
    if (assembly.includes(cmd)) {
      g.assembleSpace(cmd);
      return write$1("已完成 " + cmd + "  " + space());
    }
    if (["pools", "gather", "explore", "probe", "default", "collect"].includes(cmd))
      return resources(g, items, dim, cmd, args);
    return factory(api, cmd, args, number);
  }
  function restore(state, snapshot) {
    if (JSON.stringify(state) === snapshot) return;
    const old = JSON.parse(snapshot);
    for (const key of Object.keys(state)) if (!Object.hasOwn(old, key)) delete state[key];
    for (const [key, value] of Object.entries(old)) {
      if (JSON.stringify(state[key]) !== JSON.stringify(value)) state[key] = value;
    }
  }
  function createCommandRunner(bridge) {
    const native = bridge.runGTOS;
    if (!native) throw Error("当前页面没有原版 GTOS");
    const game = bridge.Game;
    const api = {
      game,
      ui: bridge.ui,
      items: bridge.ITEMS,
      recipes: bridge.RECIPES ?? Object.values(bridge.RECIPE_BY_ID ?? {}),
      structures: bridge.STRUCTURES ?? [],
      version: bridge.EDITION?.version ?? "",
      dimension(id) {
        game.setDimension(id);
        bridge.ui.dim = id;
      },
      gtos: (line) => native(line)
    };
    function transaction(work) {
      const dim = api.ui.dim;
      const snapshot = JSON.stringify(game.state);
      const credit = allowance(game.state);
      const bottle = game.state.timeBottle.seconds;
      let result;
      try {
        game.setDimension(dim);
        result = work();
        if (api.ui.dim !== dim) game.setDimension(api.ui.dim);
        if (result.changed) {
          const s = game.state;
          const spent = seconds(bottle - s.timeBottle.seconds);
          const used = credit - allowance(s);
          if (spent > 0 || used > 0) {
            result.text += `
耗瓶 ${spent} 秒，剩余 ${seconds(s.timeBottle.seconds)} 秒。开局额度` + (s.history.furnace && credit ? "已失效" : `消耗 ${used}，剩余 ${allowance(s)}`);
          }
          game.inspectSave?.(JSON.stringify(s));
          if (game.save() === false) throw Error("保存失败，已回滚。请检查存储空间或存档恢复提示");
        } else {
          restore(game.state, snapshot);
        }
      } catch (error) {
        restore(game.state, snapshot);
        api.dimension(dim);
        throw error;
      }
      if (result.changed || api.ui.dim !== dim) {
        try {
          bridge.render();
        } catch {
          result.text += "\n画面刷新失败，请重新加载页面。";
        }
      }
      return result;
    }
    return function run(line) {
      if (game.state.run?.kind === "race") throw Error("竞速档请使用原生 GTOS");
      const parsed = parseCommand(line);
      if (parsed.cmd === "speed") return speed(game, parsed.args, transaction);
      return transaction(() => execute(api, line, parsed));
    };
  }
  const VERSION = "1.2.0";
  const CHANGELOG = [
    "支持从 3D 顶栏打开控制台。执行原生定位命令时让出 3D 画布，普通关窗留在原处。",
    "gather/collect 默认按原版采集用途预设选工具；工具不可用回退空手，显式工具仍优先，流体桶仍由 bucket 设置决定。",
    "命令策略版本 1：AI 只读审批改用 GTOS+ 的整条命令策略，覆盖新增查询与条件查询子形态；写入、界面和未知命令仍需审批。",
    "独立安装，沿用 GTOS 按钮和 ~，提供 59 条扩展命令、原版帮助、历史和错误回滚。",
    "speed 仅设置原版 1x、2x、5x、10x 档位。关窗后由游戏推进与扣费，speed off 恢复常速。fees 查看费用。",
    "status、progress、goal 分别显示主线、非可选和全节点进度，支持 0.13.12 无线设备。"
  ];
  function installGtos(bridge, dialog) {
    const run = createCommandRunner(bridge);
    const app = document.getElementById("app");
    const disabled = () => bridge.Game.state.run?.kind === "race";
    const initialize = () => initializeStarter(bridge.Game.state);
    const initializeWhenActive = () => !disabled() && initialize();
    initializeWhenActive();
    if (app) new MutationObserver(initializeWhenActive).observe(app, { childList: true });
    const histories = /* @__PURE__ */ new WeakMap();
    function bind(panel) {
      if (disabled()) return;
      const form = panel.querySelector("#quick-command-form");
      const input = form?.querySelector("#quick-command-input");
      const log = panel.querySelector("#quick-command-result");
      const prev = panel.querySelector("#gtos-prev");
      const next = panel.querySelector("#gtos-next");
      const help2 = panel.querySelector("#gtos-help");
      if (!form || form.dataset.gtosPlus || !input || !log || !prev || !next || !help2) return;
      form.dataset.gtosPlus = "true";
      const title = panel.querySelector("h2")?.firstChild;
      if (title?.nodeType === Node.TEXT_NODE) title.textContent = title.textContent?.replace("GTOS", "GTOS+") ?? "";
      input.placeholder = "help · 命令列表";
      log.firstElementChild?.append("\nGTOS+ " + VERSION + " · fees 查费用。\n" + speedHint);
      const history = histories.get(bridge.Game.state) ?? [];
      histories.set(bridge.Game.state, history);
      let cursor = history.length, draft = "", composing = false;
      const update = () => {
        prev.disabled = cursor === 0;
        next.disabled = cursor === history.length;
      };
      const focus = () => input.focus({ preventScroll: true });
      const recall = (delta) => {
        if (cursor === history.length) draft = input.value;
        cursor = Math.max(0, Math.min(history.length, cursor + delta));
        input.value = history[cursor] ?? draft;
        focus();
        input.setSelectionRange(input.value.length, input.value.length);
        update();
      };
      const submit = (raw) => {
        if (disabled()) return;
        const line = raw.trim();
        if (!line || composing) return;
        if (history.at(-1) !== line) history.push(line);
        if (history.length > 50) history.shift();
        cursor = history.length;
        draft = "";
        update();
        const entry = document.createElement("span");
        entry.textContent = "> " + line + "\n";
        try {
          const result = run(line);
          input.value = "";
          if (result.close || result.open) {
            panel.close();
            if (result.open && ["locate", "定位"].includes(parseCommand(line).cmd)) {
              const exit = new CustomEvent("gtidle:native-exit:v1", { cancelable: true, detail: JSON.stringify({ v: 1 }) });
              document.dispatchEvent(exit);
              if (document.querySelector("[data-gt-scene].open")) throw Error("请先结束当前操作再定位");
            }
            result.open?.();
            return;
          }
          entry.append(result.text || "完成");
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          if (!panel.open) {
            bridge.notify?.(message);
            return;
          }
          entry.className = "gtos-error";
          entry.append(message);
          input.select();
        } finally {
          histories.set(bridge.Game.state, history);
        }
        log.append(entry);
        while (log.childElementCount > 30) log.firstElementChild?.remove();
        log.scrollTop = Math.max(0, entry.offsetTop - 12);
        focus();
      };
      const intercept = (el, type, action) => el.addEventListener(type, (e) => {
        e.preventDefault();
        e.stopImmediatePropagation();
        action();
      }, true);
      intercept(form, "submit", () => submit(input.value));
      intercept(help2, "click", () => submit("help"));
      intercept(prev, "click", () => recall(-1));
      intercept(next, "click", () => recall(1));
      input.addEventListener("compositionstart", () => {
        composing = true;
      });
      input.addEventListener("compositionend", () => {
        composing = false;
      });
      input.addEventListener("keydown", (e) => {
        if (composing || e.isComposing || e.keyCode === 229 || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
        if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
        e.stopImmediatePropagation();
        e.preventDefault();
        recall(e.key === "ArrowUp" ? -1 : 1);
      }, true);
      update();
    }
    new MutationObserver(() => bind(dialog)).observe(dialog, { childList: true });
    bind(dialog);
    return run;
  }
  const COMMAND_POLICY_VERSION = 1;
  const READ = { category: "read" };
  const write = (riskNote) => ({ category: "write", riskNote });
  const ui$1 = (riskNote) => ({ category: "ui", riskNote });
  const RULES = {
    help: READ,
    status: READ,
    progress: READ,
    goal: READ,
    dim: (args) => args[0] ? ui$1("切换当前查看维度（本会话，不写存档）") : READ,
    inventory: READ,
    items: READ,
    pools: READ,
    gather: write("采集会消耗点击、工具耐久和费用"),
    explore: write("探索会消耗点击并推进资源池状态"),
    default: write("返回默认资源会消耗一次探索"),
    probe: write("锁定或取消探矿目标会消耗探矿器或探索"),
    collect: write("重复探索采集会消耗点击、工具耐久和费用"),
    recipe: READ,
    craft: write("提交手工或熔炉制造，消耗材料与时间"),
    auto: write("按收藏配方自动合成，消耗材料并可能下单"),
    plan: READ,
    jobs: READ,
    fees: READ,
    space: READ,
    wither: (args) => args[0] ? write("开始或继续凋灵战斗、领奖或重试，会消耗材料或改变战斗状态") : READ,
    speed: (args) => args.length ? write("设置原版时间倍率；不直接推进时间，后续由原版循环结算") : READ,
    launch: write("启动登月倒计时"),
    quit: ui$1("关闭 GTOS 窗口"),
    refill: write("从背包或箱子补足机器输入"),
    smelt: write("提交熔炉任务，消耗燃料和材料"),
    stash: write("把背包中的普通材料转存到箱子"),
    take: write("从机器物品格取回物品"),
    unload: write("取出机器成品和副产品"),
    put: write("向机器投料"),
    process: write("为空闲机器下单并补齐输入材料"),
    storage: READ,
    transfer: write("在背包与箱子之间转移物品"),
    discard: write("丢弃物品或工具耐久，不可撤回"),
    bucket: write("更改采集流体使用的桶（会写入设置）"),
    pour: write("与机器或储罐交换流体"),
    cell: write("用随身的流体单元交换流体"),
    slots: (args) => args[2] ? write("修改设备接口数量") : READ,
    rule: (args) => args[2] ? write("修改接口过滤规则") : READ,
    gate: write("增删下界门成对接口"),
    expand: write("消耗泥土扩张工厂边界"),
    transform: write("设置变压器电压"),
    battery: write("安装或卸下电池"),
    fuse: write("安装或取出保险丝"),
    bookmark: write("收藏或取消自动合成配方"),
    parts: READ,
    pack: write("回收已清空的设备"),
    dismantle: (args) => args[1] ? write("确认拆除设备，会损失余电和余热") : READ,
    cancel: write("取消机器订单或未完成的加工批次"),
    room: write("设置设备使用的洁净室"),
    channel: write("设置节点的物品或流体"),
    power: READ,
    repair: write("在工具装配台修复匠魂工具"),
    casting: (args) => args[1] ? write("修改冶炼炉或执行浇注操作") : READ,
    bench: write("制造并部署 NASA 工作台"),
    "assemble-pad": write("制造并部署 9 块发射平台"),
    "assemble-rocket": write("组装一级火箭"),
    "deploy-pad": write("部署平台"),
    "deploy-rocket": write("部署火箭"),
    fuel: write("为火箭加注燃料")
  };
  const GTOS_PLUS_COMMANDS = new Set(gtosPlusCommandNames());
  function classifyGtosCommand(line) {
    let parsed;
    try {
      parsed = parseCommand(line);
    } catch {
      return { verb: "", category: "unknown", riskNote: "命令格式错误，需人工确认" };
    }
    const rule = Object.hasOwn(RULES, parsed.cmd) ? RULES[parsed.cmd] : void 0;
    if (!rule) {
      return GTOS_PLUS_COMMANDS.has(parsed.cmd) ? { verb: parsed.cmd, category: "unknown", riskNote: "该命令尚未登记访问策略，需人工确认" } : null;
    }
    return { verb: parsed.cmd, ...typeof rule === "function" ? rule(parsed.args) : rule };
  }
  function mount() {
    if (window.__GTIDLE_GTOS_PLUS__) return;
    const dialog = document.querySelector("#dialog");
    if (!dialog || typeof Game === "undefined" || !Game.state?.timeBottle || !Game.setDimension || typeof runGTOS !== "function" || typeof ui === "undefined" || typeof ITEMS === "undefined" || typeof render !== "function" || typeof RECIPES === "undefined") return;
    if (Game.state.run?.kind === "race") return;
    const host = {
      Game,
      ui,
      ITEMS,
      RECIPES,
      runGTOS,
      render,
      STRUCTURES: typeof STRUCTURES === "undefined" ? [] : STRUCTURES,
      EDITION: typeof EDITION === "undefined" ? void 0 : EDITION,
      notify: typeof notify === "function" ? notify : void 0
    };
    window.__GTIDLE_GTOS_PLUS__ = {
      version: VERSION,
      changelog: CHANGELOG,
      Game,
      runGTOS: installGtos(host, dialog),
      commandPolicy: { version: COMMAND_POLICY_VERSION, classify: classifyGtosCommand }
    };
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount, { once: true });
  else mount();
})();
