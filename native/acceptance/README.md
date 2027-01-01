# GTOS 普通路线验收记录

[普通路线](../examples/normal/route.txt)是现行基线。各组记录按起点和计时方法分开保存。

| 目录 | 用途 | 可复核内容 |
| --- | --- | --- |
| [preflight](preflight/) | 从新档复核前缀，再用开发时钟预演后续生产 | [前 50 段](preflight/prefix-report.json)、[后 394 段](preflight/preflight-report.json)、[阶段账](preflight/normal-stages.json) |
| [normal-timing](normal-timing/) | 从普通路线预热副本运行发布程序 | [两个 600 秒值守窗口](normal-timing/shift-report.json)、[发射和飞行计时](normal-timing/timing.json) |
| [release](release/) | 发布版从全新普通档按真实时间推进 | [实际完成段落与费用](release-report.json) |

单机功能回归还会使用[独立夹具](../tests/fixtures/gtos/README.md)和合成临时档。测试夹具不作为路线接续点。

> 下文的旧版本记录保留原始命令、计量口径和日期。当前 Rust 入口与[迁移说明](../../docs/player-t2.md)一致。可执行的普通路线已改用 `@after`、`disable`、`enable`。旧记录里的 `run` 指历史等待段。开发预检才会把这些段转为开发时钟的 `wait`。请仅在新建的临时目录中运行续跑脚本，勿覆盖历史证据。

开发预检可用 `node native/acceptance/check-ordinary.mjs 新临时目录 04-circuit` 验证指定前缀，报告以 `through` 标注截止段。省略截止段时仍检查全部。历史记录按原有零库存、自动锅炉末段计数和时间精度换算，钢铁阶段的天气使用逐 tick 抽取的新固定种子基准。

## 统一时钟回归基准（0.13.12）

普通路线使用固定种子 18，从 `03-workshop-refill` 的合成副本执行 394 段。操作费合计 89,294 瓶秒，新增 2,103,420 游戏秒。计入此前的 50 个历史断点，阶段审计共覆盖 444 段、12,083 条命令（8,418 次操作、3,665 次查询），计 25,639 次点击和 101,872 瓶秒费用。着陆时累计 2,109,804 游戏秒，飞行 1,211 tick，高度 1,200.5，余油 597。原版读回非可选 51/51、主线 34/34、全节点 53/64。旧版留档的运行时长、自动锅炉计数和库存分布只用作历史对照。

- 每个 50 ms 时间步内固定抽样顺序。重新校准了矿箱来源、锅炉燃料、流体余量和供气顺序，矿箱扩容前移后按新拓扑检查管线。两个 600 秒值守窗口继续各要求 LV 75 轮、MV 150 轮，供 30 份铁矿并交付 60 份铁。
- `check-ordinary.mjs` 使用开发版显式时间及每段的固定操作种子，并检查脚本实际费用、库存及发布版只读重载。请使用全新的输出目录，再按[验收命令](../README.md)运行供给、航天和班次审计。仓库中的历史节选缺少部分中间档，无法代替本次生成的完整目录。
- 发布版恢复已有随机流。重启并传入相同的 `--seed` 不会重置随机状态。玩家在实际世界里等待、采矿、探索的结果可能不同。自动路线的费用、设备编号与箱位适用于对应的开发预演。遇到差异应检查订单、供料和瓶秒。真实墙钟验收仍需按实际动作费核账，禁止把开发回放作为发布用时。

## 普通路线的历史测量（0.13.11）

下列原始测量保留当时的计量口径。所有进度分母沿用 GTIdle 0.13.11 原版核心。官方进度是非可选 51 项，主线是其中 34 项，全节点含可选共 64 项。项目将经营过程分为 11 段，验收门槛见[设计](../../docs/gtos-normal-clear-design.md)。这里尚无发布版通关档。

### 分段预演结果

[普通档路线](../examples/normal/)已在开发时钟下跑到[月球](preflight/11-moon.json)。原版 0.13.11 读回非可选 **51/51**，其中主线 **34/34**，全部节点 **53/64**，`moonLanded=true`。这份档案不能证明从空档开始的发布版用时。[发布版新档](release-report.json)独立按真实时钟积累。

- [起点复核](preflight/prefix-report.json)由开发程序从 `--new` 启动。逐段模拟发布新档前 50 段的离线入账，到 `03-workshop-refill`。50 次比对仅忽略 `last` 和 `timeBottle.seenAt`，余额与累计收入一致。
- [后续预演](preflight/preflight-report.json)从同一发布断点副本继续，394 次关进程重载。按每段准确动作费模拟离线收入，余额不增长。每段都用原版独立检查并用发布 EXE 只读重载。13 份重合的真实端点按下文口径比较。
- [阶段账](preflight/normal-stages.json)拼接出 444 段，含重启时分两次提交的 `02-masonry`。12,048 条执行行中，8,383 条为操作，3,665 条为查询。操作包括 `run` 和设置，按命令行数计。实际点击 25,636 次。费用为 101,789 瓶秒，未开启加速。累计 2,024,884 游戏秒，按每天 86,400 秒折合约 23.44 天。执行同样的发布路线还需等待真实离线收入。
- [终端原文与节选](preflight/terminal/README.md)分五组保存，均来自隔离的发布 EXE 读取预演存档。每条记录保留源文件名。只读加载前后原文件字节一致。

