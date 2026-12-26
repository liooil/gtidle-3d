import backgroundUrl from './family-backdrop.webp?inline';
import type { PortraitView, Renderer, RenderVisual } from '../render/renderer';
import type { GtIdleRawContainer, GtIdleRawDevice } from '../gtidle/importer';
import type { GtIdleLiveBridge } from './bridge';
import { machineRoster, ownedMachineIds, type MachineEntry } from './machine-roster';
import { albumLayout, albumPlayback, albumStates, paintStage, workStroke, type AlbumSlot } from './album-stage';
import { albumStyle } from './machine-album-style';
import { smelterySurface } from './smeltery-melt';

interface Exhibit extends PortraitView {
  playback: ReturnType<typeof albumPlayback>;
  slot: AlbumSlot;
  lit: boolean;
  id: string;
}

// Pack only requested views into the WebGL readback; normally just the running machines.
function pack(sheet: HTMLCanvasElement, views: Exhibit[]) {
  let x = 0, y = 0, rowHeight = 0, width = 0;
  for (const v of views) {
    if (x + v.width > 2048) {
      y += rowHeight;
      rowHeight = x = 0;
    }
    v.x = x;
    v.y = y;
    x += v.width;
    width = Math.max(width, x);
    rowHeight = Math.max(rowHeight, v.height);
  }
  sheet.width = width;
  sheet.height = y + rowHeight;
}

export class MachineAlbum {
  private readonly root = document.createElement('section');
  private readonly canvas = document.createElement('canvas');
  private readonly stage = document.createElement('canvas');
  private readonly sheet = document.createElement('canvas');
  private readonly skyline = new Image();
  private readonly reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  private readonly resize = new ResizeObserver(() => this.refresh());
  private rows: MachineEntry[] = [];
  private animated: Exhibit[] = [];
  private layout?: ReturnType<typeof albumLayout>;
  private signatures: string[] = [];
  private views: Exhibit[] = [];
  private timer?: number;
  private frame?: number;
  private opener?: HTMLElement;
  private lastDraw = 0;
  private zoom = 1;
  private panX = 0;
  private panY = 0;
  private pointers = new Map<number, PointerEvent>();
  private dragged = false;

