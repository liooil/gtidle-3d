import type { GtIdleRawDevice } from '../gtidle/importer';

// GTIdle 0.13.12 SMELTERY_FLUID_ITEMS[key] -> FLUID_TEXTURES[item].
// For each images/<asset>.png, crop spec.frame and take the alpha-weighted
// mean per channel, multiplied by spec.tint / 255 (if present), then round.
// Keep this casting-only palette independent of the generic fluid atlas.
const colors = {
  brass: 0xefa800, copper: 0xef5d00, tin: 0xcecece, iron: 0xa2a2a2, bronze: 0xef7800,
  steel: 0x787878, cobalt: 0x455bad, obsidian: 0xa4544a, aluminium: 0x78bbe1, gold: 0xcfcf18,
  zinc: 0xebe1e1, glass: 0xeaeaea, stone: 0x292929, ardite: 0xb38655, obzinite: 0xe7cad9,
  manyullyn: 0x9451af, pigIron: 0xcd706d, blood: 0x620000, emerald: 0x57c94a, nickel: 0xe3d68a,
  silver: 0x9cc3c7, lead: 0x6b6398, platinum: 0xcfcfa2, invar: 0xa8a870, electrum: 0xefef5d,
  quartz: 0xdad7d0, ender: 0x14584d, glue: 0xa29f00, water: 0x2f44f4, tinkersGlue: 0xd9d5d5,
};

function contents(molten?: Record<string, number>) {
  return Object.entries(colors).flatMap(([key, color]) => {
    const amount = molten?.[key] ?? 0;
    return Number.isFinite(amount) && amount > 0 ? [{ color, amount }] : [];
  });
}

export function smelteryBands(molten?: Record<string, number>, devices: GtIdleRawDevice[] = []) {
  let metals = contents(molten);
  // A running furnace may be empty while a second one holds a real melt.
  for (const d of devices) {
    if (metals.length) break;
    if (d.deployed && d.type === 'smeltery') metals = contents(d.casting?.molten);
  }
  // Collection demonstration only. Never write these samples into the save.
  if (!metals.length) metals = contents({ tin: 1, cobalt: 1, aluminium: 1, gold: 1 });
  // Limit the bands to four legible colours. Compress the quantity range
  // so a smaller ingredient can still be seen at the default zoom.
  const largest = metals.sort((a, b) => b.amount - a.amount).slice(0, 4);
  const total = largest.reduce((sum, m) => sum + Math.sqrt(m.amount), 0);
  return largest.map(({ color, amount }) => ({ color, share: Math.sqrt(amount) / total }));
}
