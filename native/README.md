# GTIdle CLI T3.1 与实时 GTOS

单机版内置《放置格雷：新巨像》**1.0.0-pre2** 的数据。用 `-V` 或 `--version` 核对游戏、CLI、build-id 和构建提交。未注入提交号的本地构建显示 `dev/unknown`。裸文件默认进入 GTOS，后台运行请加 `--no-repl`。见[运行与保存手册](../docs/player-t2.md)和[迁移审计、测试及限制](../docs/rust-cli-pre2.md)。

直接读取 pre2 原版当前导出的普通或沙盒 JSON。保留存档里的额外字段。0.13.12 存档请先用原版迁移副本并重新导出，或者用 `legacy-player` 构建 T3.0。两个版本都用 version 1 和 storageModel 4，T3.1 还校验 63 格基础背包、工程仓和回收箱等字段。MP 和 keeper 保留 0.13.12，两个版本的目录分开存放。

## 从仓库根目录构建

```text
cargo build --locked --release --manifest-path native/Cargo.toml --features player --bin gtidle-test
cargo test --locked --release --manifest-path native/Cargo.toml --features player
cargo test --locked --profile gtos-dev --manifest-path native/Cargo.toml --features gtos-dev
```

Windows 运行时只需复制 `native/target/release/gtidle-test.exe`。配方、设备和电力表编译在程序中，不调用 Node、浏览器、脚本引擎或 PowerShell。默认每 60 秒覆盖原 JSON，先在副本上试用。只做查询或性能测试时传 `--read-only`。

内置数据已在 `native/data/pre2/`。仅在重新提取、打包和对照验证时需要 Node。下面的 PowerShell 示例使用相邻工程的只读源。提取器校验 EDITION、build-id 和所用的三个 JS 文件的 SHA-256。普通构建不需要这些源码。

```powershell
$web = '..\gtidle\web'
node native/scripts/build-pre2.mjs $web
node native/scripts/build-pre2-industry.mjs $web --check
node native/scripts/build-pre2.mjs $web --check
node native/scripts/build-pre2.mjs $web --build
node native/scripts/check-pre2.mjs $web
```

`--check` 重建数据并比较三份文件，`--build` 生成 `native/target/GTIdle-v1.0.0-pre2-Test-T3.1-Windows-x64.exe`（Windows x64）。命令行传入的是 web 目录。整个过程不使用已有游戏存档。

## 玩家用法

以下指令在仓库根目录执行。使用自己的新文件名，`--new` 遇到重名会拒绝创建。

```text
native/target/release/gtidle-test.exe mine.json --new --seed 18 --script native/examples/unified-furnace.gtos
native/target/release/gtidle-test.exe mine.json --read-only -c "status" -c "progress"
native/target/release/gtidle-test.exe mine.json
native/target/release/gtidle-test.exe mine.json --no-repl --read-only --rounds 1 --json
```

也可直接打开原版当前格式 JSON。省略 `-c` 和 `--script` 支持交互或标准输入。脚本一行一条，空行和以 `#` 开头的行跳过。可重复指定 `-c` 和 `--script`。同一条命令先在副本完成模拟、扣费与检查，写回前比较原始字节，发现外部修改即拒绝覆盖。脚本失败时保留此前已经成功提交的行。只读模式不回写。Windows 下如原子替换遇到临时读锁，只重试重命名，最多额外等 1585 毫秒。每次等待后重新比对原始存档和暂存字节，遇到修改就停止，不重新执行玩家命令。对自己已有的存档，建议先留一份备份。

| 需求 | 常用命令 |
| --- | --- |
| 进度与资源 | `help`、`status`、`progress`、`goal`、`fees`、`inventory`、`pools`、`explore`、`gather`、`collect`、`probe` |
| 手工与加工 | `recipe`、`craft`、`bookmark`、`plan`、`auto`、`smelt`、`jobs`、`casting`、`repair`、`wither` |
| 设备 | `stock`、`structures`、`parts`、`find`、`info`、`deploy`、`build`、`node`、`attach`、`rename`、`move`、`expand`、`dismantle` |
| 生产和接线 | `config`、`disable 设备`、`enable 设备`、`recipes`、`order`、`process`、`cancel`、`materials`、`ports`、`connect`、`links`、`disconnect`、`power`、`flows` |
| 缓存和流体 | `storage`、`stash`、`transfer`、`put`、`take`、`unload`、`refill`、`cell`、`pour` |
| 航天 | `space`、`routes`、`destination 航线 [阶数]`、`bench`、`assemble-pad`、`assemble-rocket`、`deploy-pad`、`deploy-rocket`、`fuel [燃料ID]`、`launch`、`dungeon` |
| 太空电梯 | `elevator` 查询，`elevator deliver [构件 [数量]]` 交付，`elevator refund` 退回工程仓，`elevator build` 建塔，`elevator test` 开始试车，`elevator pause` 和 `elevator resume` 暂停与恢复试车 |
| 存档 | `save` 立即保存并等待落盘确认；`autosave [秒|off]` 查看或设置本次运行的自动保存间隔（1–86400 秒，默认 60）。`autosave off` 只关闭周期保存，退出仍补存；设置不跨进程保留 |
| 终端与沙盒 | `locate`、`filter` 仅查询。普通档拒绝 `give`、`weather`、`time`、`date`、`wind`、`tp` |

