// Run from the gtidle-3d root. Only native/data/pre2 and the named player build are outputs.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { bootPre2, buildId, hash } from './pre2-core.mjs';

const args = process.argv.slice(2);
if (args[0]?.startsWith('--')) args.unshift(undefined);
const [web, option] = args;
if (![undefined,'--check','--build'].includes(option)) throw Error('node native/scripts/build-pre2.mjs WEB [--check|--build]');
const rt = bootPre2(web);
const {game, catalog, version, defs} = rt;
const root = 'native/data/pre2';
const cli = 'T3.1';
const initial = JSON.parse(game.exportSave());
const {parts, total, seconds, eut} = game.orbitElevatorInfo();
const elevator = {bill:Object.fromEntries(parts.map(p=>[p.id,p.n])), total, seconds, eut};
const research = new Map();
for (const r of defs.RECIPES) if (r.research && !r.blocked && !research.has(r.out)) research.set(r.out,r.id);
for (const r of defs.RECIPES) if (r.research && !r.blocked) research.set(r.research.id,r.id);
const pick = (obj, keys) => Object.fromEntries(keys.split(/\s+/).filter(k => obj[k] !== undefined).map(k => [k, obj[k]]));
const db = {
  version, buildId, initial, elevator, routes:defs.ORBIT.routes, research:Object.fromEntries(research), initialSpace: game.spaceState(), items: {}, recipes: {}, tools: {},
  molten: Object.fromEntries(Object.entries(defs.SMELTERY_FLUID_TEXTURES).filter(([,t])=>t.item).map(([k,t])=>[t.item,k])),
  metals: defs.TINKER_METALS, alloys: defs.SMELTERY_ALLOYS.map(r => pick(r, 'input out n')),
  basin: defs.SMELTERY_BASIN, melting: {},
  milestones: defs.MILESTONES, bonus: defs.HARVEST_BALANCE.overlevelBonus,
  structures: defs.STRUCTURES.filter(b => !b.blocked && !b.retiredStructure)
    .map(b => pick(b, 'id name out input')),
  dims: Object.fromEntries(game.dimensions().map(d => [d.id, {
    rocketTier:d.rocketTier, lowGravity:!game.orbitRule({orbitContent:true,requiresLowGravity:true},d.id),
    name: d.name, unlock: d.unlock, pools: Object.fromEntries(
      [...game.pools(d.id), ...(d.id === 'overworld' ? [defs.SNOW_POOL] : [])].map(p => [p.id, p])),
  }])),
  materials: Object.fromEntries(Object.entries(defs.MV.transport).map(([id, {source, ...row}]) => [id, row])),
};
for (const r of defs.RECIPES) {
  const row = pick(r, 'id out n input outputs chanceOutputs catalysts machine seconds fuelTicks audited unique blocked beforeBench buildingOnly castingOnly cauldronCraft eu eut steam circuit requiresCleanRoom smelteryProcess castGroup castVessel castVolume orbitContent research requiresLowGravity schematic startup plantTier bioVat purificationRule dissolutionRatio reactorBurn station drillingDimension gasRule workbench');
  // Admit simple orbit recipes only where the existing factory can apply
  // every condition. Voltage-specific availability still comes from Game.
  if (r.orbitContent && r.machine) {
    row.specialProcess = ['research','schematic','requiresLowGravity','heat','gasRule','startup',
      'plantTier','cleanroom','waterTier','purificationRule','bioVat','glassTier','sievert',
      'dissolutionRatio','nke','auxiliaryEut','reactorBurn','massFabricator','replication',
      'preciseTier','drillingDimension','compressionTier'].some(k=>r[k]!=null);
  }
  row.tools = { ...(r.tool && {[r.tool]: r.wear || 1}), ...r.tools };
  for (const k of Object.keys(row.tools)) db.tools[k] ??= defs.Catalog.toolChoices(k);
  db.recipes[r.id] = row;
}
// Ask the core for the default ports, sizes, and eligible recipes without
// exporting any instance or contents of the temporary inspection device.
const fleet = game.orbitFleetCatalog();
for (const [id, item] of Object.entries(catalog.items)) {
  const row = pick(item, 'name hard tool durability repairMaterial toolKind harvestRole harvestLevel gatherRole eff attack damage mob mobHealth targets requiredTool electric device container slots equipBackpack global drawer patternStorage allowedItems portableFluid portableDeployable volume emptyStack cellFluid fluid fluidContainer manual machineType pressure voltage boiler rcTank seedBag wirelessTransmitter wirelessCharger assembledOnly spaceport rocketTier orbitContent solidGenerator meRole ocRole rsRole');
  if (!game.orbitStockable(id)) row.noOrbitStock = true;
  if (Object.hasOwn(fleet,id)) row.fleet = true;
  row.cast = !!item.smelteryCast || /Cast$|^moldForm/.test(id) || item.orePrefix === 'mold';
  if (game.smelteryMelting(id)) db.melting[id] = pick(game.smelteryMelting(id), 'metal volume seconds fuel');
  if (item.fluid) row.transport = game.fluidTransportInfo(id);
  db.items[id] = row;
  if (!item.device && !item.container) continue;
  const record = {id:'fixture', type:id, dim:'overworld', deployed:true, buffer:{}, itemBuffer:{in:{},out:{}}, inventory:{}, fluids:{}};
  const list = item.device ? game.state.devices : game.state.containers;
  list.push(record);
  row.ports = game.ports(record.id).map(p => pick(p, 'key direction kind fluid label'));
  row.size = game.cardSize(record);
  row.itemSlots = game.itemSlots(record);
  if (item.device) {
    const spec = game.machineFluidSlots(record)?.spec;
    if (spec) row.fluidSlots = {capacity: spec.capacity, capacities:spec.capacities, count: spec.count, input: [...spec.input]};
    row.recipes = game.machineRecipes(id).map(r => r.id);
    row.autoOnly = game.automaticOnlyMachine(id);
    row.auto = game.supportsAutoRecipe(id);
    row.overclock = game.canAdjustOverclock(id);
    row.bus = game.supportsBusCircuit(id);
    row.weld = game.supportsWeldModes(record);
  }
  list.pop();
}
const counts = [Object.keys(db.items).length, Object.keys(db.recipes).length, db.structures.length,
  db.milestones.length, Object.keys(db.dims).length, db.routes.length, elevator.total];
