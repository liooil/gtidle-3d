import backgroundUrl from './family-backdrop.webp?inline';
import spritesUrl from './family-sheet.webp?inline';
import type { GtIdleLiveBridge } from './bridge';
import { machineRoster, ownedMachineIds, type MachineEntry } from './machine-roster';
import { positions } from './portrait-positions';
import { albumStyle } from './machine-album-style';

export interface AlbumHooks { recipe(id: string): void }
const norm = (s: string) => s.trim().toLowerCase().replaceAll('×', 'x');
const width = 2560, height = 1440;

export class MachineAlbum {
  readonly root = document.createElement('section');
  private readonly viewport: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly filter: HTMLSelectElement;
  private readonly caption: HTMLElement;
  private readonly background = new Image();
  private readonly sheet = new Image();
  private pixels?: ImageData;
  private rows: MachineEntry[] = [];
  private owned = new Set<string>();
  private lit = new Set<string>();
  private matches: MachineEntry[] = [];
  private selected?: MachineEntry;
  private query = '';
  private timer?: number;
  private zoom = 1;
  private x = 0;
  private y = 0;

  constructor(private bridge: GtIdleLiveBridge, private hooks: AlbumHooks, private showStructure: (id: string) => void) {
    this.root.className = 'ma-album';
    this.root.hidden = true;
    this.root.innerHTML = `<style>${albumStyle}</style>
      <div class="ma-bar">
        <strong></strong>
        <select aria-label="拥有状态"><option value="">全部</option><option value="owned">已拥有</option><option value="missing">未拥有</option></select>
        <span class="ma-caption" role="status"></span>
        <button type="button" data-zoom="0.8" aria-label="缩小合影">−</button>
        <button type="button" data-zoom="0">全图</button>
        <button type="button" data-zoom="1.25" aria-label="放大合影">＋</button>
      </div>
      <div class="ma-viewport"><canvas width="2560" height="1440" tabindex="0" aria-label="机器全家福，方向键选择，回车查看"></canvas></div>`;
    this.viewport = this.root.querySelector('.ma-viewport')!;
    this.canvas = this.root.querySelector('canvas')!;
    this.filter = this.root.querySelector('select')!;
    this.caption = this.root.querySelector('.ma-caption')!;
    this.filter.onchange = () => this.search(this.query);
    for (const btn of this.root.querySelectorAll<HTMLButtonElement>('[data-zoom]')) {
      btn.onclick = () => this.scale(Number(btn.dataset.zoom));
    }
    this.bindNavigation();
    new ResizeObserver(() => this.fit()).observe(this.viewport);
  }

  private async load() {
    this.caption.textContent = '正在展开全家福…';
    this.background.src = backgroundUrl; this.sheet.src = spritesUrl;
    try {
      await Promise.all([this.background.decode(), this.sheet.decode()]);
      // Read the alpha channel once so taps can pass through transparent margins.
      const mask = document.createElement('canvas');
      mask.width = this.sheet.width; mask.height = this.sheet.height;
      const ctx = mask.getContext('2d')!;
      ctx.drawImage(this.sheet, 0, 0);
      this.pixels = ctx.getImageData(0, 0, mask.width, mask.height);
      mask.width = mask.height = 0;
      this.paint();
    } catch {
      this.caption.textContent = '合影加载失败，请重新打开图鉴';
      this.sheet.removeAttribute('src');
    }
  }

  show() {
    this.root.hidden = false;
    if (!this.rows.length) this.rows = machineRoster(this.bridge);
    this.refresh(true);
    if (!this.sheet.src) void this.load();
    this.timer ??= window.setInterval(() => this.refresh(false), 800);
    this.fit();
  }

  hide() {
    this.root.hidden = true;
    clearInterval(this.timer); this.timer = undefined;
  }

  private refresh(force: boolean) {
    this.owned = ownedMachineIds(this.bridge);
    const next = this.rows.filter(r => r.members.some(id => this.owned.has(id)));
    if (!force && this.lit.size === next.length && next.every(r => this.lit.has(r.id))) return;
    this.lit = new Set(next.map(r => r.id));
    this.root.querySelector('strong')!.textContent = `已拥有 ${this.lit.size} / ${this.rows.length}`;
    this.search(this.query);
  }

  search(text: string) {
    this.query = text;
    const terms = norm(text).split(/\s+/);
    this.matches = this.rows.filter(row => terms.every(t => norm(row.search).includes(t)) &&
      (!this.filter.value || this.lit.has(row.id) === (this.filter.value === 'owned')));
    this.selected = this.matches.length === 1 ? this.matches[0] : undefined;
    if (text || this.filter.value) this.scale(0);
    this.paint();
  }