`status` 统计非可选 173、主线 156、全节点 205。`goal` 在登月后继续推荐轨道章节。航天台账取自原版 `assembleSpace` 和 `launchMoon`，首程需要九块平台、一枚一级火箭、2,500 mB 兼容燃料。着陆后只能操作所在星球，`dungeon` 按实际着陆发放一次图纸。实体航程用 `pad-build`、`pad-info 设备ID`、`pad 设备ID destination 星球`、`pad 设备ID install 火箭`、`pad 设备ID roundtrip 燃料`、`pad 设备ID launch`、`land 降落仓ID` 和 `pad 降落仓ID take 物品`。返航先取出平台和火箭，再在当地重建。原版载入台账后可将已安装的发射场转成实体，建议起飞前留副本。

主塔需在主世界操作，普通档先登月。试车要求连续供给 524,288 EU/t，累计 60 秒，缺电保留进度。支持 ME 控制器手作与部署、普通 EV 加工等。目录列出的设备和配方比可模拟的范围更广。原生工程仓用 `orbit-stock 物品 数量 in|out`，`fleet 类型 数量` 装机，`source 物品 配方` 选源，`contract 目标 数量 [fleet|study|tower]` 下单，`contract-action 合同ID pause|resume|refresh|cancel` 管理，`study 科研ID` 送样。库存目标按仓内总量计算。`industry.z` 由 `native/scripts/build-pre2-industry.mjs` 在构建前单独生成。批量调度、并行工位和随机结果与网页可能不同，完整的无线、ME/OC/红石网络仍请用原版。遇到无法推进的工厂，`--read-only -c "status" -c "space"` 可在通过结构校验后查看静态快照，程序会提示不推进时间。

`collect river flint 2` 在主世界逐击采砂砾，以实际新增两颗燧石为止。燧石替代砂砾的概率为 10%，费用、耐久、容量和失败回滚按真实点击结算。

普通物品按名称转存，例如 `transfer copper 8 warehouse parts`。装液的可携容器用 `storage` 确认实体 ID 后，可用 `transfer c1396 1 sealed inventory` 从本地箱子取回。数量须为 1，容器身份、液体种类和 mB 余额一并保留。随后可用 `pour c1396 mvChemicalBath moltenConcrete` 注入兼容设备。ID 和标签取自经营预演，其他存档需换成实际名称。

## 计时与非原版平衡规则

- 输入提示符空闲和打字时仍按每秒 20 tick 运行。完整行提交到同一个事件循环。脚本用 `@after 60` 等待 60 秒，或 `@until order-complete furnace 90` 等到该设备没有在制任务与订单，最久 90 秒。超时中止后续脚本，已发生的生产仍然有效。
- 新档立即创建，修改命令落盘后才报告成功。查询本身不触发保存。定期保存间隔默认由 `--save-interval 1..86400` 秒初始化；即使刚载入还没推进，`save` 也会把登录收入和迁移标记写入磁盘并等待确认，用 `autosave [秒|off]` 查看或修改本次运行的自动保存间隔。`autosave off` 只停周期保存，退出、EOF 和 Ctrl+C 仍补存。离线整秒仅在载入时入瓶。旧 T2.3 工厂档若无法区分生产与离线，保留瓶内余额并跳过首次未知间隔。
- `speed` 查看余额，`speed on` 或 `时间之瓶 使用` 将当前余额一次性、尽快全部用于模拟。每多推进 1 游戏秒扣 1 瓶秒。没有 10 倍上限，不接受数字倍率，空瓶拒绝，耗尽恢复常速。`speed off` 或 `时间之瓶 不使用` 保持常速。加速会用完手采也要使用的储备。
- 发布构建的 `smelt` 和 `process` 只备料并提交订单，后续随时间生产，也可以用 `speed on`，完成后 `take` 或 `unload`。浇铸也必须等实际加热、浇注和冷却。发布构建没有 `run`、`wait`、`clock tick` 或 `--now-ms`，启用开发功能编译 release 也不会开放。
- `gather forest 2` 点击两次，`collect forest log 2` 采到两根新原木为止。省略工具时，每次点击都按当前资源读取采集用途预设（`settings.gatherTools`），探索换池或工具耗尽后会重新选择。未挂载、耐久不足 1 或电力工具可用量不足 10 时回退空手。`gather forest axe 2` 全程用指定斧，`collect forest log 2 hand` 全程空手。显式工具不足或不符合资源要求时，整条命令回滚。野生蜂群仍需捕虫网，装液仍需桶位选中的空桶。
- `gather` 和 `collect` 逐击收费。普通点击 1，挖矿 10，装液 60，搜索或重新定位资源 2，凋灵每回合 12，单位都是瓶秒。工具耐久、探索、战斗和材料都在同一条命令内结算。费用不够整条回滚。新普通档首次制成熔炉前有 800 点基础采集额度，仅限主世界木材、石头、煤、砾石、燧石和相应早期换池。额度不折成游戏时间。
- 定价依据为 LV 矿机每 8 秒一个采矿周期，MV 每 4 秒，HV 每 2 秒。晴天 RC 集水器 20 mB/s，50 秒得到一桶。相同的 50 瓶秒，自动设备正常供电可完成 6 个 LV 周期及收集 1 桶水，手采至多 5 次矿击且不足一次装液。矿机随机出矿，手持探矿工具仍有定向优势。这些费用和开局额度均为 CLI 平衡改动。

