/** 隔离前缀 gt3d-* 的内联样式，避免污染宿主 GTIdle 的 CSS */
export const USERSCRIPT_CSS = `
.gt3d-holo:not([hidden]) { position:absolute; z-index:65; left:50%; transform:translateX(-50%); bottom:12px; width:min(430px,94%); box-sizing:border-box; display:grid; grid-template-columns:1fr auto auto; gap:6px; align-items:center; background:#101c27f5; color:#edf5ff; border:1px solid #58dca2; padding:10px 12px; border-radius:8px; font-size:13px; box-shadow:0 5px 20px #0006; }
.gt3d-holo output { grid-column:1/-1; max-height:72px; overflow:auto; color:#72efbb; overflow-wrap:anywhere; }
.gt3d-holo[data-state=missing] output { color:#ffd065; }
.gt3d-holo[data-state=conflict] output { color:#ff9583; }
.gt3d-holo small { grid-column:1/-1; color:#b3c6d9; font-size:11px; }
.gt3d-holo button.gt3d-btn { min-height:34px; padding:4px 8px; }
.gt3d-holo button:disabled { opacity:.45; cursor:not-allowed; }
/* 独立版不能给按钮套用 .gtos-launch，否则会同时触发宿主命令行。 */
#app .topbar .gt3d-actions { display: flex; align-items: center; gap: inherit; }
#app .topbar .gt3d-actions button {
  padding: 6px 11px; min-height: 34px; font: 700 14px/1.2 monospace; letter-spacing: .06em;
}
#app .topbar .stats:has(.gt3d-actions) { gap: 8px; white-space: nowrap; }
@media (max-width: 760px) {
  #app .topbar:has(.gt3d-actions) { padding-inline: 10px; gap: 6px; }
  #app .topbar .stats:has(.gt3d-actions) { gap: 5px; }
  #app .topbar .stats:has(.gt3d-actions) :is(.gtos-launch, .gt3d-actions button) { padding-inline: 6px; letter-spacing: 0; }
}
@media (max-width: 440px) {
  #app .topbar:has(.gt3d-actions) .mobile-brand span,
  #app .topbar .stats:has(.gt3d-actions) .gtag-launch-btn kbd { display: none; }
}
.gt3d-dock {
  position: fixed;
  right: 18px;
  bottom: 18px;
  z-index: 99990;
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.gt3d-fab {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 9px 14px;
  border-radius: 999px;
  border: 1px solid #3c4d60;
  background: linear-gradient(180deg, #1b2430, #121820);
  color: #eef3fa;
  font: 600 13px/1 system-ui, "Segoe UI", "Microsoft YaHei", sans-serif;
  cursor: pointer;
  box-shadow: 0 8px 24px rgba(0,0,0,0.55);
  transition: transform 0.12s, border-color 0.12s, background 0.12s;
}
.gt3d-fab:hover {
  transform: translateY(-1px);
  border-color: #e0a13c;
  background: linear-gradient(180deg, #243040, #171f2a);
}
.gt3d-fab.boost-on {
  border-color: #4fc98a;
  background: linear-gradient(180deg, #173026, #10201a);
  color: #c8f7dc;
}
.gt3d-fab b { color: #e0a13c; }
.gt3d-fab.boost-on b { color: #4fc98a; }
.gt3d-fab kbd {
  font: 10px ui-monospace, Consolas, monospace;
  color: #8b98aa;
  border: 1px solid #324050;
  border-radius: 4px;
  padding: 1px 4px;
}

.gt3d-shell {
  position: fixed;
  inset: 0;
  z-index: 99995;
  display: none;
  grid-template-columns: 1fr 310px;
  grid-template-rows: 44px 1fr 56px;
  grid-template-areas:
    "top top"
    "stage right"
    "bottom bottom";
  background: #0b0d10;
  color: #d6dce6;
  font: 13px/1.45 system-ui, "Segoe UI", "Microsoft YaHei", sans-serif;
  user-select: none;
}
.gt3d-shell.open { display: grid; }
.gt3d-shell * { box-sizing: border-box; }

.gt3d-top {
  grid-area: top;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 14px;
  background: linear-gradient(180deg, #161b22, #101419);
  border-bottom: 1px solid #262d38;
}
.gt3d-brand { font-weight: 700; letter-spacing: 0.1em; font-size: 14px; color: #eef2f8; }
.gt3d-brand span { color: #e0a13c; }
.gt3d-ver-btn {
  font: 600 11px/1 ui-monospace, Consolas, monospace;
  color: #9fb2c8;
  background: #141c26;
  border: 1px solid #2e3b4c;
  border-radius: 999px;
  padding: 4px 8px;
  cursor: pointer;
  transition: border-color 0.12s, color 0.12s, background 0.12s;
}
.gt3d-ver-btn:hover { color: #ffcf70; border-color: #e0a13c; background: #1c2734; }
.gt3d-cl-mask {
  position: fixed;
  inset: 0;
  z-index: 100020;
  display: none;
  align-items: center;
  justify-content: center;
  background: rgba(6, 9, 14, 0.62);
  backdrop-filter: blur(2px);
}
.gt3d-cl-mask.open { display: flex; }
.gt3d-cl-dialog {
  width: min(560px, calc(100vw - 36px));
  max-height: min(76vh, 660px);
  display: flex;
  flex-direction: column;
  background: #12171f;
  color: #d6dce6;
  border: 1px solid #354457;
  border-radius: 8px;
  box-shadow: 0 20px 52px rgba(0, 0, 0, 0.72);
  overflow: hidden;
}
.gt3d-cl-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  background: #171e28;
  border-bottom: 1px solid #263140;
}
.gt3d-cl-head strong { font-size: 14px; color: #f0f4fa; }
.gt3d-cl-body {
  padding: 12px 16px 14px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.gt3d-cl-entry {
  padding: 10px 12px;
  border-radius: 6px;
  background: #0e131a;
  border: 1px solid #232d3b;
}
.gt3d-cl-entry.current { border-color: #e0a13c; background: #151b24; }
.gt3d-cl-ver-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
}
.gt3d-cl-ver { font: 700 13px/1 ui-monospace, Consolas, monospace; color: #f0c068; }
.gt3d-cl-cur { font: 600 10px/1 system-ui, sans-serif; padding: 2px 6px; border-radius: 999px; background: rgba(224,161,60,0.18); border: 1px solid #e0a13c; color: #ffd480; }
.gt3d-cl-date { margin-left: auto; font: 11px ui-monospace, Consolas, monospace; color: #7e8b9e; }
.gt3d-cl-list { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 4px; font-size: 12.5px; line-height: 1.5; color: #cfd7e3; }
.gt3d-stat {
  font: 11.5px ui-monospace, Consolas, monospace;
  color: #8994a5;
  padding: 3px 8px;
  border: 1px solid #262d38;
  border-radius: 4px;
  background: #0e1216;
}
.gt3d-stat b { color: #e2e8f0; }
.gt3d-spacer { flex: 1; }

.gt3d-btn {
  font: inherit;
  font-size: 12px;
  color: #d6dce6;
  background: #1b212a;
  border: 1px solid #2a3340;
  border-radius: 4px;
  padding: 4px 10px;
  cursor: pointer;
}
.gt3d-dim-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.gt3d-dim-btn .tab-item-icon,
.gt3d-dim-btn img,
.gt3d-dim-btn svg {
  width: 16px;
  height: 16px;
  flex: none;
  image-rendering: pixelated;
}
.gt3d-btn:hover { background: #242d39; border-color: #3f4e60; }
.gt3d-btn.active { background: #293848; border-color: #e0a13c; color: #fff; }
.gt3d-btn.ov-active { background: #233344; border-color: #4aa8d8; color: #e8f6ff; }
.gt3d-btn.danger { border-color: #633131; color: #f2a8a8; }
.gt3d-btn.danger:hover { background: #3b1c1c; }
.gt3d-shell kbd {
  font: 10px ui-monospace, Consolas, monospace;
  color: #8793a4;
  border: 1px solid #2e3947;
  border-radius: 3px;
  padding: 0 3px;
  margin-left: 3px;
}

.gt3d-right {
  grid-area: right;
  background: #14181e;
  border-left: 1px solid #262d38;
  overflow-y: auto;
  padding: 10px;
}
.gt3d-title {
  font-size: 10.5px;
  letter-spacing: 0.16em;
  color: #7e8798;
  text-transform: uppercase;
  margin: 4px 0 7px;
}

/* ── 左上角可折叠半透明悬浮小地图 ── */
.gt3d-map-card {
  position: absolute;
  left: 12px;
  top: 12px;
  z-index: 12;
  background: rgba(14, 19, 25, 0.88);
  border: 1px solid #2e3b4b;
  border-radius: 6px;
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.5);
  overflow: hidden;
  width: 184px;
}
.gt3d-map-card.collapsed { width: auto; }
.gt3d-map-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 8px;
  background: rgba(22, 29, 38, 0.9);
  border-bottom: 1px solid #26313e;
  font-size: 11px;
  color: #9aa7b8;
}
.gt3d-map-card.collapsed .gt3d-map-head { border-bottom: none; }
.gt3d-map-card.collapsed .gt3d-map-body { display: none; }
.gt3d-map-body { padding: 6px; }
.gt3d-minimap {
  display: block;
  width: 170px;
  height: 170px;
  border: 1px solid #242e3a;
  border-radius: 4px;
  background: #080a0d;
  cursor: pointer;
}

/* ── 顶栏紧凑机器搜索 + 按需下拉结果 ── */
.gt3d-top-search {
  position: relative;
  display: flex;
  align-items: center;
  gap: 5px;
  width: 220px;
}
.gt3d-search-drop {
  position: absolute;
  left: 0;
  top: calc(100% + 6px);
  width: 280px;
  max-height: 320px;
  overflow-y: auto;
  z-index: 40;
  background: rgba(17, 22, 29, 0.98);
  border: 1px solid #354456;
  border-radius: 6px;
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.65);
  padding: 6px;
  display: none;
  flex-direction: column;
  gap: 4px;
}
.gt3d-search-drop.open { display: flex; }

/* ── 顶栏「诊断」角标与悬浮二级诊断面板 ── */
.gt3d-diag-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  margin-left: 5px;
  border-radius: 999px;
  background: #d9822b;
  color: #111;
  font: 700 10px/1 ui-monospace, Consolas, monospace;
}
.gt3d-diag-badge:empty { display: none; }
.gt3d-diag {
  position: absolute;
  right: 12px;
  top: 12px;
  z-index: 24;
  width: 340px;
  max-height: calc(100% - 28px);
  background: rgba(17, 22, 29, 0.96);
  border: 1px solid #354558;
  border-radius: 7px;
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.68);
  display: none;
  flex-direction: column;
  overflow: hidden;
}
.gt3d-diag.open { display: flex; }
.gt3d-diag-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  background: #18202a;
  border-bottom: 1px solid #273240;
}
.gt3d-diag-head strong { font-size: 13px; color: #eef3fa; margin-right: auto; }
.gt3d-diag-tabs {
  display: flex;
  gap: 4px;
  padding: 6px 8px;
  background: #12171e;
  border-bottom: 1px solid #242d38;
}
.gt3d-diag-tabs .gt3d-btn { flex: 1; padding: 3px 6px; font-size: 11.5px; text-align: center; }
.gt3d-diag-body {
  padding: 8px 10px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.gt3d-diag-group {
  font-size: 11px;
  font-weight: 600;
  color: #9aa7b8;
  margin: 4px 0 2px;
  display: flex;
  justify-content: space-between;
}
.gt3d-build {
  position: absolute;
  top: 12px;
  right: 12px;
  width: 400px;
  max-width: calc(100% - 24px);
  max-height: calc(100% - 24px);
  z-index: 26;
  background: #141921;
  border: 1px solid #2d3846;
  border-radius: 6px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.68);
  display: none;
  flex-direction: column;
  overflow: hidden;
}
.gt3d-build.open { display: flex; }
.gt3d-build .gt3d-diag-head { cursor: move; flex: none; }
.gt3d-build .gt3d-diag-body { min-height: 0; }
.gt3d-panel-toolbar select { max-width: 28%; min-width: 0; font-size: 12px; }
.gt3d-build-card, .gt3d-diag-body > .gt3d-diag-tabs { flex: none; }
.gt3d-build-card .gt3d-btn:disabled { opacity: .5; cursor: not-allowed; }
.gt3d-confirm-box { max-height: 85dvh; overflow-y: auto; }
.gt3d-confirm-box .gt3d-loss { color: #ff948e; font-weight: bold; }
.gt3d-panel-toolbar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  background: #10151c;
  border-bottom: 1px solid #242d38;
}
.gt3d-panel-toolbar .gt3d-search { flex: 1; min-width: 0; }
.gt3d-chk-toggle {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  color: #aebcd0;
  white-space: nowrap;
  cursor: pointer;
  user-select: none;
}
.gt3d-card-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.gt3d-build-card {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 7px 9px;
  border-radius: 5px;
  background: #10151c;
  border: 1px solid #263140;
}
.gt3d-build-card.ready { border-color: #2f5e48; }
.gt3d-build-card-top {
  display: flex;
  align-items: center;
  gap: 8px;
}
.gt3d-build-card-top img { width: 24px; height: 24px; image-rendering: pixelated; flex: none; }
.gt3d-build-card-meta { flex: 1; min-width: 0; }
.gt3d-build-card-name { font-size: 12.5px; font-weight: 600; color: #eef4fc; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.gt3d-build-card-sub { font-size: 11px; color: #8c9cb2; margin-top: 1px; }
.gt3d-build-card-acts { display: flex; align-items: center; gap: 4px; flex: none; }
.gt3d-build-ings { display: flex; flex-wrap: wrap; gap: 4px; }
.gt3d-ing-chip {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1px 5px;
  border-radius: 3px;
  font-size: 10.5px;
  background: #18212c;
  border: 1px solid #2b3848;
  color: #cbd7e6;
}
.gt3d-ing-chip.ok { border-color: #2b5944; color: #9de8c0; }
.gt3d-ing-chip.lack { border-color: #6b2f35; color: #f6a4aa; }
.gt3d-ing-chip img { width: 14px; height: 14px; image-rendering: pixelated; }
.gt3d-item.err { border-left-color: #e05a5a; }
.gt3d-item.paused { border-left-color: #798da6; }
.gt3d-hint { font-size: 11px; color: #6c7686; margin: 5px 0 10px; }

.gt3d-list { display: flex; flex-direction: column; gap: 5px; }
.gt3d-item {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 5px 7px;
  border-radius: 3px;
  background: #191f27;
  border-left: 2px solid #4aa8d8;
  font-size: 11.5px;
  cursor: pointer;
}
.gt3d-item.warn { border-left-color: #e0a13c; }
.gt3d-item:hover { background: #212a36; }
.gt3d-item .cnt { margin-left: auto; font: 10.5px ui-monospace, Consolas, monospace; color: #8c98a8; }

.gt3d-stage {
  grid-area: stage;
  position: relative;
  overflow: hidden;
  background: radial-gradient(circle at 50% 40%, #141a22 0%, #080a0d 78%);
  transition: background 0.35s ease;
}
/* ── 维度专属大气背景图（透明 WebGL2 画布自然透出：主世界 MC 空岛蓝天白云 + 昼夜/天气联动 / 下界熔岩余烬 / 花园正午草坪晴空 / 末地紫雾虚空 / 月球星海） ── */
.gt3d-stage[data-dim-biome="overworld"] {
  /* MC 原版空岛白昼天空：顶部清透天蓝 #78a7ff → 地平线淡青雾 #c6e2ff + 方块白云层 + 下方空岛淡雾虚空 */
  background:
    /* MC 风格像素方形太阳（右上高空） */
    linear-gradient(135deg, rgba(255, 252, 214, 0.92), rgba(255, 240, 168, 0.85)) 84% 11% / 44px 44px no-repeat,
    radial-gradient(circle 120px at 84% 12%, rgba(255, 248, 200, 0.42) 0%, rgba(255, 244, 184, 0) 72%),
    /* MC 方块状平流白云（多层扁平方块云带） */
    linear-gradient(180deg, rgba(255, 255, 255, 0.82), rgba(235, 246, 255, 0.62)) 14% 16% / 138px 22px no-repeat,
    linear-gradient(180deg, rgba(255, 255, 255, 0.72), rgba(235, 246, 255, 0.52)) 19% 19% / 84px 16px no-repeat,
    linear-gradient(180deg, rgba(255, 255, 255, 0.78), rgba(235, 246, 255, 0.56)) 58% 12% / 168px 24px no-repeat,
    linear-gradient(180deg, rgba(255, 255, 255, 0.62), rgba(226, 242, 255, 0.42)) 66% 15% / 96px 15px no-repeat,
    linear-gradient(180deg, rgba(255, 255, 255, 0.52), rgba(226, 242, 255, 0.30)) 86% 29% / 124px 18px no-repeat,
    linear-gradient(180deg, rgba(255, 255, 255, 0.38), rgba(220, 238, 255, 0.16)) 8% 38% / 110px 14px no-repeat,
    /* 空岛经典天际线：上亮天蓝 → 中部地平线白蓝雾 → 底部微深空岛下方大气雾 */
    linear-gradient(180deg, #689ef5 0%, #86b9fb 34%, #b5d9fc 58%, #cde6fd 72%, #9dc3e8 88%, #779ec7 100%);
}
.gt3d-stage[data-dim-biome="overworld"][data-sky-phase="sunset"] {
  /* 日出/黄昏 MC 空岛暖橘晚霞 */
  background:
    linear-gradient(135deg, rgba(255, 214, 138, 0.92), rgba(255, 146, 82, 0.85)) 84% 24% / 44px 44px no-repeat,
    radial-gradient(ellipse 68% 36% at 84% 28%, rgba(255, 152, 84, 0.45) 0%, rgba(255, 120, 68, 0) 72%),
    linear-gradient(180deg, rgba(255, 218, 186, 0.62), rgba(255, 174, 132, 0.38)) 18% 18% / 140px 20px no-repeat,
    linear-gradient(180deg, rgba(255, 212, 178, 0.56), rgba(255, 166, 124, 0.32)) 60% 14% / 160px 22px no-repeat,
    linear-gradient(180deg, #4b6cb0 0%, #7d7eb2 32%, #d8967c 62%, #f0b27a 78%, #6d617a 100%);
}
.gt3d-stage[data-dim-biome="overworld"][data-sky-phase="night"] {
  /* MC 空岛午夜星空 + 方形银月 */
  background:
    linear-gradient(135deg, rgba(236, 244, 255, 0.92), rgba(188, 208, 238, 0.82)) 82% 14% / 36px 36px no-repeat,
    radial-gradient(circle 100px at 82% 15%, rgba(180, 212, 255, 0.22) 0%, rgba(140, 180, 240, 0) 70%),
    radial-gradient(circle at 12% 14%, rgba(255,255,255,0.85) 1px, transparent 1.6px),
    radial-gradient(circle at 26% 24%, rgba(220,236,255,0.75) 1px, transparent 1.5px),
    radial-gradient(circle at 44% 10%, rgba(255,255,255,0.8) 1.2px, transparent 1.8px),
    radial-gradient(circle at 63% 19%, rgba(210,230,255,0.75) 1px, transparent 1.5px),
    radial-gradient(circle at 74% 8%, rgba(255,255,255,0.85) 1px, transparent 1.6px),
    radial-gradient(circle at 91% 32%, rgba(220,236,255,0.7) 1px, transparent 1.5px),
    linear-gradient(180deg, #0b1428 0%, #101e3b 48%, #182b4d 76%, #0c1629 100%);
}
.gt3d-stage[data-dim-biome="overworld"][data-sky-weather="rain"] {
  /* 阴雨天：仅让天空背景转为铅灰厚云，不对整块 .gt3d-stage（含机器/UI）套 filter，避免画面发灰雾蒙蒙 */
  background:
    linear-gradient(180deg, rgba(162, 178, 198, 0.42), rgba(118, 134, 156, 0.24)) 12% 14% / 170px 26px no-repeat,
    linear-gradient(180deg, rgba(150, 168, 188, 0.38), rgba(108, 124, 146, 0.22)) 54% 10% / 210px 28px no-repeat,
    linear-gradient(180deg, rgba(138, 156, 178, 0.34), rgba(96, 114, 136, 0.18)) 82% 22% / 150px 22px no-repeat,
    linear-gradient(180deg, #4b5d73 0%, #5c7088 38%, #6d8199 68%, #4c5e74 100%);
}
.gt3d-stage[data-dim-biome="overworld"][data-sky-weather="rain"][data-sky-phase="night"] {
  background:
    linear-gradient(180deg, #0b1220 0%, #131e30 48%, #18263b 76%, #0c1422 100%);
}
.gt3d-stage[data-dim-biome="overworld"][data-sky-weather="thunder"] {
  background:
    linear-gradient(180deg, rgba(120, 136, 158, 0.36), rgba(76, 90, 112, 0.22)) 16% 12% / 190px 28px no-repeat,
    linear-gradient(180deg, rgba(110, 126, 148, 0.34), rgba(68, 82, 104, 0.20)) 60% 10% / 220px 30px no-repeat,
    linear-gradient(180deg, #2b3749 0%, #37465c 42%, #44566e 72%, #283344 100%);
}
.gt3d-stage[data-dim-biome="overworld"][data-sky-weather="thunder"][data-sky-phase="night"] {
  background:
    linear-gradient(180deg, #080d18 0%, #0f1828 52%, #152136 78%, #070c16 100%);
}
.gt3d-stage[data-dim-biome="overworld"][data-sky-weather="snow"] {
  background:
    linear-gradient(180deg, rgba(242, 248, 255, 0.72), rgba(210, 224, 240, 0.42)) 16% 14% / 170px 24px no-repeat,
    linear-gradient(180deg, rgba(238, 246, 255, 0.68), rgba(202, 218, 236, 0.38)) 58% 12% / 195px 26px no-repeat,
    linear-gradient(180deg, #7f97b5 0%, #9ab2cc 44%, #b5cae0 74%, #7b93ae 100%);
}
.gt3d-stage[data-dim-biome="overworld"][data-sky-weather="snow"][data-sky-phase="night"] {
  background:
    linear-gradient(180deg, #101b30 0%, #182742 52%, #223554 78%, #0e182b 100%);
}
.gt3d-stage[data-dim-biome="overworld"][data-sky-weather="thunder"]::after {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 3;
  background: rgba(216, 236, 255, 0.9);
  opacity: 0;
  animation: gt3d-lightning 11s infinite;
}
@keyframes gt3d-lightning {
  0%, 93%, 95.5%, 97.5%, 100% { opacity: 0; }
  94% { opacity: 0.14; }
  96.5% { opacity: 0.08; }
}
.gt3d-stage[data-dim-biome="nether"] {
  background:
    radial-gradient(ellipse 60% 34% at 50% 88%, rgba(255, 118, 36, 0.34) 0%, rgba(180, 40, 16, 0.14) 48%, rgba(40, 8, 8, 0) 78%),
    radial-gradient(ellipse 46% 28% at 18% 22%, rgba(215, 62, 34, 0.22) 0%, rgba(80, 12, 10, 0) 72%),
    radial-gradient(ellipse 50% 30% at 84% 26%, rgba(255, 140, 48, 0.16) 0%, rgba(60, 10, 10, 0) 72%),
    linear-gradient(180deg, #2a0a0b 0%, #1d0708 52%, #130405 100%);
}
.gt3d-stage[data-dim-biome="garden"] {
  background:
    radial-gradient(circle 180px at 82% 14%, rgba(255, 248, 198, 0.46) 0%, rgba(255, 232, 148, 0.14) 46%, rgba(255, 232, 148, 0) 78%),
    radial-gradient(ellipse 52% 20% at 24% 18%, rgba(255, 255, 255, 0.32) 0%, rgba(255, 255, 255, 0) 72%),
    radial-gradient(ellipse 42% 16% at 62% 24%, rgba(255, 255, 255, 0.24) 0%, rgba(255, 255, 255, 0) 70%),
    linear-gradient(180deg, #4fa4e8 0%, #7bc4f2 42%, #4a8e7a 82%, #244a42 100%);
}
.gt3d-stage[data-dim-biome="end"] {
  background:
    radial-gradient(ellipse 64% 40% at 32% 24%, rgba(154, 92, 236, 0.24) 0%, rgba(80, 34, 136, 0) 70%),
    radial-gradient(ellipse 54% 36% at 76% 74%, rgba(196, 130, 255, 0.18) 0%, rgba(64, 24, 110, 0) 70%),
    radial-gradient(circle at 20% 40%, rgba(255,255,255,0.65) 1px, transparent 1.5px),
    radial-gradient(circle at 72% 18%, rgba(232,210,255,0.6) 1px, transparent 1.5px),
    linear-gradient(180deg, #170c26 0%, #0d0718 56%, #07030e 100%);
}
.gt3d-stage[data-dim-biome="moon"] {
  background:
    radial-gradient(circle at 14% 18%, rgba(255,255,255,0.8) 1px, transparent 1.8px),
    radial-gradient(circle at 38% 12%, rgba(210,232,255,0.7) 1px, transparent 1.6px),
    radial-gradient(circle at 76% 22%, rgba(255,255,255,0.75) 1.2px, transparent 2px),
    radial-gradient(circle at 86% 64%, rgba(190,220,255,0.6) 1px, transparent 1.6px),
    radial-gradient(ellipse 56% 32% at 62% 28%, rgba(84, 124, 198, 0.16) 0%, rgba(20, 30, 56, 0) 72%),
    linear-gradient(180deg, #060912 0%, #090d1a 55%, #04060c 100%);
}
.gt3d-gl { display: block; width: 100%; height: 100%; touch-action: none; -webkit-user-select: none; user-select: none; }
.gt3d-mob-only { display: none; }
.gt3d-mob-sheet-bar { display: none; }
.gt3d-labels {
  position: absolute;
  inset: 0;
  pointer-events: none;
  overflow: hidden;
  z-index: 4;
}
.gt3d-tag {
  position: absolute;
  left: 0;
  top: 0;
  transform: translate(-50%, -100%);
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 6px;
  border-radius: 3px;
  background: rgba(11, 15, 20, 0.84);
  border: 1px solid rgba(90, 114, 142, 0.55);
  color: #e6edf7;
  font: 11px/1.35 system-ui, "Segoe UI", "Microsoft YaHei", sans-serif;
  white-space: nowrap;
  text-shadow: 0 1px 2px #000;
  will-change: transform;
}
.gt3d-tag.named {
  border-color: rgba(224, 161, 60, 0.78);
  color: #ffe8b5;
}
.gt3d-tag.portal {
  border-color: #a78bfa;
  background: rgba(24, 14, 42, 0.90);
  color: #efe5ff;
}
.gt3d-tag.portal.garden {
  border-color: #4fc98a;
  background: rgba(12, 34, 24, 0.90);
  color: #c8ffe1;
}
.gt3d-tag.selected {
  border-color: #79e6ff;
  background: rgba(16, 36, 48, 0.94);
  z-index: 2;
}
.gt3d-tag .tid {
  font: 10px/1.2 ui-monospace, Consolas, monospace;
  color: #8cb2d8;
}
.gt3d-zone-tag {
  position: absolute;
  left: 0;
  top: 0;
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(12, 16, 23, 0.88);
  border: 1.5px solid var(--zc, #65c7b6);
  color: #edf3fc;
  font: 600 11.5px/1.35 system-ui, "Segoe UI", "Microsoft YaHei", sans-serif;
  white-space: nowrap;
  cursor: pointer;
  box-shadow: 0 3px 10px rgba(0, 0, 0, 0.55);
  transition: background 0.12s, box-shadow 0.12s;
  will-change: transform;
  z-index: 5;
}
.gt3d-zone-tag:hover {
  background: rgba(24, 32, 44, 0.96);
  box-shadow: 0 0 0 2px var(--zc, #65c7b6), 0 4px 12px rgba(0, 0, 0, 0.65);
}
.gt3d-zone-tag.selected {
  background: var(--zc, #65c7b6);
  color: #0b0f14;
  text-shadow: none;
  box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.7), 0 4px 14px rgba(0, 0, 0, 0.65);
  z-index: 6;
}
.gt3d-zone-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--zc, #65c7b6);
  flex: none;
}
.gt3d-zone-tag.selected .gt3d-zone-dot { background: #0b0f14; }
.gt3d-zone-cnt { font: 600 10.5px ui-monospace, Consolas, monospace; opacity: 0.78; }
.gt3d-marquee {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: none;
  pointer-events: none;
  z-index: 15;
  overflow: visible;
}
.gt3d-marquee.open { display: block; }
.gt3d-marquee polygon {
  fill: rgba(224, 161, 60, 0.18);
  stroke: #ffd166;
  stroke-width: 1.8;
  stroke-dasharray: 6 4;
  vector-effect: non-scaling-stroke;
}
.gt3d-marquee.chunk-mode polygon {
  fill: rgba(82, 217, 245, 0.20);
  stroke: #52d9f5;
}
.gt3d-group-form {
  display: flex;
  flex-direction: column;
  gap: 7px;
  margin: 6px 0;
  padding: 8px;
  border-radius: 5px;
  background: #0e131a;
  border: 1px solid #263140;
}
.gt3d-group-form-row {
  display: flex;
  align-items: center;
  gap: 6px;
}
.gt3d-group-form input[type="text"] {
  flex: 1;
  min-width: 0;
  background: #0a0e13;
  color: #eef4fc;
  border: 1px solid #3c4d62;
  border-radius: 4px;
  padding: 4px 7px;
  font: 12px/1.3 system-ui, "Segoe UI", "Microsoft YaHei", sans-serif;
  outline: none;
}
.gt3d-group-form input[type="text"]:focus { border-color: #e0a13c; }
.gt3d-group-form input[type="color"] {
  width: 30px;
  height: 26px;
  padding: 1px;
  border: 1px solid #3c4d62;
  border-radius: 4px;
  background: #0a0e13;
  cursor: pointer;
}
.gt3d-color-swatches {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}
.gt3d-swatch {
  width: 18px;
  height: 18px;
  border-radius: 4px;
  border: 1.5px solid rgba(255, 255, 255, 0.25);
  cursor: pointer;
  padding: 0;
}
.gt3d-swatch.active { border-color: #fff; box-shadow: 0 0 0 1.5px #e0a13c; }
.gt3d-group-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 7px;
  border-radius: 999px;
  border: 1px solid var(--zc, #65c7b6);
  background: rgba(20, 28, 38, 0.85);
  color: #edf3fc;
  font-size: 11.5px;
  cursor: pointer;
}
.gt3d-group-chip:hover { filter: brightness(1.18); }
.gt3d-badge {
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  top: 10px;
  padding: 3px 9px;
  border-radius: 3px;
  background: rgba(10, 12, 16, 0.78);
  border: 1px solid #2a3340;
  font-size: 11.5px;
  color: #a9b6c7;
  pointer-events: none;
}
.gt3d-toasts {
  position: absolute;
  right: 14px;
  bottom: 14px;
  display: flex;
  flex-direction: column;
  gap: 5px;
  align-items: flex-end;
  pointer-events: none;
}
.gt3d-toast {
  background: rgba(20, 25, 32, 0.95);
  border: 1px solid #2b3542;
  border-left: 3px solid #e0a13c;
  padding: 5px 11px;
  border-radius: 3px;
  font-size: 12px;
}
.gt3d-toast.ok { border-left-color: #4fc98a; }
.gt3d-toast.err { border-left-color: #e05a5a; }

.gt3d-bottom {
  grid-area: bottom;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 12px;
  background: #101419;
  border-top: 1px solid #262d38;
  overflow-x: auto;
}
.gt3d-group { display: flex; align-items: center; gap: 5px; flex: none; }
.gt3d-sep { width: 1px; height: 22px; background: #262d38; flex: none; }

.gt3d-sec { border-top: 1px solid #262d38; padding-top: 8px; margin-top: 8px; }
.gt3d-sec h4 { margin: 0 0 6px; font-size: 10.5px; letter-spacing: 0.14em; color: #7e8798; text-transform: uppercase; }
.gt3d-blueprint .gt3d-cuts:not([hidden]) { display: flex; gap: 4px; margin-bottom: 5px; }
.gt3d-blueprint .gt3d-cuts .gt3d-btn { flex: 1; min-width: 0; padding: 4px 2px; font-size: 12px; min-height: 30px; }
.gt3d-blueprint .gt3d-sub { white-space: normal; line-height: 1.5; }
@media (max-width: 820px) { .gt3d-blueprint .gt3d-cuts .gt3d-btn { min-height: 36px; } }
.gt3d-row { display: flex; justify-content: space-between; gap: 8px; font-size: 12px; padding: 2px 0; }
.gt3d-row span:last-child { font-family: ui-monospace, Consolas, monospace; color: #b9c3d1; }
.gt3d-wire {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 6px;
  background: #12171d;
  border: 1px solid #252d38;
  border-radius: 3px;
  font-size: 11.5px;
  cursor: pointer;
}
.gt3d-wire:hover { border-color: #4a6680; background: #18212b; }
.gt3d-wire-meta { flex: 1; min-width: 0; }
.gt3d-sub { font: 10.5px ui-monospace, Consolas, monospace; color: #7e8798; }
.gt3d-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin-top: 8px; }
.gt3d-actions .gt3d-btn { text-align: center; white-space: nowrap; }

/* ── 非遮罩可拖拽多实例节点窗体（支持同时打开多个机器/箱子并互相拖拽物品） ── */
.gt3d-win {
  position: absolute;
  z-index: 25;
  width: fit-content;
  min-width: 390px;
  max-width: min(520px, calc(100% - 24px));
  max-height: calc(100% - 28px);
  background: rgba(18, 23, 30, 0.96);
  border: 1px solid #344456;
  border-radius: 8px;
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.66);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  color: #dbe3ee;
}
.gt3d-win.focused {
  border-color: #6b8eb4;
  box-shadow: 0 18px 46px rgba(0, 0, 0, 0.78), 0 0 0 1px rgba(107, 142, 180, 0.25);
}
.gt3d-win-head {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 9px 12px;
  background: linear-gradient(180deg, #1d2530, #161d26);
  border-bottom: 1px solid #273240;
  cursor: move;
  user-select: none;
}
.gt3d-win-head img { width: 24px; height: 24px; image-rendering: pixelated; flex: none; pointer-events: none; }
.gt3d-win-title { font-size: 13.5px; font-weight: 650; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gt3d-win-mob-handle { display: none; }
.gt3d-win-acts { grid-template-columns: repeat(3, 1fr); margin-top: 0; }
.gt3d-win-body {
  padding: 10px 12px;
  overflow-y: auto;
  overflow-x: hidden;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.gt3d-meter { height: 7px; background: #0c1015; border: 1px solid #232c37; border-radius: 4px; overflow: hidden; margin-top: 4px; }
.gt3d-meter > i { display: block; height: 100%; background: linear-gradient(90deg, #4aa8d8, #7fd8ff); }
.gt3d-meter.energy > i { background: linear-gradient(90deg, #b873d4, #e1a8f5); }
.gt3d-slot-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(128px, 1fr)); gap: 6px; }
.gt3d-slot {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 7px;
  background: #0f141a;
  border: 1px solid #232c38;
  border-radius: 4px;
  font-size: 11.5px;
}
.gt3d-slot img { width: 18px; height: 18px; image-rendering: pixelated; flex: none; }
.gt3d-slot .sn { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gt3d-slot .sq { font: 11px ui-monospace, Consolas, monospace; color: #e0a13c; }
.gt3d-ports {
  --port-height: 31px;
  --port-in: #6ee2c1;
  --port-out: #ffb875;
  --port-box: #ffd083;
  --port-drop: #76caff;
  display: flex;
  flex-wrap: wrap;
  gap: 6px 18px;
  margin-top: 0;
}
.gt3d-ports h4 { flex-basis: 100%; margin: 0; }
.gt3d-port-group { display: flex; flex: 1 1 auto; align-items: flex-start; gap: 9px; min-width: 0; max-width: 100%; }
.gt3d-port-label {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: var(--port-height);
  color: var(--port-in);
  font-size: 12px;
  font-weight: 650;
  white-space: nowrap;
}
.gt3d-port-group[data-direction="out"] .gt3d-port-label { color: var(--port-out); }
.gt3d-ports svg { width: 15px; height: 15px; flex: none; pointer-events: none; }
.gt3d-port-list { display: flex; flex: 1 1 auto; flex-wrap: wrap; gap: 5px; min-width: 0; }
.gt3d-port-chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-width: min(52px, 100%);
  max-width: 100%;
  min-height: var(--port-height);
  padding: 4px 8px;
  font: 500 12px/1.35 system-ui, "Microsoft YaHei", sans-serif;
  white-space: normal;
  overflow-wrap: anywhere;
  border-radius: 5px;
  border: 1px solid #374659;
  background: #1a2330;
  color: #e3ebf6;
  cursor: pointer;
  touch-action: manipulation;
}
.gt3d-port-chip svg { color: var(--port-drop); }
.gt3d-port-chip[data-kind="item"] svg { color: var(--port-box); }
.gt3d-port-chip:hover { border-color: #8bb9e8; background: #26374a; color: #fff; }
.gt3d-port-chip:focus-visible { outline: 2px solid var(--port-in); outline-offset: 1px; }
.gt3d-port-chip:active { transform: translateY(1px); }
@media (max-width: 820px), (pointer: coarse) {
  .gt3d-ports { --port-height: 40px; }
  .gt3d-port-chip { font-size: 13px; }
}

/* ── MC 风格格子网格（用于双击弹窗、悬浮背包、右侧检查器可拖拽格） ── */
.gt3d-cell-grid {
  display: grid;
  grid-template-columns: repeat(9, 40px);
  gap: 4px;
  max-height: 236px;
  overflow-y: auto;
  overflow-x: hidden;
  scrollbar-gutter: stable;
  padding: 2px;
  width: fit-content;
}
.gt3d-cell-grid.compact {
  width: 100%;
  grid-template-columns: repeat(auto-fill, 40px);
  max-height: 196px;
}
.gt3d-cell {
  position: relative;
  width: 40px;
  height: 40px;
  padding: 2px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: #0d1218;
  border: 1px solid #2b3644;
  border-radius: 4px;
  cursor: default;
  user-select: none;
  touch-action: none;
}
.gt3d-cell.filled {
  cursor: grab;
  background: #141d26;
  border-color: #3b4b5e;
}
.gt3d-cell.filled:hover {
  border-color: #e0a13c;
  background: #1d2834;
}
.gt3d-cell.search-hit {
  border-color: #f3c452 !important;
  box-shadow: inset 0 0 0 1px #f3c452, 0 0 6px rgba(243, 196, 82, 0.35);
  background: #272214 !important;
}
.gt3d-cell.search-dim {
  opacity: 0.24;
}
.gt3d-cell.drop-over {
  border-color: #4fc98a !important;
  box-shadow: inset 0 0 0 1px #4fc98a;
  background: #193126 !important;
}
.gt3d-cell img {
  width: 28px;
  height: 28px;
  image-rendering: pixelated;
  pointer-events: none;
}
.gt3d-cell .cq {
  position: absolute;
  right: 2px;
  bottom: 0;
  font: 600 10px/1.1 ui-monospace, Consolas, monospace;
  color: #fff;
  text-shadow: 1px 1px 1px #000, -1px -1px 1px #000;
  pointer-events: none;
}
.gt3d-fluid-row {
  position: relative;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 5px 9px;
  min-height: 28px;
  border-radius: 4px;
  background: #0d141c;
  border: 1px solid #2d3d4f;
  font-size: 12px;
  margin-bottom: 5px;
}
.gt3d-fluid-row.compact {
  padding: 3px 7px;
  min-height: 24px;
  font-size: 11.5px;
  margin-bottom: 4px;
}
.gt3d-fluid-fill {
  position: absolute;
  inset: 0 auto 0 0;
  z-index: 0;
  opacity: 0.78;
  overflow: hidden;
  pointer-events: none;
  background: linear-gradient(90deg, #3576a8, #4ba3d8);
}
.gt3d-fluid-fill .fluid-surface-texture {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  image-rendering: pixelated;
}
.gt3d-fluid-row > span {
  position: relative;
  z-index: 1;
  color: #f4f8ff;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.92), 0 0 4px rgba(0, 0, 0, 0.75);
}
.gt3d-fluid-row > span:first-child {
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.gt3d-fluid-row > span:last-child {
  flex: none;
  font-family: ui-monospace, Consolas, monospace;
}
.gt3d-fluid-row.drop-over {
  border-color: #4fc98a;
  box-shadow: inset 0 0 0 1px #4fc98a;
}
.gt3d-sec-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
}
.gt3d-sec-head h4 { margin: 0; }

/* ── 悬浮背包抽屉（按 B 键开关） ── */
.gt3d-bag {
  position: absolute;
  left: 14px;
  bottom: 14px;
  z-index: 20;
  width: fit-content;
  max-width: calc(100% - 28px);
  background: rgba(18, 23, 30, 0.96);
  border: 1px solid #354558;
  border-radius: 7px;
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.65);
  display: none;
  flex-direction: column;
  overflow: hidden;
}
.gt3d-bag.open { display: flex; }
.gt3d-bag-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 10px;
  background: #18202a;
  border-bottom: 1px solid #273240;
  cursor: move;
}
.gt3d-bag-head strong { font-size: 12.5px; color: #eef3fa; }
.gt3d-bag-head .gt3d-btn { min-height: 0 !important; padding: 3px 7px !important; font-size: 11px; line-height: 1.25; }
.gt3d-bag-body {
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.gt3d-bag-trash {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  padding: 3px 7px;
  min-height: 0 !important;
  border-radius: 4px;
  border: 1px dashed #9a4b50;
  background: rgba(120, 34, 40, 0.18);
  color: #e8a7ab;
  font: 600 11px/1.25 system-ui, "Segoe UI", "Microsoft YaHei", sans-serif;
  white-space: nowrap;
  cursor: default;
  transition: border-color 0.12s, background 0.12s, color 0.12s, transform 0.1s;
}
.gt3d-bag-trash.drop-over {
  border-style: solid;
  border-color: #ff6b6b;
  background: rgba(210, 48, 56, 0.34);
  color: #fff;
  box-shadow: 0 0 0 2px rgba(255, 107, 107, 0.35);
}
.gt3d-fluid-wrap {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.gt3d-fluid-discard-btn {
  align-self: flex-start;
  padding: 2px 8px;
  font-size: 11px;
}
.gt3d-confirm-mask {
  position: fixed;
  inset: 0;
  z-index: 100025;
  display: none;
  align-items: center;
  justify-content: center;
  background: rgba(6, 9, 14, 0.65);
  backdrop-filter: blur(2px);
}
.gt3d-confirm-mask.open { display: flex; }
.gt3d-confirm-box {
  width: min(380px, calc(100vw - 32px));
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px 16px;
  border-radius: 8px;
  background: #141a23;
  color: #e2eaf6;
  border: 1px solid #4a5a70;
  box-shadow: 0 18px 46px rgba(0, 0, 0, 0.72);
}
.gt3d-confirm-box h3 { margin: 0; font-size: 14.5px; color: #fff; }
.gt3d-confirm-box p { margin: 0; font-size: 12.5px; color: #b7c3d4; line-height: 1.5; }
.gt3d-confirm-qty { display: flex; align-items: center; gap: 6px; }
.gt3d-confirm-qty input { flex: 1; }
.gt3d-confirm-acts { display: flex; justify-content: flex-end; gap: 8px; margin-top: 2px; }

/* ── 拖拽物品跟随浮标 ── */
.gt3d-drag-ghost {
  position: fixed;
  z-index: 100005;
  pointer-events: none;
  transform: translate(-50%, -50%);
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 8px;
  border-radius: 6px;
  background: rgba(15, 22, 30, 0.94);
  border: 1px solid #e0a13c;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.6);
  color: #eef4fc;
  font: 12px/1.2 system-ui, "Segoe UI", "Microsoft YaHei", sans-serif;
  white-space: nowrap;
}
.gt3d-drag-ghost.target-ok { border-color: #4fc98a; }
.gt3d-drag-ghost img { width: 24px; height: 24px; image-rendering: pixelated; }

/* ── 搜索框（与原版 2D 物品搜索 / 机器搜索双向同步） ── */
.gt3d-search-wrap {
  display: flex;
  align-items: center;
  gap: 5px;
}
.gt3d-search {
  flex: 1;
  min-width: 0;
  background: #0d1218;
  color: #e6eef8;
  border: 1px solid #2b3746;
  border-radius: 4px;
  padding: 4px 8px;
  font: 12px/1.3 system-ui, "Segoe UI", "Microsoft YaHei", sans-serif;
  outline: none;
}
.gt3d-search:focus { border-color: #e0a13c; }
.gt3d-search::placeholder { color: #677589; }
.gt3d-search-badge {
  font: 10.5px ui-monospace, Consolas, monospace;
  color: #f3c452;
  white-space: nowrap;
}
.gt3d-search-badge:empty { display: none; }
.gt3d-btn.qstack { border-color: #4b6b52; color: #b8f0c8; }
.gt3d-num-input {
  width: 64px;
  background: #0c1015;
  color: #eef3fa;
  border: 1px solid #2b3644;
  border-radius: 4px;
  padding: 2px 6px;
  font: 12px ui-monospace, Consolas, monospace;
}

/* ── 0 延迟增强悬浮提示（高于 3D 壳和弹窗，显示物品名、归仓主力箱与精准分堆按键） ── */
.gt3d-tip {
  position: fixed;
  z-index: 100010;
  pointer-events: none;
  max-width: 290px;
  padding: 7px 10px;
  border-radius: 6px;
  background: rgba(13, 18, 25, 0.96);
  border: 1px solid #485b70;
  box-shadow: 0 10px 26px rgba(0, 0, 0, 0.68);
  color: #edf3fc;
  font: 12px/1.45 system-ui, "Segoe UI", "Microsoft YaHei", sans-serif;
  display: none;
}
.gt3d-tip.show { display: block; }
.gt3d-tip-name { font-weight: 650; color: #fff; font-size: 12.5px; }
.gt3d-tip-qstack { margin-top: 3px; font-size: 11px; color: #7ee2a8; }
.gt3d-tip-keys { margin-top: 4px; font-size: 10.5px; color: #8c9ab0; border-top: 1px solid #222c38; padding-top: 4px; }

/* 机器订单：槽位按钮保持固定，只有选中的一行展示配方。 */
.gt3d-orders {
  --oq-bg: #111923; --oq-line: #324052; --oq-sub: #adbdcf; --oq-accent: #77dcc2;
  --oq-hot: #ffd184; --oq-selected: #1b3038; --oq-danger: #ffaba3; --oq-hit: 30px;
  margin-top: 7px; background: var(--oq-bg); border: 1px solid var(--oq-line);
  border-radius: 6px; font-size: 12px; line-height: 1.45; overflow-wrap: anywhere;
}
html[data-ui-theme="ae"] .gt3d-orders {
  --oq-bg: #dce1ed; --oq-line: #8a93ab; --oq-sub: #46506a; --oq-accent: #005a68;
  --oq-hot: #803c00; --oq-selected: #c2d7e2; --oq-danger: #912123; border-radius: 0;
}
html[data-ui-theme="endfield"] .gt3d-orders {
  --oq-bg: #fafaf7; --oq-line: #b7b7ae; --oq-sub: #515149; --oq-accent: #005e52;
  --oq-hot: #894200; --oq-selected: #edeee1; --oq-danger: #982417; border-radius: 0;
}
.gt3d-orders [hidden], .gt3d-orders[hidden] { display: none !important; }
.gt3d-orders :is(.oq-actions,.oq-next,.oq-notice):empty { display: none; }
.gt3d-orders [data-oq] {
  font: inherit; padding: 4px 8px; min-height: var(--oq-hit); color: inherit; background: transparent;
  border: 1px solid transparent; border-radius: 4px; box-shadow: none; cursor: pointer;
}
.gt3d-orders [data-oq]:disabled { color: var(--oq-sub); cursor: default; opacity: .8; }
.gt3d-orders button:focus-visible { outline: 2px solid var(--oq-accent); outline-offset: -2px; }
.gt3d-orders [data-oq]:enabled:hover { background: var(--oq-selected); border-color: var(--oq-accent); }
.gt3d-orders .oq-head, .gt3d-orders .oq-row { display: flex; align-items: stretch; gap: 3px; }
.gt3d-orders .oq-head { padding: 3px 5px; }
.gt3d-orders [data-oq=toggle] { text-align: left; font-weight: 700; flex: 1; }
.gt3d-orders :is([data-oq=add],[data-oq=priority],[data-oq=view],[data-oq=group]) { color: var(--oq-accent); font-weight: 600; }
.gt3d-orders [data-oq=more] { min-width: var(--oq-hit); padding: 0 6px; letter-spacing: 1px; }
.gt3d-orders [data-oq=more][aria-expanded=true] { background: var(--oq-selected); color: var(--oq-accent); }
.gt3d-orders [data-row-key] { border-top: 1px solid var(--oq-line); padding: 3px 5px; }
.gt3d-orders [data-oq=select] {
  flex: 1; min-width: 0; display: grid; align-items: center; gap: 5px;
  grid-template-columns: auto auto minmax(0,1fr) auto; text-align: left; padding: 4px 6px;
}
.gt3d-orders [data-oq=select][aria-expanded=true] { background: var(--oq-selected); }
.gt3d-orders .oq-row :is(b,small), .gt3d-orders .oq-actions small { font-size: 11.5px; color: var(--oq-sub); }
.gt3d-orders [data-state=current] b { color: var(--oq-accent); }
.gt3d-orders [data-state=priority] b, .gt3d-orders .oq-notice { color: var(--oq-hot); }
.gt3d-orders [data-state=empty] strong { color: var(--oq-sub); font-weight: 400; }
.gt3d-orders .oq-row i :is(img,svg) { display: block; width: 21px; height: 21px; image-rendering: pixelated; }
.gt3d-orders :is(.oq-next,.oq-notice) { padding: 5px 10px; }
.gt3d-orders .oq-next { color: var(--oq-sub); border-top: 1px solid var(--oq-line); }
.gt3d-orders .gt3d-recipe-box { margin: 0; background: transparent; border: 0; box-shadow: none; padding: 6px; }
.gt3d-orders .oq-actions { display: flex; flex-wrap: wrap; gap: 4px; padding: 4px 6px; }
.gt3d-orders .oq-actions :is(div,small):not(:empty) { flex-basis: 100%; }
.gt3d-orders .oq-actions :empty { display:none; }
.gt3d-orders .oq-actions button { border-color: var(--oq-line); }
.gt3d-orders :is([data-oq=cancel],[data-oq=remove],[data-oq=confirm]) { color: var(--oq-danger); }
@media (max-width: 820px), (pointer: coarse) {
  .gt3d-orders { --oq-hit: 40px; font-size: 13px; }
  .gt3d-orders .gt3d-ritem { width: 40px; height: 40px; }
}
@media (max-width: 460px) {
  .gt3d-orders [data-oq=select] { grid-template-columns: auto auto minmax(0,1fr); row-gap: 1px; }
  .gt3d-orders .oq-row small:not(:empty) { grid-column: 1 / -1; }
}

/* ── 图文配方条（点击任意原料/产物一键高亮 3D 地图含该物品的箱子，悬停按 R/U 查配方） ── */
.gt3d-recipe-box {
  margin-top: 6px;
  padding: 6px 8px;
  border-radius: 5px;
  background: #0f151d;
  border: 1px solid #263342;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.gt3d-recipe-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  font: 11px/1.2 ui-monospace, Consolas, monospace;
  color: #93a4ba;
}
.gt3d-recipe-pill {
  padding: 1px 5px;
  border-radius: 3px;
  background: #1a2430;
  border: 1px solid #304154;
  color: #e6c072;
  font-size: 10.5px;
}
.gt3d-recipe-flow {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
}
.gt3d-recipe-arrow {
  color: #e0a13c;
  font-weight: 700;
  font-size: 14px;
  padding: 0 3px;
}
.gt3d-ritem {
  position: relative;
  width: 34px;
  height: 34px;
  padding: 2px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: #151e28;
  border: 1px solid #314052;
  border-radius: 4px;
  cursor: pointer;
}
.gt3d-ritem:hover { border-color: #e0a13c; background: #1f2c3a; }
.gt3d-ritem.catalyst { border-style: dashed; border-color: #5b7896; }
.gt3d-ritem img { width: 24px; height: 24px; image-rendering: pixelated; pointer-events: none; }
.gt3d-ritem .rq {
  position: absolute;
  right: 1px;
  bottom: 0;
  font: 600 9.5px/1.1 ui-monospace, Consolas, monospace;
  color: #fff;
  text-shadow: 1px 1px 1px #000, -1px -1px 1px #000;
  pointer-events: none;
}
.gt3d-ritem .rf {
  position: absolute;
  right: 1px;
  top: 0;
  font: 600 8.5px/1 ui-monospace, Consolas, monospace;
  color: #a8e4ff;
  text-shadow: 1px 1px 1px #000;
  pointer-events: none;
}

/* ── 内联改名控件（右侧属性栏 & 悬浮节点窗体标题栏） ── */
.gt3d-rename-bar {
  display: flex;
  align-items: center;
  gap: 5px;
  margin: 4px 0 6px;
}
.gt3d-rename-bar input {
  flex: 1;
  min-width: 0;
  background: #0c1016;
  color: #eef4fc;
  border: 1px solid #48607a;
  border-radius: 4px;
  padding: 3px 7px;
  font: 12px/1.3 system-ui, "Segoe UI", "Microsoft YaHei", sans-serif;
  outline: none;
}
.gt3d-rename-bar input:focus { border-color: #e0a13c; }
.gt3d-head-row {
  display: flex;
  align-items: center;
  gap: 6px;
}
.gt3d-head-row .gt3d-head-title {
  flex: 1;
  min-width: 0;
  font-size: 15px;
  font-weight: 650;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* ═══════════════════════════════════════════════════════════
   AE（Applied Energistics 2 灰紫终端）主题适配
   ═══════════════════════════════════════════════════════════ */
html[data-ui-theme="ae"] .gt3d-fab {
  border-radius: 0;
  background: #b8bccd;
  color: #252c40;
  border: 1px solid #61677e;
  box-shadow: inset 2px 2px #eceef8, inset -2px -2px #74788f, 0 6px 18px rgba(0,0,0,0.35);
}
html[data-ui-theme="ae"] .gt3d-fab:hover { background: #c5c9da; border-color: #087f96; }
html[data-ui-theme="ae"] .gt3d-fab b { color: #05677c; }
html[data-ui-theme="ae"] .gt3d-fab.boost-on { background: #bbcbd6; border-color: #007d97; color: #07566b; }
html[data-ui-theme="ae"] .gt3d-fab kbd { color: #444d65; border-color: #74788f; border-radius: 0; background: #cfd3e2; }

html[data-ui-theme="ae"] .gt3d-shell {
  background: #1e202a;
  color: #2c3142;
}
html[data-ui-theme="ae"] .gt3d-top,
html[data-ui-theme="ae"] .gt3d-bottom {
  background: #b8bccd;
  border-color: #72768b;
  box-shadow: inset 2px 2px #eceef8, inset -2px -2px #7a7e95;
}
html[data-ui-theme="ae"] .gt3d-brand { color: #20263a; text-shadow: 0 1px #ffffff66; }
html[data-ui-theme="ae"] .gt3d-brand span { color: #05677c; }
html[data-ui-theme="ae"] .gt3d-ver-btn { border-radius: 0; background: #9fa5bc; color: #1c2438; border-color: #61677e; box-shadow: inset 1px 1px #eceef8, inset -1px -1px #74788f; }
html[data-ui-theme="ae"] .gt3d-ver-btn:hover { background: #bbcbd6; border-color: #007d97; color: #054e5f; }
html[data-ui-theme="ae"] .gt3d-cl-dialog { border-radius: 0; background: #c6c8d3; color: #252c40; border: 2px solid #63677c; box-shadow: inset 2px 2px #eceef8, inset -2px -2px #7a7e95, 0 16px 36px rgba(0,0,0,0.5); }
html[data-ui-theme="ae"] .gt3d-cl-head { background: #aeb3c6; border-bottom-color: #777c94; }
html[data-ui-theme="ae"] .gt3d-cl-head strong { color: #1b2236; }
html[data-ui-theme="ae"] .gt3d-cl-entry { border-radius: 0; background: #b7bdce; border-color: #7d839b; }
html[data-ui-theme="ae"] .gt3d-cl-entry.current { border-color: #007d97; background: #c0ced8; }
html[data-ui-theme="ae"] .gt3d-cl-ver { color: #055b6e; }
html[data-ui-theme="ae"] .gt3d-cl-cur { border-radius: 0; background: #007d97; border-color: #007d97; color: #fff; }
html[data-ui-theme="ae"] .gt3d-cl-date { color: #4a526a; }
html[data-ui-theme="ae"] .gt3d-cl-list { color: #22293d; }
html[data-ui-theme="ae"] .gt3d-stat {
  background: #a4a9be;
  color: #363d52;
  border-color: #6d7389;
  border-radius: 0;
  box-shadow: inset 1px 1px #7a7e95, inset -1px -1px #e9ebf5;
}
html[data-ui-theme="ae"] .gt3d-stat b { color: #162033; }
html[data-ui-theme="ae"] .gt3d-right {
  background: #c6c8d3;
  border-left: 2px solid #70758b;
  color: #2c3142;
}
html[data-ui-theme="ae"] .gt3d-stage { background: #1e202a; }
html[data-ui-theme="ae"] .gt3d-btn {
  border-radius: 0;
  background: #9fa5bc;
  color: #22293d;
  border-color: #61677e;
  box-shadow: inset 2px 2px #eceef8, inset -2px -2px #74788f;
  text-shadow: 0 1px #ffffff55;
}
html[data-ui-theme="ae"] .gt3d-btn:hover { background: #b5bbcf; border-color: #467b94; }
html[data-ui-theme="ae"] .gt3d-btn.active,
html[data-ui-theme="ae"] .gt3d-btn.ov-active {
  background: #bbcbd6;
  border-color: #007d97;
  color: #064d60;
  box-shadow: inset 2px 2px #7a7e95, inset -2px -2px #e9ebf5, inset 0 0 0 2px #25a3bd;
}
html[data-ui-theme="ae"] .gt3d-btn.danger { background: #c29ca4; border-color: #8c4c57; color: #52131d; }
html[data-ui-theme="ae"] .gt3d-btn.danger:hover { background: #cfadb4; }
html[data-ui-theme="ae"] .gt3d-shell kbd { color: #404860; border-color: #70758b; border-radius: 0; background: #cfd3e2; }
html[data-ui-theme="ae"] .gt3d-sec { border-top-color: #8f94aa; }
html[data-ui-theme="ae"] .gt3d-sec h4,
html[data-ui-theme="ae"] .gt3d-title,
html[data-ui-theme="ae"] .gt3d-sub,
html[data-ui-theme="ae"] .gt3d-hint { color: #4d536a; }
html[data-ui-theme="ae"] .gt3d-row span:last-child { color: #1b2236; }
html[data-ui-theme="ae"] .gt3d-wire,
html[data-ui-theme="ae"] .gt3d-item {
  border-radius: 0;
  background: #b7bdce;
  border-color: #7d839b;
  color: #252c40;
}
html[data-ui-theme="ae"] .gt3d-wire:hover,
html[data-ui-theme="ae"] .gt3d-item:hover { background: #c5cbe0; border-color: #087f96; }
html[data-ui-theme="ae"] .gt3d-item .cnt { color: #444c64; }
html[data-ui-theme="ae"] .gt3d-btn.qstack { border-color: #05677c; color: #054e5f; background: #a8c4cf; }
html[data-ui-theme="ae"] .gt3d-search,
html[data-ui-theme="ae"] .gt3d-num-input,
html[data-ui-theme="ae"] .gt3d-rename-bar input {
  border-radius: 0;
  background: #9299b0;
  color: #1c2235;
  border-color: #62697f;
  box-shadow: inset 2px 2px #7a7e95, inset -2px -2px #e9ebf5;
}
html[data-ui-theme="ae"] .gt3d-search::placeholder,
html[data-ui-theme="ae"] .gt3d-rename-bar input::placeholder { color: #404860; }
html[data-ui-theme="ae"] .gt3d-search-badge { color: #05677c; font-weight: 700; }
html[data-ui-theme="ae"] .gt3d-map-card,
html[data-ui-theme="ae"] .gt3d-bag,
html[data-ui-theme="ae"] .gt3d-win,
html[data-ui-theme="ae"] .gt3d-diag,
html[data-ui-theme="ae"] .gt3d-build,
html[data-ui-theme="ae"] .gt3d-search-drop {
  border-radius: 0;
  background: #c6c8d3;
  color: #2c3142;
  border: 2px solid #63677c;
  box-shadow: inset 2px 2px #eceef8, inset -2px -2px #7a7e95, 0 12px 28px rgba(0,0,0,0.45);
}
html[data-ui-theme="ae"] .gt3d-win.focused { border-color: #087f96; }
html[data-ui-theme="ae"] .gt3d-map-head,
html[data-ui-theme="ae"] .gt3d-bag-head,
html[data-ui-theme="ae"] .gt3d-win-head,
html[data-ui-theme="ae"] .gt3d-diag-head,
html[data-ui-theme="ae"] .gt3d-diag-tabs {
  background: #aeb3c6;
  border-bottom-color: #777c94;
  color: #20263a;
}
html[data-ui-theme="ae"] .gt3d-bag-head strong,
html[data-ui-theme="ae"] .gt3d-diag-head strong,
html[data-ui-theme="ae"] .gt3d-win-title { color: #1b2236; }
html[data-ui-theme="ae"] .gt3d-cell-grid { background: #cdd0dd; border: 1px solid #f2f3fa; box-shadow: inset 1px 1px #858aa0; }
html[data-ui-theme="ae"] .gt3d-cell {
  border-radius: 0;
  background: #a8acbf;
  border-color: #dce0ee;
  box-shadow: inset 2px 2px #7a7e95, inset -2px -2px #e9ebf5;
}
html[data-ui-theme="ae"] .gt3d-cell.filled { background: #9ea3b8; border-color: #d4d8e8; }
html[data-ui-theme="ae"] .gt3d-cell.filled:hover { background: #bec5d8; border-color: #087f96; }
html[data-ui-theme="ae"] .gt3d-cell.search-hit { background: #b8d3df !important; border-color: #008ca7 !important; box-shadow: inset 0 0 0 2px #008ca7; }
html[data-ui-theme="ae"] .gt3d-meter { border-radius: 0; background: #8f95ac; border-color: #63687e; }
html[data-ui-theme="ae"] .gt3d-fluid-row { border-radius: 0; background: #555e77; border-color: #6c7792; }
html[data-ui-theme="ae"] .gt3d-badge { border-radius: 0; background: rgba(184,188,205,0.92); color: #20263a; border-color: #62687e; }
html[data-ui-theme="ae"] .gt3d-toast { border-radius: 0; background: #c6c8d3; color: #20263a; border-color: #63677c; border-left-color: #087f96; }
html[data-ui-theme="ae"] .gt3d-tip,
html[data-ui-theme="ae"] .gt3d-drag-ghost {
  border-radius: 0;
  background: rgba(51, 57, 75, 0.96);
  border: 2px solid #25a4bc;
  color: #f4f6fc;
}
html[data-ui-theme="ae"] .gt3d-ports { --port-in: #005963; --port-out: #773b11; --port-box: #764206; --port-drop: #115e98; }
html[data-ui-theme="ae"] .gt3d-port-chip { border-radius: 0; background: #dce1ef; color: #20263a; border-color: #6c7288; }
html[data-ui-theme="ae"] .gt3d-port-chip:hover { background: #eefaff; border-color: #087f96; color: #054d5f; }
html[data-ui-theme="ae"] .gt3d-diag-badge { background: #087f96; color: #fff; border-radius: 0; }
html[data-ui-theme="ae"] .gt3d-recipe-box { border-radius: 0; background: #b7bdce; border-color: #7d839b; box-shadow: inset 1px 1px #7a7e95; }
html[data-ui-theme="ae"] .gt3d-recipe-meta { color: #3d445c; }
html[data-ui-theme="ae"] .gt3d-recipe-pill { border-radius: 0; background: #a7adc2; border-color: #6c7288; color: #194d5e; }
html[data-ui-theme="ae"] .gt3d-recipe-arrow { color: #05677c; }
html[data-ui-theme="ae"] .gt3d-ritem { border-radius: 0; background: #a8acbf; border-color: #dce0ee; box-shadow: inset 2px 2px #7a7e95, inset -2px -2px #e9ebf5; }
html[data-ui-theme="ae"] .gt3d-ritem:hover { background: #c1c7da; border-color: #087f96; }
html[data-ui-theme="ae"] .gt3d-zone-tag { border-radius: 0; background: rgba(198, 200, 211, 0.94); color: #1c2235; border-width: 2px; box-shadow: inset 1px 1px #eceef8, 0 3px 8px rgba(0,0,0,0.35); }
html[data-ui-theme="ae"] .gt3d-zone-tag.selected { background: var(--zc, #087f96); color: #ffffff; }
html[data-ui-theme="ae"] .gt3d-marquee polygon { stroke: #008ca7; fill: rgba(37, 163, 189, 0.22); }
html[data-ui-theme="ae"] .gt3d-group-form { border-radius: 0; background: #b7bdce; border-color: #7d839b; }
html[data-ui-theme="ae"] .gt3d-group-form input[type="text"] { border-radius: 0; background: #9299b0; color: #1c2235; border-color: #62697f; }
html[data-ui-theme="ae"] .gt3d-group-chip { border-radius: 0; background: #b7bdce; color: #1c2235; }

/* ═══════════════════════════════════════════════════════════
   终末地（Endfield 黑白工业 + 明黄信号色）主题适配
   ═══════════════════════════════════════════════════════════ */
html[data-ui-theme="endfield"] .gt3d-fab {
  border-radius: 0;
  background: #161616;
  color: #ededed;
  border: 1px solid #353535;
  box-shadow: 0 6px 18px rgba(0,0,0,0.28);
}
html[data-ui-theme="endfield"] .gt3d-fab:hover { border-color: #fffa00; background: #222; }
html[data-ui-theme="endfield"] .gt3d-fab b { color: #fffa00; }
html[data-ui-theme="endfield"] .gt3d-fab.boost-on { background: #fffa00; color: #161616; border-color: #161616; }
html[data-ui-theme="endfield"] .gt3d-fab.boost-on b { color: #161616; }
html[data-ui-theme="endfield"] .gt3d-fab kbd { border-radius: 0; border-color: #555; color: #c8c8c0; }

html[data-ui-theme="endfield"] .gt3d-shell {
  background: #eaeae6;
  color: #161616;
  font-variant-numeric: tabular-nums;
}
html[data-ui-theme="endfield"] .gt3d-top {
  background: #161616;
  color: #ededed;
  border-bottom: 3px solid #fffa00;
}
html[data-ui-theme="endfield"] .gt3d-brand { color: #ffffff; }
html[data-ui-theme="endfield"] .gt3d-brand span { color: #fffa00; }
html[data-ui-theme="endfield"] .gt3d-ver-btn { border-radius: 0; background: #262626; color: #fffa00; border-color: #464642; }
html[data-ui-theme="endfield"] .gt3d-ver-btn:hover { background: #fffa00; color: #161616; border-color: #fffa00; }
html[data-ui-theme="endfield"] .gt3d-cl-dialog { border-radius: 0; background: #ffffff; color: #161616; border: 2px solid #161616; box-shadow: 6px 6px 0 rgba(22,22,22,0.28); }
html[data-ui-theme="endfield"] .gt3d-cl-head { background: #161616; border-bottom: 2px solid #fffa00; }
html[data-ui-theme="endfield"] .gt3d-cl-head strong { color: #ffffff; }
html[data-ui-theme="endfield"] .gt3d-cl-head .gt3d-btn { background: #2b2b2b; color: #ededed; border-color: #555; }
html[data-ui-theme="endfield"] .gt3d-cl-entry { border-radius: 0; background: #f4f4f0; border-color: #d0d0ca; }
html[data-ui-theme="endfield"] .gt3d-cl-entry.current { border-color: #161616; background: #fffde6; }
html[data-ui-theme="endfield"] .gt3d-cl-ver { color: #161616; }
html[data-ui-theme="endfield"] .gt3d-cl-cur { border-radius: 0; background: #161616; border-color: #161616; color: #fffa00; }
html[data-ui-theme="endfield"] .gt3d-cl-date { color: #5c5c58; }
html[data-ui-theme="endfield"] .gt3d-cl-list { color: #222220; }
html[data-ui-theme="endfield"] .gt3d-top .gt3d-stat {
  border-radius: 0;
  background: #242424;
  color: #bdbdb6;
  border-color: #3f3f3c;
}
html[data-ui-theme="endfield"] .gt3d-top .gt3d-stat b { color: #ffffff; }
html[data-ui-theme="endfield"] .gt3d-top .gt3d-btn {
  border-radius: 0;
  background: #262626;
  color: #ededed;
  border-color: #464642;
}
html[data-ui-theme="endfield"] .gt3d-top .gt3d-btn:hover { background: #363632; border-color: #fffa00; }
html[data-ui-theme="endfield"] .gt3d-top .gt3d-btn.active { background: #fffa00; color: #161616; border-color: #fffa00; font-weight: 700; }
html[data-ui-theme="endfield"] .gt3d-top .gt3d-btn.danger { background: #3a1917; border-color: #b3261e; color: #ffd4d0; }
html[data-ui-theme="endfield"] .gt3d-top .gt3d-search { border-radius: 0; background: #222; color: #fff; border-color: #484844; }
html[data-ui-theme="endfield"] .gt3d-top .gt3d-search:focus { border-color: #fffa00; }
html[data-ui-theme="endfield"] .gt3d-top .gt3d-search-badge { color: #fffa00; }

html[data-ui-theme="endfield"] .gt3d-bottom {
  background: #ffffff;
  border-top: 2px solid #161616;
}
html[data-ui-theme="endfield"] .gt3d-sep { background: #d4d4ce; }
html[data-ui-theme="endfield"] .gt3d-right {
  background: #ffffff;
  border-left: 2px solid #161616;
  color: #161616;
}
html[data-ui-theme="endfield"] .gt3d-stage { background: #eaeae6; }
html[data-ui-theme="endfield"] .gt3d-btn {
  border-radius: 0;
  background: #f0f0ec;
  color: #161616;
  border-color: #bdbdb7;
}
html[data-ui-theme="endfield"] .gt3d-btn:hover { background: #e3e3dd; border-color: #161616; }
html[data-ui-theme="endfield"] .gt3d-btn.active,
html[data-ui-theme="endfield"] .gt3d-btn.ov-active {
  background: #161616;
  color: #fffa00;
  border-color: #161616;
  font-weight: 600;
}
html[data-ui-theme="endfield"] .gt3d-btn.danger { background: #fff0ef; border-color: #b3261e; color: #b3261e; }
html[data-ui-theme="endfield"] .gt3d-btn.danger:hover { background: #b3261e; color: #fff; }
html[data-ui-theme="endfield"] .gt3d-shell kbd { border-radius: 0; border-color: #9e9e96; color: #5c5c58; }
html[data-ui-theme="endfield"] .gt3d-top kbd { border-color: #555; color: #bdbdb6; }
html[data-ui-theme="endfield"] .gt3d-sec { border-top-color: #d9d9d4; }
html[data-ui-theme="endfield"] .gt3d-sec h4,
html[data-ui-theme="endfield"] .gt3d-title,
html[data-ui-theme="endfield"] .gt3d-sub,
html[data-ui-theme="endfield"] .gt3d-hint { color: #5c5c58; }
html[data-ui-theme="endfield"] .gt3d-row span:last-child { color: #161616; font-weight: 500; }
html[data-ui-theme="endfield"] .gt3d-wire,
html[data-ui-theme="endfield"] .gt3d-item {
  border-radius: 0;
  background: #f4f4f0;
  border-color: #d6d6d0;
  border-left-color: #161616;
  color: #161616;
}
html[data-ui-theme="endfield"] .gt3d-wire:hover,
html[data-ui-theme="endfield"] .gt3d-item:hover { background: #eaeae4; border-color: #161616; }
html[data-ui-theme="endfield"] .gt3d-item.warn { border-left-color: #d49200; }
html[data-ui-theme="endfield"] .gt3d-item.err { border-left-color: #b3261e; }
html[data-ui-theme="endfield"] .gt3d-item .cnt { color: #5c5c58; }
html[data-ui-theme="endfield"] .gt3d-btn.qstack { border-color: #fffa00; color: #fffa00; background: #262622; }
html[data-ui-theme="endfield"] .gt3d-search,
html[data-ui-theme="endfield"] .gt3d-num-input,
html[data-ui-theme="endfield"] .gt3d-rename-bar input {
  border-radius: 0;
  background: #ffffff;
  color: #161616;
  border-color: #9e9e98;
}
html[data-ui-theme="endfield"] .gt3d-search:focus,
html[data-ui-theme="endfield"] .gt3d-rename-bar input:focus { border-color: #161616; }
html[data-ui-theme="endfield"] .gt3d-search-badge { color: #161616; background: #fffa00; padding: 1px 4px; }

html[data-ui-theme="endfield"] .gt3d-map-card,
html[data-ui-theme="endfield"] .gt3d-bag,
html[data-ui-theme="endfield"] .gt3d-win,
html[data-ui-theme="endfield"] .gt3d-diag,
html[data-ui-theme="endfield"] .gt3d-build,
html[data-ui-theme="endfield"] .gt3d-search-drop {
  border-radius: 0;
  background: rgba(255, 255, 255, 0.96);
  color: #161616;
  border: 2px solid #161616;
  box-shadow: 4px 4px 0 rgba(22, 22, 22, 0.16);
}
html[data-ui-theme="endfield"] .gt3d-win.focused { border-color: #161616; box-shadow: 5px 5px 0 rgba(22, 22, 22, 0.28), 0 0 0 2px #fffa00; }
html[data-ui-theme="endfield"] .gt3d-map-head,
html[data-ui-theme="endfield"] .gt3d-bag-head,
html[data-ui-theme="endfield"] .gt3d-win-head,
html[data-ui-theme="endfield"] .gt3d-diag-head {
  background: #161616;
  color: #ededed;
  border-bottom: 2px solid #fffa00;
}
html[data-ui-theme="endfield"] .gt3d-map-head .gt3d-btn,
html[data-ui-theme="endfield"] .gt3d-bag-head .gt3d-btn,
html[data-ui-theme="endfield"] .gt3d-win-head .gt3d-btn,
html[data-ui-theme="endfield"] .gt3d-diag-head .gt3d-btn {
  background: #2b2b2b;
  color: #ededed;
  border-color: #555;
}
html[data-ui-theme="endfield"] .gt3d-win-head .gt3d-sub,
html[data-ui-theme="endfield"] .gt3d-bag-head .gt3d-sub { color: #b8b8b0; }
html[data-ui-theme="endfield"] .gt3d-bag-head strong,
html[data-ui-theme="endfield"] .gt3d-diag-head strong,
html[data-ui-theme="endfield"] .gt3d-win-title { color: #ffffff; }
html[data-ui-theme="endfield"] .gt3d-diag-tabs { background: #f0f0ec; border-bottom-color: #d6d6d0; }
html[data-ui-theme="endfield"] .gt3d-minimap { border-radius: 0; border-color: #161616; background: #f4f4f0; }

html[data-ui-theme="endfield"] .gt3d-cell {
  border-radius: 0;
  background: #efefeb;
  border-color: #c8c8c0;
}
html[data-ui-theme="endfield"] .gt3d-cell.filled { background: #e3e3dd; border-color: #96968e; }
html[data-ui-theme="endfield"] .gt3d-cell.filled:hover { background: #fffce0; border-color: #161616; }
html[data-ui-theme="endfield"] .gt3d-cell.search-hit { background: #fffa00 !important; border-color: #161616 !important; box-shadow: inset 0 0 0 1px #161616; }
html[data-ui-theme="endfield"] .gt3d-meter { border-radius: 0; background: #e4e4de; border-color: #bdbdb6; }
html[data-ui-theme="endfield"] .gt3d-fluid-row { border-radius: 0; background: #323438; border-color: #161616; }
html[data-ui-theme="endfield"] .gt3d-badge { border-radius: 0; background: #161616; color: #fffa00; border-color: #161616; }
html[data-ui-theme="endfield"] .gt3d-toast { border-radius: 0; background: #161616; color: #fff; border-color: #161616; border-left-color: #fffa00; }
html[data-ui-theme="endfield"] .gt3d-tag { border-radius: 0; background: rgba(22, 22, 22, 0.9); border-color: #161616; color: #ffffff; }
html[data-ui-theme="endfield"] .gt3d-tag.named { border-color: #fffa00; color: #fffa00; }
html[data-ui-theme="endfield"] .gt3d-tag .tid { color: #c8c8c0; }
html[data-ui-theme="endfield"] .gt3d-tip,
html[data-ui-theme="endfield"] .gt3d-drag-ghost {
  border-radius: 0;
  background: #161616;
  border: 2px solid #fffa00;
  color: #f4f4f0;
}
html[data-ui-theme="endfield"] .gt3d-ports { --port-in: #006854; --port-out: #934009; --port-box: #8a5000; --port-drop: #0062a5; }
html[data-ui-theme="endfield"] .gt3d-port-chip { border-radius: 0; background: #f0f0ec; color: #161616; border-color: #a8a8a0; }
html[data-ui-theme="endfield"] .gt3d-port-chip:hover { --port-box: #fffa00; --port-drop: #fffa00; background: #161616; color: #fffa00; border-color: #161616; }
html[data-ui-theme="endfield"] .gt3d-diag-badge { background: #fffa00; color: #161616; border-radius: 0; }
html[data-ui-theme="endfield"] .gt3d-recipe-box { border-radius: 0; background: #f4f4f0; border-color: #161616; }
html[data-ui-theme="endfield"] .gt3d-recipe-meta { color: #464642; }
html[data-ui-theme="endfield"] .gt3d-recipe-pill { border-radius: 0; background: #161616; border-color: #161616; color: #fffa00; }
html[data-ui-theme="endfield"] .gt3d-recipe-arrow { color: #161616; }
html[data-ui-theme="endfield"] .gt3d-ritem { border-radius: 0; background: #e6e6e0; border-color: #9e9e96; }
html[data-ui-theme="endfield"] .gt3d-ritem:hover { background: #fffa00; border-color: #161616; }
html[data-ui-theme="endfield"] .gt3d-zone-tag { border-radius: 0; background: rgba(22, 22, 22, 0.92); color: #ffffff; border-width: 2px; box-shadow: 2px 2px 0 rgba(22,22,22,0.28); }
html[data-ui-theme="endfield"] .gt3d-zone-tag.selected { background: #fffa00; color: #161616; border-color: #161616; }
html[data-ui-theme="endfield"] .gt3d-marquee polygon { stroke: #161616; fill: rgba(255, 250, 0, 0.26); }
html[data-ui-theme="endfield"] .gt3d-group-form { border-radius: 0; background: #f4f4f0; border-color: #161616; }
html[data-ui-theme="endfield"] .gt3d-group-form input[type="text"] { border-radius: 0; background: #ffffff; color: #161616; border-color: #9e9e98; }
html[data-ui-theme="endfield"] .gt3d-group-chip { border-radius: 0; background: #161616; color: #ffffff; }

/* ═══════════════════════════════════════════════════════════
   全局 AE2 风格手工合成 Checklist 悬浮窗（2D / 3D 全程可用）
   ═══════════════════════════════════════════════════════════ */
.gt3d-chk {
  position: fixed;
  right: 18px;
  top: 56px;
  width: 520px;
  max-width: calc(100vw - 24px);
  max-height: calc(100vh - 90px);
  z-index: 100005;
  display: none;
  flex-direction: column;
  background: rgba(15, 20, 27, 0.97);
  color: #dbe3ef;
  border: 1px solid #3c4d62;
  border-radius: 8px;
  box-shadow: 0 18px 46px rgba(0, 0, 0, 0.72);
  font: 12.5px/1.45 system-ui, "Segoe UI", "Microsoft YaHei", sans-serif;
  overflow: hidden;
}
.gt3d-chk.open { display: flex; }
.gt3d-chk.mini { width: 340px; max-height: 480px; }
.gt3d-chk.mini .gt3d-chk-add { display: none; }
.gt3d-chk.mini .gt3d-chk-hide-mini { display: none !important; }
.gt3d-chk * { box-sizing: border-box; }
/* 屏蔽 GTIdle 全局 button/input/select { min-height: 43px; padding: 8px 13px } 对紧凑悬浮窗的撑高污染 */
.gt3d-chk button, .gt3d-chk input, .gt3d-chk select {
  min-height: 0 !important;
  line-height: 1.2;
  margin: 0;
}
.gt3d-chk .gt3d-btn { padding: 3px 7px; font-size: 11px; white-space: nowrap; flex: none; }
.gt3d-chk .gt3d-search, .gt3d-chk .gt3d-num-input { padding: 4px 7px; font-size: 12px; height: 26px; }
.gt3d-chk input[type="checkbox"] { width: 14px; height: 14px; padding: 0; flex: none; cursor: pointer; }
.gt3d-chk-head {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 5px 8px;
  background: linear-gradient(180deg, #1b232e, #131922);
  border-bottom: 1px solid #2a3545;
  cursor: move;
  user-select: none;
}
.gt3d-chk-head strong { font-size: 12.5px; color: #f2f6fc; white-space: nowrap; flex: none; }
.gt3d-chk-sel {
  min-width: 0;
  max-width: 130px;
  height: 24px;
  background: #0d1218;
  color: #e6eef8;
  border: 1px solid #354457;
  border-radius: 4px;
  padding: 1px 4px;
  font: 11.5px system-ui, "Microsoft YaHei", sans-serif;
}
.gt3d-chk-add {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 8px;
  background: #10151d;
  border-bottom: 1px solid #222c38;
}
.gt3d-chk-search-box { position: relative; flex: 1; min-width: 0; }
.gt3d-chk-search-box .gt3d-search { width: 100%; }
.gt3d-chk-drop {
  position: absolute;
  left: 0;
  right: 0;
  top: calc(100% + 4px);
  z-index: 20;
  display: none;
  flex-direction: column;
  max-height: 250px;
  overflow-y: auto;
  background: #121821;
  border: 1px solid #44576d;
  border-radius: 6px;
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.72);
  padding: 4px;
}
.gt3d-chk-drop.open { display: flex; }
.gt3d-chk-drop-row {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 4px 7px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: #e2eaf6;
  text-align: left;
  cursor: pointer;
  font: inherit;
}
.gt3d-chk-drop-row:hover { background: #1e2a38; }
.gt3d-chk-drop-row img { width: 20px; height: 20px; image-rendering: pixelated; flex: none; }
.gt3d-chk-drop-row .nm { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gt3d-chk-drop-row .sub { font: 11px ui-monospace, Consolas, monospace; color: #8c9bb0; }
.gt3d-chk-body {
  padding: 7px 8px 9px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.gt3d-chk-empty { padding: 18px 10px; text-align: center; color: #9eb0c6; }
.gt3d-chk-sec { display: flex; flex-direction: column; gap: 4px; }
.gt3d-chk-sec-h {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 11.5px;
  font-weight: 650;
  color: #9bb0c9;
  padding-bottom: 2px;
  border-bottom: 1px solid #222c39;
}
.gt3d-chk-stat b { color: #f5b951; }
.gt3d-chk-targets { display: flex; flex-direction: column; gap: 4px; }
.gt3d-chk-target {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 3px 6px;
  border-radius: 5px;
  background: #141b25;
  border: 1px solid #283444;
}
.gt3d-chk-target.done { border-color: #2f7d57; background: rgba(47, 125, 87, 0.16); }
.gt3d-chk-target img { width: 20px; height: 20px; image-rendering: pixelated; flex: none; }
.gt3d-chk-target .nm { flex: 1; min-width: 0; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gt3d-chk-target .own { font: 11px ui-monospace, Consolas, monospace; color: #8ea1b8; white-space: nowrap; }
.gt3d-chk-mat-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px;
}
.gt3d-chk-mat-grid.compact { grid-template-columns: 1fr; }
.gt3d-chk-mat {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 4px;
  padding: 3px 6px;
  border-radius: 5px;
  background: #121821;
  border: 1px solid #263140;
}
.gt3d-chk-mat.miss { border-color: rgba(235, 96, 86, 0.72); background: rgba(235, 96, 86, 0.1); }
.gt3d-chk-mat.ok { border-color: rgba(79, 201, 138, 0.48); background: rgba(79, 201, 138, 0.08); }
.gt3d-chk-mat-top { display: flex; align-items: center; gap: 5px; cursor: pointer; flex: 1; min-width: 0; }
.gt3d-chk-mat-top img { width: 18px; height: 18px; image-rendering: pixelated; flex: none; }
.gt3d-chk-mat-info { flex: 1; min-width: 0; }
.gt3d-chk-mat-info .nm { font-size: 11.5px; line-height: 1.2; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gt3d-chk-mat-info .qty { font: 10.5px/1.2 ui-monospace, Consolas, monospace; color: #95a7be; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.gt3d-chk-mat-info .miss-txt { color: #ff8078; }
.gt3d-chk-mat-info .ok-txt { color: #67e09c; }
.gt3d-chk-mat-acts { display: flex; align-items: center; gap: 3px; flex: none; }
.gt3d-mini-btn {
  font: 10.5px/1.15 system-ui, "Microsoft YaHei", sans-serif;
  padding: 2px 5px;
  border-radius: 3px;
  border: 1px solid #354558;
  background: #18212d;
  color: #cfe0f2;
  cursor: pointer;
  white-space: nowrap;
}
.gt3d-mini-btn:hover { border-color: #e0a13c; color: #fff; }
.gt3d-mini-btn.primary { border-color: #4fc98a; background: #163327; color: #b7f7d4; font-weight: 600; }
.gt3d-mini-btn.primary:hover { background: #1f4837; }
.gt3d-chk-steps { display: flex; flex-direction: column; gap: 4px; }
.gt3d-chk-step {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 5px 7px;
  border-radius: 5px;
  background: #121821;
  border: 1px solid #263140;
  border-left: 3px solid #52647c;
}
.gt3d-chk-step.st-ready { border-left-color: #4fc98a; background: rgba(79, 201, 138, 0.09); }
.gt3d-chk-step.st-machine { border-left-color: #5ea8f0; }
.gt3d-chk-step.st-blocked { border-left-color: #e0a13c; }
.gt3d-chk-step.st-done { border-left-color: #3d6b52; opacity: 0.62; }
.gt3d-chk-step.st-done .nm { text-decoration: line-through; }
.gt3d-chk-step-main { display: flex; align-items: center; gap: 6px; }
.gt3d-chk-step-main img { width: 20px; height: 20px; image-rendering: pixelated; flex: none; }
.gt3d-chk-step-info { flex: 1; min-width: 0; }
.gt3d-chk-step-info .top { display: flex; align-items: center; gap: 6px; }
.gt3d-chk-step-info .nm { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; color: #eef4fc; }
.gt3d-chk-step-info .sub { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; font-size: 10.5px; color: #8c9eb4; margin-top: 1px; }
.gt3d-step-st { font: 600 10px/1.1 system-ui, sans-serif; padding: 1.5px 5px; border-radius: 999px; white-space: nowrap; }
.gt3d-step-st.ready { background: rgba(79,201,138,0.2); color: #7ef0b1; border: 1px solid #4fc98a; }
.gt3d-step-st.mach { background: rgba(94,168,240,0.18); color: #90c9ff; border: 1px solid #5ea8f0; }
.gt3d-step-st.wait { background: rgba(224,161,60,0.16); color: #f6c970; border: 1px solid #e0a13c; }
.gt3d-step-st.done { background: rgba(79,201,138,0.14); color: #7ee2a8; }
.gt3d-chk-step-acts { display: flex; flex-wrap: wrap; gap: 3px; padding-left: 20px; }
.gt3d-chk-feed { display: flex; flex-wrap: wrap; gap: 3px; padding: 4px 5px 1px 20px; border-top: 1px dashed #243040; }
.gt3d-chk-feed-pill {
  display: inline-flex; align-items: center; gap: 4px; padding: 2px 6px; border-radius: 4px;
  border: 1px solid #303f52; background: #0e141c; color: #d6e2f0; font-size: 11px; cursor: pointer;
}
.gt3d-chk-feed-pill.ok { border-color: rgba(79,201,138,0.55); }
.gt3d-chk-feed-pill.miss { border-color: rgba(235,96,86,0.7); color: #ffb3ad; }
.gt3d-chk-feed-pill img { width: 16px; height: 16px; image-rendering: pixelated; }
.gt3d-chk-byp { display: flex; flex-wrap: wrap; gap: 5px; }
.gt3d-chk-byp-pill { display: inline-flex; align-items: center; gap: 4px; padding: 2px 6px; border-radius: 4px; background: #141c26; border: 1px solid #2b3849; font-size: 11px; }
.gt3d-chk-byp-pill img { width: 16px; height: 16px; image-rendering: pixelated; }
.gt3d-chk-mini-bar { display: flex; align-items: center; gap: 10px; font-size: 12px; color: #a7b8ce; }
.gt3d-chk-picker {
  position: absolute; inset: 0; z-index: 30; display: none; align-items: center; justify-content: center;
  background: rgba(6, 9, 14, 0.72); padding: 14px;
}
.gt3d-chk-picker.open { display: flex; }
.gt3d-chk-pick-box {
  width: 100%; max-height: 100%; display: flex; flex-direction: column;
  background: #141b24; border: 1px solid #44576d; border-radius: 7px; overflow: hidden;
}
.gt3d-chk-pick-head { display: flex; align-items: center; gap: 7px; padding: 8px 10px; background: #1a2330; border-bottom: 1px solid #2a3646; }
.gt3d-chk-pick-head img { width: 20px; height: 20px; image-rendering: pixelated; }
.gt3d-chk-pick-list { padding: 8px; overflow-y: auto; display: flex; flex-direction: column; gap: 6px; }
.gt3d-chk-pick-row {
  display: flex; flex-direction: column; gap: 4px; padding: 6px 8px; text-align: left;
  border-radius: 5px; border: 1px solid #2c394a; background: #10161e; color: #e2eaf6; cursor: pointer;
}
.gt3d-chk-pick-row:hover { border-color: #e0a13c; background: #182230; }
.gt3d-chk-pick-row.active { border-color: #4fc98a; background: rgba(79,201,138,0.14); }
.gt3d-chk-pick-row .meta { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; font-size: 11.5px; }
.gt3d-chk-pick-row .sub { font-size: 11px; color: #8c9eb4; }
.gt3d-chk-pick-row .flow { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
.gt3d-chk-pick-row .p-chip { display: inline-flex; align-items: center; gap: 2px; padding: 1px 4px; border-radius: 3px; background: #18222e; font: 10.5px ui-monospace, Consolas, monospace; }
.gt3d-chk-pick-row .p-chip img { width: 16px; height: 16px; image-rendering: pixelated; }
.gt3d-chk-pick-row .meta > img { width: 18px; height: 18px; image-rendering: pixelated; flex: none; }
.gt3d-mfluid-pill {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1px 6px;
  border-radius: 3px;
  background: #172230;
  border: 1px solid #304258;
  font: 11px/1.25 ui-monospace, Consolas, monospace;
  color: #cfe0f2;
}
.gt3d-mfluid-pill img { width: 14px; height: 14px; image-rendering: pixelated; }
.gt3d-mfluid-pill.hit { background: rgba(79, 201, 138, 0.2); border-color: #4fc98a; color: #b8fbd4; font-weight: 600; }
.gt3d-mach-tag {
  display: inline-block;
  padding: 0 3px;
  border-radius: 3px;
  background: rgba(94, 168, 240, 0.18);
  border: 1px solid rgba(94, 168, 240, 0.48);
  color: #8cc8ff;
  font-size: 9.5px;
  vertical-align: middle;
}
.gt3d-mach-fluids {
  display: block;
  margin-top: 3px;
  font-size: 11px;
  color: #93d6c8;
  opacity: 0.92;
}
.gt3d-add-chk-btn {
  margin-left: 6px;
  padding: 2px 7px;
  font: 600 11px/1.3 system-ui, "Microsoft YaHei", sans-serif;
  border-radius: 4px;
  border: 1px solid #4fc98a;
  background: rgba(22, 54, 40, 0.88);
  color: #bdf7d7;
  cursor: pointer;
  white-space: nowrap;
}
.gt3d-add-chk-btn:hover { filter: brightness(1.15); }
html[data-ui-theme="ae"] .gt3d-chk { border-radius: 0; background: #c6c8d3; color: #252c40; border: 2px solid #63677c; box-shadow: inset 2px 2px #eceef8, inset -2px -2px #7a7e95, 0 14px 32px rgba(0,0,0,0.45); }
html[data-ui-theme="ae"] .gt3d-chk-head { background: #aeb3c6; border-bottom-color: #777c94; }
html[data-ui-theme="ae"] .gt3d-chk-head strong { color: #1b2236; }
html[data-ui-theme="ae"] .gt3d-chk-add { background: #b9bece; border-bottom-color: #8489a0; }
html[data-ui-theme="ae"] .gt3d-chk-sel { border-radius: 0; background: #9299b0; color: #1b2236; border-color: #62697f; }
html[data-ui-theme="ae"] .gt3d-chk-target, html[data-ui-theme="ae"] .gt3d-chk-mat, html[data-ui-theme="ae"] .gt3d-chk-step, html[data-ui-theme="ae"] .gt3d-chk-pick-row { border-radius: 0; background: #b7bdce; border-color: #7d839b; color: #1e2538; }
html[data-ui-theme="ae"] .gt3d-chk-step-info .nm { color: #171e30; }
html[data-ui-theme="ae"] .gt3d-chk-step-info .sub, html[data-ui-theme="ae"] .gt3d-chk-mat-info .qty, html[data-ui-theme="ae"] .gt3d-chk-sec-h { color: #434b63; }
html[data-ui-theme="ae"] .gt3d-chk-mat.miss { background: #d6b6bd; border-color: #a63d4a; }
html[data-ui-theme="ae"] .gt3d-chk-mat-info .miss-txt { color: #8c1926; }
html[data-ui-theme="ae"] .gt3d-chk-mat.ok { background: #b5cfc4; border-color: #217a56; }
html[data-ui-theme="ae"] .gt3d-chk-mat-info .ok-txt { color: #0e5c3d; }
html[data-ui-theme="ae"] .gt3d-mini-btn { border-radius: 0; background: #9fa5bc; color: #1d2438; border-color: #61677e; }
html[data-ui-theme="ae"] .gt3d-mini-btn.primary { background: #a8c7d1; border-color: #007d97; color: #054d5f; }
html[data-ui-theme="ae"] .gt3d-chk-drop, html[data-ui-theme="ae"] .gt3d-chk-pick-box { border-radius: 0; background: #c6c8d3; border-color: #63677c; }
html[data-ui-theme="ae"] .gt3d-chk-drop-row { color: #1c2235; }
html[data-ui-theme="ae"] .gt3d-chk-drop-row:hover { background: #aeb6cc; }
html[data-ui-theme="ae"] .gt3d-add-chk-btn { border-radius: 0; background: #bbcbd6; border-color: #007d97; color: #054d5f; }
html[data-ui-theme="ae"] .gt3d-bag-trash { border-radius: 0; border-color: #9e4b56; background: #ccb3b8; color: #611520; }
html[data-ui-theme="ae"] .gt3d-bag-trash.drop-over { border-color: #b3261e; background: #d98d96; color: #36070d; }
html[data-ui-theme="ae"] .gt3d-confirm-box { border-radius: 0; background: #c6c8d3; color: #1f263a; border: 2px solid #63677c; box-shadow: inset 2px 2px #eceef8, inset -2px -2px #7a7e95, 0 16px 36px rgba(0,0,0,0.48); }
html[data-ui-theme="ae"] .gt3d-confirm-box h3 { color: #161d30; }
html[data-ui-theme="ae"] .gt3d-confirm-box p { color: #3a4259; }
html[data-ui-theme="endfield"] .gt3d-chk { border-radius: 0; background: #ffffff; color: #161616; border: 2px solid #161616; box-shadow: 6px 6px 0 rgba(22,22,22,0.24); }
html[data-ui-theme="endfield"] .gt3d-chk-head { background: #161616; color: #ededed; border-bottom: 2px solid #fffa00; }
html[data-ui-theme="endfield"] .gt3d-chk-head strong { color: #ffffff; }
html[data-ui-theme="endfield"] .gt3d-chk-head .gt3d-btn { background: #2b2b2b; color: #ededed; border-color: #555; }
html[data-ui-theme="endfield"] .gt3d-chk-head .gt3d-btn.active { background: #fffa00; color: #161616; border-color: #fffa00; }
html[data-ui-theme="endfield"] .gt3d-chk-sel { border-radius: 0; background: #242424; color: #fff; border-color: #4f4f4b; }
html[data-ui-theme="endfield"] .gt3d-chk-add { background: #f2f2ee; border-bottom-color: #d0d0ca; }
html[data-ui-theme="endfield"] .gt3d-chk-target, html[data-ui-theme="endfield"] .gt3d-chk-mat, html[data-ui-theme="endfield"] .gt3d-chk-step, html[data-ui-theme="endfield"] .gt3d-chk-pick-row { border-radius: 0; background: #f4f4f0; border-color: #c8c8c2; color: #161616; }
html[data-ui-theme="endfield"] .gt3d-chk-step-info .nm { color: #161616; }
html[data-ui-theme="endfield"] .gt3d-chk-step-info .sub, html[data-ui-theme="endfield"] .gt3d-chk-mat-info .qty, html[data-ui-theme="endfield"] .gt3d-chk-sec-h { color: #555550; }
html[data-ui-theme="endfield"] .gt3d-chk-mat.miss { background: #fff0ef; border-color: #b3261e; }
html[data-ui-theme="endfield"] .gt3d-chk-mat-info .miss-txt { color: #b3261e; }
html[data-ui-theme="endfield"] .gt3d-chk-mat.ok { background: #eef9f2; border-color: #1c7c48; }
html[data-ui-theme="endfield"] .gt3d-chk-mat-info .ok-txt { color: #1c7c48; }
html[data-ui-theme="endfield"] .gt3d-mini-btn { border-radius: 0; background: #ecece6; color: #161616; border-color: #9e9e96; }
html[data-ui-theme="endfield"] .gt3d-mini-btn.primary { background: #161616; color: #fffa00; border-color: #161616; }
html[data-ui-theme="endfield"] .gt3d-chk-drop, html[data-ui-theme="endfield"] .gt3d-chk-pick-box { border-radius: 0; background: #ffffff; border: 2px solid #161616; }
html[data-ui-theme="endfield"] .gt3d-chk-pick-head { background: #161616; color: #fff; }
html[data-ui-theme="endfield"] .gt3d-chk-drop-row { color: #161616; }
html[data-ui-theme="endfield"] .gt3d-chk-drop-row:hover { background: #fffa00; }
html[data-ui-theme="endfield"] .gt3d-add-chk-btn { border-radius: 0; background: #161616; border-color: #161616; color: #fffa00; }
html[data-ui-theme="endfield"] .gt3d-bag-trash { border-radius: 0; border-color: #b3261e; background: #fff0ef; color: #b3261e; }
html[data-ui-theme="endfield"] .gt3d-bag-trash.drop-over { background: #b3261e; color: #ffffff; }
html[data-ui-theme="endfield"] .gt3d-confirm-box { border-radius: 0; background: #ffffff; color: #161616; border: 2px solid #161616; box-shadow: 6px 6px 0 rgba(22,22,22,0.28); }
html[data-ui-theme="endfield"] .gt3d-confirm-box h3 { color: #161616; }
html[data-ui-theme="endfield"] .gt3d-confirm-box p { color: #4a4a46; }

/* ── 多人领地区块标牌、队友 3D 实时光标与移动端自适应 ── */
.gt3d-mp-chunk-tag {
  position: absolute;
  left: 0;
  top: 0;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(12, 17, 24, 0.88);
  border: 1.5px solid var(--mc, #58b4ff);
  color: #edf4ff;
  font: 600 11px/1.3 system-ui, "Microsoft YaHei", sans-serif;
  white-space: nowrap;
  pointer-events: none;
  box-shadow: 0 3px 10px rgba(0, 0, 0, 0.45);
}
.gt3d-mp-chunk-tag .dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #6c788a;
}
.gt3d-mp-chunk-tag .dot.on { background: #4fc98a; box-shadow: 0 0 6px #4fc98a; }
.gt3d-mp-chunk-tag .ck { color: #8fa3bd; font: 500 10px ui-monospace, Consolas, monospace; }
.gt3d-mp-cursor {
  position: absolute;
  left: 0;
  top: 0;
  display: inline-flex;
  align-items: flex-start;
  gap: 3px;
  pointer-events: none;
  transform-origin: 0 0;
  will-change: transform;
  z-index: 6;
}
.gt3d-mp-cursor .ptr-svg {
  width: 17px;
  height: 20px;
  flex: none;
  filter: drop-shadow(0 2px 4px rgba(0, 0, 0, 0.65));
}
.gt3d-mp-cursor.viewport {
  align-items: center;
  gap: 5px;
}
.gt3d-mp-cursor .vp-svg {
  width: 22px;
  height: 22px;
  flex: none;
  filter: drop-shadow(0 2px 6px rgba(0, 0, 0, 0.7));
}
.gt3d-mp-cursor .nm {
  margin-top: 10px;
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--mc, #ff8f5c);
  color: #0b0e12;
  font: 700 10.5px/1.25 system-ui, "Microsoft YaHei", sans-serif;
  white-space: nowrap;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.45);
}
.gt3d-mp-cursor.viewport .nm {
  margin-top: 0;
  border-radius: 999px;
  background: rgba(12, 18, 26, 0.90);
  color: #edf5ff;
  border: 1.5px solid var(--mc, #ff8f5c);
}
/* 3D 队友选中机器角标（贴在对应机器右上角顶面） */
.gt3d-mp-sel-badges {
  position: absolute;
  left: 0;
  top: 0;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  pointer-events: none;
  z-index: 5;
}
.gt3d-mp-sel-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 6px;
  border-radius: 999px;
  background: rgba(10, 15, 22, 0.90);
  border: 1.5px solid var(--mc, #ff8f5c);
  color: #f0f6ff;
  font: 700 10px/1.3 system-ui, "Microsoft YaHei", sans-serif;
  white-space: nowrap;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.55);
}
.gt3d-mp-sel-pill i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--mc, #ff8f5c);
  box-shadow: 0 0 5px var(--mc, #ff8f5c);
  display: inline-block;
}
.gt3d-mp-owner-pill {
  padding: 2px 7px;
  border-radius: 999px;
  border: 1px solid var(--mc, #58b4ff);
  color: var(--mc, #58b4ff);
  font: 600 10.5px/1.2 system-ui, "Microsoft YaHei", sans-serif;
  white-space: nowrap;
  flex: none;
}
.gt3d-mp-fence-btn {
  position: absolute;
  left: 0;
  top: 0;
  min-width: 24px !important;
  min-height: 24px !important;
  height: 24px !important;
  padding: 0 6px !important;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  border: 1.5px solid #e0a13c;
  background: rgba(28, 20, 10, 0.92);
  color: #ffe3a3;
  font: 700 13px/1 system-ui, "Microsoft YaHei", sans-serif;
  cursor: pointer;
  pointer-events: auto;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.55);
  transition: background 0.12s, border-color 0.12s, color 0.12s;
  z-index: 6;
}
.gt3d-mp-fence-btn:hover {
  background: #3d2a12;
  border-color: #ffd06b;
  color: #ffffff;
}
.gt3d-mp-fence-btn.selected {
  background: #1c4a34;
  border-color: #4fc98a;
  color: #d8ffea;
  padding: 0 10px !important;
  font-size: 11px;
  white-space: nowrap;
}
@media (max-width: 820px) {
  .gt3d-shell {
    grid-template-columns: 1fr;
    grid-template-rows: auto 1fr auto;
    grid-template-areas:
      "top"
      "stage"
      "bottom";
  }
  .gt3d-mob-only { display: inline-flex; align-items: center; justify-content: center; }
  .gt3d-btn kbd { display: none; }
  /* 顶栏：强制单行横向滚动，彻底消灭 4 行堆叠遮挡 */
  .gt3d-top {
    flex-wrap: nowrap;
    overflow-x: auto;
    overflow-y: hidden;
    -webkit-overflow-scrolling: touch;
    scrollbar-width: none;
    height: 40px;
    min-height: 40px;
    padding: 0 8px;
    gap: 5px;
  }
  .gt3d-top::-webkit-scrollbar, .gt3d-bottom::-webkit-scrollbar { display: none; }
  .gt3d-brand { font-size: 12px; letter-spacing: 0.2px; flex: none; }
  .gt3d-ver-btn, .gt3d-stat, .gt3d-top-search, .gt3d-top .gt3d-spacer, #gt3d-btn-theme, #gt3d-btn-sync { display: none !important; }
  .gt3d-top .gt3d-btn { padding: 4px 8px; font-size: 11.5px; flex: none; height: 28px; min-height: 28px; display: inline-flex; align-items: center; }
  #gt3d-btn-close { margin-left: auto; }
  /* 底栏：强制单行紧凑横滑，仅占 42px */
  .gt3d-bottom {
    flex-wrap: nowrap;
    overflow-x: auto;
    overflow-y: hidden;
    -webkit-overflow-scrolling: touch;
    scrollbar-width: none;
    height: 42px;
    min-height: 42px;
    padding: 0 8px;
    gap: 6px;
  }
  .gt3d-bottom .gt3d-group { flex: none; flex-wrap: nowrap; }
  .gt3d-bottom .gt3d-spacer { display: none; }
  .gt3d-bottom .gt3d-btn { padding: 4px 8px; font-size: 11.5px; flex: none; height: 28px; min-height: 28px; display: inline-flex; align-items: center; }
  .gt3d-badge, .gt3d-mode-badge { display: none !important; }
  .gt3d-map-card { top: 8px; left: 8px; }
  /* 移动端属性/访客面板：默认隐藏不遮挡画面，仅按需展开并自带顶部「收起 ×」关闭栏 */
  .gt3d-right {
    display: none;
    position: fixed;
    left: 8px;
    right: 8px;
    bottom: 48px;
    width: auto;
    max-height: 46vh;
    border-radius: 10px;
    border: 1px solid #354558;
    border-left: 1px solid #354558;
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.65);
    z-index: 25;
    padding-top: 6px;
  }
  .gt3d-right.mob-open { display: flex; flex-direction: column; overflow-y: auto; gap: 6px; padding: 8px 10px 10px; }
  .gt3d-mob-sheet-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-bottom: 6px;
    margin-bottom: 2px;
    border-bottom: 1px solid #243040;
    flex: none;
  }
  .gt3d-mob-pill {
    width: 34px;
    height: 4px;
    border-radius: 999px;
    background: #485b74;
    margin-left: calc(50% - 17px);
  }
  .gt3d-stage, .gt3d-gl { touch-action: none !important; }
  /* ── 移动端重新设计的机器 / 箱子底部抽屉窗体（全宽自适应、大触控区、零溢出）── */
  .gt3d-desk-hint { display: none !important; }
  .gt3d-win {
    position: fixed !important;
    inset: 0 !important;
    width: 100vw !important;
    height: 100dvh !important;
    min-width: 0 !important;
    max-width: none !important;
    max-height: 100dvh !important;
    border-radius: 0 !important;
    border: none !important;
    box-shadow: none !important;
    z-index: 42;
  }
  .gt3d-win-mob-handle {
    display: none !important;
  }
  .gt3d-win-mob-handle > i {
    width: 38px;
    height: 4px;
    border-radius: 999px;
    background: #4e627c;
  }
  .gt3d-win-head {
    padding: max(10px, env(safe-area-inset-top)) 12px 10px;
    gap: 7px;
    cursor: default;
    flex: none;
  }
  .gt3d-win-head img { width: 26px; height: 26px; }
  .gt3d-win-title { font-size: 13.5px; }
  .gt3d-win-head .gt3d-btn {
    height: 30px;
    min-height: 30px;
    padding: 0 9px !important;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 12px !important;
  }
  .gt3d-win-body {
    flex: 1;
    min-height: 0;
    padding: 10px 12px max(16px, env(safe-area-inset-bottom));
    gap: 10px;
    -webkit-overflow-scrolling: touch;
  }
  .gt3d-win-acts {
    display: flex !important;
    flex-shrink: 0;
    flex-wrap: nowrap;
    overflow-x: auto;
    overflow-y: hidden;
    -webkit-overflow-scrolling: touch;
    scrollbar-width: none;
    gap: 6px;
    padding-bottom: 2px;
  }
  .gt3d-win-acts::-webkit-scrollbar { display: none; }
  .gt3d-win-acts .gt3d-btn {
    flex: none;
    height: 34px;
    min-height: 34px;
    padding: 0 11px;
    font-size: 12px;
    border-radius: 7px;
  }
  .gt3d-cell-grid, .gt3d-cell-grid.compact {
    width: 100% !important;
    grid-template-columns: repeat(auto-fill, minmax(46px, 1fr)) !important;
    gap: 5px !important;
    max-height: 48dvh !important;
    padding: 3px !important;
  }
  .gt3d-cell {
    width: 100% !important;
    height: 46px !important;
    border-radius: 6px !important;
    touch-action: manipulation !important;
  }
  .gt3d-cell img { width: 32px; height: 32px; }
  .gt3d-cell .cq { font-size: 10.5px; right: 3px; bottom: 1px; }
  .gt3d-fluid-row { min-height: 34px; font-size: 12.5px; padding: 6px 10px; border-radius: 6px; }
  /* 移动端随身背包、诊断面板、合成清单同步全屏，顶栏关闭按钮永远固定可见不超屏 */
  .gt3d-bag {
    position: fixed !important;
    inset: 0 !important;
    width: 100vw !important;
    height: 100dvh !important;
    max-width: none !important;
    max-height: 100dvh !important;
    border-radius: 0 !important;
    border: none !important;
    z-index: 46;
  }
  .gt3d-bag-head { padding: max(10px, env(safe-area-inset-top)) 12px 10px; gap: 6px; cursor: default; flex-wrap: nowrap; overflow-x: auto; flex: none; }
  .gt3d-bag-body { flex: 1; min-height: 0; overflow-y: auto; padding: 10px 12px max(16px, env(safe-area-inset-bottom)); }
  .gt3d-diag, .gt3d-chk, .gt3d-build {
    position: fixed !important;
    inset: 0 !important;
    width: 100vw !important;
    height: 100dvh !important;
    max-width: none !important;
    max-height: 100dvh !important;
    transform: none !important;
    border-radius: 0 !important;
    border: none !important;
    z-index: 48 !important;
  }
}

/* 配方图鉴与计划共用窗口，复用宿主主题的文字色。 */
.gt3d-chk { --ca-accent: #83dcc5; --ca-ink: #0f2429; --ca-low: #ffab92; --ca-edge: color-mix(in srgb,currentColor 18%,transparent); --ca-well: color-mix(in srgb,currentColor 5%,transparent); }
html:is([data-ui-theme="ae"],[data-ui-theme="endfield"]) .gt3d-chk { --ca-accent: #146557; --ca-ink: white; --ca-low: #a43519; }
.gt3d-chk[data-view="atlas"] { width: 960px; height: 670px; }
.ca-progress { padding: 10px; background: var(--ca-well); border-radius: 5px; }
.ca-progress progress { display: block; width: 100%; height: 6px; margin-top: 7px; accent-color: var(--ca-accent); }
.gt3d-chk .ca-link { color: inherit; text-align: left; background: none; border: none; padding: 4px 0; font-size: 13px; }
.gt3d-chk :is(.ca-link,.gt3d-chk-mat-top):hover { color: var(--ca-accent); text-decoration: underline; }
.gt3d-chk:not(.mini) .gt3d-chk-body { padding: 12px; gap: 14px; }
.gt3d-chk:not(.mini) .gt3d-chk-sec-h { font-size: 13px; }
.gt3d-chk:not(.mini) :is(.gt3d-chk-mat,.gt3d-chk-target,.gt3d-chk-step) { padding: 8px; }
.gt3d-chk:not(.mini) .gt3d-mini-btn { font-size: 12px; padding: 5px 7px; }
.gt3d-chk .ca-row button[data-bookmark-recipe] { font-size: 18px; line-height: 1; padding: 5px; }
.gt3d-chk .ca-row button[data-bookmark-recipe][aria-pressed=true] { color: #f9bd42; background: #42331b; border-color: #ba8531; }
.gt3d-chk[data-view="atlas"] :is(.gt3d-plan-bar,.gt3d-chk-add,.gt3d-chk-body), .gt3d-chk[data-view="plan"] .gt3d-atlas { display: none; }
.gt3d-chk-head { flex: none; gap: 7px; padding: 9px 10px; }
.gt3d-chk-head .gt3d-btn { font-size: 12px; padding: 6px 10px; }
.gt3d-chk-head strong { margin-right: 6px; font-size: 14px; }
.gt3d-feedback { flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.gt3d-plan-bar { display: flex; padding: 8px; gap: 6px; align-items: center; }
.gt3d-chk-body { min-height: 0; overscroll-behavior: contain; }
.gt3d-chk-body > * { flex: none; }
.gt3d-atlas { display: grid; grid-template-columns: 35% minmax(0,1fr); flex: 1; min-height: 0; font-variant-numeric: tabular-nums; }
.ca-index, .ca-detail { min-width: 0; min-height: 0; padding: 12px; overflow: auto; overscroll-behavior: contain; scrollbar-width: thin; }
.ca-index { display: flex; flex-direction: column; gap: 9px; border-right: 1px solid var(--ca-edge); }
.ca-detail { padding: 14px 18px; background: var(--ca-well); }
.ca-row { display: flex; align-items: center; gap: 6px; }
.gt3d-atlas :is(input,select,button) { min-width: 0; padding: 6px 9px; font: inherit; color: inherit; background: var(--ca-well); border: 1px solid var(--ca-edge); border-radius: 4px; box-shadow: none; height: auto; }
.gt3d-atlas button { cursor: pointer; line-height: 1.25; }
.gt3d-atlas button:is(:hover,:focus-visible):enabled { border-color: var(--ca-accent); }
.gt3d-atlas button[aria-pressed=true] { border-color: var(--ca-accent); color: var(--ca-accent); background: color-mix(in srgb,var(--ca-accent) 12%,transparent); }
.gt3d-atlas button.ca-primary { background: var(--ca-accent); color: var(--ca-ink); font-weight: 700; min-width: 110px; }
.gt3d-atlas button.ca-primary:hover:enabled { filter: brightness(1.12); }
.gt3d-atlas button:disabled { opacity: .46; cursor: default; }
.gt3d-atlas img { object-fit: contain; width: 28px; height: 28px; flex: none; image-rendering: pixelated; }
.ca-index input, .ca-filters button, .ca-row > b { flex: 1; }
.ca-index select { max-width: 40%; }
.ca-index option { background: Canvas; color: CanvasText; }
.ca-pages { font-size: 12px; margin-bottom: 9px; }
.ca-pages > span { margin-right: auto; opacity: .8; }
.ca-pages button { padding: 4px 9px; }
.ca-grid { display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); gap: 5px; }
.ca-grid button { position: relative; padding: 6px 2px; font-size: 11px; text-align: center; }
.ca-grid button > span:last-of-type { display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; margin-top: 4px; }
.ca-grid small { position: absolute; right: 3px; top: 2px; font-size: 10px; padding: 1px 3px; color: white; background: #101821de; border-radius: 3px; }
.ca-list { min-height: 0; overflow-y: auto; flex: 1; scrollbar-width: thin; }
.ca-tip, .ca-empty { text-align: center; font-size: 12px; opacity: .8; }
.ca-empty { padding: 32px 4px; line-height: 2.4; }
.ca-heading { margin-bottom: 12px; }
.ca-heading b { display: flex; align-items: center; gap: 8px; font-size: 16px; }
.ca-card { padding: 10px 14px 14px; margin-top: 12px; border: 1px solid var(--ca-edge); border-radius: 6px; background: var(--ca-well); display: grid; gap: 10px; grid-template-columns: minmax(0,1fr); }
.ca-flow { display: grid; grid-template-columns: minmax(0, 1.75fr) 22px minmax(0, 1fr); gap: 8px; align-items: center; }
.ca-flow strong { color: var(--ca-accent); font-size: 19px; }
.ca-flow > div { display: grid; grid-template-columns: repeat(auto-fit,minmax(min(100%,128px),1fr)); gap: 5px; }
.gt3d-atlas .ca-slot { display: flex; gap: 6px; align-items: center; text-align: left; overflow-wrap: anywhere; padding: 7px; }
.ca-slot small { display: block; font-size: 11px; margin-top: 3px; font-weight: 600; }
.ca-flow > div:last-child small, .ca-controls > span { color: var(--ca-accent); }
.gt3d-chk .ca-lack { color: var(--ca-low); }
.ca-controls, .ca-actions { flex-wrap: wrap; }
.ca-controls input { width: 66px; }
.ca-controls > span { margin-left: auto; font-size: 12px; }
.ca-actions { border-top: 1px solid var(--ca-edge); padding-top: 10px; justify-content: flex-end; }
.ca-actions button:first-child { margin-right: auto; }
@media (max-width: 820px) {
  .gt3d-chk.open { z-index: 100005 !important; }
  .gt3d-chk-head { padding: 8px; gap: 4px; }
  .gt3d-chk-head .gt3d-btn { padding: 7px; }
  .gt3d-plan-bar { flex-wrap: wrap; }
  .gt3d-atlas { grid-template-columns: 40% minmax(0,1fr); }
  .ca-index, .ca-detail, .ca-card { padding: 8px; }
  .ca-filters button { padding-inline: 2px; }
  .ca-grid { grid-template-columns: repeat(4,minmax(0,1fr)); }
  .ca-tip { display: none; }
}
@media (max-width: 650px) {
  .gt3d-atlas { grid-template-columns: minmax(0,1fr); grid-template-rows: auto minmax(0,1fr); }
  .ca-index { border-right: none; border-bottom: 1px solid var(--ca-edge); gap: 6px; max-height: 39dvh; }
  .ca-index .ca-list { flex: auto; }
  .ca-list .ca-pages { position: absolute; right: 10px; margin-top: -35px; }
  .ca-list .ca-pages span { display: none; }
  .ca-filters { margin-right: 115px; gap: 3px; }
  .ca-filters button { font-size: 11px; flex: auto; }
  .ca-grid { grid-template-columns: repeat(5,minmax(0,1fr)); max-height: 128px; }
  .ca-controls > span { flex-basis: 100%; }
  .ca-flow { grid-template-columns: minmax(0,1.3fr) 18px minmax(0,1fr); gap: 4px; }
  .ca-heading b { font-size: 14px; }
  .gt3d-chk-mat-grid { grid-template-columns: 1fr; }
  .gt3d-chk-target { flex-wrap: wrap; }
  .gt3d-chk-target .nm { min-width: 65px; }
  .gt3d-chk-head:has(.gt3d-feedback:not(:empty)) { flex-wrap: wrap; }
  .gt3d-feedback:not(:empty) { order: 2; flex-basis: 100%; }
  #gt3d-chk-mini { margin-left: auto; }
}
`;
