// Shared read-only view. Resolve host globals lazily, after classic game scripts.
let ncRows;
const ncNorm=s=>String(s).toLowerCase().replace(/\s+/g,'');
function ncCatalog(){
 if(ncRows)return ncRows;
 const rows=new Map();
 for(const [id,i] of Object.entries(ITEMS)){
   if(!(i.device||i.container||i.machineType||i.connector||/^(me[A-Z]|oc[A-Z]|rs[A-Z]|rocket|laser|projectRed)/.test(id)||/红石|存储元件|电梯|激光/.test(i.name)))continue;
   const tag=i.meRole?'AE '+i.meRole:i.ocRole?'OC '+i.ocRole:i.rsRole?'红石 '+i.rsRole:i.machineType||'';
   const line=[i.name,id,tag,i.voltage,i.device?'设备':i.container?'容器':'',i.connector?'连接器':''].filter(Boolean).join(' · ');
   rows.set(id,{id,name:i.name,tag,line,recipes:[]});
 }
 for(const s of STRUCTURES){
   const r=rows.get(s.out);
   if(r)r.line+=' · 结构 '+s.id+' '+(s.layout||s.note||'').slice(0,130);
 }
 for(const recipe of RECIPES)rows.get(recipe.out)?.recipes.push(recipe.id);
 ncRows=[...rows.values()];
 for(const [index,r] of ncRows.entries()){
   r.index=index;
   if(r.recipes.length)r.line+=' · 配方 '+r.recipes.slice(0,6).join(' / ')+(r.recipes.length>6?' …':'');
 }
 return ncRows;
}
function ncMatches(query){
 const q=ncNorm(query);
 if(q==='oc'||q==='ae')return ncCatalog().filter(r=>ncNorm(r.tag).startsWith(q));
 const score=r=>[r.name,r.id].some(v=>ncNorm(v)===q)?0:ncNorm(r.tag).startsWith(q)?1:ncNorm(r.name).includes(q)?2:3;
 return ncCatalog().filter(r=>[r.name,r.id,r.tag].some(v=>ncNorm(v).includes(q))).sort((a,b)=>score(a)-score(b));
}
function ncInspect(game,cmd,q){
 const s=game.state, devices=[...s.devices,...s.containers];
 const target=devices.find(d=>d.id===q);
 const results=ncMatches(target?.type||q);
 const lines=results.slice(0,cmd==='machines'?24:6).map(r=>{
   const deployed=devices.filter(d=>d.type===r.id&&(!target||target===d));
   return r.line+(cmd==='device'?'\n  实例 '+deployed.length+' '+deployed.slice(0,12).map(d=>[d.id,d.deployed?d.dim:d.storage||'未部署',d.deployed&&d.status!=='待部署'?d.status:''].filter(Boolean).join('/')).join(' '):'');
 });
 return '新巨像 · 匹配 '+results.length+'，显示 '+lines.length+' 项\n'+lines.join('\n');
}
