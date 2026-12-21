import { collectorSurface, rimWidth, layerPitch, type Blueprint, type Cut, type Part } from '../core/multiblock';

const colors: Record<string, string> = {
  V: '#94bdcc', D: '#73899c', d: '#617687', u: '#df702b', H: '#b4e5f0', k: '#b38450', I: '#d0d4d8', A: '#b59862',
  s: '#f0b550', h: '#f27a43', m: '#8f8ba1', e: '#ffe273', P: '#59aeac', v: '#78d8eb',
  t: '#94cd9e', a: '#a2b3c0', b: '#bf6952', i: '#80ce90', o: '#e697b4', f: '#659cec',
  g: '#a98bef', r: '#caaf97', j: '#89dbe7', q: '#eea355', N: '#a865e7', G: '#63d8a3', l: '#a3ecfa',
};

export function blockColor(part: Part, type: string): string {
  const key: string = part;
  if (key === 'w') {
    if (type.includes('steel')) return '#72869d';
    if (type.includes('stainless')) return '#92b9cd';
    if (type.includes('aluminium')) return '#d0def5';
    return '#c4cbd0';
  }
  if (key === 'F') return type === 'gardenPortal' ? '#73664c' : '#53476b';
  if (key === 'c' && /brick|coke|smeltery/i.test(type)) return '#ad7663';
  return colors[key] ?? '#94a9bb';
}

// Paint each exposed face in its own unit square, transformed into screen space.
function tile(ctx: CanvasRenderingContext2D, part: string, color: string, shade: string) {
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 1, 1);
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, 1, 1);
  if (part === 'N' || part === 'G') return;
  ctx.strokeStyle = '#101b2b99';
  ctx.lineWidth = .035;
  ctx.strokeRect(0, 0, 1, 1);
  ctx.fillStyle = '#ffffff55';
  ctx.fillRect(.07, .06, .86, .04);
  if ('ljv'.includes(part)) {
    ctx.fillRect(.18, .2, .1, .36);
    ctx.fillRect(.33, .2, .12, .12);
  } else if ('sqiogefrtHkduD'.includes(part)) {
    ctx.fillStyle = '#263342';
    ctx.fillRect(.15, .18, .7, .64);
    ctx.fillStyle = part === 's' ? '#8df7df' : color;
    ctx.fillRect(.27, .3, .46, part === 's' ? .22 : .4);
  } else if ('hPmbVA'.includes(part)) {
    ctx.fillStyle = '#00162788';
    for (let i = 0; i < 3; i++) ctx.fillRect(.12, .2 + .25 * i, .76, .1);
  } else {
    ctx.fillStyle = '#09192755';
    ctx.fillRect(.11, .14, .08, .08);
    ctx.fillRect(.81, .79, .08, .08);
  }
}

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const initialPitch = Math.atan(Math.SQRT1_2);

export class GuideCanvas {
  private yaw = Math.PI / 4;
  private pitch = initialPitch;
  private zoom = 1;
  private frame = 0;
  private pointers = new Map<number, PointerEvent>();
  private model?: Blueprint;
  private type = '';
  private mode: Cut = 'full';
  private layer = 0;