## 生产限制与核验

原生扩展 `config 机器 feed=order` 使普通配方机器按订单从物品管接料，关闭共享库存取料和自动选配方。只接收未支付批次需要的材料，每种预存至多一组或一批用量较大者，催化剂仅备一份。上游机器和箱子都受限。流体和手工装料另算。普通熔炉可用显式 `order furnace iron 96` 接收两条矿仓物品管，开启 `feed=order` 后还会预留矿石格，扣除已预付批次与缓存燃料，按未付批次的剩余燃料 tick 接料。用 `feed=buffer` 恢复原行为。标记保存在设备扩展字段 `nativeOrderFeed`，原版能导入，原版游玩时不会执行这条限料策略。

接入物品管的砖高炉支持 `order brickBlast steel 16` 与 `steelCoke`，使用原版每批 1 铁加 4 煤或 2 焦炭，分别耗时 360 或 240 秒。显式订单按 20 Hz 物流循环付料与送货。只接待加工份额，保留已付批次的灰副产物抽取结果，出料堵塞和跨进程重载不会重扣。出料模式需为本机缓存，暂不接入编组与排队订单。未接管线的砖高炉沿用独立模拟。

新档可用 `--seed 18` 初始化操作随机流。正常重载优先使用 `nativeActionRng`，只有开发构建同时传入 `--now-ms` 与 `--seed` 才能按旧回放逐个进程重置。配方流沿用 `nativeRecipeRng`。自动锅炉的 `order.done` 随订单累计，窗口产量取终点和起点之差。旧快照仅计最后一次推进的锅炉批数，时间分段与砖高炉随机抽取顺序也有变化。新旧快照的差别与新版同档同 tick 的一致性分开验收。

固体锅炉的 `config west fuelLimit=8` 把物品管能补到的燃料库存上限设为 8 件。可设 1–64，`fuelLimit=off` 取消。按锅炉内所有待烧燃料的总件数限流，已支付的燃烧时间另计。降低上限不会丢弃已有燃料。箱子拉料和机器直送都受限，手工放入仍受原有槽位限制。该选项是 GTOS 原生扩展，写在设备的 `nativeFuelLimit` 字段中。启用后可避免同一采矿仓的第一条煤管一直独占新煤。

燃气轮机、内燃发电机可以直接由管道供料。先对空槽执行 `config baseGas fuelFluid=sulfuricGas`，再执行 `connect lvDistillery baseGas pipe fluid=sulfuricGas`。燃料选择写入原存档的 `fuelFluid`，各机型使用自己的发电系数。切换前应断开原燃料管，耗尽余料和已支付的电量。关闭时保留燃料及零头。蒸馏与脱硫分流时要给蒸馏室留下启动电源，否则抢气可能使整线停机。

固体锅炉与普通熔炉可用 `config west fuelItem=coal`、`config furnace fuelItem=coal` 限制物品管自动补燃料的种类，避免煤短缺时误烧同箱的钻石。可指定任一种有效固体燃料，`fuelItem=any` 恢复原行为。筛选保存在 GTOS 设备扩展字段 `nativeFuelItem`，保留之前装入的燃料与余热。手工装填和配方要求的原料不受该自动筛选限制。

`flows` 给出仍在连接的管线累计件数或 mB 和各矿机累计周期，使用窗口两端的差值。拆线前应保留快照。没有实物流量的连接不计入自动供料。部分没有输入物品管的机器仍可取共享库存，核算自动供料时应将手工上料和共享库存分开统计。普通存档中的历史记录也不能直接当成实物库存。

