// Harbor master plan in normalized coordinates. The renderer still owns
// each model, its projection, animation and silhouette.
function ncStage(a,states){
 const ctx=a.stage.getContext('2d'),w=a.stage.width,h=a.stage.height;
 const portrait=h>w, unit=Math.min(w,h)/125;
 const labels=[],slots=[],ordered=[],docks=[];
 const name=i=>a.bridge.ITEMS[states[i].id]?.name||a.rows[i].name;
 const byID=new Map(a.rows.map((r,i)=>[r.id,i]));
 const big=[],small=[];
 a.rows.forEach((r,i)=>(r.group==='多方块'||ncPlans[r.id]?big:small).push(i));
 const zone=portrait?[.01,.099,.98,.424]:[.226,.126,.548,.63];
 const [ix,iy,iw,ih]=zone;
 function place(i,x,y,dx,dy,area,island=false){
   const left=Math.round((x-dx/2)*w)+1,right=Math.round((x+dx/2)*w)-1;
   const top=Math.round((y-dy/2)*h)+1,bottom=Math.round((y+dy/2)*h)-1;
   const width=right-left,fs=Math.max(7,Math.min(14,Math.floor(Math.min(width*.188,(bottom-top)*.205))));
   const height=bottom-top-fs-3;
   labels[i]={x:left,y:top+height+1,width,height:fs+2,fs,area};
   const slot={x:left,y:top,width,height,rise:0,area,island};
   slots[i]=slot;ordered.push(slot);
 }
 // Two shoulders around the space elevator, then a crescent of process
 // towers and a wide water-treatment basin facing the harbor mouth.
 const crown=['spaceElevator','oreDrillingPlant1','distillationTower','rocket2','oilDrillingPlant1','researchStation','neutronActivator',
 'rcTank_aluminium_9x7','industrialArcFurnace','fusionComputer1','quantumComputer','industrialCompressor','largeElectricCompressor','assemblyLine','chemicalPlant'];
 const basin=['purificationClarifier','purificationOzonator','purificationPlant','purificationFlocculator','purificationPhAdjustment','purificationPlasmaHeater','launchStation'];
 const order=[...crown.map(k=>byID.get(k)),...big.filter(i=>![...crown,...basin].includes(a.rows[i].id)),...basin.map(k=>byID.get(k))];
 if(big.length!==60||small.length!==124||new Set(order).size!==60)throw Error('夜港构图与名册不匹配');
 place(order.shift(),.5,iy+ih*.156,iw*.182,ih*.308,'lighthouse',true);
 for(const [r,n] of [6,8,9,10,10,9,7].entries()){
   const span=[.872,1,.941,1,.972,.90,.75][r];
   const step=r<2?(span-.19)/n:span/n;
   for(let c=0;c<n;c++){
     const u=(c-(n-1)*.5)*step+(r<2?(c<n/2?-.095:.095):0);
     const v=(r<2?.078+r*.156:.382+(r-2)*.135)+(r>=2?.084:.054)*u*u;
     place(order.shift(),.5+iw*u,iy+ih*v,iw*step*.985,ih*(r<2?.144:.124),r===6?'basin':'island',true);
   }
 }
 // 12 named piers. Fold the two banks into three columns on narrow screens.
 const batches=[
  ['motors',0,9],['processing',9,18],['power',18,27],['fluids',27,35],
  ['network',76,87],['redstone',87,95],['wireless',54,64],['energy',95,106],
  ['workshop',35,45],['storage',45,54],['crates',64,76],['advanced',106,124]
 ];
 const centers=[];
 for(const [j,[area,start,end]] of batches.entries()){
   const n=end-start,last=j===11,foot=j>=8;
   const cx=portrait?(.166+(j%3)*.334):foot?[.103,.305,.507,.805][j-8]:j<4?.113:.887;
   const cy=portrait?.588+Math.floor(j/3)*.116:foot?.883:.201+(j%4)*.159;
   const pw=portrait?.316:foot?(last?.366:.19):.207,ph=portrait?.108:foot?.206:.144;
   const cols=last?6:Math.ceil(n/3),lines=Math.ceil(n/cols);
   const sign=j%2?-1:1;
   const dx=pw/(cols+.28),dy=ph/(lines+.31);
   centers.push([cx,cy]);docks.push([n]);
   for(let k=0;k<n;k++){
     const row=Math.floor(k/cols),col=k%cols,rowSize=Math.min(cols,n-row*cols);
     const u=col-(rowSize-1)/2,v=row-(lines-1)/2;
     place(small[start+k],cx+dx*(u+.135*v*sign),cy+dy*(v-sign*.26*u/cols),dx*.961,dy*.917,area);
   }
 }
 // Feed the original skyline, convex pier hulls, bridges and reflections
 // in painting order, never changing the collection's semantic row order.
 paintStage(ctx,a.skyline,{sky:h*(portrait?.081:.104),firstSingle:60,slots:ordered,
   core:ordered.map(s=>s.island),skew:ordered.map((_,i)=>Math.sin(i*.8)*.42),pixelsPerUnit:unit,docks});
 ctx.textAlign='center';ctx.textBaseline='middle';
 for(const [i,t] of labels.entries()){
   const lit=states[i].lit, ink=ncColors[ncSpecs[states[i].id]?.category]||(slots[i].island?'#ffd899':'#a4daff');
   ctx.fillStyle=lit?'#061826ed':'#091e32cf';
   ctx.fillRect(t.x+1,t.y,t.width-2,t.height);
   if(lit){ctx.fillStyle=ink;ctx.fillRect(t.x+1,t.y,1,t.height)}
   ctx.font='600 '+t.fs+'px "Microsoft YaHei",sans-serif';
   ctx.fillStyle=lit?ink:'#c6d9e5';
   const text=name(i).replace(/^净水单元 · /,'净水·').replace(/ · /g,' ');
   ctx.fillText(text,t.x+t.width/2,t.y+t.height*.52,t.width-4);
 }
 return {slots,labels,centers,portrait,firstSingle:60};
}
