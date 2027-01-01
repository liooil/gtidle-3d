// Offline audit of ordinary S07–08 and optional later checkpoints. Needs all the snapshots, including 06-mv-entry.
import {strict as assert} from 'node:assert';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {inflateSync} from 'node:zlib';
import {execFileSync} from 'node:child_process';

const dir=resolve(process.argv[2]),real=dir===resolve('native/acceptance/release');
const read=p=>readFileSync(p,'utf8');
const snapshot=name=>JSON.parse(read(resolve(dir,name+'.json')));
const scripts=name=>read('native/examples/normal/'+name).split(/\r?\n/).map(l=>l.trim()).filter(l=>l&&!l.startsWith('#'));
const db=JSON.parse(inflateSync(readFileSync('native/data/gtos.z')));
const proof=real?JSON.parse(read('native/acceptance/release-report.json')):snapshot('preflight-report');
assert.equal(real?proof.summary.clock:proof.clock,real?'wall':'synthetic');
const route=scripts('route.txt').map(l=>l.split(' ')[0]);
const sum=(xs,f=x=>x)=>xs.reduce((n,x)=>n+f(x),0);
const add=(obj,k,n)=>obj[k]=(obj[k]||0)+n;
const nitems=obj=>sum(Object.values(obj||{}));
const ratio=(lower,total)=>({lower,total,minimumPercent:total?Math.floor(10000*lower/total)/100:null});
const mine=b=>/^(mineStock|mineSpill|sump[A-Z]+)$/.test(b?.label||'');
const drill=m=>['lvMiner','mvMiner'].includes(m.type);
const devices=(s,id)=>s.devices.find(m=>[m.id,m.label,m.type].includes(id));
const held=(s,k)=>(s.inventory[k]||0)+sum(s.containers,c=>c.inventory?.[k]||0)+sum(s.devices,
  d=>(d.itemBuffer?.in?.[k]||0)+(d.itemBuffer?.out?.[k]||0));
const mined=(s,k)=>sum(s.containers.filter(mine),c=>c.inventory?.[k]||0)
  +sum(s.devices.filter(drill),d=>d.itemBuffer.out[k]||0);
