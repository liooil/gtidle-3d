> 当前 T3.1 命令见 [native/README](../native/README.md)。下文涉及旧版 MP、keeper 联机测试和 T2 打包的记录仅供历史参考。

# Rust CLI T3.1 迁移审计与实测

2026-12-28 · `tree-52ddc837fe4cf2ee` · `pre2-cli`

**适用版本为《放置格雷：新巨像》1.0.0-pre2。** 本地 Windows x64 程序为 `native/target/GTIdle-v1.0.0-pre2-Test-T3.1-Windows-x64.exe`。日常用法见 [README](../native/README.md) 和 [运行与保存手册](player-t2.md)。普通档发射前请另存一份副本，CLI 暂无实体降落仓和返航操作。旧档请使用 0.13.12 T3.0 或在原版迁移副本后重新导出。

## 1. 真源、数据差异与消费者

参考相邻工程 `gtidle/docs/script-audit-2026-12-27.md` 和 `docs/final-report-2026-12-27-round5.md`，按以下本地离线包的脚本与实际运行结果核对。没有运行 Tauri 程序、打开 WebView、访问其存档或改写参考工程。

- `C:\Users\LiuXi\src\gtidle\web` 下共 7,172 个文件。`build-id.txt` 为 `15e0b3d7d45d2dad5388ef8029355dd7e7bfbce75098e9ff60f80cc94f319f3a`。`content.js` 中 `EDITION` 为 `{"version":"1.0.0-pre2","moonOnly":false,"elevator":true}`。
- 旧版用 `public/script.bundle.js`。新版按顺序在独立 Node VM 内加载 `content.js`、`catalog.js` 和 `engine.js`，固定时钟和随机种子，使用空的内存存储。先校验 build-id，再逐文件校验 SHA-256，读取版本与开关。只锁定用到的三个脚本，没有对整个美术资源目录做逐文件认证。
- `engine.js` 复核位置包括进度 780–868、采集 8455–8700、旧槽位和燧石迁移 10311–10385、导入和检查 10968 / 11307、航天台账 16204–16600、实体航程 16601–17053、轨道规则与工程仓 17121–17280、主塔与试车 17527–17610、工程记录校验 19508 起。行号以该 build 为准。

| 目录口径 | 0.13.12 | pre2 | 处理 |
| --- | ---: | ---: | --- |
| 物品 | 4,378 | 7,108 | 新增 2,731，旧 `mod_IndustrialCraft2_itemIngot_4` 归并为 `mixedMetal` |
| 配方 | 10,557 | 16,853 | 新增 6,297，移除 `lv_gt_AssemblerRecipes_2556` |
| 设备 / 容器 | 295 / 133 | 714 / 137 | 合计增加 423 个 ID，端口、卡片、物品格、液槽和所属机器由引擎提取 |
| 可用结构 | 140 | 244 | pre2 原始 248，过滤 blocked 和 retiredStructure |
| 全部 / 非可选 / 主线节点 | 64 / 51 / 34 | 205 / 173 / 156 | 计入多星球着陆、科研和电梯 |
| 维度 / 资源池 | 4 / 13 | 15 / 25 | 池数包含主世界雪池，月面可见 `vein_moon` |
| 运输材料 | 225 | 676 | 读取 `MV.transport` |
| 工厂配方表 / 电网设备条目 | 194 / 195 | 530 / 566 | 过滤 5 个由净水厂供能的被动单元，补入无配方的 UV 主塔 |
| 航天 | 单次登月 | 11 条航线，火箭 1–7 阶 | 从 `ORBIT.routes` 取目的地、燃料、费用与图纸 |

原有 `overworld/nether/end/moon`，新增 `mars/ceres/europa/callisto/io/venus/enceladus/proteus/triton/pluto/twilight`。低重力标记来自实际规则，共 9 个维度。引擎给出 531 个舰队类型。5,914 条配方带 `orbitContent`，提取器标记 491 条特殊机器工艺。普通机器配方表中有 3,678 个不同的轨道配方 ID。**目录计数不代表可执行覆盖率**，还要通过设备类型、容量、槽位、材料和生产状态检查。

## 2. 隔离与复现

`native/src/gtos.rs`、`import.rs`、`player.rs`、`import/recipes.rs` 涉及玩家与 keeper 的数据选择。旧版检查脚本 `scripts/check-mp-edition.mjs`、`native/scripts/check-gtos-turbines.mjs` 与 `native/acceptance` 仍依赖根目录旧数据。因此保留 `native/data/` 下五个旧文件和旧 bundle。新数据只写 `native/data/pre2/`，由 `gtos/edition.rs` 在编译期成套嵌入，运行时检查数据版本和 pre2 build-id。运行 EXE 无需 Node、浏览器或原脚本。

