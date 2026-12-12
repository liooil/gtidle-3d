// 从已解压的 GT5U 源码里抽出机器/机壳/多方块/物品形状贴图，归一化命名并生成 manifest.json。
// 用法：node scripts/extract-assets.mjs  （需先跑过 fetch-gtnh.mjs）
import fs from 'node:fs';
import path from 'node:path';

const TMP = process.env.TEMP || '/tmp';
const src = path.join(TMP, 'gt5u', 'GT5-Unofficial-master', 'src/main/resources/assets/gregtech/textures');
const out = path.resolve('public/assets/gt5u');
fs.mkdirSync(out, { recursive: true });

for (const f of fs.readdirSync(out)) {
  if (f.endsWith('.png') && !f.startsWith('mc_') && !/^atlas(\.[a-f0-9]+)?\.png$/.test(f)) fs.unlinkSync(path.join(out, f));
}

const blocks = path.join(src, 'blocks');
const basic = path.join(blocks, 'basicmachines');
const iconsets = path.join(blocks, 'iconsets');
const shapesDir = path.join(src, 'items/materialicons');

const manifest = { casings: {}, machines: {}, multiblocks: {}, pipes: {}, shapes: {}, items: {}, extra: {} };
const missing = [];

function copy(srcPath, name, optional = false) {
  if (!fs.existsSync(srcPath)) {
    if (!optional) missing.push(name + ' <- ' + path.relative(src, srcPath));
    return null;
  }
  fs.copyFileSync(srcPath, path.join(out, name + '.png'));
  return name + '.png';
}

// ── 机壳（ULV / Bronze / BronzeBricks / Steel / LV / MV / HV / SolidSteel / Tank / Plascrete）
const CASINGS = {
  ulv: ['MACHINE_ULV_SIDE', 'MACHINE_ULV_TOP'],
  bronze: ['MACHINE_BRONZE_SIDE', 'MACHINE_BRONZE_TOP'],
  bronze_bricks: ['MACHINE_BRONZEBRICKS_SIDE', 'MACHINE_BRONZEBRICKS_TOP'],
  steel: ['MACHINE_STEEL_SIDE', 'MACHINE_STEEL_TOP'],
  lv: ['MACHINE_LV_SIDE', 'MACHINE_LV_TOP'],
  mv: ['MACHINE_MV_SIDE', 'MACHINE_MV_TOP'],
  hv: ['MACHINE_HV_SIDE', 'MACHINE_HV_TOP'],
  solid_steel: ['MACHINE_CASING_SOLID_STEEL', 'MACHINE_CASING_SOLID_STEEL'],
  tank: ['MACHINE_CASING_TANK', 'MACHINE_CASING_TANK'],
  plascrete: ['BLOCK_PLASCRETE', 'BLOCK_PLASCRETE'],
  bronze_plated: ['MACHINE_BRONZEPLATEDBRICKS', 'MACHINE_BRONZEPLATEDBRICKS'],
};
for (const [id, [side, top]] of Object.entries(CASINGS)) {
  manifest.casings[id] = {
    side: copy(path.join(iconsets, side + '.png'), 'casing_' + id + '_side'),
    top: copy(path.join(iconsets, top + '.png'), 'casing_' + id + '_top'),
  };
}

