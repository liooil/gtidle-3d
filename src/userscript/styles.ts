/** 隔离前缀 gt3d-* 的内联样式，避免污染宿主 GTIdle 的 CSS */
export const USERSCRIPT_CSS = `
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
}
.gt3d-gl { display: block; width: 100%; height: 100%; }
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
.gt3d-tag.selected {
  border-color: #79e6ff;
  background: rgba(16, 36, 48, 0.94);
  z-index: 2;
}
.gt3d-tag .tid {
  font: 10px/1.2 ui-monospace, Consolas, monospace;
  color: #8cb2d8;
}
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
.gt3d-port-list { display: flex; flex-wrap: wrap; gap: 6px; }
.gt3d-port-chip {
  font-size: 11px;
  padding: 3px 8px;
  border-radius: 4px;
  border: 1px solid #2c3846;
  background: #10161d;
  color: #b7c4d4;
  cursor: pointer;
}
.gt3d-port-chip:hover { border-color: #e0a13c; color: #fff; }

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
.gt3d-bag-body {
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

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
`;
