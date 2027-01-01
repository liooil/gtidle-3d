# pre2 新增 GTOS 命令审查（2026-12-31）

## 范围与基线

以 T3.1 命名 EXE（native/target/GTIdle-v1.0.0-pre2-Test-T3.1-Windows-x64.exe）的帮助文本与当前 `gtos-dev` 版本对比；再用分发入口和源码核对实际行为。本轮新增/补齐的命令族共 14 个入口：

- 工程仓/机队：`orbit-stock`、`fleet`（含 `return`）、`fleet-fuel`、`fleet-overclock`、`source`、`contract`、`contract-action`、`study`
- 实体航天：`pad-build`、`pad`、`pad-info`、`land`
- 农业：`farm`、`seed-bank`

`take-item`、`drain-stock`、`reclaim`、`dismantle-discard` 在 T3.1 分发里已存在（只是没写进帮助），不计入本轮新增。

## 1. 作弊命令 / 破坏平衡性

### 结论

**未发现一键赠物、改数值、跳时、强制解锁科研、绕过材料或直接写存档的新增命令。** 新命令都走 GTOS 的事务路径；消耗/退款按原版对应函数核对。但发现 1 个真实的平衡缺口（不是新增作弊入口，而是撤回命令漏了一步原版清理）。

### 平衡缺口：`fleet ... return` 没清聚变设备的 `hot`（中风险）

- Rust：`native/src/gtos/industry.rs` 的 `fleet` `return` 只校验空闲设备、扣减机队、返还材料/回收箱，**没有清除** `contracts[].work[].hot` / `hotUnits`。
- 原版：`public/engine.js` 的 `orbitInstall(..., 'return')` 对 `fusionTier` 设备会先把所有 `w.hot === id` 的 `hot=null, hotUnits=0` 再撤回。
- 影响：完成一批聚变后、因缺料等停在 `hot` 状态时，可以撤回聚变设备并拿回材料；之后再装回/装同型设备时，`production.rs` 仍把 `hotUnits >= units` 当作热机，下一批可跳过点火启动能耗。原版会清掉，因此这是可利用的平衡缺口（节省聚变重新点火成本），不是无限资源复制。
- 建议：在 `fleet` 的 `return` 分支（所有合同/所有 work）按原版清除 `hot`/`hotUnits`，并加一条撤回聚变热机后不得热启的回归测试。

### 已核对且未发现问题的部分

- `orbit-stock`：可存物品与原版 `orbitStockable` 的集合一致（两边均 6,178 项）；`in` 消耗本地库存后入仓，`out` 先查仓存再入背包；必须已登月并回主世界。
- `fleet`：安装按 catalog 的 `input × 数量` 支付，数量上限 999999；`return` 先检查在制批次占用的空闲设备数；结构设备返还的回收箱材料与原版 `info.input` 的缩放一致（回收直接按 `items` 计数，`units` 仅说明）。
- `fleet-fuel` / `source` / `fleet-overclock`：只接受 catalog 中存在的燃料/来源；`overclock` 在原版 `settings` 中本来也可切换，生产速度和功率随 catalog 的 overclock 档一起变化，不是免费提速。
- `contract` / `contract-action` / `study`：下单只做计划；缺料、取消退款、暂停/恢复/优先/刷新、科研送样、扣料与供电均由调度按原版数据结算；没有跳过科研或免费产出。
- `farm` / `seed-bank`：扩建（16 plank + 9 dirt）、棚架/交叉架（4 stick）、播种消耗种子/种袋、成熟采种概率（`min(.98,.65+ggr[2]/100)`）、种质库需实际携带种袋，与原版规则一致。
- `pad`：`pad-build` 支付 9 个 launchPad 才生成发射台；安装火箭、加注、发射分别校验材料/燃料/目标阶数/位置/未接管线；实物飞行只在 `pad_tick` 推进后完成，降落仓货物由真实飞行产生。
- 开发命令 `wait`、`clock tick`、`--now-ms` 由 `DEV = cfg!(all(feature="gtos-dev", debug_assertions))` 门控，只出现在 dev 构建（T3.1 发布 EXE 帮助没有）；属于事先允许的开发时钟，不应进入发布构建。