| 阶段与出口 | 官方 | 主线 | 游戏秒 | 操作 | 查询 | 扣瓶秒 | 设备 / 种类 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| [S01 01-workshop](release/01-workshop.json) | 6/51 | 5/34 | 110 | 87 | 6 | 1,930 | 5 / 5 |
| [S02 02-repair-stock](release/02-repair-stock.json) | 11/51 | 9/34 | 2,316 | 254 | 59 | 6,948 | 6 / 6 |
| [S03 03-grinding](release/03-grinding.json) | 16/51 | 13/34 | 6,338 | 272 | 83 | 5,775 | 12 / 12 |
| [S04 04-circuit](preflight/04-circuit.json) | 20/51 | 15/34 | 21,240 | 348 | 64 | 9,794 | 14 / 14 |
| [S05 05-lv-line](preflight/05-lv-line.json) | 22/51 | 17/34 | 144,354 | 676 | 221 | 25,104 | 21 / 20 |
| [S06 06-mv-entry](preflight/06-mv-entry.json) | 28/51 | 20/34 | 241,735 | 971 | 360 | 13,448 | 37 / 31 |
| [S07 07-wafer](preflight/07-wafer.json) | 31/51 | 22/34 | 167,325 | 728 | 303 | 5,166 | 53 / 47 |
| [S08 08-advanced](preflight/08-advanced.json) | 37/51 | 25/34 | 203,905 | 897 | 430 | 4,032 | 62 / 55 |
| [S09 09-flight-sensors](preflight/09-flight-sensors.json) | 42/51 | 28/34 | 318,975 | 1,428 | 630 | 13,601 | 72 / 63 |
| [S10 10-lunar-plates](preflight/10-lunar-plates.json) | 43/51 | 29/34 | 614,100 | 1,619 | 940 | 10,289 | 86 / 72 |
| [S11 11-moon](preflight/11-moon.json) | 51/51 | 34/34 | 304,486 | 1,103 | 569 | 5,702 | 87 / 73 |

### 供料与无人值守

| 分组 | 常用矿 | 锅炉水 | 原油 | 重复固体 |
| --- | ---: | ---: | ---: | ---: |
| [S05–06](preflight/normal-early.json) | 88.08% | 98.31% | 100% | 38.31% |
| [S07–08](preflight/normal-supply.json) | 99.05% | 98.37% | 100% | 69.20% |
| [S09–11](preflight/normal-supply.json) | 96.10% | 99.66% | 100% | 80.12% |

以上为已验脚本的保守下限。S09–11 的煤与铁铜锡矿下限分别为 95.42% 和 100%。凋灵骷髅狩猎副产的 1,265 煤全部留在未连线的 trophies 箱，计算下限仍扣掉整批。已检查[航天账](preflight/normal-space.json)三批合计 37 块重型板、两个发动机和一整批 10,000 mB 燃料的管送、消耗与结余。九次凋灵战共 45 回合，另扣 540 瓶秒，已含在 S11 费用内。手动转运明细记录 `put`、`take`、`transfer`、`cell`、`pour`，含换模。密封容器搬运的液量另列。未对每次整包 `stash` 逐件还原，混合来源采用整类剔除的下界算法。

[预热](preflight/11-watch-ready.json) → [600 秒](preflight/11-watch.json) → [再 600 秒](preflight/11-watch-reload.json) 期间只计时和查询。[分钟复算](preflight/normal-watch.json)以每个半程的起点为准，独立重放 60、120 至 600 秒并对比真实保存的两个预演端点。LV、MV 各完成 150、300 次采矿，合计 450/450，矿仓送 60 份铁矿，粉碎、锻锤、电炉联线收 120 锭。蒸馏 400 批，耗油 40,000 mB，两罐合计净增重油 12,000 mB。四座值班锅炉实耗水 8,798 mB，输入 8,797 mB，另扣缓存 1 mB。备用小锅炉无净消耗。主线和副产品均保留一批以上容量。

终点设备 87 台、73 种、LV/MV/HV 三张电网。94 个已部署箱罐，626 条物品边、65 条流体边、97 条电线，仓储与布线超出建议规模。保留了大量矿机溢出仓和备用燃料支线。按最后一次改线后的同一窗口实测，27 条物品边、16 条流体边有正增量。这个结果只覆盖 1,200 秒窗口，未证明无限期无人值守。

### 从开发断点导入发布程序的墙钟复测

[计时报告](normal-timing/timing.json)从 [11-watch-ready](normal-timing/11-watch-ready.json) 的原样副本开始，只在独立目录中运行发布 EXE，PATH 为空。启动时使用 Windows 写回重试补丁前的 3,607,552 字节程序。这份开发输入含模拟离线收入，时间戳晚于执行时的墙钟。导入阶段没有使用瓶秒，耗时从外部单调时钟独立测量。所有变更均来自 [normal](../examples/normal/) 同名脚本。每段退出后只读重载。除 `last` 和 `timeBottle` 外所有字段与相应开发端点逐一相等。后续带重试补丁的 EXE 也只读验证了终点。

- [第一段](normal-timing/11-watch.json)实耗 600.512 秒，[第二段](normal-timing/11-watch-reload.json)实耗 600.439 秒。[独立复算](normal-timing/shift-report.json)的 20 个分钟样本来自开发时钟，两个端点来自发布程序。两段各 225 次采矿、60 锭铁、6,000 mB 重油，两条产线的交接均由管道完成。
- [发射准备](normal-timing/11-ready-to-launch.json)用时 0.225 秒，实际安装 9 块平台和 1 枚火箭。专罐余 9,000 mB。[倒计时](normal-timing/11-countdown.json)后还剩 220 tick，[升空](normal-timing/11-ascent.json)到 1,189.5 仍未着陆。再运行 1 秒，[落月](normal-timing/11-moon.json)时为 1,211 tick、高度 1,200.5、余油 597 mB。六个进程合计 1,283.139 墙钟秒。此结论限于导入后的 1,281 游戏秒。

### 当前复核命令

`check-flight.mjs` 复制[已备妥的发射台](preflight/11-ready-to-launch.json)，在发布版上检查倒计时、升空、着陆和只读重载。`run-shift.mjs` 默认从[值守起点](preflight/11-watch-ready.json)启动，兼容 `--normal`。它在独立副本上用开发时钟计算每步预期结果，保留发布运行的连续随机流，并将开发模拟排除在墙钟计时之外。下面的命令需要先构建两种二进制。

[Windows 测试明细](normal-tests.json)记录三个 Cargo 命令及逐项通过的用例。该次历史测量中，普通 player 与 release 各 75 项，开发时钟配置 91 项。包括从已备妥的普通档重复加注拒绝、重载后用真实 1 秒飞到月球、开发时钟双矿和分馏实物流量对照。上述测试均使用临时副本。

从仓库根目录运行。预演与审计输出路径都需使用新目录或新文件。前三个命令分别核对起点、后续预演、阶段明细。实际发布新档独立使用下方接续工具。

