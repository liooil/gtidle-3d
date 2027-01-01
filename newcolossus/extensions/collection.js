function ncHeader(a){
 const score=document.createElement('output');
 score.className='ma-owned';
 score.setAttribute('aria-label','已拥有 / 总数');
 score.style.cssText='position:absolute;top:1.2%;right:1.6%;background:#071827e6;padding:5px 18px;border:1px solid #669bbb;border-radius:20px;color:#e1fbff;font:600 15px/1.2 system-ui;pointer-events:none';
 a.root.append(score);
 a.ncCount=score;
 a.canvas.addEventListener('pointermove',e=>{
   if(!a.layout)return;
   const b=a.canvas.getBoundingClientRect();
   const x=(e.clientX-b.left)*a.canvas.width/b.width,y=(e.clientY-b.top)*a.canvas.height/b.height;
   const i=a.layout.slots.findIndex(s=>x>=s.x&&y>=s.y&&x<s.x+s.width&&y<s.y+s.height);
   const row=a.rows[i];
   a.canvas.title=row?(a.views[i]?.lit?'已收集 · ':'未收集 · ')+row.members.map(id=>a.bridge.ITEMS[id]?.name||id).join(' / '):'';
 });
}
