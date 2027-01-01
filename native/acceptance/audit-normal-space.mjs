// The design requires stock deltas, including intermediates and byproducts.
// history may count a batch twice in some imported files, so never use it for credit.
import {strict as assert} from 'node:assert';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
const dir=resolve(process.argv[2]);
const real=dir===resolve('native/acceptance/release');
const read=p=>readFileSync(p,'utf8');
const load=k=>JSON.parse(read(resolve(dir,k+'.json')));
const data=real?JSON.parse(read('native/acceptance/release-report.json')):load('preflight-report');
assert.equal(real?data.summary.clock:data.clock,real?'wall':'synthetic');
const timeline=data.report.map(r=>r.name);
assert.equal(timeline.at(-1),'11-moon');
const get=k=>load('11-'+k);
const device=(s,k)=>s.devices.find(d=>d.type===k||d.label===k);
const tank=(s,k)=>s.containers.find(c=>c.label===k);
const moved=(s,k)=>s.edges.find(e=>e.id===k)?.nativeMoved||0;
const count=(s,k)=>(s.inventory[k]||0)+s.containers.reduce((n,c)=>n+(c.inventory?.[k]||0),0)
  +s.devices.reduce((n,d)=>n+(d.itemBuffer.in[k]||0)+(d.itemBuffer.out[k]||0),0);
