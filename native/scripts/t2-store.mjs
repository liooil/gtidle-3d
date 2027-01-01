// Precompute compacting chains in catalogue order; item indices belong to each save.
export function extract({ game, catalog: { items } }) {
  const stores = {}, chains = new Map();
  for (const [id, def] of Object.entries(items)) {
    if (def.slots && !def.global) stores[id] = !!def.compacting;
    const ratio = { nugget: 1, ingot: 9, block: 81 }[def.orePrefix];
    if (!ratio || !def.material) continue;
    if (!chains.has(def.material)) chains.set(def.material, new Map());
    chains.get(def.material).set(ratio, id);
  }
  const forms = {}, materials = {};
  for (const [material, chain] of chains) {
    if (chain.size < 2) continue;
    forms[material] = [...chain].sort(([a], [b]) => a - b).map(([ratio, id]) => [id, ratio]);
  }
  for (const [id, def] of Object.entries(items)) {
    if (Object.hasOwn(forms, def.material)) materials[id] = def.material;
  }
  const tanks = Object.fromEntries(Object.entries(items)
    .filter(([,v]) => v.container && v.volume && !v.portableFluid)
    .map(([id,v]) => [id,v.volume]));
  const ores = [...new Set(game.dimensions().flatMap(d => game.pools(d.id))
    .filter(p => p.ore).flatMap(p => p.table.map(row => row[0])))];
  return { stores, forms, materials, tanks, ores, largeChestSlots:game.containerSlots({type:'largeChest'}), chestSlots: game.containerSlots({ type: 'chest' }) };
}
