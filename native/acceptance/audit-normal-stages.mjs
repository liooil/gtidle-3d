// Read-only summary. Accepts either a full preflight directory or the real release directory.
// Preview joins only the release prefix through the recorded anchor. Never double-count overlaps.
import {strict as assert} from 'node:assert';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {bootGtIdle} from '../scripts/simulate-save.mjs';

const dir=resolve(process.argv[2]),root=resolve('native/acceptance/release'),real=dir===root;
const read=p=>readFileSync(p,'utf8'),load=p=>JSON.parse(read(p));
const release=load('native/acceptance/release-report.json');
assert.equal(release.summary.clock,'wall');
const plan=read('native/examples/normal/route.txt').split(/\r?\n/).map(x=>x.trim()).filter(x=>x&&!x.startsWith('#'));
const anchor=plan.shift(),i=release.report.findIndex(x=>x.name===anchor);
assert(i>=0);
const proof=real?release:load(resolve(dir,'preflight-report.json'));
if(!real){
  assert.equal(proof.anchor,anchor);
  assert.equal(proof.clock,'synthetic');
  assert.equal(proof.releaseEvidence,false);
  assert.deepEqual(proof.report.map(r=>r.name),plan.map(l=>l.split(' ')[0]));
}
const prefix=release.report.slice(0,i+1),rows=real?release.report:prefix.concat(proof.report);
const active=real?release.report.slice(i+1):proof.report;
assert.deepEqual(active.map(r=>r.name),plan.slice(0,active.length).map(l=>l.split(' ')[0]));
const {game,version}=bootGtIdle({seed:18});
const exe=resolve('native/target/release/gtidle-test'+(process.platform==='win32'?'.exe':''));
const exits=['01-workshop','02-repair-stock','03-grinding','04-circuit','05-lv-line','06-mv-entry',
  '07-wafer','08-advanced','09-flight-sensors','10-lunar-plates','11-moon'];
