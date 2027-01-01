// Developer-only preview of normal commands. Never writes to the real release chain.
import {inflateSync} from 'node:zlib';
import {strict as assert} from 'node:assert';
import {spawnSync} from 'node:child_process';
import {readFileSync,existsSync,writeFileSync,mkdirSync,copyFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {bootGtIdle} from '../scripts/simulate-save.mjs';
import {compareWorld} from './compare-unified.mjs';
import {workshop} from './workshop-audit.mjs';
const dir=resolve(process.argv[2]||'native/target/ordinary-preflight');
mkdirSync(dir);
const read=k=>readFileSync(k,'utf8');
const write=(name,v)=>writeFileSync(resolve(dir,name+'.json'),JSON.stringify(v,null,2)+'\n',{flag:'wx'});
const script=k=>read('native/examples/normal/'+k).split(/\r?\n/).map(l=>l.trim()).filter(l=>l&&!l.startsWith('#'));
const [anchor,...rows]=script('route.txt');
const through=process.argv[3];
if(through)assert(rows.some(row=>row.split(/\s+/)[0]===through),'Unknown last checkpoint');
const record=k=>'native/acceptance/release/'+k+'.json';
const file=resolve(dir,'scratch.json');
copyFileSync(record(anchor),file);
const cli=profile=>resolve('native/target/'+profile+'/gtidle-test'+(process.platform==='win32'?'.exe':''));
const run=(profile,args,reset=true)=>{
  const p=spawnSync(cli(profile),[file,...(reset?['--seed','18']:[]),...args],{cwd:dir,env:{...process.env,PATH:''},encoding:'utf8'});
  assert.equal(p.status,0,p.stderr);
  return p.stdout;
};
let a=JSON.parse(read(file));
const {game,version}=bootGtIdle({seed:18,now:a.timeBottle.seenAt});
const moved=(s,id)=>s.edges.find(e=>e.id===id)?.nativeMoved||0;
const d=(s,id)=>s.devices.find(d=>d.id===id||d.label===id||d.type===id);
const box=(s,id)=>s.containers.find(c=>c.label===id);
const total=stock=>Object.values(stock).reduce((n,v)=>n+v,0);
// The two solid blast recipes use the existing indexed factory row format.
const db=JSON.parse(inflateSync(readFileSync('native/data/gtos.z')));
const rowsForBrick=db.items.brickBlast.recipes.map(k=>{
  const r=db.recipes[k];
  const rolls=Object.entries(r.chanceOutputs).map(([key,{n,chance}])=>[key,n,chance]);
  return [k,null,r.audited,false,0,0,[r.seconds,0],null,rolls,Object.entries(r.input),[],[[r.out,r.n]],[],[],r.out,r.n];
});
assert.deepEqual(JSON.parse(read('native/data/brick-rows.json')),rowsForBrick);
let checkingWorkshop=true;
const common=['coal','ironOre','copperOre','tinOre'];
let opening,frame,partialS05,controller,partialS05_S06,partialS07_S08;
const proven=new Set();
const mineBox=b=>/^(mineStock|mineSpill|sump[A-Z]+)$/.test(b?.label||'');
const miner=m=>['lvMiner','mvMiner','hvMiner'].includes(m?.type);
const traceMines=(a,s,commands)=>{
  const boxes=s.containers.filter(mineBox);
  for(const b of boxes){
    if(!proven.has(b.id)){
      assert(!a.containers.some(x=>x.id===b.id),'Cannot certify relabelled storage');
      assert(commands.includes('deploy largeChest name='+b.label),b.label);
      proven.add(b.id);
    }
    for(const e of s.edges.filter(e=>e.to===b.id))assert(miner(d(s,e.from)),e.id);
  }
  for(const l of commands){
    const [op,src,dest]=l.split(/\s+/);
    const isBox=k=>boxes.some(b=>[b.label,b.id].includes(k));
    if(op==='connect'&&isBox(dest))assert(miner(d(s,src)),l);
    if(['stash','transfer','move','rename','dismantle','put','refill'].includes(op))assert(!l.split(/\s+/).some(isBox),l);
  }
};
const count=(s,k)=>(s.inventory[k]||0)+s.containers.reduce((n,c)=>n+(c.inventory?.[k]||0),0)
  +s.devices.reduce((n,m)=>n+(m.itemBuffer?.in?.[k]||0)+(m.itemBuffer?.out?.[k]||0),0);
const manual=Object.fromEntries(common.map(k=>[k,0]));
function groupBalance(s){
  const inputs={};
  for(const k of common){
    const initial=count(opening,k),remaining=count(s,k);
    const added=s.history[k]-opening.history[k];
    const consumed=initial+added-remaining;
    const provenOpening=opening.containers.filter(b=>proven.has(b.id)).reduce((n,b)=>n+(b.inventory?.[k]||0),0)
      +opening.devices.filter(miner).reduce((n,m)=>n+(m.itemBuffer.out[k]||0),0);
    const autoMinimum=Math.max(0,consumed-(initial-provenOpening)-manual[k]);
    inputs[k]={initial,provenOpening,manual:manual[k],added,consumed,remaining,autoMinimum};
  }
  const sum=k=>Object.values(inputs).reduce((n,v)=>n+v[k],0);
  return {inputs,consumed:sum('consumed'),autoMinimum:sum('autoMinimum'),
    minimumPercent:sum('consumed')?Math.floor(10000*sum('autoMinimum')/sum('consumed'))/100:null};
}
const report=[];
for(const row of rows){
  const [name,charge,time]=row.split(/\s+/);
  const fee=Number(charge),seconds=Number(time);
  const commands=script(name+'.gtos');
  const preview=commands.map(l=>{
    assert(!/^[/"']|^(?:process|give|tp|clock|wait|exit|quit|time|wind|date|weather)\b|^speed\s/i.test(l),l);
    return l.replace(/^@after /,'wait ').replace(/^smelt /,'craft ');
  });
  const fake=a.timeBottle.seenAt+fee*1000;
  let startOfLastWait=a;
  const last=preview.findLastIndex(l=>l.startsWith('wait '));
  if(existsSync(record(name)) && preview.slice(0,last).some(l=>l.startsWith('wait '))){
    // Separate the legacy counter window, preserving this script's RNG.
    run('gtos-dev',['--now-ms',String(fake),'-c',preview.slice(0,last).join('\n')]);
    startOfLastWait=JSON.parse(read(file));
    run('gtos-dev',['--now-ms',String(fake),'-c',preview.slice(last).join('\n')],false);
  }else run('gtos-dev',['--now-ms',String(fake),'-c',preview.join('\n')]);
  const raw=read(file),s=JSON.parse(raw);
  assert.equal(s.mode,'demo');
  assert.equal(s.timeBottle.seconds,a.timeBottle.seconds,name);
  assert.equal(s.timeBottle.totalOffline-a.timeBottle.totalOffline,fee);
  assert.equal(s.environment.elapsed-a.environment.elapsed,seconds,name);
  assert(!s.devices.some(d=>d.dryHot),name);
  assert(!s.jobs.length);
  game.inspectSave(raw);
  game.importSave(raw);
  const {completed,total:required,nodes}=game.progression();
  assert.equal(required,51);
  const main=nodes.filter(n=>n.main&&n.done).length,all=nodes.filter(n=>n.done).length;
  const output=run('release',['--read-only','-c','status']);
  assert.equal(read(file),raw);
  for(const n of [completed+'/51',main+'/34',all+'/64'])assert(output.includes(n),name);
  const compared=existsSync(record(name));
  if(compared){
    const actual=JSON.parse(read(record(name)));
    compareWorld(name,s,actual,startOfLastWait);
  }
  const audit=checkingWorkshop?workshop(name,commands,a,s):undefined;
  if(name==='04-circuit')checkingWorkshop=false;
  const delta=id=>moved(s,id)-moved(a,id);
  let mining;
  if(name==='05-wiremill'){
    assert.deepEqual([delta('e151'),delta('e152')],[8,16]);
    assert.equal(s.networks.find(v=>v.id==='n150').voltage,'LV');
  }
  if(['05-mine-shift','05-mine-loop','05-mine-dual'].includes(name)){
    const cycles=d(s,'dig').nativeMined-(d(a,'dig').nativeMined||0);
    assert.equal(cycles,seconds/8);
    assert.equal(d(s,'dig').itemBuffer.in.miningPipe,1);
    assert.equal(s.stats.clicks,a.stats.clicks);
    assert(delta('e176')>0&&delta('e168')>0&&delta('e169')>0);
    assert(d(s,'dig').energy>0);
    const delivered=delta('e176');
    const sent=name==='05-mine-loop'?delta('e178'):name==='05-mine-dual'?delta('e179')+delta('e180'):0;
    const stock=x=>box(x,'mineStock').inventory;
    assert.equal(total(stock(s))-total(stock(a)),delivered-sent);
    const coal=x=>(stock(x).coal||0)+(d(x,'dig').itemBuffer.out.coal||0);
    assert.equal(s.history.coal-a.history.coal,coal(s)-coal(a)+sent);
    const burned={};
    for(const [id,line] of [['west','e180'],['east','e179']]){
      const end=d(s,id),start=d(a,id);
      const incoming=name==='05-mine-loop'?(id==='west'?sent:8):delta(line);
      const stored=x=>x.itemBuffer.in.coal||0;
      burned[id]=stored(start)+incoming-stored(end);
      assert.equal(end.temperature,500);
      assert(end.buffer.water>0&&burned[id]>=0);
      if(name==='05-mine-dual'){
        assert(delta(line)>0);
        assert.equal(end.nativeFuelLimit,8);
        assert(stored(end)<=8);
        assert(burned[id]>0);
      }
    }
    mining={cycles,delivered,sent,burned,backlog:total(d(s,'dig').itemBuffer.out)};
  }
  if(name==='05-mine-overflow'){
    const pending=d(a,'dig').itemBuffer.out;
    // New seed-18 stream leaves four pieces. One stone fits the old
    // chest, three ore pieces require the newly opened spill line.
    assert.deepEqual(Object.fromEntries(Object.entries(pending).filter(([,n])=>n)),
      {stone:1,cryoliteOre:2,greenSapphireOre:1});
    for(const [k,n] of Object.entries(pending))if(n){
      const received=key=>(box(s,key).inventory[k]||0)-(box(a,key)?.inventory[k]||0);
      assert.equal(received('mineStock')+received('mineSpill'),n);
    }
    assert.deepEqual([delta('e176'),delta('e184')],[1,3]);
    assert.equal(total(d(s,'dig').itemBuffer.out),0);
    assert.equal(d(a,'dig').nativeMined,d(s,'dig').nativeMined);
  }
  let steel;
  if(name==='05-steel-feed'){
    const furnace=d(s,'brickBlast');
    assert.deepEqual(furnace.itemBuffer.in,{iron:15,coal:60});
    assert.deepEqual([delta('e189'),delta('e190'),delta('e191')],[64,0,16]);
    assert.equal(furnace.active.total,360);
    assert.equal(furnace.active.remaining,181.95);
    assert.equal(furnace.active.outputs.steel,1);
    frame=s;
    steel={mineCoal:delta('e189'),warehouseIron:delta('e191'),paid:furnace.active};
  }
  if(name==='05-steel-return'){
    assert(frame);
    const furnace=d(s,'brickBlast');
    assert(!furnace.active&&!furnace.order);
    assert.equal(total(furnace.itemBuffer.in)+total(furnace.itemBuffer.out),0);
    assert.equal(delta('e189')+delta('e190')+delta('e191'),0);
    const returned=k=>(box(s,'warehouse').inventory[k]||0)-(box(a,'warehouse').inventory[k]||0);
    assert.equal(returned('steel'),16);
    assert.equal(delta('e192'),16+returned('darkAshDust'));
    assert.equal(s.stats.clicks,a.stats.clicks);
    assert.equal(d(s,'dig').status,'采矿中');
    steel={steel:16,darkAsh:returned('darkAshDust'),moreInputs:0};
  }
  if(name==='05-wire-shop'){
    assert.deepEqual(['e219','e220','e221','e225'].map(delta),[64,84,168,15]);
  }
  if(name==='05-sulfur'){
    assert.equal(delta('e226')+delta('e227'),81);
    assert.equal(delta('e228'),162);
  }
  if(name==='05-rubber-return'){
    const start=JSON.parse(read(resolve(dir,'05-sulfur.json')));
    assert.deepEqual(['e230','e231','e232','e225'].map(k=>moved(s,k)-moved(start,k)),[162,486,162,162]);
  }
  if(name==='05-lv-line'){
    assert.deepEqual([completed,main,all],[22,17,23]);
    assert.deepEqual(['e241','e242','e243'].map(delta),[32,32,4]);
    assert.equal(box(s,'stockA').inventory.lvCasing,4);
    assert(!d(s,'lvBender').order&&!d(s,'assembler').order);
    assert.equal(d(s,'dig').status,'采矿中');
  }
  if(name==='05-steel-batch'){
    const ore=JSON.parse(read(resolve(dir,'05-yard-pipes.json')));
    const boxes=t=>['mineStock','mineSpill','sumpA','sumpB'].map(k=>box(t,k).inventory);
    const iron=t=>boxes(t).reduce((v,c)=>v+(c.ironOre||0),0)+(d(t,'dig').itemBuffer.out.ironOre||0);
    assert.equal(iron(ore)+s.history.ironOre-ore.history.ironOre-iron(s),112);
    assert.equal(moved(s,'e214'),112);
    const fuel=['e215','e216','e217','e218'].reduce((n,k)=>n+moved(s,k),0);
    assert.equal(fuel,448);
    const batch=k=>(box(s,'warehouse').inventory[k]||0)-(box(ore,'warehouse').inventory[k]||0);
    assert.equal(batch('steel'),112);
    assert.equal(moved(s,'e192')-moved(ore,'e192'),112+batch('darkAshDust'));
    const duration=s.environment.elapsed-ore.environment.elapsed;
    const cycles=d(s,'dig').nativeMined-d(ore,'dig').nativeMined;
    assert.equal(cycles,duration/8);
    assert.equal(s.stats.clicks,ore.stats.clicks);
    assert(!d(s,'brickBlast').order&&!d(s,'furnace').order);
    steel={ore:112,iron:moved(s,'e214'),blastCoal:fuel,steel:112,darkAsh:batch('darkAshDust'),duration,cycles};
  }
  let smelting;
  if(name.startsWith('05-foundry')){
    const furnace=d(s,'furnace');
    assert.equal(furnace.nativeOrderFeed,true);
    assert.equal(s.stats.clicks,a.stats.clicks);
    const [items,finished,reserve]=({
      '05-foundry':[100,23,0], '05-foundry-iron':[108,96,0],
      '05-foundry-metals':[329,292,800], '05-foundry-stock':[360,320,0],
    })[name];
    const supplied=moved(s,'e193')+moved(s,'e194');
    smelting={supplied,finished:moved(s,'e195'),reserve:furnace.fuelReserve};
    assert.deepEqual(smelting,{supplied:items,finished,reserve});
    if(name==='05-foundry'){
      assert.equal(furnace.order.done,23);
      assert.equal(furnace.active.remaining,1.95);
      assert.deepEqual(furnace.itemBuffer.in,{ironOre:64,coal:9});
    }else{
      assert(!furnace.active&&!furnace.order);
      assert.equal(total(furnace.itemBuffer.in)+total(furnace.itemBuffer.out),0);
    }
  }
  if(opening){
    traceMines(a,s,commands);
    if(commands.some(l=>/^collect netherFortress witherSkull /.test(l))){
      assert.equal(seconds,0);
      const coal=s.history.coal-a.history.coal;
      assert.equal(coal,{'11-fortress':553,'11-fortress-return':712}[name]);
      assert.equal(box(s,'trophies').inventory.coal-(box(a,'trophies').inventory.coal||0),coal);
      manual.coal+=coal;
    }
    const isolated=s.containers.find(c=>c.label==='trophies');
    if(isolated){
      assert(!s.edges.some(e=>e.from===isolated.id||e.to===isolated.id));
      const before=a.containers.find(c=>c.label==='trophies');
      assert((isolated.inventory.coal||0)>=(before?.inventory.coal||0));
    }
    for(const line of commands){
      const [cmd,,key,n]=line.split(/\s+/);
      if(cmd==='collect'&&common.includes(key))manual[key]+=Number(n);
      if(['take','discard','gather'].includes(cmd))assert(!line.split(/\s+/).some(k=>common.includes(k)));
    }
  }
  if(name==='04-circuit')opening=s;
  if(name==='05-lv-line')partialS05=groupBalance(s);
  if(name==='06-controller')controller=s;
  let oil,metal,polymer,mv;
  if(name==='06-mv-entry'){
    partialS05_S06=groupBalance(s);
    mv={hull:count(s,'mvHull'),casings:count(s,'mvCasing'),spare:count(s,'goodCircuit'),
      gravel:moved(s,'e474'),aluminium:moved(s,'e475'),plates:s.history.aluminiumPlate};
    assert.deepEqual(mv,{hull:1,casings:3,spare:1,gravel:36,aluminium:5184,plates:36});
    assert.equal(d(s,'lvCircuitAssembler').deployed,true);
    assert.equal(d(s,'dig').status,'采矿中');
    assert.equal(d(s,'brickBlast').order.remaining,92);
    assert.equal(s.history.goodCircuit,3);
  }
  if(name==='06-polymer'){
    const rubber=moved(s,'e458');
    polymer={supplied:moved(s,'e452'),rubber,cables:s.history.tinCable-a.history.tinCable,
      retained:d(s,'assembler').buffer.moltenRubber};
    assert.deepEqual(polymer,{supplied:60,rubber:7776,cables:36,retained:2592});
    assert.equal(rubber,polymer.cables*144+polymer.retained);
    assert.equal(moved(s,'e294')-moved(a,'e294'),36);
    assert.equal(moved(s,'e293')-moved(a,'e293'),36);
  }
  if(name==='06-power-hatches'){
    const tank=d(s,'lvDistillery'),pump=d(s,'oilwell');
    const used=moved(s,'e367')-tank.buffer.oil;
    oil={pumped:pump.order.done*1000,pump:pump.buffer.oil,crude:box(s,'crude').fluids.oil,
      distillery:tank.buffer.oil,used,lubricant:moved(s,'e368'),hatches:count(s,'hatchEnergyLV'),
      left:d(s,'assembler').buffer.lubricant};
    assert.equal(oil.pumped,oil.pump+oil.crude+oil.distillery+used);
    assert.equal(oil.pumped,moved(s,'e366')+oil.pump);
    assert.deepEqual([used,oil.lubricant,oil.hatches,oil.left],[8004,4002,2,2]);
  }
  if(name==='06-aluminium'){
    metal={brickDust:moved(s,'e400'),flux:moved(s,'e401'),oxide:moved(s,'e402'),
      silica:moved(s,'e403'),shipped:moved(s,'e404'),warehouse:box(s,'warehouse').inventory.aluminium};
    assert.deepEqual(metal,{brickDust:68,flux:10,oxide:20,silica:48,shipped:8,warehouse:8});
    assert(!d(s,'EBF').order&&!d(s,'EBF').active);
    assert.equal(d(s,'dig').status,'采矿中');
    for(const id of ['north','south']){
      assert.equal(d(s,id).nativeFuelItem,'diamond');
      assert.equal(d(s,id).nativeFuelLimit,1);
      assert(d(s,id).buffer.water>0);
    }
  }
  let filteredSteel;
  if(name==='06-steel-roll'){
    const flow=id=>moved(s,id)-moved(controller,id);
    const oreCoal=['e246','e247','e302','e324','e325','e326','e327','e328']
      .reduce((n,id)=>n+flow(id),0);
    const cycles=d(s,'dig').nativeMined-d(controller,'dig').nativeMined;
    filteredSteel={cycles,oreCoal,iron:flow('e301'),steel:s.history.steel-controller.history.steel,
      duration:s.environment.elapsed-controller.environment.elapsed};
    assert.deepEqual(filteredSteel,{cycles:5696,oreCoal:384,iron:96,steel:96,duration:45570});
    assert.equal(s.stats.clicks,controller.stats.clicks);
    assert.equal(flow('e192'),96+s.history.darkAshDust-controller.history.darkAshDust);
    for(const id of ['west','east','boiler','furnace'])assert.equal(d(s,id).nativeFuelItem,'coal');
    assert.equal(count(s,'diamond')-count(controller,'diamond'),s.history.diamond-controller.history.diamond);
    assert(!d(s,'brickBlast').order&&!d(s,'brickBlast').active);
  }
  let coil;
  if(name==='06-coil-shop'){
    const amount=(id,key)=>box(s,id).inventory[key]||0;
    const flow=id=>moved(s,id)-moved(a,id);
    coil={tin:flow('e292'),moltenTin:flow('e291'),parts:flow('e293'),shipped:flow('e294'),
      onHand:amount('stockB','casingCoilCupronickel')};
    assert.deepEqual(coil,{tin:32,moltenTin:4608,parts:320,shipped:16,onHand:16});
    for(const [key,n]of [['cupronickelWire2',128],['aluminoSilicateWool',192]]){
      assert.equal(amount('stockA',key),0);
      assert.equal(s.history[key],n);
    }
    assert(!d(s,'assembler').order&&!d(s,'assembler').active);
    assert.equal(d(s,'dig').status,'采矿中');
  }
  if(name==='06-mv-entry'){
    opening=s;
    for(const k of common)manual[k]=0;
  }
  if(name==='07-exhaust'){
    assert.equal(s.history.trashFluid,1);
    assert(!s.devices.some(d=>d.type==='trashFluid'));
    assert(d(s,'trashGas').deployed);
  }
  if(name==='07-silicon'){
    assert.equal(moved(s,'e566'),64000);
    assert.equal(moved(s,'e565'),32);
    assert.equal(count(s,'siliconDust'),32);
  }
  if(name==='07-polysilicon'){
    assert.deepEqual(['e568','e569','e570','e571'].map(id=>moved(s,id)),[128,288,128000,32000]);
    assert.equal(count(s,'siliconSGDust'),32);
    assert.equal(count(s,'saltDust'),64);
    for(const id of ['lvElectrolyzer','lvChemicalReactor','mvChemicalReactor'])assert(!d(s,id).order);
  }
  if(name==='07-crystal-pull'){
    assert.equal(moved(s,'e578'),33);
    assert.equal(count(s,'circuitSiliconIngot'),1);
    assert.equal(count(s,'siliconSGDust'),0);
    assert(!d(s,'EBF').active&&!d(s,'EBF').order);
    assert.equal(s.stats.clicks,a.stats.clicks);
  }
  if(name==='07-refinery'){
    assert.equal(moved(s,'e606'),16320);
    assert.equal(d(s,'lvChemicalReactor').buffer.gas,16000);
    assert.equal(d(s,'lvDistillery').buffer.oil,2400);
    assert.equal(s.stats.clicks,a.stats.clicks);
  }
  if(name==='07-polymer'){
    assert.deepEqual(['e628','e629','e632','e633'].map(id=>moved(s,id)),[1200,4000,1200,1152]);
    assert.equal(count(s,'itemFilter'),2);
    assert.equal(d(s,'assembler').buffer.moltenPlastic,864);
    assert.equal(d(s,'mvChemicalReactor').buffer.ethylene,48);
  }
  if(name==='07-emerald'){
    assert.deepEqual(['e636','e637','e638','e639','e641','e643'].map(id=>moved(s,id)),[1,20,32,64,64,80000]);
    assert.equal(count(s,'circuitSiliconWafer'),16);
    assert.equal(box(s,'stockB').inventory.emeraldExquisiteGem,1);
    assert(!d(s,'lvSifter').order&&!d(s,'lvOreWasher').order);
  }
  if(name==='07-wafer'){
    assert.deepEqual(['e646','e648','e649','e650','e651','e652'].map(id=>moved(s,id)),[1,1,2,4,4,19600]);
    assert.equal(moved(s,'e637')-moved(a,'e637'),24);
    assert.equal(box(s,'stockA').inventory.circuitChipULPIC,24);
    assert.equal(d(s,'lvLaserEngraver').itemBuffer.in.emeraldLens,1);
    assert.equal(count(s,'circuitSiliconWafer'),14);
    assert(!d(s,'mvCutter').order&&!d(s,'mvCutter').active);
    assert.equal(s.stats.clicks,a.stats.clicks);
    assert(d(s,'dig').nativeMined>d(a,'dig').nativeMined);
    assert(moved(s,'e366')>moved(a,'e366')&&moved(s,'e377')>moved(a,'e377'));
  }
  if(name==='07-mv-assembler'){
    assert.equal(s.history.electricMotorMV,18);
    assert(d(s,'mvAssembler').deployed&&d(s,'mvChemicalReactor').deployed);
    assert.deepEqual(s.networks.map(n=>n.voltage),['LV','MV']);
    assert.equal(moved(s,'e541'),48);
    assert.equal(moved(s,'e555'),40);
    assert.equal(moved(s,'e557'),2592);
  }
  let gas;
  if(name==='08-hatches'){
    assert.equal(moved(s,'e661'),4002);
    assert.equal(d(s,'mvAssembler').buffer.lubricant,2);
    assert.equal(count(s,'hatchEnergyMV'),2);
    assert.equal(count(s,'circuitChipULPIC'),20);
    assert.deepEqual(['e657','e658','e660'].map(delta),[4,10,2]);
  }
  if(name==='08-higher-voltage'){
    assert.equal(d(a,'EBF').type,'electricBlastFurnace');
    assert.equal(d(s,'EBF').structureId,'buildMVBlastFurnace');
    assert.equal(count(s,'hatchEnergyLV'),2);
    assert.equal(count(s,'hatchEnergyMV'),0);
    assert.equal(count(s,'casingCoilCupronickel'),0);
  }
  if(name==='08-gas-shift'){
    const generator=(id,edge)=>{
      const initial=d(a,id),end=d(s,id);
      assert.equal(end.fuelFluid,'sulfuricGas');
      assert(end.energy>0&&end.buffer.sulfuricGas<=16000);
      const consumed=initial.buffer.sulfuricGas+delta(edge)-end.buffer.sulfuricGas;
      assert(consumed>0);
      return {delivered:delta(edge),consumed,generatedEU:consumed*23.75+initial.fluidEnergy.eu-end.fluidEnergy.eu};
    };
    const cycles=d(s,'dig').nativeMined-d(a,'dig').nativeMined;
    const fuel=s.history.sulfuricGas-a.history.sulfuricGas;
    const crude=s.history.oil-a.history.oil;
    gas={cycles,fuel,crude,base:generator('baseGas','e679'),drive:generator('driveGas','e680')};
    assert.equal(fuel,gas.base.delivered+gas.drive.delivered+d(s,'lvDistillery').buffer.sulfuricGas-d(a,'lvDistillery').buffer.sulfuricGas);
    // The drill starts with a blocked output. Account for the exact
    // opening backlog and measured production after the new chest opens.
    assert.equal(total(d(a,'dig').itemBuffer.out),260);
    assert.equal(total(d(s,'dig').itemBuffer.out),0);
    assert.equal(crude,107000);
    assert.equal(fuel,127800);
    assert.equal(cycles,599);
    assert.equal(crude,1000*(d(s,'oilwell').order.done-d(a,'oilwell').order.done));
    assert.equal(fuel,60*(d(s,'lvDistillery').order.done-d(a,'lvDistillery').order.done));
    assert.equal(s.stats.clicks,a.stats.clicks);
    for(const id of ['west','east','north','south','boiler'])assert(d(s,id).paused);
    for(const id of ['dig','lvDistillery','oilwell']){
      const source=s.edges.filter(e=>e.kind==='wire'&&e.to===d(s,id).id);
      assert.deepEqual(source.map(e=>d(s,e.from).label),[id==='dig'?'driveGas':'baseGas']);
    }
  }
  let paired;
  if(name==='08-dual-mine'){
    assert.equal(moved(s,'e729'),80000);
    assert.equal(moved(s,'e726'),8000);
    assert.equal(moved(s,'e727'),8000);
    assert.equal(d(s,'lvChemicalReactor').order.done,3);
    assert.equal(d(s,'lvMacerator').order.remaining,110);
    assert.equal(moved(s,'e730'),0);
  }
  if(name==='08-mine-first'||name==='08-mine-second'){
    const first=name==='08-mine-first';
    assert.equal(seconds,600);
    assert.equal(fee,0);
    assert.equal(s.stats.clicks,a.stats.clicks);
    assert(commands.every(l=>/^(@after 600$|info |flows$|status$|speed$)/.test(l)));
    const cycles=id=>d(s,id).nativeMined-d(a,id).nativeMined;
    const incoming=id=>s.edges.filter(e=>e.from===d(s,id).id&&e.kind==='item').reduce((n,e)=>n+delta(e.id),0);
    paired={lv:cycles('dig'),mv:cycles('deepmine'),lvOut:incoming('dig'),mvOut:incoming('deepmine'),
      ore:delta('e730'),crushed:delta('e510'),crude:delta('e366'),fuel:delta('e679')+delta('e680'),gas:delta('e728')};
    assert.deepEqual([paired.lv,paired.mv,paired.ore,paired.crushed],[75,150,first?94:16,first?58:60]);
    assert(Object.values(paired).every(n=>n>0));
    assert.equal((box(s,'stockB').inventory.ironCrushed||0)-(box(a,'stockB').inventory.ironCrushed||0),paired.crushed);
    assert.equal(d(s,'lvMacerator').itemBuffer.in.ironOre,first?64:50);
    for(const id of ['dig','deepmine']){
      assert.equal(d(s,id).status,'采矿中');
      assert(d(s,id).energy>0);
    }
  }
  if(name==='08-iron-route'){
    assert.deepEqual(['e730','e731','e732'].map(id=>moved(s,id)),[110,220,220]);
    assert.equal(delta('e523'),220);
    assert.equal(box(s,'ingots').inventory.iron,220);
  }
  if(name==='08-control'){
    assert.equal(delta('e519'),32);
    assert.equal(count(s,'circuit'),8);
    assert.equal(count(s,'goodCircuit'),8);
  }
  if(name==='08-mixers'){
    for(const m of ['mvElectrolyzer','mvMixer','mvChemicalBath','lvFormingPress'])assert(d(s,m).deployed);
  }
  if(name==='08-ruby-crush'){
    assert.equal(count(s,'chromeDust'),37);
    assert.equal(count(s,'aluminiumoxideDust'),115);
    assert.equal(moved(s,'e763'),138);
  }
  if(name==='08-garnets'){
    assert.equal(box(s,'lab').inventory.chromeDust,17);
    assert.equal(moved(s,'e774'),192000);
  }
  if(name==='08-kanthal-blend'){
    assert.deepEqual(['e778','e779','e780','e781'].map(id=>moved(s,id)),[95,23,14,132]);
    assert.equal(count(s,'kanthalDust'),132);
    assert.equal(count(s,'lapisDust'),256);
  }
  if(name==='08-alloy-finish'){
    assert.deepEqual(['e792','e794','e795'].map(id=>moved(s,id)),[127,1,128]);
    assert.deepEqual(['e788','e789','e790'].map(id=>moved(s,id)),[32000,16000,16000]);
    for(const k of ['spentA','spentB'])assert.equal(box(s,k).fluids.ic2Hotcoolant,16000);
    assert.equal(count(s,'kanthalHotIngot'),0);
    assert.equal(box(s,'ingots').inventory.kanthal,128);
    assert.equal(count(s,'kanthalDust'),4);
    assert.equal(moved(s,'e793')+moved(s,'e801')-d(s,'EBF').buffer.oxygen,128000);
  }
  if(name==='08-coil-stack'){
    assert.equal(delta('e657'),320);
    assert.equal(delta('e660'),16);
    assert.equal(moved(s,'e814'),2304);
    assert.equal(count(s,'casingCoilKanthal'),16);
    assert.equal(d(s,'EBF').buffer.oxygen,0);
  }
  if(name==='08-reclaim'){
    assert(!d(s,'EBF'));
    for(const [k,n] of Object.entries({ebfController:1,hatchEnergyMV:2,casingCoilCupronickel:16,casingHeatProof:9,
      hatchMaintenance:1,hatchMufflerLV:1,hatchInputBusLV:1,hatchOutputBusLV:1,hatchInputLV:1,hatchOutputLV:1}))
      assert.equal(s.inventory[k],n,k);
  }
  if(name==='08-kanthal'){
    assert.equal(d(s,'EBF').structureId,'buildMVKanthalBlastFurnace');
    assert.equal(count(s,'casingCoilCupronickel'),16);
    for(const k of ['hatchEnergyMV','casingCoilKanthal','ebfController'])assert.equal(count(s,k),0,k);
  }
  if(name==='08-stainless'){
    assert.equal(moved(s,'e825'),16);
    assert.equal(count(s,'stainlessSteel'),16);
    assert.equal(count(s,'stainlessSteelDust'),56);
    assert.equal(count(s,'siliconSGPlate'),4);
  }
  if(name==='08-sapphire'){
    assert.equal(count(s,'rubyLens'),1);
    assert.equal(count(s,'greenSapphireLens'),1);
    assert.equal(moved(s,'e846'),128);
    // The washer uses stored water while the pipe refills.
    assert.equal(moved(s,'e850'),120494);
    assert.equal(moved(s,'e850')+d(a,'lvOreWasher').buffer.water-d(s,'lvOreWasher').buffer.water,128000);
    assert(!d(s,'lvOreWasher').order);
  }
  if(name==='08-chip-room'){
    assert.equal(count(s,'circuitPartsTransistor'),24);
    assert.equal(count(s,'diode'),8);
    assert.equal(moved(s,'e854'),32);
  }
  if(name==='08-logic-laser'){
    assert.equal(count(s,'circuitChipILC'),24);
    assert.equal(count(s,'circuitIntegratedGood'),2);
    assert.equal(moved(s,'e873'),3);
  }
  if(name==='08-advanced'){
    partialS07_S08=groupBalance(s);
    opening=s;
    for(const k of common)manual[k]=0;
    assert.equal(main,25);
    assert.equal(count(s,'advancedCircuit'),2);
    assert.equal(count(s,'circuitChipILC'),20);
    assert.equal(count(s,'circuitChipRam'),92);
    assert.equal(count(s,'circuitPartsTransistor'),16);
    assert.equal(d(s,'lvCircuitAssembler').buffer.moltenSolderingAlloy,72);
    assert.deepEqual(['e871','e872','e873'].map(id=>moved(s,id)),[2,6,6]);
    assert.equal(delta('e519'),2);
    assert.equal(s.stats.clicks,a.stats.clicks);
    for(const k of ['lvCircuitAssembler','mvCutter','mvLaserEngraver'])assert(!d(s,k).active&&!d(s,k).order);
  }
  if(name==='09-contactors'){
    for(const [k,n] of Object.entries({stainlessSteel:72,electrumWire4:48,silverWire2:24}))assert.equal(count(s,k),n,k);
  }
  if(name==='09-insulation'){
    assert.equal(count(s,'silverCable2'),24);
    assert.equal(count(s,'goldCable1'),24);
    assert.equal(moved(s,'e883'),1296);
  }
  if(name==='09-gas-cracking'){
    assert.equal(moved(s,'e889'),8000);
    assert.equal(d(s,'cracking').buffer.ethylene,2400);
    assert.equal(d(s,'mvChemicalReactor').buffer.gas,380);
  }
  if(name==='09-polyethylene'){
    assert.equal(moved(s,'e892'),1296);
    assert.equal(d(s,'assembler').buffer.moltenPlastic,576);
  }
  if(name==='09-housings'){
    assert.equal(count(s,'hullHV'),2);
    assert.equal(d(s,'assembler').buffer.moltenPlastic,0);
  }
  if(name==='09-logic-line'){
    assert.equal(count(s,'advancedCircuit'),6);
    assert.equal(delta('e519'),22);
    assert.equal(s.stats.clicks,a.stats.clicks);
  }
  if(name==='09-extrusion'){
    assert.deepEqual(['e915','e916'].map(k=>moved(s,k)),[16,32]);
  }
  if(name==='09-high-voltage'){
    assert.deepEqual([completed,main,all],[38,26,40]);
    assert.deepEqual(s.networks.map(n=>n.voltage).sort(),['HV','LV','MV']);
    assert.equal(d(s,'peakGas').energy,40000);
    assert.equal(d(s,'peakGas').buffer.gas,12194);
    assert.equal(moved(s,'e922'),12489);
    assert.equal(moved(s,'e922')-d(s,'peakGas').buffer.gas,295);
    assert.equal(s.edges.find(e=>e.id==='e923').to,d(s,'hvAssembler').id);
  }
  if(name==='09-frame-stock'){
    assert.equal(count(s,'blackSteelFrame'),70);
    assert.equal(moved(s,'e825'),220);
    assert.equal(moved(s,'e916'),314);
    assert(!d(s,'EBF').order&&!d(s,'mvExtruder').order);
  }
  if(name==='09-plastic-loop'){
    assert.deepEqual(['e953','e954','e955','e958','e960'].map(k=>moved(s,k)),[45,45,45,36000,10800]);
    assert.equal(count(s,'plastic'),75);
    assert.equal(s.stats.clicks,a.stats.clicks);
    for(const k of ['can','splitter','cracking','mvChemicalReactor','lvFluidSolidifier','lvCompressor'])assert(!d(s,k).order);
  }
  if(name==='09-plascrete'){
    assert.equal(count(s,'blockPlascrete'),69);
    assert.equal(count(s,'blackSteelFrame'),1);
    assert.equal(delta('e660'),69);
    assert.equal(moved(s,'e961'),69);
    assert.equal(moved(s,'e962')-d(s,'mvAssembler').buffer.moltenConcrete,69*144);
  }
  if(name==='09-filter-line'){
    assert.equal(count(s,'itemFilter'),19);
    assert.equal(moved(s,'e965'),19*144);
    assert.equal(moved(s,'e966'),10000);
  }
  if(name==='09-vent-plates'){
    assert.equal(moved(s,'e963'),6823);
    assert.equal(moved(s,'e922'),16295);
    assert.equal(d(s,'peakGas').buffer.gas,16000);
    assert.equal(count(s,'aluminiumPlate'),35);
  }
  if(name==='09-vents'){
    assert.equal(count(s,'itemFilter'),3);
    assert.equal(count(s,'casingVent'),8);
    assert.equal(delta('e660'),8);
    assert.equal(count(s,'ironDoor'),1);
    assert.equal(count(s,'blockPlascrete'),69);
  }
  if(name==='09-chlorination'){
    assert.deepEqual(['e991','e992','e993','e994'].map(k=>moved(s,k)),[96,24,96000,24000]);
    assert.equal(count(s,'siliconSGDust'),24);
    assert.equal(count(s,'saltDust'),count(a,'saltDust'));
  }
  if(name==='09-coolant-line'){
    assert.deepEqual(['e996','e795','e262','e854','e1000'].map(delta),[24,24,30,144,3456]);
    assert.equal(s.history.tinPlate-a.history.tinPlate,6);
    assert.equal(s.history.siliconSGPlate-a.history.siliconSGPlate,24);
    assert.equal(count(s,'circuitPartsTransistor'),144);
    assert.equal(s.stats.clicks,a.stats.clicks);
  }
  if(name==='09-cleanroom'){
    assert.deepEqual([completed,main,all],[39,27,41]);
    const room=d(s,'clean');
    assert.equal(room.cleanliness,10000);
    assert.equal(room.cleanroomOnline,true);
    assert.equal(room.consumedRate,80);
    for(const [key,n] of Object.entries(db.structures.find(x=>x.id==='build_cleanroom').input)){
      if(key!=='machineMultiCleanroom'&&key!=='hatchMaintenance')assert.equal(count(a,key)-count(s,key),n,key);
    }
    assert.equal(s.stats.clicks,a.stats.clicks);
  }
  if(name==='09-mill-feed'){
    assert.equal(moved(s,'e1006'),144);
    assert.equal(count(s,'annealedCopperWire'),224);
    assert.equal(count(s,'annealedCopperFineWire'),256);
  }
  if(name==='09-board-press'){
    assert.equal(count(s,'resistor'),224);
    assert.equal(count(s,'circuitBoard'),56);
    assert.equal(count(s,'phenolicBoard'),36);
  }
  if(name==='09-tube-mill'){
    assert.equal(count(s,'vacuumTube'),112);
    assert.equal(delta('e854'),112);
    assert.equal(moved(s,'e1014'),1008);
    assert.equal(count(s,'solderingAlloy'),131);
  }
  if(name==='09-logic-shop'){
    assert.equal(delta('e519')+delta('e1030'),56);
    assert.equal(count(s,'circuit'),57);
    assert.equal(count(s,'galliumDust'),9);
  }
  if(name==='09-arsenide'){
    assert.equal(count(s,'galliumArsenideDust'),16);
    assert.equal(moved(s,'e1037'),352);
    assert.equal(d(s,'clean').cleanliness,10000);
    // The spill chest now fills before the next expansion. Check the
    // blocked output, then demand full throughput after reconnecting it.
    assert.equal(d(s,'dig').nativeMined-d(a,'dig').nativeMined,292);
    assert.equal(total(d(s,'dig').itemBuffer.out),336);
    assert.equal(d(s,'dig').status,'等待出料');
  }
  if(name==='09-chip-stock'){
    assert.equal(count(s,'circuitChipILC'),50);
    assert.equal(count(s,'circuitChipRam'),178);
  }
  if(name==='09-diode-line'){
    assert.equal(count(s,'circuitIntegratedGood'),24);
    assert.equal(moved(s,'e1057'),4608);
  }
  if(name==='09-advanced-run'){
    assert.equal(count(s,'advancedCircuit'),24);
    assert.equal(count(s,'goodCircuit'),3);
  }
  if(name==='09-circuit-cell'){
    assert.equal(d(s,'mvCircuitAssembler').order.remaining,6);
    assert.equal(moved(s,'e1068'),864);
    assert.equal(d(s,'clean').cleanroomOnline,true);
  }
  if(['09-nickel-watch','09-nickel-continuous'].includes(name)){
    assert.equal(seconds,600);
    assert.equal(fee,0);
    assert.deepEqual(commands.filter(l=>!/^(info |inventory |flows|speed|status)/.test(l)),['@after 600']);
    assert.equal(s.stats.clicks,a.stats.clicks);
    const cycles=d(s,'dig').nativeMined-d(a,'dig').nativeMined;
    assert(cycles>=45&&cycles<=75);
    assert.equal(d(s,'clean').cleanroomOnline,true);
    assert.deepEqual(['e850','e1074','e1075','e1022'].map(delta),[7000,14,7,60]);
    assert.equal(s.history.nickelPurifiedCrushed-a.history.nickelPurifiedCrushed,7);
  }
  if(name==='09-platinum-line'){
    assert.equal(count(s,'platinumBolt'),64);
    assert.equal(s.history.platinumMetallicPowder,108);
    assert(d(s,'dig').nativeMined-d(a,'dig').nativeMined>=Math.floor(seconds/8));
    assert.equal(total(d(s,'dig').itemBuffer.out),0);
  }
  if(name==='09-acid-plant'){
    assert.equal(s.history.nickelPurifiedCrushed,832);
    assert.equal(s.history.platinumMetallicPowder,166);
    assert.equal(count(s,'circuitBoardPlastic'),12);
  }
  if(name==='09-seal-boards'){
    assert.equal(count(s,'circuitBoardPlasticAdvanced'),12);
    assert.equal(count(s,'platinumBolt'),96);
    assert.equal(moved(s,'e1090'),9000);
  }
  if(name==='09-workstations'){
    assert.deepEqual([completed,main,all],[40,27,42]);
    assert.equal(count(s,'circuitEV'),6);
    assert.equal(moved(s,'e1091'),6);
    assert.equal(moved(s,'e1067'),6);
    assert.equal(count(s,'platinumBolt'),0);
  }
  if(name==='09-yard-renewal'){
    const recycled=['e499','e500','e503','e505'];
    for(const id of recycled){
      assert(script('07-wafer.gtos').includes('disconnect '+id));
      assert(!s.edges.some(e=>e.id===id));
    }
    assert.equal(commands.filter(l=>l.startsWith('disconnect ')).length+recycled.length,146);
    assert(s.edges.length<a.edges.length-100);
  }
  if(name==='09-controller-wires'){
    assert.equal(count(s,'enderEyeGem'),1);
    assert.equal(moved(s,'e1118'),1);
    assert(delta('e922')>0);
  }
  if(name==='09-capacitors'){
    assert.equal(count(s,'circuitPartsCapacitor'),48);
    assert.equal(count(s,'circuitEV'),4);
    assert.equal(moved(s,'e1146'),1152);
  }
  if(name==='09-mainframes'){
    assert.deepEqual([completed,main,all],[41,28,43]);
    assert.equal(count(s,'circuitIV'),2);
    assert.equal(moved(s,'e1151'),2);
    assert.equal(moved(s,'e1147'),576);
    assert(delta('e922')>0);
    assert.equal(count(s,'circuitEV'),0);
  }
  if(name==='09-flight-sensors'){
    assert.deepEqual([completed,main,all],[42,28,44]);
    assert.equal(count(s,'sensorHV'),2);
    assert.equal(count(s,'circuitIV'),2);
    assert.equal(d(s,'clean').cleanroomOnline,true);
    assert.equal(d(s,'clean').cleanliness,10000);
  }
  if(name==='10-diamond-line'){
    assert.equal(count(s,'diamondFlawlessGem'),5);
    assert.equal(moved(s,'e1157'),48);
    assert.equal(moved(s,'e1159'),9);
    assert.equal(s.stats.clicks,a.stats.clicks);
  }
  if(name==='10-coolant-cells'){
    assert.equal(count(s,'reactorCoolantNaK1'),5);
    assert.equal(count(s,'steamCell'),16);
    assert.equal(count(s,'garnetYellowLens'),1);
    assert.equal(moved(s,'e1179'),5000);
    assert.equal(moved(s,'e1180'),5000);
  }
  if(name==='10-yellow-wafer'){
    assert.equal(count(s,'circuitSiliconWafer'),13);
    assert.equal(count(s,'circuitWaferLPIC'),3);
    assert.equal(moved(s,'e1193'),1);
  }
  if(name==='10-low-power-chips'){
    assert.equal(moved(s,'e1225'),12);
    assert.equal(count(s,'circuitChipLPIC'),12);
    assert.equal(d(s,'EBF').order.remaining,60);
  }
  if(name==='10-reserve-power'){
    assert(d(s,'deepmine').nativeMined-d(a,'deepmine').nativeMined>1000);
    for(const [id,k] of [['baseGas','sulfuricGas'],['driveGas','sulfuricGas'],['deepGas','gas']])
      assert.equal(d(s,id).buffer[k],16000);
    assert(d(s,'clean').paused);
  }
  if(name==='10-coil-plant'){
    assert.equal(count(s,'hullHV'),5);
    assert.equal(count(s,'hVCoil'),10);
    assert.equal(s.history.energeticAlloy,21);
    assert.equal(s.history.stainlessSteel,243);
  }
  if(name==='10-power-hatches'){
    assert.equal(d(s,'EBF').structureId,'buildMVKanthalBlastFurnace');
    assert.equal(count(s,'hatchEnergyHV'),5);
    assert.equal(count(s,'electricPumpHV'),3);
    assert.equal(count(s,'reactorCoolantNaK1'),0);
    assert.equal(count(s,'circuitChipLPIC'),2);
    assert.equal(d(s,'EBF').buffer.oxygen,0);
    assert(!d(s,'EBF').order);
  }
  if(name==='10-high-furnace'){
    assert.equal(d(s,'EBF').structureId,'build_hvKanthalBlastFurnace');
    assert.equal(count(s,'hatchEnergyHV'),3);
    assert.equal(count(s,'hatchEnergyMV'),2);
    assert.equal(count(s,'electricPumpHV'),3);
    assert(s.edges.some(e=>e.from===d(s,'peakGas').id&&e.to===d(s,'EBF').id&&e.material==='goldCable1'));
    assert.equal(d(s,'EBF').nativeOrderFeed,true);
  }
  if(name==='10-frost-casings'){
    assert.equal(moved(s,'e1266'),27000);
    assert.equal(count(s,'casingFrostProof'),22);
    assert.equal(count(s,'lvHull'),7);
  }
  if(name==='10-platinum-refill'){
    assert(moved(s,'e1274')>0&&moved(s,'e1276')>0);
    assert.equal(moved(s,'e1295'),448);
    assert.equal(count(s,'platinumBolt'),48);
    assert.equal(d(s,'west').buffer.water,16000);
  }
  if(name==='10-cold-controllers'){
    assert.equal(d(s,'clean').cleanliness,10000);
    assert.equal(moved(s,'e1326'),432);
    assert.equal(count(s,'circuitEV'),3);
    for(const k of ['hatchInputBusLV','hatchOutputBusLV'])assert.equal(count(s,k),2);
  }
  if(name==='10-shell-steel'){
    assert.equal(moved(s,'e1337')+moved(s,'e1338'),121000);
    assert.equal(d(s,'EBF').buffer.oxygen,5000);
    assert(!d(s,'EBF').order);
  }
  if(name==='10-shell-line'){
    assert.equal(count(s,'steelMultiCasing'),21);
    assert.equal(count(s,'reinforcedStone'),3);
    assert.equal(moved(s,'e1340'),3);
    assert.equal(moved(s,'e1341'),2304);
  }
  if(name==='10-imploder'){
    for(const [id,structure] of [['EBF','build_hvKanthalBlastFurnace'],['imploder','build_implosionCompressor'],['freezer','build_vacuumFreezer']]){
      assert.equal(d(s,id).structureId,structure);
      assert(s.edges.some(e=>e.from===d(s,'peakGas').id&&e.to===d(s,id).id&&e.material==='goldCable1'));
    }
    assert.equal(count(s,'hatchEnergyHV'),1);
  }
  if(name==='10-lava-pump'){
    assert.equal(moved(s,'e1349'),20000);
    assert.equal(count(s,'aluminiumPlate'),159);
    assert.notEqual(d(s,'oilwell').id,d(s,'lavaPump').id);
    assert.equal(d(s,'oilwell').order.recipe,'lv_pump_oil');
    assert(!d(s,'lavaPump').order);
  }
  if(name==='10-tools-stock'){
    assert.equal(moved(s,'e1352'),19000);
    assert.equal(d(s,'lvOreWasher').buffer.water,16000);
    assert.equal(moved(s,'e1356'),96);
    assert(!d(s,'mvElectrolyzer').order);
  }
  if(name==='10-relay-ports'){
    for(const k of ['hatchInputBusLV','hatchOutputBusLV','hatchInputLV','hatchOutputLV','hatchMaintenance'])assert.equal(count(s,k),1);
    assert.equal(count(s,'hatchEnergyHV'),1);
  }
  if(name==='10-reclaim-gas'){
    assert.deepEqual(['e1420','e1421'].map(k=>moved(s,k)),[36000,72000]);
    assert.equal(count(s,'methaneCell'),18);
    assert.equal(count(s,'cryoliteDust'),69);
  }
  if(name==='10-chlorine-loop'){
    assert.deepEqual(['e1429','e1430','e1431'].map(k=>moved(s,k)),[57000,54000,54000]);
    assert.equal(count(s,'chloroformCell'),18);
    assert.equal(s.history.hydrogenCell-a.history.hydrogenCell,54);
    assert.equal(box(s,'parts').inventory.hydrogenCell,54);
    const used=s.history.hydricSulfideCell-a.history.hydricSulfideCell;
    assert.equal(used,1);
    assert.equal(d(s,'purifier').itemBuffer.in.hydrogenCell+2*used,d(a,'purifier').itemBuffer.in.hydrogenCell);
  }
  if(name==='10-inert-shells'){
    assert.deepEqual(['e1436','e1437','e1438'].map(k=>moved(s,k)),[9000,150000,3888]);
    assert.equal(count(s,'casingChemicallyInert'),18);
  }
  if(name==='10-large-reactor'){
    assert.equal(moved(s,'e1459'),4608);
    assert.equal(moved(s,'e1435'),41);
    assert.equal(d(s,'LCR').structureId,'build_largeChemicalReactor');
    for(const k of ['LCR','freezer','EBF','imploder'])assert(s.edges.some(e=>e.from===d(s,'peakGas').id&&e.to===d(s,k).id&&e.material==='goldCable1'));
    assert.equal(count(s,'hatchEnergyHV'),0);
  }
  if(name==='10-heavy-shift'){
    assert.equal(moved(s,'e1480'),192000);
    assert.equal(moved(s,'e1481'),76800);
    assert.equal(moved(s,'e1485'),48000);
    assert.equal(count(s,'gelledToluene'),768);
    assert.equal(d(s,'LCR').buffer.hydricSulfide,24000);
    assert(!d(s,'castShop').order);
  }
  if(name==='10-lava-oxygen'){
    assert.deepEqual(['e1513','e1514','e1515','e1486'].map(k=>moved(s,k)),[131000,81,144000,24000]);
    assert.equal(moved(s,'e1514')+d(s,'quench').itemBuffer.out.obsidian,131);
    assert.equal(d(s,'LCR').buffer.oxygen,72000);
    assert.equal(d(s,'LCR').buffer.sulfuricAcid,24000);
    for(const id of ['LCR','quench','lavaPump','lvMacerator','mvElectrolyzer','can'])assert(!d(s,id).order,id);
  }
  if(name==='10-charge-stock'){
    assert.equal(box(s,'alloys').inventory.tnt,192);
    assert.equal(count(s,'gelledToluene'),0);
  }
  if(name==='10-first-blanks'){
    assert.equal(moved(s,'e1526'),108);
    assert.equal(moved(s,'e1527'),36);
    assert.equal(moved(s,'e1344'),36);
    assert.equal(moved(s,'e1518'),72);
    assert.equal(moved(s,'e1345'),72);
    for(const n of [8,9,10])assert.equal(box(s,'alloys').inventory['mod_GalacticraftCore_item_basicItem_'+n],12);
  }
  if(name==='10-first-plates'){
    assert.deepEqual([completed,main,all],[43,29,45]);
    assert(!commands.some(l=>/^(?:put|transfer|take|stash|unload|refill|pour|craft) /.test(l)));
    for(const [id,n] of Object.entries({e1528:864,e1529:36,e1387:6,e926:12,e1344:12,e1518:96,e1345:24}))
      assert.equal(moved(s,id)-moved(a,id),n,id);
    for(const k of ['heavyDutyPlateT1','stainlessSteelTinyDust'])assert.equal(box(s,'alloys').inventory[k],12);
    assert.equal(box(s,'alloys').inventory.tnt,24);
    for(const id of ['mvFluidExtractor','hvAssembler','imploder'])assert(!d(s,id).order,id);
  }
  if(['10-second-plates','10-lunar-plates'].includes(name)){
    const n=name==='10-second-plates'?12:13;
    assert(!commands.some(l=>/^(?:put|transfer|take|stash|unload|refill|pour|craft) /.test(l)));
    for(const [id,q] of Object.entries({e1526:9*n,e1527:3*n,e1529:3*n,e926:n,e1344:4*n,e1518:14*n,e1345:8*n}))
      assert.equal(moved(s,id)-moved(a,id),q,id);
    assert.equal(moved(s,'e1528')-moved(a,'e1528')+d(a,'hvAssembler').buffer.moltenStainlessSteel-d(s,'hvAssembler').buffer.moltenStainlessSteel,72*n);
    for(const k of ['heavyDutyPlateT1','stainlessSteelTinyDust'])
      assert.equal(box(s,'alloys').inventory[k]-box(a,'alloys').inventory[k],n);
    for(const id of ['mvBender','mvFluidExtractor','hvAssembler','imploder'])assert(!d(s,id).order,id);
  }
  if(name==='10-lunar-plates'){
    assert.deepEqual([completed,main,all],[43,29,45]);
    assert.equal(box(s,'alloys').inventory.heavyDutyPlateT1,37);
    assert.equal(box(s,'alloys').inventory.tnt,58);
    assert.equal(box(s,'alloys').inventory.darkAshTinyDust,111);
    assert.equal(box(s,'alloys').inventory.stainlessSteelTinyDust,37);
    for(const [id,q] of Object.entries({e1526:333,e1527:111,e1528:2736,e1529:111,e1344:148,e1345:296,e1387:19,e1518:518,e1480:576000,e1481:230400,e1465:576}))
      assert.equal(moved(s,id),q,id);
    assert.equal(d(s,'hvAssembler').buffer.moltenStainlessSteel,72);
  }
  if(name==='11-propulsion-batch'){
    assert.equal(moved(s,'e1465'),736);
    assert.equal(box(s,'alloys').inventory.tnt,218);
    assert.equal(count(s,'gelledToluene'),0);
  }
  if(name==='11-pad-steel'){
    assert.equal(moved(s,'e1646'),192000);
    assert.equal(count(s,'steelPlate'),192);
    assert(!d(s,'EBF').order);
    assert(!d(s,'mvElectrolyzer').order);
  }
  if(name==='11-pad'){
    assert.deepEqual([completed,main,all],[44,29,46]);
    assert.deepEqual(['launchPad','rocketEngine','heavyDutyPlateT1','tnt'].map(k=>count(s,k)),[9,2,13,2]);
  }
  if(name==='11-locker'){
    const sealed=box(s,'sealed').id;
    const values=t=>Array.from(t.containers).filter(c=>c.storage===sealed&&c.content)
      .map(c=>[c.id,c.type,c.content.id,c.content.n]).sort();
    assert.equal(values(s).length,29);
    assert.deepEqual(values(game.state),values(s));
    for(const [id] of values(s)){
      const old=a.containers.find(c=>c.id===id);
      assert.equal(old.storage,'inventory');
      assert.deepEqual(s.containers.find(c=>c.id===id).content,old.content);
    }
  }
  if(name==='11-stars'){
    assert.equal(fee,45*12);
    assert.equal(s.tools.tconSteelSword,705);
    assert.equal(count(s,'netherStar'),9);
  }
  if(name==='11-avionics-wafer')
    assert.deepEqual(['circuitPartsTransistor','circuitChipRam','circuitChipILC'].map(k=>count(s,k)),[84,88,40]);
  if(name==='11-workstations'){
    assert.deepEqual(['circuitEV','circuitIV'].map(k=>count(s,k)),[3,2]);
    assert.equal(moved(s,'e1775'),432);
    assert.equal(d(s,'clean').cleanliness,10000);
  }
  if(name==='11-robot-arms')
    assert.deepEqual(['mod_GalaxySpace_item_RobotArm_0','emitterHV','advancedCircuit'].map(k=>count(s,k)),[3,1,1]);
  if(name==='11-controller'){
    assert.equal(moved(s,'e1795'),576);
    assert.equal(count(s,'rocketControlComputerT1'),1);
    assert.equal(count(s,'heavyDutyPlateT1'),12);
    assert.equal(d(s,'clean').cleanliness,10000);
  }
  if(name==='11-nasa'){
    assert(d(s,'nasaWorkbench').deployed);
    assert.deepEqual([completed,main,all],[46,30,48]);
    assert.equal(count(s,'landerModule'),1);
  }
  if(name==='11-rocket'){
    assert.deepEqual([completed,main,all],[48,31,50]);
    assert.equal(s.devices.filter(m=>m.type==='rocket'&&!m.deployed&&m.storage==='inventory').length,1);
    assert.deepEqual(['launchPad','heavyDutyPlateT1','rocketEngine','landerModule'].map(k=>count(s,k)),[9,0,0,0]);
  }
  if(name==='11-fuel'){
    assert.deepEqual([completed,main,all],[49,32,51]);
    assert.equal(moved(s,'e1841'),10000);
    assert.equal(box(s,'propellant').fluids.nitroFuel,10000);
  }
  if(name==='11-watch'||name==='11-watch-reload'){
    assert.deepEqual(commands.filter(l=>l.startsWith('@after ')),['@after 600']);
    assert(commands.every(l=>/^(@after|info|inventory|flows|space|status|speed)\b/.test(l)));
    assert.equal(s.stats.clicks,a.stats.clicks);
    assert.deepEqual(['dig','deepmine'].map(k=>d(s,k).nativeMined-d(a,k).nativeMined),[75,150]);
    assert.deepEqual(['e845','e1846','e732','e512','e523'].map(delta),[30,60,60,60,60]);
    assert.equal(d(s,'oilStill').order.done-d(a,'oilStill').order.done,200);
    assert.equal(delta('e1844')+delta('e1845'),6000);
  }
  if(['11-ready-to-launch','11-countdown','11-ascent','11-moon'].includes(name)){
    const [phase,countdown,ticks,height,fuel]=({
      '11-ready-to-launch':['idle',0,0,64,1000],
      '11-countdown':['countdown',220,0,64,1000],
      '11-ascent':['ascent',0,1200,1189.5,600],
      '11-moon':['landed',0,1211,1200.5,597],
    })[name];
    assert.equal(box(s,'propellant').fluids.nitroFuel,9000);
    for(const flight of [s.space,game.state.space]){
      assert.deepEqual([flight.phase,flight.countdown,flight.ticks,flight.height,flight.fuel],[phase,countdown,ticks,height,fuel]);
      assert(flight.padInstalled&&flight.rocketInstalled);
      assert.equal(flight.moonLanded,name==='11-moon');
    }
    assert.deepEqual([completed,main,all],name==='11-moon'?[51,34,53]:[50,33,52]);
  }
  if(name==='07-antimony'){
    assert.deepEqual(['e509','e510','e511','e512','e513','e514'].map(id=>moved(s,id)),[4,16,8,8,5,45]);
    assert.equal(d(s,'lvElectricFurnace').itemBuffer.out.antimony,3);
  }
  if(name==='07-circuit-line'){
    assert.equal(moved(s,'e528'),4032);
    assert.equal(moved(s,'e519'),48);
    assert.equal(d(s,'lvCircuitAssembler').buffer.moltenSolderingAlloy,576);
  }
  if(name==='07-quality-line'){
    assert.equal(s.history.goodCircuit-a.history.goodCircuit,8);
    assert.equal(moved(s,'e519'),56);
    assert.equal(moved(s,'e520'),16);
    assert.equal(d(s,'lvCircuitAssembler').buffer.moltenSolderingAlloy,0);
    assert.equal(d(s,'dig').status,'采矿中');
  }
  if(name==='07-resistors'){
    assert.equal(moved(s,'e490'),10400);
    assert.equal(d(s,'assembler').buffer.glue,32);
    assert.equal(s.history.resistor-a.history.resistor,96);
    assert.equal(s.history.circuitBoard-a.history.circuitBoard,48);
    assert.equal(moved(s,'e489'),48);
    assert(!d(s,'brickBlast').order);
  }
  copyFileSync(file,resolve(dir,name+'.json'));
  report.push({name,compared,completed,main,all,lines:commands.length,fee,seconds,elapsed:s.environment.elapsed,
    clicks:s.stats.clicks-a.stats.clicks,audit,mining,steel,smelting,coil,filteredSteel,oil,metal,polymer,mv,gas,paired});
  a=s;
  console.log(name,completed,main,all,s.environment.elapsed);
  if(name===through)break;
}
write('preflight-report',{version,anchor,through,profile:'gtos-dev',clock:'synthetic',releaseEvidence:false,partialS05,partialS05_S06:partialS05_S06??(opening?groupBalance(a):undefined),partialS07_S08:partialS07_S08??(partialS05_S06?groupBalance(a):undefined),partialS09_S11:partialS07_S08?groupBalance(a):undefined,report});
