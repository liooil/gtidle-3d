export const STAR_CSS = `
.gt3d-atlas .ca-pages [data-starmap] {
  background: linear-gradient(115deg,#103949,#272449); color:#aafff1; border-color:#538a98;
  font-weight:700; white-space:nowrap; flex:none;
}
#craft-stars {
  --light:#8af8ee; --pad:3.3vw; --disc:min(95vh,62vw);
  position:fixed; inset:0; width:100%; height:100%; padding:0; margin:0; max-width:none; max-height:none;
  border:0; border-radius:0; box-shadow:none; overflow:clip; overscroll-behavior:none; touch-action:none;
  color:#e6f6ff; color-scheme:dark; font:14px/1.6 "Microsoft YaHei",system-ui,sans-serif;
  background:radial-gradient(ellipse at 50% 46%,#10344b 0,#0a1f36 32%,#060f21 65%,#020916);
  user-select:none; isolation:isolate;
}
#craft-stars::backdrop { background:#030916; }
#craft-stars * { box-sizing:border-box; }
#craft-stars [hidden], #craft-stars:not(.growing) [data-cs=skip] { display:none !important; }
#craft-stars canvas { position:absolute; inset:0; width:100%; height:100%; mix-blend-mode:screen; pointer-events:none; }
#craft-stars button {
  all:unset; box-sizing:border-box; text-align:center; cursor:pointer; color:inherit; font:inherit;
  touch-action:manipulation;
}
#craft-stars button:focus-visible { outline:2px solid #fff4b8; outline-offset:3px; }
#craft-stars button::before, #craft-stars button::after { content:none; }
#craft-stars :is(svg,img) { display:block; object-fit:contain; pointer-events:none; image-rendering:pixelated; }
#craft-stars :is(img,svg):not(.cs-sky) { width:100%; height:100%; max-width:none; max-height:none; margin:0; }
#craft-stars .cs-window { position:absolute; inset:0; overflow:clip; }
#craft-stars.panned .cs-window {
  clip-path:inset(0 18% 0 15%);
  mask-image:linear-gradient(90deg,transparent 15%,black 24%,black 76%,transparent 82%),
    radial-gradient(ellipse 48% 23% at left top,transparent 60%,black),
    linear-gradient(0deg,transparent,black 8%);
  mask-composite:intersect;
}
#craft-stars .cs-stage {
  position:absolute; left:50%; top:49%; width:var(--disc); height:var(--disc);
  transform:translate(-50%,-50%); cursor:grab;
}
#craft-stars .cs-stage:active { cursor:grabbing; }
#craft-stars .cs-world { width:1100px; height:1100px; position:absolute; left:50%; top:50%; }
#craft-stars .cs-sky { width:100%; height:100%; overflow:visible; }
#craft-stars .cs-rays path { opacity:.84; }
#craft-stars .cs-dust { opacity:.6; }
#craft-stars .cs-rays .lit { stroke-width:3; opacity:1; filter:drop-shadow(0 0 5px #bff); }
#craft-stars [data-star], #craft-stars .cs-portrait, #craft-stars .cs-branches i {
  display:grid; place-items:center; border-radius:50%; position:relative;
  border:1.4px solid color-mix(in srgb,var(--light) 80%,#122648);
  background:radial-gradient(ellipse at 45% 35%,#19324b,#041126 68%,var(--light) 120%);
  box-shadow:0 0 0 2px #081628,0 0 14px color-mix(in srgb,var(--light) 39%,transparent);
}
#craft-stars [data-star] {
  position:absolute; transform:translate(-50%,-50%); padding:0;
}
#craft-stars [data-star] :is(img,svg), #craft-stars .cs-portrait :is(img,svg) { width:73%; height:73%; }
#craft-stars [data-star="0"], #craft-stars .cs-portrait {
  background:radial-gradient(#2b546c,#081f38 64%,var(--light) 96%);
  box-shadow:0 0 23px #82ffffac,0 0 86px #289dffbc,inset 0 0 12px var(--light);
}
#craft-stars [data-star="0"]::before, #craft-stars .cs-portrait::before,
#craft-stars [data-star="0"]::after, #craft-stars .cs-portrait::after {
  content:""; position:absolute; inset:-10%; border:2px solid var(--light); border-inline-color:transparent;
  border-radius:50%; transform:rotate(32deg); pointer-events:none;
}
#craft-stars [data-star="0"]::after, #craft-stars .cs-portrait::after {
  inset:-16%; border-width:1px; transform:rotate(-63deg); opacity:.7;
}
#craft-stars [data-star]:is(:hover,[aria-pressed=true]):not([data-star="0"]) {
  z-index:1; transform:translate(-50%,-50%) scale(1.32); border-color:white;
  box-shadow:0 0 0 3px #112039,0 0 0 5px var(--light),0 0 29px var(--light);
}
#craft-stars [data-star="0"]:focus-visible { outline:none; }
#craft-stars [data-star="0"] :is(img,svg), #craft-stars .cs-portrait :is(img,svg) { filter:brightness(1.25) drop-shadow(0 2px 5px #000b); }
/* 上缘的金色星冠与下缘的双弧。图例和星注沿用星体上的同一对刻纹。 */
#craft-stars {
  --crown:url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 48 30'><path fill='%23ffbe43' d='M1 25Q10 16 19 16L24 1L29 16Q38 16 47 25Q35 19 29 20L24 29L19 20Q13 19 1 25Z'/><path fill='%23fff6b5' d='M24 2L27 14L39 17L27 19L24 27L21 19L9 17L21 14Z'/></svg>");
  --ribbon:url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 54 26'><path fill='%23ff83c2' d='M0 0Q27 28 54 0Q27 36 0 0Z'/><path fill='%23ffdfef' d='M6 0Q27 15 48 0Q27 22 6 0Z'/><path fill='%23ffb4df' d='M21 18L27 12L33 18L27 25L21 18M24 18L27 21L30 18L27 15Z'/></svg>");
}
#craft-stars [data-favorite-item]::before, #craft-stars [data-favorite-recipe]::after {
  content:""; position:absolute; inset:auto; left:50%; transform:translateX(-50%); border:0;
  border-radius:0; opacity:1; pointer-events:none; z-index:1;
  filter:drop-shadow(0 1px 1px #030b1f) drop-shadow(0 0 4px var(--glint));
}
#craft-stars .cs-crown, #craft-stars [data-favorite-item]::before { --glint:#ffc44d; --mark:var(--crown); }
#craft-stars .cs-ribbon, #craft-stars [data-favorite-recipe]::after { --glint:#ff91ce; --mark:var(--ribbon); }
#craft-stars [data-favorite-item]::before {
  width:clamp(23px,73%,45px); aspect-ratio:48/30; bottom:89%; background:var(--mark) center/contain no-repeat;
}
#craft-stars [data-favorite-recipe]::after {
  width:clamp(26px,99%,62px); aspect-ratio:54/26; top:83%; background:var(--mark) center/contain no-repeat;
}
#craft-stars :is(.cs-legend,.cs-pins) { display:flex; align-items:center; justify-content:center; gap:16px; }
#craft-stars .cs-legend {
  position:absolute; left:var(--pad); bottom:3.8%; color:#cfdfef; font-size:12px; letter-spacing:1px; pointer-events:none;
}
#craft-stars :is(.cs-legend span,.cs-pins button) { display:flex; align-items:center; gap:5px; white-space:nowrap; }
#craft-stars :is(.cs-legend span,.cs-pins button)::before {
  content:""; width:23px; height:17px; background:var(--mark) center/contain no-repeat;
  filter:drop-shadow(0 0 4px color-mix(in srgb,var(--glint) 56%,transparent)); pointer-events:none;
}
#craft-stars .cs-pins { margin-top:9px; gap:8px; }
#craft-stars .cs-pins button {
  min-height:34px; min-width:96px; justify-content:center; border-radius:18px; color:#c4d7e7;
}
#craft-stars .cs-pins button[aria-pressed=false]::before { filter:grayscale(1); opacity:.65; }
#craft-stars .cs-pins button[aria-pressed=true] { color:color-mix(in srgb,var(--glint) 72%,white); }
#craft-stars .cs-pins button:is(:hover,:focus-visible) { background:#194560; color:white; }
#craft-stars .cs-title, #craft-stars .cs-trail, #craft-stars .cs-exit, #craft-stars .cs-tools,
#craft-stars .cs-poem, #craft-stars .cs-help, #craft-stars .cs-branches, #craft-stars .cs-note {
  position:absolute; text-shadow:0 2px 6px #020920;
}
#craft-stars .cs-title { left:var(--pad); top:5%; pointer-events:none; max-width:37%; }
#craft-stars .cs-title>div:first-child, #craft-stars .cs-branches>div, #craft-stars .cs-layer {
  color:var(--light); font:600 12px/1.5 monospace; letter-spacing:2px;
}
#craft-stars #cs-title { display:flex; align-items:center; gap:12px; margin-top:10px; }
#craft-stars #cs-title :is(img,svg) { width:40px; height:40px; }
#craft-stars #cs-title strong { font-size:clamp(19px,2vw,32px); line-height:1.3; letter-spacing:1px; overflow-wrap:anywhere; }
#craft-stars #cs-title span { font:16px monospace; color:#a4c8dc; white-space:nowrap; }
#craft-stars .cs-trail, #craft-stars .cs-tools, #craft-stars .cs-exit, #craft-stars .cs-actions {
  display:flex; align-items:center; gap:10px;
}
#craft-stars .cs-trail { top:17%; left:var(--pad); }
#craft-stars .cs-exit { right:var(--pad); top:5%; }
#craft-stars [data-cs] {
  border:1px solid #89d9ed63; background:#0c2038aa; border-radius:20px; padding:7px 15px;
  font-size:13px; letter-spacing:1px; white-space:nowrap; min-height:38px;
}
#craft-stars .cs-tools button, #craft-stars [data-cs=close] { padding:9px; width:40px; height:40px; font:20px/20px system-ui; }
#craft-stars [data-cs=root], #craft-stars [data-cs=root][hidden]+button { color:var(--light); border-color:var(--light); }
#craft-stars [data-cs]:is(:hover,:focus-visible) { background:#194560; border-color:#b2ffff; color:white; }
#craft-stars .cs-branches {
  left:var(--pad); top:50%; transform:translateY(-50%); width:16%; max-height:56%; overflow:auto;
  padding:8px; margin-left:-8px; scrollbar-width:thin; touch-action:pan-y;
}
#craft-stars .cs-branches>div { color:#a4c8dc; margin-bottom:14px; }
#craft-stars [data-branch] { display:flex; align-items:center; gap:13px; width:100%; padding:7px 0; text-align:left; }
#craft-stars .cs-branches i { width:38px; height:38px; flex:none; padding:5px; box-shadow:0 0 12px #4eb8ff28; }
#craft-stars .cs-branches span { overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
#craft-stars [data-branch]:hover { color:var(--light); }
#craft-stars .cs-note {
  right:1.3%; top:49%; width:19%; transform:translateY(-50%); text-align:center;
  line-height:1.9; color:#b7cde2; overflow-wrap:anywhere; font-size:13px;
}
#craft-stars .cs-portrait { width:clamp(84px,8vw,130px); aspect-ratio:1; margin:25px auto 38px; }
#craft-stars .cs-caption strong { display:block; font-size:clamp(18px,1.6vw,26px); line-height:1.4; margin:9px 0; color:#f2fdff; }
#craft-stars .cs-layer { display:flex; align-items:center; justify-content:center; }
#craft-stars .cs-layer::before, #craft-stars .cs-layer::after { content:""; flex:1; max-width:17%; height:1px; background:linear-gradient(90deg,transparent,var(--light)); margin:0 8px; }
#craft-stars .cs-layer::after { transform:rotate(180deg); }
#craft-stars .cs-stop { color:#efc68b; }
#craft-stars .cs-actions { justify-content:center; margin-top:18px; flex-wrap:wrap; }
#craft-stars .cs-actions button { padding-inline:11px; }
#craft-stars .cs-tools { right:var(--pad); bottom:5%; }
#craft-stars .cs-tools span { font:14px monospace; width:44px; text-align:center; }
#craft-stars .cs-poem { left:var(--pad); bottom:7.5%; letter-spacing:2px; font-family:SimSun,serif; color:#bfd7ea; }
#craft-stars .cs-poem div { color:#93b6ce; font:12px/2.4 system-ui; letter-spacing:1px; }
#craft-stars .cs-help { bottom:1.6%; left:50%; transform:translateX(-50%); color:#a1bfd4; font-size:12px; letter-spacing:2px; white-space:nowrap; }
#craft-stars .gtidle-craft-tip { color:#eaffff; background:#071627ed; border-color:#80d2e483; text-wrap:balance; }
#craft-stars .cs-caption [data-craft-tip] { cursor:help; }
@media (prefers-reduced-motion:no-preference) {
  #craft-stars.growing [data-star] { animation:cs-bloom .42s var(--delay) backwards; }
  #craft-stars.growing .cs-orbits { animation:cs-orbit 1.55s ease-out backwards; transform-origin:center; }
  #craft-stars.growing .cs-rays path { stroke-dasharray:1; animation:cs-beam .52s var(--delay) ease-out backwards; }
  #craft-stars.growing :is(.cs-note,.cs-branches) { animation:cs-arrive .85s .65s backwards; }
  #craft-stars.growing .cs-dust { animation:cs-arrive .52s 1.62s backwards; }
  #craft-stars.priming .cs-sky, #craft-stars.priming [data-star]:not([data-star="0"]) { display:none; }
  #craft-stars.priming :is([data-star],.cs-note,.cs-branches) { animation:none; opacity:0; }
}
@keyframes cs-bloom {
  from { opacity:0; transform:translate(-50%,-50%) scale(.18); }
  70% { opacity:1; transform:translate(-50%,-50%) scale(1.1); }
}
@keyframes cs-orbit { from { opacity:0; transform:rotate(-18deg) scale(.55); } }
@keyframes cs-beam { from { stroke-dashoffset:1; opacity:0; } 60% { opacity:1; } to { stroke-dashoffset:0; } }
@keyframes cs-arrive { from { opacity:0; } }
@media (max-width:1160px) {
  #craft-stars { --disc:min(90vh,59vw); --pad:2.3vw; }
  #craft-stars .cs-note { width:20%; right:1%; }
  #craft-stars .cs-pins { gap:3px; font-size:12px; }
  #craft-stars .cs-pins button { min-width:86px; gap:2px; }
  #craft-stars .cs-actions { gap:5px; }
  #craft-stars .cs-actions button { padding:6px 8px; font-size:12px; }
  #craft-stars .cs-branches { width:18%; }
  #craft-stars [data-branch] { gap:8px; font-size:13px; padding-block:5px; }
  #craft-stars .cs-branches i { width:32px; height:32px; }
  #craft-stars .cs-poem { font-size:12px; }
}
@media (max-width:890px), (max-aspect-ratio:6/5) {
  #craft-stars { --disc:min(99vw,max(160px,100dvh - 430px)); --pad:5vw; }
  #craft-stars .cs-legend { top:125px; bottom:auto; left:50%; transform:translateX(-50%); }
  #craft-stars .cs-pins { gap:20px; margin-top:3px; }
  #craft-stars .cs-pins button { gap:5px; min-width:96px; }
  #craft-stars :is(.cs-branches,.cs-help) { display:none; }
  #craft-stars .cs-poem { bottom:auto; top:83px; font-size:0; pointer-events:none; }
  #craft-stars:has(.cs-trail:not([hidden])) .cs-poem, #craft-stars.growing .cs-poem { display:none; }
  #craft-stars .cs-stage { top:calc(50% - 68px); }
  #craft-stars.panned .cs-window {
    clip-path:inset(146px 0 268px);
    mask-image:linear-gradient(transparent 146px,black 180px,black calc(100% - 300px),transparent calc(100% - 268px));
  }
  #craft-stars .cs-title { top:20px; max-width:calc(90% - 52px); }
  #craft-stars #cs-title { margin-top:5px; gap:7px; }
  #craft-stars #cs-title :is(img,svg) { width:29px; height:29px; }
  #craft-stars #cs-title strong { font-size:18px; }
  #craft-stars .cs-exit { top:22px; }
  #craft-stars [data-cs=skip] { position:absolute; top:60px; right:0; }
  #craft-stars .cs-trail { top:82px; }
  #craft-stars .cs-tools { bottom:18px; right:50%; transform:translateX(50%); }
  #craft-stars .cs-note {
    width:min(92%,450px); right:50%; transform:translateX(50%); top:auto; bottom:83px;
    background:linear-gradient(90deg,transparent,#02091999,transparent); font-size:12px; line-height:1.6;
  }
  #craft-stars .cs-caption { text-align:left; padding-left:103px; min-height:82px; }
  #craft-stars .cs-layer { justify-content:flex-start; }
  #craft-stars .cs-layer::before, #craft-stars .cs-layer::after { display:none; }
  #craft-stars .cs-portrait { position:absolute; left:15px; top:5px; margin:0; width:64px; }
  #craft-stars .cs-caption strong { margin:3px 0; }
  #craft-stars .cs-actions { gap:15px; margin-top:6px; }
  #craft-stars .cs-actions button { padding:8px 17px; font-size:14px; }
}
@media (max-height:570px) and (min-aspect-ratio:6/5) {
  #craft-stars { --disc:min(93vh,55vw); --pad:2vw; }
  #craft-stars .cs-stage { top:50%; }
  #craft-stars.panned .cs-window { clip-path:inset(0 22% 0 18%); mask-image:linear-gradient(90deg,transparent 18%,black 27%,black 73%,transparent 78%); }
  #craft-stars .cs-title { top:4%; max-width:38%; }
  #craft-stars .cs-trail { top:33%; display:grid; }
  #craft-stars .cs-legend { left:2%; bottom:4%; top:auto; transform:none; display:grid; gap:4px; }
  #craft-stars .cs-pins { flex-wrap:wrap; gap:0; margin-top:3px; }
  #craft-stars .cs-exit { top:3%; }
  #craft-stars .cs-tools { bottom:3%; right:2%; transform:none; gap:2px; }
  #craft-stars :is(.cs-branches,.cs-poem,.cs-help,.cs-portrait) { display:none; }
  #craft-stars .cs-note { right:1%; width:22%; transform:translateY(-50%); top:50%; bottom:auto; line-height:1.5; }
  #craft-stars .cs-caption { text-align:center; padding:0; }
  #craft-stars .cs-actions { gap:5px; margin-top:8px; }
  #craft-stars .cs-actions button { padding:4px; font-size:12px; }
}

.gt3d-chk-body .ca-echo { outline:1px solid var(--ca-accent); }
@media (prefers-reduced-motion:no-preference) {
  .gt3d-chk-body .ca-echo { animation:ca-echo .85s ease-out both; }
}
@keyframes ca-echo { 45% { box-shadow:0 0 10px var(--ca-accent); } to { outline-color:transparent; } }
.gt3d-chk-body [data-sky=target] { flex:none; color:var(--ca-accent); font-size:18px; padding:2px 6px; }
#craft-stars .cs-title>div:first-child { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
#craft-stars button.cs-inline { border:0; max-width:100%; white-space:normal; overflow-wrap:anywhere; background:none; padding:0; min-height:0; font:inherit; letter-spacing:0; color:var(--light); }
@media (max-width:1160px) {
  #craft-stars button[data-cs=preview] { font-size:12px; }
}
#craft-stars .cs-inline:hover { text-decoration:underline; }
#craft-stars .flipped :is(.cs-pins,.cs-caption> :not(.cs-portrait)), #craft-stars .flipped>.cs-actions { display:none; }
#craft-stars .cs-machine { display:flex; align-items:center; justify-content:center; gap:6px; }
#craft-stars .cs-machine button { padding:2px; min-width:36px; font-size:21px; }
#craft-stars .cs-machine span { overflow-wrap:anywhere; }
#craft-stars .cs-face strong { font-size:17px; color:#effaff; }
#craft-stars .cs-lines { max-height:28dvh; overflow:auto; touch-action:pan-y; overscroll-behavior:contain; }
#craft-stars .cs-lines>div:first-child { color:var(--light); }
#craft-stars .cs-face .cs-actions button:last-child { border-color:var(--light); color:var(--light); }
#craft-stars .cs-glow { box-shadow:0 0 13px 4px var(--light),inset 0 0 9px white; }
#craft-stars .cs-return { stroke:#edffff; stroke-width:4; stroke-dasharray:.19 2; stroke-linecap:round; pointer-events:none;
  filter:drop-shadow(0 0 5px #aff); animation:cs-flow .66s ease-out both; --end:-.36; }
#craft-stars .cs-return.reaches { --end:.19; }
@keyframes cs-flow { from { stroke-dashoffset:-1; } 66% {opacity:1} to { stroke-dashoffset:var(--end); opacity:0; } }
@media (prefers-reduced-motion:no-preference) {
  #craft-stars .cs-glow { animation:cs-wake .42s ease-out forwards; }
  #craft-stars .cs-glow:not([aria-pressed=true]) { animation-delay:.48s; animation-fill-mode:both; }
}
@keyframes cs-wake { 0%,100% { box-shadow:none; } 45% { box-shadow:0 0 0 2px #efffff, 0 0 18px 6px var(--light), inset 0 0 8px #fff; } }
@media (max-width:890px), (max-aspect-ratio:6/5) {
  #craft-stars .flipped .cs-caption { min-height:0; }
  #craft-stars .cs-face { text-align:left; }
  #craft-stars .cs-face .cs-machine { margin-left:100px; justify-content:flex-start; }
  #craft-stars .cs-face :is(strong,.cs-lines) { display:block; margin-left:100px; }
  #craft-stars .cs-lines { min-height:64px; max-height:100px; }
  #craft-stars .cs-face .cs-actions { margin-top:8px; }
  #craft-stars .cs-face:has(.cs-machine) .cs-lines { max-height:96px; }
  #craft-stars .cs-machine button { min-height:32px; font-size:17px; }
}
@media (max-height:570px) and (min-aspect-ratio:6/5) {
  #craft-stars .cs-face :is(strong,.cs-lines,.cs-machine) { margin:0; text-align:center; }
  #craft-stars .cs-note { max-height:64dvh; overflow:auto; touch-action:pan-y; }
  #craft-stars .cs-face .cs-machine { justify-content:center; gap:3px; }
  #craft-stars .cs-lines { max-height:27dvh; }
  #craft-stars .cs-machine button { min-width:30px; }
  #craft-stars .cs-face .cs-actions { margin-top:4px; }
}

/* 题名不随世界缩放。仅少数有落款的星使用亮边。 */
#craft-stars [data-star][data-fact=need] { border-color:#dfa879; }
#craft-stars [data-star][data-named]:not(:hover,[aria-pressed=true]) {
  --ink:#a0dfef; border-color:var(--ink); box-shadow:0 0 0 1px var(--ink),0 0 14px var(--ink);
}
#craft-stars [data-star][data-named][data-fact=need] { --ink:#ffb578; }
#craft-stars [data-star][data-named][data-fact=ready] { --ink:#83ffe2; }
#craft-stars .cs-names { position:absolute; left:50%; top:50%; }
#craft-stars.growing .cs-names { visibility:hidden; }
#craft-stars button.cs-name {
  --ink:#a0dfef; position:absolute; transform:translate(-50%,-50%); display:flex; align-items:center;
  gap:7px; height:36px; white-space:nowrap; justify-content:center;
  color:#eefaff; text-shadow:0 0 4px #010916,0 1px 4px #020715;
  font:500 16px "Noto Serif SC",SimSun,serif; letter-spacing:1px;
}
#craft-stars button.cs-name.need { --ink:#ffc39c; color:#fff1d9; }
#craft-stars button.cs-name.ready { --ink:#83ffe2; }
#craft-stars .cs-name span { overflow:hidden; text-overflow:ellipsis; }
#craft-stars .cs-name small { color:var(--ink); font:13px "Microsoft YaHei",system-ui; letter-spacing:0; }
#craft-stars .cs-name::before,#craft-stars .cs-name::after {
  content:""; pointer-events:none; position:absolute; top:5px; left:100%; height:1px;
  width:var(--ray); background:var(--ink); opacity:.7; transform-origin:left; transform:rotate(var(--angle));
}
#craft-stars .cs-name.west::before { left:0; }
#craft-stars .cs-name::after { left:0; width:100%; transform:none; background:linear-gradient(to left,var(--ink),transparent); }
#craft-stars .cs-name.west::after { background:linear-gradient(to right,var(--ink),transparent); }
#craft-stars .cs-name.north::before,#craft-stars .cs-name.north::after { top:31px; }
#craft-stars button.cs-name.stacked { flex-direction:column; gap:0; }
#craft-stars .cs-name.stacked span { max-width:100%; }
#craft-stars .cs-name.stacked::before,#craft-stars .cs-name.stacked::after { top:-1px; }
#craft-stars .cs-name.stacked.north::before,#craft-stars .cs-name.stacked.north::after { top:37px; }
#craft-stars .cs-name:hover { color:white; text-shadow:0 0 8px var(--ink); }
#craft-stars .cs-fact { color:#ffcfac; }
#craft-stars .cs-legend [data-cs] {
  min-height:28px; padding:0; border:0; background:none; pointer-events:auto;
  color:#9af8ee; font-size:12px; letter-spacing:0;
}
#craft-stars .cs-legend [data-cs=materials] { color:#ffc09c; }
#craft-stars .cs-legend [data-cs]:disabled { color:#bbcddd; cursor:default; }
#craft-stars .cs-legend button:enabled:hover { text-decoration:underline; }
@media (max-width:1160px), (max-aspect-ratio:6/5) {
  #craft-stars button.cs-name { font-size:14px; gap:5px; }
  #craft-stars .cs-name small { font-size:12px; }
  #craft-stars .cs-legend:has(button:not([hidden])) { gap:10px; letter-spacing:0; }
}
@media (max-width:890px), (max-aspect-ratio:6/5) {
  #craft-stars .cs-legend:has(button:not([hidden])) { top:120px; }
}
@media (max-width:360px) {
  #craft-stars .cs-legend:has(button:not([hidden])) { gap:6px; }
  #craft-stars .cs-legend span::before { width:16px; }
}
@media (max-height:570px) and (min-aspect-ratio:6/5) {
  #craft-stars .cs-legend:has(button:not([hidden])) { top:auto; gap:1px; }
}
`;
