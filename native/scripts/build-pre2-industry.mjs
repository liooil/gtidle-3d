// Build-time catalog only. No save import, automation, planner, actions or tick.
import {bootPre2,buildId} from './pre2-core.mjs';
import {deflateSync} from 'node:zlib';
import {writeFileSync,readFileSync} from 'node:fs';
const {game:g,catalog:{items},defs:{ORBIT,RECIPES,AGRICULTURE}}=bootPre2(process.argv[2] === '--check' ? undefined : process.argv[2]);
const fleet=g.orbitFleetCatalog(), fuels={},recipes={},types={},sources={};
for(const [id,f] of Object.entries(fleet))if(f.kind==='generator')fuels[id]=g.orbitFuels(id);
const wear={},research={},labs={};
for(const [id,i] of Object.entries(items)){
 if(i.quantumComputer||i.researchStation||i.machineType==='lvScanner')labs[id]={kind:i.quantumComputer?'computer':i.researchStation?'station':'scanner',maxEut:i.maxEut};
 if(i.catalystUses)wear[id]=i.catalystUses;
 const f=fleet[id];if(!f)continue;
 for(const k of ['generatorEut','requiresPlant','solidGenerator','catalystUses','fusionTier','compressionTier','fluidCapacity','maxEut'])if(i[k])f[k]=i[k];
 if(i.compressionTier===1)f.hipCoilTier=i.hipCoilTier;
 if(i.transformer)f.link=g.transformerInfo({type:id}).maxPower;
}
const candidates=new Map();
for(const r of RECIPES)if(!r.blocked){
 if(r.research)research[r.id]=r.research;
 for(const id of new Set([r.out,...Object.keys(r.outputs||{}),...Object.keys(r.chanceOutputs||{})])){
 if(!id)continue;
 if(!candidates.has(id))candidates.set(id,[]);
 candidates.get(id).push(r.id)
 }}
for(const [id,i] of Object.entries(items)){
 if(i.rsRole||i.seedBag||i.tool||i.encounterOnly||i.global||i.equipBackpack||i.assembledOnly&&!['alloyBlastSmelter','pyrolyseOven'].includes(id)||i.retiredStructure)continue;
 const rows=sources[id]={};
 for(const k of ['@'+id,...(candidates.get(id)||[])]){
  const machines=g.orbitEligibleTypes(k,id);if(!machines.length)continue;
  rows[k]=machines;
  for(const m of machines){
   const dict=types[k]??={}; if(dict[m])continue;
   const r=g.orbitVariant(k,m);
   const {source,version,cat,...data}=r;
   if(r.chanceOutputs)data.rolls=g.recipeChanceRows(r);
   if(!r.machine)data.toolCosts=g.recipeTools(r);
   const k2=recipes[k]&&JSON.stringify(data)!==JSON.stringify(recipes[k])?k+'|'+m:k;
   recipes[k2]=data;
   const speeds=[];
   for(const oc of [false,true]){
    const max=g.orbitProcessing(r,m,999999,oc).parallel;
    const list=[];for(let p=1;p<=max;p++){
     const v=g.orbitProcessing(r,m,p,oc);
     list.push([v.seconds,v.eut,v.parallel])
    }
    speeds.push(list)
   }
   dict[m]=[k2,speeds];
  }
 }
}
const bytes=deflateSync(JSON.stringify({buildId,fleet,fuels,recipes,types,sources,wear,research,labs,orbit:ORBIT,crops:AGRICULTURE.crops}),{level:9});
const out=new URL('../data/pre2/industry.z',import.meta.url);
console.log('recipes',Object.keys(recipes).length,bytes.length)
if(process.argv.includes('--check')){if(!readFileSync(out).equals(bytes))throw Error('stale industry catalog')}else writeFileSync(out,bytes)