  private paint() {
    if (!this.pixels || this.root.hidden) return;
    const ctx = this.canvas.getContext('2d')!;
    ctx.drawImage(this.background, 0, 0);
    for (const row of this.rows) {
      const [x, y, w, h, sx, sy] = positions[row.id];
      ctx.save();
      if (!this.matches.includes(row)) ctx.globalAlpha = .16;
      if (!this.lit.has(row.id)) ctx.filter = 'brightness(0)';
      ctx.drawImage(this.sheet, sx, sy, w, h, x, y, w, h);
      ctx.restore();
    }
    ctx.fillStyle = '#ffcf78'; ctx.font = 'bold 20px monospace'; ctx.textAlign = 'right';
    ctx.fillText(`${this.lit.size} / ${this.rows.length}`, 2515, 1427);
    if (this.selected) {
      const [x, y, w, h] = positions[this.selected.id];
      ctx.strokeStyle = '#ffe599'; ctx.lineWidth = 4; ctx.strokeRect(x, y, w, h);
      this.caption.textContent = `${this.selected.name} · ${this.lit.has(this.selected.id) ? '已拥有' : '未拥有'}`;
    } else {
      this.caption.textContent = this.query || this.filter.value ? `匹配 ${this.matches.length} 台 · 点击查看` : '黑色为未拥有 · 同系列任一规格即可点亮 · 点击查看';
    }
  }

  private hit(e: PointerEvent) {
    const mask = this.pixels;
    if (!mask) return;
    const rect = this.canvas.getBoundingClientRect();
    const px = Math.floor((e.clientX - rect.left) * width / rect.width);
    const py = Math.floor((e.clientY - rect.top) * height / rect.height);
    return this.matches.find(r => {
      const [x, y, w, h, sx, sy] = positions[r.id];
      return px >= x && px < x + w && py >= y && py < y + h &&
        mask.data[((py-y+sy) * mask.width + px-x+sx) * 4 + 3] > 64;
    });
  }

  private open(row: MachineEntry) {
    const query = norm(this.query);
    const actual = row.members.find(id => norm(id) === query)
      ?? row.members.find(id => this.owned.has(id)) ?? row.members[0] ?? row.id;
    if (row.group === '多方块' && row.id !== 'largeSteamTurbine') this.showStructure(actual);
    else this.hooks.recipe(actual);
  }

  private fit() {
    const vw = this.viewport.clientWidth, vh = this.viewport.clientHeight;
    if (!vw || !vh) return;
    const scale = Math.min(vw / width, vh / height) * this.zoom;
    const bound = (n: number, span: number) => Math.sign(n) * Math.min(Math.abs(n), Math.max(0, span / 2));
    this.x = bound(this.x, width * scale - vw); this.y = bound(this.y, height * scale - vh);
    this.canvas.style.width = `${width * scale}px`; this.canvas.style.height = `${height * scale}px`;
    this.canvas.style.transform = `translate(-50%, -50%) translate(${this.x}px, ${this.y}px)`;
  }

  private scale(factor: number, clientX?: number, clientY?: number) {
    const next = Math.max(1, Math.min(6, this.zoom * factor));
    const r = this.viewport.getBoundingClientRect();
    const dx = clientX === undefined ? 0 : clientX - r.left - r.width / 2;
    const dy = clientY === undefined ? 0 : clientY - r.top - r.height / 2;
    this.x = dx + (this.x - dx) * next / this.zoom; this.y = dy + (this.y - dy) * next / this.zoom;
    this.zoom = next; this.fit();
  }

  private bindNavigation() {
    const view = this.viewport;
    const points = new Map<number, PointerEvent>();
    let start: PointerEvent | undefined;
    const distance = () => {
      const [a,b] = points.values();
      return Math.hypot(a.clientX-b.clientX, a.clientY-b.clientY);
    };
    view.onwheel = e => { e.preventDefault(); this.scale(Math.exp(-e.deltaY * .0015), e.clientX, e.clientY); };
    view.onpointerdown = e => {
      if (e.button !== 0 || points.size >= 2) return;
      view.setPointerCapture(e.pointerId); points.set(e.pointerId, e);
      start = points.size === 1 ? e : undefined;
    };
    view.onpointermove = e => {
      const prev = points.get(e.pointerId);
      if (!prev) {
        const row = this.hit(e);
        if (row !== this.selected) { this.selected = row; this.paint(); }
        view.style.cursor = row ? 'pointer' : this.zoom > 1 ? 'grab' : 'default';
        return;
      }
      if (start && Math.hypot(e.clientX-start.clientX, e.clientY-start.clientY) > 5) start = undefined;
      const before = points.size === 2 ? distance() : 0;
      points.set(e.pointerId, e);
      if (before) {
        const [a,b] = points.values();
        this.scale(distance()/before, (a.clientX+b.clientX)/2, (a.clientY+b.clientY)/2);
      } else if (!start) {
        this.x += e.clientX-prev.clientX; this.y += e.clientY-prev.clientY; this.fit();
      }
    };
    view.onpointercancel = view.onlostpointercapture = e => { if (points.delete(e.pointerId)) start = undefined; };
    view.onpointerup = e => {
      if (!points.delete(e.pointerId)) return;
      const row = start && this.hit(e); start = undefined;
      if (row) this.open(row);
    };
    this.canvas.onkeydown = e => {
      if (e.key === 'Enter' && this.selected) return this.open(this.selected);
      if (!e.key.startsWith('Arrow') || !this.matches.length) return;
      e.preventDefault(); this.scale(0);
      const n = this.matches.length;
      const i = this.selected ? this.matches.indexOf(this.selected) : -1;
      const delta = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1;
      this.selected = this.matches[i < 0 ? 0 : (i + n + delta) % n]; this.paint();
    };
  }
}
