# GTIdle AI 助手（DeepSeek）

为《放置格雷 GTIdle》增加一个内置的 BYOK AI 工程助手。默认使用 DeepSeek 官方 API `deepseek-flash`，支持思考模式、工具调用和图片输入。

## 安装

Tampermonkey 直接安装：

`https://raw.githubusercontent.com/liooil/gtidle-3d/master/dist/gtidle-agent.user.js`

打开游戏页面后按 **F8**，或点顶栏 **「AI 助手」**。脚本匹配 B 站小游戏页及 `*.bilibilitoy.com` 的同源游戏页。

本地构建：

```powershell
npm ci
npm run build:agent          # dist/gtidle-agent.user.js（发布版）与 dist/gtidle-agent.mp.js（联机内置素材）
npm run build:agent:local    # dist/gtidle-agent.local.user.js（本地页测试版）
npm run build:agent:mp       # 仅联机内置素材
npm test
```

`npm run release:agent` 需要同级存在 `gtidle-multiplayer` 仓库，依次运行测试、两端构建和产物一致性检查。

## 功能

- **上下文管理**：压缩较早的对话历史为检查点摘要，保留最近的完整回合与工具调用/结果配对；上下文接近预算时先裁剪较长的工具输出，再压缩较早历史。DeepSeek 因上下文溢出拒绝请求时，会缩短历史后安全重试。**没有固定工具调用轮次上限**，由模型自然结束（不再调用工具）或用户点击停止来结束。
- **工程分析**：`game_plan_materials` 递归展开材料需求、库存扣除与可替代配方；`game_analyze_line` 分析产线流量、产能与电力需求；`save_analyze_power` 分析发电、耗电、线路损耗和储能情况。
- **源码检索**：`source_search` 按需读取当前页面同源的 GTIdle 脚本，以中文别名和符号名做 BM25 检索；安装可选本地语义包后可做向量重排。
- **GTOS 集成**：只读查询可以自动执行；写入、耗材或界面操作会弹出审批，每条命令可单独勾选，批准前自动保存存档快照。审批后若存档、维度或会话发生变化则取消执行。联机内置版本只允许只读 GTOS。
- **本地检索**：输入框左侧的 **「本地查」**（或输入 `/查 关键词`）无需 API Key，只查询当前游戏的物品/配方数据和同源源码片段。
- **个人工程笔记**：设置里可以关闭/开启「跨会话引用我的偏好和工程计划」。只读取你明确写入的笔记，每行一条，`*` 开头可固定引用；最多引用 4 条。笔记与会话、图片按世界和玩家分别保存在 IndexedDB 中。
- **会话与图片**：按助手回合分组显示，过程可折叠；支持图片输入、历史会话管理、导出和删除。

## 会话列表与清理（v0.2.3）

顶部下拉框按最近更新在前排列。标题后的「刚刚」「2小时前」「4天前」来自会话的 `updatedAt`。满 7 天显示本地日期，跨年时带年份。切换查看不会更新会话时间。面板打开时每 30 秒刷新时间标签，点开列表时也会刷新。

在 **设置 → 会话管理** 查看全部会话的估算占用。联机版仅统计当前世界和玩家。可先导出当前会话的 Markdown 或 JSON 备份，导入 JSON 会创建独立会话。

1. 点 **清理会话**。列表按最旧更新在前排列，显示标题、本地更新时间、大小及「当前」标记。生成期间暂停清理。
2. 默认不选中任何会话。点整行勾选，勾选或取消「全选」可批量操作。「取消」会清空选择并收起列表。
3. 核对选择数量和预计释放空间，再点 **删除所选**。确认后无法撤销。当前会话未选中时会保留原视图，选中时切换到剩余会话中最近更新的一个。删空后自动创建新对话。

占用按会话记录、消息（含思考、工具结果等）及附件元数据各自序列化为 JSON 后的 UTF-8 字节数，加上图片的实际 `Blob.size` 估算，1 KiB = 1024 B。每行包含该会话引用的图片，同一附件 ID 在该行只计一次。全部会话的总量跨会话去重，预计释放量仅计入删除后没有任何消息引用的图片，因此行大小相加可能更大。

统计不含未引用的附件、笔记、源码缓存、索引及浏览器存储开销。浏览器压缩和延迟回收也会影响实际磁盘变化。打开设置时会分批读取本地记录，大量历史可能需要稍等。删除时会重新检查引用和所选会话的更新时间及消息数，发现所选会话有变化时需重新选择。