~~~text
node native/acceptance/check-normal-prefix.mjs native/target/verify-prefix
node native/acceptance/check-ordinary.mjs native/target/verify-route
node native/acceptance/audit-normal-stages.mjs native/target/verify-route native/target/verify-stages.json
node native/acceptance/audit-ordinary.mjs native/target/verify-route native/target/verify-early.json
node native/acceptance/audit-midgame.mjs native/target/verify-route native/target/verify-supply.json --through=11-moon
node native/acceptance/audit-normal-space.mjs native/target/verify-route native/target/verify-space.json
node native/acceptance/check-normal-shift.mjs native/target/verify-route native/target/verify-watch --preview
node native/acceptance/terminal-evidence.mjs native/target/verify-route native/target/verify-text
node native/acceptance/check-flight.mjs native/target/flight-test
node native/acceptance/run-shift.mjs native/target/imported-test
node native/acceptance/check-normal-shift.mjs native/target/imported-test native/target/imported-audit
~~~

## 发布版普通新档实测

[release](release/) 只存真实时钟的普通档，每步保留同名 JSON 和 stdout。按以下顺序用 [normal](../examples/normal/) 的同名脚本，新文件仅第一步传 `--new`。各次独立启动，种子 18，离线收入取决于实际间隔。余额不足时需要关闭会话，等实际离线收入后再继续。失败时根据日志从未完成行恢复，重复整段会再次执行已成功的操作。