assert.deepEqual(counts, [7108,16853,244,205,15,11,2711]);
assert.equal(db.routes[0].fuelCost,2500);
assert.equal(db.initial.baseInventorySlots,63);
assert.equal(db.initial.orbit.version,1);
assert.equal(db.milestones.filter(m=>!m.optional).length,173);
for (const m of db.milestones.filter(m=>m.event==='orbit-research')) assert(db.research[m.research]);
console.log(version,buildId,counts.join('/'));

const items = Object.entries(rt.catalog.items);
const factory = { buildId, version:rt.version, dims:rt.game.dimensions().map(d=>d.id),
  items:Object.fromEntries(items.map(([k,v])=>[k,v.device?1:v.container?2:0])),
  wireless:Object.fromEntries(items.filter(([,v])=>v.wirelessTransmitter || v.wirelessCharger).map(([k])=>[k,true])),
  automatic:items.filter(([id,v])=>v.device && rt.game.automaticMachine(id)).map(([id])=>id),
};
for (const key of ['store','recipes','grid','routes']) {
  const {extract} = await import(`./t2-${key}.mjs`);
  // Five purification units draw via the plant. They have no local EU cell.
  const gridItems = key === 'grid' ? items.filter(([type,def]) =>
    !def.requiresPlant || game.electricDeviceInfo({type})) : null;
  factory[key] = extract(gridItems ? {game,catalog:{...catalog,items:Object.fromEntries(gridItems)}} : rt,{pre2:true});
}
// Research hardware consumes grid power without a recipe book. Solid
// generators charge one rod at a time, leaving a physical residue.
for (const [type,item] of items) {
  if(item.solidGenerator) {
    const {fuel,residue,eu} = item.solidGenerator;
    factory.grid.devices[type].solid={fuel,residue,eu};
  }
  if(item.researchStation || item.quantumComputer){
    const p=game.electricDeviceInfo({type});
    factory.grid.devices[type]={cell:{capacity:game.energyCapacity({type}),
      inV:p.inputVoltage,inA:p.inputAmps,outV:p.outputVoltage,outA:p.outputAmps}};
  }
}
// The tower has a UV input but no recipe book.
const tower = {type:'spaceElevator'};
const power = game.electricDeviceInfo(tower);
factory.grid.devices.spaceElevator = {cell:{capacity:game.energyCapacity(tower),
  inV:power.inputVoltage,inA:power.inputAmps,outV:power.outputVoltage,outA:power.outputAmps}};