## 本会话费用（v0.2.2）

标题下的「本会话 ¥…」是当前对话的累计费用估算。助手收到模型返回的 `usage` 后在本地更新，不额外联网，也无需提供 Key 来查看历史费用。

- 按 [DeepSeek 官方按量 API 价格](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)（2026-12-23 核对，`deepseek-flash` / DeepSeek-V4.1-Flash-1214）计算。每百万 token 的缓存命中输入、未命中输入、输出分别为 ¥0.02、¥1、¥4，高峰翻倍。
- 以每次请求发起的北京时间为准。周一至周五 09:00–12:00、14:00–18:00 为高峰（不含结束时刻），其余时间、周末和中国法定节假日为谷价。内置假日表覆盖 2026 年 9 月 25–27 日及 10 月 1–7 日，后续年份需更新。
- 仅统计已保存且有用量的助手回复，包含工具调用过程中的模型请求。旧消息缺少请求时间时用回复时间近似，统一按上述价格估算，不追溯历史费率。不含优惠、赠金、搜索或抓取等费用；**实际以 DeepSeek 账单为准**。

## 设置与隐私

- 打开设置，填入自己的 DeepSeek 官方 API Key，然后点「测试连接 / 查余额」。脚本只向 `@connect api.deepseek.com` 发起请求；对话、图片、相关记忆和工具证据会发送到 DeepSeek 官方 API。
- API Key 在 Tampermonkey 隔离存储中保存（`GM_getValue` / `GM_setValue`）。联机版仅在当前页面内存中保留，断线或切换账号后需要重新输入。
- 本地查询（「本地查」、离线语义包）不调用 DeepSeek API。源码只作为文本读取和检索，不执行下载的源码。
- 请不要把 API Key 发给他人。BYOK 费用由你自己的 DeepSeek 账号承担。

## 可选离线语义包（Transformers.js + BGE 中文小模型）

默认只使用本地关键词检索。要启用离线向量重排，请先下载以下 7 个文件到同一个空文件夹，并在助手设置中点「导入本地模型的 7 个文件」一次全选：

- `transformers.min.js`
- `ort-wasm-simd-threaded.jsep.mjs`
- `ort-wasm-simd-threaded.jsep.wasm`
- `config.json`
- `tokenizer.json`
- `tokenizer_config.json`
- `model_quantized.onnx`

来源为 `@huggingface/transformers@3.7.2` 的 dist 以及 `Xenova/bge-small-zh-v1.5` 固定版本 `75c43b069aac4d136ba6bc1122f995fedcfd2781`。下载命令在 `src/agent/embeddings.ts` 文件顶部；总大小约 46.5 MB。

导入时会逐个文件校验大小与 SHA-256；任何文件不匹配就不会启用。模型完全从你选择的本地文件创建 Blob Worker 加载，禁止联网和 Host 缓存回退。模型只在当前页面会话中有效，刷新或切换页面后需要重新选择，不会保存到磁盘或上传。需要通过 HTTPS 或 localhost 打开，并允许 Worker/WASM。

## 开发验证

- `npm test`：核心模块单元测试和集成测试。
- `npm run eval:agent`：两套真实 102 模块脚本的检索评测；BM25 Top3 命中 6/7、Top8 命中 7/7，原版 grep Top3 为 1/7。
- `node scripts/verify-agent-browser.mjs`：使用原版游戏 CSS 和模拟 DeepSeek SSE 响应的两端浏览器回归；覆盖连续工具调用、上下文溢出恢复、手动停止、GTOS 审批、联机账号隔离和间距测量。
  加 `--local-mp` 可在 `npm run build:agent` 后直接验证本地双端产物，包括跨峰谷计费、会话切换、占用估算、共享附件的批量清理、窄屏和刷新持久化。
- `scripts/check-agent-release.mjs`：检查油猴发布文件、联机素材和版本一致性。

## 目录

- `src/agent/`：面板、上下文、工具、检索、模型与记忆实现
- `scripts/build-agent.mjs`：Vite 构建脚本
- `tests/agent*.test.ts`：单元和集成测试
- `dist/gtidle-agent.user.js`：提交到仓库的 Tampermonkey 发布产物
