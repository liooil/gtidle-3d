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
  bridge: Pick<GtIdleLiveBridge, 'Game' | 'ITEMS'>,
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
    return { primaryKind: 'none', primaryRatio: 0, hasEnergy: false, energyRatio: 0 };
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

  // 2. 流体容器（储罐 / RC 蓄水器 / 超级缸 / 炼药锅）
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
    return {
      primaryKind: 'fluid',
      primaryRatio: cap > 0 ? clamp01(used / cap) : 0,
      fluidId: mainFluid || info?.fixedFluid,
      hasEnergy,
      energyRatio,
    };
  }

  // 3. 物品容器（木箱 / 大箱子 / 抽屉 / 压缩抽屉 / 模具箱）
  if (nm.entityKind === 'container' || (typeof itemDef.slots === 'number' && itemDef.slots > 0)) {
    let ratio = 0;
    if (itemDef.drawer) {
      // 抽屉按物品总储量占总格容量的比例计算，直观反映满载度
      const slotsTotal = rawEntity && bridge.Game.containerSlots
        ? Number(bridge.Game.containerSlots(rawEntity)) || 0
        : (Number(itemDef.slots) || 0);
      const totalCap = slotsTotal * 64;
      const totalItems = Object.values(nm.items).reduce((s, n) => s + (n > 0 ? n : 0), 0);
      ratio = totalCap > 0 ? clamp01(totalItems / totalCap) : 0;
    } else {
      const st = bridge.Game.storage ? bridge.Game.storage(nm.id, dim) : null;
      const cap = (rawEntity && bridge.Game.containerSlots ? Number(bridge.Game.containerSlots(rawEntity)) : 0)
        || st?.capacity
        || (Number(itemDef.slots) || 0);
      const used = st?.used ?? Object.keys(nm.items).length;
      ratio = cap > 0 ? clamp01(used / cap) : 0;
    }
    return { primaryKind: 'storage', primaryRatio: ratio, hasEnergy, energyRatio };
  }

  // 4. 纯储能 / 发电设备（电池箱 / 充电机 / 涡轮 / 柴油·燃气发电机 / 太阳能）
  const isPurePower = Boolean(
    itemDef.energyStorage || itemDef.charger || itemDef.generatorEut || itemDef.generatorKind || gtType === 'solar'
  );
  if (isPurePower) {
    if (hasEnergy) {
      return { primaryKind: 'energy', primaryRatio: energyRatio, hasEnergy, energyRatio };
    }
    // 电池箱未装电池（容量=0）仍展示空槽
    return { primaryKind: 'energy', primaryRatio: 0, hasEnergy: false, energyRatio: 0 };
  }

  // 5. 锅炉 / 集水器等纯产液设备（无配方进度条但以蒸汽/水储量为主）
  if (itemDef.boiler || gtType === 'collector') {
    const fSlots = rawEntity && bridge.Game.machineFluidSlots ? bridge.Game.machineFluidSlots(rawEntity) : null;
    const primary = fSlots?.slots?.find(s => s.fluid === 'steam') || fSlots?.slots?.find(s => s.fluid === 'water') || fSlots?.slots?.find(s => s.n > 0) || fSlots?.slots?.[0];
    if (primary && primary.capacity > 0) {
      return {
        primaryKind: 'fluid',
        primaryRatio: clamp01(primary.n / primary.capacity),
        fluidId: primary.fluid || (gtType === 'collector' ? 'water' : 'steam'),
        hasEnergy,
        energyRatio,
      };
    }
    if (gtType === 'collector') {
      const water = nm.fluids.water ?? 0;
      return {
        primaryKind: 'fluid',
        primaryRatio: clamp01(water / 16000),
        fluidId: 'water',
        hasEnergy,
        energyRatio,
      };
    }
  }

  // 6. 普通加工机（电动加工机、蒸汽机器、熔炉、多方块高炉/洁净室/冶炼炉等）
  const jobs = (bridge.Game.state as { jobs?: { machines?: string[]; total?: number; remaining?: number }[] }).jobs;
  const prog = rawEntity && nm.entityKind === 'device'
    ? readMachineProgress(rawEntity as GtIdleRawDevice, jobs)
    : 0;
  return { primaryKind: 'progress', primaryRatio: prog, hasEnergy, energyRatio };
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
