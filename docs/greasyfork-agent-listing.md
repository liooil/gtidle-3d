# 放置格雷 GTIdle AI 助手 (DeepSeek)

为《放置格雷 GTIdle》提供内置的 BYOK AI 工程助手。默认使用 DeepSeek `deepseek-flash`，支持思考模式、工具调用和图片输入。

## 主要功能

- **按生产目标诊断**（v0.2.5）已接入[工厂生产模式手册](https://github.com/liooil/gtidle-3d/blob/master/docs/factory-patterns.md)的 17 种模式。超市式备货满了就停、取后能补，通常可以保留原布局。连续供料则看下游是否按时收到货。助手按本轮问题在本地选取最多两张参考卡，具体机制以当前游戏版本为准。
- **实时工程分析**：递归计算材料缺口与替代配方、产线流量/产能/耗电、电网发电/用电/线路损耗。
- **本地源码混合检索**：按需读取当前页面同源的 GTIdle 逻辑源码，中文关键词 + 符号 BM25 检索；可选导入离线 BGE 中文向量包做语义重排。
- **本地查**：输入 `/查 关键词` 或点「本地查」，无需 API Key 即可查询配方与源码片段。
- **上下文管理**：长对话自动生成检查点摘要，保留最新的完整回合与工具调用/结果配对；上下文不足时裁剪长工具输出，溢出时安全重试。**没有固定工具调用轮次上限。**
- **GTOS 安全集成**：只读查询自动执行，写入/耗材/界面操作必须审批；批准前自动快照，可回滚，存档或维度变化后过期取消。联机内置版本仅允许只读。
- **GTOS+ 命令策略联动**（v0.2.6）：与同页 GTOS+ 1.1.0+ 共用版本化命令策略，新增只读查询可按策略自动放行；写入、界面与未知命令仍需确认，旧版 GTOS+ 保持原行为。
- **顶栏入口对齐**（v0.2.7）：AI 入口与 3D 视图、合成、GTOS 按钮同高、同字体与同间距，跟随经典 / AE / 终末地主题。
- **个人工程笔记**：可选择开启跨会话引用，只读取你明确写入的笔记；按世界与玩家隔离保存在本地 IndexedDB。
- **会话与图片**：分组显示助手回合与过程，支持图片输入、按更新时间切换会话、导出和导入。在「设置 → 会话管理」查看本地估算占用，按最旧更新在前多选清理，确认前可查看预计释放空间。
- **本会话费用**：按 DeepSeek 官方 API 峰谷价和返回的用量在本地估算会话总额，实际以 DeepSeek 账单为准。

## 安装与使用

1. 安装 Tampermonkey，打开 https://www.bilibili.com/toy/GTIdle/ 或对应的 B 站小游戏页面。
2. 按 `F8` 或点击顶栏 **「AI 助手」**。
3. 点击设置，填入自己的 DeepSeek 官方 API Key，再点「测试连接 / 查余额」。
4. 输入问题，例如「比较泵和集水器在花园的效率」。也可先点「本地查」使用本地查询，不需要 API Key。

`@match https://www.bilibili.com/toy/GTIdle/*` · `https://*.bilibilitoy.com/toy/GTIdle/*`
`@connect api.deepseek.com`

## 隐私与权限

- 对话、图片、相关记忆、工具证据和选中的模式卡只发给 DeepSeek 官方 API。参考卡计入本轮请求的输入用量，不额外调用 API，也不写入会话。API Key 保存在 Tampermonkey 隔离存储，不会发送给其他服务器。
- 本地查询、离线模型不调用 DeepSeek API，模型文件不会上传或持久化；每次在页面会话中从你选择的文件加载，并校验大小与 SHA-256。
- 源码读取只使用当前页面同源的 GTIdle 脚本作为文本，不执行下载的代码。
- 写入型 GTOS 命令必须经过弹窗审批并自动保存快照；请先备份存档。

## 可选离线语义包

在设置中可导入 Transformers.js 3.7.2 + `Xenova/bge-small-zh-v1.5`（固定提交）的 7 个文件，约 46.5 MB。具体文件名和下载命令见 GitHub 仓库的 `docs/agent.md` 与 `src/agent/embeddings.ts`。未导入时自动使用本地关键词检索。

## 出处

GitHub 仓库：https://github.com/liooil/gtidle-3d
直接安装：https://raw.githubusercontent.com/liooil/gtidle-3d/master/dist/gtidle-agent.user.js

MIT License · 作者 liooil