// ── 单方块机器的正面/顶面透明覆盖层 ─────────────────────
const MACHINES = {
  // 本体 v1 机器
  steam_furnace: ['electric_furnace', 'bronze'],
  steam_macerator: ['macerator', 'bronze'],
  steam_compressor: ['compressor', 'bronze'],
  steam_alloy_furnace: ['alloy_smelter', 'bronze'],
  rubber_extractor: ['extractor', 'bronze'],
  miner: ['miner', 'bronze'],
  lv_macerator: ['macerator', 'lv'],
  lv_alloy_furnace: ['alloy_smelter', 'lv'],
  lv_bender: ['bender', 'lv'],
  lv_wiremill: ['wiremill', 'lv'],
  lv_assembler: ['assembler', 'lv'],
  lv_miner: ['miner', 'lv'],
  water_pump: ['pump', 'bronze'],

  // GTIdle 存档扩展单方块机器（LV / MV / HV）
  gt_centrifuge_lv: ['centrifuge', 'lv'],
  gt_centrifuge_mv: ['centrifuge', 'mv'],
  gt_electrolyzer_lv: ['electrolyzer', 'lv'],
  gt_electrolyzer_mv: ['electrolyzer', 'mv'],
  gt_chemical_reactor_lv: ['chemical_reactor', 'lv'],
  gt_chemical_reactor_mv: ['chemical_reactor', 'mv'],
  gt_fluid_extractor_lv: ['fluid_extractor', 'lv'],
  gt_brewery_lv: ['fermenter', 'lv'],
  gt_electric_furnace_lv: ['electric_furnace', 'lv'],
  gt_distillery_lv: ['distillery', 'lv'],
  gt_fluid_canner_lv: ['fluid_canner', 'lv'],
  gt_canner_lv: ['canner', 'lv'],
  gt_pump_lv: ['pump', 'lv'],
  gt_circuit_assembler_lv: ['circuitassembler', 'lv'],
  gt_polarizer_lv: ['polarizer', 'lv'],
  gt_extruder_mv: ['extruder', 'mv'],
  gt_lathe_lv: ['lathe', 'lv'],
  gt_ore_washer_lv: ['ore_washer', 'lv'],
  gt_forge_hammer_lv: ['hammer', 'lv'],
  gt_assembler_mv: ['assembler', 'mv'],
  gt_assembler_hv: ['assembler', 'hv'],
  gt_mixer_lv: ['mixer', 'lv'],
  gt_mixer_mv: ['mixer', 'mv'],
  gt_sifter_lv: ['sifter', 'lv'],
  gt_cutter_lv: ['cutter', 'lv'],
  gt_cutter_mv: ['cutter', 'mv'],
  gt_laser_engraver_lv: ['laser_engraver', 'lv'],
  gt_laser_engraver_mv: ['laser_engraver', 'mv'],
  gt_chemical_bath_mv: ['chemical_bath', 'mv'],
  gt_compressor_lv: ['compressor', 'lv'],
  gt_fluid_solidifier_lv: ['fluid_solidifier', 'lv'],
  gt_forming_press_lv: ['press', 'lv'],
};
for (const [id, [gt, casing]] of Object.entries(MACHINES)) {
  const dir = path.join(basic, gt);
  manifest.machines[id] = {
    casing,
    front: copy(path.join(dir, 'OVERLAY_FRONT.png'), 'ov_' + id + '_front', true),
    frontActive: copy(path.join(dir, 'OVERLAY_FRONT_ACTIVE.png'), 'ov_' + id + '_front_active', true),
    top: copy(path.join(dir, 'OVERLAY_TOP.png'), 'ov_' + id + '_top', true),
    topActive: copy(path.join(dir, 'OVERLAY_TOP_ACTIVE.png'), 'ov_' + id + '_top_active', true),
  };
}

// 蒸汽熔炉优先用 GT 的 OVERLAY_FRONT_STEAM_FURNACE
const steamFurnaceFront = path.join(iconsets, 'OVERLAY_FRONT_STEAM_FURNACE.png');
if (fs.existsSync(steamFurnaceFront)) {
  manifest.machines.steam_furnace.front = copy(steamFurnaceFront, 'ov_steam_furnace_front');
  manifest.machines.steam_furnace.frontActive = copy(
    path.join(iconsets, 'OVERLAY_FRONT_STEAM_FURNACE_ACTIVE.png'),
    'ov_steam_furnace_front_active',
    true,
  );
}

// 小型燃煤锅炉 / 高压太阳能锅炉
manifest.machines.steam_boiler = {
  casing: 'bronze_bricks',
  front: copy(path.join(iconsets, 'BOILER_FRONT.png'), 'ov_steam_boiler_front'),
  frontActive: copy(path.join(iconsets, 'BOILER_FRONT_ACTIVE.png'), 'ov_steam_boiler_front_active', true),
  top: null,
  topActive: null,
};
manifest.machines.gt_hp_solar = {
  casing: 'steel',
  front: copy(path.join(iconsets, 'BOILER_FRONT.png'), 'ov_hp_solar_front', true),
  frontActive: null,
  top: copy(path.join(iconsets, 'BOILER_SOLAR.png'), 'ov_hp_solar_top', true),
  topActive: null,
};

