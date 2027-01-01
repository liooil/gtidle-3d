// Development-only interoperability tests. Run against generated saves only.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { inflateSync } from 'node:zlib';
import { bootPre2, buildId, hash } from './pre2-core.mjs';

const [web, binary = 'native/target/release/gtidle-test' + (process.platform==='win32'?'.exe':'')] = process.argv.slice(2);
const {game:g, catalog, defs, version} = bootPre2(web);
const read = name => JSON.parse(inflateSync(readFileSync('native/data/pre2/'+name+'.z')));
const db=read('gtos'), factory=read('t2-catalog');
for (const data of [db,factory]) {
  assert.equal(data.version,version);
  assert.equal(data.buildId,buildId);
  assert.deepEqual(Object.keys(data.items), Object.keys(catalog.items));
}
assert.deepEqual(Object.keys(db.recipes),Array.from(defs.RECIPES,r=>r.id));
assert.deepEqual(db.structures.map(s=>s.id),Array.from(defs.STRUCTURES.filter(s=>!s.blocked&&!s.retiredStructure),s=>s.id));
assert.deepEqual(db.milestones.map(m=>m.id),Array.from(defs.MILESTONES,m=>m.id));
assert.deepEqual(Object.keys(db.dims),Array.from(g.dimensions(),d=>d.id));
assert.equal(db.elevator.total,g.orbitElevatorInfo().total);
assert.equal(factory.grid.devices.spaceElevator.cell.inV,g.electricDeviceInfo({type:'spaceElevator'}).inputVoltage);
assert.equal(factory.grid.devices.purificationClarifier,undefined);
assert.deepEqual(db.routes, JSON.parse(JSON.stringify(defs.ORBIT.routes)));
console.log('PASS pre2 identity, catalogs, dimensions, routes, tower and passive units');
const dir=mkdtempSync(join(tmpdir(),'GTIdle-pre2-'));
const file=join(dir,'新巨像.json');
const raw=()=>readFileSync(file,'utf8');
const put=s=>writeFileSync(file,JSON.stringify(s));
function cli(ok,...args){
  const result=spawnSync(resolve(binary),[file,...args],{cwd:dir,env:{...process.env,PATH:''},encoding:'utf8',timeout:60000});
  assert.ifError(result.error);
  assert.equal(result.status,ok?0:1,args.join(' ')+'\n'+result.stderr+'\n'+result.stdout.slice(-500));
  return result.stdout+result.stderr;
}
function checked(){
  const state=JSON.parse(raw());
  const inspected=g.inspectSave(raw()).state;
  assert.equal(inspected.uid,state.uid);
  assert.equal(inspected.mode,state.mode);
  return state;
}
function fresh(){
  g.reset();
  const s=g.state;
  s.timeBottle.seenAt=4102444800000;
  return s;
}
function progress(){
  g.importSave(raw());
  const p=g.progression();
  const output=cli(true,'--read-only','-c','progress');
  assert.ok(output.includes('官方进度 '+p.completed+'/'+p.total));
  if(p.next)assert.ok(output.includes('下一目标 '+p.next.id+' '));
  const lines=output.trim().split('\n').slice(1);
  assert.equal(lines.length,p.nodes.length);
  for (const [i,m] of p.nodes.entries()) {
    assert.equal(lines[i].startsWith('✓'),m.done,m.id);
  }
}
try{
  const pin=join(dir,'build-id.txt'), altered=join(dir,'content.js');
  writeFileSync(pin,'wrong');
  assert.throws(()=>bootPre2(dir),/build-id/);
  writeFileSync(pin,buildId);
  writeFileSync(altered,'// different content under same build-id');
  assert.throws(()=>bootPre2(dir),/content.js SHA-256/);
  unlinkSync(pin);unlinkSync(altered);
  console.log('PASS rejected wrong build-id and mismatched content before evaluating it');
  cli(true,'--new','--seed','18','-c','status\ngather forest 1\ncollect forest log 2\ncollect river flint 3\ncraft bench\ndeploy bench\nsave');
  let s=checked();
  assert.equal(s.inventory.flint,1);
  assert.equal(s.devices[0].type,'bench');
  assert.ok(s.nativeStarter<800);
  progress();
  console.log('PASS CLI new, gather, flint drop, bench and 205 progression checks via Game.importSave');
  const original=fresh();
  original.timeBottle.seconds=150;
  original.inventory.flint=2;
  g.gather('overworld','forest','hand');
  writeFileSync(file,g.exportSave());
  cli(true,'-c','collect forest log 2\ncraft bench\ndeploy bench\nsave');
  s=checked();
  assert.equal(s.devices[0].deployed,true);
  assert.equal(s.nativeStarter,undefined);
  assert.ok(s.timeBottle.seconds<150);
  console.log('PASS native Game export → CLI → Game.inspectSave, no new starter credit');
  g.sandbox();
  writeFileSync(file,g.exportSave());
  const before=hash(raw());
  assert.match(cli(true,'--read-only','-c','status\nspace\nelevator'),/sandbox/);
  assert.equal(hash(raw()),before);
  console.log('PASS unedited Game.sandbox() read-only');
  const industry=fresh();
  industry.mode='sandbox';
  industry.timeBottle.seconds=2.5;
  writeFileSync(file,g.exportSave());
  cli(true,'-c','give bench\ndeploy bench\ncraft ae_meController_hand\ndeploy meController\ngive machineEVAlloySmelter\ndeploy machineEVAlloySmelter name=alloy\nconfig alloy overclock=off\norder alloy orbit_bridge_silver');
  s=checked();
  const ev=s.devices[2];
  s.mode='demo';
  ev.energy=800;
  ev.itemBuffer.in={silver:1,electrotineDust:4};
  put(s);
  g.importSave(raw());
  for(let i=0;i<50;i++)g.tick(0.05);
  cli(true,'-c','speed on');
  s=checked();
  assert.equal(s.devices[2].itemBuffer.out.blueAlloy,1);
  assert.equal(s.devices[2].itemBuffer.out.blueAlloy,g.state.devices[2].itemBuffer.out.blueAlloy);
  assert.equal(s.devices[2].energy,g.state.devices[2].energy);
  console.log('PASS ME controller craft/deploy and EV alloy smelting, 50 ticks / 800 EU');
  const flight=fresh();
  flight.orbit.stock={rocket:1,launchPad:9,nitroFuel:2500};
  flight.timeBottle.seconds=20.05;
  writeFileSync(file,g.exportSave());
  for (const op of ['deploy-pad','deploy-rocket','fuel'])g.assembleSpace(op);
  g.launchMoon();
  cli(true,'-c','deploy-pad\ndeploy-rocket\nfuel\nlaunch');
  s=checked();
  assert.deepEqual(s.space,JSON.parse(JSON.stringify(g.state.space)));
  assert.deepEqual(s.quests.spaceInstalled,{launchPad:true,rocket:true});
  assert.deepEqual(s.orbit.stock,{});
  for(let i=0;i<401;i++)g.tick(0.05);
  cli(true,'-c','speed on');
  s=checked();
  assert.deepEqual(s.space,JSON.parse(JSON.stringify(g.state.space)));
  s.timeBottle.seconds=60.5;
  put(s);
  cli(true,'-c','speed on\ndungeon');
  for(let i=0;i<1210;i++)g.tick(0.05);
  g.exploreSpaceDungeon();
  s=checked();
  assert.deepEqual(s.space,JSON.parse(JSON.stringify(g.state.space)));
  assert.equal(s.orbit.playerPlanet,'moon');
  assert.equal(s.inventory.rocketSchematic2,1);
  assert.match(cli(true,'--read-only','-c','pools'),/vein_moon/);
  cli(false,'-c','dim overworld');
  progress();
  console.log('PASS Game.assembleSpace, launchMoon, 401 + 1210 ticks, moon dungeon, progress');
  const tower=fresh();
  tower.mode='sandbox';
  tower.timeBottle.seconds=0.1;
  writeFileSync(file,g.exportSave());
  g.orbitElevator('deliver');
  const id=g.orbitElevator('build');
  g.orbitElevator('test');
  const machine=g.state.devices.find(d=>d.id===id);
  machine.energy=db.elevator.eut;
  g.tick(0.05);g.tick(0.05);
  cli(true,'-c','elevator deliver\nelevator build\nelevator test');
  s=checked();
  s.devices[0].energy=db.elevator.eut;
  put(s);
  cli(true,'-c','speed on');
  s=checked();
  assert.equal(s.orbit.trial.elapsed,0.05);
  assert.equal(s.orbit.trial.elapsed,g.state.orbit.trial.elapsed);
  assert.equal(s.devices[0].energy,machine.energy);
  assert.equal(s.orbit.online,false);
  console.log('PASS Game.orbitElevator delivery, construction, 1 paid tick + 1 stalled tick');

  // A returned demo player with a stocked workshop. Refill the UV cell
  // between saves, never above its real capacity. No simulated return trip.
  const home=fresh();
  Object.assign(g.spaceState(),{moonLanded:true,landed:{moon:true}});
  home.quests.moonLanding=true;
  home.visited.push('moon');
  home.orbit.stock={...db.elevator.bill};
  writeFileSync(file,g.exportSave());
  for (const op of ['deliver','refund','deliver','build','test'])g.orbitElevator(op);
  cli(true,'-c','elevator deliver\nelevator refund\nelevator deliver\nelevator build\nelevator test');
  s=checked();
  assert.deepEqual(s.orbit.stock,{});
  assert.deepEqual(s.orbit.site,{});
  const lift=g.state.devices.find(d=>d.type==='spaceElevator');
  const {seconds,eut}=db.elevator;
  const interval=seconds/10;
  assert.ok(interval*20*eut<=g.energyCapacity(lift));
  for(let batch=0;batch<10;batch++){
    lift.energy=s.devices[0].energy=interval*20*eut;
    s.timeBottle.seconds=interval;
    s.timeBottle.seenAt=4102444800000;
    put(s);
    for(let i=0;i<interval*20;i++)g.tick(0.05);
    cli(true,'-c','speed on');
    s=checked();
    assert.ok(Math.abs(s.devices[0].energy-lift.energy)<1e-5);
    assert.equal(s.orbit.trial?.elapsed,g.state.orbit.trial?.elapsed);
    assert.equal(s.orbit.online,g.state.orbit.online);
  }
  assert.ok(s.orbit.online && s.orbit.wonAt>0 && s.orbit.trial===null);
  progress();
  console.log('PASS demo tower refund, 2711 parts, 1200 paid ticks across 10 reloads, online and progress');
}finally{
  try{unlinkSync(file)}catch(e){if(e.code!=='ENOENT')throw e}
  rmdirSync(dir);
}
