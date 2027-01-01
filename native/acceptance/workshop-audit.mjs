// For the ordinary route in examples/normal. Caller supplies adjacent endpoints.
// Check water at the boiler and steam at each consumer, not just pipe presence.
import {strict as assert} from 'node:assert';
const machine=(s,type)=>s.devices.find(d=>d.type===type&&d.deployed);
const edge=(s,id)=>s.edges.find(e=>e.id===id);
const volume=(s,id)=>edge(s,id)?.nativeMoved||0;
const stored=(s,key)=>(s.inventory[key]||0)+s.containers.reduce((a,c)=>a+(c.inventory?.[key]||0),0);
const expectedUse={
  '03-workshop-pipes':['smelter',9*12800],
  '03-grinding':['macerator',36*1568],
  '04-brass':['smelter',3*12800],
  '04-cistern-glass':['macerator',3200],
  '04-calcite':['macerator',36*3200],
  '04-gypsum':['macerator',36*3200],
  '04-clay':['macerator',85*544],
  '04-bricks':['macerator',108*320],
  '04-mold-metal':['smelter',12800],
  '04-circuit':['smelter',5*3200],
};
const expectedTransfer={
  '04-calcite':[36,72], '04-gypsum':[36,72], '04-clay':[85,170], '04-bricks':[108,108]
};
export function workshop(name,commands,a,b){
  const boiler=machine(b,'boiler'),old=machine(a,'boiler'),source=machine(b,'collector');
  const increment=id=>volume(b,id)-volume(a,id);
  const water=edge(b,'e64');
  assert.equal(water.from,source.id);
  assert.equal(water.to,boiler.id);
  assert.equal(water.fluid,'water');
  assert.equal(b.edges.filter(e=>e.to===boiler.id&&e.fluid==='water').length,1);
  assert.equal(boiler.dryHot,false);
  // This branch has one water source. Explicitly reject manual fluid operations.
  for(const l of commands){
    assert(!/^(?:pour|cell|discard|refill)\b/.test(l),l);
    assert(!/^(?:put|take|transfer).*\b(?:water|steam)\b/.test(l),l);
    if(l.startsWith('disconnect '))assert(/^disconnect e10[23]$/.test(l),l);
  }
  const consumed=old.buffer.water+increment('e64')-boiler.buffer.water;
  assert(consumed>=0);
  let sent=0;
  const byType={};
  for(const e of b.edges.filter(e=>e.from===boiler.id&&e.fluid==='steam')){
    const d=b.devices.find(d=>d.id===e.to);
    const oldLevel=machine(a,d.type)?.buffer.steam||0;
    const incoming=increment(e.id);
    assert(incoming>=0);
    sent+=incoming;
    byType[d.type]=oldLevel+incoming-d.buffer.steam;
    assert(byType[d.type]>=0);
  }
  const generated=sent+boiler.buffer.steam-old.buffer.steam;
  const creditIn=old.boilerWaterCredit||0, creditOut=boiler.boilerWaterCredit||0;
  assert(creditOut>=0&&creditOut<160);
  assert.equal(generated+creditOut,consumed*160+creditIn,name);
  const used=Object.values(byType).reduce((a,v)=>a+v,0);
  const [consumer,cost]=expectedUse[name]||[null,0];
  let items,reservoirs;
  if(name==='04-insulation'){
    assert.deepEqual(byType,{smelter:2*7680,macerator:10*3200,extractor:20*2400,compressor:0});
  }else if(name==='04-rubber'){
    assert.deepEqual(byType,{smelter:20*6400+10*240,macerator:0,extractor:0,compressor:2400});
    items={in:increment('e118'),out:increment('e119')};
    assert.deepEqual(items,{in:8,out:1});
  }else if(['04-compression','04-firebrick'].includes(name)){
    assert.equal(used,byType.compressor);
    assert.equal(volume(b,'e118'),216);
    if(name==='04-firebrick'){
      assert.equal(volume(b,'e119'),216);
      const net=volume(b,'e86')-machine(b,'compressor').buffer.steam;
      assert.equal(net,216*1280);
      assert.equal(stored(b,'firebrick'),216);
    }
    items={in:increment('e118'),out:increment('e119')};
  }else{
    assert.equal(used,cost,name);
    if(consumer)assert.equal(byType[consumer],cost,name);
  }
  if(name==='04-circuit')assert.equal(stored(b,'circuit'),1);
  if(name==='03-workshop-machines'){
    for(const type of ['compressor','extractor','macerator'])assert(machine(b,type));
  }
  if(name==='03-grinding'){
    assert.equal(stored(b,'stoneDust')-stored(a,'stoneDust'),36);
    assert.equal(machine(b,'macerator').order,null);
  }
  if(expectedTransfer[name]){
    const grinder=machine(b,'macerator');
    const box=b.containers.find(c=>c.label==='warehouse');
    assert(grinder.nativeOrderFeed);
    assert.equal(grinder.order,null);
    assert.deepEqual(['e102','e103'].map(id=>[edge(b,id).from,edge(b,id).to]),[[box.id,grinder.id],[grinder.id,box.id]]);
    items={in:increment('e102'),out:increment('e103')};
    assert.deepEqual([items.in,items.out],expectedTransfer[name],name);
  }
  if(edge(b,'e99')){
    reservoirs={in:0,used:0,end:0};
    for(const id of ['e99','e100','e101']){
      const e=edge(b,id);
      assert.equal(e.from,source.id);
      assert.equal(e.fluid,'water');
      const level=s=>s.containers.find(c=>c.id===e.to)?.fluids.water||0;
      reservoirs.in+=increment(id);
      reservoirs.used+=level(a)+increment(id)-level(b);
      reservoirs.end+=level(b);
    }
    assert.equal(reservoirs.used,name==='04-steel'?36000:name==='04-gypsum'?1000:0);
    if(name==='04-steel'){
      assert.equal(reservoirs.end,48000);
      assert.equal(stored(b,'steel'),16);
      assert.equal(a.stats.clicks,b.stats.clicks);
    }
  }
  return {consumed,generated,sent,byType,items,reservoirs};
}
