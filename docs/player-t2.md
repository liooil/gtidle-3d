> 当前 T3.1 命令见 [native/README](../native/README.md)。下文涉及旧版 MP、keeper 联机测试和 T2 打包的记录仅供历史参考。

# GTIdle CLI T3.1 原生实时终端（数据 1.0.0-pre2）

**裸文件默认进入实时 GTOS。等输入时也生产，默认每 60 秒覆盖原文件，不自动备份。** 建议先保留副本。只查看或测性能时加 `--read-only`。

本地构建与[新巨像支持范围](rust-cli-pre2.md)对应。请使用 pre2 当前导出的 JSON，0.13.12 旧档须先在原版中迁移副本或使用单独的 `legacy-player` 构建。

## 快速开始

在仓库根目录构建。运行时，Windows 只需要 `native/target/release/gtidle-test.exe`。以下示例中的 `EXE` 代表该文件。

```text
cargo build --manifest-path native/Cargo.toml --locked --release --features player --bin gtidle-test
EXE --version
EXE --help
EXE --no-repl --help
EXE mine.json --new --seed 18
EXE mine.json
EXE mine.json --read-only -c "status" -c "progress"
EXE fresh.json --new --seed 18 --script native/examples/unified-furnace.gtos
EXE mine.json --no-repl --read-only --rounds 15 --json
EXE --licenses
```

| 选项 | 行为 |
| --- | --- |
| `文件` | 打开存档进入实时终端（提示符 `gtos>`），重定向标准输入时逐行处理，EOF 退出 |
| `--new` | 立即创建新普通档，文件已存在则失败。与 `--read-only` 互斥 |
| `--seed 0..4294967295` | 初始化操作随机流。旧档已有流时优先恢复。配方抽取保留独立的 `nativeRecipeRng` |
| `--read-only` | 世界照常推进，只在内存中运行，允许查询，拒绝修改命令，不建保存线程 |
| `--save-interval 1..86400` | 自动保存的墙钟秒数，默认 60。修改命令的持久化不等待这个周期 |
| `-c "命令"`、`--script 文件` | 可交错重复，脚本用 UTF-8，一行一条。忽略空行和整行 # 注释。遇错退出，之前成功的命令保留 |
| `--no-repl` | 关闭命令输入、解释与提示符。模拟、计费规则、校验、自动保存和信号处理不变 |
| `--rounds 1..900` | 每轮 4 秒共 80 tick。到达目标后补存退出，未指定轮数时持续运行 |
| `--json` | 结束时 stdout 只输出一个诊断对象，错误时输出 error 对象并以非零状态退出。不会自动启用只读 |
| `-V`、`--version` | 显示游戏版本、CLI 版本、原版 build-id 和构建提交。未注入提交号时显示 `dev/unknown` |
| `--help`、`--licenses` | 查看帮助或内嵌许可后退出，不打开存档 |

`--rounds`、`--json` 都隐含 `--no-repl`，以上三项均与 `-c`、`--script` 互斥。可用 `--` 结束选项解析。设备、线路和生产命令详见[原生 CLI 说明](../native/README.md)。

## 输入、时间和迁移

- T3.0 起移除了 `gtos` 别名。原 `EXE gtos mine.json` 直接改为 `EXE mine.json`。旧版程序仅用于相应版本的备份。
- 原 T2.3 纯后台调用迁为 `EXE mine.json --no-repl`。无人值守管道在 EOF 后正常退出，持续测量请显式使用 `--no-repl`。航天命令 `bench` 名称不变。
- 发布版没有世界暂停、`run`、`wait`、`clock tick` 或手动改时钟的开发选项。旧 `pause d2` 改为 `disable d2`，`resume d2` 改为 `enable d2`。它们只改变设备的启停状态。
- 终端输入到一半时，订单、库存和工具均没有预留。收到整行才按当时世界状态检查。相同时间边界先执行到期的 tick，再按输入顺序处理命令。查询使用稳定快照。终端命令失败可继续输入，管道或批处理失败则停止。
- 脚本将连续命令作为有序的一批提交。在原来写 `run 10` 的地方使用 `@after 10`，或用 `@until order-complete furnace 30` 等待熔炉完成。两种指令只调度后续行，均使用真实时间。可以写小数秒或带 s 的秒数，范围 0.000001 至 86400。设备没有订单、在制、排队或关联的预付任务时条件满足，原本空闲时立即满足。无限订单、停用或堵料可能超时。条件超时后不执行后续行，已完成的生产保留。
- `speed` 查看瓶秒，`speed on` 一次性消耗全部余额，按每瓶秒一个额外游戏秒推进，空瓶拒绝。手采也会消耗这笔余额。加速和正常生产共用 tick 余量，付费时间不会增加离线时长。加速先在候选世界完成，验证和保存成功才确认，计算期间可用 Ctrl+C 取消未提交的加速。长时间计算中，引擎按秒追赶现实时间。自动保存只记已提交世界的正常生产。加速完成后，候选世界追平相同现实时间再替换旧版本，未完成的加速不会消耗瓶秒。
- 仅开发功能和 debug assertions 同时打开时允许 `wait`、`clock tick`、`--now-ms` 等回放工具。开发回放同时传 `--now-ms` 和 `--seed` 可复现逐次重置的旧操作种子。发布模式即使编入开发 feature 也不开放。

