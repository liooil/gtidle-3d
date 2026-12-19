# GTIdle 单档实时模拟 T2.3

**程序会覆盖传入的 JSON，不会创建备份。请自行保留原档，只用导出的测试副本。**

1. 从 GTIdle 0.13.11 导出正在生产的工厂存档，最大 32 MiB。
2. 将测试副本拖到 GTIdle-v0.13.11-Test-T2.3-Windows-x64.exe，或双击后拖入路径并回车。
3. 默认按真实时间持续运行，每 4 秒打印负载，每 60 秒自动写回同一文件。
4. 按 Ctrl+C 正常停止并补存，看到“已回写”后再将这个 JSON 导入游戏核对。直接关闭窗口、强制终止或断电可能丢失上次保存后的进度。
5. 分享群反馈时可删除 CPU 型号，不必发送原档或路径。

在同目录临时写入、校验后替换。检测到外部改动则停止，请勿让多个程序同时写入同一存档。负载为每轮内核推进耗时除以 4 秒，不是整机 CPU 使用率；保存耗时单列。仅保留最近 900 轮性能样本。

只覆盖部分电动、热力、库存和物流，不包括完整世界时间、农业、航天、交易和所有特殊设备。支持当前结构（version 1、storageModel 4）及缺少 machineControlVersion 的自动控制迁移；原生检查覆盖工厂结构与执行约束，不是游戏完整校验器或旧版修档工具。若提示不兼容，请先通过游戏载入、重新导出。

```powershell
.\GTIdle-v0.13.11-Test-T2.3-Windows-x64.exe "D:\游戏\存档.json" --save-interval 30
.\GTIdle-v0.13.11-Test-T2.3-Windows-x64.exe "D:\游戏\存档.json" --read-only --rounds 15 --json
```

`--save-interval` 接受 1–86400 的整数秒，不要求为 4 的倍数。`--read-only` 完全不写回。`--rounds` 只限制运行时长（1–900 轮），不改变速度。`--json` 在结束时输出诊断数据，不代表只读。无需也不接受 `--live`。

## 下载和验证

从 [GitHub Releases](https://github.com/liooil/gtidle-3d/releases) 获取测试版。每个发行文件附带 Sigstore 分离签名，不是 Windows Authenticode；请勿忽略系统安全提示。用近期版本 GitHub CLI 登录后，在下载目录执行：

```powershell
gh attestation verify ./GTIdle-v0.13.11-Test-T2.3-Windows-x64.exe --repo liooil/gtidle-3d --signer-workflow liooil/gtidle-3d/.github/workflows/player.yml --source-ref refs/tags/player-v0.13.11-T2.3 --deny-self-hosted-runners
```

也可以下载相应的 `.sigstore.json`，用 Cosign 3 验证（ZIP 同理）：

```powershell
cosign verify-blob --bundle GTIdle-v0.13.11-Test-T2.3-Windows-x64.exe.sigstore.json --certificate-identity https://github.com/liooil/gtidle-3d/.github/workflows/player.yml@refs/tags/player-v0.13.11-T2.3 --certificate-oidc-issuer https://token.actions.githubusercontent.com GTIdle-v0.13.11-Test-T2.3-Windows-x64.exe
```

## 独立构建

Windows x64，Node 24，Rust 1.97.1。在 player 目录运行 `node build.mjs`，再执行 `cargo test --locked` 和 `node smoke.mjs`。Node 只在构建期使用。catalog.json 是 GTIdle 0.13.11 的静态规则快照（原游戏脚本 SHA-256 `263e7d0e295fa05bd41ebe17144381b0da781c1388446525ca7cba92e2dc2ac1`），不含游戏脚本及玩家数据。游戏相关内容归原作者所有。

发布需推送与版本对应的标签 `player-v0.13.11-T2.3`。PR 和手动运行只测试；标签在独立任务中签名并在验签后发布预发行版。
