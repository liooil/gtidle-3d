// Independent conservative bounds for the S05–06 ordinary scripts.
// Requires every intermediate snapshot from check-ordinary or the real release chain.
import {strict as assert} from 'node:assert';
import {readFileSync,writeFileSync} from 'node:fs';
import {inflateSync} from 'node:zlib';
import {resolve} from 'node:path';

const root=resolve('native/acceptance');
const dir=resolve(process.argv[2]);
const read=p=>readFileSync(p,'utf8');
const load=k=>JSON.parse(read(resolve(dir,k+'.json')));
const scripts=k=>read('native/examples/normal/'+k).split(/\r?\n/).map(l=>l.trim()).filter(l=>l&&!l.startsWith('#'));
const db=JSON.parse(inflateSync(readFileSync('native/data/gtos.z')));
const real=dir===resolve(root,'release');
const proof=real?JSON.parse(read(resolve(root,'release-report.json'))):load('preflight-report');
assert.equal(real?proof.summary.clock:proof.clock,real?'wall':'synthetic');
const names=scripts('route.txt').map(l=>l.split(' ')[0]);
const start=names.indexOf('04-circuit'),end=names.indexOf('06-mv-entry');
assert(start>0&&end>start);
const rows=names.slice(start+1,end+1);
const sum=(xs,fn)=>xs.reduce((v,x)=>v+fn(x),0);
const stock=o=>sum(Object.values(o||{}),n=>n);
const machine=(s,id)=>s.devices.find(m=>m.id===id||m.type===id||m.label===id);
const chest=(s,id)=>s.containers.find(c=>c.id===id||c.label===id);
const boilers=s=>s.devices.filter(m=>m.deployed&&['boiler','steelBoiler'].includes(m.type));
const received=(s,id)=>s.edges.find(e=>e.id===id)?.nativeMoved||0;
const mine=b=>/^(mineStock|mineSpill|sump[A-Z]+)$/.test(b||'');
const percent=(n,d)=>d?Math.floor(n*10000/d)/100:null;
const common=['coal','ironOre','copperOre','tinOre'];
const held=(s,k)=>(s.inventory[k]||0)+sum(s.containers,c=>c.inventory?.[k]||0)
  +sum(s.devices,m=>(m.itemBuffer?.in?.[k]||0)+(m.itemBuffer?.out?.[k]||0));
