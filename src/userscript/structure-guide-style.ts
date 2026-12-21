export const guideStyle = `
.gt3d-guide {
  --bg:#121b25; --panel:#1b2937; --line:#394b5f; --fg:#eff6ff; --muted:#adc0d3;
  --accent:#73e1ce; --ink:#112c30; --lack:#ffc46c; --radius:6px;
  position:absolute; inset:0; z-index:10000; background:#070b12ba; display:grid; place-items:center;
  color:var(--fg); font:13px/1.5 system-ui,'Microsoft YaHei',sans-serif; font-variant-numeric:tabular-nums;
}
html[data-ui-theme=ae] .gt3d-guide {
  --bg:#e5e7f1; --panel:#cbd0e1; --line:#878da6; --fg:#21243a; --muted:#424966;
  --accent:#45589c; --ink:#fff; --lack:#982f24; --radius:1px;
}
html[data-ui-theme=endfield] .gt3d-guide {
  --bg:#f2f2ed; --panel:#e0e0db; --line:#a4a49f; --fg:#161616; --muted:#51514f;
  --accent:#202020; --ink:#fffa00; --lack:#a13218; --radius:0px;
}
.gt3d-guide[hidden], .gt3d-guide [hidden] { display:none !important; }
.gt3d-guide .sg-box {
  display:grid; grid-template-rows:auto minmax(0,1fr); width:min(96vw,1150px); height:min(92%,770px);
  background:var(--bg); border:1px solid var(--line); border-radius:var(--radius); overflow:hidden; box-shadow:0 18px 60px #0006;
}
.gt3d-guide :is(button,input,select) {
  font:inherit; color:var(--fg); background:var(--panel); border:1px solid var(--line); border-radius:var(--radius);
  padding:6px 10px; min-height:34px; min-width:34px; box-shadow:none; cursor:pointer; letter-spacing:normal;
}
.gt3d-guide button:hover { border-color:var(--accent); }
.gt3d-guide button:is([aria-pressed=true],.sg-go) { background:var(--accent); color:var(--ink); border-color:var(--accent); font-weight:700; }
.gt3d-guide .sg-head, .gt3d-guide .sg-row { display:flex; align-items:center; gap:8px; justify-content:space-between; }
.gt3d-guide .sg-head { padding:10px 14px; border-bottom:1px solid var(--line); }
.gt3d-guide .sg-head strong { font-size:16px; white-space:nowrap; }
.gt3d-guide .sg-head input { cursor:text; flex:1; max-width:420px; user-select:text; }
.gt3d-guide input::placeholder,.gt3d-guide .sg-sub { color:var(--muted); font-size:12px; }
.gt3d-guide .sg-body { display:grid; grid-template-columns:22% minmax(0,1fr); min-height:0; }
.gt3d-guide .sg-list,.gt3d-guide .sg-info,.gt3d-guide .sg-content { overflow:auto; overscroll-behavior:contain; scrollbar-width:thin; }
.gt3d-guide .sg-list { padding:8px; border-right:1px solid var(--line); }
.gt3d-guide .sg-list button { display:block; text-align:left; width:100%; margin-bottom:5px; overflow-wrap:anywhere; }
.gt3d-guide .sg-list small { opacity:.82; display:block; font-size:11px; font-weight:400; }
.gt3d-guide .sg-content { display:grid; grid-template-columns:minmax(0,1fr) 36%; grid-template-rows:auto minmax(0,1fr); }
.gt3d-guide .sg-title { grid-column:1/-1; padding:12px; border-bottom:1px solid var(--line); overflow-wrap:anywhere; }
.gt3d-guide .sg-title strong { font-size:16px; }
.gt3d-guide .sg-title button { flex:none; }
.gt3d-guide .sg-view { min-height:0; min-width:0; display:flex; flex-direction:column; padding:12px; gap:8px;
  background:radial-gradient(circle, color-mix(in srgb,var(--line) 58%,transparent) 1px,transparent 1.25px) center/20px 20px; }
.gt3d-guide .sg-view canvas { display:block; flex:1; min-height:0; height:0; width:100%; cursor:grab; touch-action:none; }
.gt3d-guide .sg-view canvas:active { cursor:grabbing; }
.gt3d-guide .sg-view .sg-row { justify-content:center; gap:5px; flex-wrap:wrap; }
.gt3d-guide .sg-view select { width:100%; }
.gt3d-guide .sg-view .sg-sub { text-align:center; }
.gt3d-guide .sg-info { padding:14px; border-left:1px solid var(--line); overflow-wrap:anywhere; }
.gt3d-guide .sg-info .sg-row { padding:5px 0; }
.gt3d-guide .sg-info .sg-row b { flex:none; }
.gt3d-guide .sg-info .sg-sub { margin:6px 0; }
.gt3d-guide .sg-info .sg-lack { color:var(--lack); }
.gt3d-guide .sg-rule { border-top:1px solid var(--line); margin:12px 0 6px; padding-top:10px; font-weight:bold; }
.gt3d-guide .sg-key { display:inline-flex; align-items:center; margin:2px 10px 2px 0; gap:5px; }
.gt3d-guide .sg-key i { width:12px; height:12px; border:1px solid #0003; }
.gt3d-guide .sg-layer { margin:4px 0; text-align:left; width:100%; }
@media (max-width:900px), (max-height:450px) {
  .gt3d-guide .sg-box { width:100%; height:100%; }
  .gt3d-guide .sg-body { grid-template-columns:27% minmax(0,1fr); }
  .gt3d-guide .sg-content { display:block; }
  .gt3d-guide .sg-view { height:clamp(350px,56dvh,500px); }
  .gt3d-guide .sg-info { border-left:0; border-top:1px solid var(--line); }
}
@media (max-width:620px) {
  .gt3d-guide .sg-head { padding:7px; gap:6px; }
  .gt3d-guide .sg-head strong { font-size:14px; }
  .gt3d-guide .sg-head input { font-size:16px; }
  .gt3d-guide .sg-body { grid-template-columns:minmax(0,1fr); grid-template-rows:auto minmax(0,1fr); }
  .gt3d-guide .sg-list { display:flex; gap:5px; padding:5px; border-right:0; border-bottom:1px solid var(--line); }
  .gt3d-guide .sg-list button { width:auto; margin:0; flex:none; }
  .gt3d-guide .sg-view,.gt3d-guide .sg-title { padding:8px; }
  .gt3d-guide .sg-view button { min-height:38px; min-width:40px; }
}
`;
