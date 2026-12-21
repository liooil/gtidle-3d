# GTIdle 多方块校对 · v0.18.4

范围：GTIdle v0.13.11 的 144 条结构配方（含变体及退役配方），不含单方块机器。图鉴的结构总格数是空间占用，并非额外材料清单。可替换仓位只给出一种示例，不决定实际接线。

## 证据和限制

GTNH Wiki 本轮直接访问返回 403，以下仅用公开索引中可读的文字；几何和数量另以 GTIdle 的 `STRUCTURES`、本地 [GT5U 多方块源码](https://github.com/GTNewHorizons/GT5-Unofficial/tree/master/src/main/java/gregtech/common/tileentities/machines/multi) 交叉核对。不表示每项均经 Wiki 逐格核准，也不把最新 GTNH 蓝图强加给旧版配方。

| 设备 | 本版核对结果 |
|---|---|
| [焦炉](https://wiki.gtnewhorizons.com/wiki/Coke_Oven) / 砖高炉 | 焦炉 3×3×3 中空，26 块；砖高炉 3×3×4，实心底，三格炉心连通顶部。不是所有机器都应开顶。 |
| [大型化学反应釜](https://wiki.gtnewhorizons.com/wiki/Large_Chemical_Reactor) | 中央 PTFE 管道与一块相邻线圈；两处观察窗是机壳液位可视化，不额外消耗玻璃。 |
| [洁净室](https://wiki.gtnewhorizons.com/wiki/Cleanroom) | 按 GTIdle 固定 5×5×4 方案及 MTECleanroom 的过滤层规则，顶置主控加 8 过滤器，内部 3×3×2；一扇门占两格，69 块塑料混凝土，另有能源和维护仓。 |
| [匠魂冶炼炉](https://tinkers-construct.fandom.com/wiki/Smeltery?direction=next&oldid=9004) | 当前配方为 3×3 实心内底加一层 12 格炉墙，顶部敞开，外轮廓 5×5×2；18 焦黑砖块加主控、排液口、焦黑储罐。自 v0.18.5 起，渲染补齐底座外圈 16 格和炉墙四角，不计入 21 格配方。外接浇铸设备不属于炉墙。 |
| 工业高炉 | 依 MTEElectricBlastFurnace 中空双圈和顶置消声仓；五种 GTIdle 预设均为双能源仓、16 线圈和单个顶部流体输出。 |
| 真空冷冻机 / 内爆压缩机 | 对照 MTEVacuumFreezer、MTEImplosionCompressor：两者均 3³ 中空，后者的宿主配方另含消声仓。 |
| 蒸馏塔 / 石油裂化装置 | 按 MTEDistillationTower、MTEOilCracker：12 层塔在底层以上每层一个流体输出，底部中心用机壳；裂化机 5×3×3、两圈 16 线圈，进出料分区。 |
| 普通及高压蒸汽机械 | 参照 GT5U 的 steam 目录。标明齿轮箱、管束、蒸汽仓、燃烧室、框架等。研磨、压缩、搅拌按宿主材料对应的旧版形状；洗矿槽水或空气不算建材。 |
| 三种林业农场 | 根据宿主清单标出齿轮箱、阀门和物品接口；具体位置示意。 |
| RC 锅炉、罐体及其他示意设备 | 校核材料总数与模型格数；现有示意部件不作为完整 MC 施工依据，未逐位置验证所有变体。 |

## 验证口径

对每个配方检查蓝图可解析、格坐标唯一且在尺寸内、总格数等于材料总数（两格门加一）。按机型另测关键部件、开口和分层，不能把总数一致视为所有细节相同。未改宿主生产和材料消耗。匠魂冶炼炉占地扩大，老存档中的邻近机器可能在 3D 映射时自动避让。
