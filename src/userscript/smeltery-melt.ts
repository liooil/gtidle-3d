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

type Casting = GtIdleRawDevice['casting'];

/** One real furnace only. No liquid means the floor remains visible. */
export function smelteryTopColor(casting: Casting): number | undefined {
  if (!casting?.molten) return;
  const { molten, order = [] } = casting;
  const valid = (key: string): key is keyof typeof colors => Object.hasOwn(colors, key) &&
    Number.isFinite(molten[key]) && molten[key] > 0;

  // Mirror smelteryLayers bottom-to-top without mutating the live order.
  const layers = order.filter(valid);
  for (const key of Object.keys(molten)) {
    if (valid(key) && !layers.includes(key)) layers.push(key);
  }
  const top = layers.at(-1);
  return top === undefined ? undefined : colors[top];
}

export function smelterySurface(casting?: Casting, devices: GtIdleRawDevice[] = []): number {
  const selected = smelteryTopColor(casting);
  if (selected !== undefined) return selected;
  for (const d of devices) {
    if (!d.deployed || d.type !== 'smeltery') continue;
    const other = smelteryTopColor(d.casting);
    if (other !== undefined) return other;
  }
  // Empty collection portrait only. Never add a layer to the actual furnace.
  return colors.steel;
}