## 一致性与保存

单个 Engine 拥有世界和单调时钟。每 50 ms 依次处理采集及接管浇铸、工厂运输和生产、环境事件、实体交付、独立砖高炉、航天、预付熔炉任务和独立浇铸。工厂计划常驻内存，载入和成功改变世界时构建。查询和自动保存只投影快照。管线量和生产统计以编译时的基准累计，自动锅炉 `order.done` 按订单累计，窗口增量取前后差。

相同初始档、随机流、登录收入和命令边界下，相同 tick 数得到相同生产结果。系统时间、诊断耗时和操作系统占用量不属于可重放的生产量。实时剩余不足 50 ms 的部分保存在 `nativeFactoryTickRemainder`，单位为一个 tick 的比例。环境时长使用整数时间推进。同刻风事件先于天气事件，采集先采样旧天气。旧版分段推进的天气和副产物抽取次序可能与新版不同。

新档和修改命令即时持久化。每次写入由同一个保存线程按版本顺序校验、暂存、比对原字节并替换。查询不会单独触发保存。定期保存可与模拟并行，下一次写入等待上一次确认。命令失败丢弃候选世界和随机流，已发生的现实时间生产保留。拒绝覆盖外部修改、链接、只读文件或已有的临时文件。保存失败时停止本次运行，保留上一个成功版本，不自动重试命令。不要让多个进程同时写同一文件。

载入后即使还没有经过一个 tick，`EXE mine.json -c "save"` 或交互命令 `save` 都会持久化登录收入和迁移标记，等待落盘确认。同一会话中没有新进度时重复保存会确认已有版本。`autosave` 不带参数显示当前间隔和约多久后下次保存；`autosave 30` 把本次运行的自动保存间隔设为 30 秒（1–86400）；`autosave off` 停止周期保存。`autosave` 设置只在本次运行生效，下次启动仍由 `--save-interval` 或默认 60 秒决定。`save` 与修改 `autosave` 在只读会话中被拒绝，`autosave` 查询只显示自动保存关闭。

`quit`、EOF 和 Ctrl+C 会等待最后的保存确认；即使 `autosave off`，退出仍会补存。强杀、强制关窗或断电无法保证执行退出处理，只能依赖上次成功保存。遇到残留的同名 `.gtidle.tmp` 时请先核对原档、备份与写入进程，程序不会直接删除陌生的暂存文件。

登录按 `max(0, floor((now - seenAt) / 1000))` 入瓶，在线生产不会再算离线。每次存档同时记录 `last`、不倒退的 `timeBottle.seenAt`、环境时间、随机流和 `nativeClockVersion=1`。无法还原旧 T2.3 已生产的时长。对有 `nativeRecipeRng` 且没有时钟标记、操作随机流和开局额度标记的历史工厂档，首次载入保留瓶内余额并跳过未知间隔，stderr 显示提示。该识别依赖字段组合，来源混合的历史档需先用副本核对。只读运行不写迁移标记。

当前支持 pre2 的 version 1、storageModel 4、baseInventorySlots 63、orbit.version 1 和 recoveryCrates，最大 32 MiB。无线设备、保留已支付产物的特殊改送、部分特殊在制批次等无法安全推进的存档会拒绝写入。只读批处理可在结构校验通过后查询静态快照，遇到此情况会提示。多人 keeper 继续使用独立的 0.13.12 数据。

## 如何读性能数据

`--no-repl` 不创建输入线程，不执行命令分发。计量包含完整世界规则。文本每 4 秒显示一次。JSON 保留最近 900 个完整窗口的样本，末尾不足 4 秒的 tick 计入 `elapsedTicks`。

| 字段 | 含义 |
| --- | --- |
| `factoryMs`、`medianMs`、`samplesMs` | 工厂内核每 80 tick 的中位毫秒、兼容字段和各轮样本 |
| `simulationMs`、`simulationSamplesMs` | 完整世界 tick 的中位毫秒和各轮样本，包含工厂 |
| `factoryLoad`、`simulationLoad`（同 `load`） | 中位耗时除以 4000 ms 再乘 100 的预算占比，不能当作整机 CPU 利用率 |
| `loadMs`、`snapshotMs`、`saveMs` | 启动载入、快照生成、保存线程累计耗时，分别计量 |
| `lagTicks`、`maxLagTicks`、`overruns` | 待追赶 tick、观察到的最大积压和超出 4 秒预算的窗口数 |
| `writes`、`written`、`coverage`、`first` | 成功保存数、是否写过、初始计划覆盖和工厂累计结果 |

开发验证可运行 `cargo test --manifest-path native/Cargo.toml --locked --release --features player` 和 `cargo test --manifest-path native/Cargo.toml --locked --profile gtos-dev --features gtos-dev`。独立 `gtidle-native` 仍用于批处理与对照测试。
