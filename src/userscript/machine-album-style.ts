export const albumStyle = `
.gt3d-guide .ma-album { display:grid; grid-template-rows:auto minmax(0,1fr); min-height:0; min-width:0; }
.gt3d-guide .ma-bar { display:flex; align-items:center; padding:6px 12px; gap:8px; background:var(--panel); }
.gt3d-guide .ma-bar strong { color:var(--accent); white-space:nowrap; }
.gt3d-guide .ma-caption { flex:1; color:var(--muted); text-align:center; }
.gt3d-guide .ma-viewport { position:relative; overflow:hidden; touch-action:none; background:#091725; user-select:none; }
.gt3d-guide .ma-viewport canvas { position:absolute; left:50%; top:50%; max-width:none; max-height:none; display:block; }
.gt3d-guide .sg-head { justify-content:flex-start; }
.gt3d-guide .sg-head input { margin-left:auto; min-width:0; }
.gt3d-guide .sg-box:has(.ma-album:not([hidden])) { width:min(97vw,1680px); height:min(96%,1060px); }
@media(max-width:800px) {
  .gt3d-guide .ma-bar { flex-wrap:wrap; padding:4px 8px; gap:5px; }
  .gt3d-guide .ma-caption { flex-basis:100%; order:5; font-size:12px; }
  .gt3d-guide .ma-bar select { margin-right:auto; }
  .gt3d-guide .sg-head { flex-wrap:wrap; }
  .gt3d-guide .sg-head input { order:4; flex-basis:100%; max-width:none; }
  .gt3d-guide .sg-head [data-close] { margin-left:auto; }
}
@media(max-height:500px) {
  .gt3d-guide .sg-head { flex-wrap:nowrap; padding:3px 8px; }
  .gt3d-guide .sg-head input { order:0; flex:1; }
  .gt3d-guide .ma-bar { flex-wrap:nowrap; }
  .gt3d-guide .ma-caption { flex:1; order:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
}
`;