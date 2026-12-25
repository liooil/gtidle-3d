# GTIdle CLI T3.0 · Windows x64 预发行版

**先备份存档。默认每 60 秒覆盖传入的 JSON，不自动创建备份。** 请用副本试用，避免同时写同一个文件。只查看或测性能时使用 `--read-only`。

游戏数据版本为 **GTIdle 0.13.12**。运行只需单个 EXE，可单独下载，也可解压 ZIP 取得程序和本说明。无需 Node、浏览器或 Rust。通过 `--version` 或 `-V` 查看 CLI 版本、数据版本和构建提交。官方产物包含完整提交 SHA，未注入提交的本机构建显示 `dev/unknown`。

## 第一次使用

在程序所在目录打开 PowerShell。已存在存档时跳过新建步骤，新建不会覆盖同名文件。

```powershell
$exe = '.\GTIdle-v0.13.12-Test-T3.0-Windows-x64.exe'
& $exe --version
& $exe --help
& $exe mine.json --new --seed 18 -c "status"
& $exe mine.json --read-only -c "status" -c "progress"
& $exe mine.json
```

看到 `gtos>` 后输入 `help`、`inventory` 或 `jobs`。等待输入和编辑半行时，每秒仍推进 20 tick。按回车后才检查命令和资源。可以把副本拖到程序图标上。用 `quit`、EOF 或 Ctrl+C 正常结束并等待最后一次保存。

## 从 T2.3 迁移

| 原调用或需求 | T3.0 行为与操作 |
| --- | --- |
| 裸文件后台推进 | 改为 `EXE mine.json --no-repl`。裸文件现在默认进入实时 GTOS REPL，标准输入 EOF 后退出 |
| `EXE gtos mine.json` | `gtos` 别名已移除。直接用 `EXE mine.json` |
| 脚本 `run 60` | 改为 `@after 60`，或用 `@until order-complete furnace 90` 等到设备完成，超时中止。发布版没有世界暂停、`run`、`wait` 或手动改时钟 |
| 设备 `pause d2` / `resume d2` | 改为 `disable d2` / `enable d2`，只作用于该设备 |
| 保存、自动保存 | `save` 立即保存并等待确认，包含刚载入时的迁移和登录结算。`autosave [秒\|off]` 查询或更改本次周期，默认 60 秒，范围 1–86400 秒 |
| 加速 | `speed` 查看余额。**`speed on` 会一次用完全部瓶秒**，每瓶秒额外推进一游戏秒。手采也消耗余额 |

首次载入无法区分历史生产和离线间隔的旧工厂档时，保留瓶内余额，跳过未知间隔并提示。先用副本只读核对。确认后运行 `EXE mine.json -c "save"` 写入时钟标记。正常离线整秒在载入时入瓶，已结算的区间不会再发。需要回退时，请下载 [T2.3 旧版](https://github.com/liooil/gtidle-3d/releases/tag/player-v0.13.12-T2.3) 并恢复**升级前的备份**。不保证旧程序能正确解释新档。

## 运行、脚本和故障

- `--new` 创建新档。`--seed` 初始化随机流，已有档优先使用已保存随机流。普通档拒绝沙盒作弊命令。命令参考见 `--help`，依赖许可见 `--licenses`。
- `-c` 和 `--script 文件` 可重复。脚本逐行执行，接受空行和 `#` 注释。调度指令只用于这两种输入，按真实时间等待。脚本失败时保留已成功的行和已发生的生产。交互输错可继续。
- 新档和修改命令落盘后才确认。查询本身不保存。`--save-interval 30` 设置初始周期。`autosave off` 只关闭本次周期保存，手动保存、命令提交和正常退出补存仍有效。只读模式拒绝修改、`save` 和调整周期。
- 存档先暂存并验证，替换前再次检查原字节。发现外部更改、暂存文件占用或替换失败时停止写入。请保留现有文件并检查冲突。强杀、断电或强制关窗只能依赖上次成功保存。
- `smelt`、`process` 提交生产订单，等待设备完成后再 `take` 或 `unload`。逐 tick 推进可能令天气和随机副产物与旧版不同。
- 支持已验证的 version 1、storageModel 4 结构，最大 32 MiB。部分无线设备、受保护的改送状态和不支持的订单会被拒绝。请在原版中重新导出，不保证原版全部机制或任意存档可用。

## 后台和性能测量

```powershell
& $exe --no-repl --help
& $exe mine.json --no-repl --read-only --rounds 15 --json
& $exe mine.json --no-repl --save-interval 30
```

`--no-repl` 停用输入和命令处理，使用相同模拟规则和保存机制。`--rounds`（1–900，每轮 4 秒）及 `--json` 都隐含 `--no-repl`，均与脚本互斥。未指定轮数时持续运行。`--json` 在结束时输出一个诊断对象，仍需显式加 `--read-only` 才不写回。工厂与完整模拟的耗时按每轮 4 秒预算折算，负载不代表整机 CPU 使用率。

## 下载和验证

从 [GitHub Releases](https://github.com/liooil/gtidle-3d/releases/tag/player-v0.13.12-T3.0) 获取测试版。EXE 和 ZIP 附带 Sigstore 分离签名及来源证明，无 Windows Authenticode 签名。请勿忽略系统安全提示。下载后可使用 GitHub CLI 验证：

```powershell
gh attestation verify ./GTIdle-v0.13.12-Test-T3.0-Windows-x64.exe --repo liooil/gtidle-3d --signer-workflow liooil/gtidle-3d/.github/workflows/player.yml --source-ref refs/tags/player-v0.13.12-T3.0 --deny-self-hosted-runners
```

也可以下载对应的 `.sigstore.json`，用 Cosign 3 验证（ZIP 同理）：

```powershell
cosign verify-blob --bundle GTIdle-v0.13.12-Test-T3.0-Windows-x64.exe.sigstore.json --certificate-identity https://github.com/liooil/gtidle-3d/.github/workflows/player.yml@refs/tags/player-v0.13.12-T3.0 --certificate-oidc-issuer https://token.actions.githubusercontent.com GTIdle-v0.13.12-Test-T3.0-Windows-x64.exe
```

## 独立构建

Windows x64，Node 24，Rust 1.97.1。在 player 目录运行：

```powershell
node build.mjs
cargo fmt --check
cargo test --release --locked --features player -- --test-threads=2
cargo test --locked --profile gtos-dev --features gtos-dev -- --test-threads=2
cargo clippy --locked --all-targets --features player -- -D warnings
node smoke.mjs
```

如需在 Windows 终端复核半行输入、Ctrl+C、强杀恢复和写盘冲突，安装 CPython 3.11+ 后运行 `python -B tests/test-player-conpty.py target/GTIdle-v0.13.12-Test-T3.0-Windows-x64.exe`。仅使用隔离合成档，调用 Windows ConPTY。

`data/gtos.z` 与 `data/t2-catalog.z` 是 GTIdle 0.13.12 的静态规则快照（原游戏脚本 SHA-256 `f9b5ee49242d47f842f23fe6e772329d1d0f681084a0d353197a23447df1e15f`），不含游戏脚本或玩家数据。游戏相关内容归原作者所有。

发布由与版本对应的 Git 标签 `player-v0.13.12-T3.0` 触发；PR 和手动运行只测试，标签在独立任务中签名并在验签后发布预发行版。