| 脚本 | 累计游戏秒 | 累计点击 | 累计离线秒 | 余瓶秒 | 官方 / 主线 | 实物 |
| --- | ---: | ---: | ---: | ---: | --- | --- |
| [01-furnace](release/01-furnace.json) | 10 | 104 | 0 | 0 | 2/51 · 2/34 | 工作台、熔炉、平滑石 |
| [01-paper](release/01-paper.json) | 60 | 176 | 770 | 257 | 4/51 · 3/34 | 陶桶、纸 |
| [01-workshop](release/01-workshop.json) | 110 | 578 | 2,003 | 73 | 6/51 · 5/34 | 模具桌、部件加工台、工具装配台、镐与锤 |
| [02-copper](release/02-copper.json) | 190 | 697 | 3,166 | 769 | 6/51 · 5/34 | 大箱、木制砖模、8 锭铜 |
| [02-mortar](release/02-mortar.json) | 340 | 924 | 3,710 | 823 | 6/51 · 5/34 | 3 个研钵、80 份黏土粉 |
| [02-grout](release/02-grout.json) | 660 | 1,063 | 3,926 | 354 | 6/51 · 5/34 | 32 砖 |
| [02-masonry 入炉](release/02-masonry-queued.json) | 660 | 1,131 | 3,946 | 34 | 6/51 · 5/34 | 第 13 行已提交，重启时订单 j18 剩余 160 秒 |
| [02-masonry 续跑](release/02-masonry.json) | 820 | 1,131 | 5,845 | 1,933 | 6/51 · 5/34 | 从第 14 行继续，累计 48 砖 |
| [02-bricks](release/02-bricks.json) | 1,460 | 1,409 | 5,861 | 583 | 6/51 · 5/34 | 真实等待 640 秒后累计 112 砖 |
| [02-brick-stock](release/02-brick-stock.json) | 1,940 | 1,616 | 6,322 | 7 | 6/51 · 5/34 | 再等 480 秒后 160 砖入库 |
| [02-pottery](release/02-pottery.json) | 2,090 | 1,684 | 6,608 | 8 | 6/51 · 5/34 | 实等 150 秒烧制平滑石，制作 3 个研钵 |
| [02-buckets](release/02-buckets.json) | 2,250 | 1,844 | 6,908 | 100 | 6/51 · 5/34 | 实等 160 秒，新增 16 个陶桶 |
| [02-lava](release/02-lava.json) | 2,250 | 1,846 | 7,161 | 111 | 6/51 · 5/34 | 采集 2 桶岩浆，耗费 242 瓶秒（含探索），制得 4 个焦黑砖块 |
| [02-casings](release/02-casings.json) | 2,250 | 1,850 | 7,360 | 70 | 6/51 · 5/34 | 4 桶岩浆，累计 12 个焦黑砖块 |
| [02-casing-stock](release/02-casing-stock.json) | 2,250 | 1,856 | 7,682 | 32 | 6/51 · 5/34 | 6 桶岩浆，累计 24 个焦黑砖块 |
| [02-controller](release/02-controller.json) | 2,250 | 1,866 | 7,875 | 159 | 7/51 · 5/34 | 控制器、排液孔、储罐、浇铸台及两枚黏土镐头模具 |
| [02-tank](release/02-tank.json) | 2,250 | 1,867 | 7,913 | 15 | 7/51 · 5/34 | 消耗 182 瓶秒，含沙漠重新探索，剩 13 块焦黑砖块 |
| [02-smeltery](release/02-smeltery.json) | 2,250 | 1,870 | 8,089 | 11 | 8/51 · 6/34 | 匠魂冶炼炉已建成并安装龙头和浇铸台 |
| [02-copper-pick](release/02-copper-pick.json) | 2,258 | 1,871 | 8,141 | 3 | 8/51 · 6/34 | 实时加热和浇铸各 4 秒，制成铜镐 |
| [02-iron](release/02-iron.json) | 2,278 | 1,879 | 8,254 | 20 | 9/51 · 7/34 | 铜镐采 2 份铁矿，实等 20 秒冶炼 |
| [02-iron-pick](release/02-iron-pick.json) | 2,286 | 1,879 | 8,254 | 20 | 9/51 · 7/34 | 第二次浇铸用余下岩浆，铁镐耐久 320 |
| [02-hammer](release/02-hammer.json) | 2,336 | 1,890 | 8,364 | 16 | 9/51 · 7/34 | 铁镐采矿，实等 50 秒烧制 5 锭，与现有 1 锭做锻造锤 |
| [02-file](release/02-file.json) | 2,376 | 1,899 | 8,461 | 7 | 9/51 · 7/34 | 烧制 4 锭并打成 2 块铁板，制成锉刀 |
| [02-tin](release/02-tin.json) | 2,376 | 1,902 | 8,515 | 27 | 10/51 · 8/34 | 铁镐采到锡矿，原版完成 iron-pick |
| [02-probe-rods](release/02-probe-rods.json) | 2,406 | 1,910 | 8,595 | 5 | 10/51 · 8/34 | 铁镐采矿、制 3 根铁杆，实等 30 秒 |
| [02-probe-gold](release/02-probe-gold.json) | 2,416 | 1,913 | 8,630 | 2 | 10/51 · 8/34 | 采金、实等 10 秒熔炼、锉杆、锻环 |
| [02-probe](release/02-probe.json) | 2,416 | 1,922 | 8,786 | 2 | 10/51 · 8/34 | 含换池扣 156 瓶秒，制成两根磁化铁杆和探矿器 |
| [02-diamond](release/02-diamond.json) | 2,416 | 1,926 | 8,828 | 2 | 11/51 · 9/34 | 定向探矿 2 瓶秒，4 击扣 40 瓶秒，采得两颗钻石 |
| [02-repair-stock](release/02-repair-stock.json) | 2,426 | 1,929 | 8,880 | 2 | 11/51 · 9/34 | 再冶炼 1 锭铁入仓备用，铁镐剩余耐久 270 |
| [03-tin](release/03-tin.json) | 2,476 | 1,942 | 9,061 | 49 | 11/51 · 9/34 | 熔炼 5 锭锡 |
| [03-copper](release/03-copper.json) | 2,706 | 1,953 | 9,135 | 1 | 11/51 · 9/34 | 炉炼铜与青铜，取得 15 锭青铜 |
| [03-bronze-pick](release/03-bronze-pick.json) | 2,714 | 1,955 | 9,166 | 30 | 11/51 · 9/34 | 匠魂炉铸青铜镐，制成扳手 |
| [03-tin-batch](release/03-tin-batch.json) | 2,794 | 1,981 | 9,402 | 2 | 11/51 · 9/34 | 再熔炼 8 锭锡 |
| [03-copper-batch](release/03-copper-batch.json) | 3,034 | 2,005 | 9,646 | 2 | 11/51 · 9/34 | 再熔炼 24 锭铜 |
| [03-bronze](release/03-bronze.json) | 3,324 | 2,019 | 9,709 | 2 | 12/51 · 10/34 | 制成 1 个青铜机壳和 6 根流体管，原版确认 bronze |
| [03-iron](release/03-iron.json) | 3,464 | 2,040 | 9,923 | 2 | 12/51 · 10/34 | 7 块铁板 |
| [03-rod](release/03-rod.json) | 3,474 | 2,041 | 9,935 | 2 | 13/51 · 10/34 | 铜杆 |
| [03-masonry](release/03-masonry.json) | 3,554 | 2,078 | 10,032 | 2 | 13/51 · 10/34 | 铁炉和 2 个砖块 |
| [03-firebox-metal](release/03-firebox-metal.json) | 3,694 | 2,088 | 10,135 | 1 | 14/51 · 11/34 | 部署锅炉 |
| [03-water-iron](release/03-water-iron.json) | 3,854 | 2,110 | 10,359 | 1 | 14/51 · 11/34 | 集水器所需的 16 根铁杆 |
| [03-collector](release/03-collector.json) | 3,884 | 2,194 | 10,482 | 2 | 14/51 · 11/34 | 集水器首 30 秒送入 600 mB 水 |
| [03-workshop-tin](release/03-workshop-tin.json) | 3,964 | 2,218 | 10,726 | 2 | 14/51 · 11/34 | 8 锭锡 |
| [03-workshop-copper](release/03-workshop-copper.json) | 4,204 | 2,242 | 10,969 | 1 | 14/51 · 11/34 | 24 锭铜 |
| [03-workshop-bronze](release/03-workshop-bronze.json) | 4,494 | 2,265 | 11,040 | 2 | 14/51 · 11/34 | 11 块青铜板供机壳和管材 |
| [03-workshop-smelter](release/03-workshop-smelter.json) | 4,734 | 2,343 | 11,230 | 2 | 14/51 · 11/34 | 蒸汽合金炉接通，点火前水箱 16,000 mB |
| [03-workshop-feed](release/03-workshop-feed.json) | 4,854 | 2,355 | 11,352 | 2 | 14/51 · 11/34 | 首批合金铜料 12 锭 |
| [03-workshop-alloy](release/03-workshop-alloy.json) | 5,274 | 2,388 | 11,686 | 2 | 14/51 · 11/34 | 首烧 420 秒，12 锭红合金，集水器实际补入 303 mB |
| [03-workshop-stock](release/03-workshop-stock.json) | 5,354 | 2,412 | 11,930 | 2 | 14/51 · 11/34 | 再熔 8 锭锡，集水器补入 60 mB |
| [03-workshop-casting](release/03-workshop-casting.json) | 6,294 | 2,436 | 12,173 | 1 | 14/51 · 11/34 | 铜 24 锭转青铜 32 锭，8 批实耗 102,400 mB 蒸汽 |
| [03-workshop-refill](release/03-workshop-refill.json) | 6,384 | 2,476 | 12,580 | 2 | 14/51 · 11/34 | 9 锭锡与 2 个青铜机壳，集水器补入 68 mB |
| [03-workshop-pipes](release/03-workshop-pipes.json) | 7,514 | 2,503 | 12,854 | 2 | 14/51 · 11/34 | 9 批青铜实耗蒸汽 115,200 mB，18 根流体管 |
| [03-workshop-tools](release/03-workshop-tools.json) | 7,834 | 2,567 | 13,497 | 1 | 14/51 · 11/34 | 32 锭铁、2 块铁板与锯，锅炉自动补水 75 mB |
| [03-workshop-gears](release/03-workshop-gears.json) | 8,154 | 2,676 | 14,188 | 1 | 14/51 · 11/34 | 制成 10 个铁制小齿轮、螺丝刀、剪线钳与 5 块红合金板 |
| [03-workshop-machines](release/03-workshop-machines.json) | 8,164 | 2,688 | 14,294 | 1 | 15/51 · 12/34 | 压缩机、提取机、磨粉机部署并接通 3 条蒸汽管 |
| [03-grinding](release/03-grinding.json) | 8,764 | 2,724 | 14,654 | 1 | 16/51 · 13/34 | 蒸汽磨粉 36 石粉，锅炉自动补水 450 mB，实耗蒸汽 56,448 mB |
| [04-brass-metal](release/04-brass-metal.json) | 8,884 | 2,748 | 14,900 | 1 | 16/51 · 13/34 | 收费 24 次采集，普通熔炉产 3 锌和 9 铜 |
| [04-brass](release/04-brass.json) | 9,244 | 2,748 | 14,901 | 2 | 16/51 · 13/34 | 黄铜 12 锭制成首对物品管，集水补入 240 mB，锅炉产汽 38,400 mB |
| [04-cistern-metal](release/04-cistern-metal.json) | 9,644 | 2,828 | 15,706 | 1 | 16/51 · 13/34 | 熔炼 40 铁，部署炼药锅并备好三罐所需环件和螺丝 |
| [04-cistern-glass](release/04-cistern-glass.json) | 9,724 | 2,855 | 15,890 | 1 | 16/51 · 13/34 | 三只 16,000 mB 储水罐接入集水器，普通熔炉和锅炉实跑 80 秒 |
| [04-calcite](release/04-calcite.json) | 11,184 | 2,915 | 16,500 | 1 | 16/51 · 13/34 | 方解石 36 件经 e102 进入研磨机，e103 送出 72 件，锅炉自动补水 720 mB |
| [04-gypsum](release/04-gypsum.json) | 12,644 | 2,987 | 17,230 | 1 | 16/51 · 13/34 | 蒸汽研磨 36 份石膏，得到 72 份石膏粉和 72 份方解石粉，锅炉实耗水 720 mB |
| [04-clay](release/04-clay.json) | 13,284 | 3,433 | 18,430 | 1 | 16/51 · 13/34 | 黏土与砖并行开工，64 块砖制成 16 砖块，锅炉耗水 289 mB |
| [04-bricks](release/04-bricks.json) | 17,084 | 3,433 | 18,431 | 2 | 16/51 · 13/34 | 420 块新砖与 3 个存量砖块配合产出 108 份砖粉，集水 216 mB，供汽 34,560 mB |
| [04-compression](release/04-compression.json) | 18,984 | 3,617 | 20,290 | 1 | 16/51 · 13/34 | 压缩机收到 216 件，190 件已回仓，余料跨进程继续。同期熔炼 48 铁，耗水 1,425 mB |
| [04-firebrick](release/04-firebrick.json) | 21,484 | 3,929 | 21,422 | 1 | 16/51 · 13/34 | 压缩线进出均为 216 件，耐火砖实收 216 块，库存 73 铁锭。锅炉水耗 403 mB |
| [04-steel](release/04-steel.json) | 27,245 | 3,929 | 21,423 | 2 | 17/51 · 14/34 | 砖高炉生产首批 16 钢，计时期间零点击。三只水罐补回 36,000 mB |

