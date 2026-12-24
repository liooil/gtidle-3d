# GTIdle 原生玩家 CLI（T2.3 + gtos 实验版）

**实验预发行版，请先自行备份。** 程序可能覆盖传入的 JSON，不创建备份；请只对导出的测试副本使用。不要同时让多个程序写同一存档。

发行文件 `GTIdle-v0.13.12-Test-T2.3-Windows-x64.exe` 是单个 Rust 原生程序，数据版本为 **GTIdle 0.13.12**。同一程序有两个入口：

- 不带子命令：保留 T2.3 单档实时模拟器入口；
- `gtos` 子命令：全流程实验 CLI，可从新建存档、采集、制造、建造和接线一直走到航天。

Windows 运行时不需要 Node、浏览器、脚本引擎或 PowerShell。配方、设备和电力表已编译在程序内。

## T2.3 单档实时模拟

**程序会覆盖传入的 JSON，不会创建备份。请自行保留原档，只用导出的测试副本。**

1. 从 GTIdle 0.13.12 导出正在生产的工厂存档，最大 32 MiB。
2. 把测试副本拖到 `GTIdle-v0.13.12-Test-T2.3-Windows-x64.exe` 上，或双击后拖入窗口并回车。
3. 默认按真实时间持续运行，每 4 秒打印负载，每 60 秒自动写回同一文件。
4. 按 Ctrl+C 正常停止并补存，看到“已回写”后再把 JSON 导入游戏核对。直接关闭窗口或强制终止可能丢失上次保存后的进度。

程序在同目录临时写入、校验后替换；检测到外部改动则停止。负载是每轮内核推进耗时除以 4 秒，不是整机 CPU 使用率；保存耗时单列。

这一入口只覆盖部分电动、热力、库存和物流，不包括完整世界时间、农业、航天、交易和所有特殊设备。支持当前结构（version 1、storageModel 4）；原生检查覆盖工厂结构与执行约束，不是游戏完整校验器或旧版修档工具。若提示不兼容，请先通过游戏载入、重新导出。

```powershell
.\GTIdle-v0.13.12-Test-T2.3-Windows-x64.exe "D:\游戏\存档.json" --save-interval 30
.\GTIdle-v0.13.12-Test-T2.3-Windows-x64.exe "D:\游戏\存档.json" --read-only --rounds 15 --json
```

`--save-interval` 接受 1–86400 的整数秒，不要求为 4 的倍数。`--read-only` 完全不写回。`--rounds` 只限制运行时长（1–900 轮），不改变速度。`--json` 在结束时输出诊断数据，不代表只读。无需也不接受 `--live`。

## gtos 全流程实验 CLI

在程序路径后加 `gtos`。省略命令时进入交互/标准输入模式；脚本一行一条，空行和以 `#` 开头的行跳过。可重复指定 `-c` 与 `--script`。每条变更先在副本上完成模拟、扣费与检查，写回前比较原始字节，发现外部修改即拒绝覆盖。脚本失败时保留前面已经成功提交的命令。`--read-only` 不回写。

```powershell
.\GTIdle-v0.13.12-Test-T2.3-Windows-x64.exe gtos mine.json --new --seed 18 -c "status" -c "progress"
.\GTIdle-v0.13.12-Test-T2.3-Windows-x64.exe gtos mine.json --read-only -c "status" -c "progress"
.\GTIdle-v0.13.12-Test-T2.3-Windows-x64.exe gtos mine.json
```

常用命令：

- 进度/资源：`help`、`status`、`progress`、`goal`、`fees`、`inventory`、`pools`、`explore`、`gather`、`collect`、`probe`
- 手工/加工：`recipe`、`craft`、`bookmark`、`plan`、`auto`、`smelt`、`jobs`、`casting`、`repair`、`wither`
- 设备/接线：`stock`、`structures`、`parts`、`find`、`info`、`deploy`、`build`、`node`、`attach`、`rename`、`move`、`expand`、`dismantle`、`config`、`pause`、`resume`、`recipes`、`order`、`process`、`cancel`、`materials`、`ports`、`connect`、`links`、`disconnect`、`power`、`flows`
- 流体/终端：`storage`、`stash`、`transfer`、`put`、`take`、`unload`、`refill`、`cell`、`pour`、`locate`、`filter`、`space`、`run`、`speed`、`quit`

