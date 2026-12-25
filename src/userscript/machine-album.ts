import backgroundUrl from './family-backdrop.webp?inline';
import type { PortraitView, Renderer, RenderVisual } from '../render/renderer';
import type { GtIdleRawContainer, GtIdleRawDevice } from '../gtidle/importer';
import type { GtIdleLiveBridge } from './bridge';
import { machineRoster, ownedMachineIds, type MachineEntry } from './machine-roster';
import { albumStates, paintStage, type AlbumSlot } from './album-stage';
import { albumStyle } from './machine-album-style';

interface Exhibit extends PortraitView {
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
  private running: Exhibit[] = [];
  private slots: AlbumSlot[] = [];
  private signatures: string[] = [];
  private views: Exhibit[] = [];
  private timer?: number;
  private frame?: number;
  private opener?: HTMLElement;
  private lastDraw = 0;

  constructor(private bridge: GtIdleLiveBridge, shell: HTMLElement,
    private renderer: () => Renderer | null,
    private visual: (type: string, instance?: GtIdleRawDevice | GtIdleRawContainer) => RenderVisual,
    private resume: () => void) {
    this.root.className = 'ma-album';
    this.root.hidden = true;
    this.root.tabIndex = 0;
    this.root.setAttribute('role', 'button');
    this.root.setAttribute('aria-label', '机器全家福。黑色剪影为未收集，亮灯为运行中。点击任意位置或按 Esc 关闭');
    this.root.innerHTML = `<style>${albumStyle}</style>`;
    this.root.append(this.canvas);
    this.root.onclick = e => { e.stopPropagation(); this.close(); };
    this.root.onkeydown = e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.close(); }
      if (e.key === 'Tab') e.preventDefault();
    };
    this.skyline.onload = () => this.refresh();
    this.skyline.onerror = () => {
      this.skyline.removeAttribute('src');
      this.root.setAttribute('aria-description', '背景加载失败，请重新打开图鉴');
    };
    shell.append(this.root);
  }

  get isOpen() { return !this.root.hidden; }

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
    this.stop();
    this.resize.disconnect();
    document.removeEventListener('visibilitychange', this.restart);
    this.reduced.removeEventListener('change', this.restart);
    this.running = [];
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
    const scale = Math.min(devicePixelRatio, 2560 / Math.max(w, h), Math.sqrt(3686400 / (w * h)));
    const width = Math.round(w * scale), height = Math.round(h * scale);
    const { devices, containers } = this.bridge.Game.state;
    const states = albumStates(this.rows, ownedMachineIds(this.bridge), devices, containers);
    const resized = this.canvas.width !== width || this.canvas.height !== height || !this.slots.length;
    if (resized) {
      this.stage.width = this.canvas.width = width;
      this.stage.height = this.canvas.height = height;
      this.slots = paintStage(this.stage.getContext('2d')!, this.skyline);
      this.canvas.getContext('2d')!.drawImage(this.stage, 0, 0);
    }
    // Idle exhibits are snapshots. Don't wake the renderer for passive inventory
    // changes (e.g. an idle rain collector gaining a few mB every tick).
    const next = states.map(s => JSON.stringify([s.lit, s.running, s.instance?.id, s.emittingSteam, s.residualHeat]));
    const views = states.map(({ id, lit, running, emittingSteam, residualHeat, instance }, i): Exhibit => {
      if (!resized && !running && next[i] === this.signatures[i]) return this.views[i];
      const slot = this.slots[i];
      const def = { ...this.visual(id, instance), emittingSteam, residualHeat };
      if (running && def.liquid) next[i] += JSON.stringify(def.liquid);
      const span = (def.w + def.d) * Math.SQRT1_2;
      const ratio = span / (span / 2 + (def.h + (emittingSteam ? 1.2 : 0)) * Math.sqrt(.75));
      const height = Math.max(1, Math.round(Math.min(slot.height * .96, slot.width / ratio)));
      return { id, slot, def, running, lit, x: 0, y: 0, height,
        width: Math.max(1, Math.min(slot.width, Math.round(height * ratio))) };
    });
    const changed = views.filter((_, i) => resized || next[i] !== this.signatures[i]);
    if (!changed.length && !force) return;
    this.signatures = next;
    this.views = views;
    if (this.frame !== undefined) cancelAnimationFrame(this.frame);
    this.frame = undefined;
    const still = changed.filter(v => !v.running);
    this.running = views.filter(v => v.running);
    if (still.length) {
      pack(this.sheet, still);
      this.draw(renderer, still, 0);
    }
    if (!this.running.length) return;
    pack(this.sheet, this.running);
    this.lastDraw = performance.now();
    this.draw(renderer, this.running, this.reduced.matches ? 0 : this.lastDraw);
    if (!this.reduced.matches) this.frame = requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    const renderer = this.renderer();
    if (!renderer) return;
    const step = 1000 / 16;
    if (now - this.lastDraw >= step) {
      this.lastDraw = now - (now - this.lastDraw) % step;
      this.draw(renderer, this.running, now);
    }
    this.frame = requestAnimationFrame(this.tick);
  };

  private draw(renderer: Renderer, views: Exhibit[], now: number) {
    renderer.drawPortraits(this.sheet, views, now / 1000);
    const ctx = this.canvas.getContext('2d')!;
    for (const { slot: s, x, y, width, height, lit, running } of views) {
      const cx = s.x + Math.floor(s.width / 2), bottom = s.y + s.height;
      ctx.drawImage(this.stage, s.x, s.y, s.width, s.height, s.x, s.y, s.width, s.height);
      if (!lit) ctx.filter = 'brightness(0)';
      ctx.drawImage(this.sheet, x, y, width, height, cx - Math.floor(width / 2),
        bottom - Math.round(s.height * .04) - height, width, height);
      if (!lit) ctx.filter = 'none';
      // A moving three-segment pilot light also marks machines with a static active texture.
      if (running) {
        const unit = Math.max(1, Math.round(Math.min(s.width, s.height) / 60));
        ctx.save();
        ctx.beginPath();
        ctx.rect(s.x, s.y, s.width, s.height);
        ctx.clip();
        ctx.shadowColor = '#29ffc4';
        ctx.shadowBlur = unit * 2;
        for (let j = 0; j < 3; j++) {
          ctx.fillStyle = j === Math.floor(now / 220) % 3 ? '#ecfff3' : '#42efa8';
          ctx.fillRect(cx + (j * 5 - 7) * unit, bottom - 3 * unit, 4 * unit, 2 * unit);
        }
        ctx.restore();
      }
    }
  }
}