const manual=Object.fromEntries(common.map(k=>[k,0]));
const initial=load('04-circuit');
let prev=initial,ordered=false,baseline;
const shares={},ore={},water={},heat={},stages={};
let smeltery=0,hand=0;
const count=(map,k,n)=>map[k]=(map[k]||0)+n;
const noOreInGeneralStock=s=>{
  for(const k of common.slice(1)){
    assert(!(s.inventory[k]||s.containers.some(c=>!mine(c.label)&&c.inventory?.[k])));
  }
};
for(const name of rows){
  const s=load(name),record=proof.report.find(r=>r.name===name);
  assert(record,name);
  const lines=scripts(name+'.gtos');
  assert.equal(lines.length,record.lines,name);
  const stage=name.slice(0,2);
  const stats=stages[stage]??={commands:0,elapsed:0,fee:0,clicks:0};
  stats.commands+=lines.length;
  stats.elapsed+=s.environment.elapsed-prev.environment.elapsed;
  stats.fee+=real?record.charged:record.fee;
  stats.clicks+=s.stats.clicks-prev.stats.clicks;
  assert.equal(s.mode,'demo');
  assert(!s.devices.some(d=>d.dryHot));
  if(name==='05-foundry'){
    ordered=true;
    baseline=prev;
    noOreInGeneralStock(prev);
    assert.equal(stock(machine(prev,'furnace').itemBuffer.in),0);
  }
  const rawTargets=new Set(s.containers.filter(c=>mine(c.label)).flatMap(c=>[c.id,c.label]));
  for(const e of s.edges.filter(e=>rawTargets.has(e.to)))assert.equal(machine(s,e.from)?.type,'lvMiner',e.id);
  if(ordered){
    noOreInGeneralStock(s);
    assert(machine(s,'furnace').nativeOrderFeed);
  }
  for(const l of lines){
    const [cmd,b,c,d]=l.split(/\s+/);
    assert(!/^(?:give|clock|wait|time|tp|date|weather|wind|refill|transfer|discard|gather|process|cancel|unload|auto|cell|dismantle|\/)/.test(l),l);
    if(cmd==='collect'&&common.includes(c)){
      assert(!ordered,l);
      manual[c]+=Number(d);
    }
    if(cmd==='stash')assert(['warehouse','stockA','stockB'].includes(b));
    if(['put','take','pour'].includes(cmd)){
      assert(!rawTargets.has(b)&&!rawTargets.has(c),l);
      if(cmd==='pour')assert.equal(c,'assembler');
      assert(!['water','oil','ironOre','copperOre','tinOre'].includes(c),l);
      if(ordered&&cmd==='put')assert(['boiler','assembler','smelter'].includes(b),l);
      if(cmd==='take')assert(!['coal','diamond'].includes(c),l);
    }
    if(cmd==='craft')assert(!db.recipes[b]?.machine,l);
    if(cmd==='casting'){
      if(c==='feed')smeltery+=Number(l.split(/\s+/)[4]);
      else {assert.equal(c,'lava');hand++;}
    }
    if(cmd!=='order'&&cmd!=='smelt')continue;
    if(d==='infinite'){assert.equal(c,'lv_pump_oil');continue;}
    if(cmd==='smelt')assert(!ordered,l);
    const id=cmd==='smelt'?b:c,n=Number(cmd==='smelt'?c:d);
    assert(Number.isSafeInteger(n)&&n>0,l);
    const recipe=db.recipes[id];
    assert(recipe,l);
    for(const key of Object.keys(recipe.input)){
      if(db.items[key]?.transport)continue;
      // Round up by including short orders and uncompleted requests in the denominator.
      count(shares,cmd==='smelt'?'furnace':b,n);
      if(cmd==='order'&&b==='furnace'&&common.slice(1).includes(key)){
        assert(ordered&&recipe.input[key]===1);
        count(ore,key,n);
      }
    }
  }
  for(const m of boilers(s)){
    const src=s.edges.filter(e=>e.to===m.id&&e.fluid==='water');
    if(!src.length){
      assert(!m.buffer.water&&!m.buffer.steam&&!machine(prev,m.id)?.buffer.water,m.id);
      continue;
    }
    assert.equal(src.length,1,m.id);
    const e=src[0];
    assert.equal(machine(s,e.from).type,'collector');
    const before=machine(prev,m.id)?.buffer.water||0;
    const delta=received(s,e.id)-received(prev,e.id);
    const used=before+delta-m.buffer.water;
    assert(used>=0&&delta>=0,e.id);
    count(water,m.label||m.id,used);
    for(const belt of s.edges.filter(e=>e.kind==='item'&&e.to===m.id)){
      assert(mine(chest(s,belt.from)?.label),belt.id);
      const amount=received(s,belt.id)-received(prev,belt.id);
      assert(amount>=0);
      count(heat,m.label||m.id,amount);
    }
  }
  prev=s;
}

const s=prev;
const mines={};
for(const k of common){
  const opening=held(initial,k),produced=(s.history[k]||0)-(initial.history[k]||0);
  const consumed=opening+produced-held(s,k);
  const lower=Math.max(0,consumed-opening-manual[k]);
  mines[k]={opening,produced,hand:manual[k],consumed,lower};
}
const lower=sum(Object.values(mines),r=>r.lower),used=sum(Object.values(mines),r=>r.consumed);
const waterUsed=stock(water);
const waterMin=waterUsed-sum(boilers(initial),d=>d.buffer.water);
const pump=machine(s,'oilwell'),dist=machine(s,'lvDistillery');
assert.equal(pump.type,'pumpLV');
assert.equal(pump.order.recipe,'lv_pump_oil');
const crude=chest(s,'crude');
const edge=(from,to,k)=>s.edges.filter(e=>e.to===to.id&&e.fluid===k).map(e=>{
  assert.equal(e.from,from.id);
  return received(s,e.id);
});
const [delivered]=edge(pump,crude,'oil');
const [sent]=edge(crude,dist,'oil');
assert.equal(delivered,pump.order.done*1000-pump.buffer.oil);
assert.equal(sent,delivered-crude.fluids.oil);
const refined=sent-dist.buffer.oil;
assert.equal(refined,8004);
assert.equal(s.history.oil,pump.buffer.oil+crude.fluids.oil+dist.buffer.oil+refined);