const fuelKeys=['coal','charcoal','coke','log','plank','stick','diamond','diamondBlock'];
const ores=['coal','ironOre','copperOre','tinOre'];
const boilers=s=>s.devices.filter(d=>['boiler','steelBoiler'].includes(d.type));
const oil=s=>sum(s.devices,m=>m.buffer?.oil||0)+sum(s.containers,c=>c.fluids?.oil||0);
const moved=(s,id)=>s.edges.find(e=>e.id===id)?.nativeMoved||0;
// Validate the previous window on the very same set of snapshots. Only the
// initial small boiler can contain water predating automation. No oil predates
// the pump. Carry the *entire* initial uncertainty even across repeated fills.
execFileSync(process.execPath,['native/acceptance/audit-ordinary.mjs',dir]);
const old=snapshot('04-circuit');
assert.equal(oil(old),0);
const carryWater=sum(boilers(old),d=>d.buffer.water);
for(const name of route.slice(route.indexOf('04-circuit')+1,route.indexOf('06-mv-entry')+1)){
  for(const line of scripts(name+'.gtos')){
    assert(!/^collect\s+\S+\s+(water|oil)\b/.test(line),line);
    if(/^pour /.test(line))assert(!/\b(water|oil)\b/.test(line),line);
  }
}
const stages={};
function measure(start,end){
  const i=route.indexOf(start),j=route.indexOf(end);
  assert(i>0&&j>i);
  const a=snapshot(start);
  const late=i>=route.indexOf('08-advanced');
  const renamed={lvChemicalReactor:'purifier',lvFluidSolidifier:'castShop',lvDistillery:'fuelGas'};
  const canonical=t=>late?(renamed[t]||t):t;
  let incidentalCoal=0,prev=a,commands=0,fees=0,water=0,smeltery=0;
  const manual=new Set(),inputs={},orders={},heat={},lines={},transfers=[];
  const order=(target,id,q)=>{
    assert(db.recipes[id]&&Number.isSafeInteger(q)&&q>0,id);
    add(orders,canonical(target)+' '+id,q);
  };
  for(const d of a.devices)if(d.order?.mode==='finite')order(d.label||d.type,d.order.recipe,d.order.remaining);
  for(const name of route.slice(i+1,j+1)){
    const s=snapshot(name),r=proof.report.find(x=>x.name===name);
    const script=scripts(name+'.gtos');
    assert(r&&r.lines===script.length,name);
    assert.equal(s.mode,'demo');
    assert.equal(s.environment.elapsed-prev.environment.elapsed,real?r.gameSeconds:r.seconds);
    assert(!s.devices.some(d=>d.dryHot));
    fees+=real?r.charged:r.fee;
    commands+=script.length;
    const trophy=t=>t.containers.find(c=>c.label==='trophies');
    const before=trophy(prev)?.inventory.coal||0,after=trophy(s)?.inventory.coal||0;
    if(trophy(s))assert(!s.edges.some(e=>[e.from,e.to].includes(trophy(s).id)));
    if(script.some(l=>/^collect netherFortress witherSkull /.test(l))){
      assert(!script.some(l=>/^@after /.test(l)));
      const bonus=s.history.coal-prev.history.coal;
      assert(bonus>0);
      assert.equal(after-before,bonus);
      // Charge the entire drop against the lower bound even when isolated.
      incidentalCoal+=bonus;
    }else assert.equal(after,before);
    const raw=new Set(s.containers.filter(mine).flatMap(c=>[c.label,c.id]));
    for(const e of s.edges.filter(e=>raw.has(e.to)))assert(drill(devices(s,e.from)));
    for(const l of script){
      const [op,b,c,d,q]=l.split(/\s+/);
      assert(!/^(?:give|sandbox|clock|wait|time|tp|date|weather|wind|refill|smelt|discard|gather|process|cancel|unload|auto|\/)/.test(l),l);
      if(op==='connect'&&raw.has(c))assert(drill(devices(s,b)),l);
      if(['put','take','transfer','stash','dismantle','rename','move'].includes(op))assert(!l.split(/\s+/).some(k=>raw.has(k)),l);
      if(op==='order'){
        if(d==='infinite'){
          // Only continuous distillation is excluded from the solid-input denominator.
          assert(['lv_distill_658_4','lv_distill_658_1','hv_lv_gt_DistilleryRecipes_286'].includes(c),l);
          assert(Object.keys(db.recipes[c].input).every(k=>db.items[k].fluid));
        }
        else order(b,c,Number(d||1));
      }
      if(op==='collect'){assert(![...ores,'water','oil'].includes(c),l);manual.add(c);}
      if(op==='craft'){
        const rec=db.recipes[b];
        assert(rec&&!rec.machine,l);
        manual.add(rec.out);
        for(const k of Object.keys(rec.outputs||{}))manual.add(k);
      }
      if(op==='dismantle'){
        assert.equal(b,'EBF');
        const old=devices(prev,b);
        const structure=db.structures.find(v=>v.id===old.structureId);
        for(const k of Object.keys(structure.input))manual.add(k);
      }
      if(op==='casting'){
        if(c==='feed')smeltery+=Number(q);
        if(c==='lava')smeltery++;
        if(c==='take'){assert(['cast','item'].includes(d));manual.add('shapeExtruderRod');manual.add('tconSteelPickHead');manual.add('tconSteelSwordBlade');manual.add('shapeMoldBlock');manual.add('shapeExtruderBolt');manual.add('shapeBolt');}
      }
      if(['put','take','transfer','cell','pour'].includes(op)){
        // An electrolyzer water cell is a manual material, never boiler feed.
        if(!late||l!=='cell emptyCell lvElectrolyzer water')
          assert(!l.split(/\s+/).some(k=>[...ores,'water','oil'].includes(k)),l);
        transfers.push([name,l]);
        if(op==='put'||op==='take')manual.add(c);
        if(op==='transfer')manual.add(b);
        if(op==='cell'){manual.add('emptyCell');manual.add(d+'Cell');}
      }
    }
    for(const m of boilers(s)){
      const sources=s.edges.filter(e=>e.to===m.id&&e.fluid==='water');
      assert(sources.length>0,m.id);
      const before=devices(prev,m.id);
      // Replaced feeds must be removed before the first run of the stage.
      for(const old of prev.edges.filter(e=>e.to===m.id&&e.fluid==='water')){
        if(!sources.some(x=>x.id===old.id)){
          const idx=script.indexOf('disconnect '+old.id);
          assert(idx>=0&&!script.slice(0,idx).some(l=>l.startsWith('@after ')),old.id);
        }
      }
      for(const e of sources){
        const from=devices(s,e.from);
        if(late&&from.type==='mvElectrolyzer'){
          assert.equal(m.label,'west');
          for(const supply of s.edges.filter(x=>x.fluid==='water'&&x.to===from.id))
            assert.equal(devices(s,supply.from)?.type,'collector',supply.id);
          assert(!script.some(l=>/^pour \S+ mvElectrolyzer/.test(l)));
        }else assert.equal(from.type,'collector');
      }
      const used=before.buffer.water+sum(sources,e=>moved(s,e.id)-moved(prev,e.id))-m.buffer.water;
      assert(used>=0);
      water+=used;
      for(const f of s.edges.filter(e=>e.kind==='item'&&e.to===m.id)){
        assert(mine(s.containers.find(c=>c.id===f.from)),f.id);
        const amount=moved(s,f.id)-moved(prev,f.id);
        assert(amount>=0);
        add(heat,m.id,amount);
      }
    }
    const pump=devices(s,'oilwell'),tank=s.containers.find(c=>c.label==='crude');
    assert.equal(pump.order.recipe,'lv_pump_oil');
    for(const e of s.edges.filter(e=>e.fluid==='oil'))
      assert(e.from===pump.id&&e.to===tank.id||e.from===tank.id&&devices(s,e.to)?.type==='lvDistillery');
    prev=s;
  }
  const s=prev;
  const produced=k=>(s.history[k]||0)-(a.history[k]||0);
  const common=Object.fromEntries(ores.map(k=>{
    assert(!manual.has(k),k);
    const used=held(a,k)+produced(k)-held(s,k);
    return [k,ratio(Math.max(0,used-held(a,k)+mined(a,k)-(k==='coal'?incidentalCoal:0)),used)];
  }));
  const combined=rs=>ratio(sum(rs,x=>x.lower),sum(rs,x=>x.total));
  const totals=combined(Object.values(common)),metals=combined(ores.slice(1).map(k=>common[k]));
  // All machine orders are exclusive. There is no order replacement, cancellation,
  // automatic withdrawal, or manual production command in these two stages.
  const pending={};
  for(const d of s.devices)if(d.order?.mode==='finite')
    add(pending,(d.label||d.type)+' '+d.order.recipe,d.order.remaining);
  let upper=0;
  for(const [key,q] of Object.entries(orders)){
    const [target,id]=key.split(' '),r=db.recipes[id];
    const done=q-(pending[key]||0);
    assert(done>=0,key);
    const machine=lines[target]??={requested:0,finished:0,clean:0};
    for(const [k,n] of Object.entries(r.input)){
      if(db.items[k].fluid||k==='miningPipe')continue;
      upper+=q;
      machine.requested+=q;
      if(done<3)continue;
      machine.finished+=done;
      if(manual.has(k))continue;
      const row=inputs[k]??={portions:0,unit:n};
      row.portions+=done;
      row.unit=Math.min(n,row.unit);
      machine.clean+=done;
    }
  }
  // Disqualify the entire ingredient across the window if a hand source
  // exists. Debit EVERY unidentified opening unit at the smallest batch size
  // in the window. This also covers a batch already running at the boundary.
  let certified=0;
  for(const [k,v] of Object.entries(inputs)){
    v.uncertain=held(a,k)-mined(a,k);
    v.lower=Math.max(0,v.portions-Math.ceil(v.uncertain/v.unit));
    certified+=v.lower;
  }
  // Fired coal/diamonds are counted once on their final mine -> boiler hop.
  // Include even unburned, crafted or already counted fuel in the denominator.
  const fired=sum(boilers(s),m=>Math.max(0,(heat[m.id]||0)-nitems(m.itemBuffer.in)-1));
  const fuelUpper=sum(fuelKeys,k=>held(a,k)+produced(k));
  const solids=ratio(certified+fired,upper+fuelUpper+smeltery);
  const refined=oil(a)+produced('oil')-oil(s);
  assert.equal(produced('oil'),1000*(devices(s,'oilwell').order.done-devices(a,'oilwell').order.done));
  // The group result uses the chain. The isolated result assumes no prior proof.
  return {start,end,commands,fees,elapsed:s.environment.elapsed-a.environment.elapsed,
    incidentalCoal,common,totals,metals,water:ratio(Math.max(0,water-carryWater),water),
    oil:ratio(refined,refined),isolated:{water:ratio(Math.max(0,water-sum(boilers(a),d=>d.buffer.water)),water),
      oil:ratio(Math.max(0,refined-oil(a)),refined)},throughPipes:{refined,water},
    solids,heat,fired,inputs,lines,excludedKeys:[...manual].sort(),upper,fuelUpper,smeltery,transfers};
}
stages.S07=measure('06-mv-entry','07-wafer');
stages.S08=measure('07-wafer','08-advanced');
const group=measure('06-mv-entry','08-advanced');
for(const s of [...Object.values(stages),group])
  console.log(s.end,s.commands,s.fees,s.elapsed,s.totals,s.common.coal,s.metals,s.water,s.oil,s.solids);
