# GTOS+ 1.2.0：完整命令行

在 3D 顶栏点 GTOS，关闭控制台仍留在 3D。执行定位命令时会让出画布，由游戏按原规则显示设备或库存。仅安装原生 GTOS 时，命令内部跳转仍由游戏决定。

安装 Tampermonkey 后，按需选择下列独立插件。GTOS+ 不加载 3D、图集或 AI 助手；单装 3D 时 GTOS 保持原样。

| 点击安装 | 入口和用途 | 单独构建 |
| --- | --- | --- |
| [3D 工厂视图 0.19.1](https://raw.githubusercontent.com/liooil/gtidle-3d/master/dist/gtidle-3d.user.js) | `F9` 打开等距工厂，布线、编辑、查看结构；`Shift+C` 打开合成清单 | `npm run build:3d` |
| [AI 助手 0.2.1](https://raw.githubusercontent.com/liooil/gtidle-3d/master/dist/gtidle-agent.user.js) | `F8` 打开工程助手，本地检索或使用自己的 DeepSeek API Key | `npm run build:agent` |
| [GTOS+ 1.0.1](https://raw.githubusercontent.com/liooil/gtidle-3d/master/dist/gtos-plus.user.js) | 原版 **GTOS** 按钮或 `~`，增加 59 条命令，查询进度、采集、生产和登月 | `npm run build:gtos` |

## 开始使用

安装 GTOS+ 后，在 GTIdle 0.13.11 或 0.13.12 顶栏点击 **GTOS**，电脑也可按 `~`。标题变为 **GTOS+** 时扩展已启用。手机可点执行、↑、↓、帮助和关闭。电脑用回车提交，方向键回看最近 50 条，Esc 或 `quit` 退出。历史只保留在当前页面的存档会话中。

每次输入一条命令。可加前导斜线，带空格的设备名用引号。原版配置弹窗打开期间实时模拟暂停，关窗后恢复。写入沿用游戏的保存与刷新接口。扩展命令中途缺料、余额不足或保存失败时整条回滚。游戏本身的离线结算和存档恢复规则不变。

开局可以依次试 `fees`、`pools`、`collect forest log 2`、`inventory log`、`recipe bench`。输入 `help` 查看两组命令，`help collect` 查看单条用法。

**进度**　`status`、`progress` 和 `goal` 同时显示三种统计。64 个节点中，34 个主线和 17 个其他必需节点组成官方进度的 51 个非可选节点，另有 13 个可选节点。`progress` 列出全部节点和 ID。`goal` 沿用原版下一个非可选目标，`goal ID` 可查看指定节点的前置和要求。是否登月单独读取着陆状态。

[桌面进度截图](assets/gtos-plus-desktop.png) · [手机进度截图](assets/gtos-plus-mobile.png) · [普通档检查点着陆后](assets/gtos-plus-moon.png)

## 59 条扩展命令

| 用途 | 扩展命令 |
| --- | --- |
| 查询与进度 | `status progress goal dim inventory items recipe storage power space jobs fees` |
| 资源 | `pools gather explore default probe collect bucket` |
| 制造 | `craft auto plan bookmark smelt process cancel` |
| 搬运与拆除 | `put take unload refill stash transfer discard pack dismantle` |
| 流体与工厂 | `pour cell casting parts slots rule gate expand transform battery fuse room channel repair` |
| 航天 | `bench assemble-pad assemble-rocket deploy-pad deploy-rocket fuel launch` |
| 其他 | `wither speed quit` |

**采集工具**　`gather forest 2` 点击两次，`collect forest log 2` 采到两根新原木为止。省略工具时，每次点击都按当前资源读取采集用途预设（`settings.gatherTools`），探索换池或工具耗尽后会重新选择。未挂载、耐久不足 1 或电力工具可用量不足 10 时回退空手。

`gather forest axe 2` 全程用指定斧，`collect forest log 2 hand` 全程空手。显式工具不足或不符合资源要求时，整条命令回滚。野生蜂群仍需捕虫网，装液仍需桶位选中的空桶。

**时间之瓶**　`fees` 显示单价和余额。自动操作按实际次数结算，普通点击 1 瓶秒，采矿点击 10，装液点击 60，探索每次重抽、返回默认资源或探矿锁定各 2，凋灵自动战斗每回合 12。`collect` 会累计探索和点击费用。探矿器自动锁定也收费。原版手动按钮不受影响。

普通新档获 800 开局额度，先抵主世界 `log stone coal gravel flint` 的采集，以及 `forest river cave` 的探索和换池。额度跟随存档的 `nativeStarter` 字段，制成第一台熔炉后立即失效。已有进度且无额度字段的旧档、沙盒均不补发。额度不用于加速、装液、探矿器或战斗。

**时间倍率**　用 `speed` 查看当前倍率、剩余瓶秒和可选档位。输入 `speed 1x`、`speed 2x`、`speed 5x` 或 `speed 10x`，也可省略 `x`。`speed off` 恢复常速。关窗后由原版循环推进，每额外完成 1 游戏秒消耗 1 瓶秒。 空瓶时只能选常速。`speed on`、`加速 开启` 和 `加速 使用` 已停用，请明确指定档位。

例如，输入 `speed 5x` 后关闭 GTOS。若余额充足，原版每处理 1 秒真实时间会推进 5 游戏秒，扣 4 瓶秒。设置档位本身不消耗瓶秒。配置窗口打开时原版暂停模拟。插件在关窗、切换标签页或执行其他命令时不会主动取消加速。瓶秒用尽或游戏重新结算离线时间时，原版可能恢复 1x。 `speed 关闭` 和 `speed 不使用` 与 `speed off` 等价。`x` 也可写成 `X` 或 `×`。

**实时生产**　网页版不提供 `wait` 或 `clock tick`。`smelt smoothStone 1` 提交单格容量内的熔炉任务，`process 设备 配方ID 批数` 下单并补齐固体，请自行供电和供液。关窗后按原版倍率生产。用 `jobs` 查询，`unload 设备` 取出固体成品。`cancel` 接受设备或加工任务 ID。

**0.13.12 无线设备**　`help config` 同时显示配对、模式和通用配置。先用 `find` 查编号，`power 发射器编号` 查看可选目标，`config d7 target=d8` 绑定同维度、可承受 512 V 的设备，`target=off` 解绑。`config d9 mode=mixed` 设为混合，也支持 `long`、`local`。以上编号仅作示例。设备的距离、损耗、充电和蓝图配对均由当前游戏处理。沙盒可试 `/build hvMicrowaveTransmitter` 和 `/build wirelessChargerHV`，普通档保留原版材料要求。用 `recipe transmissionComponentHV` 查激光雕刻配方。

## 权限与共存

脚本使用 `@grant none` 和 `@sandbox raw`，直接读取页面已有的游戏对象，不上传存档或历史。它只绑定原版 GTOS 表单，不改写页面的 `runGTOS`。同页 AI 助手可通过 `window.__GTIDLE_GTOS_PLUS__.runGTOS` 调用命令，写入仍需要助手审批。使用写入命令前请先备份。

**AI 联动**　同页 GTOS+ 1.1.0+ 与 GTIdle AI 助手 0.2.6+ 会共享版本化的命令策略：`window.__GTIDLE_GTOS_PLUS__.commandPolicy` 的 `version` 为 `1`，`classify(line)` 返回整条命令的 `{ verb, category, riskNote? }` 或 `null`（原版 GTOS 命令）。`read` 查询可在只读自动审批开启时直接执行，`write`/`ui`/`unknown` 仍需审批。`slots`、`rule`、`dismantle`、`casting`、`speed`、`wither`、`dim` 的查询与写入形式按参数区分；未登记策略的新命令保持 `unknown`，不会误放行。

## 构建与验证

运行 `npm ci` 安装依赖，`npm run build:all` 生成三个发布脚本，`npm test` 验证源码和打包结果。只构建 GTOS+ 可用 `npm run build:gtos`，产物为 `dist/gtos-plus.user.js`。

- **独立回归**：`npm test -- tests/gtos-plus.test.ts tests/gtos-release.test.js`。后者在 Node VM 中以模拟宿主加载打包脚本，测试重复注入、表单提交、原版倍率和生命周期事件，不需浏览器或真实存档。
- **可选浏览器测试**：`npm run verify:gtos` 需要同级仓库 `gtidle-multiplayer/public/` 的页面、游戏脚本和资源，以及本地 Chromium（可设置 `CHROME_PATH`）。可传入 `-- <游戏脚本路径> <静态资源目录>` 指定受支持的 0.13.11 或 0.13.12 版本。使用临时浏览器配置，覆盖单装、两种加载顺序、桌面和触控；如有 `gtos-cli/acceptance/route18` 测试夹具，还会验证普通档后期流程。
- **MP 同步**　只更新 GTOS+ 时，从 `gtidle-gtos-release/dist/gtos-plus.user.js` 去掉油猴头后写入 `gtidle-multiplayer/public/gtos-plus.js`，同步 `scripts/prepare-assets.mjs` 的 SHA-256 和版本。MP 自带定制 3D 文件，`npm run sync:userscripts` 会一并覆盖它，请勿用于单独更新 GTOS+。MP 首页保留按需加载方式。