// Only certify full portions from unmixed paths. The furnace is demand-fed;
// the common ores cannot come from a non-mining container during this window.
const f=machine(s,'furnace');
assert(!f.order&&!f.active&&stock(f.itemBuffer.in)===0);
const mineReceipts=sum(s.edges.filter(e=>e.to===f.id&&mine(chest(s,e.from)?.label)),e=>received(s,e.id));
assert(mineReceipts>=stock(ore));
for(const [k,n] of Object.entries(ore)){
  // No other source or collection after commissioning, and no closing ore backlog in the machine.
  const consumed=held(baseline,k)+s.history[k]-baseline.history[k]-held(s,k);
  assert.equal(consumed,n,k);
}
// A single dedicated extractor -> smelter edge supplies only raw rubber.
// Subtract all unburned input and a full active batch to avoid counting buffers.
const rubber=s.edges.find(e=>e.id==='e305');
assert.equal(machine(s,rubber.from).type,'extractor');
assert.equal(machine(s,rubber.to).type,'smelter');
assert.equal(db.recipes.rubber.input.rawRubber,3);
const stockAfter=machine(s,'smelter').itemBuffer.in.rawRubber||0;
const rubberShares=Math.floor(Math.max(0,received(s,rubber.id)-stockAfter)/3);
assert.equal(rubberShares,246);
assert(!machine(s,'smelter').active);
assert(s.history.rubber-(initial.history.rubber||0)>=rubberShares);

// All visible fuel in the boiler and one started piece per boiler are excluded.
// Even deleted edges only contribute the amounts observed before their removal.
const fired=sum(boilers(s),m=>Math.max(0,(heat[m.label||m.id]||0)-stock(m.itemBuffer.in)-1));
// Treat *all* fuel stock ever acquired as if consumed, including fuel subsequently
// crafted into something else. This only inflates the denominator.
const fuelKeys=['coal','charcoal','coke','log','plank','stick','diamond','diamondBlock'];
const fuelUpper=sum(fuelKeys,k=>held(initial,k)+(s.history[k]||0)-(initial.history[k]||0));
const denominator=stock(shares)+fuelUpper+smeltery+hand;
const certified=fired+stock(ore)+rubberShares;
const report={clock:real?'wall':'synthetic',releaseEvidence:real,through:rows.at(-1),stages,
  common:{mines,lower,used,minimumPercent:percent(lower,used)},
  water:{byBoiler:water,waterUsed,minimumAutomatic:waterMin,minimumPercent:percent(waterMin,waterUsed)},
  oil:{delivered,sent,refined,automaticPercent:100},
  solids:{requestedByMachine:shares,smeltery,manualLavaFills:hand,fuelUpper,denominatorUpper:denominator,
    fuelIncoming:heat,fired,metallurgy:ore,mineReceipts,chemistry:{rawRubber:received(s,rubber.id),rubberShares},
    certified,minimumPercent:percent(certified,denominator)}};
assert(report.common.minimumPercent>=30);
assert(report.water.minimumPercent>=90);
assert(report.solids.minimumPercent>=25);
console.log(report.stages,report.common.minimumPercent,report.water.minimumPercent,report.solids.minimumPercent);
if(process.argv[3])writeFileSync(process.argv[3],JSON.stringify(report,null,2)+'\n',{flag:'wx'});
