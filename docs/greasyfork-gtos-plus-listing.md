# 放置格雷 GTIdle GTOS+ 完整命令行

## 1.2.0 从 3D 打开控制台

在 3D 中打开 GTOS 后，普通关窗仍留在 3D。执行原生定位命令时自动让出画布。

在原版 GTOS 弹窗里增加 **59 条扩展命令**，从查下一目标、批量采集到下单、装配火箭和登月。支持 GTIdle 0.13.11 / 0.13.12，独立运行，不用安装 3D 或 AI 助手。

## 安装与上手

1. 安装 Tampermonkey 和本脚本，刷新[放置格雷 GTIdle](https://www.bilibili.com/toy/GTIdle/) 游戏页。
2. 点顶栏 **GTOS** 或按 `~`，弹窗标题出现 **GTOS+** 即已启用。手机可点执行、历史和帮助按钮。
3. 输入 `help` 查看原版和扩展命令。每次输入一条，先试 `progress`、`goal` 和 `fees`。需要采集时可用 `collect forest log 2`，再用 `inventory log` 查看结果。

## 主要功能

- **目标与进度**：分别显示 34 个主线、51 个非可选和 64 个总节点。`goal` 查看下一目标，`goal ID` 查看指定节点的要求。
- **查询和生产**：查配方和缺料、采集与探矿、自动合成、机器下单、搬运卸货、流体和电力配置。0.13.12 支持查询无线设备。
- **战斗和航天**：凋灵自动闪避、反击和领奖；检查发射条件，装配、部署、加注和发射。
- **原版操作**：原版配置等命令仍交给游戏处理。方向键回看最近 50 条，`Esc` 或 `quit` 关窗恢复实时生产。

## 时间之瓶与费用

`fees` 显示单价和余额。普通采集每次点击 1 瓶秒，采矿 10，装液 60，探索重抽、换池或探矿锁定每次 2，凋灵自动战斗每回合 12。普通新档有 800 开局额度，仅抵主世界部分基础采集和探索、换池，制成熔炉后失效；不能用于加速。

用 `speed` 查看当前倍率、剩余瓶秒和可选档位。输入 `speed 1x`、`speed 2x`、`speed 5x` 或 `speed 10x`，也可省略 `x`。`speed off` 恢复常速。关窗后由原版循环推进，每额外完成 1 游戏秒消耗 1 瓶秒。 空瓶时只能选常速。

## 权限与隐私

- 仅匹配 `https://www.bilibili.com/toy/GTIdle/*` 和 `https://*.bilibilitoy.com/toy/GTIdle/*`。
- `@grant none`、`@sandbox raw`：在游戏页面上下文中使用原版游戏对象及保存接口。脚本本身不发起外部网络请求，不上传存档或命令历史，不需要 API Key。历史仅保存在当前页面的存档会话中。
- 写入命令会更改并保存游戏进度，**请先备份存档**。余额不足、缺料或保存失败时扩展命令回滚。

## 出处

- [源码](https://github.com/liooil/gtidle-3d/tree/master/src/gtos) · [命令清单与截图](https://github.com/liooil/gtidle-3d/blob/master/docs/gtos-plus.md)
- [GitHub Raw 直接安装](https://raw.githubusercontent.com/liooil/gtidle-3d/master/dist/gtos-plus.user.js)
- MIT License · 作者 liooil
