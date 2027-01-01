# 放置格雷：新巨像 · pre2 打包

## 界面字体族

进入 **设置 → 画面 → 界面字体族**。默认跟随当前主题。可选择系统无衬线、系统衬线、等宽、微软雅黑、等线、宋体、楷体、黑体，或选择自定义 CSS 字体族，输入 `"Microsoft YaHei", sans-serif` 后点“应用”。本机缺字或缺少字体时由系统回退。点击“恢复默认”可恢复主题原有字体。此设置不改变字号，显式指定的代码字体等仍可能独立显示。

Windows、Android、Web 的默认和可选包均提供该设置。普通档和竞速档共用当前浏览器存储区的 `nc.fontFamily.v1`，不随游戏进度导出或同步。Android 切换网页源、Web 更换浏览器档案时需要分别设置。自定义列表限 200 字符，使用英文逗号分隔，不接受外部资源、CSS 函数或整段样式。不会下载字体。

## 三端默认版与可选 WebDAV 版

Windows、Android、Web 默认只安装 GTOS+、3D、合成中心和 AI。默认注入不含云存档入口、配置读写或网络客户端。游戏和本地查询离线可用，在线 AI 需要自行配置 DeepSeek。没有自建账号或遥测。

| 平台 | 默认版 | 文件名带 -WebDAV 的可选版 |
|---|---|---|
| Windows | 使用 WebView2 常规安全设置 | 放宽同源策略用于 WebDAV，仍限制导航、拒绝新窗口、关闭 DevTools |
| Android | appassets HTTPS 本地资源，阻断 WebView 外部网络，禁用文件访问与明文 HTTP | APK 内 file 页面允许跨源，CSP 限制页面内容，只为测试回环地址允许明文 |
| Web | 完整解压后双击 index.html，无需脚本或安全开关 | 可直接打开，服务端须允许 CORS。Windows 可双击启动网页版.cmd，使用独立 .web-profile 并放宽 Web 安全 |

**切换前先导出 JSON 到其他位置。** Android 两版使用同一包名，不能并存。项目本地签名相同，默认 versionCode 10004，可选 10005。默认源与第六轮相同，可选源与第九轮相同。两个源的 localStorage、IndexedDB、本机槽、插件设置和对话不会自动迁移。同签名覆盖安装保留私有快照，但后续保存会更新它。高版本切回低版本可能需要卸载，卸载或清数据会移除私有文件。CI 的临时签名也可能导致无法覆盖安装。

Web 普通入口与启动脚本入口的数据分开，移动文件夹、替换版本或清浏览器数据前也要备份。不要分享浏览器档案。Windows 两版默认共用同一应用数据目录与单实例标识，切换前退出当前游戏。默认版不读取或清除此前保存的 WebDAV 密码。若需删除，请先在可选版清除配置并在服务端撤销密码。

### 构建

从项目根目录运行，需先准备已验证的 pre2 web/。Node 24 和 Python 3 可构建 Web。Windows 还需 MSVC 和 Rust，Android 构建在 Windows 使用 JDK 21、SDK 36 和 Build Tools 36.0.0。下列示例不生成 NSIS。两个 Windows 构建使用同一 Cargo 输出路径，先打包当前版本再切换。包装工具会验证所选变体与实际注入是否一致。

```powershell
$env:NC_VERSION = '2026.12.28'
npm ci
node tools/prepare.mjs
npm run tauri -- build --no-bundle
python -X utf8 android/build.py
node tools/package-release.mjs --out dist/round12
node tools/package-web.mjs --out dist/round12/web

# 仅在需要 WebDAV 时运行本段
npm run tauri -- build --no-bundle --features webdav
python -X utf8 android/build.py --with-webdav
node tools/package-release.mjs --with-webdav --out dist/round12/webdav
node tools/package-web.mjs --with-webdav --out dist/round12/webdav/web
```

单独打包时在 package-release.mjs 后加 desktop 或 android，已有二进制可用 --exe 指定。只构建 Web 也可用 `npm run package:web -- --out dist/round12/web`。不要将不同版本的清单写进同一目录。prepare 同时生成两份应用注入，manifests/pins.json 为摘要依据。生成物不入库。

### 可选 WebDAV 的用法与代价

设置 → 存档 → WebDAV 云存档，仅普通档。预建 IdleGreg/，填入 HTTPS WebDAV 地址、账号及专用密码，保存配置后测试并刷新三槽。上传当前进度或本机槽，下载只新增本机备份，需另行读取。支持强 ETag 条件操作，弱标签或条件检查失败时已有槽只读。412 请刷新核对。上限 8,000,000 字节。

密码在对应 localStorage 中明文保存。放宽同源限制会扩大恶意页面或存档脚本读取数据和访问内网的风险，只打开可信内容，不要用专用窗口浏览其他网站。Web 直开需服务器允许 null 来源、认证头、条件头并暴露 ETag 等响应头；专用脚本无法解决证书或服务端权限问题。仅用回环 mock 验证，未验证特定网盘。