`run` 等待实际时间后结算。上线间隔与游戏时间不能相加当作纯游戏时长。未运行开发时钟或沙盒命令。每份存档均可单独复制后用发布版 `gtos 文件 --read-only -c status` 复查。

Rust 回归用例 `ordinary_release_chain_reloads_without_spending_time_twice` 按发布报告中的文件名逐个复制快照。每次启动进程时清空 PATH，检查存档模式、未完订单、瓶速、扣费单调性及只读前后原字节一致。该段没有使用加速，故对相邻快照还检查游戏推进加新增离线收入不超过两次落盘的时间差。该检查可以发现重复计时，无法单独证明历史墙钟来源。另有[发布档核验报告](release-report.json)。从仓库根目录运行 `node native/acceptance/check-release.mjs`，开发期借原版核心逐份导入，核对 51、34、64 三组进度及着陆位，再启动空 PATH 的发布 EXE 只读核查。脚本行统计含查询，重启时按实际已完成行切分。29 份快照共 406 条命令，累计 2,426 游戏秒与 8,878 瓶秒费用。铁镐与深层钻石均已获原版确认。第 29 份快照有 6 台设备、1 个大箱、铁镐、锻造锤、锉刀、探矿器、1 份锡矿和 2 颗钻石，箱里留 1 锭铁和 7 锭铜。至第 35 份，原版确认青铜，累计 477 条命令、3,324 游戏秒、9,709 离线秒，费用 9,707 秒。发布档使用普通路线同名脚本，预演存档不能用来接续发布新档。

在独立临时目录中仅放发布 EXE，清空 PATH 后成功启动普通档和查询。测试拒绝 `wait 1`、`clock tick`、`give diamond 64` 与 `speed 10`，每次失败后文件内容不变。空瓶检查在建档会话内执行，避免重启进程时恰好获得整秒离线收入。一次跨进程检查确实得到 1 秒离线收入，`speed on` 消耗 1 秒并推进 1 秒，余量归零。

### 实时接续与开发预检

从仓库根目录执行以下命令。清单第一行有效内容是已有真实断点，其余是脚本名、预计手动瓶费和实等游戏秒。以 [route.txt](../examples/normal/route.txt) 为计划，以 [release-report.json](release-report.json) 为实际完成记录。两者末行可以不同。

```text
cargo build --release --manifest-path native/Cargo.toml --features player --bin gtidle-test
cargo run --release --manifest-path native/Cargo.toml --features player --example accept-release -- --check
cargo run --release --manifest-path native/Cargo.toml --features player --example accept-release -- --run
```

Windows 正在运行接续工具时，Cargo 无法替换被占用的示例 EXE。此时可在独立构建目录执行完整测试，例如 `cargo test --release --manifest-path native/Cargo.toml --features player --target-dir native/target/feature-guard`，无需停止计时。更新单文件玩家程序可用 `cargo build --release --manifest-path native/Cargo.toml --features player --bin gtidle-test`。已经启动的玩家使用当前阶段工作目录中的独立副本。

[接续工具](../examples/accept-release.rs)是开发用独立 Rust 示例。检查模式验证清单和已有断点，不推进游戏。运行模式等待实际离线收入，再逐段启动隔离的单文件玩家程序。只在玩家退出成功、墙钟与扣费吻合、只读复载不改原字节后发布新快照。每段单独留工作目录。异常结束须先核对该段工作副本中已落盘的操作，工具遇到同名目录会停止。