const endMain=[5,9,13,15,17,20,22,25,28,29,34];
const query=new Set('status fees speed inventory info flows goal power ports parts links space storage wither'.split(' '));
const actions=new Set('collect craft deploy @after take smelt bucket stash build casting transfer probe connect order put repair config disconnect gate dim slots disable pour enable channel expand cell dismantle rename assemble-pad wither pack bench assemble-rocket deploy-pad deploy-rocket fuel launch'.split(' '));
const stages=[],handling=[];
let previous=null,lastHandling=null;
function measureTransfer(cmd,args,script,prev,s,at){
  const [op,b,c,d]=args;
  const entry={script,cmd,at,interval:lastHandling===null?null:at-lastHandling};
  lastHandling=at;
  if(op==='cell'){
    assert.equal(b,'emptyCell');
    assert(['steam','water','nitrogen','chlorine','oxygen'].includes(d));
    entry.extracted=d;
    entry.mB=1000;
  }else if(op==='pour'){
    const obj=t=>t.containers.find(x=>x.id===b)?.content;
    const before=obj(prev),after=obj(s);
    // One exchange, or a measured deposit followed by recovery of a smaller tail.
    // For a new container the only permitted first action is extraction.
    const key=script+' '+b;
    const second=handling.some(e=>e.script+' '+e.cmd.split(' ')[1]===key&&e.cmd.startsWith('pour '));
    const source=before&&!second?before:after;
    assert(source?.n>0,script+' '+cmd);
    if(d)assert.equal(source.id,d);
    entry[before&&!second?'injected':'extracted']=source.id;
    entry.mB=source.n;
  }else{
    entry.items=op==='transfer'?Number(c):Number(d??1);
    assert(Number.isSafeInteger(entry.items)&&entry.items>0,cmd);
    if(op==='transfer'){
      const entity=prev.containers.find(x=>x.id===b&&x.content);
      if(entity)entry.sealedMovement=entity.content.n;
    }
  }
  handling.push(entry);
}
const zero=()=>({scripts:0,commands:0,queries:0,actions:0,gameSeconds:0,clicks:0,fee:0,wallScripts:0});
let current=zero(),priorMain=new Set(),elapsed=0,clicks=0;
for(const [idx,r] of rows.entries()){
  const name=r.name;
  assert.equal(Number(name.slice(0,2)),stages.length+1,name);
  const wall=real||idx<=i;
  const key=name.replace(/-queued$/,'');
  let commands=read('native/examples/normal/'+key+'.gtos').split(/\r?\n/);
  if(name==='02-masonry-queued')commands=commands.slice(0,13);
  if(name==='02-masonry')commands=commands.slice(13);
  commands=commands.map(l=>l.trim()).filter(l=>l&&!l.startsWith('#'));
  assert.equal(r.lines,commands.length,name);
  const file=resolve(wall?root:dir,name+'.json'),raw=read(file),s=JSON.parse(raw);
  let seconds=0;
  for(const line of commands){
    const [op,arg]=line.split(/\s+/);
    assert(query.has(op)||actions.has(op),line);
    if(op==='speed')assert.equal(arg,undefined);
    if(op==='@after')seconds+=Number(arg);
    if(['put','take','transfer','cell','pour'].includes(op))
      measureTransfer(line,line.split(/\s+/),name,previous,s,elapsed+seconds);
    if(query.has(op)&&(op!=='wither'||!arg))current.queries++;
    else current.actions++;
  }
  assert.equal(seconds,wall?r.gameSeconds:r.seconds,name);
  current.scripts++;
  current.wallScripts+=Number(wall);
  current.commands+=commands.length;
  current.gameSeconds+=seconds;
  current.clicks+=r.clicks;
  current.fee+=wall?r.charged:r.fee;
  elapsed+=seconds;
  clicks+=r.clicks;
  previous=s;
  if(name!==exits[stages.length])continue;
  assert.equal(s.mode,'demo');
  assert.equal(s.timeBottle.rate,1);
  assert.equal(s.environment.elapsed,elapsed);
  assert.equal(s.stats.clicks,clicks);
  assert(!s.devices.some(d=>d.dryHot));
  assert(!s.jobs.some(j=>j.freeInputs));
  game.inspectSave(raw);
  game.importSave(raw);
  const {completed,total,nodes}=game.progression();
  const main=Array.from(nodes).filter(n=>n.main&&n.done).map(n=>n.id);
  assert.deepEqual([completed,main.length,nodes.filter(n=>n.done).length],[r.completed,r.main,r.all]);
  assert.equal(total,51);
  assert.equal(main.length,endMain[stages.length],name);
  assert([...priorMain].every(k=>main.includes(k)));
  const added=main.filter(k=>!priorMain.has(k));
  priorMain=new Set(main);
  const check=spawnSync(exe,[file,'--read-only','-c','status'],{cwd:dir,env:{...process.env,PATH:''},encoding:'utf8'});
  assert.equal(check.status,0,check.stderr);
  assert.equal(read(file),raw);
  for(const n of [r.completed+'/51',r.main+'/34',r.all+'/64'])assert(check.stdout.includes(n));
  const on=s.devices.filter(d=>d.deployed),edges=k=>s.edges.filter(e=>e.kind===k).length;
  const facilities={devices:on.length,types:new Set(on.map(d=>d.type)).size,
    stores:s.containers.filter(c=>c.deployed).length,item:edges('item'),pipe:edges('pipe'),wire:edges('wire'),
    networks:s.networks.map(n=>n.voltage).sort()};
  const original=game.state;
  const progress={completed,main:main.length,all:r.all,added,moonLanded:!!original.space?.moonLanded};
  assert.equal(progress.moonLanded,name==='11-moon');
  assert.equal(progress.moonLanded,!!s.space?.moonLanded);
  assert.equal(original.devices.filter(d=>d.deployed).length,on.length);
  assert.equal(original.stats.clicks,s.stats.clicks);
  assert.equal(current.commands,current.queries+current.actions);
  const manual=handling.filter(e=>e.script.slice(0,2)===name.slice(0,2));
  const quantity=k=>manual.reduce((n,e)=>n+(e[k]||0),0);
  const transfer={commands:manual.length,items:quantity('items'),mB:quantity('mB'),sealedMovement:quantity('sealedMovement')};
  const entry={stage:'S'+name.slice(0,2),exit:name,...current,elapsed,progress,facilities,transfer};
  console.log(entry.stage,entry.exit,entry.commands,entry.actions,entry.gameSeconds,entry.fee,entry.progress.main);
  stages.push(entry);
  current=zero();
}
const total=zero();
for(const row of [...stages,current])for(const k of Object.keys(total))total[k]+=row[k];
if(!real)assert.equal(stages.length,11);
const summary={version,source:real?'release':'release-prefix-and-developer-replay',releaseEvidence:real,
  anchor,complete:stages.length===11,total,stages,handling,unfinished:current.scripts?current:undefined};
console.log(total);
writeFileSync(process.argv[3],JSON.stringify(summary,null,2)+'\n',{flag:'wx'});
