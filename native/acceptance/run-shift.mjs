// Timed verification only. The player reads plain commands and has no runtime dependency on this file.
import {strict as assert} from 'node:assert';
import {mkdirSync,copyFileSync,writeFileSync,readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
import {performance} from 'node:perf_hooks';
import {compareWorld} from './compare-unified.mjs';
// --normal remains optional for existing invocations. Reject unknown modes
// before creating an output directory or starting the timed test.
assert(process.argv.length<=4 && (!process.argv[3] || process.argv[3]==='--normal'),
  'Usage: node native/acceptance/run-shift.mjs <new-directory> [--normal]');
const dir=resolve(process.argv[2]||'native/target/shift');
const input='native/acceptance/preflight/11-watch-ready.json';
mkdirSync(dir);
const bin='gtidle-test'+(process.platform==='win32'?'.exe':'');
const exe=resolve(dir,bin);
copyFileSync(resolve('native/target/release',bin),exe);
const file=resolve(dir,'ordinary.json');
const baseline=resolve(dir,'simulation.json');
const developer=resolve('native/target/gtos-dev',bin);
// The archived previews restart seed 18 at every stage. Release preserves
// the RNG across restarts. Compare with the same continuous stream on a
// separate copy, outside the measured interval.
copyFileSync(input,baseline);
copyFileSync(input,file);
const report={input,origin:'gtos-dev',profile:'release',clock:'wall',steps:[]};
const read=()=>readFileSync(file,'utf8');
const write=(key,val)=>writeFileSync(resolve(dir,key),val,{flag:'wx'});
const cli=(...args)=>spawnSync(exe,[file,'--seed','18',...args],{env:{...process.env,PATH:''},cwd:dir,encoding:'utf8'});
const steps=[
  ['11-watch',600],['11-watch-reload',600],['11-ready-to-launch',0],
  ['11-countdown',9],['11-ascent',71],['11-moon',1]
];
write('11-watch-ready.json',read());
assert.equal(JSON.parse(read()).space.moonLanded,false);
for(const [label,seconds] of steps){
  const before=JSON.parse(read());
  const script=resolve('native/examples/normal',label+'.gtos');
  const commands=readFileSync(script,'utf8').replace(/^@after /gm,'wait ');
  const expectedBefore=JSON.parse(readFileSync(baseline,'utf8'));
  const init=expectedBefore.nativeActionRng==null?['--seed','18']:[];
  const reference=spawnSync(developer,[baseline,...init,'--now-ms',String(expectedBefore.timeBottle.seenAt),'-c',commands],
    {env:{...process.env,PATH:''},cwd:dir,encoding:'utf8'});
  assert.equal(reference.status,0,reference.error?.message||reference.stderr);
  const expected=JSON.parse(readFileSync(baseline,'utf8'));
  const start=performance.now();
  const p=cli('--script',script);
  const wall=performance.now()-start;
  write(label+'.log',p.stdout+p.stderr);
  assert.equal(p.status,0,p.stderr);
  const raw=read();
  const s=JSON.parse(raw);
  write(label+'.json',raw);
  assert(wall>=seconds*1000-1);
  assert(Math.abs(s.environment.elapsed-before.environment.elapsed-seconds)<1e-6);
  assert.equal(s.space.moonLanded,label==='11-moon');
  const recorded=JSON.parse(readFileSync(resolve('native/acceptance/preflight',label+'.json'),'utf8'));
  assert.deepEqual(s.space,recorded.space,label+' space');
  compareWorld(label,s,expected,before);
  const check=cli('--read-only','-c','status');
  assert.equal(check.status,0,check.stderr);
  assert.equal(read(),raw);
  const entry={label,seconds,wallMs:Math.round(wall),elapsed:s.environment.elapsed,
    charged:s.timeBottle.totalOffline-before.timeBottle.totalOffline+before.timeBottle.seconds-s.timeBottle.seconds};
  assert.equal(entry.charged,0);
  report.steps.push(entry);
  console.log(entry);
}
write('timing.json',JSON.stringify(report,null,2)+'\n');
