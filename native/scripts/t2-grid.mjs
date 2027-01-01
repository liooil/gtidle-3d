// Build-time only. Probe empty devices so no sandbox job or installed battery leaks in.
export function extract({ game: g, catalog: { items, fuels } }) {
  const devices = {}, wires = {}, batteries = {}, fuses = {};
  for (const [type, def] of Object.entries(items)) {
    if (def.fuseAmps) fuses[type] = def.fuseAmps;
    if (def.batteryCapacity) batteries[type] = { tier: def.voltage, capacity: def.batteryCapacity };

    // The public catalog includes non-transport crafting materials too.
    let spec;
    try { spec = g.transportSpec(type); } catch { /* not a transport */ }
    if (spec?.kind === 'wire') {
      const { voltage, amps, loss } = spec;
      wires[type] = { voltage, amps, loss };
    }

    if (def.fuseBox) { devices[type] = { fuseBox: true }; continue; }
    if (!def.cleanroom && !def.electricMachine && !def.generatorKind && !def.energyStorage && !def.transformer) continue;
    const d = { type }, e = g.electricDeviceInfo(d);
    const row = devices[type] = { cell: {
      capacity: g.energyCapacity(d), inV: e.inputVoltage, inA: e.inputAmps,
      recipeAmps: !!def.electricMachine && !def.amps, outV: e.outputVoltage, outA: e.outputAmps,
      transformer: !!def.transformer,
    } };
    if (def.energyStorage) row.storageTier = def.voltage;
    if (def.transformer) {
      const { maxVoltage, maxAmps, maxPower } = g.transformerInfo(d);
      row.limits = { maxVoltage, maxAmps, maxPower };
    }
    if (def.generatorKind) {
      row.gen = e.powerLimits.generation / 20;
      row.pausedAmps = g.electricDeviceInfo({ type, paused: true }).outputAmps;
      if (def.generatorKind === 'steam') {
        // GTIdle 0.13.12 generatorFuelSupply. The unused part of the last
        // whole mB is carried forward as EU.
        row.steam = 3 / (type === 'turbine' ? 7 : def.voltage === 'HV' ? 9 : 8);
      } else {
        const efficiency = def.generatorEfficiency ?? (def.voltage === 'MV' ? 90 : 95);
        row.fuels = Object.fromEntries(Object.entries(fuels[def.generatorKind] ?? {})
          .map(([id, value]) => [id, value * efficiency / 95]));
      }
    } else if (!def.transformer && !def.energyStorage) row.machine = true;
  }
  return { devices, batteries, fuses, wires };
}