原版四个独立脉冲测得 LV、MV、HV 蒸汽轮机分别产生 128、512、2048 EU，消耗 299、1366、6144 mB，最后 1 mB 中未消耗的能量结转。对应效率为 3/7、3/8、1/3 EU/mB。洁净室使用 32 V、2 A 入口。用 `config 机器 cleanroom=洁净室ID` 绑定，用 `config 机器 cleanroom=off` 解除。每个 0.05 秒脉冲按 `ceil(40000 / max(1000, 洁净度))` EU/t 取电，按实得电量提升洁净度至 10000 点。足额供电从零达到 100% 理论需 675 秒。断电不消耗新批次原料，进行中批次暂停。开发普通档已建成洁净室并完成暖机，联动控制通过隔离测试。开发档已验证洁净室停机时整批工作站原料保持不动、送电后完成 4 批。

`pack 机器 confirm` 收回空闲单机，保持设备 ID，清空储能。先断开连线、处理订单和残料、解除编组及洁净室绑定。多方块结构不能这样回收。例如，收回的 HV 组装机可作为 NASA 工作台的材料。

匠魂支持泵送熔岩和料箱供矿。例如连接矿箱、熔炉和流体管后用 `casting smeltery feed aluminiumGravelOre 140` 接收指定数量，用 `casting smeltery feed off` 停止接收。已送入的物品仍留在设备中。大型化学反应釜只支持单总线和部分显式订单。特殊容量流体配方、额外总线、复杂筛选和反向管路仍有限制。砖高炉、化反的生产数据均取自 pre2 原版。

## 0.13.12 历史验收

以下记录属于旧版，未用于声明 pre2 已通关。T3.0 以[普通路线清单](examples/normal/route.txt)作为唯一通关基线。先从全新普通档复核[前 50 段](acceptance/preflight/prefix-report.json)，再从 `03-workshop-refill` 的副本预演[后续 394 段](acceptance/preflight/preflight-report.json)。[月球终点](acceptance/preflight/11-moon.json)由原版读回，非可选进度 51/51、主线 34/34、全部节点 53/64。

[验收索引](acceptance/README.md)区分开发时钟预演、[普通路线末段实测](acceptance/normal-timing/timing.json)和[发布版新档记录](acceptance/release-report.json)。末段实测从预热副本开始，包含两个 600 秒值守窗口和[发射着陆](acceptance/normal-timing/11-moon.json)。由此无法推算从新档通关的实际墙钟时长。独立设备回归使用[专用测试夹具](tests/fixtures/gtos/README.md)。

## 开发测试

以下为旧版验收命令。历史快照需要显式启用 `legacy-player`。该 feature 与 `keeper` 均会把共享代码切回旧目录。不要在构建 T3.1 时混用。两种单机构建会共用 Cargo 默认产物路径，切换后用 `-V` 核实。详见 [MP Rust keeper](../docs/mp-rust-keeper.md)。

```text
cargo build --locked --release --manifest-path native/Cargo.toml --features legacy-player --bin gtidle-test
cargo build --locked --manifest-path native/Cargo.toml --profile gtos-dev --features gtos-dev,legacy-player --bin gtidle-test
cargo test --locked --manifest-path native/Cargo.toml --profile gtos-dev --features gtos-dev,legacy-player
cargo test --locked --release --manifest-path native/Cargo.toml --features legacy-player
node native/scripts/check-gtos-turbines.mjs
node native/acceptance/check-release.mjs
node native/acceptance/check-flight.mjs native/target/new-flight
node native/acceptance/check-normal-prefix.mjs native/target/new-prefix
node native/acceptance/check-ordinary.mjs native/target/new-preflight
node native/acceptance/audit-normal-stages.mjs native/target/new-preflight native/target/new-operating-stages.json
node native/acceptance/audit-ordinary.mjs native/target/new-preflight native/target/new-early-supply.json
node native/acceptance/audit-midgame.mjs native/target/new-preflight native/target/new-supply.json --through=11-moon
node native/acceptance/audit-normal-space.mjs native/target/new-preflight native/target/new-space-ledger.json
node native/acceptance/check-normal-shift.mjs native/target/new-preflight native/target/new-watch --preview
cargo run --release --manifest-path native/Cargo.toml --features legacy-player --example accept-release -- --check
```

Node 工具用于开发验收。预演、飞行和值守输出目录须为未使用的新路径。`check-release.mjs` 只读核验发布新档，`check-flight.mjs` 仅在普通路线发射台的副本上按墙钟飞行。仅启用开发功能和调试断言的构建提供测试时钟。用 `check-ordinary.mjs 新目录 04-circuit` 可先验证到首块电路，省略截止段会执行清单全部 394 段。
