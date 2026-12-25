import type { NodeStatus } from '../core/types';
import type { GtIdleNodeMeta, GtIdleRawContainer, GtIdleRawDevice } from '../gtidle/importer';
import type { OverlayMode, TopMeter } from '../render/renderer';
import type { GtIdleLiveBridge } from './bridge';

export type Rgb01 = [number, number, number];

export type TopMeterKind = 'progress' | 'energy' | 'storage' | 'fluid' | 'none';

export interface NodeMeterData {
  /** 常规视图下该节点的主职责条类型 */
  primaryKind: TopMeterKind;
  /** 主职责条填充比例 0..1 */
  primaryRatio: number;
  /** 主流体 ID（流体容器或锅炉蒸汽） */
  fluidId?: string;
  /** 是否具备内部储能（用于电力 Overlay 自动切换显示电量） */
  hasEnergy: boolean;
  /** 内部电量比例 0..1 */
  energyRatio: number;
  /** 是否具备流体槽（用于流体 Overlay 显示流体输出堆积/储量） */
  hasFluid: boolean;
  /** 流体 Overlay 填充比例 0..1（机器优先反映输出流体槽堆积度） */
  fluidRatio: number;
  /** 流体 Overlay 对应的主流体 ID */
  overlayFluidId?: string;
  /** 是否具备物品槽（用于物流 Overlay 显示物品输出堆积/容器储量） */
  hasItem: boolean;
  /** 物流 Overlay 填充比例 0..1（普通多格抽屉取最满一格，机器优先取输出槽） */
  itemRatio: number;
}

const ENERGY_BAR_COLOR: Rgb01 = [0.85, 0.58, 0.87]; // #d993dd 对齐原版 2D 电量条
const ENERGY_LOW_COLOR: Rgb01 = [0.95, 0.36, 0.36];
const STORAGE_OK_COLOR: Rgb01 = [0.68, 0.87, 0.48]; // #b7df87 浅绿
const STORAGE_WARN_COLOR: Rgb01 = [0.96, 0.76, 0.28];
const STORAGE_FULL_COLOR: Rgb01 = [0.98, 0.45, 0.24];
const DEFAULT_FLUID_COLOR: Rgb01 = [0.42, 0.78, 0.90];

const PROGRESS_COLOR: Record<NodeStatus, Rgb01> = {
  running: [0.35, 0.92, 0.55],
  idle: [0.48, 0.58, 0.68],
  stalled: [0.95, 0.75, 0.25],
  'no-power': [0.36, 0.68, 1.0],
  'no-input': [0.96, 0.76, 0.28],
  'output-full': [1.0, 0.52, 0.2],
  depleted: [0.95, 0.3, 0.3],
  'no-vein': [0.7, 0.45, 0.9],
  'no-recipe': [0.55, 0.6, 0.65],
  off: [0.38, 0.4, 0.44],
};

export function hexToRgb01(hex: string): Rgb01 | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const v = parseInt(m[1], 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
}

function clamp01(v: number): number {
  if (!Number.isFinite(v) || v <= 0) return 0;
  return v >= 1 ? 1 : v;
}

/** 从活体设备读取精确加工进度 0..1（优先 prepaid job，再 active，再 mining，最后回退 d.progress） */
export function readMachineProgress(
  rawDev: GtIdleRawDevice,
  jobs?: { machines?: string[]; total?: number; remaining?: number }[],
): number {
  const d = rawDev as GtIdleRawDevice & {
    active?: { total?: number; remaining?: number; progress?: number } | null;
    mining?: { total?: number; remaining?: number } | null;
  };
  const job = (Array.isArray(jobs) ? jobs.find(j => Array.isArray(j.machines) && j.machines.includes(d.id)) : undefined)
    || d.active
    || d.mining;
  if (job && Number.isFinite(job.total) && (job.total ?? 0) > 0 && Number.isFinite(job.remaining)) {
    return clamp01(1 - (job.remaining ?? 0) / (job.total as number));
  }
  if (d.active && typeof d.active.progress === 'number' && Number.isFinite(d.active.progress)) {
    return clamp01(d.active.progress);
  }
  if (typeof d.progress === 'number' && Number.isFinite(d.progress)) {
    return clamp01(d.progress);
  }
  return 0;
}

