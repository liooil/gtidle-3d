// Only transport materials and steam generators need static route data.
export function extract({ game, catalog: { items } }) {
  const item = {}, pipe = {}, turbines = {};
  for (const [type, def] of Object.entries(items)) {
    if (def.generatorKind === 'steam') turbines[type] = game.machineFluidCapacity({ type }, 'steam');
    let spec;
    try { spec = game.transportSpec(type); } catch { continue; } // Not a transport material.
    if (spec.kind === 'item') {
      item[type] = { interval: Math.round(spec.interval * 20), quota: spec.stacks * 64 };
    } else if (spec.kind === 'pipe') {
      pipe[type] = Math.floor(spec.capacity);
    }
  }
  return { item, pipe, turbines };
}
