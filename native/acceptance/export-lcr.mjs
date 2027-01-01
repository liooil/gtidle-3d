// Build-only extension to the embedded T2 catalogue. The generic T2 extractor
// excludes all bus machines. GTOS can run the LCR's single, primary bus.
import {writeFileSync} from 'node:fs';
import {strict as assert} from 'node:assert';
import {bootGtIdle} from '../scripts/simulate-save.mjs';
import {extract} from '../scripts/t2-recipes.mjs';

const {game, catalog, version}=bootGtIdle({seed:18,now:1760000000000});
const kind='largeChemicalReactor';
assert.equal(version,'0.13.11');
assert(game.supportsBusCircuit(kind));
assert.equal(game.reactorBusCount({}),1);
// Use the existing row serializer. No change to machineRecipeStats, recipes,
// cost, chance, catalysts, circuits, or slots. Ignore its auto mode flags.
const spec=game.machineFluidSpec(kind);
assert.equal(spec.count,6);
assert.equal(spec.capacity,64000);
assert.deepEqual({...spec.capacities},{oxygen:100000});
// The T2 slot filter rejects nonuniform tanks. The Rust importer binds this
// specific oxygen limit separately, so serialize the ordinary recipe slots.
const source={...game,supportsBusCircuit:type=>type!==kind,
  machineFluidSpec:type=>type===kind?{...spec,capacities:{}}:game.machineFluidSpec(type)};
const rows=JSON.parse(extract({game:source,catalog})[kind].rows);
assert(rows.length>200);
for(const suffix of ['5472','5454','167_lcr']){
  const row=rows.find(r=>r[0]==='hv_lv_gt_ChemicalRecipes_'+suffix);
  assert(row&&row[2]&&!row[3]);
  assert.deepEqual(row[6],suffix==='167_lcr'?[10,24]:[24,30]);
}
writeFileSync(new URL('../data/lcr-rows.json',import.meta.url),'[\n'+rows.map(r=>JSON.stringify(r)).join(',\n')+'\n]\n');
console.log(version,kind,rows.length);
