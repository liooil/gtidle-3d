# GTOS 功能回归夹具

这些文件供 [gtos.rs](../../gtos.rs) 在隔离的临时目录中使用。每个 JSON 是一个独立场景的合成初始状态。文件前缀保留原有编号，测试之间不传递产物，也没有按编号续跑的约定。普通路线的验收起点和记录见[验收索引](../../../acceptance/README.md)。

| 场景 | 输入 |
| --- | --- |
| 双矿值守、热处理和铁产线 | `07-wafer`、`08-coolant`、`09-iron-start` |
| 洁净室、传送带、工作站和主机 | `09-frames`、`09-boards`、`09-transistors`、`09-workstation-feed`、`09-warm`、`09-mainframe-feed` |
| 冷却剂、冷冻机、内爆压缩与浇铸 | `09-sensors`、`10-frost-shift`、`10-freezer-build`、`10-imploder-build` |
| 化反、重型板、制导和工作台 | `10-refinery-still`、`10-refinery-third`、`10-guidance-plastic`、`10-optics-computer` |
| 发射台、火箭、重载与着陆 | `11-launch-fuel`、`11-launch-pad` |

多次重载的场景使用 `.txt`。每个 `# batch 离线秒数 名称` 标记一组输入，测试按组重新启动 CLI，通过 `--script` 提交，按需模拟离线间隔。单次输入使用 `.gtos`。测试专用时钟只在开发构建中启用。
