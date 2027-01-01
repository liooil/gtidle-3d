// Real-time flight probe on a copy of the ordinary preflight pad.
import {spawnSync} from 'node:child_process';
import {copyFileSync,readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {strict as assert} from 'node:assert';
import {performance} from 'node:perf_hooks';
import {bootGtIdle} from '../scripts/simulate-save.mjs';

const dir=resolve(process.argv[2]||'native/target/flight');
mkdirSync(dir);
const input='native/acceptance/preflight/11-ready-to-launch.json';
const exe=resolve(dir,process.platform==='win32'?'gtidle-test.exe':'gtidle-test');
copyFileSync(resolve('native/target/release',process.platform==='win32'?'gtidle-test.exe':'gtidle-test'),exe);
const save=resolve(dir,'flight.json');
copyFileSync(input,save);
const read=()=>readFileSync(save,'utf8');
const {game,version}=bootGtIdle({seed:18,now:Date.now()});
const cli=(...args)=>spawnSync(exe,[save,'--seed','18',...args],{cwd:dir,env:{...process.env,PATH:''},encoding:'utf8'});
const report={input,version,profile:'release',clock:'wall',origin:'gtos-dev',steps:[]};
const write=(name,data)=>writeFileSync(resolve(dir,name),data,{flag:'wx'});
let prior=JSON.parse(read());
assert.equal(prior.space.phase,'idle');
assert(prior.space.padInstalled && prior.space.rocketInstalled && prior.space.fuel===1000);
for(const cmd of ['run 1','wait 9','clock tick','speed 10','give diamond 1']){
  const raw=read();
  assert.notEqual(cli('-c',cmd).status,0);
  assert.equal(read(),raw);
}
for(const [name,seconds,ticks,phase] of [['countdown',9,0,'countdown'],['ascent',71.5,1210,'ascent'],['moon',0.05,1211,'landed']]){
  const commands=(name==='countdown'?'launch\n':'')+'@after '+seconds+'\nspace\nstatus';
  const start=performance.now();
  const p=cli('-c',commands);
  const wall=performance.now()-start;
  assert.equal(p.status,0,p.stderr);
  assert(wall>=seconds*1000-1);
  const raw=read(),s=JSON.parse(raw);
  game.inspectSave(raw);
  game.importSave(raw);
  const {completed,total,nodes}=game.progression();
  assert.equal(s.mode,'demo');
  assert.equal(s.space.phase,phase);
  assert.equal(s.space.ticks,ticks);
  assert.equal(s.space.fuel,1000-Math.floor(ticks/3));
  assert.equal(s.space.height,[64,1199.5,1200.5][report.steps.length]);
  assert.equal(s.space.countdown,name==='countdown'?220:0);
  assert.equal(s.space.moonLanded,name==='moon');
  assert.equal(game.state.space.moonLanded,name==='moon');
  assert.equal(game.state.visited.includes('moon'),name==='moon');
  assert.equal(!!game.state.quests.moonLanding,name==='moon');
  const main=nodes.filter(n=>n.done&&n.main).length;
  const all=nodes.filter(n=>n.done).length;
  assert.deepEqual([completed,total,main,all],name==='moon'?[51,51,34,53]:[50,51,33,52]);
  const reload=cli('--read-only','-c','status\nspace\ndim');
  assert.equal(reload.status,0,reload.stderr);
  assert(reload.stdout.includes('moonLanded='+(name==='moon')));
  assert.equal(read(),raw);
  assert(Math.abs(s.environment.elapsed-prior.environment.elapsed-seconds)<1e-6);
  const income=s.timeBottle.totalOffline-prior.timeBottle.totalOffline;
  assert.equal(s.timeBottle.seconds-prior.timeBottle.seconds,income);
  assert.equal(s.timeBottle.rate,1);
  assert.equal(s.containers.find(c=>c.label==='propellant').fluids.nitroFuel,9000);
  write(name+'.json',raw);
  write(name+'.log',p.stdout+reload.stdout);
  report.steps.push({name,commands:commands.split('\n'),seconds,wallMs:Math.round(wall),income,completed,main,all,space:s.space});
  console.log(name,completed,total,Math.round(wall));
  prior=s;
}
write('report.json',JSON.stringify(report,null,2)+'\n');