## 2. 人体工学问题

### 高：新系统没有可发现的只读视图，合同 ID 只能靠记

- `status`、`space`、`jobs` 都不显示机队、合同、科研队列或农田状态（已用终档 `--read-only` 实测）；`fleet`、`contract`、`farm` 本身是写命令，只读会话直接报“只读会话不能修改存档”。
- 尤其是 `contract` 创建后只返回 `p<serial>`；没有 `contracts` 列表/查询命令，`contract-action` 必须凭 ID 操作。重启终端或忘了 ID 就只能读存档 JSON。
- `fleet` 没有无参数查询，装了几台不可知；`study` 没有队列查询；`farm` 没有查看地块、水分、养分、种质库列表的命令。
- 建议增加只读入口（或让无参数形式成为查询并在只读白名单内）：`fleet`、`contracts`/`contract-action` 列表、`studies`、`farm-info`、`seed-bank` 列表；至少让 `contract`/`study` 的返回包含可复制的 ID 和当前状态。

### 中：帮助/README 与实现漂移

- `space` 的输出代码仍写“实体发射台与返航需使用原版”（`native/src/gtos/orbit.rs:156`），与新 `pad` / `land` 及帮助自相矛盾。
- `native/README.md` 没写 `farm`、`seed-bank`、`fleet-fuel`、`fleet-overclock`；`contract-action` 列表漏了 `first`；`contract 目标 数量 [fleet|study|tower]` 漏了默认 `stock`；`fleet 类型 数量` 没写 `return`。
- 帮助里的 `pad-build  pad ID destination|install|roundtrip|fuel|launch|take [参数]  pad-info ID  land 降落仓` 把两种命令拼在一行，看不出 `pad-build` 不接参数、`pad` 才接 ID；`land 降落仓` 没写参数名。
- `contract` 帮助的第一个参数写“物品”，但 `fleet/study/tower` 模式实际是设备/科研/主塔目标，不是物品；`orbit-stock` 的 `in|out` 没说明方向是“存入工程仓/取出”。
- `farm` 帮助把 `expand`/`analyze` 也写成必须带“地块”，但实现里 `expand` 不看地块、`analyze` 只把地块索引当占位但仍要求它合法；原版这两个动作不需要地块参数。

### 中：`farm` 缺失原版动作，本地农田在 CLI 内无法收获

- 原版 `farmAction` 支持 `water`、`fertilize`、`substrate`、`reclaim`、`harvest`，当前 Rust `farm` 只实现了 `expand/rack/cross/uncross/clear/uproot/weed/shade/analyze/plant`。
- 结果是不能通过 GTOS 给本地农田浇水/施肥/铺设或取回基底，也不能手动收获成熟作物（`uproot` 只采种并移除植株）；文档也没有声明这是有意限制。
- 建议：补齐这些动作，或在帮助/README 明确标注“本地 farm 仅支持育种/架设，收获与养护请用原版 UI”，避免玩家以为命令缺参数。

### 低到中：错误提示与可读性

- 新命令错误多为“不可配置”“不支持的工程目标”“无效机型或数量”“检查目标、燃料、位置及管线”等，没告诉玩家可填什么/下一步做什么；常见误操作成本高（`contract-action cancel`、`farm clear` 等无二次确认，也无等价 dry-run）。
- `pad-info` 直接输出设备与 transit 的原始紧凑 JSON；`space` 也是原始 JSON + 冲突提示，需要脚本二次解析。

## 建议优先级

1. 修 `fleet ... return` 的聚变 `hot` 清理（平衡缺口，改动小）。
2. 加只读查询：机队、合同列表/状态、科研队列、农田/种质库；让 `contract-action` 不再依赖记忆 ID。
3. 同步帮助与 README（删除 `space` 旧提示，补全 farm/seed-bank/fleet-fuel/fleet-overclock/first/stock/return 的说明与示例）。
4. 补齐 farm 的原版动作，或明确标注限制。

## 审查边界

本报告是源码静态审查 + 只读实测（终档 `--read-only` 查询、T3.1 与当前帮助/分发差分）及与原版对应函数的对照；没有改代码，也没有做全量运行等价性证明。
