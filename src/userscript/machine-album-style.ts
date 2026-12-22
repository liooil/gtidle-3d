export const albumStyle = `
.gt3d-guide .ma-album { display:grid;grid-template-rows:auto minmax(0,1fr);min-height:0; }
.gt3d-guide .ma-bar,.gt3d-guide .ma-count { display:flex;align-items:center;gap:10px;flex-wrap:wrap; }
.gt3d-guide .ma-bar { padding:10px 14px;background:var(--panel);border-bottom:1px solid var(--line); }
.gt3d-guide .ma-count { flex:1;white-space:nowrap; }
.gt3d-guide .ma-count b { font-weight:600;color:var(--accent); }
.gt3d-guide .ma-count progress { width:100px;height:8px;accent-color:var(--accent); }
.gt3d-guide .ma-hint { color:var(--muted);font-size:12px; }
.gt3d-guide .ma-grid { display:grid;grid-template-columns:repeat(auto-fill,minmax(116px,1fr));align-content:start;
  gap:9px;min-height:0;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;padding:10px 14px 24px;
  background:linear-gradient(#143851,transparent 230px),#101e2e;color:#f5f9ff; }
.gt3d-guide .ma-grid h3 { grid-column:1/-1;margin:3px 0 0;font-weight:600;font-size:14px;line-height:1.8;color:#a4e3ed;letter-spacing:1px; }
.gt3d-guide .ma-grid button { position:relative;display:grid;grid-template-rows:100px 34px 15px;align-items:center;
  box-sizing:border-box;height:170px;min-height:170px;max-height:none;grid-template-columns:minmax(0,1fr);
  gap:3px;min-width:0;padding:5px 6px 7px;cursor:pointer;color:#eef6ff;border:1px solid #435b71;
  background:linear-gradient(180deg,#426075 0,#587485 50%,#253b50 58%,#1b2c40 59%); }
.gt3d-guide .ma-grid button[data-owned=true] { border-color:#62c8b7;background:linear-gradient(180deg,#326277,#45868a 50%,#235060 58%,#162f3c 59%); }
.gt3d-guide .ma-grid button[data-owned=true]::after { content:'✓';position:absolute;top:3px;right:6px;color:#9bffe3;font-weight:800; }
.gt3d-guide .ma-grid button:is(:hover,:focus-visible) { outline:2px solid #ffd287;outline-offset:0; }
.gt3d-guide .ma-grid canvas { grid-row:1;display:block;margin:auto;width:100%;height:96px;object-fit:contain;image-rendering:pixelated; }
.gt3d-guide .ma-grid [data-owned=false] canvas { filter:brightness(0); }
.gt3d-guide .ma-grid button span { grid-row:2;white-space:normal;line-height:1.3;font-size:12px;overflow:hidden;overflow-wrap:anywhere; }
.gt3d-guide .ma-grid small { grid-row:3;font:10px/1.3 Consolas,monospace;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#b0c6da; }
.gt3d-guide .sg-head input { min-width:0; }
.gt3d-guide .sg-head { justify-content:flex-start; }
.gt3d-guide .sg-head input { margin-left:auto; }
@media(max-width:800px) {
  .gt3d-guide .ma-count {flex-basis:100%} .gt3d-guide .ma-count progress {flex:1;min-width:40px}
  .gt3d-guide .ma-bar {padding:6px 9px;gap:6px} .gt3d-guide .ma-hint {flex:1;min-width:90px}
  .gt3d-guide .ma-grid {grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:6px;padding:6px 8px}
  .gt3d-guide .sg-head {flex-wrap:wrap} .gt3d-guide .sg-head input {order:4;flex-basis:100%;max-width:none}
  .gt3d-guide .sg-head [data-close] {margin-left:auto}
}
`;