`normal_route_queues_the_furnace_and_supplies_the_workshop_from_rc_water` 用临时副本将普通烧制映射成相同的熔炉排队请求，开发时钟替代实等。测试逐段核对费用和用时，对已有发布端点另比设备、容器、库存、天气与统计。[供料核验](workshop-audit.mjs)逐机检查锅炉付水余量、蒸汽输入与储量差。S04 预检中，仓库进出磨粉线各 265 和 422 件，压缩机进出耐火黏土各 216 件，3 只 16,000 mB 罐供应混凝土用水。手工把原料放入仓库仍按人工处理，流量只证明运输与加工发生。钢铁首批仍需手装铁煤。到首块电路的开发预检为 30,004 游戏秒，不能当作实跑时长。

### 普通脚本预检，使用开发时钟

[预检报告](preflight/preflight-report.json)用 [check-ordinary.mjs](check-ordinary.mjs) 在临时目录按清单运行，起点是发布 03-workshop-refill 的副本。每段按预计动作费模拟离线收入，按订单排队并用开发时钟代替实等。逐份用原版导入和发布程序只读复查。已有发布快照时，另比较除上线时间与瓶余额外的全部存档字段。预检文件不作为发布续跑输入。

- [首台矿机](preflight/05-mine-frame.json)由两台钢锅炉、LV 涡轮和锡缆供电。[首班](preflight/05-mine-shift.json) 600 秒完成 75 周期，81 件入箱。后续 [双炉](preflight/05-mine-dual.json) 4,800 秒完成 600 周期，累计待出料 15 件，[第二箱](preflight/05-mine-overflow.json) 6 秒全部收齐。库存与出料都按件核对，红石一次采出多件。
- [砖炉启动](preflight/05-steel-feed.json) 64 煤来自矿箱，16 铁来自早先仓储。跨段 [完成](preflight/05-steel-return.json) 16 钢及 7 灰。原料预付后未再扣料。[普通熔炉](preflight/05-foundry-stock.json)从矿仓取 320 矿和 40 煤，产 96 铁、64 锡、140 铜及 20 锌。副产物抽取和燃料结余分别跨存档保留。
- [LV 组装线](preflight/05-lv-line.json)交付 4 只 LV 机壳。到这里已用 174,358 游戏秒，21 台设备、22 条物品管。S05 净消耗的 3,564 份常用矿中，把期初存量、手采全部优先计入人工消耗，仍有 2,267 份必须来自机器，保守值 63.60%。没有将剩余矿仓库存计为投入。该算法仅适用于没有其他矿物来源或丢弃的区段。
- [扩容](preflight/06-ore-yard.json)至 6 只矿仓后，[白铜线](preflight/06-cupronickel.json)向组装供料。[首批线圈](preflight/06-coil-shop.json)在 209,128 游戏秒完成。e292 送 32 锡，e291 送 4,608 mB 熔锡，e293 送 128 份双线与 192 份硅酸铝棉，e294 送 16 块线圈入库。此时 S05 起常用矿机器投入下限为 3,262/4,559（71.55%）。后续整组核验见下表。
- [高炉](preflight/06-aluminium.json)有三台 LV 涡轮，东西锅炉补煤，南北锅炉显式选择矿仓钻石、各限 1 件待烧燃料。每口锅炉直接接集水器。电解的 20 份氧化铝直供高炉，48 份二氧化硅分流。两炉共 8 铝。[能源仓](preflight/06-power-hatches.json)使用自动采油，原油罐与蒸馏室各保留 16,000 mB，润滑油结余 2 mB。
- [化反](preflight/06-polymer.json)先产 7,776 mB 熔融橡胶，首批 36 条锡缆耗去 5,184 mB。后续[低压电路组装机](preflight/06-circuit-assembler.json)投产前做出三块优质电路，其中两块用于造机。[MV 入口](preflight/06-mv-entry.json)已余一枚，另有一只 MV 机壳和三只 MV 机械方块。官方 28/51、主线 20/34、全部 30/64。37 台设备，19 条流体边，110 条物品边。矿仓多、支线多，仍有空闲管和未完成的 92 钢订单。

- [单晶硅](preflight/07-crystal-pull.json)用 32 份电子级硅和晶种生产。[炼油](preflight/07-refinery.json)和[聚合](preflight/07-polymer.json)把同一罐 16,000 mB 原油分给 272 批含硫气和 200 批润滑油。5 只蒸汽单元由玩家装填，320 mB 尾气用通用单元回收。1,200 mB 润滑油送至切片机，4,000 mB 裂解气经蒸馏、聚合后向组装机送出 1,152 mB 塑料，生产两只过滤器。
- [筛选与切片](preflight/07-emerald.json)从矿箱送 32 绿宝石矿，64 次水洗和筛选后得到 1 枚精致宝石。此数量依赖本次随机序列。[晶圆](preflight/07-wafer.json)阶段终点为非可选 31/51、主线 22/34、全部 33/64。车制透镜留在刻蚀机，16 片晶圆用掉 2 片，24 枚 ULPIC 通过 e630 入库。同段矿机出矿、供水和抽油同时有增量。S07 共 39 段、1,031 条命令（含查询）、167,325 游戏秒、5,166 瓶秒。常用矿自动投入下限 4,792/4,878，煤 3,412/3,498，铁铜锡矿合计 1,380/1,380。分组验收仍需包括 S08。终点 53 台已部署设备，155 条物品管、19 条流体管、30 条电线。管道数含闲置连接，不能作为有效流量。

- [两只 MV 能源仓](preflight/08-hatches.json)消耗 4 枚 ULPIC 和 4,000 mB 润滑油，2 mB 留在机器。拆回两只 LV 能源仓后[接入中压](preflight/08-higher-voltage.json)，原版非可选 32/51、主线 23/34、全节点 34/64。[燃气供电](preflight/08-gas-shift.json)暂停五台锅炉，分开供电给采矿机与蒸馏、抽油支路。4,800 秒共 600 次 LV 采矿、118,000 mB 新原油、141,600 mB 含硫气。
- [双矿开班](preflight/08-dual-mine.json)为蒸馏室恢复蒸汽辅助电源。氢单元由电解水获得，脱硫天然气经 e728 供给 MV 燃气轮机。两段 [600 秒](preflight/08-mine-first.json)和[重载续跑](preflight/08-mine-second.json)只观察、计时。LV、MV 各完成 150、300 次采矿。e730 两段送 94、16 铁矿，e510 入仓 58、60 碎铁矿，余 50 矿在机内，另有 1 批在制。原油管送 32,800 mB，天然气管送 5,418 mB。这里的制氢、脱硫是有限订单。该检查只覆盖 S08，S09–11 值班仍需独立验证。