// The automatic machine book has no research, location, or special process checks.
for (const [type,machine] of Object.entries(factory.recipes)) {
  const def = catalog.items[type];
  const rows = JSON.parse(machine.rows).filter(([id])=>{
    const r = db.recipes[id];
    return r && !r.specialProcess && !(r.orbitContent && (def.multiblock || def.parallel || !def.electricMachine));
  });
  machine.rows = JSON.stringify(rows);
}
assert.equal(JSON.parse(factory.recipes.brickBlast.rows).length,2);
assert(JSON.parse(factory.recipes.largeChemicalReactor.rows).some(r=>r[0]==='hv_lv_gt_ChemicalRecipes_1791'));
assert(JSON.parse(factory.recipes.machineEVAlloySmelter.rows).some(r=>r[0]==='orbit_bridge_silver'));
const cargo = ['--manifest-path','native/Cargo.toml','--locked','--features','player'];
const info = JSON.parse(execFileSync('cargo',['metadata','--format-version','1',...cargo],{encoding:'utf8'}));
const notices = ['GTIdle CLI '+cli+' — Third-party notices'];
for (const pkg of info.packages.filter(p=>p.source)) {
  const dir = dirname(pkg.manifest_path);
  const mit = ['LICENSE-MIT','LICENSE-MIT.md'].map(n=>join(dir,n)).find(existsSync);
  if (!mit || !pkg.license.includes('MIT')) throw Error('License review required for '+pkg.name);
  notices.push(pkg.name+' '+pkg.version,readFileSync(mit,'utf8'));
  if (pkg.license.includes('Unicode-3.0')) notices.push(readFileSync(join(dir,'LICENSE-UNICODE'),'utf8'));
}
const outputs = new Map([
  ['gtos.z', deflateSync(JSON.stringify(db), {level:9})],
  ['t2-catalog.z', deflateSync(JSON.stringify(factory), {level:9})],
  ['t2-licenses.txt', Buffer.from(notices.join('\n\n').replaceAll('\r\n','\n'))],
]);
if (option !== '--check') mkdirSync(root,{recursive:true});
for (const [file,bytes] of outputs) {
  const out = join(root,file);
  if (option === '--check') assert.equal(hash(readFileSync(out)),hash(bytes),out);
  else writeFileSync(out,bytes);
  console.log(out,bytes.length,hash(bytes));
}
if (option === '--build') {
  const windows = process.platform==='win32';
  const env = {...process.env};
  if (windows) env.RUSTFLAGS = `${env.RUSTFLAGS || ''} -C target-feature=+crt-static -C strip=symbols`.trim();
  execFileSync('cargo',['build','--release','--bin','gtidle-test',...cargo],{stdio:'inherit',env});
  const file = `native/target/GTIdle-v${version}-Test-${cli}-${windows?'Windows':process.platform}-${process.arch}${windows?'.exe':''}`;
  copyFileSync(`native/target/release/gtidle-test${windows?'.exe':''}`,file);
  console.log(file,hash(readFileSync(file)));
}
