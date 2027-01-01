// Build-time only: keep catalogue order (including roll order), not game/UI metadata.
const positive = map => Object.entries(map ?? {}).filter(([, n]) => n > 0);
const present = map => Object.keys(map ?? {}).length !== 0;

export function extract({ game: g, catalog: { items } }, { pre2 = false } = {}) {
  const db = Object.create(null);
  const solid = id => items[id] && !items[id].fluid && !items[id].device && !items[id].container && !items[id].tool;
  // Packed components only. Deployed OC networks still require the original engine.
  const hardware = id => pre2 && items[id]?.device && ['keyboard','case'].includes(items[id].ocRole);
  const split = (pairs, fluid) => pairs.filter(([id]) => !!items[id].fluid === fluid);
  for (const [type, def] of Object.entries(items)) {
    const solidTanks = def.boilerCount && def.fuelKind === 'solid' ? def.boilerCount : undefined;
    const boiler = !!solidTanks || ['boiler', 'steelBoiler'].includes(type);
    const fire = ['furnace', 'autoFurnace'].includes(type);
    const steam = !def.electricMachine && ['smelter', 'macerator', 'compressor', 'extractor'].includes(def.machineType);
    const brick = pre2 && type === 'brickBlast';
    if (!(boiler || fire || steam || def.electricMachine || brick)) continue;
    const spec = g.machineFluidSpec(type);
    // Keep per-fluid capacities from the pinned engine. Boiler tanks have
    // separate rules, so don't admit them through this path.
    const limits = {};
    if (pre2 && def.electricMachine && !boiler) {
      for (const [id,cap] of Object.entries(spec?.capacities ?? {})) {
        if (items[id]?.fluid && Number.isSafeInteger(cap) && cap > 0 &&
            g.machineFluidCapacity({type}, id) === cap) limits[id] = cap;
      }
    }
    const slots = g.itemSlots({ type });
    const bus = g.supportsBusCircuit(type);
    const auto = !!def.electricMachine && !def.parallel && !bus && !present(spec?.capacities);
    const rows = [];
    for (const r of bus && !(pre2 && type === 'largeChemicalReactor') ? [] : g.machineRecipes(type)) {
      if (r.blocked || r.requiresSpecialData || r.worldFluid ||
          r.worldFluidExtraction || r.tool || present(r.tools)) continue;
      const input = positive(r.input), catalysts = positive(r.catalysts);
      const output = positive(r.outputs ?? { [r.out]: r.n });
      const goods = [...input, ...output, ...catalysts];
      // In pre2 an unrelated large fluid (e.g. liquid air) can add a
      // capacity override even to the LV centrifuge. Reject only affected rows.
      const specialTank = pre2 ? goods.some(([id]) => spec?.capacities?.[id] && !limits[id]) : present(spec?.capacities);
      const badSlots = specialTank || catalysts.some(([id]) => items[id].fluid) ||
        goods.some(([id, n]) => !Number.isSafeInteger(n) || (!solid(id) && !items[id].fluid));
      const rolls = g.recipeChanceRows(r);
      const badRolls = rolls.some(({ id, n, chance }) => !solid(id) || !Number.isSafeInteger(n) || n <= 0 ||
        !Number.isInteger(chance) || chance < 0 || chance > 10000);
      const price = overclock => {
        const { seconds, eut } = g.machineRecipeStats({ type, config: { overclock } }, r);
        return [seconds, def.electricMachine ? eut : 0];
      };
      const normal = price(false), fast = price(true);
      // Compact sequence decoded by Recipe in import/recipes.rs. Do not drop special
      // slots/rolls here: the importer reports those after circuit and routing checks.
      rows.push([r.id, r.circuit, !!r.audited, !!badSlots, r.fuelTicks || 0, r.steam || 0,
        normal, fast[0] === normal[0] && fast[1] === normal[1] ? null : fast,
        badRolls ? null : rolls.map(x => [x.id, x.n, x.chance]),
        split(input, false), catalysts, split(output, false), split(input, true), split(output, true),
        // The displayed primary product may be a chance output, not the first stack.
        r.out, r.n, !!badSlots && !specialTank && goods.every(([id, n]) =>
          Number.isSafeInteger(n) && (solid(id) || hardware(id) || ['chest','glassTank','trashItem','trashFluid'].includes(id) || items[id].fluid))
          && !catalysts.some(([id])=>items[id].fluid) && !output.some(([id])=>items[id].container),
        ...(r.requiresCleanRoom ? [true] : [])]);
    }
    db[type] = {
      boiler, solidTanks, fire, steam, electric: !!def.electricMachine,
      rate: boiler ? def.boilerRate ?? (type === 'boiler' ? 120 : 300) : undefined,
      auto: auto && g.autoRecipeEnabled({ type }),
      forced: auto && g.autoRecipeEnabled({ type, config: { autoRecipe: false } }),
      only: brick || !!g.automaticOnlyMachine(type), input: slots.in, output: slots.out,
      fluids: spec?.count ?? 0, limit: solidTanks ? g.machineFluidCapacity({ type },'steam') : spec?.capacity ?? 16000,
      ...(present(limits) ? {limits} : {}),
      // Parse only the catalogues actually referenced by this save.
      rows: JSON.stringify(rows),
    };
  }
  return db;
}