| Cargo feature | 内置游戏与 CLI | 说明 |
| --- | --- | --- |
| `player`、`gtos-dev` | 1.0.0-pre2 / T3.1 | 单机发布与开发测试 |
| `legacy-player` | 0.13.12 / T3.0 | 旧 `scripts/build-t2.mjs` 走此配置，保留原版砖高炉与大型化反数据 |
| `keeper`、`keeper-profile` | 0.13.12 | 引入 `legacy-player`，继续服务旧版 |

Cargo 合并 feature，混用时旧版优先。两个版本会复用 `target/release/gtidle-test.exe`，切换后先用 `-V` 核对。完整重建 pre2 时，以下命令在本仓库根目录运行。普通 Rust 构建使用已生成文件，只有刷新和对照需要相邻工程。实测环境为 Windows x64、Node 24.18.0、Cargo 1.97.1，依赖由 Cargo.lock 固定。

```powershell
$web = '..\gtidle\web'
$exe = 'native/target/GTIdle-v1.0.0-pre2-Test-T3.1-Windows-x64.exe'
node native/scripts/build-pre2.mjs $web
node native/scripts/build-pre2.mjs $web --check
node native/scripts/build-pre2.mjs $web --build
& $exe -V
node native/scripts/check-pre2.mjs $web $exe
```

`--check` 在内存重算并逐个比较文件哈希。初始档来自 `Game.reset/exportSave`，配方和电网使用原版接口以及带 pre2 选项的提取器。许可来自 Cargo metadata。`--build` 在 Windows 使用静态 CRT 和去符号选项，复制带版本号的 EXE。以下为本次实测值，EXE 哈希只标识该次构建。

| 文件 | 字节 | SHA-256 |
| --- | ---: | --- |
| `gtos.z` | 2,221,654 | `ca3762e2cf6b171fe8553a5e10c7bb1fdc9e10bc2f081edc90862e05b8f0cc35` |
| `t2-catalog.z` | 1,643,747 | `84cd665f7cdd5e276450f47dfd8d5d8a1b6d1c9194054c20b474679c71d133b9` |
| `t2-licenses.txt` | 19,043 | `12dc5237f9fb5c1c20e91fa94af7e65fdccf46e7d0de0927e8a64cd74e94b369` |
| Windows x64 EXE | 6,439,936 | `cb137e29ebc68fdb5a3bc6f9d29c383f44433b1b75a5c59e48462f82a43af603` |

## 3. 规则和支持范围

| 范围 | 本次已实现 | 限制和风险 |
| --- | --- | --- |
| 导出档 | `--new` 使用原版 reset 模板。读写普通和沙盒 JSON，保留额外字段，检查玩家、库存、资源池掉落、工程仓、科研凭据、航天与试车状态 | 不接管应用存储。32 MiB 上限。旧档不做就地迁移。复杂档仍可能被结构或工厂校验拒绝 |
| 命令与时间 | 裸文件 GTOS、`--no-repl`、`-c`、`--script`、`--read-only`、`save`、`autosave`、20 Hz、采集工具预设 | 可写 REPL 退出时补存。脚本逐行提交，失败只撤销当前命令，包括材料、费用和随机状态 |
| 查询与进度 | `status/progress/goal` 使用新节点与着陆、工程仓、舰队、科研及通航凭据。支持物品、配方、结构、选定星球资源池与设备查询 | 只读脚本遇到无法模拟但可解析的工厂会明确提示静态快照，不推进时间。竞速档不推进 |
| 采集 | 识别 `unitDrop/drops`。`collect river flint 2` 在主世界逐击采砂砾，按实际新增燧石结算 | 原版每单位砂砾有 10% 概率改掉燧石。旧 Rust 已有概率分支，旧 collect 只看池表，导致无法定位。`explore river flint` 仍无法直接指定副掉落 |
| 制造与设备 | 本地工作台、组装前置、结构、端口和普通机器配方，含预设工具、图纸/科研条件、EV 合金炉、ME 控制器手作与部署 | 不模拟完整 ME、OC、红石、激光、无线网络，以及所有高阶多方块、特殊液槽、复杂多总线和物流组合。控制器可部署不等于网络可运行 |
| 轨道工业 | 查看配方门槛与工程进度，读取既有研究结果。支持能由原生工厂计量的普通加工 | 支持工程合同、科研队列及部分净水、培养、聚变等特殊工艺。原生机队按秒分配能力，产线调度与网页可能不同。识别到不支持的工艺会拒绝执行或拒绝推进工厂，不保证每种设备和在制批次均可导入 |
| 航天 | `routes`、`destination 航线 [阶数]`、`space`、`bench`、组装、安装、`fuel [燃料ID]`、`launch`、着陆和 `dungeon` 一次性图纸 | 台账与实体航程分开。实体发射台、飞行、降落仓与返航已有原生路径。未验证所有航线及所有载荷组合 |
| 太空电梯 | `elevator` 查看，`deliver [构件 [数量]]`、`refund`、`build`、`test`、`pause`、`resume` 均是其子命令。试车成功写入 `online/wonAt` | 普通档须登月后回主世界。未实现分段施工按钮、自动工程调度和完整上游生产链 |