  constructor(private canvas: HTMLCanvasElement) {
    new ResizeObserver(() => this.requestDraw()).observe(canvas);
    canvas.onwheel = e => {
      e.preventDefault();
      this.scale(Math.exp(-e.deltaY * .0015));
    };
    canvas.onpointerdown = e => {
      if (e.button !== 0 || this.pointers.size >= 2) return;
      canvas.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, e);
    };
    canvas.onlostpointercapture = canvas.onpointercancel = canvas.onpointerup = e => { this.pointers.delete(e.pointerId); };
    canvas.onpointermove = e => {
      const prev = this.pointers.get(e.pointerId);
      if (!prev) return;
      const other = [...this.pointers.values()].find(p => p !== prev);
      this.pointers.set(e.pointerId, e);
      if (other) {
        const distance = (p: PointerEvent) => Math.max(1, Math.hypot(p.clientX - other.clientX, p.clientY - other.clientY));
        this.scale(distance(e) / distance(prev));
      } else {
        this.yaw -= (e.clientX - prev.clientX) * .012;
        this.pitch = clamp(this.pitch + (e.clientY - prev.clientY) * .008, .08, 1.49);
        this.requestDraw();
      }
    };
  }

  show(type: string, model: Blueprint | undefined, mode: Cut, layer: number) {
    this.type = type; this.model = model; this.mode = mode; this.layer = layer;
    this.requestDraw();
  }

  reset() {
    this.yaw = Math.PI / 4; this.pitch = initialPitch; this.zoom = 1;
    this.requestDraw();
  }

  turn(step: number) { this.yaw += step * Math.PI / 2; this.requestDraw(); }
  scale(factor: number) { this.zoom = clamp(this.zoom * factor, .45, 3); this.requestDraw(); }

  private requestDraw() {
    if (!this.frame) this.frame = requestAnimationFrame(() => { this.frame = 0; this.draw(); });
  }

  private draw() {
    const { canvas, model: b, mode, layer } = this;
    const ctx = canvas.getContext('2d');
    if (!ctx || !canvas.clientWidth || !canvas.clientHeight) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const width = Math.round(canvas.clientWidth * dpr), height = Math.round(canvas.clientHeight * dpr);
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    ctx.resetTransform();
    ctx.clearRect(0, 0, width, height);
    if (!b) return;

    const u = Math.cos(this.yaw), v = Math.sin(this.yaw);
    const s = Math.sin(this.pitch), c = Math.cos(this.pitch);
    const dx = Math.sign(u), dy = Math.sign(v);
    const gap = mode === 'explode' ? layerPitch : 1;
    const h = mode === 'layer' ? 1 : 1 + (b.h - 1) * gap;
    const scale = .89 * this.zoom * Math.min(width / (Math.abs(v) * b.w + Math.abs(u) * b.d),
      height / (s * (Math.abs(u) * b.w + Math.abs(v) * b.d) + c * h));
    const visible = (b.renderBlocks ?? b.blocks).filter(p => {
      if (mode === 'layer') return p.z === layer;
      if (mode !== 'section' || !p.z) return true;
      // Remove the near corner, or half of a flat structure such as a portal.
      return dx * (p.x + .5 - b.w / 2) < 0 || dy * (p.y + .5 - b.d / 2) < 0;
    });
    const depth = (x: number, y: number, z: number) => (x * u + y * v) * c + z * gap * s;
    visible.sort((a, b) => depth(a.x, a.y, a.z) - depth(b.x, b.y, b.z));
    const occupied = new Set(visible.map(p => `${p.x},${p.y},${p.z}`));
    const has = (x: number, y: number, z: number) => occupied.has(`${x},${y},${z}`);
    for (const p of visible) {
      const x = p.x - b.w / 2, y = p.y - b.d / 2, z = (mode === 'layer' ? 0 : p.z * gap) - h / 2;
      const color = blockColor(p.part, this.type);
      const face = (x: number, y: number, ax: number, ay: number, bx: number, by: number, shade: string) => {
        ctx.setTransform(scale * ax, scale * ay, scale * bx, scale * by, width / 2 + scale * (v * x - u * y),
          height / 2 + scale * ((u * x + v * y) * s - (z + 1) * c));
        tile(ctx, p.part, color, shade);
      };
      if (Math.abs(u) > .001 && !has(p.x + dx, p.y, p.z))
        face(x + Number(u > 0), y, -u, v * s, 0, c, '#06152755');
      if (Math.abs(v) > .001 && !has(p.x, p.y + dy, p.z))
        face(x, y + Number(v > 0), v, u * s, 0, c, '#06152724');
      if (gap > 1 || !has(p.x, p.y, p.z + 1)) face(x, y, v, u * s, -u, v * s, '#ffffff24');
    }
    // The guide shows a sample fill level; the world renderer uses live water storage.
    if (b.openBasin && mode !== 'section' && !(mode === 'layer' && layer === 0)) {
      const z = (mode === 'layer' ? 0 : gap) - h/2 + 1;
      ctx.save(); ctx.setTransform(scale*v, scale*u*s, -scale*u, scale*v*s, width/2, height/2-scale*z*c);
      ctx.beginPath(); ctx.rect(-1,-1,2,2); ctx.clip();
      ctx.fillStyle='#bb9663'; ctx.fillRect(-1,-1,2,2);
      const half = 1 - rimWidth;
      ctx.beginPath(); ctx.rect(-half,-half,2*half,2*half); ctx.clip();
      ctx.fillStyle='#493327'; ctx.fillRect(-half,-half,2*half,2*half);
      const drop = (1-collectorSurface(.68))*c/s;
      ctx.fillStyle='#3598c6'; ctx.fillRect(-half + u*drop,-half + v*drop,2*half,2*half);
      ctx.fillStyle='#9cdff3'; ctx.fillRect(-.42+u*drop,-.26+v*drop,.48,.04);
      ctx.fillRect(.20+u*drop,.26+v*drop,.29,.04);
      ctx.restore();
    }
  }
}
