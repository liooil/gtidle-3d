export const STAR_CSS = `
.gt3d-atlas .ca-pages [data-starmap] {
  background: linear-gradient(115deg,#103949,#272449); color:#aafff1; border-color:#538a98;
  font-weight:700; white-space:nowrap; flex:none;
}
#craft-stars {
  --light:#9ddfff; --ink:#e4efff; --less:#ffa160; --trace:#53efff; --pad:3.3vw; --disc:min(95vh,62vw);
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
#craft-stars .cs-stage {
  position:absolute; left:50%; top:49%; width:var(--disc); height:var(--disc);
  transform:translate(-50%,-50%); cursor:grab;
}
#craft-stars .cs-stage:active { cursor:grabbing; }
#craft-stars .cs-world { width:1100px; height:1100px; position:absolute; left:50%; top:50%; }
#craft-stars .cs-sky { width:100%; height:100%; overflow:visible; }
#craft-stars .cs-dust { opacity:.6; stroke:#97afd5; }
#craft-stars .cs-rays [data-ray] { stroke:#96b4de; opacity:.76; }
#craft-stars .cs-rays:has(.lit) [data-ray]:not(.lit) { opacity:.56; }
#craft-stars .cs-rays [data-ray].lit {
  stroke:var(--trace); opacity:1; stroke-width:2.35px;
  vector-effect:non-scaling-stroke; filter:drop-shadow(0 0 1.8px #45d8ff9c);
}
#craft-stars [data-star], #craft-stars .cs-portrait {
  display:grid; place-items:center; border-radius:50%; position:relative;
  border:1.4px solid #84a0c6;
  background:radial-gradient(ellipse at 42% 24%,#203558,#07132a 70%,#2c476b);
  box-shadow:0 0 0 1px #061027,0 0 7px #789cce38;
}
#craft-stars [data-star] {
  position:absolute; transform:translate(-50%,-50%); padding:0;
}
#craft-stars [data-star] :is(img,svg), #craft-stars .cs-portrait :is(img,svg) { width:73%; height:73%; }
#craft-stars [data-star="0"], #craft-stars .cs-portrait {
  background:radial-gradient(#284064,#0b1932 68%,#91aaca 97%);
  box-shadow:0 0 16px #8dbbf38a,inset 0 0 10px #accffb; border-color:#bad7f5;
}
#craft-stars [data-star="0"]::before, #craft-stars .cs-portrait::before,
#craft-stars [data-star="0"]::after, #craft-stars .cs-portrait::after {
  content:""; position:absolute; inset:-10%; border:2px solid #c5deff; border-inline-color:transparent;
  border-radius:50%; transform:rotate(32deg); pointer-events:none;
}
#craft-stars [data-star="0"]::after, #craft-stars .cs-portrait::after {
  inset:-16%; border-width:1px; transform:rotate(-63deg); opacity:.7;
}
#craft-stars [data-star].along:not([aria-pressed=true]) {
  border-color:var(--trace); box-shadow:0 0 0 1px var(--trace);
}
#craft-stars [data-star][aria-pressed=true] {
  z-index:1; border-color:white;
  box-shadow:0 0 0 1.5px #071226,0 0 0 3px white,0 0 9px #b9e6ff77;
}
#craft-stars.preview .cs-note > :is(.cs-actions,.cs-pins) { visibility:hidden; }
#craft-stars.preview .cs-portrait { border-color:var(--trace); }
@media (max-width:890px) {
  #craft-stars .cs-rays [data-ray]:not(.lit) { vector-effect:non-scaling-stroke; stroke-width:.84px; }
  #craft-stars .cs-rays [data-ray].lit { stroke-width:1.85px; filter:none; }
  #craft-stars [data-star][aria-pressed=true] { box-shadow:0 0 0 1px #071226,0 0 0 2px white; }
}
#craft-stars [data-star="0"]:focus-visible { outline:none; }
#craft-stars [data-star="0"] :is(img,svg), #craft-stars .cs-portrait :is(img,svg) { filter:brightness(1.25) drop-shadow(0 2px 5px #000b); }
/* 上缘的金色星冠与下缘的双弧。星注沿用星体上的同一对刻纹。 */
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
  width:min(82%,45px); aspect-ratio:48/30; bottom:89%; background:var(--mark) center/contain no-repeat;
}
#craft-stars [data-favorite-recipe]::after {
  width:min(99%,62px); aspect-ratio:54/26; top:83%; background:var(--mark) center/contain no-repeat;
}
#craft-stars .cs-pins { display:flex; align-items:center; justify-content:center; gap:16px; }
#craft-stars .cs-pins button { display:flex; align-items:center; gap:5px; white-space:nowrap; }
#craft-stars .cs-pins button::before {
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
#craft-stars .cs-title, #craft-stars .cs-trail, #craft-stars .cs-exit, #craft-stars [data-cs=reset],
#craft-stars .cs-note {
  position:absolute; text-shadow:0 2px 6px #020920;
}
#craft-stars .cs-title { left:var(--pad); top:5%; pointer-events:none; max-width:37%; }
#craft-stars .cs-trail, #craft-stars .cs-exit, #craft-stars .cs-actions {
  display:flex; align-items:center; gap:10px;
}
#craft-stars .cs-trail { top:17%; left:var(--pad); }
#craft-stars .cs-exit { right:var(--pad); top:5%; }
#craft-stars [data-cs] {
  border:1px solid #89d9ed63; background:#0c2038aa; border-radius:20px; padding:7px 15px;
  font-size:13px; letter-spacing:1px; white-space:nowrap; min-height:38px;
}
#craft-stars [data-cs=reset], #craft-stars [data-cs=close] { padding:9px; width:40px; height:40px; font:20px/20px system-ui; }
#craft-stars [data-cs=root], #craft-stars [data-cs=root][hidden]+button { color:var(--light); border-color:var(--light); }
#craft-stars [data-cs]:is(:hover,:focus-visible) { background:#194560; border-color:#b2ffff; color:white; }
#craft-stars .cs-note {
  right:1.3%; top:49%; width:19%; transform:translateY(-50%); text-align:center;
  line-height:1.9; color:#b7cde2; overflow-wrap:anywhere; font-size:13px;
}
#craft-stars .cs-portrait { width:clamp(84px,8vw,130px); aspect-ratio:1; margin:25px auto 38px; }
#craft-stars .cs-caption strong { display:block; font-size:clamp(18px,1.6vw,26px); line-height:1.4; margin:9px 0; color:#f2fdff; }
#craft-stars .cs-stop { color:#efc68b; }
#craft-stars .cs-actions { justify-content:center; margin-top:18px; flex-wrap:wrap; }
#craft-stars .cs-actions button { padding-inline:11px; }
#craft-stars [data-cs=reset] { right:var(--pad); bottom:5%; }
#craft-stars .gtidle-craft-tip { color:#eaffff; background:#071627ed; border-color:#80d2e483; text-wrap:balance; }
@media (prefers-reduced-motion:no-preference) {
  #craft-stars.growing [data-star] { animation:cs-bloom .42s var(--delay) backwards; }
  #craft-stars.growing .cs-orbits { animation:cs-orbit 1.55s ease-out backwards; transform-origin:center; }
  #craft-stars.growing .cs-rays path { stroke-dasharray:1; animation:cs-beam .52s var(--delay) ease-out backwards; }
  #craft-stars.growing :is(.cs-note) { animation:cs-arrive .85s .65s backwards; }
  #craft-stars.growing .cs-dust { animation:cs-arrive .52s 1.62s backwards; }
  #craft-stars.priming .cs-sky, #craft-stars.priming [data-star]:not([data-star="0"]) { display:none; }
  #craft-stars.priming :is([data-star],.cs-note) { animation:none; opacity:0; }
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
}
@media (max-width:890px), (max-aspect-ratio:6/5) {
  #craft-stars { --disc:min(99vw,max(160px,100dvh - 430px)); --pad:5vw; }
  #craft-stars .cs-pins { gap:20px; margin-top:3px; }
  #craft-stars .cs-pins button { gap:5px; min-width:96px; }
  #craft-stars .cs-stage { top:calc(50% - 138px); }
  #craft-stars .cs-title { top:20px; max-width:calc(90% - 52px); }
  #craft-stars .cs-exit { top:22px; }
  #craft-stars [data-cs=skip] { position:absolute; top:46px; right:0; }
  #craft-stars .cs-trail { top:16px; left:36%; gap:3px; }
  #craft-stars [data-cs=reset] { bottom:14px; right:3%; }
  #craft-stars .cs-note {
    width:min(92%,450px); right:50%; transform:translateX(50%); top:auto; bottom:65px;
    background:linear-gradient(90deg,transparent,#02091999,transparent); font-size:12px; line-height:1.6;
  }
  #craft-stars .cs-caption { text-align:left; padding-left:85px; min-height:82px; }
  #craft-stars .cs-portrait { position:absolute; left:6px; top:14px; margin:0; width:64px; }
  #craft-stars .cs-caption strong { margin:3px 0; }
  #craft-stars .cs-actions { gap:15px; margin-top:6px; }
  #craft-stars .cs-actions button { padding:8px 17px; font-size:14px; }
}
@media (max-height:570px) and (min-aspect-ratio:6/5) {
  #craft-stars { --disc:min(88vh,49vw); --pad:2vw; }
  #craft-stars .cs-stage { top:50%; }
  #craft-stars .cs-title { top:4%; max-width:38%; }
  #craft-stars .cs-trail { top:20%; left:var(--pad); display:grid; }
  #craft-stars .cs-pins { flex-wrap:wrap; gap:0; margin-top:3px; }
  #craft-stars .cs-exit { top:3%; }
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
#craft-stars button.cs-inline { border:0; max-width:100%; white-space:normal; overflow-wrap:anywhere; background:none; padding:0; min-height:0; font:inherit; letter-spacing:0; color:var(--light); }
@media (max-width:1160px) {
  #craft-stars button[data-cs=preview] { font-size:12px; }
}
#craft-stars .cs-paths { max-height:min(24vh,185px); overflow:auto; overscroll-behavior:contain; }
#craft-stars .cs-paths button.cs-inline { display:block; width:100%; text-align:left; border-radius:3px; padding:6px; line-height:1.45; }
#craft-stars .cs-paths button[aria-pressed=true] { color:#53efff; box-shadow:inset 2px 0 currentColor; }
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
  #craft-stars .cs-note { max-height:70dvh; overflow:auto; touch-action:pan-y; }
  #craft-stars .cs-face .cs-machine { justify-content:center; gap:3px; }
  #craft-stars .cs-lines { max-height:27dvh; }
  #craft-stars .cs-machine button { min-width:30px; }
  #craft-stars .cs-face .cs-actions { margin-top:4px; }
}

#craft-stars .cs-title { font:20px/1.6 SimSun,serif; letter-spacing:5px; }
#craft-stars .cs-nav { position:absolute; bottom:5%; left:var(--pad); display:flex; gap:4px; }
#craft-stars.panned :is(.cs-title,.cs-note) {
  background:#041020eb; border-radius:14px; box-shadow:0 0 12px 5px #041020eb;
}
#craft-stars.panned [data-cs]:not(.cs-inline) { background-color:#08182e; }
#craft-stars .cs-ratio {
  position:absolute; left:60%; top:70%; z-index:2; width:max-content;
  font:500 1em/1 Arial,sans-serif; font-variant-numeric:tabular-nums;
  white-space:nowrap; color:var(--ink);
  transform-origin:0 0; transform:scaleX(var(--stretch,1));
  text-shadow:0 1px 2px #000; background:#030b1bef;
  border-radius:.18em; box-shadow:0 0 2px 1px #030b1bcc;
}
#craft-stars .cs-ratio b, #craft-stars .cs-reading b { color:var(--less); font-weight:700; pointer-events:none; }
#craft-stars .cs-world [data-star] :is(img,svg) { width:68%; height:68%; }
#craft-stars.dense .cs-sky :is(path,circle) { vector-effect:non-scaling-stroke; }
#craft-stars .cs-note { max-height:76dvh; overflow:auto; touch-action:pan-y; scrollbar-width:thin; }
#craft-stars .cs-portrait { width:74px; margin:22px auto; }
#craft-stars .cs-reading { color:var(--ink); font:500 16px/1.3 "Segoe UI",sans-serif; }
#craft-stars .cs-direct { color:#effaff; }
#craft-stars button.cs-inline { min-height:30px; padding-inline:4px; }
#craft-stars .cs-items { display:flex; flex-wrap:wrap; justify-content:center; align-items:center; gap:6px; color:white; }
#craft-stars .cs-items span { display:flex; align-items:center; gap:3px; }
#craft-stars .cs-items span :is(img,svg) { width:21px; height:21px; }
@media (max-width:890px), (max-aspect-ratio:6/5) {
  #craft-stars .cs-title { letter-spacing:2px; font-size:17px; }
  #craft-stars .cs-nav { bottom:14px; left:3%; gap:1px; }
  #craft-stars .cs-nav button, #craft-stars .cs-trail button { padding:4px 8px; }
  #craft-stars .cs-nav button { min-width:30px; font-size:17px; }
  #craft-stars .cs-note { max-height:280px; }
  #craft-stars .cs-portrait { margin:0; width:58px; }
  #craft-stars .cs-items { justify-content:flex-start; }
}
@media (max-height:570px) and (min-aspect-ratio:6/5) {
  #craft-stars .cs-portrait { display:none; }
  #craft-stars .cs-note { max-height:76dvh; width:26%; }
  #craft-stars [data-cs=reset] { bottom:2%; right:auto; left:2%; }
  #craft-stars .cs-nav { bottom:16%; }

  #craft-stars .cs-note button.cs-inline { min-height:24px; }
  #craft-stars .cs-pins button { min-width:75px; }
  #craft-stars .cs-items { justify-content:center; }
}
#craft-stars .cs-lock, #craft-stars .ca-context, #craft-stars .ca-result { color:var(--light); }
#craft-stars .flipped:has(.ca-operation) .cs-caption { display:none; }
#craft-stars .cs-note:has(.ca-operation) { overflow:auto; width:clamp(265px,26vw,380px); padding:12px; background:#061327ef; border:1px solid #9aeaff42; border-radius:14px; }
#craft-stars .ca-operation { font-size:13px; line-height:1.55; text-align:center; margin-top:8px; }
#craft-stars .ca-operation :is(button,input) { min-height:30px; padding:3px 7px; border:1px solid #a7e6ff55; border-radius:7px; color:#d5f3ff; background:#132d45; font:inherit; }
#craft-stars .ca-operation button:is([aria-pressed=true],.ca-primary) { color:#092331; background:var(--light); }
#craft-stars .ca-operation button:disabled { opacity:.55; }
#craft-stars .ca-operation .ca-row { display:flex; justify-content:center; gap:4px; flex-wrap:wrap; margin:auto; }
#craft-stars .ca-controls input { width:56px; }
#craft-stars .ca-flow > div { display:flex; flex-wrap:wrap; justify-content:center; gap:4px; }
#craft-stars .ca-flow { display:flex; flex-wrap:wrap; justify-content:center; }
#craft-stars .ca-operation .ca-slot { display:flex; align-items:center; gap:4px; font-size:12px; padding:3px 5px; border:1px solid #a7e6ff40; border-radius:6px; }
#craft-stars .ca-operation img { width:20px; height:20px; }
#craft-stars .ca-operation :is(strong,.cs-machine), #craft-stars .flipped:has(.ca-operation) .cs-face strong { margin:0; text-align:center; }
#craft-stars .ca-operation .ca-slot b { font-size:13px; }
#craft-stars .cs-outcome { color:var(--light); }
@media(max-width:700px) and (orientation:portrait) {
  #craft-stars .cs-note:has(.ca-operation) { width:94%; max-height:53dvh; left:3%; right:auto; transform:none; top:auto; bottom:55px; text-align:center; }
}
@media (max-height:570px) and (orientation:landscape) {
  #craft-stars .cs-note:has(.ca-operation) { width:min(64vw,480px); top:auto; bottom:2%; transform:none; max-height:83dvh; padding:6px; }
  #craft-stars .ca-operation { gap:3px; margin:0; font-size:12px; }
  #craft-stars .ca-operation .ca-row { gap:3px; }
  #craft-stars .ca-operation .ca-device { grid-template-columns:1fr 1fr; align-items:center; gap:0; }
  #craft-stars .ca-device .ca-actions { grid-column:1/-1; }
  #craft-stars .ca-operation .ca-slot { padding:1px 4px; }
  #craft-stars .ca-operation :is(button,input) { padding:2px 4px; min-height:25px; }
  #craft-stars .flipped:has(.ca-operation) .cs-actions { margin-top:0; }
  #craft-stars .flipped:has(.ca-operation) .cs-actions button { padding:2px 7px; height:27px; min-height:27px; }
}
`;