### 存档与费用

新旧顶层仍共用 `version=1`、`storageModel=4`、`machineControlVersion=1`。pre2 初始基础槽为 63，旧版初始背包按 36 格加额外槽处理。新校验还检查 `baseInventorySlots`、`orbit.version=1` 和 `recoveryCrates` 数组。有航天台账才要求 `space.flightVersion=1`，新档不会凭空写入 `space:null`。对比的是当前导出格式，原版对早期档的所有自动修复没有移植。原版和 Rust 往返通过的样本见下。

保留 T3.0 的单机平衡策略。每次普通点击、挖矿、装液、搜索、凋灵回合分别收 1、10、60、2、12 瓶秒。CLI 新建普通档在第一台熔炉前有 800 点早期采集额度，不给导入档补发。`speed on` 消耗整瓶余额加速模拟。上述费用、额度、加速和 `native*` 扩展属于 CLI 自身规则。

### 从航程到通航

首程需要 9 块发射平台、1 枚一级火箭和 2,500 mB 兼容燃料，替换旧 1,000 mB 逻辑。倒计时 400 刻，上升 1,211 刻，高度 1,200.5，剩余燃料 0。按已付款凭据维护机库、`landed`、`visited`、`quests` 和 `orbit.playerPlanet`。在月面不能用 `dim overworld` 跳过返航。

主塔账单取自 `Game.orbitElevatorInfo()`，9 种共 2,711 件。普通档先扣工程仓，再扣本地物品。未建塔可退款到工程仓。沙盒按原版免除物料费用。主塔试车需 524,288 EU/t，累计 60 秒。暂停或缺电时保留进度。实测 1,200 刻用电共 629,145,600 EU。验证时使用预置材料和分批补充的真实容量电池，未实测从零生产全部构件或持续发电的整条工厂。


## 4. 验收结果

以下各组独立运行。使用 `--manifest-path native/Cargo.toml`，从仓库根目录执行。旧归档回放留在 legacy 配置，有共用测试，组间计数不相加。并行跑两个 Cargo 套件时遇到一次 Windows 临时文件替换失败，独立重跑 release 全部通过，保存冲突保护保留。

```powershell
cargo test --manifest-path native/Cargo.toml --locked --release --features player
cargo test --manifest-path native/Cargo.toml --locked --profile gtos-dev --features gtos-dev
cargo test --manifest-path native/Cargo.toml --locked --profile gtos-dev --features gtos-dev,legacy-player
cargo test --manifest-path native/Cargo.toml --locked --release --features keeper --bin gtidle-keeper
cargo build --manifest-path native/Cargo.toml --locked --release --features keeper --bin gtidle-keeper
node --test scripts/mp-rust-keeper.test.mjs
cargo build --manifest-path native/Cargo.toml --locked --release --features legacy-player --bin gtidle-test
node --test scripts/player-t2.test.mjs
node scripts/check-mp-edition.mjs
node native/scripts/check-gtos-turbines.mjs
node native/scripts/build-pre2.mjs $web --build
node native/scripts/check-pre2.mjs $web $exe
```

| 套件 | 实测通过 | 本地证据，位于 `.gtos-codex/` |
| --- | ---: | --- |
| pre2 发布 | 96（15 + 44 + 25 + 12） | `pre2-release-alone.log` |
| pre2 开发 | 100（15 + 45 + 26 + 14） | `pre2-final-dev.log` |
| 旧版开发 | 127（15 + 45 + 53 + 14） | `pre2-legacy-dev.log` |
| keeper 发布单测 / Node 联动 | 51 / 27 | `pre2-keeper-final.log`、`pre2-mp-final.log` |
| 旧 T3.0 Node 玩家测试 | 8 | `pre2-legacy-node.log` |
| pre2 引擎对照 | 9 组 | `pre2-oracle-final.log` |
| 版本化 EXE 打包 | 通过 | `pre2-package.log` |

旧版 MP 数据和涡轮检查通过。调用旧版 `bootGtIdle` 重算 `t2-recipes`，194 组与原目录相同。原始 bundle、五份旧数据、参考 content 和 engine 与本轮开始时的 SHA-256 一致。没有改 Node CLI、插件、线上服务或旧发布快照。

`native/scripts/check-pre2.mjs` 使用临时 JSON 和空 PATH 调用 EXE，和原版函数对照，不加载用户存档。9 组覆盖以下行为。