const held=s=>count(s,'heavyDutyPlateT1');
const lines=name=>read('native/examples/normal/'+name+'.gtos').split(/\r?\n/).map(l=>l.trim()).filter(l=>l&&!l.startsWith('#'));
const batches=[];
for(const [step,n] of [['first',12],['second',12],['lunar',13]]){
  const end='10-'+step+'-plates';
  const b=load(end),a=load(timeline[timeline.indexOf(end)-1]);
  const pre=step==='first'?load(timeline[timeline.indexOf('10-first-blanks')-1]):a;
  for(const k of step==='first'?['10-first-blanks',end]:[end]){
    for(const cmd of lines(k))assert(/^(?:order|@after|config|connect|disconnect|info|inventory|flows|goal|status|speed|disable|enable)\b/.test(cmd),cmd);
  }
  const receipt=(k,v=pre)=>moved(b,k)-moved(v,k);
  const basePlates=receipt('e1526'),triple=receipt('e1527'),alloy=receipt('e926'),charges=receipt('e1518');
  const melt=receipt('e1528')+(device(pre,'hvAssembler').buffer.moltenStainlessSteel||0)-(device(b,'hvAssembler').buffer.moltenStainlessSteel||0);
  const finished=held(b)-held(pre);
  const residue=k=>count(b,k)-count(pre,k);
  const tiny=residue('stainlessSteelTinyDust');
  assert.deepEqual([basePlates,triple,receipt('e1529'),alloy,melt,charges,finished,tiny],[9*n,3*n,3*n,n,72*n,14*n,n,n]);
  assert.equal(receipt('e1344'),n*4);
  assert.equal(receipt('e1345'),n*8);
  assert.equal(tank(b,'alloys').inventory.heavyDutyPlateT1,held(b));
  assert.equal(count(pre,'tnt')-count(b,'tnt'),charges);
  for(const k of ['hvAssembler','imploder','mvFluidExtractor','mvBender'])assert(!device(b,k).order,k);
  batches.push({end,basePlates,triple,alloy,melt,charges,finished,tiny});
}
const uses={fins:16,pad:8,controller:1,nose:4,rocket:8};
let stock=37;
assert.equal(held(load('10-lunar-plates')),stock);
for(const key of timeline.slice(timeline.indexOf('10-lunar-plates')+1)){
  stock-=uses[key.slice(3)]||0;
  assert.equal(held(load(key)),stock,key);
}
assert.equal(stock,0);
assert.equal(count(get('fins'),'rocketFin'),4);
assert.equal(count(get('tank-module'),'smallFuelCanisterModule'),2);
assert.equal(count(get('pad'),'rocketEngine'),2);
assert.equal(count(get('pad'),'launchPad'),9);
assert.equal(count(get('lander'),'rocketEngine'),1);
assert.equal(count(get('lander'),'landerModule'),1);
const controller=get('controller'),nasa=get('nasa');
assert.equal(moved(controller,'e1795'),576);
assert.equal(device(controller,'clean').cleanliness,10000);
assert(device(nasa,'nasaWorkbench').deployed);
assert.equal(device(nasa,'hvAssembler'),undefined);
assert.equal(count(nasa,'circuitIV'),0);
assert.equal(count(nasa,'mod_GalaxySpace_item_RobotArm_0'),0);
const rocket=get('rocket');
assert.equal(rocket.devices.filter(x=>x.type==='rocket'&&!x.deployed).length,1);
assert.equal(count(rocket,'landerModule'),0);
assert.equal(count(rocket,'rocketEngine'),0);
assert(moved(rocket,'e1479')>=64000);
assert.equal(device(rocket,'LCR').buffer.sulfuricHeavyFuel,64000);
const line=['propellant-stock','nitrogen','oxygen','additive','fuel-tank','distill','fuel'];
for(const name of line){
  for(const cmd of lines('11-'+name)){
    if(!/^(?:put|take|transfer|stash|pour|unload|refill|cell|process|collect|gather) /.test(cmd))continue;
    // Only reclaim excess nitrogen and old cracked gas. No hand-delivered reactant.
    assert.equal(name,'fuel-tank');
    assert(['pour c1832 cracking severelySteamCrackedGas','pour c1833 cracking severelySteamCrackedGas',
      'transfer emptyCell 3 stockA inventory','cell emptyCell LCR nitrogen','stash stockA nitrogenCell','pour c1834 LCR nitrogen'].includes(cmd),cmd);
  }
}
const additive=get('additive'),tankSetup=get('fuel-tank'),blend=get('distill'),fuel=get('fuel');
const lcr=s=>device(s,'LCR').buffer;
const fluid=(s,k)=>tank(s,'propellant').fluids[k]||0;
const feed=(s,k)=>moved(s,k)-moved(rocket,k);
assert.deepEqual(['e1485','e1486','e1804','e1782'].map(k=>feed(additive,k)),[28000,17000,11700,20000]);
assert.equal(lcr(additive).tetranitromethane,2000);
assert.equal(lcr(tankSetup).sulfuricHeavyFuel,56000);
assert.equal(lcr(tankSetup).heavyFuel,4000);
assert.equal(count(tankSetup,'heavyFuelCell'),4);
assert.equal(moved(blend,'e1838')-device(blend,'cracking').buffer.oil,24000);
assert.equal(moved(blend,'e1839'),24000);
assert.equal(moved(blend,'e1840'),24000);
assert.equal(lcr(blend).lightFuel,4000);
assert.equal(lcr(blend).fuel,24000);
assert.equal(fluid(blend,'nitroFuel'),0);
const batch={diesel:lcr(blend).fuel-lcr(fuel).fuel,additive:lcr(blend).tetranitromethane-lcr(fuel).tetranitromethane,
  sent:moved(fuel,'e1841'),received:fluid(fuel,'nitroFuel')};
assert.deepEqual(batch,{diesel:10000,additive:200,sent:10000,received:10000});
const ready=get('ready-to-launch'),moon=get('moon');
assert.equal(count(ready,'launchPad'),0);
assert(!ready.devices.some(m=>m.type==='rocket'));
assert(ready.space.padInstalled&&ready.space.rocketInstalled&&!ready.space.moonLanded);
assert.equal(ready.space.fuel,1000);
assert.equal(fluid(ready,'nitroFuel'),9000);
assert.equal(fluid(moon,'nitroFuel'),9000);
assert.equal(moon.space.moonLanded,true);
assert.equal(moon.space.ticks,1211);
assert.equal(moon.space.height,1200.5);
assert.equal(moon.space.fuel,597);
const report={clock:real?'wall':'synthetic',releaseEvidence:real,batches,uses,batch,ready:ready.space,landed:moon.space};
console.log(report);
writeFileSync(process.argv[3],JSON.stringify(report,null,2)+'\n',{flag:'wx'});
