# GTIdle 插件：3D 工厂视图、合成中心、AI 助手与 GTOS+

先安装 Tampermonkey，再按需点击下表中的插件名。四个脚本可单独使用，也可同时安装。安装后刷新[放置格雷 GTIdle](https://www.bilibili.com/toy/GTIdle/) 游戏页。

| 点击安装 | 入口和用途 | 单独构建 |
| --- | --- | --- |
| [3D 工厂视图 0.22.1](https://raw.githubusercontent.com/liooil/gtidle-3d/master/dist/gtidle-3d.user.js) | `F9` 打开等距工厂，布线、编辑、查看机器全家福 | `npm run build:3d` |
| [合成中心 1.14.0](https://raw.githubusercontent.com/liooil/gtidle-3d/master/dist/gtidle-craft.user.js) | `Shift+C` 查配方、管理合成清单。清单、星图和配方页共用固定需求和批数控件，换世界后按本地条件手作或选机下单。星图按配方关系聚成错落的星群，可切换按需与自由探索。按需保留星心和有读数的星，自由探索显示完整配方图和当前持有量，固定清单也可查实时库存。手机点底签展开操作，双指缩放，桌面滚轮缩放。准星或 0 复位。左下前进后退与图鉴共用物品历史。等价配方子图共享星体并保留全部连线。星注移除路径列表，星图优先选无环配方，不改清单。冰青线沿最短路径回到星心，同长按配方顺序取第一条 | `npm run build:craft` |
| [AI 助手 0.5.0](https://raw.githubusercontent.com/liooil/gtidle-3d/master/dist/gtidle-agent.user.js) | `F8` 打开工程助手，本地检索或使用自己的 DeepSeek API Key | `npm run build:agent` |
| [GTOS+ 1.2.0](https://raw.githubusercontent.com/liooil/gtidle-3d/master/dist/gtos-plus.user.js) | 原版 **GTOS** 按钮或 `~`，增加 59 条命令，查询进度、采集、生产和登月 | `npm run build:gtos` |

另有 [GTIdle 单档实时模拟器（Windows x64）](player/README.md) · 实验版，默认回写原档，请先自行备份。

## 游戏设置 → 插件

新版 3D 和 AI 共用游戏内的「插件」子页，单独安装时只显示已安装的分区。合成计划仍在合成中心编辑，GTOS+ 仍在游戏控制台操作。

- **3D 工厂 0.22.1**　按 F9 返回 2D，在「设置 → 插件」调整定位、命名、ID、编组、玻璃顶棚、架空半透和小地图。小地图也能就地收起。桌面端合成中心与随身背包可以同时打开；手机全屏面板仍保持互斥。主题与 2D 加速沿用游戏的「画面」设置。
- **AI 助手 0.5.0**　助手标题栏可直接前往「设置 → 插件」，在这里管理 Key、思考模式（Low / High / Max，默认 High）、GTOS 权限、笔记引用和桌面窗口。按 F8 返回对话。历史记录的导入、导出、清理在助手的「会话管理」。

## 从 AI 和合成定位机器

- 3D 0.22.1 默认在定位时打开 3D。可在「设置 → 插件 → 3D 工厂」关闭。设置在本机同站点标签页间同步。关闭后跟随当前画布。「2D 连接画布」「设备/存储页」等明确出口仍去指定页面。
- AI 0.5.0 支持直接点回答里的设备、容器编号（历史对话也不再二次确认）。桌面保持对话打开，手机会先收起全屏面板。点物品名则查原版配方。
- 合成 1.14.0 的群岛星图按配方关系聚成大小不同的星群，保留每条真实连线，库存变化时星位保持不动。合成 1.13.0 起支持从配方图鉴、清单或星图选机定位；点顶栏「合成」继续查看原计划，设备和队列发生变化时请重新确认。
- 3D 顶栏可直接打开已安装的插件，手机请点「插件」。合成 Shift+C，AI F8，GTOS ~。GTOS+ 1.2.0 执行原生定位会让出 3D，由游戏处理目标。普通关窗仍在 3D。
- 从 2D 出发时 3D 无法显示目标，会尝试返回可见的原生画面。已在 3D 时可选择一次「在 2D 查看」。目标失效、维度不可达或编辑未完成时请先核对状态。旧版插件可能仅支持原有 2D 定位，建议一起更新。

## 项目目标

**辅助玩家理解、选择和构建适合当前存档的自动化生产模式，是 gtidle-3d 的核心目标。** 3D 视图、编辑工具、分析和 AI 助手都应服务这些模式的规划、搭建和验证，而不仅止于展示工厂或让机器持续运转。

我们把常见的 17 种组织方式整理为 [GTIdle 工厂生产模式手册](docs/factory-patterns.md)：从超市式备货、连续专线、下游直供，到联产副产物、回流与种子、缓冲、负载均衡、优先溢流等。手册同时说明如何对照玩家意图区分“正常待机”和真正故障：满仓、堵塞、停机或低负载都可能是设计的一部分。

## GTOS+ 完整命令行

适配 GTIdle 0.13.11 / 0.13.12。打开原版 GTOS，标题显示 **GTOS+** 即已启用。输入 `help` 看命令列表、`progress` 看主线和可选进度、`fees` 看采集等操作的费用。无需安装 3D 或 AI 助手。

用 `speed` 查看当前倍率、剩余瓶秒和可选档位。输入 `speed 1x`、`speed 2x`、`speed 5x` 或 `speed 10x`，也可省略 `x`。`speed off` 恢复常速。关窗后由原版循环推进，每额外完成 1 游戏秒消耗 1 瓶秒。 使用写入命令前请先备份。

**采集工具**　`gather` / `collect` 默认按原版采集用途预设选工具；工具不可用回退空手，显式工具优先，流体桶仍由 `bucket` 设置决定。详见[采集工具说明](docs/gtos-plus.md)。

[使用说明、命令清单和截图](docs/gtos-plus.md) · [Greasy Fork 介绍文案](docs/greasyfork-gtos-plus-listing.md)

## GTIdle AI 助手（DeepSeek）

打开游戏页后按 `F8` 或点顶栏 **「AI 助手」**；在「设置 → 插件 → AI 助手」填写并保存自己的 DeepSeek 官方 API Key，或直接点 **「本地查」** 使用无需 Key 的本地查询。支持上下文压缩、材料/产线/电网分析、同源源码 BM25 检索和个人工程笔记。

GTOS 只读查询直接执行。「仅可查看」拒绝含非只读命令的整批请求。「工作区内修改」（默认）会弹出审批卡片，可逐条勾选。「完全权限」开启时需确认一次，之后所有命令直接执行。写入前保留可回滚快照。联机始终只读。同页 GTOS+ 1.1.0+ 时，助手会通过 `commandPolicy` 识别新增只读查询，无需重复审批。

安装说明、权限和隐私详情见 [docs/agent.md](docs/agent.md)。Greasy Fork 发布介绍见 [docs/greasyfork-agent-listing.md](docs/greasyfork-agent-listing.md)。

## 合成中心

合成中心已从 3D 插件拆出。升级后请单独安装合成中心，同一站点的原有清单会继续保留。点击 GTOS 旁的「合成」或按 `Shift+C` 开关面板，按 `Esc` 关闭。没有 GTOS 时可用右下角的悬浮按钮。

- 配方图鉴与原版「制造 → 配方 → 全部物品」共用搜索词。悬停物品后按 `R` 查配方、`U` 查用途。
- 物品名和配方卡上的星标分别收藏物品和配方，与原版收藏夹双向同步。搜索、分类或切换「全部 / 手工 / 可做」后，收藏物品在匹配结果中置顶，收藏配方在所选物品的合成配方中置顶。用途沿用原版顺序。
- 在原版配方卡上点「+ 清单」加入计划，或在面板里批量合成、选择机器下单。清单默认优先使用收藏配方。配方和清单均支持迷你模式，桌面配方窗可拖动右下角调整大小。定位机器会切到原版 2D 连接画布。
- 点清单左上角的计划名，展开列表切换计划。列表下方可以新建、重命名和删除计划，只剩一份时可以清空。清单和星图自动计入当前世界的库存，旧计划也适用。
 - 点计划名右侧的锁形图标，锁住此刻的目标进度、原料缺口和工序批数。闭锁高亮时，悬停或用 Tab 聚焦可看来源世界。单步操作按本地条件核对，机器下单按下单步骤的计划批数（单次最多 999 批），星图仍默认 1 批；回执留在工序旁。再点解锁立即重算，恢复编辑和「合成就绪」。各计划独立保留快照，关窗再开仍在，刷新、换档或删除计划后清除。迷你模式隐藏计划栏，展开后可切换计划或解锁。

生产诊断与预设知识的参考见 [GTIdle 工厂生产模式手册](docs/factory-patterns.md)：先看玩家的生产目标，满仓、堵塞、停机或低负载都可能是正常设计。

## 3D 工厂视图与交互编辑器

![GTIdle 3D 工厂实机截图（花园 1 · 拓扑重排 + 关联连线透视高亮）](docs/assets/userscript-3d-live.png)

- 在 GTOS 左侧点击 **「3D 视图」**（`F9`）。没有 GTOS 的旧版游戏仍使用右下角悬浮入口。
- 在 3D 视图中按 **`G`** 部署设备或建造多方块，双击工作台打开详情窗。联机状态与区块管理仅在接入联机客户端时显示。
- 点击顶栏「机器图鉴」直接查看**机器全家福**。26 座结构和 76 个单方块及配套设备按统一方块比例同屏展示，围绕夜港主岛和栈桥相连的码头成簇分布。木箱、大箱、匠魂模具箱、九种特殊箱、玻璃储罐和十台无线设备分别点亮。合并展示的系列拥有任一规格即可点亮。未拥有的机器显示黑色剪影。用双指、滚轮或加减键缩放整图，拖动或用方向键平移，点击或按 Esc 关闭。
- **全息建造**：工坊中点击「预览/选址」不扣料。绿色可确认，黄色检查材料或空间，红色检查位置、权限和画布边界。Esc、右键或取消退出。原版若拒绝移动新卡片，插件会定位已建成的实际建筑。
- **RC 蓄水器**：进入「选择规格」设置材质、底面、高度和仪表玻璃数量，每块玻璃替换一块非框架壁板。预览与确认建造使用同一份原版配方。
- 工业动力：RC 锅炉和大型化学反应釜支持分层、剖视和展开；反应釜观察窗沿用流体条选中的代表槽。焦炉和锅炉显示炉火，余热产汽没有明火。LV/MV/HV 蒸汽轮机保持单格，发电时叶片旋转。大型蒸汽涡轮等模型仅供有对应设备的宿主使用，不添加配方或解锁机器。

> 完整发布介绍见 [`docs/greasyfork-listing.md`](docs/greasyfork-listing.md)。

## 核心特性

- **原生三套界面风格无缝适配（经典 / AE / 终末地）**：自动跟随 GTIdle 的 `uiTheme` 设置（在游戏「设置 → 画面」切换），DOM 面板、小地图配色及 WebGL2 3D 地砖底板与清屏色同步换装。
- **标准无镜像等距 3D 渲染**：WebGL2 正交等距（原 2D 上→右上 ↗、右→右下 ↘），每区块单 Quad 预烘焙地砖纹理，100+ 节点流畅运行。
- **MC Storage Drawers 风格 3D 抽屉正面显示**：1×1、1×2、2×2 及压缩抽屉的 3D 正面实时绘制所存物品图标与数量标签，贴合等距 3D 透视，巡厂一眼看清每个抽屉的存货。
- **完整 GT5U + MC 原版三面贴图（`@resource` 离线缓存）**：安装时由油猴缓存单张 512×512 [`atlas.png`](public/assets/gt5u/atlas.png)（含多帧运行动画、MC 原版单/双箱、熔炉、工作台、下界/花园传送门、1×1/1×2/2×2 橡木抽屉、坎塔尔 EBF、洁净室与 RC 蓄水器）；遇到 GTIdle 未来新增的机器会自动复用页面同源贴图补齐。
- 无线设备材质来自 [GT5-Unofficial](https://github.com/GTNewHorizons/GT5-Unofficial#license) 5.09.54.279（项目许可 LGPL-3.0-or-later）。按 `MTEWirelessCharger` 与 `MTEMicrowaveEnergyTransmitter` 的面层组合，用 `scripts/extract-animation-layers.py` 提取 PNG 和帧时序，再用 `npm run build:atlas` 合成图集。九档充电器共用不透明的屏幕与外板。
- **真 3D 体素碰撞布线**：6 向 3D 体素 A* 求解（`z ∈ [-3, 2]`），机器与管线严格走 3D 体积碰撞，异介质自动起低架桥或下穿地下 3 层夹层（按 `U` 透视夹层）。
- **自定义命名编辑与 ID 悬浮标签**：支持直接在右侧属性栏与悬浮窗体标题栏一键**修改/清空**机器与箱子的自定义名称（自动写入 GTIdle 原生 `label` 并同步 2D），在右侧属性栏、双击弹窗、高扇出列表与连线对端全面显示；「设置 → 插件」提供独立的 **「显示自定义名称」** 与 **「显示机器和容器 ID」** 开关，可自由控制在 3D 地图上标注机器/容器名与唯一 ID（如 `d1928`、`c908`）。
- **选中高亮关联拓扑**：点击任意机器自动压暗无关管线，高亮全部关联物品/流体/电力线，并对被建筑或地板挡住的管段做半透明透视叠加，方便快速追线。
- **2D 画布加速**已由游戏本体提供，可在支持此功能的版本中打开「设置 → 画面」调整。
- **活体双向交互**：
  - **非遮罩多窗口自由搬运 + 自动联动 `B` 键背包 + 拖放到 3D 建筑**：
    - 双击任意箱子/抽屉/储罐/机器直接弹出**非遮罩可拖拽悬浮窗**（同时自动展开随身背包，不再在每个弹窗里重复塞背包）；支持**同时打开多个箱子/机器窗口**，在**箱 ↔ 箱、箱 ↔ 机、机 ↔ 机、背包 ↔ 任意窗口**之间自由拖放物品与装卸流体（支持点击置顶、`Esc` 逐层关闭）；
    - 按 **`B`** 打开可拖动随身背包抽屉（或直接从右侧属性栏物品格起手），**按住物品直接拖到 3D 场景里的任意箱子、储罐或机器上投放**，实时高亮目标建筑并走原版搬运校验；
    - **MC MouseTweaks 风格精准分堆搬运 & 增强悬浮提示**：支持左键拖整组、**右键拖半组（⌈n/2⌉）**、**中键或 `Alt+左键` 拖 1 个**、**`Shift+右键` 快捷移半组**、**`Alt+左键` 快捷移 1 个**，以及悬停格子按 **`Shift/Alt + 滚轮` 逐个搬运**（拆分失败自动原子回滚）；0 延迟悬浮提示同步显示完整物品名、数量、归仓主力箱去向与按键提示；
    - **宽屏 3D 视野 + 悬浮可折叠小地图 + 顶栏「诊断」二级面板**：移除固定左侧栏释放 230px 视野，左上角保留可一键折叠的半透明小地图；异常告警（按缺电 / 输出满·堵液 / 缺料 / 已暂停分组）、高扇出枢纽排行与 3D 管网路由指标统一收进顶栏 **「诊断」** 二级面板，按需展开定位；
    - **3D ↔ 2D 双向同步双搜索**（复用 GTIdle 原生 `Search` + `Catalog` 拼音/中英文/标签检索）：顶栏**机器搜索**与原版 `ui.factoryQuery` 双向同步（带下拉快速飞跃定位）并高亮匹配 3D 建筑；背包**物品搜索**与原版 `ui.inventoryQuery` 双向同步，同时高亮匹配背包格与含该物品的 3D 箱子/机器；
    - **一键「快速归仓」**（位于悬浮背包与双栏弹窗背包区）：扫描当前维度所有已部署箱子/抽屉，将背包中同类的普通物品自动放回拥有该物品数量最多的容器（满则自动顺延至次多容器），自动保护工具、装备背包与带液桶/未部署机器实体，绝不误入垃圾桶或跨维度容器。
  - **以 GTIdle 为唯一数据源**：固定 `160×320 px` 双向确定性映射，2D 改位 3D 自动跟随；`4` 移动模式支持**按住机器直接拖拽**（实时显示 3D 半透明虚影与简化正交连线预览），松手走原版 `Game.moveNode` 校验写回 2D 并触发完整 3D 体素 A* 布线；`3` 直接调用原版 `Game.connect` / `Game.disconnect` 拉线断线；
  - 右侧面板区分 **「2D 连接画布」**（切到 `工厂/连接` 并居中选中对应卡片）与 **「设备/存储页」** 定位。

![主世界非 GT 原版/模组材质实机效果](docs/assets/userscript-nongt-textures.png)

## 快捷键

| 按键 | 功能 |
|---|---|
| `F9` | 打开 / 关闭 3D 工厂视图 |
| `1` / `3` / `4` | 选择 / 连线 / 移动机器 |
| `R` / `U` | 悬停物品格/流体条/配方图标/3D 机器或抽屉，一键跳转原版查配方/用途（再按 `F9` 保留镜头与窗口瞬回） |
| `B` | 打开 / 关闭随身背包抽屉（支持拖放到 3D 建筑） |
| `U` | 开关地下 3 层夹层透视 |
| `Esc` | 取消操作或关闭弹窗/视图 |
| 左键拖拽 / 滚轮 | 平移视角 / 缩放（20% ~ 250%，滚轮 1.15× 细腻等比缩放） |
| 双击机器 | 打开实时详情与原版交互弹窗 |

## 目录结构

```
src/
  core/
    types.ts           与宿主无关的 3D 场景基础类型（SceneData / SceneNode / SceneWire）
    routing.ts         6 向 3D 体素 A* 碰撞布线求解器
  render/
    math.ts            标准等距矩阵与射线-AABB 拾取
    atlas.ts           WebGL2 像素图集管理器（支持 @resource + 运行期动态扩槽）
    renderer.ts        WebGL2 等距渲染器（单 Quad 地面、3D 方管与法兰、关联连线透视）
  gtidle/
    bridge.ts          各插件共享的原版运行时探测、类型和 2D 定位
    catalog.ts         GTIdle 设备/容器 → 3D 尺寸与三面材质映射表
    importer.ts        GTIdle 存档解析与双布局引擎（保形映射 / 拓扑重排）
    live-types.ts      GTOS+ 使用的宿主类型（构建时擦除）
  gtos/                GTOS+ 用户脚本入口、命令、计费和原版倍率设置
  agent/               AI 助手、本地检索和 GTOS 审批
  craft/               合成中心独立入口、样式与版本
    craft-atlas.ts     配方图鉴与筛选
    bookmarks.ts       原版物品和配方收藏
    catalog-query.ts   双向同步原版全部物品搜索
    checklist-ui.ts    清单、迷你模式、机器选择与下单
    checklist-engine.ts  原料与工序求解
  userscript/
    atlas-uv.ts        atlas.png 的纯 UV 坐标表（不含 Base64）
    hybrid-atlas.ts    @resource 本地缓存 + jsDelivr 回退 + 宿主同源新机兜底
    bridge.ts          3D 编辑、部署和连线操作
    machine-album.ts   机器全家福与库存点亮
    styles.ts          独立前缀 gt3d-* 样式
    widget.ts          常驻保活 3D 悬浮工作层与双击交互弹窗
    entry.ts           油猴脚本入口
public/assets/gt5u/    GT5U + MC 原版贴图源及预烘焙 atlas.png
dist/gtidle-3d.user.js 构建产出的单文件油猴脚本（未压缩可读，供 Greasy Fork 同步）
dist/gtidle-craft.user.js  合成中心独立脚本
dist/gtidle-agent.user.js  AI 助手独立脚本
dist/gtos-plus.user.js     GTOS+ 独立脚本
scripts/               图集打包与油猴构建/实机验证脚本
tests/                 四个插件的回归测试
```

## 本地开发与构建

```bash
npm ci
npm test              # 四个插件的单元测试和产物回归
npx tsc --noEmit      # TypeScript 类型检查
npm run build:all     # 检查类型并构建四个插件，单独构建命令见页首
npm run build         # 检查类型并构建 3D、合成中心和 GTOS+
npm run build:local   # 3D（内联图集）、合成中心和 GTOS+ 的 .local.user.js 版本
npm run build:agent:local  # AI 助手本地版
node scripts/verify-craft-browser.mjs <旧版资源目录>  # 可选，仅用于 0.13.x
node scripts/verify-craft-browser.mjs --pin  # 固定清单、跨世界单步操作和快照生命周期
npm run build:atlas   # 如更新了 public/assets/gt5u 贴图，重新合成 atlas.png 与带哈希的 atlas-uv.ts
```

## 许可与致谢

- 本仓库代码采用 **MIT License** 开源。
- 贴图素材源自 [GTNewHorizons/GT5-Unofficial](https://github.com/GTNewHorizons/GT5-Unofficial)（LGPL-3.0）及 Minecraft 原版方块纹理，仅作《放置格雷 GTIdle》非商用粉丝扩展展示用途。
- 工坊与储物贴图取自 GTNH 2.9.3 客户端中的 Minecraft 1.7.10（Mojang）、[IronChest](https://github.com/GTNewHorizons/IronChest) 6.1.13（GPL-3.0）、[TConstruct](https://github.com/GTNewHorizons/TinkersConstruct) 1.14.126-GTNH（LGPL-3.0）、[Forestry](https://github.com/GTNewHorizons/ForestryMC) 4.11.42（LGPL-3.0）和 [BuildCraft](https://github.com/GTNewHorizons/BuildCraft) 7.1.66（包内 MMPL 1.0.1）。以上为上游项目许可，第三方美术保留原权属，分发前需核对各自素材条款。
- [工坊材质清单](public/assets/gt5u/workshop.json) 逐张记录原始 JAR、资源路径和 SHA-256。使用本地客户端执行 `python scripts/extract-workshop.py <Minecraft客户端JAR> <mods目录>` 可重新提取，再运行 `npm run build:atlas` 与 `npm run build:3d`。

## 新巨像 Rust CLI T3.1

在仓库根依次运行 `npm run cli:test`、`npm run cli:build` 和 `npm run cli:check`。前两步使用内置数据。最后一步默认读取相邻的 `../gtidle/web`，也可以通过 `GTIDLE_WEB` 或 `npm run cli:check -- <Web目录>` 指定。

[CLI 使用说明](native/README.md) · [数据校验](docs/rust-cli-pre2.md) · [普通路线](docs/pre2-clear-roadmap.md)

`native/` 是当前 CLI。`player/` 保留早期发行历史。旧版模拟器需要显式提供 `GTIDLE_LEGACY_BUNDLE`。本机长路线证据置于忽略的 `.astra/pre2-native-run` 和 `.astra/pre2-native-replay`。