/** 读取单台设备的完整顶条数据（不依赖 DOM，便于单元测试） */
export function computeNodeMeterData(
  nm: GtIdleNodeMeta,
  rawEntity: GtIdleRawDevice | GtIdleRawContainer | undefined,
  bridge: Pick<GtIdleLiveBridge, 'Game' | 'ITEMS' | 'RECIPE_BY_ID'>,
  dim: string,
): NodeMeterData {
  const itemDef = (bridge.ITEMS?.[nm.gtType] ?? {}) as Record<string, unknown>;
  const gtType = nm.gtType;

  // 1. 纯工具 / 传送门 / 变压器 / 保险箱 / 垃圾桶 / 接线器 / 流体节点 → 不画顶条
  if (
    gtType === 'portal' || gtType === 'gardenPortal' || gtType === 'endPortal' ||
    gtType === 'junction' || gtType === 'itemJunction' || gtType === 'pipeWater' || gtType === 'pipeSteam' ||
    itemDef.manual || itemDef.manualOnly || itemDef.transformer || itemDef.fuseBox || itemDef.trashKind
  ) {
    return {
      primaryKind: 'none', primaryRatio: 0,
      hasEnergy: false, energyRatio: 0,
      hasFluid: false, fluidRatio: 0,
      hasItem: false, itemRatio: 0,
    };
  }

  // 计算内部电量（凡是有 voltage 且 energyCapacity > 0 的设备都具备内部储能，供电力 Overlay 切换查看）
  let hasEnergy = false;
  let energyRatio = 0;
  if (nm.entityKind === 'device' && rawEntity && itemDef.voltage && bridge.Game.energyCapacity) {
    const cap = Number(bridge.Game.energyCapacity(rawEntity)) || 0;
    if (cap > 0) {
      hasEnergy = true;
      const cur = 'energy' in rawEntity && typeof rawEntity.energy === 'number' ? rawEntity.energy : nm.energy;
      energyRatio = clamp01(cur / cap);
    }
  }

  // 计算流体 Overlay 数据（储罐取容器液位；机器优先取输出流体槽最大堆积比，若无输出流体则回退任意流体槽）
  let hasFluid = false;
  let fluidRatio = 0;
  let overlayFluidId: string | undefined;
  if (typeof itemDef.volume === 'number' && itemDef.volume > 0) {
    const info = rawEntity && bridge.Game.fluidStorageInfo ? bridge.Game.fluidStorageInfo(rawEntity) : null;
    const entries = info?.entries ?? Object.entries(nm.fluids).filter(([, n]) => n > 0);
    const cap = info?.capacity || itemDef.volume;
    const used = entries.reduce((sum, [, n]) => sum + n, 0);
    let mainFluid: string | undefined;
    let maxAmt = -1;
    for (const [f, n] of entries) {
      if (n > maxAmt) { maxAmt = n; mainFluid = f; }
    }
    hasFluid = true;
    fluidRatio = cap > 0 ? clamp01(used / cap) : 0;
    overlayFluidId = mainFluid || info?.fixedFluid;
  } else if (nm.entityKind === 'device' && rawEntity) {
    const fInfo = bridge.Game.machineFluidSlots ? bridge.Game.machineFluidSlots(rawEntity) : null;
    const slots = fInfo?.slots ?? [];
    if (slots.length > 0) {
      hasFluid = true;
      const outSet = fInfo?.spec?.output;
      // 若机器当前有运行配方，把配方产物流体也视作输出流体（更精准识别多用途化学反应器/蒸馏室）
      const recipeOutSet = new Set<string>();
      const recId = nm.lastRecipe;
      const rec = recId ? bridge.RECIPE_BY_ID?.[recId] : undefined;
      if (rec) {
        if (rec.out && bridge.ITEMS?.[rec.out]?.fluid) recipeOutSet.add(rec.out);
        for (const k of Object.keys(rec.outputs ?? {})) {
          if (bridge.ITEMS?.[k]?.fluid) recipeOutSet.add(k);
        }
      }
      const isOutFluid = (f: string | null): boolean => {
        if (!f) return false;
        if (recipeOutSet.size > 0) return recipeOutSet.has(f);
        return Boolean(outSet && outSet.has(f));
      };
      // 优先从输出流体槽里挑堆积比例最高的，直观暴露哪台机器快堵液了；若输出槽全空或此机无流体输出，则回退看当前装液最多的槽
      const outSlots = slots.filter(s => s.capacity > 0 && isOutFluid(s.fluid));
      const pickFrom = (list: typeof slots) => {
        let best: (typeof slots)[number] | null = null;
        let bestR = -1;
        for (const s of list) {
          if (s.capacity <= 0) continue;
          const r = clamp01(s.n / s.capacity);
          if (r > bestR) { bestR = r; best = s; }
        }
        return best;
      };
      const chosen = pickFrom(outSlots.filter(s => s.n > 0))
        || (outSlots.length > 0 ? pickFrom(outSlots) : null)
        || pickFrom(slots.filter(s => s.n > 0))
        || pickFrom(slots);
      if (chosen && chosen.capacity > 0) {
        fluidRatio = clamp01(chosen.n / chosen.capacity);
        overlayFluidId = chosen.fluid || undefined;
      }
    } else if (gtType === 'collector') {
      hasFluid = true;
      fluidRatio = clamp01((nm.fluids.water ?? 0) / 16000);
      overlayFluidId = 'water';
    }
  }

  // 常规视图反映整机储量，物流视图突出独立隔间或机器输出槽的堆积。
  let hasItem = false;
  let storageRatio = 0;
  let itemRatio = 0;
  if (nm.entityKind === 'container' || (typeof itemDef.slots === 'number' && itemDef.slots > 0)) {
    if (!(typeof itemDef.volume === 'number' && itemDef.volume > 0)) {
      hasItem = true;
      if (itemDef.drawer) {
        const inventory = (rawEntity && 'inventory' in rawEntity ? rawEntity.inventory : undefined) ?? nm.items ?? {};
        let units: number;
        let cap: number;
        if (rawEntity && bridge.Game.drawerUnits && bridge.Game.drawerCapacity) {
          // 压缩抽屉的用量和容量必须按同一形态链折算，缺少任一接口时一起回退到件数。
          units = bridge.Game.drawerUnits(rawEntity);
          cap = bridge.Game.drawerCapacity(rawEntity);
        } else {
          units = Object.values(inventory).reduce((s, n) => s + (n > 0 ? n : 0), 0);
          const slots = rawEntity && bridge.Game.containerSlots ? bridge.Game.containerSlots(rawEntity) : itemDef.slots;
          cap = Number(slots) * 64;
        }
        storageRatio = cap > 0 ? clamp01(units / cap) : 0;
        itemRatio = storageRatio;
        const compartments = Number(itemDef.compartments);
        if (!itemDef.compacting && compartments > 1 && cap > 0) {
          // 普通抽屉每种物品独占一格。用整机容量反推单格容量，包含升级和降级。
          const fullest = Object.values(inventory).reduce((max, n) => n > max ? n : max, 0);
          if (fullest > 0) itemRatio = clamp01(fullest / (cap / compartments));
        }
      } else {
        const st = rawEntity && bridge.Game.storage ? bridge.Game.storage(nm.id, dim) : null;
        const cap = (rawEntity && bridge.Game.containerSlots ? Number(bridge.Game.containerSlots(rawEntity)) : 0)
          || st?.capacity
          || (Number(itemDef.slots) || 0);
        const used = st?.used ?? Object.keys(nm.items).length;
        storageRatio = cap > 0 ? clamp01(used / cap) : 0;
        itemRatio = storageRatio;
      }
    }
  } else if (nm.entityKind === 'device' && rawEntity) {
    const slotSpec = bridge.Game.itemSlots ? bridge.Game.itemSlots(rawEntity) : null;
    const outCap = slotSpec?.out ?? 0;
    const inCap = slotSpec?.in ?? 0;
    const side: 'out' | 'in' | null = outCap > 0 ? 'out' : (inCap > 0 ? 'in' : null);
    if (side) {
      hasItem = true;
      const capSlots = side === 'out' ? outCap : inCap;
      // 按物品堆叠总件数 / (槽位数 × 64) 衡量真实堆积程度（1 个输出槽放 32 个显示 50%，放满 64 个显示 100%）
      const dev = rawEntity as GtIdleRawDevice;
      const cells = bridge.Game.machineItemCells ? bridge.Game.machineItemCells(rawEntity, side) : null;
      if (cells && cells.length > 0) {
        const totalItems = cells.reduce((s, c) => s + (c && c.n > 0 ? c.n : 0), 0);
        const denom = Math.max(capSlots, cells.length) * 64;
        itemRatio = denom > 0 ? clamp01(totalItems / denom) : 0;
      } else {
        const buf = side === 'out' ? dev.itemBuffer?.out : dev.itemBuffer?.in;
        const totalItems = Object.values(buf ?? {}).reduce((s, n) => s + (n > 0 ? n : 0), 0);
        itemRatio = capSlots > 0 ? clamp01(totalItems / (capSlots * 64)) : 0;
      }
    }
  }

  // 2. 流体容器（储罐 / RC 蓄水器 / 超级缸 / 炼药锅）
  if (typeof itemDef.volume === 'number' && itemDef.volume > 0) {
    return {
      primaryKind: 'fluid',
      primaryRatio: fluidRatio,
      fluidId: overlayFluidId,
      hasEnergy,
      energyRatio,
      hasFluid,
      fluidRatio,
      overlayFluidId,
      hasItem,
      itemRatio,
    };
  }

  // 3. 物品容器（木箱 / 大箱子 / 抽屉 / 压缩抽屉 / 模具箱）
  if (nm.entityKind === 'container' || (typeof itemDef.slots === 'number' && itemDef.slots > 0)) {
    return {
      primaryKind: 'storage', primaryRatio: storageRatio,
      hasEnergy, energyRatio,
      hasFluid, fluidRatio, overlayFluidId,
      hasItem, itemRatio,
    };
  }

  // 4. 纯储能 / 发电设备（电池箱 / 充电机 / 涡轮 / 柴油·燃气发电机 / 太阳能）
  const isPurePower = Boolean(
    itemDef.energyStorage || itemDef.charger || itemDef.generatorEut || itemDef.generatorKind || gtType === 'solar'
  );
  if (isPurePower) {
    if (hasEnergy) {
      return {
        primaryKind: 'energy', primaryRatio: energyRatio,
        hasEnergy, energyRatio,
        hasFluid, fluidRatio, overlayFluidId,
        hasItem, itemRatio,
      };
    }
    // 电池箱未装电池（容量=0）仍展示空槽
    return {
      primaryKind: 'energy', primaryRatio: 0,
      hasEnergy: false, energyRatio: 0,
      hasFluid, fluidRatio, overlayFluidId,
      hasItem, itemRatio,
    };
  }

  // 5. 锅炉 / 集水器等纯产液设备（无配方进度条但以蒸汽/水储量为主）
  if (itemDef.boiler || gtType === 'collector') {
    if (hasFluid) {
      return {
        primaryKind: 'fluid',
        primaryRatio: fluidRatio,
        fluidId: overlayFluidId || (gtType === 'collector' ? 'water' : 'steam'),
        hasEnergy,
        energyRatio,
        hasFluid,
        fluidRatio,
        overlayFluidId: overlayFluidId || (gtType === 'collector' ? 'water' : 'steam'),
        hasItem,
        itemRatio,
      };
    }
  }

  // 6. 普通加工机（电动加工机、蒸汽机器、熔炉、多方块高炉/洁净室/冶炼炉等）
  const jobs = (bridge.Game.state as { jobs?: { machines?: string[]; total?: number; remaining?: number }[] }).jobs;
  const prog = rawEntity && nm.entityKind === 'device'
    ? readMachineProgress(rawEntity as GtIdleRawDevice, jobs)
    : 0;
  return {
    primaryKind: 'progress', primaryRatio: prog,
    hasEnergy, energyRatio,
    hasFluid, fluidRatio, overlayFluidId,
    hasItem, itemRatio,
  };
}

