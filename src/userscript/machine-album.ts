import backgroundUrl from './family-backdrop.webp?inline';
import spritesUrl from './family-sheet.webp?inline';
import type { GtIdleLiveBridge } from './bridge';
import { machineRoster, ownedMachineIds, type MachineEntry } from './machine-roster';
import { positions } from './portrait-positions';
import { albumStyle } from './machine-album-style';

export class MachineAlbum {
  private readonly root = document.createElement('section');
  private readonly canvas: HTMLCanvasElement;
  private readonly legend: HTMLElement;
  private readonly background = new Image();
  private readonly sheet = new Image();
  private ready = false;
  private rows: MachineEntry[] = [];
  private lit = new Set<string>();
  private timer?: number;

  constructor(private bridge: GtIdleLiveBridge, shell: HTMLElement) {
    this.root.className = 'ma-album';
    this.root.hidden = true;
    this.root.innerHTML = `<style>${albumStyle}</style>
      <header><strong>机器全家福</strong><span>正在展开全家福…</span>
        <button type="button" class="gt3d-btn" aria-label="关闭全家福">关闭</button>
      </header>
      <canvas width="2560" height="1440" role="img" aria-label="机器全家福，未拥有的机器显示为黑色剪影"></canvas>`;
    this.canvas = this.root.querySelector('canvas')!;
    this.legend = this.root.querySelector('span')!;
    this.root.querySelector('button')!.onclick = () => this.close();
    shell.append(this.root);
  }

  get isOpen() { return !this.root.hidden; }

  toggle() {
    if (this.isOpen) return this.close();
    this.root.hidden = false;
    if (!this.rows.length) this.rows = machineRoster(this.bridge);
    this.refresh(true);
    if (!this.sheet.src) void this.load();
    this.timer = window.setInterval(() => this.refresh(false), 800);
  }

  close() {
    this.root.hidden = true;
    window.clearInterval(this.timer);
    this.timer = undefined;
  }

  private async load() {
    this.legend.textContent = '正在展开全家福…';
    this.background.src = backgroundUrl;
    this.sheet.src = spritesUrl;
    try {
      await Promise.all([this.background.decode(), this.sheet.decode()]);
      this.ready = true;
      this.legend.textContent = '黑色为未拥有 · 同系列任一规格即可点亮';
      this.paint();
    } catch {
      this.legend.textContent = '合影加载失败，请重新打开图鉴';
      this.sheet.removeAttribute('src');
    }
  }

  private refresh(force: boolean) {
    const owned = ownedMachineIds(this.bridge);
    const next = this.rows.filter(row => row.members.some(id => owned.has(id)));
    if (!force && this.lit.size === next.length && next.every(row => this.lit.has(row.id))) return;
    this.lit = new Set(next.map(row => row.id));
    this.paint();
  }

  private paint() {
    if (!this.ready || !this.isOpen) return;
    const ctx = this.canvas.getContext('2d')!;
    ctx.drawImage(this.background, 0, 0);
    for (const row of this.rows) {
      const [x, y, w, h, sx, sy] = positions[row.id];
      ctx.save();
      if (!this.lit.has(row.id)) ctx.filter = 'brightness(0)';
      ctx.drawImage(this.sheet, sx, sy, w, h, x, y, w, h);
      ctx.restore();
    }
  }
}
