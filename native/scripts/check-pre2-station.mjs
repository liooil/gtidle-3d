// Independent test only: the Rust binary and the test VM each get the same real save.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {bootPre2,hash} from './pre2-core.mjs';
import assert from 'node:assert/strict';
const dir='.astra/pre2-native-run/';
const chain=JSON.parse(fs.readFileSync(dir+'chain.json'));
const ix=chain.findIndex(r=>r.name==='1084-20-link');
assert(ix>0);
const base=chain[ix-1],raw=fs.readFileSync(dir+base.name+'.json','utf8');
assert.equal(hash(raw),base.sha);
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'pre2-station-'));
const file=path.join(tmp,'station.json');
const input=fs.readFileSync(dir+chain[ix].name+'.gtos','utf8').replaceAll('\r','').split('\nwait ')[0];
let rust;
try{
 fs.writeFileSync(file,raw);
 execFileSync(path.resolve(dir+'gtidle-test.exe'),[file,'--now-ms',String(base.seen),'-c',input+'\nwait 5'],{cwd:tmp,env:{...process.env,PATH:tmp}});
 rust=JSON.parse(fs.readFileSync(file));
}finally{if(fs.existsSync(file))fs.unlinkSync(file);fs.rmdirSync(tmp)}
const {game:g}=bootPre2();
g.importSave(raw);
g.connect('wire','d1955','d1962',undefined,'euOut','euIn','naquadahWire1');
const ids=input.split('\n').slice(1).map(x=>x.split(' ')[1]);
for(const id of ids)g.orbitStudy(id);
for(let i=0;i<100;i++)g.tick(.05);
const oracle=JSON.parse(g.exportSave());
const snap=s=>({queue:s.orbit.studies.map(j=>[j.id,j.materials,j.total,Math.round(j.remaining*1e5)]),
 energy:s.devices.filter(d=>['d1948','d1953','d1955','d1962'].includes(d.id)).map(d=>[d.id,Math.round(d.energy),Math.round(d.fuelReserve||0),d.itemBuffer]),
 samples:ids.map(id=>s.orbit.stock[Object.keys(s.orbit.studies.find(x=>x.id===id).materials).at(-1)]||0),
 elapsed:Math.round(s.environment.elapsed*20),clicks:s.stats.clicks,fee:s.timeBottle.seconds});
assert.deepEqual(snap(rust),snap(oracle));
console.log('station + computer 5 seconds',ids.length,'research receipts OK');