/** 将 NodeMeterData + 运行状态 + 当前 Overlay 视图转为最终渲染给 WebGL2 的 TopMeter */
export function resolveTopMeter(
  data: NodeMeterData | undefined,
  status: NodeStatus,
  overlay: OverlayMode,
  fluidColorOf: (fluidId?: string) => Rgb01,
): TopMeter | null {
  if (!data) return null;

  // 电力 Overlay：所有具备内部储能的机器（电动加工机 + 电池箱 + 发电机）统一显示内部电量百分比！
  if (overlay === 'power') {
    if (data.hasEnergy) {
      const col: Rgb01 = status === 'no-power' || data.energyRatio < 0.12 ? ENERGY_LOW_COLOR : ENERGY_BAR_COLOR;
      return { ratio: data.energyRatio, color: col };
    }
    if (data.primaryKind === 'energy') {
      return { ratio: 0, color: ENERGY_LOW_COLOR };
    }
    return null;
  }

  // 流体 Overlay：储罐与所有带流体槽的机器统一显示流体储量/输出堆积比例（带对应流体颜色）
  if (overlay === 'fluid') {
    if (data.hasFluid) {
      return { ratio: data.fluidRatio, color: fluidColorOf(data.overlayFluidId) };
    }
    return null;
  }

  // 物流 Overlay：箱子/抽屉与所有带物品槽的机器统一显示物品储量/输出堆积度（绿 → 黄 → 橙红预警）
  if (overlay === 'item') {
    if (data.hasItem) {
      const col: Rgb01 = data.itemRatio >= 0.95
        ? STORAGE_FULL_COLOR
        : data.itemRatio >= 0.8
          ? STORAGE_WARN_COLOR
          : STORAGE_OK_COLOR;
      return { ratio: data.itemRatio, color: col };
    }
    return null;
  }

  switch (data.primaryKind) {
    case 'none':
      return null;
    case 'energy': {
      const col: Rgb01 = status === 'no-power' || data.energyRatio < 0.12 ? ENERGY_LOW_COLOR : ENERGY_BAR_COLOR;
      return { ratio: data.primaryRatio, color: col };
    }
    case 'storage': {
      const col: Rgb01 = data.primaryRatio >= 0.95
        ? STORAGE_FULL_COLOR
        : data.primaryRatio >= 0.8
          ? STORAGE_WARN_COLOR
          : STORAGE_OK_COLOR;
      return { ratio: data.primaryRatio, color: col };
    }
    case 'fluid': {
      const col = fluidColorOf(data.fluidId);
      return { ratio: data.primaryRatio, color: col };
    }
    case 'progress': {
      const col = PROGRESS_COLOR[status] ?? PROGRESS_COLOR.idle;
      // 异常停机（缺电 / 缺料 / 输出满）即使进度为 0 也保持满条告警色，避免异常被空槽吞没
      const isAlert = status === 'no-power' || status === 'no-input' || status === 'output-full' || status === 'depleted';
      if (isAlert && data.primaryRatio <= 0.02) {
        return { ratio: 1, color: col };
      }
      // 运行中若周期极短（<250ms 采样常落在 0）给一个最小可见绿条提示处于工作状态
      const ratio = status === 'running' ? Math.max(0.12, data.primaryRatio) : data.primaryRatio;
      return { ratio, color: col };
    }
  }
}

