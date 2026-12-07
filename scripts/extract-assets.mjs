// 从已解压的 GT5U 源码里抽出机器/机壳/物品形状贴图，归一化命名并生成 manifest.json。
// 用法：node scripts/extract-assets.mjs  （需先跑过 fetch-gtnh.mjs）
import fs from 'node:fs';
import path from 'node:path';

const TMP = process.env.TEMP || '/tmp';
const src = path.join(TMP, 'gt5u', 'GT5-Unofficial-master', 'src/main/resources/assets/gregtech/textures');
const out = path.resolve('public/assets/gt5u');
fs.mkdirSync(out, { recursive: true });

// 清理旧 png，防止残留孤儿贴图
for (const f of fs.readdirSync(out)) {
  if (f.endsWith('.png')) fs.unlinkSync(path.join(out, f));
}

const blocks = path.join(src, 'blocks');
const basic = path.join(blocks, 'basicmachines');
const iconsets = path.join(blocks, 'iconsets');
const shapesDir = path.join(src, 'items/materialicons');

const manifest = { casings: {}, machines: {}, multiblocks: {}, pipes: {}, shapes: {}, items: {} };
const missing = [];

function copy(srcPath, name, optional = false) {
  if (!fs.existsSync(srcPath)) {
    if (!optional) missing.push(name + ' <- ' + path.relative(src, srcPath));
    return null;
  }
  fs.copyFileSync(srcPath, path.join(out, name + '.png'));
  return name + '.png';
}

// ── 机壳（含青铜砖壳用于燃煤锅炉） ──────────────────────
const CASINGS = {
  bronze: ['MACHINE_BRONZE_SIDE', 'MACHINE_BRONZE_TOP'],
  bronze_bricks: ['MACHINE_BRONZEBRICKS_SIDE', 'MACHINE_BRONZEBRICKS_TOP'],
  steel: ['MACHINE_STEEL_SIDE', 'MACHINE_STEEL_TOP'],
  lv: ['MACHINE_LV_SIDE', 'MACHINE_LV_TOP'],
};
for (const [id, [side, top]] of Object.entries(CASINGS)) {
  manifest.casings[id] = {
    side: copy(path.join(iconsets, side + '.png'), 'casing_' + id + '_side'),
    top: copy(path.join(iconsets, top + '.png'), 'casing_' + id + '_top'),
  };
}

// ── 单方块机器的正面/顶面透明覆盖层 ─────────────────────
const MACHINES = {
  // id: [GT basicmachines 名, 机壳]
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
};
for (const [id, [gt, casing]] of Object.entries(MACHINES)) {
  const dir = path.join(basic, gt);
  manifest.machines[id] = {
    casing,
    front: copy(path.join(dir, 'OVERLAY_FRONT.png'), 'ov_' + id + '_front'),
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

// 小型燃煤锅炉：青铜砖壳 + BOILER_FRONT
manifest.machines.steam_boiler = {
  casing: 'bronze_bricks',
  front: copy(path.join(iconsets, 'BOILER_FRONT.png'), 'ov_steam_boiler_front'),
  frontActive: copy(path.join(iconsets, 'BOILER_FRONT_ACTIVE.png'), 'ov_steam_boiler_front_active', true),
  top: null,
  topActive: null,
};

// LV 蒸汽涡轮：LV 机壳 + STEAM_TURBINE_SIDE（原版 LV Basic Steam Turbine）
manifest.machines.steam_turbine = {
  casing: 'lv',
  front: copy(path.join(iconsets, 'STEAM_TURBINE_SIDE.png'), 'ov_steam_turbine_front'),
  frontActive: copy(path.join(iconsets, 'STEAM_TURBINE_SIDE_ACTIVE.png'), 'ov_steam_turbine_front_active', true),
  top: null,
  topActive: null,
};

// 储物箱：LV 机壳 + GT Chest Buffer
manifest.machines.chest = {
  casing: 'lv',
  front: copy(path.join(iconsets, 'AUTOMATION_CHESTBUFFER.png'), 'ov_chest_front'),
  frontActive: null,
  top: null,
  topActive: null,
};

// 电池缓冲：LV 机壳 + 4A LV 能源输出口
manifest.machines.battery_buffer = {
  casing: 'lv',
  front: copy(path.join(iconsets, 'OVERLAY_ENERGY_OUT_MULTI_4A_LV.png'), 'ov_battery_front'),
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

// ── 专用物品贴图（勘探扫描卡） ───────────────────────────
const itemsTexDir = path.join(src, 'items');
manifest.items.lv_scanner = copy(path.join(itemsTexDir, 'gt.sensorcard.png'), 'item_lv_scanner', true);

fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log('missing:', missing.length ? missing : 'none');
console.log('files:', fs.readdirSync(out).length);