  constructor(private bridge: GtIdleLiveBridge, shell: HTMLElement,
    private renderer: () => Renderer | null,
    private visual: (type: string, instance?: GtIdleRawDevice | GtIdleRawContainer) => RenderVisual,
    private resume: () => void) {
    this.root.className = 'ma-album';
    this.root.hidden = true;
    this.root.tabIndex = 0;
    this.root.setAttribute('role', 'button');
    this.root.setAttribute('aria-label', '机器全家福。黑色剪影为未收集，已收集的机器演示工作效果。双指、滚轮或加减键缩放，拖动或方向键平移，点击任意位置或按 Esc 关闭');
    this.root.innerHTML = `<style>${albumStyle}</style>`;
    this.root.append(this.canvas);
    this.root.onclick = e => {
      e.stopPropagation();
      if (!this.dragged || !e.detail) this.close();
    };
    this.root.onwheel = e => {
      e.preventDefault();
      this.transform(Math.exp(-e.deltaY * .002), e.clientX, e.clientY);
    };
    this.root.onpointerdown = e => {
      if (e.button !== 0 || this.pointers.size === 2) return;
      this.dragged = this.pointers.size > 0;
      this.pointers.set(e.pointerId, e);
      this.root.setPointerCapture(e.pointerId);
    };
    this.root.onpointermove = e => {
      const prev = this.pointers.get(e.pointerId);
      if (!prev) return;
      const dx = e.clientX - prev.clientX, dy = e.clientY - prev.clientY;
      if (!this.dragged && Math.hypot(dx, dy) < 5) return;
      this.dragged = true;
      this.pointers.set(e.pointerId, e);
      const other = [...this.pointers.values()].find(p => p.pointerId !== e.pointerId);
      if (!other) return this.transform(1, 0, 0, dx, dy);
      const distance = (p: PointerEvent) => Math.max(1, Math.hypot(p.clientX - other.clientX, p.clientY - other.clientY));
      this.transform(distance(e) / distance(prev), (prev.clientX + other.clientX) / 2,
        (prev.clientY + other.clientY) / 2, dx / 2, dy / 2);
    };
    this.root.onlostpointercapture = e => { this.pointers.delete(e.pointerId); };
    this.root.onkeydown = e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.close(); }
      if (e.key === 'Tab') e.preventDefault();
      if (e.key === '+' || e.key === '=' || e.key === '-') this.transform(e.key === '-' ? .8 : 1.25);
      if (e.key.startsWith('Arrow')) {
        e.preventDefault();
        this.transform(1, 0, 0, e.key === 'ArrowLeft' ? 64 : e.key === 'ArrowRight' ? -64 : 0,
          e.key === 'ArrowUp' ? 64 : e.key === 'ArrowDown' ? -64 : 0);
      }
    };
    this.skyline.onload = () => this.refresh();
    this.skyline.onerror = () => {
      this.skyline.removeAttribute('src');
      this.root.setAttribute('aria-description', '背景加载失败，请重新打开图鉴');
    };
    shell.append(this.root);
  }

  get isOpen() { return !this.root.hidden; }

  // Only transform the final poster. Gestures never resize individual views
  // or invalidate the cached WebGL readback.
  private transform(factor: number, clientX?: number, clientY?: number, dx = 0, dy = 0) {
    const rect = this.root.getBoundingClientRect();
    const x = clientX === undefined ? rect.width / 2 : clientX - rect.left;
    const y = clientY === undefined ? rect.height / 2 : clientY - rect.top;
    const zoom = Math.max(1, Math.min(4, this.zoom * factor));
    const ratio = zoom / this.zoom;
    this.panX = Math.min(0, Math.max(rect.width * (1 - zoom), x + dx + (this.panX - x) * ratio));
    this.panY = Math.min(0, Math.max(rect.height * (1 - zoom), y + dy + (this.panY - y) * ratio));
    this.zoom = zoom;
    this.canvas.style.transform = `translate(${this.panX}px,${this.panY}px) scale(${zoom})`;
  }

  toggle() {
    if (this.isOpen) return this.close();
    this.opener = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    this.root.hidden = false;
    this.root.focus({ preventScroll: true });
    this.rows = machineRoster(this.bridge);
    this.resize.observe(this.root);
    document.addEventListener('visibilitychange', this.restart);
    this.reduced.addEventListener('change', this.restart);
    if (!this.skyline.src) this.skyline.src = backgroundUrl;
    this.restart();
  }

  close() {
    if (!this.isOpen) return;
    this.root.hidden = true;
    this.pointers.clear();
    this.dragged = false;
    this.stop();
    this.resize.disconnect();
    document.removeEventListener('visibilitychange', this.restart);
    this.reduced.removeEventListener('change', this.restart);
    this.animated = [];
    this.views = [];
    this.signatures = [];
    for (const c of [this.canvas, this.stage, this.sheet]) c.width = c.height = 0;
    this.opener?.focus({ preventScroll: true });
    this.opener = undefined;
    this.resume();
  }

  private stop() {
    window.clearInterval(this.timer);
    this.timer = undefined;
    if (this.frame !== undefined) cancelAnimationFrame(this.frame);
    this.frame = undefined;
  }

  private restart = () => {
    this.stop();
    if (!this.isOpen || document.hidden) return;
    this.refresh(true);
    this.timer = window.setInterval(() => this.refresh(), 800);
  };

  private refresh(force = false) {
    const renderer = this.renderer();
    if (!renderer || !this.isOpen || document.hidden || !this.skyline.naturalWidth) return;
    const { clientWidth: w, clientHeight: h } = this.root;
    if (!w || !h) return;
    // Supersample small displays without exceeding the existing readback budget.
    const density = Math.max(devicePixelRatio, 960 / Math.max(w, h), 720 / Math.min(w, h));
    const scale = Math.min(density, 2560 / Math.max(w, h), Math.sqrt(3686400 / (w * h)));
    const width = Math.round(w * scale), height = Math.round(h * scale);
    const { devices, containers } = this.bridge.Game.state;
    const states = albumStates(this.rows, ownedMachineIds(this.bridge), devices, containers);
    const models = states.map(({ id, instance }) => this.visual(id, instance));
    const resized = this.canvas.width !== width || this.canvas.height !== height ||
      models.some(({ w, d, h, tileKey }, i) => {
        const old = this.views[i]?.def;
        return !old || old.w !== w || old.d !== d || old.h !== h || old.tileKey !== tileKey;
      });
    if (resized || !this.layout) {
      this.stage.width = this.canvas.width = width;
      this.stage.height = this.canvas.height = height;
      this.transform(0);
      this.layout = albumLayout(width, height, models, this.rows.findIndex(r => r.group === '单方块'));
      paintStage(this.stage.getContext('2d')!, this.skyline, this.layout);
      this.canvas.getContext('2d')!.drawImage(this.stage, 0, 0);
    }
    const { slots, pixelsPerUnit } = this.layout;
    // Idle exhibits are snapshots. Don't wake the renderer for passive inventory
    // changes (e.g. an idle rain collector gaining a few mB every tick).
    const next: string[] = [];
    const views = states.map(({ id, lit, instance }, i): Exhibit => {
      const slot = slots[i];
      const def = { ...models[i], emittingSteam: lit && id === 'rcBoilerLPSolid36' };
      const playback = albumPlayback(id, def.tileKey, lit);
      if (lit && (id === 'collector' || id === 'largeChemicalReactor') && !def.liquid?.level) {
        def.liquid = { level: .73, color: [.22, .53, .94] };
      }
      // A different running member does not change a family's demo. Only
      // liquid-bearing exhibits sample the chosen instance's contents.
      const surfaceColor = lit && id === 'smeltery'
        ? smelterySurface(instance && 'casting' in instance ? instance.casting : undefined, devices)
        : undefined;
      next[i] = JSON.stringify([lit, def.liquid && instance?.id, def.tileKey, def.w, def.d, def.h, surfaceColor]);
      if (!resized && next[i] === this.signatures[i]) return this.views[i];
      return { id, slot, def, surfaceColor, playback, running: playback !== 'idle', lit, shadow: true, x: 0, y: 0,
        pixelsPerUnit, rise: slot.rise, width: slot.width, height: slot.height };
    });
    const changed = views.filter((_, i) => resized || next[i] !== this.signatures[i]);
    if (!changed.length && !force) return;
    this.signatures = next;
    this.views = views;
    if (this.frame !== undefined) cancelAnimationFrame(this.frame);
    this.frame = undefined;
    const still = changed.filter(v => v.playback === 'idle' || v.playback === 'active');
    this.animated = views.filter(v => v.playback === 'loop' || v.playback === 'cycle');
    if (still.length) {
      pack(this.sheet, still);
      this.draw(renderer, still, 0);
    }
    if (!this.animated.length) return;
    // Freeze once on a motion preference change. Subsequent inventory polls
    // must not repaint unrelated frozen exhibits.
    const batch = this.reduced.matches && !force
      ? changed.filter(v => v.playback === 'loop' || v.playback === 'cycle')
      : this.animated;
    if (!batch.length) return;
    pack(this.sheet, batch);
    this.lastDraw = performance.now();
    this.draw(renderer, batch, this.reduced.matches ? 0 : this.lastDraw);
    if (!this.reduced.matches) this.frame = requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    const renderer = this.renderer();
    if (!renderer) return;
    const step = 1000 / 16;
    if (now - this.lastDraw >= step) {
      this.lastDraw = now - (now - this.lastDraw) % step;
      const dirty = this.animated.filter(v => v.playback === 'loop' || workStroke(v.id, now) !== v.running);
      if (dirty.length) this.draw(renderer, dirty, now);
    }
    this.frame = requestAnimationFrame(this.tick);
  };

  private draw(renderer: Renderer, views: Exhibit[], now: number) {
    for (const v of views) if (v.playback === 'cycle') v.running = !now || workStroke(v.id, now);
    renderer.drawPortraits(this.sheet, views, now / 1000);
    const ctx = this.canvas.getContext('2d')!;
    for (const { slot: s, x, y, width, height, lit } of views) {
      ctx.drawImage(this.stage, s.x, s.y, s.width, s.height, s.x, s.y, s.width, s.height);
      if (!lit) ctx.filter = 'brightness(0)';
      ctx.drawImage(this.sheet, x, y, width, height, s.x, s.y, width, height);
      if (!lit) ctx.filter = 'none';
    }
  }
}
