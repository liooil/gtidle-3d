// Read-only development oracle. It never opens an external save or launches the game bundle from the EXE.
import {strict as assert} from 'node:assert';
import {spawnSync} from 'node:child_process';
import {readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {workshop} from './workshop-audit.mjs';
import {bootGtIdle} from '../scripts/simulate-save.mjs';

const root=resolve('native/acceptance/release');
const exe=resolve('native/target/release/gtidle-test'+(process.platform==='win32'?'.exe':''));
const read=path=>readFileSync(path,'utf8');
const files=readdirSync(root).filter(name=>/^\d\d-[a-z-]+\.json$/.test(name)).map(name=>{
  const file=resolve(root,name);
  const raw=read(file);
  return {name:name.slice(0,-5),file,raw,state:JSON.parse(raw)};
}).sort((a,b)=>a.state.timeBottle.seenAt-b.state.timeBottle.seenAt);
assert.equal(files[0].name,'01-furnace');
const {game,version}=bootGtIdle({seed:18,now:files.at(-1).state.timeBottle.seenAt});
assert.equal(version,'0.13.12');
const plan=read('native/examples/normal/route.txt').split(/\r?\n/).map(l=>l.trim())
  .filter(l=>l&&!l.startsWith('#')).map(l=>l.split(/\s+/));
let previous,previousName;
const report=[];
for(const {name,file,raw,state:s} of files){
  assert.equal(s.mode,'demo');
  assert(!s.jobs.some(j=>j.freeInputs));
  const {seconds,rate,totalOffline,seenAt}=s.timeBottle;
  assert(seconds>=0&&seconds<=totalOffline&&rate===1);
  const script=name.replace(/-queued$/,'');
  let commands=read(resolve('native/examples/normal',script+'.gtos')).split(/\r?\n/);
  // The reboot interrupted this script just before line 14.
  if(name==='02-masonry-queued')commands=commands.slice(0,13);
  if(name==='02-masonry')commands=commands.slice(13);
  commands=commands.map(l=>l.trim()).filter(l=>l&&!l.startsWith('#'));
  assert(!commands.some(l=>/^\/?(clock|wait|time|tp|give|weather|date|wind)\b/i.test(l)),name);
  const runs=commands.reduce((n,l)=>n+Number(/^@after (\d+)$/.exec(l)?.[1]||0),0);
  assert(!commands.some(l=>/^speed\s+on/.test(l)),name);
  assert.equal(s.environment.elapsed-(previous?.environment.elapsed||0),runs,name);
  const income=totalOffline-(previous?.timeBottle.totalOffline||0);
  if(previous)assert((income+runs)*1000<=seenAt-previous.timeBottle.seenAt+10,name);
  const charged=income+(previous?.timeBottle.seconds||0)-seconds;
  assert(charged>=0,name);
  game.inspectSave(raw);
  game.importSave(raw);
  const {completed,total,nodes}=game.progression();
  const main=nodes.filter(n=>n.main);
  assert.deepEqual([total,main.length,nodes.length],[51,34,64]);
  const counts=[completed,main.filter(n=>n.done).length,nodes.filter(n=>n.done).length];
  if(name==='02-repair-stock'){
    assert.deepEqual(counts,[11,9,11]);
    assert(main.filter(n=>n.done).some(n=>n.id==='diamond'));
    assert(s.devices.some(d=>d.type==='smeltery'&&d.deployed));
    for(const k of ['tconIronPick','hammer','file','probe'])assert(s.tools[k]>0,k);
    assert.equal(s.containers.find(c=>c.label==='warehouse').inventory.iron,1);
    assert.equal(game.count('diamond'),2);
    assert.equal(game.count('tinOre'),1);
  }
  if(name==='03-bronze'){
    assert.deepEqual(counts,[12,10,12]);
    assert(main.some(n=>n.id==='bronze'&&n.done));
    assert.equal(game.count('bronzeHull'),1);
    assert.equal(game.count('pipe'),6);
    assert(s.tools.tconBronzePick>0 && s.tools.wrench>0);
  }
  if(name==='03-rod'){
    assert.deepEqual(counts,[13,10,13]);
    assert(nodes.some(n=>n.id==='metal-parts'&&n.done));
  }
  if(name==='03-firebox-metal'){
    assert.deepEqual(counts,[14,11,14]);
    assert(s.devices.some(d=>d.deployed&&d.type==='boiler'));
    assert.equal(game.count('pipe'),6);
  }
  // The release boiler is empty until its first RC connection. Count actual
  // inlet flow separately from water already consumed by the boiler.
  let boilerWater,workshopSteam;
  const boiler=s.devices.find(d=>d.type==='boiler'&&d.deployed);
  if(boiler){
    const supply=s.edges.find(e=>e.id==='e64'&&e.to===boiler.id&&e.fluid==='water');
    const collector=s.devices.find(d=>d.type==='collector'&&d.id===supply?.from);
    if(name==='03-collector'){
      assert(collector?.deployed);
      assert.equal(supply.nativeMoved,600);
      assert.equal(boiler.buffer.water,600);
      assert.equal(previous.devices.find(d=>d.id===boiler.id).buffer.water,0);
    }
    if(collector?.deployed){
      const delivered=supply.nativeMoved??0;
      const before=previous.devices.find(d=>d.id===boiler.id)?.buffer.water||0;
      const delta=delivered-(previous.edges.find(e=>e.id==='e64')?.nativeMoved??0);
      const soleSource=s.edges.filter(e=>e.to===boiler.id&&e.fluid==='water').length===1 &&
        !commands.some(l=>{
          const [cmd,target,unit]=l.split(/\s+/);
          if(['put','refill'].includes(cmd)&&[boiler.id,'boiler'].includes(target)&&
            ['coal','charcoal','coke','diamond'].includes(unit))return false;
          return /^(?:pour|cell|refill|put|disconnect|dismantle|connect)$/.test(cmd)&&
            l.split(/\s+/).some(token=>['boiler',boiler.id,'e64'].includes(token))&&
            !(cmd==='connect'&&(l.includes('fluid=steam')||l==='connect collector boiler pipe fluid=water'));
        });
      const consumed=before+delta-boiler.buffer.water;
      boilerWater={collectorIn:delta,end:boiler.buffer.water,
        consumed:soleSource&&consumed>=0?consumed:null};
      if(name==='03-collector')assert.equal(boilerWater.consumed,0);
      if(/^03-workshop-(alloy|stock|casting|refill|pipes)$/.test(name)){
        assert(soleSource,name);
        assert.equal(boilerWater.collectorIn,boilerWater.consumed,name);
        const line=s.edges.find(e=>e.id==='e73'&&e.from===boiler.id&&e.fluid==='steam');
        const smelter=s.devices.find(d=>d.type==='smelter'&&d.id===line.to);
        assert(!smelter.order&&!smelter.active,name);
        const oldTank=d=>previous.devices.find(x=>x.id===d.id)?.buffer.steam||0;
        const inlet=line.nativeMoved-(previous.edges.find(e=>e.id===line.id)?.nativeMoved||0);
        const used=inlet+oldTank(smelter)-smelter.buffer.steam;
        const batches=({alloy:12,casting:8,pipes:9})[name.split('-').at(-1)]||0;
        const generated=inlet+boiler.buffer.steam-oldTank(boiler);
        assert.equal(used,batches*(name.endsWith('-alloy')?3200:12800),name);
        // One water mB pays for 160 steam mB. The unused entitlement survives saving.
        const creditIn=previous.devices.find(d=>d.id===boiler.id)?.boilerWaterCredit||0;
        const creditOut=boiler.boilerWaterCredit||0;
        assert(creditOut>=0&&creditOut<160);
        assert.equal(generated+creditOut,160*boilerWater.consumed+creditIn,name);
        workshopSteam={batches,generated,inlet,used,creditIn,creditOut};
      }
      if(name==='03-workshop-alloy'){
        const smelter=s.devices.find(d=>d.type==='smelter'&&d.deployed);
        const steam=s.edges.find(e=>e.from===boiler.id&&e.to===smelter.id&&e.fluid==='steam');
        const delivered=steam.nativeMoved-(previous.edges.find(e=>e.id===steam.id)?.nativeMoved||0);
        assert.equal(game.count('redAlloy'),12);
        assert.equal(boilerWater.consumed,303);
        assert.equal(boilerWater.collectorIn,boilerWater.consumed);
        assert.equal(delivered,12*3200+smelter.buffer.steam);
        assert.equal(boilerWater.consumed*160,delivered+boiler.buffer.steam);
      }
    }
  }
  const check=spawnSync(exe,[file,'--read-only','-c','status'],{env:{...process.env,PATH:''},cwd:root,encoding:'utf8'});
  assert.equal(check.status,0,check.stderr);
  assert.equal(read(file),raw);
  for(const [i,denominator] of [51,34,64].entries())assert(check.stdout.includes(counts[i]+'/'+denominator),name);
  const moonLanded=!!game.state.space?.moonLanded;
  assert(check.stdout.includes('moonLanded='+moonLanded));
  const step=plan.findIndex(row=>row[0]===name);
  let workshopAudit;
  if(step>0){
    assert.equal(previousName,plan[step-1][0],name);
    assert.equal(charged,Number(plan[step][1]),name);
    assert.equal(runs,Number(plan[step][2]),name);
    const stdout=read(resolve(root,name+'.log'));
    const debits=[...stdout.matchAll(/耗瓶 (\d+) 秒/g)].reduce((a,m)=>a+Number(m[1]),0);
    assert.equal(debits,charged,name);
    if(step<=plan.findIndex(row=>row[0]==='04-circuit')){
      workshopAudit=workshop(name,commands,previous,s);
      assert.equal(workshopAudit.consumed,boilerWater.consumed);
    }
  }
  previousName=name;
  report.push({name,lines:commands.length,gameSeconds:runs,offline:income,charged,remaining:seconds,
    clicks:s.stats.clicks-(previous?.stats.clicks||0),completed,main:counts[1],all:counts[2],moonLanded,boilerWater,workshopSteam,workshopAudit});
  previous=s;
}
const sum=k=>report.reduce((a,r)=>a+r[k],0);
const summary={version,profile:'release',clock:'wall',snapshots:report.length,lines:sum('lines'),gameSeconds:sum('gameSeconds'),
  offline:sum('offline'),charged:sum('charged'),clicks:sum('clicks'),last:report.at(-1)};
console.log(summary);
if(process.argv[2])writeFileSync(process.argv[2],JSON.stringify({summary,report},null,2)+'\n',{flag:'wx'});