1. 对齐物品、配方、结构、里程碑、维度、航线、主塔电压和被动供电。
2. 错误 build-id 或篡改 content 都被拒绝。
3. CLI 新档采集、燧石、工作台经 `Game.importSave` 读取，逐项对照 205 个节点。
4. 原版普通导出档由 CLI 修改再经 `Game.inspectSave` 检查，无重复赠送额度。
5. 原版沙盒导出档只读查询，字节不变。
6. ME 控制器手作部署，EV 合金炉 `orbit_bridge_silver` 使用 1 银、4 份 `electrotineDust`，50 刻扣 800 EU，得到 1 个 `blueAlloy`。
7. 登月前、401 刻及再过 1,210 刻后与原版航天台账逐项比对，领取地牢图纸并复核进度。
8. 沙盒交料、建塔，试车扣电 1 刻，下一刻缺电停止计时。
9. 构造已返乡、备齐物资的普通档，交付、退款、再交付、建塔并试车。每次预充 6 秒对应的电量，共 10 次存读，逐段比较能量与计时，最终通航后复核所有进度节点。

### 命名 EXE 冒烟

```powershell
$save = Join-Path $env:TEMP ("pre2-" + [guid]::NewGuid().ToString('N') + ".json")
& $exe $save --new --seed 18 --script native/examples/unified-furnace.gtos -c "autosave 5" -c "save"
$before = (Get-FileHash $save).Hash
& $exe $save --read-only -c status -c progress -c "inventory smoothStone" -c "pools river" -c "recipe ae_meController_hand" -c "find furnace" -c "info furnace" -c routes -c elevator
& $exe $save --no-repl --read-only --rounds 1 --json
if ($before -ne (Get-FileHash $save).Hash) { throw "只读模式改变了存档" }
@('status','quit') | & $exe $save
```

脚本新档成功制作和部署工作台、熔炉，产出 1 块平滑石，再经原版读取。统计为点击 104、采得 26、制造 8。只读测试报告 `ticks=80`、`writes=0`，文件哈希相同。裸文件可接收 `status` 和 `quit`。最后一条是可写实时会话，因此在只读比较之后执行。见 `.gtos-codex/pre2-smoke-d42776e8a7424479a804fa96c82ff56e.log`。

## 5. 改动清单

- 提取与对照新增 `scripts/{pre2-core,build-pre2,check-pre2}.mjs`，调整 `scripts/{t2-recipes,build-t2}.mjs`。新增 `native/data/pre2/{gtos.z,t2-catalog.z,t2-licenses.txt}`。
- 编译与加载涉及 `native/Cargo.toml`、`native/src/{gtos,import,player}.rs`、`native/src/import/recipes.rs`。
- 新增 `native/src/gtos/{edition,orbit}.rs`。同目录调整 `board.rs`、`craft.rs`、`dismantle.rs`、`gather.rs`、`inventory.rs`、`machines.rs`、`runtime.rs`、`space.rs`、`validate.rs` 和 `world.rs`。
- 测试涉及 `native/tests/{gtos,unified}.rs` 和新增 `native/tests/gtos/pre2.rs`。说明见 `native/README.md`、`docs/player-t2.md` 和本文。进度文件为 `.gtos-codex/pre2-rust-cli-progress.md`。


## 负责人独立复核（2026-12-28）

- 命名 EXE 实测 6,439,936 bytes，SHA-256 `cb137e29ebc68fdb5a3bc6f9d29c383f44433b1b75a5c59e48462f82a43af603`；`--version` 输出 `GTIdle 1.0.0-pre2 · CLI T3.1` 和 build-id `15e0b3d7…`。
- 独立运行 `node native/scripts/build-pre2.mjs <web> --check` 通过：7,108 物品 / 16,853 配方 / 244 结构 / 205 节点 / 15 维度 / 11 航线 / 2711 电梯构件；三份生成文件 SHA-256 与报告一致。
- 独立运行 `node native/scripts/check-pre2.mjs <web> <exe>`：9/9 原版引擎对照 PASS，覆盖新档生产、存档双向、ME/EV、登月与电梯通航。
- 独立运行 `cargo test --manifest-path native/Cargo.toml --locked --release --features player`：96/96 通过（15+44+25+12）。
- 独立运行 `node scripts/check-mp-edition.mjs`、`node native/scripts/check-gtos-turbines.mjs` 与 `cargo test ... --features keeper --bin gtidle-keeper`（51 项）均通过；旧 0.13.12 的 `public/script.bundle.js`、`native/data/gtos.z`、`native/data/t2-catalog.z` 哈希与升级前一致。
- Astra 报告但负责人本轮未重跑的矩阵：pre2 dev 100、0.13.12 dev 127、keeper Node 联动 27、旧 T3.0 Node 玩家测试 8；记录见 Astra 移交日志。

上线前仍推荐先确认旧档迁移流程，以及报告列出的未完整支持项（完整 ME/OC/红石/激光/无线及特殊工艺组合等）。
