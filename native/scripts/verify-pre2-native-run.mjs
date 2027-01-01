// Read-only acceptance oracle. Never dispatches a command, ticks or exports a save.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {bootPre2,buildId,hash} from './pre2-core.mjs';
const dir=process.argv.includes('--replay')?'.astra/pre2-native-replay/':'.astra/pre2-native-run/';
const read=f=>fs.readFileSync(dir+f,'utf8');
const chain=JSON.parse(read('chain.json'));
const m=JSON.parse(read('metrics.json'));
assert.equal(m.chainSha256, hash(read('chain.json')));
const {game:g}=bootPre2();
const load=row=>{
  const raw=read(row.name+'.json');
  assert.equal(hash(raw),row.sha);
  g.inspectSave(raw);
  g.importSave(raw);
  assert.equal(g.state.mode,'demo');
  const p=g.progression();
  return {required:p.completed,main:p.nodes.filter(n=>n.done&&n.main).length,all:p.nodes.filter(n=>n.done).length};
};
for(const stage of m.stages) Object.assign(stage, load(chain.find(r=>r.name===stage.end)));
const end=chain.at(-1);
const progress=load(end);
const s=g.state,p=g.progression(),o=s.orbit;
const info=g.orbitElevatorInfo();
const proof={...m,...progress,buildId,seed:18,normal:s.mode,startedAtMs:chain[0].seen-chain[0].offline*1000,
 planet:o.playerPlanet,landed:s.space.landed,studies:Object.keys(o.research),fleet:Object.values(o.fleet).reduce((a,b)=>a+b,0),
 tower:info.paid,next:p.next?.id,moon:!!s.space.moonLanded,online:!!o.online,lift:p.nodes.find(n=>n.id==='lift-online').done,
 counts:{total:p.nodes.length,required:p.total,main:p.nodes.filter(n=>n.main).length},
 gaps:p.nodes.filter(n=>!n.done&&!n.optional).map(n=>n.id),
 firstMoonCheckpoint:chain.find(x=>x.moon)?.name,binaries:[...new Set(chain.map(x=>x.exe))]};
assert.equal(m.prefix,end.name);
assert.equal(m.sha,end.sha);
assert.equal(m.sum.elapsed,s.environment.elapsed);
assert.equal(m.sum.offline-m.sum.fee,m.balance);
assert.equal(m.sum.actions+m.sum.queries,m.sum.commands);
if(!process.argv.includes('--partial')){
 assert(proof.moon && proof.online && proof.lift && m.online);
 const issued=chain.find(r=>r.name==='S1700-delivered');
 load(issued);
 proof.delivered=g.orbitElevatorInfo().parts.map(({id,n,paid})=>{assert.equal(n,paid);return {id,paid}});
 assert.equal(proof.delivered.reduce((t,v)=>t+v.paid,0),2711);
 const linked=chain.find(r=>r.name.endsWith('-29-link'));
 load(linked);
 const test=g.orbitElevatorInfo();
 assert.equal(test.trial.elapsed,0);
 const first=chain.find(r=>r.online);
 proof.trial={machine:test.machine,eut:test.eut,paidSeconds:test.seconds,EU:test.eut*20*test.seconds,start:linked.elapsed,firstCheckpoint:first.name,firstOnlineCheckpointSeconds:first.elapsed,startTimeSeconds:linked.elapsed+linked.totalOffline,firstOnlineTimeSeconds:first.elapsed+first.totalOffline,previousCheckpointTimeSeconds:chain.at(-2).elapsed+chain.at(-2).totalOffline};
}
fs.writeFileSync(dir+'readback.json',JSON.stringify(proof,null,2)+'\n');
console.log(proof.prefix,progress,proof.moon,proof.online,proof.lift,proof.fleet,proof.studies.length);