assert(group.totals.minimumPercent>=60&&group.metals.minimumPercent>=40&&group.common.coal.minimumPercent>=40);
assert(group.water.minimumPercent>=95&&group.oil.minimumPercent>=90&&group.solids.minimumPercent>=50);
const report={clock:real?'wall':'synthetic',releaseEvidence:real,stages,group};
const through=process.argv.find(k=>k.startsWith('--through='))?.slice(10);
if(process.argv.includes('--s09')||through){
  const stage=measure('08-advanced','09-flight-sensors');
  report.late={S09:stage};
  if(through){
    assert(/^1[01]-[a-z-]+$/.test(through)&&route.includes(through));
    const s11=through.startsWith('11-');
    if(s11)report.late.S10=measure('09-flight-sensors','10-lunar-plates');
    const complete=through==='11-moon';
    const current=s11?[complete?'S11':'partialS11','10-lunar-plates']:['partialS10','09-flight-sensors'];
    for(const [key,start] of [current,[complete?'S09_S11':'partialS09_S11','08-advanced']]){
      const r=measure(start,through);
      if(key==='S09_S11'){
        assert.equal(snapshot(through).space.moonLanded,true);
        assert.equal(r.incidentalCoal,1265);
        assert(r.totals.minimumPercent>=75&&r.metals.minimumPercent>=60&&r.common.coal.minimumPercent>=60);
        assert(r.water.minimumPercent>=98&&r.oil.minimumPercent>=95&&r.solids.minimumPercent>=70);
      }
      report.late[key]=r;
      console.log(key,r.end,r.commands,r.fees,r.elapsed,r.totals,r.common.coal,r.metals,r.water,r.oil,r.solids);
    }
  }
  console.log(stage.end,stage.commands,stage.fees,stage.elapsed,stage.totals,stage.common.coal,stage.metals,stage.water,stage.oil,stage.solids);
}
if(process.argv[3]&&!process.argv[3].startsWith('--'))writeFileSync(process.argv[3],JSON.stringify(report,null,2)+'\n',{flag:'wx'});
