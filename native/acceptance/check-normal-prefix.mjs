// Prove the preflight anchor is reachable from --new. Use the observed offline
// deposits, never stored inventory as input. Developer clock, no wall-time claim.
import {strict as assert} from 'node:assert';
import {resolve} from 'node:path';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
const root=resolve('native/acceptance/release'),out=resolve(process.argv[2]);
mkdirSync(out);
const read=p=>readFileSync(p,'utf8');
const scriptRoot=resolve('native/examples/normal');
const anchor=read(resolve(scriptRoot,'route.txt')).split(/\r?\n/).find(l=>/^\d\d-/.test(l));
const release=JSON.parse(read('native/acceptance/release-report.json')).report;
const exe=resolve('native/target/gtos-dev/gtidle-test'+(process.platform==='win32'?'.exe':''));
const file=resolve(out,'fresh.json');
let now=1700000000000;
import {compareWorld} from './compare-unified.mjs';
let previous;
const entries=[];
for(const [index,r] of release.entries()){
  const label=r.name,key=label.replace(/-queued$/,'');
  let script=read(resolve(scriptRoot,key+'.gtos')).split(/\r?\n/);
  if(label==='02-masonry-queued')script=script.slice(0,13);
  if(label==='02-masonry')script=script.slice(13);
  const commands=script.map(s=>s.trim()).filter(l=>l&&!l.startsWith('#'));
  assert.equal(r.lines,commands.length);
  const batch=commands.map(l=>{
    assert(!/^[/"']|^(?:process|give|tp|clock|wait|exit|quit|time|wind|date|weather)\b|^speed\s/i.test(l),l);
    return l.replace(/^@after /,'wait ').replace(/^smelt /,'craft ');
  });
  now+=r.offline*1000;
  const p=spawnSync(exe,[file,...(index?[]:['--new']),'--seed','18','--now-ms',String(now),'-c',batch.join('\n')],
    {encoding:'utf8',cwd:out,env:{...process.env,PATH:''}});
  assert.equal(p.status,0,label+' '+p.stderr);
  const actual=JSON.parse(read(file)),recorded=JSON.parse(read(resolve(root,label+'.json')));
  compareWorld(label,actual,recorded,previous,{prefix:true});
  previous=actual;
  for(const k of ['seconds','totalOffline','rate'])assert.equal(actual.timeBottle[k],recorded.timeBottle[k],label+' '+k);
  entries.push({name:label,lines:commands.length,elapsed:actual.environment.elapsed,charged:r.charged,offline:r.offline});
  if(label===anchor)break;
}
assert.equal(entries.at(-1).name,anchor);
const summary={profile:'gtos-dev',clock:'synthetic',fromNew:true,releaseEvidence:false,seed:18,anchor,
  ignored:['last','timeBottle.seenAt'],entries};
writeFileSync(resolve(out,'prefix-report.json'),JSON.stringify(summary,null,2)+'\n',{flag:'wx'});
console.log(anchor,entries.length,entries.at(-1));