Windows x64 单文件、Android APK 与 Web ZIP 共用一套网页与四个脚本。默认来源是 [bilibili toy](https://www.bilibili.com/toy/GTIdle/)。网页本体、下载缓存、签名身份和构建产物不入库。请在本目录运行以下命令。

## 何时会构建

[New Colossus portable builds](../.github/workflows/newcolossus.yml) 在相关 PR、master 上相关文件变更、每周一 05:23 UTC 或手动运行时检测网页。使用 Actions 页的 Run workflow 可即时复查。源就绪后默认打包三端无 WebDAV 版本。仅手动选择 with_webdav 才构建可选版，三个 artifact 名都追加 -webdav。选中该开关时即使同时选择 release 也禁止发布，标签与定时任务均不启用 WebDAV。

1. source 解析 wrapper 中的 GTIdle iframe，根据实际 script 引用区分旧版和 pre2。旧版单文件 script.js 会输出版本、修订目录和“等待 toy 更新”，成功结束，不启动打包。网络错误、未知页面或 pre2 入口摘要漂移会报错，避免把抓取失败误报成旧版。
2. desktop、android 和 web 在独立 Windows runner 上复查同一修订，分别下载清单中的 7,172 个文件并核对 SHA-256。下载最多六路并发，临时网络错误重试，全部匹配后才移入 web/。远端静态网站没有目录清单，无法枚举未引用的额外文件。只取已列出的路径，校验本地目录或 ZIP 时拒绝缺少、多出和内容变更。
3. 三个任务分别运行 prepare 并核验注入脚本，再打包。产物 newcolossus-desktop、newcolossus-android、newcolossus-web 各含一个发布文件、SHA256SUMS.txt 和 release.json，保留五天。没有安装包或单独的网页缓存。三个发布文件都包含网页，请注意公开仓库的构建产物可被下载。
4. 仅在本仓库推送形如 `newcolossus-v2026.12.28` 的日期标签，或从 master 手动运行且勾选 release 时，才会核验三份发布文件和摘要，合并清单并创建 GitHub 预发布。手动运行默认不发布，日期使用香港时间，可填 date_version（YYYY.MM.DD）。已存在的手动发布标签不会被覆盖。若标签触发时源未就绪，更新后可重跑该次工作流。发布前需先取得分发许可。

## 本地复现

需要 Node 24。Windows 桌面端使用 MSVC、Rust 1.97.1 及 WebView2。Android 使用 Windows、Python 3、JDK 21、Android SDK platform 36 和 Build Tools 36.0.0，设置 JAVA_HOME 与 ANDROID_HOME。Android 构建直接调用 SDK 工具，无需 Gradle 或 NDK。

```powershell
node tools/fetch-gtidle.mjs --detect-only
node tools/fetch-gtidle.mjs
```

ready=false 时停止后续命令。--fot 等同 --detect-only。--toy-url 可指定 HTTPS wrapper 或本机回环 HTTP 测试地址，--out 可指定输出目录。默认目录为本工程的 web/。已有 web/ 只校验，不覆盖。要换来源先将旧目录另行保留。CI 只接受官方 wrapper。

若已有获授权的同版网页，可直接放在 web/，或使用带 SHA-256 的 ZIP。ZIP 以 index.html 或 web/index.html 为入口，不夹带其他文件。归档后备仅用于本地，CI 不允许任意归档绕过 toy 检测。

```powershell
# 可选，摘要应来自可信渠道。archive 也接受 HTTPS URL。
node tools/fetch-gtidle.mjs --archive ./source.zip --sha256 <SHA256>
```

```powershell
node tools/fetch-gtidle.mjs --verify-only
```

校验通过后按上面的构建命令操作。本地 Android 签名保存在被忽略的 .work/android6，切勿分享签名目录。

## 维护与测试

- `node tools/test-fetch.mjs` 运行离线探测测试。加参数 `./web` 可以用完整本地副本模拟 toy，验证逐文件 HTTP 下载、重试、修订变化、缺失、额外路径和错误摘要。不会请求线上游戏。
- [web.sha256](manifests/web.sha256) 固定原版 pre2，连入口也须一致。若 toy 上传版含额外包装或更新版网页，先检查差异与适配，再通过 PR 更新清单和相关测试。不要跳过校验或直接信任下载内容。
- [devices.json](manifests/devices.json) 仅保留旧版到 pre2 的 423 个新增设备 ID（顺序对应分面图集）和 104 个结构 ID。无需旧版游戏包。工具仅解析 content.js 数据，不执行下载的 JS。预生成的 GTNH 贴图和层数据随插件提供。单页夜港图鉴按系列归并为 184 组、740 个成员。
- [pins.json](manifests/pins.json) 固定 baseline/public 和 extensions 及预期 inject.js。上游四脚本为 3D 0.20.14、合成中心 1.8.0、GTOS+ 1.1.1、AI 0.2.11。更新时需同步调试补丁、清单及 Android 适配。AI 本地查询无需密钥，用户配置的在线密钥会保存在应用 localStorage。不要上传用户档案、签名文件或凭据。
- 本工程供本地自用。脚本许可见 [MIT](scripts-MIT.txt)。原版游戏、图标、GTNH 和其他模组贴图及素材归各自权利人，脚本许可不涵盖这些内容。
