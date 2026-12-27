const ncColors={'AE':'#52e2e9','OC':'#8fd588','红石':'#ff685e','航天':'#9bbdff','结构':'#ffc578','加工':'#83c9fc','储存':'#9ce6b9','动力':'#cc9eff'};
function ncPlan(id) {
  const {rows,label}=ncPlans[id];
  return {...blueprint(rows,rows.map((_,i)=>'第 '+(rows.length-i)+' 层'),label+' · GTNH 展示模型，非施工图'),schematic:true};
}
function ncRegister(bridge){
  Object.assign(parts,{1:'电梯基座',2:'缆索',3:'缆灯',4:'支撑',5:'电机',6:'内部骨架',7:'驱动',8:'外框'});
  for(const [id,e] of Object.entries(ncSpecs)){
    const key='nc_'+id, item=bridge.ITEMS[id];
    // workStroke uses milliseconds. Stagger the status light by item
    // so the collected portraits do not flash in unison.
    const phase=[...id].reduce((n,c)=>(n*31+c.charCodeAt(0))%2048,0);
    cycles[id]=[1500,548,phase];
    const tier=Math.max(1,['ULV','LV','MV','HV','EV','IV','LuV','ZPM','UV','UHV'].indexOf(e.v)+1);
    GTIDLE_SPECS[id]=S(item.name,key,tier,e.style?'multiblock':item.container?'container':'machine',
      e.w,e.d,e.h,e.style?{multiblock:true,modelKey:key}:{});
    if(e.style)registry.set(key,ncPlan(id));
  }
}
async function ncAtlas(manager){
  const a=manager.atlas,bridge=manager.bridge;
  // Reserve the bottom half for 423 × four tiles plus unrecognised devices.
  const old=a.canvas, canvas=document.createElement('canvas');
  canvas.width=canvas.height=1024;
  a.canvas=canvas;a.ctx=canvas.getContext('2d',{willReadFrequently:true});
  a.ctx.imageSmoothingEnabled=false;a.ctx.drawImage(old,0,0);
  for(const [k,uv] of a.uv)a.uv.set(k,uv.map(n=>n*old.width/1024));
  a.size=1024;a.cols=64;a.slot=2048;
  const source=await loadHostImg(ncFaces);
  if(!source||source.width!==1024||source.height!==432)throw Error('GTNH 分面图集缺失');
  manager.ncMissing=[];
  manager.ncSource='GTNH 2.9.3';
  for(let i=1;i<=8;i++)a.putTile('mb:nc_spaceElevator:'+i,(ctx,t)=>ctx.drawImage(source,(27+i)*16,416,16,16,0,0,t,t));
  let slot=0;
  for(const [id,e] of Object.entries(ncSpecs)){
    const prefix='m:nc_'+id+':';
    for(const face of ['top','side','front','front:active']){
      const u=slot%64,v=Math.floor(slot++/64);
      a.putTile(prefix+face,(ctx,t)=>ctx.drawImage(source,u*16,v*16,16,16,0,0,t,t));
    }
    if(e.style){
      a.alias('mb:nc_'+id+':body',prefix+'side');a.alias('mb:nc_'+id+':ctrl',prefix+'front');
      a.alias('mb:nc_'+id+':ctrl:active',prefix+'front:active');
    }
  }
}
