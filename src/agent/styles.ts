export const AGENT_CSS = `
/* ============================================================
   GTIdle AI 助手 — DSH-inspired neutral chat UI & motion
   All classes are prefixed gtag-*; tokens are scoped to our widgets.
   ============================================================ */
.gtag-panel,
.gtag-launch-btn,
.gtag-fab-fallback {
  --gtag-font: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Helvetica Neue', Helvetica, Arial, sans-serif;
  --gtag-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace;
  --gtag-bg: #151517;
  --gtag-bg-elev: #1b1b1c;
  --gtag-bg-layer: #232324;
  --gtag-bg-hover: rgba(255,255,255,0.08);
  --gtag-bg-active: rgba(255,255,255,0.14);
  --gtag-bg-bubble: #2c2c2e;
  --gtag-bg-code: #1b1b1c;
  --gtag-bg-inline: #292929;
  --gtag-bg-selector: #2c2c2e;
  --gtag-border: rgba(255,255,255,0.12);
  --gtag-border-soft: rgba(255,255,255,0.06);
  --gtag-text: #f9fafb;
  --gtag-text-2: #cfd3d6;
  --gtag-text-3: #adb2b8;
  --gtag-caption: #81858c;
  --gtag-accent: #7aaaff;
  --gtag-accent-strong: #4176e6;
  --gtag-primary-bg: #f9fafb;
  --gtag-primary-fg: #151517;
  --gtag-send-bg: #7aaaff;
  --gtag-send-bg-hover: #93b9ff;
  --gtag-send-fg: #ffffff;
  --gtag-danger: #f25a5a;
  --gtag-warn: #f5a623;
  --gtag-success: #4ed17e;
  --gtag-shadow-soft: 0 2px 8px rgba(0,0,0,0.22);
  --gtag-shadow-panel: 0 16px 48px rgba(0,0,0,0.5);
  --gtag-radius-sm: 6px;
  --gtag-radius-md: 8px;
  --gtag-radius-lg: 12px;
  --gtag-radius-xl: 16px;
  --gtag-radius-panel: 18px;
  --gtag-launch-bg: rgba(255,255,255,0.08);
  --gtag-launch-fg: #f9fafb;
  --gtag-launch-border: rgba(255,255,255,0.16);
}
html[data-ui-theme='ae'] .gtag-panel,
html[data-ui-theme='ae'] .gtag-launch-btn,
html[data-ui-theme='ae'] .gtag-fab-fallback,
html[data-ui-theme='endfield'] .gtag-panel,
html[data-ui-theme='endfield'] .gtag-launch-btn,
html[data-ui-theme='endfield'] .gtag-fab-fallback {
  --gtag-bg: #f9fafb;
  --gtag-bg-elev: #ffffff;
  --gtag-bg-layer: #ffffff;
  --gtag-bg-hover: rgba(38,49,72,0.06);
  --gtag-bg-active: rgba(38,49,72,0.10);
  --gtag-bg-bubble: #edf3fe;
  --gtag-bg-code: #f9fafb;
  --gtag-bg-inline: #f1f3f5;
  --gtag-bg-selector: #f1f3f5;
  --gtag-border: rgba(0,0,0,0.12);
  --gtag-border-soft: rgba(0,0,0,0.06);
  --gtag-text: #0f1115;
  --gtag-text-2: #61666b;
  --gtag-text-3: #81858c;
  --gtag-caption: #adb2b8;
  --gtag-accent: #4176e6;
  --gtag-accent-strong: #4176e6;
  --gtag-primary-bg: #0f1115;
  --gtag-primary-fg: #ffffff;
  --gtag-send-bg: #4176e6;
  --gtag-send-bg-hover: #5586ee;
  --gtag-send-fg: #ffffff;
  --gtag-danger: #ec1313;
  --gtag-warn: #dd8629;
  --gtag-success: #22c55e;
  --gtag-shadow-soft: 0 2px 8px rgba(0,0,0,0.06);
  --gtag-shadow-panel: 0 16px 48px rgba(0,0,0,0.16);
  --gtag-launch-bg: #ffffff;
  --gtag-launch-fg: #0f1115;
  --gtag-launch-border: rgba(0,0,0,0.12);
}
html[data-ui-theme='endfield'] .gtag-panel,
html[data-ui-theme='endfield'] .gtag-launch-btn,
html[data-ui-theme='endfield'] .gtag-fab-fallback {
  --gtag-bg-bubble: #fffde6;
  --gtag-accent: #161616;
  --gtag-primary-bg: #161616;
  --gtag-primary-fg: #fffa00;
  --gtag-send-bg: #161616;
  --gtag-send-bg-hover: #303030;
  --gtag-send-fg: #fffa00;
}

/* ---- top-bar launcher & fallback FAB ---- */
.gtag-launch-btn {
  margin-left: 6px;
  height: 24px;
  padding: 0 8px;
  border-radius: 8px;
  border: 0.5px solid var(--gtag-launch-border);
  background: var(--gtag-launch-bg);
  color: var(--gtag-launch-fg);
  font-family: var(--gtag-font);
  font-size: 12px;
  font-weight: 500;
  line-height: 1;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  vertical-align: middle;
  transition: background-color 120ms ease, border-color 120ms ease;
}
.gtag-launch-btn:hover { background: var(--gtag-bg-hover); border-color: var(--gtag-border); }
.gtag-launch-ico { display: inline-flex; align-items: center; }
.gtag-launch-ico svg { width: 13px; height: 13px; display: block; }
.gtag-launch-btn kbd,
.gtag-fab-fallback kbd {
  font-family: var(--gtag-mono);
  font-size: 10px;
  line-height: 1;
  padding: 1px 3px;
  border-radius: 3px;
  border: 0.5px solid var(--gtag-border);
  color: var(--gtag-text-3);
  background: transparent;
}
.gtag-fab-fallback {
  position: fixed;
  right: 18px;
  bottom: 66px;
  z-index: 99992;
  height: 36px;
  padding: 0 12px;
  border-radius: 999px;
  border: 0.5px solid var(--gtag-border);
  background: var(--gtag-bg-elev);
  color: var(--gtag-text);
  font-family: var(--gtag-font);
  font-size: 13px;
  font-weight: 500;
  line-height: 1;
  box-shadow: var(--gtag-shadow-panel);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  transition: background-color 120ms ease;
}
.gtag-fab-fallback:hover { background: var(--gtag-bg-layer); }
.gtag-fab-fallback .gtag-launch-ico svg { width: 15px; height: 15px; }

/* ---- panel shell ---- */
.gtag-panel {
  container-type: inline-size;
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  width: 440px;
  max-width: 96vw;
  z-index: 99998;
  display: none;
  flex-direction: column;
  background: var(--gtag-bg);
  color: var(--gtag-text);
  border-left: 0.5px solid var(--gtag-border);
  box-shadow: -12px 0 40px rgba(0,0,0,0.18);
  font-family: var(--gtag-font);
  font-size: 14px;
  line-height: 1.7;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
  overflow: hidden;
}
.gtag-panel.open { display: flex; animation: gtag-panel-in 220ms cubic-bezier(0.2, 0.8, 0.2, 1); }
.gtag-panel.floating {
  top: 48px;
  right: 24px;
  bottom: auto;
  height: min(760px, calc(100vh - 76px));
  border: 0.5px solid var(--gtag-border);
  border-radius: var(--gtag-radius-panel);
  box-shadow: var(--gtag-shadow-panel);
  overflow: hidden;
}
.gtag-panel * { box-sizing: border-box; }
/* GTIdle gives every button, select and input a 43px minimum. Reset only our controls. */
.gtag-panel :is(button, select, input), button.gtag-launch-btn, button.gtag-fab-fallback { min-height: 0; }
.gtag-panel button { font-family: inherit; font-weight: 400; }
.gtag-panel :is(.gtag-disc-head, .gtag-turn-head, .gtag-icon-btn, .gtag-copy-btn, .gtag-round-btn, .gtag-send-btn, .gtag-to-bottom) {
  min-width: 0; margin: 0; padding: 0; border: 0; box-shadow: none; text-shadow: none;
}
.gtag-panel :is(.gtag-disc-head, .gtag-turn-head):is(:hover, :active, :focus) { background: transparent; transform: none; }
.gtag-resizer { position: absolute; left: -3px; top: 0; bottom: 0; width: 6px; cursor: ew-resize; z-index: 6; }
.gtag-panel.floating .gtag-resizer { display: none; }
@keyframes gtag-panel-in {
  from { opacity: 0; transform: translateX(14px); }
  to { opacity: 1; transform: none; }
}

/* ---- header ---- */
.gtag-head {
  display: flex;
  align-items: center;
  gap: 2px;
  height: 44px;
  padding: 0 8px 0 14px;
  flex-shrink: 0;
  border-bottom: 0.5px solid var(--gtag-border-soft);
  background: var(--gtag-bg);
}
.gtag-panel.floating .gtag-head { cursor: move; }
.gtag-identity { display: flex; flex-direction: column; gap: 2px; line-height: 1.2; }
.gtag-session-cost { color: var(--gtag-text-2); font-size: 11px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.gtag-brand {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
  white-space: nowrap;
  font-size: 13.5px;
  font-weight: 600;
  letter-spacing: -0.01em;
  color: var(--gtag-text);
}
.gtag-brand-mark { display: inline-flex; align-items: center; color: var(--gtag-accent); }
.gtag-brand-mark svg { width: 15px; height: 15px; display: block; }
.gtag-brand-sub { color: var(--gtag-accent); font-weight: 600; }
.gtag-session-picker {
  position: relative;
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 1;
  min-width: 0;
  height: 28px;
  margin: 0 4px;
  padding: 0 6px;
  border-radius: var(--gtag-radius-sm);
  background: transparent;
  color: var(--gtag-text-2);
  font-family: inherit;
  font-size: 13px;
  font-weight: 500;
  line-height: 1.2;
  white-space: nowrap;
  transition: background-color 100ms ease, color 100ms ease;
}
.gtag-session-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.gtag-session-time { color: var(--gtag-text-3); font-size: 12px; }
.gtag-session-picker svg { flex: none; width: 14px; height: 14px; }
/* The native control owns focus, arrow keys and the mobile picker. Only the closed label is custom. */
.gtag-session-sel { position: absolute; inset: 0; width: 100%; min-width: 0; height: 100%; opacity: 0; cursor: pointer; }
.gtag-session-picker:hover { background: var(--gtag-bg-hover); color: var(--gtag-text); }
.gtag-session-picker:has(:focus-visible) { outline: 1.5px solid var(--gtag-accent); outline-offset: 1px; }
.gtag-session-picker:has(:disabled) { opacity: 0.5; }
.gtag-session-sel:disabled { cursor: default; }
.gtag-head-actions { display: flex; align-items: center; gap: 1px; flex-shrink: 0; }
@container (max-width: 390px) {
  .gtag-head { height: auto; flex-wrap: wrap; justify-content: space-between; padding-block: 6px; }
  .gtag-session-picker { order: 1; flex: 1 0 100%; width: 100%; margin: 0; }
}
.gtag-icon-btn {
  width: 28px;
  height: 28px;
  padding: 0;
  border: 0;
  border-radius: var(--gtag-radius-sm);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  color: var(--gtag-text-3);
  cursor: pointer;
  flex: none;
  transition: background-color 100ms ease, color 100ms ease;
}
.gtag-icon-btn:hover { background: var(--gtag-bg-hover); color: var(--gtag-text); }
.gtag-icon-btn:active { background: var(--gtag-bg-active); }
.gtag-icon-btn.active { background: var(--gtag-bg-hover); color: var(--gtag-text); }
.gtag-icon-btn:focus-visible { outline: 1.5px solid var(--gtag-accent); outline-offset: 1px; }
.gtag-icon-btn svg { width: 17px; height: 17px; display: block; }

/* ---- body / running strip / settings overlay ---- */
.gtag-body-wrap { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; }
.gtag-live-strip {
  display: none;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 28px;
  padding: 2px 12px 2px 16px;
  background: var(--gtag-bg);
  border-bottom: 0.5px solid var(--gtag-border-soft);
  color: var(--gtag-text-3);
  font-size: 12px;
  line-height: 1.5;
  flex-shrink: 0;
}
.gtag-live-strip.show { display: flex; }
.gtag-live-status { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gtag-live { display: flex; flex-direction: column; gap: 4px; flex: none; min-width: 0; }
.gtag-live > .gtag-answer:not(:first-child) { margin-top: 8px; }
.gtag-live > .gtag-answer + .gtag-turn-process-wrap { margin-top: 8px; }
.gtag-running-row {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 24px;
  color: var(--gtag-accent);
  font-size: 13px;
  line-height: 24px;
  animation: gtag-msg-in 180ms ease-out;
}
.gtag-running-spinner {
  width: 14px;
  height: 14px;
  flex: none;
  border: 1.5px solid color-mix(in srgb, var(--gtag-accent) 28%, transparent);
  border-top-color: var(--gtag-accent);
  border-radius: 50%;
  animation: gtag-spin 800ms linear infinite;
}
.gtag-running-text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  background: linear-gradient(100deg, var(--gtag-text-3) 0%, var(--gtag-accent) 45%, var(--gtag-text-3) 80%);
  background-size: 200% 100%;
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  -webkit-text-fill-color: transparent;
  animation: gtag-shimmer 1.6s linear infinite;
}
.gtag-to-bottom {
  position: absolute;
  right: 18px;
  bottom: 104px;
  z-index: 5;
  width: 34px;
  height: 34px;
  padding: 0;
  border: 0;
  border-radius: 999px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--gtag-bg-layer);
  color: var(--gtag-text-2);
  box-shadow: var(--gtag-shadow-soft);
  cursor: pointer;
  transition: background-color 100ms ease, transform 120ms ease;
}
.gtag-to-bottom:hover { background: var(--gtag-bg-elev); color: var(--gtag-text); }
.gtag-to-bottom:active { transform: scale(0.95); }
.gtag-to-bottom svg { width: 16px; height: 16px; display: block; }
.gtag-rollback-btn { height: 24px; padding: 0 8px; font-size: 11.5px; }
.gtag-rollback-btn svg { width: 13px; height: 13px; }
.gtag-settings-overlay {
  position: absolute;
  inset: 0;
  z-index: 6;
  display: none;
  padding: 12px;
  background: rgba(0,0,0,0.42);
  backdrop-filter: blur(2px);
  overflow-y: auto;
}
.gtag-settings-overlay.open { display: block; animation: gtag-fade-in 160ms ease; }
html[data-ui-theme='ae'] .gtag-settings-overlay,
html[data-ui-theme='endfield'] .gtag-settings-overlay { background: rgba(0,0,0,0.2); }
.gtag-settings-card {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 16px;
  border-radius: var(--gtag-radius-xl);
  background: var(--gtag-bg-layer);
  border: 0.5px solid var(--gtag-border);
  box-shadow: var(--gtag-shadow-panel);
  animation: gtag-pop-in 180ms cubic-bezier(0.2, 0.8, 0.2, 1);
}
.gtag-settings-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.gtag-settings-head > div { display: flex; align-items: baseline; gap: 8px; }
.gtag-settings-head strong { font-size: 15px; font-weight: 600; line-height: 1.4; color: var(--gtag-text); }
.gtag-settings-sub { font-family: var(--gtag-mono); font-size: 11.5px; color: var(--gtag-text-3); }
.gtag-settings-sec { display: flex; flex-direction: column; gap: 8px; padding-top: 14px; border-top: 0.5px solid var(--gtag-border-soft); }
.gtag-settings-head + .gtag-settings-sec { padding-top: 0; border-top: none; }
.gtag-session-manager { font-size: 13px; overflow-wrap: anywhere; }
.gtag-cleanup:not([hidden]) { display: grid; gap: 8px; grid-template-columns: minmax(0, 1fr); }
.gtag-cleanup { scroll-margin-block: 16px; }
.gtag-cleanup-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px; }
.gtag-session-list {
  max-height: min(38vh, 340px);
  overflow-y: auto;
  background: var(--gtag-bg);
  border: 1px solid var(--gtag-border);
  border-radius: var(--gtag-radius-md);
}
.gtag-session-row {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  column-gap: 10px;
  padding: 8px 10px;
  line-height: 1.5;
  cursor: pointer;
}
.gtag-session-row + .gtag-session-row { border-top: 1px solid var(--gtag-border-soft); }
.gtag-session-row:hover { background: var(--gtag-bg-hover); }
.gtag-session-row:has(:checked) { background: color-mix(in srgb, var(--gtag-accent) 12%, transparent); }
.gtag-session-row input { grid-row: span 2; accent-color: var(--gtag-accent); margin: 0; }
.gtag-session-row-title { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
.gtag-cleanup input { width: 16px; height: 16px; cursor: pointer; }
.gtag-cleanup [data-role=cleanup-summary] { font-variant-numeric: tabular-nums; }
.gtag-sec-title { font-size: 12px; font-weight: 600; line-height: 1.5; color: var(--gtag-text-3); display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.gtag-field { display: flex; flex-direction: column; gap: 5px; min-width: 0; font-size: 12px; color: var(--gtag-text-3); line-height: 1.4; }
.gtag-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.gtag-input, .gtag-select {
  width: 100%;
  height: 34px;
  min-width: 0;
  padding: 0 10px;
  border-radius: var(--gtag-radius-md);
  border: 0.5px solid var(--gtag-border);
  background: var(--gtag-bg);
  color: var(--gtag-text);
  font-family: inherit;
  font-size: 13px;
  line-height: 1.4;
  outline: none;
  transition: border-color 100ms ease, background-color 100ms ease;
}
.gtag-input.mono { font-family: var(--gtag-mono); }
.gtag-input:hover, .gtag-select:hover { background: var(--gtag-bg-hover); }
.gtag-input:focus, .gtag-select:focus { border-color: var(--gtag-accent); }
.gtag-check { display: inline-flex; align-items: flex-start; gap: 8px; font-size: 13px; line-height: 1.6; color: var(--gtag-text-2); cursor: pointer; }
.gtag-check input { margin: 3px 0 0; accent-color: var(--gtag-accent); }
.gtag-note { font-size: 12px; line-height: 1.6; color: var(--gtag-text-3); }
.gtag-note code { font-family: var(--gtag-mono); font-size: 11.5px; background: var(--gtag-bg-inline); border-radius: 4px; padding: 1px 4px; }

/* ---- buttons (DSH ghost / primary / outline / danger) ---- */
.gtag-btn {
  height: 28px;
  padding: 0 10px;
  border-radius: var(--gtag-radius-sm);
  border: 0;
  background: transparent;
  color: var(--gtag-text-2);
  font-family: inherit;
  font-size: 12.5px;
  font-weight: 500;
  line-height: 1;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  white-space: nowrap;
  flex-shrink: 0;
  transition: background-color 100ms ease, color 100ms ease, border-color 100ms ease, opacity 100ms ease;
}
.gtag-btn:hover { background: var(--gtag-bg-hover); color: var(--gtag-text); }
.gtag-btn:active { background: var(--gtag-bg-active); }
.gtag-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.gtag-btn:focus-visible { outline: 1.5px solid var(--gtag-accent); outline-offset: 1px; }
.gtag-btn svg { width: 14px; height: 14px; display: block; }
.gtag-btn.primary { background: var(--gtag-primary-bg); color: var(--gtag-primary-fg); }
.gtag-btn.primary:hover { background: var(--gtag-primary-bg); opacity: 0.86; color: var(--gtag-primary-fg); }
.gtag-btn.outline { box-shadow: inset 0 0 0 0.5px var(--gtag-border); color: var(--gtag-text-2); }
.gtag-btn.outline:hover { background: var(--gtag-bg-hover); color: var(--gtag-text); }
.gtag-btn.danger { color: var(--gtag-danger); }
.gtag-btn.danger:hover { background: color-mix(in srgb, var(--gtag-danger) 12%, transparent); color: var(--gtag-danger); }
.gtag-btn.warn { color: var(--gtag-warn); }
.gtag-btn.warn:hover { background: color-mix(in srgb, var(--gtag-warn) 14%, transparent); }

/* ---- messages ---- */
.gtag-messages {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 18px 18px 20px;
  overscroll-behavior-y: contain;
  scrollbar-width: thin;
  scrollbar-color: var(--gtag-border) transparent;
  user-select: text;
}
.gtag-transcript { display: flex; flex-direction: column; gap: 12px; min-height: 100%; }
.gtag-transcript > .gtag-older { align-self: center; height: 28px; font-size: 12px; }
.gtag-messages::-webkit-scrollbar { width: 6px; }
.gtag-messages::-webkit-scrollbar-track { background: transparent; }
.gtag-messages::-webkit-scrollbar-thumb { background: var(--gtag-border); border-radius: 999px; }
.gtag-messages::-webkit-scrollbar-thumb:hover { background: var(--gtag-text-3); }
.gtag-empty {
  margin: auto 0;
  padding: 28px 8px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  text-align: center;
}
.gtag-empty h4 { margin: 0; font-size: 20px; font-weight: 500; line-height: 1.4; letter-spacing: -0.01em; color: var(--gtag-text); }
.gtag-empty-hint { max-width: 320px; color: var(--gtag-text-3); font-size: 13px; line-height: 1.7; }
.gtag-quick-prompts { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; margin-top: 6px; }
.gtag-quick-prompts .gtag-btn { height: 28px; padding: 0 12px; border-radius: 999px; box-shadow: inset 0 0 0 0.5px var(--gtag-border); color: var(--gtag-text-2); font-size: 12px; font-weight: 400; }
.gtag-quick-prompts .gtag-btn:hover { background: var(--gtag-bg-hover); color: var(--gtag-text); }
.gtag-msg {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  max-width: 100%;
  animation: gtag-msg-in 180ms ease-out;
}
.gtag-msg.user { align-items: flex-end; gap: 4px; }
.gtag-msg.user .gtag-att-thumbs { justify-content: flex-end; }
.gtag-bubble {
  max-width: 86%;
  padding: 9px 14px;
  border-radius: var(--gtag-radius-xl);
  background: var(--gtag-bg-bubble);
  color: var(--gtag-text);
  font-size: 14px;
  line-height: 1.65;
  white-space: pre-wrap;
  word-break: break-word;
}
.gtag-msg-meta { align-self: flex-start; font-size: 11px; line-height: 16px; color: var(--gtag-caption); opacity: 0; transition: opacity 120ms ease; }
.gtag-msg:hover .gtag-msg-meta,
.gtag-answer:hover .gtag-msg-meta { opacity: 1; }
@media (hover: none) { .gtag-msg-meta { opacity: 1; } }
.gtag-user-actions { display: flex; align-items: center; gap: 4px; color: var(--gtag-caption); font-size: 11px; line-height: 16px; }
.gtag-copy-btn { width: 20px; height: 20px; padding: 0; border: 0; border-radius: 4px; display: inline-flex; align-items: center; justify-content: center; background: transparent; color: var(--gtag-caption); cursor: pointer; transition: background-color 100ms ease, color 100ms ease; }
.gtag-copy-btn:hover { background: var(--gtag-bg-hover); color: var(--gtag-text-2); }
.gtag-copy-btn svg { width: 14px; height: 14px; display: block; }
.gtag-notice { padding: 5px 10px; border-left: 2px solid var(--gtag-border); color: var(--gtag-text-3); font-size: 13px; line-height: 1.65; animation: gtag-msg-in 180ms ease-out; }
.gtag-notice.error { border-left-color: var(--gtag-danger); color: var(--gtag-danger); }

/* ---- markdown ---- */
.gtag-md { font-size: 14px; line-height: 1.7; color: var(--gtag-text); min-width: 0; overflow-wrap: anywhere; }
.gtag-md > :first-child { margin-top: 0; }
.gtag-md > :last-child { margin-bottom: 0; }
.gtag-md .gtag-p { margin: 0 0 10px; }
.gtag-md .gtag-h { margin: 16px 0 6px; color: var(--gtag-text); font-weight: 600; line-height: 1.45; }
.gtag-md h1.gtag-h { font-size: 17px; }
.gtag-md h2.gtag-h { font-size: 15px; }
.gtag-md h3.gtag-h, .gtag-md h4.gtag-h { font-size: 14px; }
.gtag-md .gtag-list { margin: 0 0 10px; padding-left: 20px; }
.gtag-md .gtag-list li { margin: 3px 0; padding-left: 2px; }
.gtag-md .gtag-quote { margin: 8px 0; padding: 2px 0 2px 12px; border-left: 2px solid var(--gtag-border); color: var(--gtag-text-2); }
.gtag-md .gtag-hr { border: 0; border-top: 0.5px solid var(--gtag-border-soft); margin: 14px 0; }
.gtag-md code { padding: 1px 5px; border-radius: 5px; background: var(--gtag-bg-inline); color: var(--gtag-text); font-family: var(--gtag-mono); font-size: 12px; }
.gtag-md .gtag-pre { margin: 8px 0 10px; padding: 11px 13px; border-radius: var(--gtag-radius-lg); background: var(--gtag-bg-code); border: 0.5px solid var(--gtag-border-soft); overflow-x: auto; scrollbar-width: thin; }
.gtag-md .gtag-pre code { padding: 0; background: none; color: var(--gtag-text-2); font-size: 12px; line-height: 1.6; }
.gtag-md .gtag-table-wrap { margin: 8px 0 10px; overflow-x: auto; scrollbar-width: thin; }
.gtag-md .gtag-table { width: 100%; border-collapse: collapse; font-size: 13px; line-height: 1.6; }
.gtag-md .gtag-table th, .gtag-md .gtag-table td { padding: 6px 10px; text-align: left; border-bottom: 0.5px solid var(--gtag-border-soft); vertical-align: top; }
.gtag-md .gtag-table th { color: var(--gtag-text-2); font-weight: 500; }
.gtag-md .gtag-table tr:last-child td { border-bottom: none; }
.gtag-md strong { font-weight: 600; }
.gtag-md em { font-style: italic; }

/* ---- DSH-style disclosure rows (thinking / tool call / tool return) ---- */
.gtag-disclosure { display: flex; flex-direction: column; min-width: 0; }
.gtag-disc-stack { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.gtag-disc-head {
  display: flex;
  align-items: center;
  width: 100%;
  height: 24px;
  min-width: 0;
  margin: 0;
  padding: 0;
  overflow: hidden;
  border: 0;
  border-radius: var(--gtag-radius-sm);
  background: transparent;
  color: var(--gtag-text-3);
  font-family: inherit;
  font-size: 13px;
  line-height: 24px;
  text-align: left;
  cursor: pointer;
  transition: color 100ms ease;
}
.gtag-disc-head:hover { color: var(--gtag-text-2); }
.gtag-disclosure.open > .gtag-disc-head { color: var(--gtag-text-2); }
.gtag-disc-head:focus-visible { outline: 1.5px solid var(--gtag-accent); outline-offset: -1px; }
.gtag-disc-icon { flex: none; width: 16px; height: 16px; margin-right: 6px; display: inline-flex; align-items: center; justify-content: center; color: inherit; }
.gtag-disc-icon svg { width: 14px; height: 14px; display: block; }
.gtag-disc-title { flex: none; font-weight: 400; white-space: nowrap; }
.gtag-disc-dot { flex: none; width: 2px; height: 2px; margin: 0 8px; border-radius: 50%; background: var(--gtag-caption); }
.gtag-disc-summary { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; color: inherit; }
.gtag-disc-chevron { flex: none; width: 16px; height: 16px; margin-left: 6px; display: inline-flex; align-items: center; justify-content: center; color: var(--gtag-caption); opacity: 0; transition: transform 160ms cubic-bezier(0.4, 0, 0.2, 1), opacity 100ms ease; }
.gtag-disc-head:hover .gtag-disc-chevron,
.gtag-disc-head:focus-visible .gtag-disc-chevron,
.gtag-disclosure.open > .gtag-disc-head .gtag-disc-chevron { opacity: 1; }
.gtag-disc-chevron svg { width: 13px; height: 13px; display: block; }
.gtag-disclosure.open > .gtag-disc-head .gtag-disc-chevron { transform: rotate(90deg); }
.gtag-disc-body, .gtag-turn-process-wrap {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: 0fr;
  transition: grid-template-rows 180ms cubic-bezier(0.4, 0, 0.2, 1);
}
.gtag-disclosure.open > .gtag-disc-body, .gtag-turn.open .gtag-turn-process-wrap, .gtag-live .gtag-turn-process-wrap { grid-template-rows: 1fr; }
.gtag-disclosure:not(.open) > .gtag-disc-body, .gtag-turn:not(.open) .gtag-turn-process-wrap { visibility: hidden; }
/* Skip both levels so opening a turn still leaves its closed tool details cheap.
   Keep the contents sized until the closing grid transition has finished. */
@supports (content-visibility: hidden) and (transition-behavior: allow-discrete) {
  .gtag-turn:not(.open) > .gtag-turn-process-wrap,
  /* An expanded reasoning row can still reflow on each delta under a closed group. */
  .gtag-process-group:not(.open) .gtag-process[data-streaming] > .gtag-disc-body,
  .gtag-disclosure:not(.open) > .gtag-disc-body { content-visibility: hidden; }
  @media (prefers-reduced-motion: no-preference) {
    .gtag-disc-body, .gtag-turn-process-wrap {
      transition: grid-template-rows 180ms cubic-bezier(0.4, 0, 0.2, 1),
                  content-visibility 180ms allow-discrete;
    }
  }
}
.gtag-disc-inner, .gtag-turn-process-inner { min-height: 0; min-width: 0; overflow: hidden; }
/* Child icons and details align with the parent title (16px icon + 6px gap). */
.gtag-disc-inner { padding-left: 22px; }
.gtag-process-group .gtag-disc-stack { padding-top: 4px; }
.gtag-process-group > .gtag-disc-head .gtag-disc-title { min-width: 0; flex: 0 1 auto; overflow: hidden; text-overflow: ellipsis; }
.gtag-think-body { padding: 4px 6px 8px 0; color: var(--gtag-text-3); font-size: 13px; line-height: 1.65; white-space: pre-wrap; word-break: break-word; max-height: 260px; overflow-y: auto; scrollbar-width: thin; }
.gtag-tool-pre { margin: 4px 0 10px; padding: 10px 12px; border-radius: var(--gtag-radius-lg); background: var(--gtag-bg-code); border: 0.5px solid var(--gtag-border-soft); color: var(--gtag-text-2); font-family: var(--gtag-mono); font-size: 12px; line-height: 1.55; white-space: pre-wrap; word-break: break-word; overflow: auto; max-height: 260px; scrollbar-width: thin; }
.gtag-tool-pre::-webkit-scrollbar, .gtag-disc-inner::-webkit-scrollbar, .gtag-md .gtag-pre::-webkit-scrollbar { width: 6px; height: 6px; }
.gtag-tool-pre::-webkit-scrollbar-thumb, .gtag-md .gtag-pre::-webkit-scrollbar-thumb { background: var(--gtag-border); border-radius: 999px; }
.gtag-disclosure[data-streaming='true'] .gtag-disc-summary { background: linear-gradient(100deg, var(--gtag-text-3) 0%, var(--gtag-accent) 45%, var(--gtag-text-3) 80%); background-size: 200% 100%; -webkit-background-clip: text; background-clip: text; color: transparent; -webkit-text-fill-color: transparent; animation: gtag-shimmer 1.6s linear infinite; }

/* ---- entity chips (clickable node / item references) ---- */
.gtag-chip { display: inline-flex; align-items: center; padding: 1px 6px; margin: 0 1px; border: 0; border-radius: 6px; background: var(--gtag-bg-inline); color: var(--gtag-accent); font-family: var(--gtag-mono); font-size: 12px; font-weight: 500; line-height: 1.5; cursor: pointer; vertical-align: baseline; transition: background-color 100ms ease, color 100ms ease; }
.gtag-chip:hover { background: var(--gtag-bg-hover); color: var(--gtag-accent); }
.gtag-chip-node { color: var(--gtag-accent); }
.gtag-chip-item { color: var(--gtag-success); }

/* ---- attachments ---- */
.gtag-att-thumbs { display: flex; flex-wrap: wrap; gap: 6px; }
.gtag-att-thumbs:empty { display: none; }
.gtag-att-thumb { position: relative; width: 56px; height: 56px; border-radius: var(--gtag-radius-lg); overflow: hidden; border: 0.5px solid var(--gtag-border); background: var(--gtag-bg-inline); }
.gtag-att-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; cursor: zoom-in; }
.gtag-att-del { position: absolute; top: 3px; right: 3px; width: 18px; height: 18px; padding: 0; border: 0; border-radius: 999px; background: rgba(0,0,0,0.68); color: #fff; font-size: 12px; line-height: 1; cursor: pointer; }

/* ---- approval cards ---- */
.gtag-approval-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 14px;
  border-radius: var(--gtag-radius-lg);
  border: 0.5px solid var(--gtag-border);
  background: var(--gtag-bg-elev);
  color: var(--gtag-text-2);
  font-size: 13px;
  line-height: 1.65;
  animation: gtag-msg-in 180ms ease-out;
}
.gtag-approval-card { border-color: color-mix(in srgb, var(--gtag-warn) 55%, var(--gtag-border)); background: color-mix(in srgb, var(--gtag-warn) 6%, var(--gtag-bg-elev)); }
.gtag-approval-title { font-size: 13px; font-weight: 600; color: var(--gtag-warn); }
.gtag-approval-reason { color: var(--gtag-text-2); }
.gtag-approval-list { display: flex; flex-direction: column; gap: 5px; }
.gtag-approval-item { display: flex; align-items: flex-start; gap: 8px; padding: 7px 9px; border-radius: var(--gtag-radius-md); background: var(--gtag-bg); border: 0.5px solid var(--gtag-border-soft); font-size: 12.5px; }
.gtag-approval-item input { margin: 3px 0 0; accent-color: var(--gtag-accent); }
.gtag-approval-item code { color: var(--gtag-text); font-family: var(--gtag-mono); font-size: 12px; }
.gtag-approval-risk { display: block; margin-top: 2px; color: var(--gtag-text-3); font-size: 11.5px; line-height: 1.5; }

/* ---- composer (elevated rounded input card) ---- */
.gtag-composer {
  flex-shrink: 0;
  margin: 0 12px 12px;
  padding: 10px 12px 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  background: var(--gtag-bg-elev);
  border: 0.5px solid var(--gtag-border);
  border-radius: var(--gtag-radius-panel);
  box-shadow: var(--gtag-shadow-soft);
  transition: border-color 120ms ease, box-shadow 120ms ease;
}
.gtag-composer:focus-within { border-color: color-mix(in srgb, var(--gtag-accent) 45%, var(--gtag-border)); }
.gtag-composer.dragover { outline: 1.5px dashed var(--gtag-accent); outline-offset: -3px; }
.gtag-textarea {
  width: 100%;
  min-height: 36px;
  max-height: 150px;
  resize: none;
  padding: 4px 2px 0;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--gtag-text);
  font-family: inherit;
  font-size: 14px;
  line-height: 24px;
}
.gtag-textarea::placeholder { color: var(--gtag-caption); opacity: 1; }
.gtag-textarea:focus-visible { outline: none; }
.gtag-composer-actions { display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%; flex-wrap: nowrap; }
.gtag-composer-actions-left, .gtag-composer-actions-right { display: flex; align-items: center; gap: 6px; flex-wrap: nowrap; flex-shrink: 0; }
.gtag-round-btn {
  width: 32px;
  height: 32px;
  padding: 0;
  border: 0;
  border-radius: 999px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--gtag-bg-selector);
  color: var(--gtag-text);
  cursor: pointer;
  flex: none;
  transition: background-color 100ms ease, color 100ms ease;
}
.gtag-round-btn:hover { background: var(--gtag-bg-active); }
.gtag-round-btn:focus-visible { outline: 1.5px solid var(--gtag-accent); outline-offset: 1px; }
.gtag-round-btn svg { width: 17px; height: 17px; display: block; }
.gtag-stop-btn { color: var(--gtag-text-2); }
.gtag-send-btn {
  width: 32px;
  height: 32px;
  padding: 0;
  border: 0;
  border-radius: 999px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--gtag-send-bg);
  color: var(--gtag-send-fg);
  cursor: pointer;
  flex: none;
  transition: background-color 100ms ease, opacity 100ms ease, transform 120ms ease;
}
.gtag-send-btn:hover:not(:disabled) { background: var(--gtag-send-bg-hover); }
.gtag-send-btn:active:not(:disabled) { transform: scale(0.96); }
.gtag-send-btn:disabled { opacity: 0.4; cursor: default; }
.gtag-send-btn:focus-visible { outline: 1.5px solid var(--gtag-accent); outline-offset: 2px; }
.gtag-send-btn svg { width: 18px; height: 18px; display: block; }

/* ---- turn-level DSH grouping ---- */
.gtag-turn { display: flex; flex-direction: column; min-width: 0; }
/* Collapsed process segments take no space between the visible messages. */
.gtag-turn > .gtag-turn-header:not(:first-child), .gtag-turn > .gtag-answer { margin-top: 12px; }
.gtag-turn-header { display: flex; flex-direction: column; min-width: 0; }
.gtag-turn-head { display: inline-flex; align-items: center; align-self: flex-start; gap: 4px; height: 24px; margin: 0; padding: 0 4px; border: 0; border-radius: var(--gtag-radius-sm); background: transparent; color: var(--gtag-text-3); font-family: inherit; font-size: 13px; line-height: 24px; text-align: left; cursor: pointer; transition: color 100ms ease; }
.gtag-turn-head:hover { color: var(--gtag-text-2); }
.gtag-turn-head:focus-visible { outline: 1.5px solid var(--gtag-accent); outline-offset: 1px; }
.gtag-turn-head-static { cursor: default; }
.gtag-turn-head-static:hover { color: var(--gtag-text-3); }
.gtag-turn-head-chevron { display: inline-flex; align-items: center; justify-content: center; width: 16px; height: 16px; color: var(--gtag-caption); transition: transform 160ms cubic-bezier(0.4, 0, 0.2, 1); }
.gtag-turn-head-chevron svg { width: 13px; height: 13px; display: block; }
.gtag-turn.open .gtag-turn-head-chevron { transform: rotate(180deg); }
.gtag-turn-hairline { width: 100%; height: 0.5px; margin-top: 4px; background: var(--gtag-border); }
.gtag-turn .gtag-turn-process-inner > .gtag-process-group { margin-top: 4px; }
.gtag-turn > .gtag-answer + .gtag-turn-process-wrap .gtag-process-group { margin-top: 12px; }
.gtag-process-group > .gtag-disc-head { height: 24px; color: var(--gtag-text-2); font-size: 14px; }
.gtag-process-group > .gtag-disc-head .gtag-disc-chevron { opacity: 1; }
.gtag-answer { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.gtag-turn, .gtag-running-row, .gtag-msg { flex-shrink: 0; }
.gtag-answer > .gtag-md > :last-child { margin-bottom: 0; }
.gtag-answer > .gtag-md > :first-child { margin-top: 0; }
.gtag-answer:has(~ .gtag-answer) > .gtag-msg-meta { display: none; }
.gtag-tool-calls-detail { display: flex; flex-direction: column; }
.gtag-tool-call { padding: 4px 0 2px; }
.gtag-tool-call + .gtag-tool-call { border-top: 0.5px solid var(--gtag-border-soft); }
.gtag-tool-call-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 4px 0 2px; color: var(--gtag-text-2); font-family: var(--gtag-mono); font-size: 12px; line-height: 1.5; }
.gtag-tool-call-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gtag-tool-call-status { flex: none; color: var(--gtag-caption); font-family: var(--gtag-font); font-size: 11px; }
.gtag-tool-caption { margin: 4px 0 2px; color: var(--gtag-caption); font-size: 11px; line-height: 1.5; }
.gtag-tool-call .gtag-tool-pre { margin: 0 0 6px; }

/* ---- shared keyframes & reduced motion ---- */
@keyframes gtag-fade-in { from { opacity: 0; } to { opacity: 1; } }
@keyframes gtag-pop-in { from { opacity: 0; transform: translateY(6px) scale(0.985); } to { opacity: 1; transform: none; } }
@keyframes gtag-msg-in { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }
@keyframes gtag-shimmer { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }
@keyframes gtag-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) {
  .gtag-panel.open, .gtag-msg, .gtag-notice, .gtag-approval-card, .gtag-settings-card, .gtag-settings-overlay.open { animation: none; }
  .gtag-disc-body, .gtag-disc-chevron, .gtag-btn, .gtag-icon-btn, .gtag-round-btn, .gtag-send-btn, .gtag-session-picker, .gtag-launch-btn, .gtag-msg-meta { transition: none; }
  .gtag-disclosure[data-streaming='true'] .gtag-disc-summary, .gtag-running-text { animation: none; background: none; color: var(--gtag-accent); -webkit-text-fill-color: currentColor; }
  .gtag-running-spinner { animation: none; }
  .gtag-turn-process-wrap, .gtag-turn-head-chevron, .gtag-running-row { transition: none; animation: none; }
}

/* The topbar launcher follows the host GTOS / crafting-centre buttons. */
#app .topbar .gtag-launch-btn {
  margin-left: 0;
  height: 34px;
  min-height: 34px;
  padding: 6px 11px;
  font: 700 14px/1.2 monospace;
  letter-spacing: normal;
  gap: 5px;
  vertical-align: middle;
}
/* The classic theme needs the host button surface; AE/endfield theming owns it. */
html:not([data-ui-theme='ae']):not([data-ui-theme='endfield']) #app .topbar .gtag-launch-btn {
  border: 1px solid var(--line, #30392f);
  border-radius: 7px;
  background: var(--raised, #222a23);
  color: var(--text, #e5e9dc);
}
html:not([data-ui-theme='ae']):not([data-ui-theme='endfield']) #app .topbar .gtag-launch-btn:hover {
  background: var(--panel, #19201b);
  border-color: var(--line, #30392f);
}

@media (width > 820px) {
  body:has(.gt3d-shell.open) .gtag-panel.open:not(.floating) {top:44px}
}
@media (max-width:820px), (pointer:coarse) and (orientation:landscape) and (max-height:540px) {
  .gtag-panel,.gtag-panel.floating {
    box-sizing:border-box;inset:0 !important;width:100% !important;max-width:none;
    top:var(--gtag-screen-top,0px) !important;height:var(--gtag-screen-height,100dvh) !important;max-height:100dvh !important;z-index:100050;
    padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
    border-radius:0;transform:none !important;
  }
  .gtag-panel [data-act="dock"],.gtag-panel .gtag-resizer {display:none}
  .gtag-panel :is(input,textarea,select){font-size:16px}
  .gtag-panel .gtag-icon-btn{min-width:44px;min-height:44px}
}
`;
