# 新巨像 · pre2 普通档原生通航

[玩家路线图](../../../docs/pre2-clear-roadmap.md) · [29 阶段实测账单](../../../docs/pre2-normal-clear.md) · [命令包](route.json.gz)

从空目录创建 seed 18 普通档。游戏状态、配方、采集、飞行、工程、科研与试车全部在 Rust 程序内结算。只用开发时钟推进时间。执行时不需要 Node、游戏目录或浏览器。Python 只负责批量投递 GTOS 指令、复制前一个成功存档、计时与核对哈希。可以单独使用 exe 逐段运行。

## 复核首趟实测

在项目根目录执行。需要 Python 3.11+、Cargo 及预先内嵌的 pre2 数据。

```powershell
cargo build --locked --manifest-path native/Cargo.toml --profile gtos-dev --features gtos-dev --bin gtidle-test
native/target/gtos-dev/gtidle-test.exe -V
$dir = 'native/examples/pre2-normal'
python "$dir/run.py" 3 --pack "$dir/route.json.gz" --out .astra/first-three --strict
```

输出目录必须为空。命令包包含 1,209 段纯文本指令，字段 `idle` 是本段装载前由开发时钟模拟的离线秒，`cmd` 是完整多行 GTOS，`exe` 和 `sha` 分别是当段程序和输出存档的 SHA-256。首段运行 `gtidle-test.exe candidate.json --new --seed 18 --now-ms 1760000000000 -c "<指令>"`。之后只复制上一段命令的输出，按上一存档的 `timeBottle.seenAt` 加 `idle × 1000` 取下一时钟。所有快进均使用 wait，命令包不含存档。

去掉数字 3 即从零逐段投递整包。加 `--strict` 时首次不同哈希就停，否则写出 first-difference.txt 后继续，遇拒绝会停止并保留前一检查点。不要用自己的游戏档试跑。程序使用隔离的工作目录和 PATH。

**用时口径。** 对玩家来说等待和正常离线都是时间。发布的阶段用时、阶段合计和通航总用时都按 time = elapsed + offline 计算，即 wait 推进的游戏秒加上正常离线结算秒；不再把离线排除在时间之外。原始 elapsed 与 offline 两分项仍保留在 metrics/账单 JSON 里供审计。

**复现边界。** 首趟随开发更新了 20 个原生程序版本。命令包记录这条实际通航链，不能保证最终程序可以不作调整复现全部哈希。独立固定版新档前 452 段哈希相同，之后调度和随机掉落变化会影响等待、合同 ID、种袋及补料。实测数字只取首趟，不能把第二趟的存档接进首趟。

## 审计本地证据

```powershell
python native/examples/pre2-normal/audit.py --final
python native/examples/pre2-normal/measure.py
node native/scripts/verify-pre2-native-run.mjs
python native/examples/pre2-normal/package.py
```

以上需要本机 `.astra/pre2-native-run/` 的成功段日志与存档。文件名前缀来自规划序号，合并及补料段使序号不连续。实际顺序、前后哈希、可执行文件哈希与计时以 chain.json 为准。earth.json 与 industry.json 是主跑计划，before 为前插指令，joined 表示已并入另一段。旁边的单独 GTOS 片段仅供阅读。无参数 run.py 用于本地按该计划续跑，不会从头覆盖现有检查点。

- audit.py 重算每段完整存档哈希，检查指令、普通模式、倍率、前后链与离线结算。
- measure.py 按 wait 总时长对账 environment.elapsed，按日志核对费用、开局额度，按 stats.clicks 的差分计点击；同时汇总玩家用时 time = elapsed + offline。带参数的 dim 算切换维度，裸 speed、状态与信息命令算查询。
- verify-pre2-native-run.mjs 只导入检查点，独立读取进度与通航。package.py 核实读回与原始链后发布账单和纯指令包。
- native/scripts/check-pre2-native.mjs 用原版在独立内存中对照指定动作，检查对应库存、机队、耐久、点击等字段。无参数抽检第 438–457 段。末段用 `node native/scripts/check-pre2-native.mjs 1202 1204 1205 1206 1207 1208 1209`，科研站联机用 `node native/scripts/check-pre2-station.mjs`。这些测试和数据提取才需要 Node 和 public，输出不参与通关。

原生工程按批次调度，随机流与网页不同。对照覆盖关键操作，不能据此保证网页逐帧或所有并行工况完全一致。开发时钟的游戏时间不代表日常版墙钟。