// 蒸汽涡轮（LV / MV）、柴油机（LV / MV / HV）、燃气轮机（MV）
manifest.machines.steam_turbine = {
  casing: 'lv',
  front: copy(path.join(iconsets, 'STEAM_TURBINE_SIDE.png'), 'ov_steam_turbine_front'),
  frontActive: copy(path.join(iconsets, 'STEAM_TURBINE_SIDE_ACTIVE.png'), 'ov_steam_turbine_front_active', true),
  top: null,
  topActive: null,
};
manifest.machines.gt_steam_turbine_mv = {
  casing: 'mv',
  front: copy(path.join(iconsets, 'STEAM_TURBINE_SIDE.png'), 'ov_steam_turbine_mv_front'),
  frontActive: copy(path.join(iconsets, 'STEAM_TURBINE_SIDE_ACTIVE.png'), 'ov_steam_turbine_mv_front_active', true),
  top: null,
  topActive: null,
};
for (const [id, casing] of [['gt_diesel_lv', 'lv'], ['gt_diesel_mv', 'mv'], ['gt_diesel_hv', 'hv']]) {
  manifest.machines[id] = {
    casing,
    front: copy(path.join(iconsets, 'DIESEL_GENERATOR_TOP.png'), 'ov_' + id + '_front', true),
    frontActive: copy(path.join(iconsets, 'DIESEL_GENERATOR_TOP_ACTIVE.png'), 'ov_' + id + '_front_active', true),
    top: copy(path.join(iconsets, 'DIESEL_GENERATOR_TOP.png'), 'ov_' + id + '_top', true),
    topActive: copy(path.join(iconsets, 'DIESEL_GENERATOR_TOP_ACTIVE.png'), 'ov_' + id + '_top_active', true),
  };
}
manifest.machines.gt_gas_turbine_mv = {
  casing: 'mv',
  front: copy(path.join(iconsets, 'GAS_TURBINE_SIDE.png'), 'ov_gas_turbine_mv_front', true),
  frontActive: copy(path.join(iconsets, 'GAS_TURBINE_SIDE_ACTIVE.png'), 'ov_gas_turbine_mv_front_active', true),
  top: null,
  topActive: null,
};

// 储物箱 / 电池缓冲 / 变压器 / 流体罐
manifest.machines.chest = {
  casing: 'lv',
  front: copy(path.join(iconsets, 'AUTOMATION_CHESTBUFFER.png'), 'ov_chest_front'),
  frontActive: null,
  top: null,
  topActive: null,
};
manifest.machines.battery_buffer = {
  casing: 'lv',
  front: copy(path.join(iconsets, 'OVERLAY_ENERGY_OUT_MULTI_4A_LV.png'), 'ov_battery_front'),
  frontActive: null,
  top: null,
  topActive: null,
};
manifest.machines.gt_battery_mv = {
  casing: 'mv',
  front: copy(path.join(iconsets, 'OVERLAY_ENERGY_OUT_MULTI_4A_MV.png'), 'ov_battery_mv_front', true),
  frontActive: null,
  top: null,
  topActive: null,
};
manifest.machines.gt_transformer_mvlv = {
  casing: 'mv',
  front: copy(path.join(iconsets, 'OVERLAY_ENERGY_IN_MV.png'), 'ov_transformer_mvlv_front', true),
  frontActive: null,
  top: copy(path.join(iconsets, 'OVERLAY_ENERGY_OUT_LV.png'), 'ov_transformer_mvlv_top', true),
  topActive: null,
};
manifest.machines.gt_tank = {
  casing: 'tank',
  front: copy(path.join(iconsets, 'MACHINE_CASING_TANK_8.png'), 'ov_gt_tank_front', true),
  frontActive: null,
  top: null,
  topActive: null,
};
manifest.machines.gt_drawer = {
  casing: 'ulv',
  front: copy(path.join(iconsets, 'AUTOMATION_SUPERBUFFER.png'), 'ov_gt_drawer_front', true),
  frontActive: null,
  top: null,
  topActive: null,
};