- [高温冶金](preflight/08-alloy-finish.json)向浸洗机直送 124 锭，仓库回送 4 锭，128 锭冷却后全部入库。32,000 mB 冷却液转为两个满罐的热冷却液。[16 块线圈](preflight/08-coil-stack.json)由 128 份双线、192 份云母绝缘箔、2,304 mB 熔融白铜组装。[拆炉](preflight/08-reclaim.json)与[重建](preflight/08-kanthal.json)保留控制器、能源仓和旧线圈回收记录。
- [不锈钢](preflight/08-stainless.json)首批入仓 16 锭。[两枚透镜](preflight/08-sapphire.json)用到矿箱的稀矿，另有 29 份红宝石矿通过收费采集补齐。组装机复用了 864 mB 暂存塑料，得到 [24 枚晶体管和 8 枚二极管](preflight/08-chip-room.json)。[刻蚀](preflight/08-logic-laser.json)后装配[两枚高级电路](preflight/08-advanced.json)，终点非可选 37/51、主线 25/34、全节点 39/64。已部署 62 台设备，252 条物品边、35 条流体边、52 条电线，2 张电网。物品边包含大量矿仓至锅炉的备用支线，超出设计建议数量。仍须精简闲置连接并按有实流的管线核算。

#### S09 普通经营预演

[09-flight-sensors](preflight/09-flight-sensors.json) 截止时累计 1,106,298 游戏秒，原版读回非可选 42/51、主线 28/34、全部 44/64。包含前段在内的 253 个检查点都通过原版重载和发布版只读核验。前 11 个重合的真实发布端点，除 last 和时间瓶状态外逐字段一致。下列新增记录全部使用开发合成时钟。

| 阶段内检查点 | 实际交付与限制 |
| --- | --- |
| [高压支路](preflight/09-high-voltage.json) | 2 台蒸馏设备分工，LV/MV/HV 三张电网。燃机入气 16,295 mB，储能 40,000 EU。后续高压化反和洁净装配用电后，e922 在主机终点累计流量达 31,779 mB |
| [塑料](preflight/09-plastic-loop.json) 与 [墙板](preflight/09-plascrete.json) | 45 次蒸汽灌装，36,000 mB 裂解气，10,800 mB 塑料走管，75 个塑料锭。69 个黑钢框架配 69 份塑料粉制成 69 块墙板 |
| [洁净室](preflight/09-cleanroom.json) | 8 个通风口和控制器均装入结构。终点洁净度 100%，维持 4 EU/t。轧板机共送 30 件，含 24 块高纯硅板和 6 块锡板 |
| [镍矿线起点](preflight/09-nickel-stock.json)、[中点](preflight/09-nickel-watch.json)、[末点](preflight/09-nickel-continuous.json) | 两次各 600 游戏秒，未手动补料。采矿 49、50 次，各洗出 7 份精矿。供电有竞争，不能用这两个端点证明全程稳定，后续补接电源 |
| [工作站](preflight/09-workstations.json) 与 [主机](preflight/09-mainframes.json) | 矿仓供 416 份镍矿，832 次洗矿，副产 176 份铂粉。消耗 162 份制 96 枚螺栓。6 台工作站中 2 台用于造 HV 电路组装机，4 台配 48 枚电容和 24 枚线圈产 2 台主机 |
| [传感器](preflight/09-flight-sensors.json) | 2 台主机、2 个 HV 传感器入库，72 台已部署设备，245 条物品边、44 条流体边、80 条电线。清退 146 条旧矿仓连接后备用边仍多，拓扑总数不能代表实流 |

S09 共 55 个脚本，2,058 条命令含查询，318,975 游戏秒，动作费 13,601 瓶秒。[供料明细](preflight/sensor-supply.json) 中 late.S09 的保守下限为常用矿 8,709/8,734，煤 6,829/6,854，金属矿 1,880/1,880，锅炉水 925,907/941,907，泵油 5,250,000/5,250,000，重复固体供料 17,513/24,588。水路包含糖电解副产水回用。记录了 62 条换模、填单元、倒液和取放等操作。S09–11 需整组结算，逐件先进先出追踪仍待补。复验使用包含全链快照的目录，运行 `node native/acceptance/audit-midgame.mjs native/target/sensors-proof native/target/new-supply.json --s09`，输出文件须为新路径。

#### S10 普通经营预演

截至 [10-imploder](preflight/10-imploder.json)，开发时钟全链 284 段通过原版检查及发布只读，前 12 个重合端点按上述口径一致。原版 42/51、主线 28/34、全部 44/64，尚缺航天冶金的实际产物。S10 前 31 段含查询 1,096 条命令，210,770 游戏秒，5,419 瓶秒动作费。

- [能源仓](preflight/10-power-hatches.json)批产五个 HV 仓，两个装入[高压坎塔尔炉](preflight/10-high-furnace.json)。低功率芯片阶段曾断燃料，恢复供电后续单。旧炉拆除前后分别存证。
- [洗矿复产](preflight/10-platinum-refill.json)新增集水器。第二路水先供锅炉，洗矿分流，448 件中间品送离心机，48 根铂螺栓入库。[洁净室](preflight/10-cold-controllers.json)达到 100%，生产三台工作站。四只实体箱子分两次装入组装机制造总线。
- [冷冻机](preflight/10-freezer.json)和爆聚压缩机分别配备独立舱件。高炉消耗 116,000 mB 氧气炼钢，[组装与浸洗](preflight/10-shell-line.json)得到 21 个钢壳和 3 块强化石。三座高压设施并存，余一个 HV 能源仓。78 台设备，347 条物品边、49 条流体边、84 条电线，含备用和已不供料连接。

S10 末段由[大型化反](preflight/10-large-reactor.json)和两级蒸馏供应成型耗材。三轮分别处理 192,000 mB 重燃油，产出合计 230,400 mB 甲苯，再成型 2,304 份凝胶和 576 件内爆耗材。支架、供电、冷冻、内爆与大型化反均保留到 S11。后续还要追加 160 件，不能把 576 当作全程耗量。