`gtos --help` 会列出当前版本的全部命令。查询和进度不代表能完整重放所有工厂；具体限制可通过 `--read-only` 检查。普通档不允许 `give`、`weather`、`time`、`date`、`wind`、`tp` 等沙盒命令。

### 计时与非原版平衡规则

- `run 60` 真实等待 60 秒并结算 60 游戏秒；命令运行时进程需保持开启。交互界面等输入时没有后台模拟。关闭后再载入，按已保存时间戳结算离线整秒到时间之瓶。查询显示本次载入可用量，成功变更时持久化。
- gtos CLI 的 `speed` 是入口的测试平衡规则：`speed` 查看余额；`speed on` 将余额一次性用于模拟，每额外推进 1 游戏秒扣 1 瓶秒，没有固定倍率上限；`speed off` 保持常速，空瓶拒绝。**浏览器 GTOS+ 插件遵循原版1x/2x/5x/10x档位，和这里的 CLI 规则不同。**
- `smelt`/`process` 只备料并提交订单，之后用 `run` 或 `speed on`，完成后再 `take`/`unload`。浇铸同样要等实际加热、浇注和冷却。发布构建没有 `wait`、`clock tick` 或 `--now-ms`。
- 读档、写回或推进失败时，当前命令不提交；运行新命令前建议自己保存副本。

### 当前范围与限制

0.13.12 相比旧版新增的微波发射机和无线充电器，以及输出目标迁移、改送保护等部分状态，独立 CLI 会明确拒绝，不会静默按旧规则推进。目标游戏仍会继续更新；本程序是实验版，不保证支持原版的全部机制、每种存档或完整通关。它不包含完整原版校验器或旧版修档工具。若提示不兼容，请先在原版 GTIdle 0.13.12 中载入、重新导出，或等待更新。

## 下载和验证

从 [GitHub Releases](https://github.com/liooil/gtidle-3d/releases) 获取测试版。每个发行文件附带 Sigstore 分离签名，不是 Windows Authenticode；请勿忽略系统安全提示。下载后可使用 GitHub CLI 验证：

```powershell
gh attestation verify ./GTIdle-v0.13.12-Test-T2.3-Windows-x64.exe --repo liooil/gtidle-3d --signer-workflow liooil/gtidle-3d/.github/workflows/player.yml --source-ref refs/tags/player-v0.13.12-T2.3 --deny-self-hosted-runners
```

也可以下载对应的 `.sigstore.json`，用 Cosign 3 验证（ZIP 同理）：

```powershell
cosign verify-blob --bundle GTIdle-v0.13.12-Test-T2.3-Windows-x64.exe.sigstore.json --certificate-identity https://github.com/liooil/gtidle-3d/.github/workflows/player.yml@refs/tags/player-v0.13.12-T2.3 --certificate-oidc-issuer https://token.actions.githubusercontent.com GTIdle-v0.13.12-Test-T2.3-Windows-x64.exe
```

## 独立构建

Windows x64，Node 24，Rust 1.97.1。在 player 目录运行：

```powershell
node build.mjs
cargo fmt --check
cargo test --locked --features player
cargo clippy --locked --all-targets --features player -- -D warnings
node smoke.mjs
```

`data/gtos.z` 与 `data/t2-catalog.z` 是 GTIdle 0.13.12 的静态规则快照（原游戏脚本 SHA-256 `f9b5ee49242d47f842f23fe6e772329d1d0f681084a0d353197a23447df1e15f`），不含游戏脚本或玩家数据。游戏相关内容归原作者所有。

发布由与版本对应的 Git 标签 `player-v0.13.12-T2.3` 触发；PR 和手动运行只测试，标签在独立任务中签名并在验签后发布预发行版。