/** 流体代表色缓存器：优先 BUCKET_FLUID_COLORS 与 FLUID_TEXTURES.tint，其次异步采样同源贴图平均色 */
export class FluidColorCache {
  private cache = new Map<string, Rgb01>();
  private loading = new Set<string>();
  dirty = false;

  constructor(private bridge: GtIdleLiveBridge) {}

  colorOf(fluidId?: string): Rgb01 {
    if (!fluidId) return DEFAULT_FLUID_COLOR;
    const hit = this.cache.get(fluidId);
    if (hit) return hit;

    // 1. 优先读取原版 BUCKET_FLUID_COLORS
    const hex = this.bridge.BUCKET_FLUID_COLORS?.[fluidId];
    if (hex) {
      const rgb = hexToRgb01(hex);
      if (rgb) {
        this.cache.set(fluidId, rgb);
        return rgb;
      }
    }

    // 2. 优先读取 FLUID_TEXTURES[id].tint
    const spec = this.bridge.FLUID_TEXTURES?.[fluidId];
    if (spec?.tint && spec.tint.length === 3) {
      const rgb: Rgb01 = [spec.tint[0] / 255, spec.tint[1] / 255, spec.tint[2] / 255];
      this.cache.set(fluidId, rgb);
      return rgb;
    }

    // 3. 异步采样流体贴图主色（首帧返回默认青色，采样完成后置 dirty=true 触发重建）
    if (!this.loading.has(fluidId) && typeof Image !== 'undefined' && typeof document !== 'undefined') {
      const asset = spec?.asset || this.bridge.ITEMS?.[fluidId]?.icon;
      const url = asset && this.bridge.assetURL ? this.bridge.assetURL(asset) : '';
      if (url) {
        this.loading.add(fluidId);
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
          try {
            const frame = spec?.frame ?? [0, 0, Math.min(32, img.naturalWidth || 16), Math.min(32, img.naturalHeight || 16)];
            const c = document.createElement('canvas');
            c.width = 8;
            c.height = 8;
            const ctx = c.getContext('2d');
            if (ctx) {
              ctx.drawImage(img, frame[0], frame[1], frame[2], frame[3], 0, 0, 8, 8);
              const px = ctx.getImageData(0, 0, 8, 8).data;
              let r = 0, g = 0, b = 0, w = 0;
              for (let i = 0; i < px.length; i += 4) {
                if (px[i + 3] < 40) continue;
                r += px[i]; g += px[i + 1]; b += px[i + 2]; w++;
              }
              if (w > 0) {
                // 适度提亮暗色流体（如石油），确保在深色底槽中肉眼可辨
                const rr = r / w / 255, gg = g / w / 255, bb = b / w / 255;
                const lum = 0.299 * rr + 0.587 * gg + 0.114 * bb;
                const boost = lum < 0.28 ? (0.28 / Math.max(0.08, lum)) : 1;
                this.cache.set(fluidId, [Math.min(1, rr * boost), Math.min(1, gg * boost), Math.min(1, bb * boost)]);
                this.dirty = true;
              }
            }
          } catch { /* ignore */ }
        };
        img.src = url;
      }
    }
    return DEFAULT_FLUID_COLOR;
  }
}