| 自动批次 | 基础板合计 | 三层板 | 不锈钢实耗 mB | 内爆耗材 | 重型板入仓 |
| --- | ---: | ---: | ---: | ---: | ---: |
| [首批](preflight/10-first-plates.json) | 108 | 36 | 864 | 168 | 12 |
| [第二批](preflight/10-second-plates.json) | 108 | 36 | 864 | 168 | 12 |
| [第三批](preflight/10-lunar-plates.json) | 117 | 39 | 936 | 182 | 13 |
| 合计 | 333 | 111 | 2,664 | 518 | 37 |

基础板按青铜、铝和钢均分。每件重型板在前道三次压制各用 2 件耗材，再用 8 件完成最终内爆。19 锭提供 2,736 mB 不锈钢，余 72 mB。各批累计 37 份微量不锈钢粉，另有压制副产物出仓记录。终点 43/51、主线 29/34、全节点 45/64。S10 用时 614,100 游戏秒，2,559 条命令含查询，手动动作消耗 10,289 瓶秒。[来源审计](preflight/lunar-supply.json)给出常用矿 14,737/14,763、锅炉水 2,583,825/2,599,825、泵油 9,601,100/9,601,100、重复固体 23,589/29,759 的自动供给下限。

#### S11 航电、总装与燃料的核算

新增检查使用 `native/examples/normal` 的脚本。发射台需 9 块平台。两台发动机中一台用于着陆舱，一台留给整箭。重型板余额按 37 → 21（尾鳍）→ 13（两台发动机）→ 12（控制电脑）→ 8（整流罩）→ 0（总装）核对，逐份读取箱子、背包和机内缓存。飞控在工作台建造前加工，先解除洁净室绑定、回收组装机，再把该机、两台主机、三套机械臂、一台显示器、两块墙板投入 NASA 工作台。

飞行用燃料单独保管。先在大型化反内合成并保留 2,000 mB 添加剂，留用含硫重燃油来自泵和蒸馏室。脱硫得到 8,000 mB 重燃油，分流 4,000 mB 到罐装机。另一支线给化反提供 24,000 mB 轻燃油，其中 20,000 mB 与余下的重燃油合成 24,000 mB 柴油。最终订单用 10,000 mB 柴油和 200 mB 添加剂，出料直接送入专罐。备用氮气和旧裂解尾气用容器回收。检查器会拒绝在此过程中用容器把燃料原料倒入反应釜。

#### S07–08 预检供料下限

在含 198 个阶段快照的预检目录上执行 `node native/acceptance/audit-midgame.mjs native/target/advanced-proof native/target/midgame.json`，输出路径需未被占用。程序会对同一批文件重新运行 S05–06 审计。[分组明细](preflight/midgame-supply.json)包含每种原料、设备、燃料管输入和人工操作列表。独立重载结果仍保存在[预检报告](preflight/preflight-report.json)。这些数字全都使用开发时钟。

| 阶段 | 命令含查询 | 游戏秒 | 瓶秒 | 常用矿 | 锅炉水 | 原油 | 重复固体 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| S07 | 1,031 | 167,325 | 5,166 | 98.23% | 97.21% | 100% | 58.38% |
| S08 | 1,327 | 203,905 | 4,032 | 99.38% | 96.09% | 100% | 71.19% |
| S07–08 | 2,358 | 371,230 | 9,198 | 99.05% | 98.37% | 100% | 69.20% |

合并窗口煤下限 6,553/6,639，铁铜锡矿 2,436/2,436。锅炉水扣除 S04 期末全部 16,000 mB 不确定量后为 967,663/983,663。泵是原油的唯一来源，实耗 2,797,354 mB。表内合并值从同一组期初、期末重新核算，未对单阶段百分比取平均。

固体分子只纳入同工艺完成至少三批的机器订单。按工艺的每种原料每批一份计。任何手采、手制、手动转运过的原料整组排除，其他期初来源不明库存按最小批量折算扣除，另计 4,782 件经矿仓送入锅炉的已烧燃料下限。分母连同在制、小单、全部新增及期初燃料、浇铸供料与装熔岩次数共 22,597 份。自动下限 15,639 份。以整组排除混合来源代替精确先进先出时会少计。机器明细中的 clean 是排除手动来源后、扣除不明期初量前的份数。手工转运表按命令记录，未逐条还原桶内 mB。该结果仅适用于已检查的普通脚本。

#### S05–06 预检供料下限

在完整预检目录运行 `node native/acceptance/audit-ordinary.mjs native/target/mv-proof native/target/supply-check.json`，需使用未占用的输出文件名。只归档关键快照，核算使用整段 112 份快照中的 S04 终点至 S06 终点和对应脚本。[审计结果](preflight/supply-report.json)仅适用于这条预检链。发布实跑到同一终点后需另对 `native/acceptance/release` 运行。

| 项目 | 计入自动的下限 | 分母或分母上限 | 保守比例 | 设计要求 |
| --- | ---: | ---: | ---: | ---: |
| 常用矿首次投入 | 9,592 | 10,889 | 88.08% | 30% |
| 锅炉耗水 mB | 935,357 | 951,357 | 98.31% | 90% |
| 已蒸馏原油 mB | 8,004 | 8,004 | 100% | 记录 |
| 重复固体进料份数 | 7,759 | 20,251 | 38.31% | 25% |

核算对来源不明的库存作最不利归因。锅炉扣掉期初全部 16,000 mB 水，油按泵、储罐、蒸馏室存量逐段扣除。固体分母把未完工、少于三批的请求以及可燃物历史供应上限也计入，可能重复计煤。分子只取可确认的三类交付。普通熔炉按订单消耗矿机的 1,344 铁矿、392 锡矿及 1,456 铜矿。提取机向合金炉直接送 738 份粗橡胶，按每批 3 件折 246 份。锅炉经管补燃料，扣除待烧库存和每炉 1 件在烧上限后计 4,321 件。手工入箱再转交混合来源不取正向贡献。这一保守证明不提供逐件 FIFO 精确比例。

S05 计 897 条命令、144,354 游戏秒、25,104 瓶秒，S06 计 1,331 条命令、241,735 游戏秒、13,448 瓶秒。含查询，不计注释和空行。S05–06 的游戏时间和动作费用均为合成时钟预检值。