// ── 多方块 ──────────────────────────────────────────────
manifest.multiblocks = {
  brick_blast_furnace: {
    all: copy(path.join(iconsets, 'MACHINE_CASING_BRICKEDBLASTFURNACE_INACTIVE.png'), 'mb_bbf'),
    body: copy(path.join(iconsets, 'MACHINE_CASING_DENSEBRICKS.png'), 'mb_densebricks'),
    active: copy(path.join(iconsets, 'MACHINE_CASING_BRICKEDBLASTFURNACE_ACTIVE.png'), 'mb_bbf_active'),
  },
  coke_oven: {
    all: copy(path.join(iconsets, 'COKE_OVEN_CASING.png'), 'mb_coke'),
    body: copy(path.join(iconsets, 'COKE_OVEN_CASING.png'), 'mb_coke_body'),
    overlay: copy(path.join(iconsets, 'COKE_OVEN_OVERLAY_INACTIVE.png'), 'mb_coke_ov'),
    active: copy(path.join(iconsets, 'COKE_OVEN_OVERLAY_ACTIVE.png'), 'mb_coke_ov_active'),
  },
  gt_ebf: {
    all: copy(path.join(iconsets, 'MACHINE_CASING_SOLID_STEEL.png'), 'mb_ebf_body'),
    body: copy(path.join(iconsets, 'MACHINE_CASING_SOLID_STEEL.png'), 'mb_ebf_body2'),
    coil: copy(path.join(iconsets, 'MACHINE_COIL_KANTHAL.png'), 'mb_ebf_coil', true),
    overlay: copy(path.join(iconsets, 'OVERLAY_FRONT_ELECTRIC_BLAST_FURNACE.png'), 'mb_ebf_ov', true),
    active: copy(path.join(iconsets, 'OVERLAY_FRONT_ELECTRIC_BLAST_FURNACE_ACTIVE.png'), 'mb_ebf_ov_active', true),
  },
  gt_cleanroom: {
    all: copy(path.join(iconsets, 'BLOCK_PLASCRETE.png'), 'mb_cleanroom_body'),
    body: copy(path.join(iconsets, 'BLOCK_PLASCRETE.png'), 'mb_cleanroom_body2'),
    overlay: copy(path.join(iconsets, 'MACHINE_CASING_GRATE.png'), 'mb_cleanroom_ov', true),
  },
  gt_steam_grinder: {
    all: copy(path.join(iconsets, 'MACHINE_BRONZEPLATEDBRICKS.png'), 'mb_grinder_body'),
    body: copy(path.join(iconsets, 'MACHINE_BRONZEPLATEDBRICKS.png'), 'mb_grinder_body2'),
    overlay: copy(path.join(basic, 'macerator/OVERLAY_FRONT.png'), 'mb_grinder_ov', true),
    active: copy(path.join(basic, 'macerator/OVERLAY_FRONT_ACTIVE.png'), 'mb_grinder_ov_active', true),
  },
  gt_rc_tank: {
    all: copy(path.join(iconsets, 'MACHINE_CASING_TANK.png'), 'mb_tank_body'),
    body: copy(path.join(iconsets, 'MACHINE_CASING_TANK.png'), 'mb_tank_body2'),
    overlay: copy(path.join(iconsets, 'MACHINE_CASING_TANK_10.png'), 'mb_tank_ov', true),
  },
};

// ── 管道 / 电缆 ─────────────────────────────────────────
manifest.pipes = {
  item: copy(path.join(iconsets, 'MACHINE_CASING_ITEM_PIPE_TIN.png'), 'pipe_item'),
  fluid: copy(path.join(iconsets, 'MACHINE_CASING_PIPE_BRONZE.png'), 'pipe_fluid'),
  power: copy(path.join(iconsets, 'MACHINE_CASING_CABLE.png'), 'pipe_power'),
};

// ── 物品形状（灰度遮罩，运行时按材质着色） ───────────────
const SHAPES = {
  ingot: ['METALLIC', 'ingot'],
  plate: ['METALLIC', 'plate'],
  dust: ['METALLIC', 'dust'],
  dustFine: ['FINE', 'dust'],
  nugget: ['METALLIC', 'nugget'],
  oreRaw: ['DULL', 'oreRaw'],
  gear: ['REFINED', 'gearGt'],
  stick: ['FINE', 'stick'],
  gem: ['REFINED', 'gem'],
};
for (const [key, [set, shape]] of Object.entries(SHAPES)) {
  const p = path.join(shapesDir, set, shape + '.png');
  const n = copy(p, 'shape_' + key);
  if (!n) continue;
  manifest.shapes[key] = n;
  const ov = path.join(shapesDir, set, shape + '_OVERLAY.png');
  if (fs.existsSync(ov)) manifest.shapes[key + 'Overlay'] = copy(ov, 'shape_' + key + '_overlay');
}

const itemsTexDir = path.join(src, 'items');
manifest.items.lv_scanner = copy(path.join(itemsTexDir, 'gt.sensorcard.png'), 'item_lv_scanner', true);

fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log('missing:', missing.length ? missing : 'none');
console.log('files:', fs.readdirSync(out).length);