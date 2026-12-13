import type { GtIdleScene } from '../gtidle/importer';
import type { GtIdleLiveBridge } from './bridge';
import { formatCount } from './transfer';

const CELL_PX = 128;
const GRID_COLS = 16; // 16 × 16 = 256 个抽屉同时独立超清渲染（2048×2048）
const ATLAS_PX = CELL_PX * GRID_COLS;

interface DrawerSlot {
  item: string;
  n: number;
}

interface DrawerEntry {
  slot: number;
  sig: string;
  uv: [number, number, number, number];
}

function loadIcon(url: string): Promise<HTMLImageElement | null> {
  if (!url) return Promise.resolve(null);
  return new Promise(resolve => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function drawCountBadge(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  fontSize: number,
  maxWidth: number,
): void {
  ctx.save();
  ctx.font = `700 ${fontSize}px ui-monospace, Consolas, "Segoe UI", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const metrics = ctx.measureText(text);
  const bw = Math.min(maxWidth, Math.ceil(metrics.width) + 10);
  const bh = fontSize + 5;
  ctx.fillStyle = 'rgba(18, 12, 6, 0.78)';
  ctx.fillRect(Math.round(cx - bw / 2), Math.round(cy - bh / 2), bw, bh);
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.95)';
  ctx.strokeText(text, cx, cy + 0.5, maxWidth);
  ctx.fillStyle = '#fff9eb';
  ctx.fillText(text, cx, cy + 0.5, maxWidth);
  ctx.restore();
}

/**
 * MC Storage Drawers 风格 3D 抽屉正面绘制管理器（128×128/格 超清渲染）：
 * - 在独立 2048×2048 贴花画布上，为每个有物品的抽屉分配一个 128×128 格子；
 * - 按抽屉规格（1×1 单格 / 1×2 上下双格 / 2×2 四格）精准对准木框内部凹槽，绘制 GTIdle 原生物品图标 + 醒目数量标签；
 * - 透明背景叠加在 3D 橡木抽屉正面，保留完整木框、阴影与等距 3D 透视。
 */
export class DrawerFaceManager {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private entries = new Map<string, DrawerEntry>();
  private nextSlot = 0;
  private iconCache = new Map<string, HTMLImageElement | null>();
  private loadingIcons = new Set<string>();
  private pendingRedraw = false;
  dirty = false;

  constructor(private bridge: GtIdleLiveBridge) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = ATLAS_PX;
    this.canvas.height = ATLAS_PX;
    this.ctx = this.canvas.getContext('2d')!;
    this.ctx.imageSmoothingEnabled = false;
  }

  private readDrawerSlots(gtType: string, items: Record<string, number>): { mode: 1 | 2 | 4; slots: DrawerSlot[] } {
    const mode: 1 | 2 | 4 = gtType === 'oakDrawer4' ? 4 : (gtType === 'oakDrawer2' || gtType === 'oakCompDrawer') ? 2 : 1;
    const rows: DrawerSlot[] = Object.entries(items)
      .filter(([, n]) => n > 0)
      .map(([item, n]) => ({ item, n }))
      .sort((a, b) => (b.n - a.n) || a.item.localeCompare(b.item))
      .slice(0, mode);
    return { mode, slots: rows };
  }

  private ensureIcon(itemId: string): HTMLImageElement | null {
    if (this.iconCache.has(itemId)) return this.iconCache.get(itemId) ?? null;
    if (this.loadingIcons.has(itemId)) return null;
    const iconKey = this.bridge.ITEMS[itemId]?.icon;
    const url = iconKey && this.bridge.assetURL ? this.bridge.assetURL(iconKey) : '';
    if (!url) {
      this.iconCache.set(itemId, null);
      return null;
    }
    this.loadingIcons.add(itemId);
    void loadIcon(url).then(img => {
      this.loadingIcons.delete(itemId);
      this.iconCache.set(itemId, img);
      this.pendingRedraw = true;
    });
    return null;
  }

  syncScene(scene: GtIdleScene): boolean {
    const forceAll = this.pendingRedraw;
    this.pendingRedraw = false;
    let changed = false;

    for (const m of scene.state.nodes) {
      const nm = scene.meta.get(m.id);
      if (!nm || !/^oak.*Drawer/i.test(nm.gtType)) continue;
      const { mode, slots } = this.readDrawerSlots(nm.gtType, nm.items);

      if (!slots.length) {
        if (this.entries.has(m.id)) {
          this.entries.delete(m.id);
          changed = true;
        }
        continue;
      }

      const iconState = slots.map(s => this.ensureIcon(s.item) ? '1' : '0').join('');
      const sig = `${mode}|${iconState}|${slots.map(s => `${s.item}:${Math.round(s.n)}`).join(',')}`;
      let entry = this.entries.get(m.id);
      if (!entry) {
        if (this.nextSlot >= GRID_COLS * GRID_COLS) continue;
        const slot = this.nextSlot++;
        const col = slot % GRID_COLS;
        const row = Math.floor(slot / GRID_COLS);
        const inset = 1.0;
        entry = {
          slot,
          sig: '',
          uv: [
            (col * CELL_PX + inset) / ATLAS_PX,
            (row * CELL_PX + inset) / ATLAS_PX,
            ((col + 1) * CELL_PX - inset) / ATLAS_PX,
            ((row + 1) * CELL_PX - inset) / ATLAS_PX,
          ],
        };
        this.entries.set(m.id, entry);
      }

      if (forceAll || entry.sig !== sig) {
        entry.sig = sig;
        this.paintDrawerFace(entry.slot, mode, slots);
        changed = true;
      }
    }

    if (changed) this.dirty = true;
    return changed;
  }

  private paintDrawerFace(slotIndex: number, mode: 1 | 2 | 4, slots: DrawerSlot[]): void {
    const col = slotIndex % GRID_COLS;
    const row = Math.floor(slotIndex / GRID_COLS);
    const ox = col * CELL_PX;
    const oy = row * CELL_PX;
    const ctx = this.ctx;

    ctx.save();
    ctx.clearRect(ox, oy, CELL_PX, CELL_PX);
    ctx.translate(ox, oy);
    ctx.imageSmoothingEnabled = false;

    const drawItemIcon = (itemId: string, x: number, y: number, sz: number) => {
      const img = this.iconCache.get(itemId);
      if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
        const w = img.naturalWidth, h = img.naturalHeight;
        if (h > w && h % w === 0) {
          ctx.drawImage(img, 0, 0, w, w, x, y, sz, sz);
        } else {
          ctx.drawImage(img, 0, 0, w, h, x, y, sz, sz);
        }
      } else {
        ctx.fillStyle = 'rgba(230, 210, 170, 0.75)';
        ctx.fillRect(x + 4, y + 4, sz - 8, sz - 8);
      }
    };

    // 16×16 抽屉基础纹理映射到 128×128：外框 0..16 & 112..128，内凹槽 24..104，中隔条 56..72
    if (mode === 1) {
      const s = slots[0];
      if (s) {
        drawItemIcon(s.item, 36, 22, 56);
        drawCountBadge(ctx, formatCount(s.n), 64, 96, 22, 92);
      }
    } else if (mode === 2) {
      // 上凹槽 y=22..54，下凹槽 y=74..106
      const rowsY = [22, 74];
      for (let i = 0; i < Math.min(2, slots.length); i++) {
        const s = slots[i];
        const y0 = rowsY[i];
        drawItemIcon(s.item, 24, y0, 32);
        drawCountBadge(ctx, formatCount(s.n), 82, y0 + 16, 18, 48);
      }
    } else {
      // 2×2 四格凹槽：左上(20..56, 20..56)、右上(72..108, 20..56)、左下(20..56, 72..108)、右下(72..108, 72..108)
      const quads: [number, number][] = [[20, 18], [72, 18], [20, 72], [72, 72]];
      for (let i = 0; i < Math.min(4, slots.length); i++) {
        const s = slots[i];
        const [qx, qy] = quads[i];
        drawItemIcon(s.item, qx + 5, qy + 1, 26);
        drawCountBadge(ctx, formatCount(s.n), qx + 18, qy + 33, 14, 38);
      }
    }

    ctx.restore();
  }

  uvFor(nodeId: string): [number, number, number, number] | null {
    return this.entries.get(nodeId)?.uv ?? null;
  }

  reset(): void {
    this.entries.clear();
    this.nextSlot = 0;
    this.ctx.clearRect(0, 0, ATLAS_PX, ATLAS_PX);
    this.dirty = true;
  }
}
