# GTOS+ 1.0.0：完整命令行

安装 Tampermonkey 后，按需选择下列独立插件。GTOS+ 不加载 3D、图集或 AI 助手；单装 3D 时 GTOS 保持原样。

| 点击安装 | 入口和用途 | 单独构建 |
| --- | --- | --- |
| [3D 工厂视图 0.19.1](https://raw.githubusercontent.com/liooil/gtidle-3d/master/dist/gtidle-3d.user.js) | `F9` 打开等距工厂，布线、编辑、查看结构；`Shift+C` 打开合成清单 | `npm run build:3d` |
| [AI 助手 0.2.1](https://raw.githubusercontent.com/liooil/gtidle-3d/master/dist/gtidle-agent.user.js) | `F8` 打开工程助手，本地检索或使用自己的 DeepSeek API Key | `npm run build:agent` |
| [GTOS+ 1.0.0](https://raw.githubusercontent.com/liooil/gtidle-3d/master/dist/gtos-plus.user.js) | 原版 **GTOS** 按钮或 `~`，增加 59 条命令，查询进度、采集、生产和登月 | `npm run build:gtos` |

## 开始使用

安装 GTOS+ 后，在 GTIdle 0.13.11 或 0.13.12 顶栏点击 **GTOS**，电脑也可按 `~`。标题变为 **GTOS+** 时扩展已启用。手机可点执行、↑、↓、帮助和关闭。电脑用回车提交，方向键回看最近 50 条，Esc 或 `quit` 退出。历史只保留在当前页面的存档会话中。

每次输入一条命令。可加前导斜线，带空格的设备名用引号。原版配置弹窗打开期间实时模拟暂停，关窗后恢复。写入沿用游戏的保存与刷新接口。扩展命令中途缺料、余额不足或保存失败时整条回滚。长时间加速分批结算，失败时回滚当前批次。游戏本身的离线结算和存档恢复规则不变。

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

**时间之瓶**　`fees` 显示单价和余额。自动操作按实际次数结算，普通点击 1 瓶秒，采矿点击 10，装液点击 60，探索每次重抽、返回默认资源或探矿锁定各 2，凋灵自动战斗每回合 12。`collect` 会累计探索和点击费用。探矿器自动锁定也收费。原版手动按钮不受影响。

普通新档获 800 开局额度，先抵主世界 `log stone coal gravel flint` 的采集，以及 `forest river cave` 的探索和换池。额度跟随存档的 `nativeStarter` 字段，制成第一台熔炉后立即失效。已有进度且无额度字段的旧档、沙盒均不补发。额度不用于加速、装液、探矿器或战斗。

**全速推进**　先用 `speed` 查余额。**`speed on`（或 `加速 使用`）将立即尽可能用完时间之瓶，不为采集和战斗预留余额。** 每额外推进 1 游戏秒扣 1 瓶秒，不设固定 10 倍上限，也不接受数字倍率。请保持 GTOS+ 面板在前台。长任务可点「停止加速」或用 `speed off`，关窗、切到后台、切换存档或执行其他写入也会停止。已结算的生产进度和剩余瓶秒保留，重新载入不会自动继续加速。

加速时原版实时循环仍暂停。插件把原版倍率调回 1，连续调用游戏的 `Game.advanceTime`，每次最多请求 30 游戏秒，按实际完成的时间核对时钟与扣费。约每 32 毫秒让出主线程并校验、保存、刷新一次，吞吐量受机器数量、浏览器与存档开销影响。保留原版倍率校验和离线结算。开局额度不能用于加速。

**实时生产**　网页版不提供 `wait` 或 `clock tick`。`smelt smoothStone 1` 提交单格容量内的熔炉任务，`process 设备 配方ID 批数` 下单并补齐固体，请自行供电和供液。关窗后实时生产，或显式使用瓶秒推进。用 `jobs` 查询，`unload 设备` 取出固体成品。`cancel` 接受设备或加工任务 ID。

**0.13.12 无线设备**　`help config` 同时显示配对、模式和通用配置。先用 `find` 查编号，`power 发射器编号` 查看可选目标，`config d7 target=d8` 绑定同维度、可承受 512 V 的设备，`target=off` 解绑。`config d9 mode=mixed` 设为混合，也支持 `long`、`local`。以上编号仅作示例。设备的距离、损耗、充电和蓝图配对均由当前游戏处理。沙盒可试 `/build hvMicrowaveTransmitter` 和 `/build wirelessChargerHV`，普通档保留原版材料要求。用 `recipe transmissionComponentHV` 查激光雕刻配方。

## 权限与共存

脚本使用 `@grant none` 和 `@sandbox raw`，直接读取页面已有的游戏对象，不上传存档或历史。它只绑定原版 GTOS 表单，不改写页面的 `runGTOS`。同页 AI 助手可通过 `window.__GTIDLE_GTOS_PLUS__.runGTOS` 调用命令，写入仍需要助手审批。使用写入命令前请先备份。

## 构建与验证

运行 `npm ci` 安装依赖，`npm run build:all` 生成三个发布脚本，`npm test` 验证源码和打包结果。只构建 GTOS+ 可用 `npm run build:gtos`，产物为 `dist/gtos-plus.user.js`。

- **独立回归**：`npm test -- tests/gtos-plus.test.ts tests/gtos-release.test.js`。后者在 Node VM 中以模拟宿主加载打包脚本，测试重复注入、表单提交和扣费，不需浏览器或真实存档。
- **可选浏览器测试**：`npm run verify:gtos` 需要同级仓库 `gtidle-multiplayer/public/` 的页面、游戏脚本和资源，以及本地 Chromium（可设置 `CHROME_PATH`）。可传入 `-- <游戏脚本路径> <静态资源目录>` 指定受支持的 0.13.11 或 0.13.12 版本。使用临时浏览器配置，覆盖单装、两种加载顺序、桌面和触控；如有 `gtos-cli/acceptance/route18` 测试夹具，还会验证普通档后期流程。
- **可选联机素材同步**：`npm run sync:userscripts` 将剥离油猴头的产物写到同级仓库的 `gtidle-multiplayer/public/gtidle-3d.js` 和 `gtos-plus.js`，会覆盖这两个文件。仅在需要更新该仓库时执行，构建和验证均不依赖此步骤。
