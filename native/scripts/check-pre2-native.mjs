// Replay accepted commands against the pinned original public engine (no CLI import).
import {bootPre2} from './pre2-core.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const dir='.astra/pre2-native-run/', read=(name)=>fs.readFileSync(dir+name,'utf8');
const chain=JSON.parse(read('chain.json'));
const selected = process.argv.slice(2).map(Number);
for(let index=437; index<chain.length; ++index){
 if(selected.length ? !selected.includes(index+1) : index>=457)continue;
 const {game:g}=bootPre2();
 const {name:prefix}=chain[index],raw=read(chain[index-1].name+'.json');
 g.importSave(raw);
 const expected=JSON.parse(read(prefix+'.json'));
 for(const line of read(prefix+'.gtos').trim().split(/\r?\n/)){
   const [op,a,b,c,d]=line.split(' ');
   switch(op){
    case 'expand':g.growBoard(g.activeDim?.()??'overworld',a);break;
    case 'status':g.progression();break;
    case 'build':g.build(a);break;
    case 'elevator':g.orbitElevator(a,b,c===undefined?undefined:Number(c));break;
    case 'disconnect':g.disconnect(a);break;
    case 'pour':g.useBucketOnMachine(a,b,c);break;
    case 'connect':{
      const [,from,to,kind,material,fp,tp]=line.split(' ');
      g.connect(kind,from,to,undefined,fp,tp,material);break;
    }
    case 'study':g.orbitStudy(a,b);break;
    case 'feed':g.putStorageCellInMachine(a,g.storageCells(a).findIndex(x=>x?.item===b),c,'in',Number(d)-1);break;
    case 'farm':g.farmAction(a,+b-1,c);break;
    case 'seed-bank':g.orbitSeed(a,b);break;
    case 'repair':g.repairTinker(a,b);break;
    case 'dim':g.setDimension(a);break;
    case 'deploy':g.deploy(a);break;
    case 'craft':g.craft(a,+b);break;
    case 'pad-build':g.buildLaunchStation();break;
    case 'pad':g.spacePadAction(a,b==='roundtrip'?'fuel':b,b==='roundtrip'?{id:c,roundTrip:true}:c);break;
    case 'pad-info':g.spacePadInfo(a);break;

    case 'land':assert(g.finishSpaceArrival(a));break;
    case 'dungeon':g.exploreSpaceDungeon();break;
    case 'wait':{
     if(b==='frame')for(let i=0;i<Number(a)*4;i++)g.tick(.25);
     else for(let i=0;i<Number(a)*20;i++)g.tick(.05);
     break;
    }
    case 'probe':g.probe('moon',a,b==='off'?null:b);break;
    case 'collect':
      for(let i=0;i<Number(c);i++){
        assert.equal(g.pool('moon',a).item,b);assert(g.gather('moon',a,d))
      }
      break;
    case 'contract-action':g.orbitContractAction(a,b);break;
    case 'casting':
      if(b==='bottom')g.selectSmelteryMetal(a,c);
      else if(b==='pour')g.runSmelteryFaucet(a,+c);
      else if(b==='put'){
        const [slot,item]=d.split('=');
        g.putSmelterySlot(a,c,+slot,'inventory',g.storageCells('inventory').findIndex(x=>x?.item===item&&x.n>0));
      } else if(b==='take')g.takeSmelterySlot(a,c,+d);
      else if(b==='lava')g.fillSmelteryLava(a,c);
      else throw Error(line);
      break;
    case 'pack':g.pack(a);break;
    case 'orbit-stock':g.orbitStore(a,b==='all'?g.state.inventory[a]:+b,c);break;
    case 'drain-stock':
      while(g.node(b).buffer[c]){
        const {n}=g.useBucketOnMachine(a,b,c);
        g.orbitStore(c,n,'in');
      } break;
    case 'take-item':g.takeMachineItem(a,b,c,+d);break;
    case 'dismantle-discard':{
      const ids=line.split(' ').slice(1), preview=g.dismantle(ids,{preview:true});
      assert(!preview.overflow);
      assert(g.dismantle(ids,{discardContents:true,contentsKey:preview.contentsKey}).completed);break;
    }
    case 'reclaim':while(g.state.recoveryCrates.some(x=>x.id===a))g.recoveryTake(a,{to:'engineering'});break;
    case 'fleet':g.orbitInstall(a,+b,c);break;
    case 'fleet-fuel':g.orbitSelectFuel(a,b);break;
    case 'source':g.orbitPickSource(a,b);break;
    case 'fleet-overclock':g.orbitSetOverclock(a==='on');break;
    case 'contract':g.orbitOrder(a,+b,{mode:c,recipe:d});break;
    default: throw Error(op);
   }
 }
 const actual=JSON.parse(g.exportSave());
 const before=JSON.parse(raw);
 const positive=o=>Object.fromEntries(Object.entries(o||{}).filter(([,q])=>q>0));
 const view=s=>({
   stock:positive(s.orbit.stock),planet:s.orbit.playerPlanet,fleet:s.orbit.fleet, fuel:s.orbit.fuel, source:s.orbit.source,
   elapsed:Math.round(s.environment.elapsed*20), inventory:positive(s.inventory), moon:!!s.space?.moonLanded,
   sites:s.space?.landed||{},schematics:s.space?.schematics||{},transit:s.space?.transit?.phase,
   pads:s.devices.filter(d=>['rocketLander','launchStation'].includes(d.type)).map(d=>[d.id,d.type,d.dim,d.destination,positive(d.buffer),positive(d.itemBuffer.in),positive(d.itemBuffer.out)]),
   rockets:s.devices.filter(d=>/^rocket[2-7]?$/.test(d.type)).map(d=>d.id),
   clicks:s.stats.clicks, tool:s.tools.tconSteelPick,sword:s.tools.tconSteelSword
 });
 const rust=view(expected),oracle=view(actual);
 if(index>=1201){
   const tower=s=>({online:s.orbit.online,trial:s.orbit.trial?.id,paid:s.orbit.trial?.elapsed,
      built:s.devices.filter(d=>d.type==='spaceElevator').map(d=>d.id)});
   assert.deepEqual(tower(actual),tower(expected));
 }
 if(prefix.startsWith('883-')){
   assert.deepEqual(actual.orbit.seeds,expected.orbit.seeds);
   assert.deepEqual(actual.agriculture.discovered,expected.agriculture.discovered);
   // The RNG streams are independent: compare the removed crop and the
   // banked genes, not whether a new bag happened to drop.
   for(const s of [actual,expected]) assert.equal(s.agriculture.plots[5].kind,'empty');
 }
 if(prefix.startsWith('889-')){
   const target=s=>s.orbit.contracts.map(c=>[c.target,c.n,c.mode]);
   assert.deepEqual(target(actual),target(expected));
 }
 if(index===618){
   for(const s of [actual,expected])console.log(s.orbit.research,s.orbit.studies,s.devices.filter(d=>['d1902','d1903'].includes(d.id)).map(d=>[d.energy,d.buffer?.gas]),s.containers.find(d=>d.id==='c1904').content);
   const power=s=>s.devices.filter(d=>['d1902','d1903'].includes(d.id)).map(d=>[d.energy,d.buffer?.gas]);
   assert.deepEqual(power(actual),power(expected));
   assert.deepEqual(actual.containers.find(d=>d.id==='c1904').content,expected.containers.find(d=>d.id==='c1904').content);
   assert.deepEqual(actual.orbit.research,expected.orbit.research);
   assert.equal(actual.orbit.research.orbitRocket_ingotHeavy4,true);
 }
 if(index===452){
   // Independent RNG streams. Bound each result by the real paid
   // centrifuge batches and compare all guaranteed outputs exactly.
   const key='orbit_ore_ilmenite_clean_0',m='lvCentrifuge';
   const paid=s=>s.orbit.contracts[0].work.find(w=>w.key===key&&w.type===m);
   const runs=paid(expected).total-paid(expected).remaining;
   assert.equal(runs,5);
   assert.equal(runs,paid(actual).total-paid(actual).remaining);
   for(const {id,n,chance} of g.recipeChanceRows(g.orbitVariant(key,m))){
     assert(chance<10000);
     for(const v of [rust,oracle]){
       const delta=(v.stock[id]||0)-(before.orbit.stock[id]||0);
       assert(delta>=0&&delta<=n*runs&&Number.isInteger(delta/n),id);
       console.log(id,delta,'of',n*runs);
       delete v.stock[id];
     }
   }
 }
 assert.deepEqual(rust,oracle);
 if(index===441) {
   const probes=before.tools.probe-expected.tools.probe;
   assert.equal(chain[index].fee,probes*2+10*(expected.stats.clicks-before.stats.clicks));
 }
 console.log(prefix,'OK')
}
