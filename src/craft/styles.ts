export const CRAFT_CSS = `
.gtidle-craft-tip {
  position: fixed; z-index: 100030; pointer-events: none; box-sizing: border-box;
  width: max-content; max-width: min(300px, calc(100vw - 16px)); padding: 5px 9px;
  font: 13px/1.45 system-ui, sans-serif; white-space: normal; overflow-wrap: anywhere;
  color: #f1f6fb; background: #19222c; border: 1px solid #63877e; border-radius: 5px;
  box-shadow: 0 3px 10px #0005;
}
html[data-ui-theme="ae"] .gtidle-craft-tip { background: #33394b; border-color: #25a4bc; border-radius: 0; }
html[data-ui-theme="endfield"] .gtidle-craft-tip { background: #161616; border-color: #fffa00; border-radius: 0; }
#app .topbar #gtidle-craft-launch {
  padding: 6px 11px; min-height: 34px; font: 700 14px/1.2 monospace; white-space: nowrap;
}
#app .topbar .gtos-launch { letter-spacing: normal; }
@media (max-width: 760px) {
  #app .topbar #gtidle-craft-launch { padding-inline: 6px; }
}
#gtidle-craft-launch.floating {
  position: fixed; bottom: 78px; right: 18px; z-index: 99990;
  padding: 8px 16px; background: #19222c; color: #83dcc5; border: 1px solid #47766c;
  border-radius: 6px; cursor: pointer;
}
.gt3d-chk .gt3d-btn {
  font: inherit;
  font-size: 12px;
  color: #d6dce6;
  background: #1b212a;
  border: 1px solid #2a3340;
  border-radius: 4px;
  padding: 4px 10px;
  cursor: pointer;
}
.gt3d-chk .gt3d-btn:hover { background: #242d39; border-color: #3f4e60; }
.gt3d-chk .gt3d-btn.active { background: #293848; border-color: #e0a13c; color: #fff; }
.gt3d-chk .gt3d-btn.ov-active { background: #233344; border-color: #4aa8d8; color: #e8f6ff; }
.gt3d-chk .gt3d-btn.danger { border-color: #633131; color: #f2a8a8; }
.gt3d-chk .gt3d-btn.danger:hover { background: #3b1c1c; }
.gt3d-chk .gt3d-hint { font-size: 11px; color: #6c7686; margin: 5px 0 10px; }
.gt3d-chk .gt3d-search {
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
.gt3d-chk .gt3d-search:focus { border-color: #e0a13c; }
.gt3d-chk .gt3d-search::placeholder { color: #677589; }
.gt3d-chk .gt3d-num-input {
  width: 64px;
  background: #0c1015;
  color: #eef3fa;
  border: 1px solid #2b3644;
  border-radius: 4px;
  padding: 2px 6px;
  font: 12px ui-monospace, Consolas, monospace;
}

.gt3d-chk .gt3d-recipe-pill {
  padding: 1px 5px;
  border-radius: 3px;
  background: #1a2430;
  border: 1px solid #304154;
  color: #e6c072;
  font-size: 10.5px;
}
.gt3d-chk .gt3d-recipe-arrow {
  color: #e0a13c;
  font-weight: 700;
  font-size: 14px;
  padding: 0 3px;
}
html[data-ui-theme="ae"] .gt3d-chk .gt3d-btn {
  border-radius: 0;
  background: #9fa5bc;
  color: #22293d;
  border-color: #61677e;
  box-shadow: inset 2px 2px #eceef8, inset -2px -2px #74788f;
  text-shadow: 0 1px #ffffff55;
}
html[data-ui-theme="ae"] .gt3d-chk .gt3d-btn:hover { background: #b5bbcf; border-color: #467b94; }
html[data-ui-theme="ae"] .gt3d-chk .gt3d-btn.active,
html[data-ui-theme="ae"] .gt3d-chk .gt3d-btn.ov-active {
  background: #bbcbd6;
  border-color: #007d97;
  color: #064d60;
  box-shadow: inset 2px 2px #7a7e95, inset -2px -2px #e9ebf5, inset 0 0 0 2px #25a3bd;
}
html[data-ui-theme="ae"] .gt3d-chk .gt3d-btn.danger { background: #c29ca4; border-color: #8c4c57; color: #52131d; }
html[data-ui-theme="ae"] .gt3d-chk .gt3d-btn.danger:hover { background: #cfadb4; }
html[data-ui-theme="ae"] .gt3d-chk .gt3d-hint { color: #4d536a; }
html[data-ui-theme="ae"] .gt3d-chk .gt3d-search,
html[data-ui-theme="ae"] .gt3d-chk .gt3d-num-input,
html[data-ui-theme="ae"] .gt3d-chk input[type="number"] {
  border-radius: 0;
  background: #9299b0;
  color: #1c2235;
  border-color: #62697f;
  box-shadow: inset 2px 2px #7a7e95, inset -2px -2px #e9ebf5;
}
html[data-ui-theme="ae"] .gt3d-chk .gt3d-search::placeholder,
html[data-ui-theme="ae"] .gt3d-chk input[type="number"]::placeholder { color: #404860; }
html[data-ui-theme="ae"] .gt3d-chk .gt3d-recipe-pill { border-radius: 0; background: #a7adc2; border-color: #6c7288; color: #194d5e; }
html[data-ui-theme="ae"] .gt3d-chk .gt3d-recipe-arrow { color: #05677c; }
html[data-ui-theme="endfield"] .gt3d-chk .gt3d-btn {
  border-radius: 0;
  background: #f0f0ec;
  color: #161616;
  border-color: #bdbdb7;
}
html[data-ui-theme="endfield"] .gt3d-chk .gt3d-btn:hover { background: #e3e3dd; border-color: #161616; }
html[data-ui-theme="endfield"] .gt3d-chk .gt3d-btn.active,
html[data-ui-theme="endfield"] .gt3d-chk .gt3d-btn.ov-active {
  background: #161616;
  color: #fffa00;
  border-color: #161616;
  font-weight: 600;
}
html[data-ui-theme="endfield"] .gt3d-chk .gt3d-btn.danger { background: #fff0ef; border-color: #b3261e; color: #b3261e; }
html[data-ui-theme="endfield"] .gt3d-chk .gt3d-btn.danger:hover { background: #b3261e; color: #fff; }
html[data-ui-theme="endfield"] .gt3d-chk .gt3d-hint { color: #5c5c58; }
html[data-ui-theme="endfield"] .gt3d-chk .gt3d-search,
html[data-ui-theme="endfield"] .gt3d-chk .gt3d-num-input,
html[data-ui-theme="endfield"] .gt3d-chk input[type="number"] {
  border-radius: 0;
  background: #ffffff;
  color: #161616;
  border-color: #9e9e98;
}
html[data-ui-theme="endfield"] .gt3d-chk .gt3d-search:focus,
html[data-ui-theme="endfield"] .gt3d-chk input[type="number"]:focus { border-color: #161616; }
html[data-ui-theme="endfield"] .gt3d-chk .gt3d-recipe-pill { border-radius: 0; background: #161616; border-color: #161616; color: #fffa00; }
html[data-ui-theme="endfield"] .gt3d-chk .gt3d-recipe-arrow { color: #161616; }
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
  background: #0f141b;
  color: #dbe3ef;
  border: 1px solid #3c4d62;
  border-radius: 8px;
  box-shadow: 0 18px 46px rgba(0, 0, 0, 0.72);
  font: 12.5px/1.45 system-ui, "Segoe UI", "Microsoft YaHei", sans-serif;
  overflow: hidden;
}
.gt3d-chk.open { display: flex; }
.gt3d-chk.mini { width: 340px; max-height: min(480px, 100dvh - 68px); }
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
  min-height: 38px;
  position: relative;
  display: flex;
  gap: 8px;
  align-items: center;
  background: #0d1218;
  color: #e6eef8;
  border: 1px solid #354457;
  border-radius: 4px;
  padding: 7px 10px;
  font-size: 13px;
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
.gt3d-chk .ca-pin-live { flex-basis: 100%; color: var(--ca-machine); }
.gt3d-chk .ca-receipt { color: var(--ca-accent); font-size: 12px; margin: 3px 2px 0; }
.gt3d-chk .ca-pin-warning { text-align: center; }
.gt3d-chk[data-view=atlas] .ca-pin-warning { display: none; }
.gt3d-chk .st-pinned .ca-badge { font-size: 11px; }
.gt3d-chk .st-pinned .gt3d-chk-step-main > button:not([data-toggle-feed]) { padding-inline: 4px; }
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
.gt3d-chk-body { font-variant-numeric: tabular-nums; scrollbar-width: thin; overflow-wrap: anywhere; }
.gt3d-chk-sec { display: grid; grid-template-columns: minmax(0,1fr); gap: 5px; }
.gt3d-chk-sec-h, .gt3d-chk-target, .gt3d-chk-mat, .gt3d-chk-step-main, .gt3d-chk-feed, .gt3d-chk-byp, .ca-step-actions {
  display: flex; align-items: center; gap: 5px;
}
.gt3d-chk-sec-h { justify-content: space-between; font-weight: 650; min-height: 30px; }
.gt3d-chk-sec-h progress { flex: 1; min-width: 34px; width: 0; height: 7px; accent-color: var(--ca-accent); }
.gt3d-chk-body button, .gt3d-chk-picker .gt3d-mini-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 5px; padding: 5px 7px;
  max-width: 100%; min-width: 0; min-height: 30px !important; cursor: pointer; font: inherit; color: inherit;
  background: var(--ca-well); border: 1px solid var(--ca-edge); border-radius: 4px; text-shadow: none; box-shadow: none;
}
.gt3d-chk-body button:hover, .gt3d-chk-picker .gt3d-mini-btn:hover { border-color: var(--ca-accent); }
.gt3d-chk-body button.primary, .gt3d-chk-picker .gt3d-mini-btn.primary {
  background: var(--ca-accent); color: var(--ca-ink); border-color: var(--ca-accent); font-weight: 700; white-space: nowrap;
}
.gt3d-chk-body :is(.ca-section, .ca-link, [data-toggle-feed]) {
  padding: 2px; background: transparent; border-color: transparent; justify-content: start; text-align: left;
}
.gt3d-chk-body .ca-section { font-weight: 700; gap: 8px; }
.gt3d-chk-body .ca-link, .gt3d-chk-body [data-toggle-feed] { flex: 1; min-width: 0; }
.gt3d-chk-body img { width: 24px; height: 24px; flex: none; object-fit: contain; image-rendering: pixelated; }
.gt3d-chk-body .ca-preview > span { display: inline-flex; align-items: center; gap: 3px; color: var(--ca-low); }
.gt3d-chk-body .ca-preview, .gt3d-chk-body .ca-section { flex-wrap: wrap; }
.gt3d-chk-body .ca-stock-toggle { margin-left: auto; }
.gt3d-chk-body .ca-stock-toggle[aria-pressed=true] { color: var(--ca-accent); border-color: currentColor; }
.gt3d-chk-body .ca-stock-info { flex-basis: 100%; }
.gt3d-chk-body .gt3d-chk-mat { flex-wrap: wrap; }
.gt3d-chk-body .ca-preview { display: flex; align-items: center; gap: 4px; }
.gt3d-chk-body .ca-preview img { width: 21px; height: 21px; }
.gt3d-chk-targets, .gt3d-chk-mat-grid, .gt3d-chk-steps { display: grid; grid-template-columns: minmax(0,1fr); gap: 5px; }
.gt3d-chk-mat-grid { grid-template-columns: repeat(auto-fit,minmax(min(100%,215px),1fr)); }
.gt3d-chk-target, .gt3d-chk-mat, .gt3d-chk-step {
  padding: 5px 7px; border-radius: 5px; background: var(--ca-well); border: 1px solid var(--ca-edge);
}
.ca-owned { display: flex; align-items: center; gap: 4px; white-space: nowrap; }
.ca-mat-info { flex: 1; min-width: 0; }
.ca-mat-info b { display: block; color: var(--ca-text); }
.gt3d-chk-body button[data-trem] { color: var(--ca-low); }
.gt3d-chk-step { border-left: 3px solid var(--ca-accent); }
.gt3d-chk-step.st-machine { border-left-color: var(--ca-machine); }
.gt3d-chk .st-machine .ca-badge { color: var(--ca-machine); }
.gt3d-chk-step.st-blocked { border-left-color: var(--ca-low); }
.gt3d-chk .st-blocked .ca-badge { color: var(--ca-low); }
.gt3d-chk-step.st-done [data-toggle-feed] b { text-decoration: line-through; }
.gt3d-chk-step-main strong { margin-right: auto; }
.gt3d-chk-step-main input[type=checkbox] { width: 17px; height: 17px; accent-color: var(--ca-accent); }
.gt3d-chk-feed, .gt3d-chk-byp, .ca-step-actions { flex-wrap: wrap; }
.gt3d-chk-feed { margin-top: 6px; border-top: 1px dashed var(--ca-edge); padding: 8px 2px 2px; gap: 7px; }
.ca-step-facts, .ca-step-actions { flex-basis: 100%; }
.gt3d-chk-feed img { width: 20px; height: 20px; }
.gt3d-chk .gt3d-chk-feed button.ca-lack { color: var(--ca-low); }
.gt3d-chk-body :is([data-loc-step],[data-trem],[data-find-item],[data-pick-rec]) { flex: none; padding-inline: 6px; }
.gt3d-chk-step-main, .gt3d-chk-body [data-toggle-feed] { flex-wrap: nowrap; white-space: nowrap; }
.gt3d-chk-step-main > :not([data-toggle-feed]), .gt3d-chk-body [data-toggle-feed] > :not(b) { flex: none; }
.gt3d-chk-body [data-toggle-feed] b { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.gt3d-chk-body .ca-badge :is(img,svg) { width: 18px; height: 18px; flex: none; }
.gt3d-chk.mini[data-view=plan] { height: 480px; }
.gt3d-chk.mini .gt3d-chk-body { gap: 6px; }
.gt3d-chk.mini .gt3d-chk-sec { gap: 3px; }
.gt3d-chk.mini :is(.gt3d-chk-target,.gt3d-chk-mat,.gt3d-chk-step) { padding: 4px; }
.gt3d-chk.mini .gt3d-chk-step-main, .gt3d-chk.mini [data-toggle-feed] { gap: 3px; }
.gt3d-chk.mini .gt3d-chk-target { flex-wrap: wrap; }
.gt3d-chk .gt3d-chk-target .ca-link { min-width: 70px; }
.gt3d-chk .gt3d-chk-target input { width: 71px; padding-inline: 3px; }
.gt3d-chk .gt3d-chk-sec-h { flex-wrap: wrap; }
.gt3d-chk.mini .ca-badge { padding-inline: 4px; }
.gt3d-chk.mini .gt3d-chk-sec-h { gap: 4px; }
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
html[data-ui-theme="ae"] .gt3d-chk-pick-row { border-radius: 0; background: #b7bdce; border-color: #7d839b; color: #1e2538; }
html[data-ui-theme="ae"] .gt3d-chk-drop, html[data-ui-theme="ae"] .gt3d-chk-pick-box { border-radius: 0; background: #c6c8d3; border-color: #63677c; }
html[data-ui-theme="ae"] .gt3d-chk-drop-row { color: #1c2235; }
html[data-ui-theme="ae"] .gt3d-chk-drop-row:hover { background: #aeb6cc; }
html[data-ui-theme="ae"] .gt3d-add-chk-btn { border-radius: 0; background: #bbcbd6; border-color: #007d97; color: #054d5f; }
html[data-ui-theme="endfield"] .gt3d-chk { border-radius: 0; background: #ffffff; color: #161616; border: 2px solid #161616; box-shadow: 6px 6px 0 rgba(22,22,22,0.24); }
html[data-ui-theme="endfield"] .gt3d-chk-head { background: #161616; color: #ededed; border-bottom: 2px solid #fffa00; }
html[data-ui-theme="endfield"] .gt3d-chk-head .ca-lack { color: #ffab92; }
html[data-ui-theme="endfield"] .gt3d-chk-head strong { color: #ffffff; }
html[data-ui-theme="endfield"] .gt3d-chk-head .gt3d-btn { background: #2b2b2b; color: #ededed; border-color: #555; }
html[data-ui-theme="endfield"] .gt3d-chk-head .gt3d-btn.active { background: #fffa00; color: #161616; border-color: #fffa00; }
html[data-ui-theme="endfield"] .gt3d-chk-sel { border-radius: 0; background: #242424; color: #fff; border-color: #4f4f4b; }
html[data-ui-theme="endfield"] .gt3d-chk-add { background: #f2f2ee; border-bottom-color: #d0d0ca; }
html[data-ui-theme="endfield"] .gt3d-chk-pick-row { border-radius: 0; background: #f4f4f0; border-color: #c8c8c2; color: #161616; }
html[data-ui-theme="endfield"] .gt3d-chk-drop, html[data-ui-theme="endfield"] .gt3d-chk-pick-box { border-radius: 0; background: #ffffff; border: 2px solid #161616; }
html[data-ui-theme="endfield"] .gt3d-chk-pick-head { background: #161616; color: #fff; }
html[data-ui-theme="endfield"] .gt3d-chk-drop-row { color: #161616; }
html[data-ui-theme="endfield"] .gt3d-chk-drop-row:hover { background: #fffa00; }
html[data-ui-theme="endfield"] .gt3d-add-chk-btn { border-radius: 0; background: #161616; border-color: #161616; color: #fffa00; }

@media (max-width: 820px) {
  .gt3d-chk {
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
.gt3d-chk { --ca-text: #dbe3ef; --ca-machine: #92caff; --ca-accent: #83dcc5; --ca-ink: #0f2429; --ca-low: #ffab92; --ca-edge: color-mix(in srgb,currentColor 18%,transparent); --ca-well: color-mix(in srgb,currentColor 5%,transparent); }
html[data-ui-theme="ae"] .gt3d-chk { --ca-text: #1b2236; --ca-machine: #102f73; --ca-accent: #003e51; --ca-ink: white; --ca-low: #72182b; }
html[data-ui-theme="endfield"] .gt3d-chk { --ca-text: #161616; --ca-machine: #124498; --ca-accent: #075c4f; --ca-ink: white; --ca-low: #982619; }
.gt3d-chk { box-sizing: border-box; }
.gt3d-chk[data-view="atlas"]:not(.mini) {
  width: var(--atlas-width,960px);
  height: var(--atlas-height,670px);
  max-height: calc(100dvh - 24px);
  top: clamp(12px, 100dvh - var(--atlas-height,670px) - 12px, 56px);
}
.gt3d-chk.mini[data-view="atlas"] { height: 480px; }
.gt3d-chk-head, .gt3d-chk .ca-resize { touch-action: none; }
.gt3d-chk .ca-resize {
  display: none; position: absolute; bottom: 0; right: 0; width: 24px; height: 24px;
  padding: 0; cursor: nwse-resize; border: none; box-shadow: none;
  color: var(--ca-accent); background: transparent;
}
.ca-resize::after {
  content: ""; position: absolute; inset: 4px; opacity: .8;
  background: repeating-linear-gradient(135deg,transparent 0 3px,currentColor 3px 5px);
  clip-path: polygon(100% 0,100% 100%,0 100%);
}
@media (width > 820px) {
  .gt3d-chk[data-view="atlas"]:not(.mini) .ca-resize { display: block; }
}
.gt3d-chk:not(.mini) .gt3d-chk-body { padding: 10px 12px; gap: 10px; font-size: 13px; }
.gt3d-chk .gt3d-chk-drop { max-height: min(250px, 100dvh - 175px); }
.gt3d-chk .gt3d-hint, .gt3d-chk .gt3d-chk-empty, .gt3d-chk .gt3d-chk-drop-row .sub { color: inherit; }
.gt3d-chk .gt3d-chk-pick-row { flex: none; }
.gt3d-chk .gt3d-chk-pick-box { overflow-wrap: anywhere; }
.gt3d-chk .gt3d-chk-pick-head, .gt3d-chk .gt3d-chk-pick-row .p-chip { background: var(--ca-well); color: inherit; border-color: var(--ca-edge); }
.gt3d-chk .gt3d-chk-pick-row .sub { color: inherit; }
.gt3d-chk .gt3d-chk-pick-row.active, .gt3d-chk .gt3d-chk-pick-row:hover { border-color: var(--ca-accent); }
.gt3d-chk .gt3d-step-st.ready { color: var(--ca-accent); }
.gt3d-chk .ca-row button:is([data-bookmark-item],[data-bookmark-recipe]) { font-size: 18px; line-height: 1; padding: 5px; }
.gt3d-chk .ca-row button:is([data-bookmark-item],[data-bookmark-recipe])[aria-pressed=true] { color: #f9bd42; background: #42331b; border-color: #ba8531; }
.gt3d-chk[data-view="atlas"] :is(.gt3d-plan-bar,.gt3d-chk-add,.gt3d-chk-body), .gt3d-chk[data-view="plan"] .gt3d-atlas { display: none; }
.gt3d-chk-head { flex: none; gap: 7px; padding: 9px 10px; }
.gt3d-chk-head .gt3d-btn { font-size: 12px; padding: 6px 10px; }
.gt3d-chk-head strong { margin-right: 6px; font-size: 14px; }
.gt3d-feedback { flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.gt3d-plan-bar {
  --plan-size: 40px;
  flex: none; display: grid; grid-template-columns: minmax(0,1fr) 44px;
  padding: 9px 8px; gap: 6px 8px; align-items: center;
}
.gt3d-plan-bar > button { height: var(--plan-size); cursor: pointer; }
.gt3d-plan-bar .gt3d-chk-sel { text-align: left; box-shadow: none; text-shadow: none; }
.gt3d-chk-sel > svg:first-child { width: 18px; height: 18px; }
.gt3d-chk-sel:hover, .gt3d-chk .gt3d-chk-sel[aria-expanded=true] { border-color: var(--ca-accent); }
.gt3d-chk-sel strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14px; }
.gt3d-plan-bar span { margin-left: auto; white-space: nowrap; font-size: 12px; font-weight: 400; opacity: .85; }
.gt3d-plan-bar button:focus-visible, #gt3d-plan-dialog :focus-visible {
  outline: 2px solid var(--ca-accent); outline-offset: -2px;
}
#gt3d-plan-actions {
  grid-column: 1 / -1; min-width: 0; padding: 4px; border: 1px solid var(--ca-edge);
  border-radius: 5px; background: var(--ca-well); color: var(--ca-text);
}
.gt3d-plan-list { overflow-y: auto; max-height: clamp(48px, 100dvh - 320px, 200px); overscroll-behavior: contain; scrollbar-width: thin; }
#gt3d-plan-actions button {
  display: flex; align-items: center; gap: 6px; padding: 5px 9px; min-height: var(--plan-size) !important;
  text-shadow: none; box-shadow: none; background: transparent; border: 1px solid transparent; border-radius: 4px;
  cursor: pointer; font: inherit; font-size: 13px; color: inherit;
}
#gt3d-plan-actions button:hover { background: var(--ca-well); border-color: var(--ca-edge); }
#gt3d-plan-actions [role=menuitemradio] { width: 100%; text-align: left; }
.gt3d-plan-list strong { min-width: 0; overflow-wrap: anywhere; white-space: normal; }
.gt3d-plan-list [aria-checked=false] svg { visibility: hidden; }
.gt3d-plan-list [aria-checked=false] strong { font-weight: 400; }
#gt3d-plan-actions [aria-checked=true] { color: var(--ca-accent); background: color-mix(in srgb,currentColor 10%,transparent); }
.gt3d-plan-commands {
  display: flex; align-items: center; border-top: 1px solid var(--ca-edge); padding-top: 4px; margin-top: 4px;
}
#gt3d-plan-actions #gt3d-chk-new { color: var(--ca-accent); font-weight: 700; margin-right: auto; }
#gt3d-chk-new b { font-size: 17px; }
#gt3d-plan-actions #gt3d-chk-del { color: var(--ca-low); }
#gt3d-plan-dialog:not([open]), #gt3d-plan-dialog input[hidden] { display: none; }
#gt3d-plan-dialog .gt3d-btn { height: 40px; font-size: 13px; padding: 0 11px; }
#gt3d-plan-dialog [data-accept]:not(.danger) {
  background: var(--ca-accent); color: var(--ca-ink); border-color: var(--ca-accent); font-weight: 700;
}
#gt3d-plan-dialog [data-accept]:enabled:hover { filter: brightness(1.12); }
#gt3d-chk-pin { padding: 0; display: inline-flex; align-items: center; justify-content: center; }
#gt3d-chk-pin .ca-glyph { width: 21px; height: 21px; }
#gt3d-chk-pin[aria-disabled=true] { opacity: .55; cursor: help; }
.gt3d-chk { anchor-name: --gt3d-panel; }
#gt3d-plan-dialog {
  position: fixed; margin: auto; padding: 18px; gap: 10px; color: inherit; font: inherit;
  width: min(360px, 100vw - 32px); max-height: calc(100dvh - 32px); overflow: auto;
  box-shadow: 0 14px 38px #0006;
}
@supports (top: anchor(center)) {
  #gt3d-plan-dialog {
    position-anchor: --gt3d-panel; inset: clamp(8px, anchor(top) + 166px, 100dvh - 260px) auto auto anchor(center);
    transform: translateX(-50%); margin: 0;
  }
}
#gt3d-plan-dialog::backdrop { background: rgba(6,9,14,.68); }
#gt3d-plan-dialog h2 { margin: 0; font-size: 17px; color: inherit; }
#gt3d-plan-dialog p { margin: 0; font-size: 13px; color: inherit; }
#gt3d-plan-dialog input {
  width: 100%; height: 40px; padding: 8px; background: var(--ca-well); border: 1px solid var(--ca-edge);
  color: inherit; font: inherit; font-size: 16px;
}
#gt3d-plan-error { color: var(--ca-low); }
#gt3d-plan-error:empty { display: none; }
#gt3d-plan-dialog footer { display: flex; justify-content: flex-end; gap: 10px; margin-top: 6px; }
#gt3d-plan-dialog button { min-width: 78px; }
#gt3d-plan-dialog button:disabled { opacity: .5; cursor: default; }
@media (max-width: 500px) {
  .gt3d-plan-bar { --plan-size: 44px; }
  #gt3d-plan-dialog .gt3d-btn { height: 44px; }
}
.gt3d-chk-body { min-height: 0; overscroll-behavior: contain; }
.gt3d-chk-body > * { flex: none; }
.gt3d-atlas { container-type: inline-size; display: grid; grid-template-columns: max(268px,35%) minmax(0,1fr); grid-template-rows: minmax(0,1fr); flex: 1; min-height: 0; font-variant-numeric: tabular-nums; }
.ca-index, .ca-detail { min-width: 0; min-height: 0; padding: 12px; overflow: hidden; overscroll-behavior: contain; scrollbar-width: thin; }
.ca-index { position: relative; display: flex; flex-direction: column; gap: 6px; border-right: 1px solid var(--ca-edge); }
.ca-detail { overflow: auto; overflow-wrap: anywhere; padding: 14px 18px 24px; background: var(--ca-well); }
.ca-row { display: flex; align-items: center; gap: 6px; }
.gt3d-atlas :is(input,select,button) { min-width: 0; padding: 6px 9px; font: inherit; color: inherit; background: var(--ca-well); border: 1px solid var(--ca-edge); border-radius: 4px; box-shadow: none; height: auto; }
.gt3d-atlas button { cursor: pointer; line-height: 1.25; }
.gt3d-atlas button:is(:hover,:focus-visible):enabled { border-color: var(--ca-accent); }
.gt3d-atlas button[aria-pressed=true] { border-color: var(--ca-accent); color: var(--ca-accent); background: color-mix(in srgb,var(--ca-accent) 12%,transparent); }
.gt3d-chk .ca-operation button.ca-primary { background: var(--ca-accent); color: var(--ca-ink); font-weight: 700; min-width: 74px; }
.gt3d-atlas button.ca-primary:hover:enabled { filter: brightness(1.12); }
.gt3d-atlas button:disabled { opacity: .46; cursor: default; }
.gt3d-atlas img { object-fit: contain; width: 28px; height: 28px; flex: none; image-rendering: pixelated; }
.ca-index input, .ca-row > b { flex: 1; }
.ca-index input { padding-block: 5px; }
.ca-pages { font-size: 12px; margin-bottom: 9px; }
.ca-pages > span { margin-right: auto; opacity: .8; }
.ca-pages button { padding: 4px 9px; }
.ca-index > .ca-row { flex: none; }
.ca-index .ca-pages { margin: 0; white-space: nowrap; }
.ca-grid { display: grid; grid-auto-rows: 54px; grid-template-columns: repeat(4,minmax(0,1fr)); gap: 4px; }
.ca-grid button { display: flex; flex-direction: column; align-items: center; justify-content: center; position: relative; padding: 3px 2px; font-size: 11px; text-align: center; }
.ca-grid button > span:last-of-type { max-width: 100%; display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; margin-top: 2px; }
.ca-grid small { position: absolute; right: 3px; top: 2px; font-size: 10px; padding: 1px 3px; color: white; background: #101821de; border-radius: 3px; }
.ca-grid button > i { position: absolute; left: 2px; top: 2px; font: 12px/1 sans-serif; color: #f9bd42; text-shadow: 0 0 2px #42331b; }
.ca-list { min-height: 0; overflow: clip; flex: 1; }
.ca-list .ca-empty { padding: 4px; line-height: 1.5; }
.ca-row.ca-switch { display: none; }
.ca-switch button { flex: 1; }
.ca-detail .ca-pages { flex-wrap: wrap; }
.ca-heading b, .ca-card b, .ca-slot span { min-width: 0; }
.ca-tip, .ca-empty { text-align: center; font-size: 12px; opacity: .8; }
.ca-empty { padding: 32px 4px; line-height: 2.4; }
.ca-heading { margin-bottom: 12px; }
.ca-heading button { flex: none; }
.ca-heading b { display: flex; align-items: center; gap: 8px; font-size: 16px; }
.ca-glyph { width: 16px; height: 16px; flex: none; vertical-align: middle; pointer-events: none; }
.ca-stock, .ca-time, .ca-actions button, .ca-facts button { display: inline-flex; align-items: center; justify-content: center; gap: 4px; }
.ca-stock { margin-left: 6px; font-weight: 600; }
.ca-card { padding: 9px 12px 12px; margin-top: 10px; border: 1px solid var(--ca-edge); border-radius: 6px; background: var(--ca-well); display: grid; gap: 9px; grid-template-columns: minmax(0,1fr); }
.ca-meta button[data-facts] { display: flex; align-items: center; gap: 7px; text-align: left; flex: 1; padding: 3px; background: transparent; }
.ca-meta b { flex: 1; font-size: 14px; }
.ca-meta img, .ca-facts img { width: 22px; height: 22px; }
.ca-meta .ca-time { margin-right: 5px; }
.ca-meta button[data-facts]:not(:hover,:focus-visible,[aria-expanded=true]) { border-color: transparent; }
[aria-expanded=true] > .ca-glyph:last-child { transform: rotate(180deg); }
.gt3d-chk .ca-badge { display: inline-flex; gap: 4px; align-items: center; padding: 3px 7px; border-radius: 4px; font-weight: 650; color: var(--ca-accent); background: color-mix(in srgb,currentColor 10%,transparent); white-space: nowrap; }
.gt3d-chk .ca-lack { color: var(--ca-low); }
.ca-facts { display: grid; gap: 5px; padding: 8px; background: var(--ca-well); border-left: 3px solid var(--ca-edge); }
.ca-facts button { justify-self: start; }
.ca-flow { display: grid; grid-template-columns: minmax(0,1.65fr) 22px minmax(0,1fr); gap: 8px; align-items: center; }
.ca-flow strong { color: var(--ca-accent); font-size: 19px; }
.ca-flow > div { display: grid; grid-template-columns: repeat(auto-fit,minmax(min(100%,115px),1fr)); gap: 5px; }
.ca-operation .ca-slot { display: flex; gap: 8px; align-items: center; text-align: left; padding: 6px 9px; }
.ca-slot > span { flex: 1; }
.ca-slot-name { margin-right: 6px; }
.ca-slot b { font-size: 14px; display: inline-block; }
.ca-flow > div:last-child .ca-slot { color: var(--ca-accent); background: color-mix(in srgb,var(--ca-accent) 8%,transparent); }
.ca-flow > div:last-child .ca-slot > span { flex: initial; }
.ca-flow > div:last-child .ca-slot { justify-content: center; }
.ca-meter { display: block; height: 4px; margin-top: 4px; border-radius: 2px; background: var(--ca-edge); }
.ca-meter i { display: block; height: 100%; border-radius: inherit; background: var(--ca-accent); }
.ca-lack .ca-meter i { background: var(--ca-low); }
.ca-footer { justify-content: space-between; flex-wrap: wrap; gap: 8px; }
.ca-controls, .ca-actions, .ca-presets { flex-wrap: wrap; gap: 4px; }
.ca-controls label { white-space: nowrap; margin-right: 4px; }
.ca-controls input { width: 58px; padding-inline: 4px; }
.ca-presets button { padding-inline: 6px; min-width: 28px; }
.ca-actions { margin-left: auto; }
.ca-actions button { min-height: 31px !important; }
.ca-filters { gap: 4px; font-size: 12px; }
.ca-filters button { white-space: nowrap; height: 30px; padding: 3px 6px; }
.ca-filters [data-filter] { flex: 0 0 clamp(36px,16%,56px); padding-inline: 0; }
.ca-category { flex: 1; margin-right: 3px; }
.ca-category button { display: flex; align-items: center; gap: 6px; width: 100%; }
.ca-category button > span { display: flex; pointer-events: none; }
.ca-category button > span :is(img,svg) { width: 20px; height: 20px; }
.ca-category button > svg { margin-left: auto; }
/* 以索引栏为定位边界；两列按从上到下的键盘顺序排列。 */
.ca-category [role=listbox]:not([hidden]) {
  position: absolute; z-index: 2; inset-inline: 8px; margin-top: 4px; max-height: calc(100% - 96px);
  display: grid; grid-auto-flow: column; grid-template-columns: repeat(2,minmax(0,1fr));
  gap: 3px; padding: 5px; overflow-y: auto; overscroll-behavior: contain;
  background: #141b24; border: 1px solid var(--ca-accent); border-radius: 6px; box-shadow: 0 5px 14px #0005;
}
html[data-ui-theme=ae] .ca-category [role=listbox] { background: #c6c8d3; border-radius: 0; }
html[data-ui-theme=endfield] .ca-category [role=listbox] { background: white; border-radius: 0; }
.ca-category [role=option] { height: 34px; border-color: transparent; }
.ca-category [role=option]:first-child { grid-column: 1 / -1; }
.ca-category [aria-selected=false] > svg { visibility: hidden; }
.ca-category [aria-selected=true], .ca-group[aria-expanded=true] { background: var(--ca-accent); color: var(--ca-ink); }
.ca-category [aria-selected=true]:focus-visible { outline-color: var(--ca-ink); outline-offset: -4px; }
.gt3d-chk :is(input,select,button):focus-visible { outline: 2px solid var(--ca-accent); outline-offset: -2px; }
.gt3d-chk input::placeholder { color: inherit; opacity: .78; }
@media (max-width: 820px) {
  .gt3d-chk.open { z-index: 100005 !important; }
  .gt3d-chk-head { padding: 8px; gap: 4px; }
  .gt3d-chk-head .gt3d-btn { padding: 7px; }
  .gt3d-atlas { grid-template-columns: 40% minmax(0,1fr); }
  .ca-index, .ca-detail, .ca-card { padding: 8px; }
  .ca-tip { display: none; }
}
@media (max-width: 650px) {
  .gt3d-atlas { grid-template-columns: minmax(0,1fr); grid-template-rows: max(255px,40%) minmax(0,1fr); }
  .ca-index { border-right: none; border-bottom: 1px solid var(--ca-edge); gap: 6px; }
  .ca-grid { grid-template-columns: repeat(5,minmax(0,1fr)); }
  .gt3d-chk-mat-grid { grid-template-columns: 1fr; }
  .gt3d-chk-target { flex-wrap: wrap; }
  .gt3d-chk-head:has(.gt3d-feedback:not(:empty)) { flex-wrap: wrap; }
  .gt3d-feedback:not(:empty) { order: 2; flex-basis: 100%; }
  #gt3d-chk-mini { margin-left: auto; }
}
.gt3d-chk.mini .gt3d-chk-head { padding: 7px; gap: 4px; flex-wrap: wrap; }
.gt3d-chk.mini .gt3d-chk-head .gt3d-btn { padding: 6px; }
.gt3d-chk.mini .gt3d-feedback:not(:empty) { order: 2; flex-basis: 100%; }
.gt3d-chk.mini #gt3d-chk-mini { margin-left: auto; }
.gt3d-chk.mini .gt3d-atlas { grid-template-columns: minmax(0,1fr); grid-template-rows: auto minmax(0,1fr); }
.mini .ca-row.ca-switch { display: flex; padding: 0 8px; margin-top: 6px; }
.mini .ca-index, .mini .ca-detail { grid-area: 2 / 1; border: 0; padding: 8px; }
.mini .ca-index { gap: 6px; }
.mini .ca-tip { display: none; }
.mini .ca-heading { margin-bottom: 6px; }
.mini .ca-meta b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mini .ca-flow > div { grid-template-columns: repeat(auto-fit,minmax(min(100%,76px),1fr)); }
.mini .ca-flow .ca-slot-name { display: block; font-size: 12px; }
.mini .ca-slot img { width: 24px; height: 24px; }
.mini .ca-detail .ca-card { margin-top: 7px; }
.mini .gt3d-atlas[data-active-pane="index"] .ca-detail,
.mini .gt3d-atlas[data-active-pane="detail"] .ca-index { visibility: hidden; }
@media (max-width: 650px) and (max-height: 540px) {
  .gt3d-atlas { grid-template-rows: auto minmax(0,1fr); }
  .ca-row.ca-switch { display: flex; padding: 0 8px; margin-top: 6px; }
  .ca-index, .ca-detail { grid-area: 2 / 1; }
  .gt3d-atlas[data-active-pane="index"] .ca-detail, .gt3d-atlas[data-active-pane="detail"] .ca-index { visibility: hidden; }
}
@media (max-height: 480px) {
  .ca-index { padding: 5px; gap: 4px; }
  .ca-index :is(button:not([data-gt3d-item]),input,select) { padding-block: 3px; }
  .ca-tip { display: none; }
}
@container (max-width: 650px) {
  .ca-card { padding: 8px; }
  .ca-meta button[data-facts] { gap: 4px; flex-wrap: wrap; }
  .ca-meta .ca-time { display: none; }
  .ca-footer:has([data-plan]:only-child) .ca-actions button { padding-inline: 6px; }
  .ca-meta b { font-size: 13px; }
  .ca-controls, .ca-actions { width: 100%; }
  .ca-presets { flex: 1; }
  .ca-presets button { padding-inline: 3px; flex: 1 0 auto; }
  .ca-actions button:first-child { margin-right: auto; }
  .ca-actions button.ca-primary { flex: 1; }
  .ca-footer:has([data-plan]:only-child) .ca-actions { width: auto; }
  .ca-footer:has([data-plan]:only-child) .ca-controls { width: auto; flex: 1 0 212px; }
  .ca-footer:has([data-plan]:only-child) .ca-presets button { min-width: 24px; }
  .ca-footer:has([data-plan]:only-child) .ca-controls input { width: 47px; appearance: textfield; }
  .ca-footer:has([data-plan]:only-child) input::-webkit-inner-spin-button { appearance: none; }
  .gt3d-atlas .ca-slot { padding: 5px; gap: 5px; }
  .ca-card { gap: 7px; }
  .ca-flow { grid-template-columns: minmax(0,1.3fr) 18px minmax(0,1fr); gap: 4px; }
  .ca-heading b { font-size: 14px; }
  .ca-detail .ca-pages { gap: 4px; }
  .ca-detail .ca-pages button { padding-inline: 6px; }
}
.ca-operation { display:grid; grid-template-columns:minmax(0,1fr); gap:7px; min-width:0; overflow-wrap:anywhere; }
.gt3d-chk-step .ca-operation { margin:6px 0; padding:8px; border-top:1px solid var(--ca-edge); }
.ca-operation span.ca-slot { border:1px solid var(--ca-edge); border-radius:5px; }
.ca-operation .ca-slot { min-width:0; white-space:normal; }
.ca-operation .ca-slot img { max-width:26px; max-height:26px; }
.ca-context, .ca-result { color:var(--ca-accent); font-size:13px; }
.ca-result:empty, .gt3d-chk-step:has(.ca-receipt) .ca-recent { display:none; }
.ca-atlas-lock { font-size:13px; color:var(--ca-accent); }
.ca-device { display:grid; gap:4px; }
.ca-operation .cs-machine { display:flex; align-items:center; gap:6px; justify-content:center; }
.ca-operation .cs-machine span { min-width:0; }
`;
