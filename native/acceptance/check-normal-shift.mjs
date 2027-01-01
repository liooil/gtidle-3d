// Offline verifier only. Reconstruct independent prefixes from each original boundary.
// Never run a test command in the release process or modify the input files.
import {strict as assert} from 'node:assert';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
import {bootGtIdle} from '../scripts/simulate-save.mjs';

const input=resolve(process.argv[2]),out=resolve(process.argv[3]);
const preview=process.argv[4]==='--preview';
const real=input===resolve('native/acceptance/release');
assert(!(real&&preview));
mkdirSync(out);
const snapshot=k=>JSON.parse(readFileSync(resolve(input,'11-'+k+'.json'),'utf8'));
import {compareWorld} from './compare-unified.mjs';
const initial=snapshot('watch-ready');
const {game,version}=bootGtIdle({seed:18,now:initial.timeBottle.seenAt});
const exe=resolve('native/target/gtos-dev/gtidle-test'+(process.platform==='win32'?'.exe':''));
const dev=(s,k)=>s.devices.find(d=>d.id===k||d.label===k||d.type===k);
const box=(s,k)=>s.containers.find(c=>c.label===k);
const edge=(s,k)=>s.edges.find(e=>e.id===k);
const topology=s=>s.edges.map(({id,from,to,kind,material,fluid,network})=>[id,from,to,kind,material,fluid,network]);
const sum=(xs,f)=>xs.reduce((n,x)=>n+f(x),0);
const meter=e=>e.nativeMoved||0;
const waterPlant=['boiler','north','east','south','west'];
const loads=['dig','deepmine','lvMacerator','lvForgeHammer','lvElectricFurnace','oilwell','oilStill'];
const boilerBalance=(a,s,key)=>{
  const b=dev(a,key),d=dev(s,key);
  const flow=(dir,k)=>sum(s.edges.filter(e=>e[dir]===d.id&&e.fluid===k),e=>meter(e)-meter(edge(a,e.id)));
  const water=flow('to','water'),steam=flow('from','steam');
  const consumed=b.buffer.water+water-d.buffer.water;
  const generated=steam+d.buffer.steam-b.buffer.steam;
  assert(water>=0&&steam>=0&&consumed>=0&&generated>=0,key);
  assert.equal(160*consumed+(b.boilerWaterCredit||0),generated+(d.boilerWaterCredit||0),key);
  return {water,consumed,steam,generated};
};
function read(s){
  assert.equal(s.mode,'demo');
  assert.equal(s.stats.clicks,initial.stats.clicks);
  assert.equal(s.timeBottle.rate,1);
  assert(!s.devices.some(d=>d.dryHot));
  assert.deepEqual(topology(s),topology(initial));
  assert.equal(box(s,'propellant').fluids.nitroFuel,10000);
  for(const k of waterPlant)assert(dev(s,k).buffer.water>0&&dev(s,k).fuelReserve>0,k);
  for(const k of loads)assert(dev(s,k).energy>0&&!dev(s,k).paused,k);
  for(const k of ['dig','deepmine']){
    assert.equal(dev(s,k).itemBuffer.in.miningPipe,1);
    assert.equal(dev(s,k).status,'采矿中');
  }
  const sent=k=>sum(s.edges.filter(e=>e.kind==='item'&&e.from===dev(s,k).id),meter);
  const tank=k=>box(s,k).fluids.sulfuricHeavyFuel||0;
  const n=k=>dev(s,k).order.done;
  const amount=k=>meter(edge(s,k));
  // Earlier mine expansion changed numeric IDs. Verify both physical feeds.
  const gas=label=>{
    const pipes=s.edges.filter(e=>e.to===dev(s,label).id&&e.fluid==='sulfuricGas');
    assert.equal(pipes.length,1,label);
    return meter(pipes[0]);
  };
  return {
    lv:dev(s,'dig').nativeMined,mv:dev(s,'deepmine').nativeMined,
    lvOut:sent('dig'),mvOut:sent('deepmine'),
    ironIn:amount('e845'),milled:n('lvMacerator'),crushed:amount('e1846'),
    hammered:n('lvForgeHammer'),dustOut:amount('e732'),dustIn:amount('e512'),
    smelted:n('lvElectricFurnace'),ironOut:amount('e523'),iron:box(s,'ingots').inventory.iron,
    extracted:n('oilwell'),pumped:amount('e366'),oil:amount('e1478'),
    distilled:n('oilStill'),heavyOut:amount('e1844')+amount('e1845'),
    heavy:tank('distillReserve')+tank('distillWatch'),
    lvFuel:gas('baseGas')+gas('driveGas'),mvFuel:amount('e728'),
    energy:Object.fromEntries(loads.map(k=>[k,dev(s,k).energy])),
    water:sum(waterPlant,k=>dev(s,k).buffer.water)
  };
}
const samples=[{at:0,...read(initial)}],halves=[];
const scratch=resolve(out,'scratch.json');
let first=initial;
for(const [i,label] of ['watch','watch-reload'].entries()){
  const actual=snapshot(label);
  const script=readFileSync('native/examples/normal/11-'+label+'.gtos','utf8').trim().split(/\r?\n/);
  assert.equal(script[0],'@after 600');
  for(const l of script.slice(1))assert(/^(info \S+|inventory \S+|flows|status|speed|space)$/.test(l),l);
  const raw=JSON.stringify(first),before=read(first);
  // Fixed-seed previews reset each stage. Modern wall-time runs resume the saved stream.
  const init=preview||first.nativeActionRng==null?['--seed','18']:[];
  for(let j=1;j<=10;j++){
    writeFileSync(scratch,raw);
    const p=spawnSync(exe,[scratch,...init,'--now-ms',String(first.timeBottle.seenAt),'-c','wait '+j*60],
      {cwd:out,env:{...process.env,PATH:''},encoding:'utf8'});
    assert.equal(p.status,0,p.stderr);
    const probe=JSON.parse(readFileSync(scratch,'utf8'));
    const current=read(probe),at=i*600+j*60;
    assert.equal(probe.environment.elapsed-initial.environment.elapsed,at);
    const earlier=samples.at(-1);
    for(const k of ['lv','mv','lvOut','mvOut','ironIn','iron','distilled','heavy','pumped','lvFuel','mvFuel'])
      assert(current[k]>earlier[k],k+' stalled at '+at);
    samples.push({at,...current});
    if(j===10){
      compareWorld(label,probe,actual,first);
    }
  }
  const saved=JSON.stringify(actual);
  game.inspectSave(saved);
  game.importSave(saved);
  assert.equal(game.progression().completed,49);
  assert.equal(game.state.space.moonLanded,false);
  const after=read(actual),delta=k=>after[k]-before[k];
  const half=Object.fromEntries(Object.keys(before).filter(k=>k!=='energy').map(k=>[k,delta(k)]));
  assert.deepEqual([half.lv,half.mv],[75,150]);
  assert(half.lvOut>=half.lv&&half.mvOut>=half.mv);
  assert.equal(half.ironIn,half.milled);
  for(const k of ['crushed','hammered','dustOut','dustIn','smelted','ironOut','iron'])assert.equal(half[k],2*half.milled,k);
  assert.equal(half.iron,60);
  assert.equal(half.heavy,30*half.distilled);
  assert.equal(half.heavyOut,half.heavy);
  assert.equal(half.oil,100*half.distilled);
  assert.equal(half.distilled,200);
  assert.equal(half.extracted*1000,half.pumped+dev(actual,'oilwell').buffer.oil-dev(first,'oilwell').buffer.oil);
  half.boilers=Object.fromEntries(waterPlant.map(k=>[k,boilerBalance(first,actual,k)]));
  half.waterBufferDelta=half.water;
  delete half.water;
  half.waterIn=sum(waterPlant,k=>half.boilers[k].water);
  half.waterConsumed=sum(waterPlant,k=>half.boilers[k].consumed);
  half.steamOut=sum(waterPlant,k=>half.boilers[k].steam);
  assert.equal(half.waterBufferDelta,half.waterIn-half.waterConsumed);
  assert(half.waterIn>0&&half.steamOut>0);
  halves.push(half);
  first=actual;
}
const active=kind=>first.edges.filter(e=>e.kind===kind).flatMap(e=>{
  const diff=meter(e)-meter(edge(initial,e.id));
  assert(diff>=0,e.id);
  return diff>0?[[e.id,diff]]:[];
});
const item=active('item'),pipe=active('pipe');
assert(item.length>=12&&pipe.length>=12);
assert(dev(first,'lvMacerator').itemBuffer.in.ironOre>0);
assert(dev(first,'oilStill').buffer.oil>=100);
assert(samples.at(-1).heavy<=32000-30);
assert(dev(first,'deepGas').buffer.gas>0);
const cycles=sum(halves,h=>h.lv+h.mv);
assert.equal(cycles,450);
if(!preview&&!real){
  const timing=JSON.parse(readFileSync(resolve(input,'timing.json'),'utf8'));
  assert.equal(timing.origin,'gtos-dev');
  assert.equal(timing.profile,'release');
  assert.equal(timing.clock,'wall');
  assert.deepEqual(timing.steps.map(t=>t.seconds),[600,600,0,9,71,1]);
  for(const t of timing.steps)assert(t.wallMs>=t.seconds*1000-1&&t.charged===0);
}
if(real){
  const report=JSON.parse(readFileSync('native/acceptance/release-report.json','utf8'));
  assert.equal(report.summary.clock,'wall');
  assert.equal(report.summary.last.name,'11-moon');
  assert.equal(report.summary.last.moonLanded,true);
}
const final=JSON.stringify(snapshot('moon'));
game.inspectSave(final);
game.importSave(final);
assert.equal(game.progression().completed,51);
assert.equal(game.state.space.moonLanded,true);
const summary={version,origin:real?'release-new':'gtos-dev',clock:preview?'synthetic':'wall',
  samplesFrom:'developer prefix replay',nominal:450,cycles,item,pipe,halves,samples};
writeFileSync(resolve(out,'shift-report.json'),JSON.stringify(summary,null,2)+'\n',{flag:'wx'});
console.log({cycles,item:item.length,pipe:pipe.length,halves});
