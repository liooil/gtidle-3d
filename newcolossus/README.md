# 放置格雷：新巨像 · pre2 打包

Windows x64 单文件和 Android APK 共用一套网页与四个脚本。默认来源是 [bilibili toy](https://www.bilibili.com/toy/GTIdle/)。网页本体、下载缓存、签名身份和构建产物不入库。请在本目录运行以下命令。

## 何时会构建

[New Colossus portable builds](../.github/workflows/newcolossus.yml) 在相关 PR、master 上相关文件变更、每周一 05:23 UTC 或手动运行时检测网页。使用 Actions 页的 Run workflow 可即时复查。默认只上传两个短期构建产物。

1. source 解析 wrapper 中的 GTIdle iframe，根据实际 script 引用区分旧版和 pre2。旧版单文件 script.js 会输出版本、修订目录和“等待 toy 更新”，成功结束，不启动打包。网络错误、未知页面或 pre2 入口摘要漂移会报错，避免把抓取失败误报成旧版。
2. desktop 和 android 在独立 Windows runner 上复查同一修订，分别下载清单中的 7,172 个文件并核对 SHA-256。下载最多六路并发，临时网络错误重试，全部匹配后才移入 web/。远端静态网站没有目录清单，无法枚举未引用的额外文件。只取已列出的路径，校验本地目录或 ZIP 时拒绝缺少、多出和内容变更。
3. 两个任务分别运行 prepare 并核验注入脚本，再打包。产物 newcolossus-desktop、newcolossus-android 各含一个程序、SHA256SUMS.txt 和 release.json，保留五天。没有安装包或单独的网页缓存。程序本身内嵌网页，请注意公开仓库的构建产物可被下载。
4. 仅在本仓库推送形如 `newcolossus-v2026.12.28` 的日期标签，或从 master 手动运行且勾选 release 时，才会核验两份程序和摘要，合并清单并创建 GitHub 预发布。手动运行默认不发布，日期使用香港时间，可填 date_version（YYYY.MM.DD）。已存在的手动发布标签不会被覆盖。若标签触发时源未就绪，更新后可重跑该次工作流。发布前需先取得分发许可。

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
npm ci
node tools/prepare.mjs
cargo build --release --locked --manifest-path src-tauri/Cargo.toml
npm run tauri -- build --no-bundle
python -X utf8 android/build.py
$env:NC_VERSION = '2026.12.28'
node tools/package-release.mjs
```

单独构建一个平台时用 `node tools/package-release.mjs desktop` 或 `node tools/package-release.mjs android`。dist/ 内按 `放置格雷：新巨像-v1.0.0-pre2-YYYY.MM.DD-Windows-x64.exe` 和 `…-Android.apk` 命名。本地自签身份位于 .work/android6，受当前 Windows 用户保护。CI 每次使用临时身份，跨次 APK 可能无法覆盖安装，卸载前先导出存档。Windows 版默认保存到 AppData，--portable 使用同级 UserData。Android 快照位于应用私有目录。两个平台通过 JSON 导入导出交换进度。

## 维护与测试

- `node tools/test-fetch.mjs` 运行离线探测测试。加参数 `./web` 可以用完整本地副本模拟 toy，验证逐文件 HTTP 下载、重试、修订变化、缺失、额外路径和错误摘要。不会请求线上游戏。
- [web.sha256](manifests/web.sha256) 固定原版 pre2，连入口也须一致。若 toy 上传版含额外包装或更新版网页，先检查差异与适配，再通过 PR 更新清单和相关测试。不要跳过校验或直接信任下载内容。
- [devices.json](manifests/devices.json) 仅保留旧版到 pre2 的 423 个新增设备 ID（顺序对应分面图集）和 104 个结构 ID。无需旧版游戏包。工具仅解析 content.js 数据，不执行下载的 JS。预生成的 GTNH 贴图和层数据随插件提供。单页夜港图鉴按系列归并为 184 组、740 个成员。
- [pins.json](manifests/pins.json) 固定 baseline/public 和 extensions 及预期 inject.js。上游四脚本为 3D 0.20.14、合成中心 1.8.0、GTOS+ 1.1.1、AI 0.2.11。更新时需同步调试补丁、清单及 Android 适配。AI 本地查询无需密钥，用户配置的在线密钥会保存在应用 localStorage。不要上传用户档案、签名文件或凭据。
- 本工程供本地自用。脚本许可见 [MIT](scripts-MIT.txt)。原版游戏、图标、GTNH 和其他模组贴图及素材归各自权利人，脚本许可不涵盖这些内容。
