# GTIdle 3D 工厂视图 & 交互编辑器

> 为《放置格雷 GTIdle》打造的 **WebGL2 3D 等距工厂渲染组件** 与 **Tampermonkey 油猴插件**。

![GTIdle 3D 工厂实机截图（花园 1 · 拓扑重排 + 关联连线透视高亮）](docs/assets/userscript-3d-live.png)

## 一键安装（Tampermonkey）

- **直接安装 / Greasy Fork 同步直链**：
  `https://raw.githubusercontent.com/liooil/gtidle-3d/master/dist/gtidle-3d.user.js`
- 安装后打开《放置格雷 GTIdle》（B 站小游戏），点击右下角 **「3D 工厂视图」** 或按 **`F9`** 即可打开常驻 3D 工作层。

> 完整发布介绍见 [`docs/greasyfork-listing.md`](docs/greasyfork-listing.md)。

## 核心特性

- **标准无镜像等距 3D 渲染**：WebGL2 正交等距（原 2D 上→右上 ↗、右→右下 ↘），每区块单 Quad 预烘焙地砖纹理，100+ 节点流畅运行。
- **完整 GT5U + MC 原版三面贴图（`@resource` 离线缓存）**：安装时由油猴缓存单张 512×512 [`atlas.png`](public/assets/gt5u/atlas.png)（含 4 帧运行动画、MC 原版单/双箱、熔炉、工作台、下界/花园传送门、1×1/1×2/2×2 橡木抽屉、坎塔尔 EBF、洁净室与 RC 蓄水器）；遇到 GTIdle 未来新增的机器会自动复用页面同源贴图补齐。
- **真 3D 体素碰撞布线**：6 向 3D 体素 A* 求解（`z ∈ [-3, 2]`），机器与管线严格走 3D 体积碰撞，异介质自动起低架桥或下穿地下 3 层夹层（按 `U` 透视夹层）。
- **自定义命名编辑与 ID 悬浮标签**：支持直接在右侧属性栏与悬浮窗体标题栏一键**修改/清空**机器与箱子的自定义名称（自动写入 GTIdle 原生 `label` 并同步 2D），在右侧属性栏、双击弹窗、高扇出列表与连线对端全面显示；底部提供独立的 **「显示命名」** 与 **「显示 ID」** 开关，可自由控制在 3D 地图上标注机器/容器名与唯一 ID（如 `d1928`、`c908`）。
- **选中高亮关联拓扑**：点击任意机器自动压暗无关管线，高亮全部关联物品/流体/电力线，并对被建筑或地板挡住的管段做半透明透视叠加，方便快速追线。
- **原版 2D「工厂/连接」画布流畅加速开关**（右下角 `⚡ 2D 加速`）：实测驱动的纯 GPU 合成平移快路径，拖动 2D 画布时跳过 `applyCamera` 的冗余网格/小地图/空间音效同步与后台模拟切片抢帧，并隐藏连接页上的天气粒子覆盖（松手后自动对齐小地图与补算进度，零进度丢失、可随时一键关闭还原），拖动中位帧时间从 ~50ms 降至 16.7ms（满 60fps）。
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
    catalog.ts         GTIdle 设备/容器 → 3D 尺寸与三面材质映射表
    importer.ts        GTIdle 存档解析与双布局引擎（保形映射 / 拓扑重排）
  userscript/
    atlas-uv.ts        atlas.png 的纯 UV 坐标表（不含 Base64）
    hybrid-atlas.ts    @resource 本地缓存 + jsDelivr 回退 + 宿主同源新机兜底
    bridge.ts          GTIdle 活体运行时桥接（兼容 classic 脚本词法作用域与 unsafeWindow）
    styles.ts          独立前缀 gt3d-* 样式
    widget.ts          常驻保活 3D 悬浮工作层与双击交互弹窗
    entry.ts           油猴脚本入口
public/assets/gt5u/    GT5U + MC 原版贴图源及预烘焙 atlas.png
dist/gtidle-3d.user.js 构建产出的单文件油猴脚本（未压缩可读，供 Greasy Fork 同步）
scripts/               图集打包与油猴构建/实机验证脚本
tests/                 3D 碰撞布线与 GTIdle 拓扑布局单元测试
```

## 本地开发与构建

```bash
npm install
npm test              # 运行 3D 布线与拓扑布局单元测试
npm run build         # 类型检查并产出正式版 dist/gtidle-3d.user.js
npm run build:local   # 产出内联最新 atlas.png 的本地免缓存测试版 dist/gtidle-3d.local.user.js
npm run build:atlas   # 如更新了 public/assets/gt5u 贴图，重新合成 atlas.png 与带哈希的 atlas-uv.ts
```

## 许可与致谢

- 本仓库代码采用 **MIT License** 开源。
- 贴图素材源自 [GTNewHorizons/GT5-Unofficial](https://github.com/GTNewHorizons/GT5-Unofficial)（LGPL-3.0）及 Minecraft 原版方块纹理，仅作《放置格雷 GTIdle》非商用粉丝扩展展示用途。