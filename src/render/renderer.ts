import { MACHINE_BY_ID } from '../data/machines';
import type { Game } from '../sim/game';
import type { GtIdleVisualSpec } from '../gtidle/catalog';
import type { Cell } from '../sim/routing';
import type { GameState, Machine, MachineStatus, Wire } from '../sim/state';
import { Atlas } from './atlas';
import { mat4Invert, mat4LookAt, mat4Multiply, mat4Ortho, rayAABB, rayPlaneZ, transformPoint, type Mat4 } from './math';

export const BASE_PPU = 64 / Math.SQRT2;
const EYE_DIR: [number, number, number] = [0.6124, 0.6124, 0.5];
const SHADE_TOP = 1.0, SHADE_X = 0.78, SHADE_Y = 0.58;

const VERT = `#version 300 es
in vec3 aPos;
in vec2 aUV;
in vec3 aColor;
in float aShade;
uniform mat4 uVP;
out vec2 vUV;
out vec3 vColor;
out float vShade;
void main() {
  vUV = aUV;
  vColor = aColor;
  vShade = aShade;
  gl_Position = uVP * vec4(aPos, 1.0);
}`;

const FRAG = `#version 300 es
precision mediump float;
in vec2 vUV;
in vec3 vColor;
in float vShade;
uniform sampler2D uTex;
uniform float uAlpha;
out vec4 outColor;
void main() {
  vec4 t = texture(uTex, vUV);
  float a = t.a * uAlpha;
  if (a < 0.02) discard;
  outColor = vec4(t.rgb * vColor * vShade, a);
}`;

class MeshBuilder {
  data: number[] = [];
  count = 0;

  quad(
    p0: [number, number, number], p1: [number, number, number],
    p2: [number, number, number], p3: [number, number, number],
    uv: [number, number, number, number],
    color: [number, number, number], shade: number,
  ): void {
    const [u0, v0, u1, v1] = uv;
    const verts: [[number, number, number], number, number][] = [
      [p0, u0, v1], [p1, u1, v1], [p2, u1, v0],
      [p0, u0, v1], [p2, u1, v0], [p3, u0, v0],
    ];
    for (const [p, u, v] of verts) {
      this.data.push(p[0], p[1], p[2], u, v, color[0], color[1], color[2], shade);
      this.count++;
    }
  }

  line(a: [number, number, number], b: [number, number, number], color: [number, number, number], alpha = 1): void {
    // 用极细的四边形近似线（避免单独的 line 通道）
    const dir: [number, number, number] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const len = Math.hypot(dir[0], dir[1], dir[2]) || 1;
    const nx = -dir[1] / len * 0.04, ny = dir[0] / len * 0.04;
    this.quad(
      [a[0] + nx, a[1] + ny, a[2]], [b[0] + nx, b[1] + ny, b[2]],
      [b[0] - nx, b[1] - ny, b[2]], [a[0] - nx, a[1] - ny, a[2]],
      [0, 0, 0, 0], color, alpha,
    );
  }

  box(
    x: number, y: number, w: number, d: number, h: number,
    top: string, side: string, front: string,
    atlas: Atlas,
    tint: [number, number, number] = [1, 1, 1],
    y0 = 0,
    rot: 0 | 1 | 2 | 3 = 0,
  ): void {
    const uvTop = atlas.uvOf(top);
    const uvSide = atlas.uvOf(side);
    const uvFront = atlas.uvOf(front);
    // rot: 0 => +y (南/左下可见), 1 => +x (东/右下可见), 2 => -y (背对), 3 => -x (背对)
    const uvPlusY = rot === 0 ? uvFront : uvSide;
    const uvPlusX = rot === 1 ? uvFront : uvSide;
    // 顶：按格平铺，避免贴图被拉伸
    for (let dx = 0; dx < w; dx++) {
      for (let dy = 0; dy < d; dy++) {
        this.quad(
          [x + dx, y + dy, y0 + h], [x + dx + 1, y + dy, y0 + h],
          [x + dx + 1, y + dy + 1, y0 + h], [x + dx, y + dy + 1, y0 + h],
          uvTop, tint, SHADE_TOP,
        );
      }
    }
    // +x 面：按格平铺（w/d > 1 时砖块不横向拉伸）
    for (let dy = 0; dy < d; dy++) {
      for (let dz = 0; dz < h; dz++) {
        this.quad(
          [x + w, y + dy, y0 + dz], [x + w, y + dy + 1, y0 + dz],
          [x + w, y + dy + 1, y0 + dz + 1], [x + w, y + dy, y0 + dz + 1],
          uvPlusX, tint, SHADE_X,
        );
      }
    }
    // +y 面：按格平铺
    for (let dx = 0; dx < w; dx++) {
      for (let dz = 0; dz < h; dz++) {
        this.quad(
          [x + dx, y + d, y0 + dz], [x + dx + 1, y + d, y0 + dz],
          [x + dx + 1, y + d, y0 + dz + 1], [x + dx, y + d, y0 + dz + 1],
          uvPlusY, tint, SHADE_Y,
        );
      }
    }
  }
}

interface GLBuf { vao: WebGLVertexArrayObject; vbo: WebGLBuffer; count: number; }

const STATUS_COLOR: Record<MachineStatus, [number, number, number]> = {
  idle: [0.45, 0.5, 0.58],
  running: [0.35, 0.9, 0.55],
  stalled: [0.95, 0.75, 0.25],
  'no-power': [0.4, 0.65, 1.0],
  'no-input': [0.95, 0.72, 0.3],
  'output-full': [1.0, 0.55, 0.2],
  depleted: [0.95, 0.3, 0.3],
  'no-vein': [0.7, 0.45, 0.9],
  'no-recipe': [0.6, 0.6, 0.65],
  off: [0.3, 0.3, 0.3],
};

const PIPE_COLOR: Record<string, [number, number, number]> = {
  item: [0.78, 0.60, 0.26],
  fluid: [0.62, 0.74, 0.84],
  power: [0.86, 0.68, 0.28],
};

export type OverlayMode = 'normal' | 'power' | 'fluid' | 'item';

/** 渲染器所需的最小场景描述（原生 Game 与 GTIdle 存档场景共用同一渲染管线） */
export interface RenderVisual {
  w: number;
  d: number;
  h: number;
  tier: number;
  tileKey: string;
  multiblock?: boolean;
  coilKey?: string;
  isPowerNode?: boolean;
  isFluidNode?: boolean;
  isChest?: boolean;
}
export type VisualResolver = (m: Machine) => RenderVisual | null;

export class Renderer {
  readonly gl: WebGL2RenderingContext;
  readonly atlas: Atlas;
  private prog: WebGLProgram;
  private tex: WebGLTexture;
  private uVP: WebGLUniformLocation;
  private uTex: WebGLUniformLocation;
  private uAlpha: WebGLUniformLocation;
  private ground: GLBuf | null = null;
  private groundSig = '';
  private groundQuads = 0;
  private structures: GLBuf | null = null;
  private pipes: GLBuf | null = null;
  private markers: GLBuf | null = null;
  private ghostBuf: GLBuf | null = null;
  private cursorBuf: GLBuf | null = null;

  mezzanine = false;
  overlay: OverlayMode = 'normal';
  highlightedWire: string | null = null;
  selectedId: string | null = null;
  animFrame = 0;
  flowPhase = 0;
  zoom = 0.5;
  center: [number, number] = [8, 8];
  private dpr = 1;
  vp: Mat4 = mat4Multiply(mat4Ortho(-1, 1, -1, 1, 0.1, 1000), mat4LookAt([0, 0, 10], [0, 0, 0], [0, 1, 0]));
  private invVP: Mat4 = mat4Invert(this.vp);
  quadCount = 0;

  constructor(private canvas: HTMLCanvasElement, atlas: Atlas) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('需要 WebGL2');
    this.gl = gl;
    this.atlas = atlas;
    this.prog = this.link(VERT, FRAG);
    gl.useProgram(this.prog);
    this.uVP = gl.getUniformLocation(this.prog, 'uVP')!;
    this.uTex = gl.getUniformLocation(this.prog, 'uTex')!;
    this.uAlpha = gl.getUniformLocation(this.prog, 'uAlpha')!;

    this.tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.atlas.canvas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0.043, 0.051, 0.063, 1);
  }

  private link(vsSrc: string, fsSrc: string): WebGLProgram {
    const gl = this.gl;
    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        throw new Error('shader: ' + gl.getShaderInfoLog(s));
      }
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, compile(gl.VERTEX_SHADER, vsSrc));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fsSrc));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link: ' + gl.getProgramInfoLog(p));
    return p;
  }

  resize(): void {
    const gl = this.gl;
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.floor(this.canvas.clientWidth * this.dpr));
    const h = Math.max(1, Math.floor(this.canvas.clientHeight * this.dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    gl.viewport(0, 0, w, h);
  }

  updateCamera(): void {
    const gl = this.gl;
    const w = this.canvas.width || 1, h = this.canvas.height || 1;
    const ppu = BASE_PPU * this.zoom * this.dpr;
    const halfH = h / 2 / ppu;
    const halfW = w / 2 / ppu;
    const eye: [number, number, number] = [
      this.center[0] + EYE_DIR[0] * 200,
      this.center[1] + EYE_DIR[1] * 200,
      200 * EYE_DIR[2],
    ];
    const view = mat4LookAt(eye, [this.center[0], this.center[1], 0], [0, 0, 1]);
    const proj = mat4Ortho(-halfW, halfW, -halfH, halfH, 0.1, 1000);
    this.vp = mat4Multiply(proj, view);
    this.invVP = mat4Invert(this.vp);
    gl.useProgram(this.prog);
    gl.uniformMatrix4fv(this.uVP, false, this.vp);
  }

  private upload(buf: GLBuf | null, data: number[], count: number): GLBuf {
    const gl = this.gl;
    let b = buf;
    if (!b) {
      const vao = gl.createVertexArray()!;
      const vbo = gl.createBuffer()!;
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      const stride = 9 * 4;
      const loc0 = gl.getAttribLocation(this.prog, 'aPos');
      const loc1 = gl.getAttribLocation(this.prog, 'aUV');
      const loc2 = gl.getAttribLocation(this.prog, 'aColor');
      const loc3 = gl.getAttribLocation(this.prog, 'aShade');
      gl.enableVertexAttribArray(loc0);
      gl.vertexAttribPointer(loc0, 3, gl.FLOAT, false, stride, 0);
      gl.enableVertexAttribArray(loc1);
      gl.vertexAttribPointer(loc1, 2, gl.FLOAT, false, stride, 12);
      gl.enableVertexAttribArray(loc2);
      gl.vertexAttribPointer(loc2, 3, gl.FLOAT, false, stride, 20);
      gl.enableVertexAttribArray(loc3);
      gl.vertexAttribPointer(loc3, 1, gl.FLOAT, false, stride, 32);
      b = { vao, vbo, count: 0 };
    }
    gl.bindVertexArray(b.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, b.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.DYNAMIC_DRAW);
    b.count = count;
    return b;
  }

  private defaultVisual(m: Machine): RenderVisual | null {
    const def = MACHINE_BY_ID[m.type];
    if (!def) return null;
    return {
      w: def.w,
      d: def.d,
      h: def.h,
      tier: def.tier,
      tileKey: m.type,
      multiblock: m.type === 'brick_blast_furnace' || m.type === 'coke_oven',
      isPowerNode: def.power === 'eu' || def.kind === 'turbine' || def.kind === 'battery',
      isFluidNode: def.power === 'steam' || def.kind === 'pump' || def.kind === 'boiler' || def.kind === 'turbine',
      isChest: def.kind === 'chest',
    };
  }

  build(game: Game, ghostIds: Set<string>): void {
    this.buildScene(game.state, game.getPaths(), ghostIds, m => this.defaultVisual(m));
  }

  buildScene(s: GameState, paths: Record<string, Cell[]>, ghostIds: Set<string>, resolveVisual: VisualResolver): void {
    this.quadCount = 0;

    // ── 地面（静态 VBO 缓存：仅区块或机器位置变化时重建，避免每帧重复上传数千地板块）──
    const gSig = s.chunks.join('|') + '#' + s.machines.map(m => `${m.id}:${m.x},${m.y}`).join(';');
    if (gSig !== this.groundSig || !this.ground) {
      this.groundSig = gSig;
      const gb = new MeshBuilder();
      const uvGround = this.atlas.uvOf('platform_tile');
      const claimed = new Set(s.chunks);
      const SKIRT = 1.6;
      for (const key of s.chunks) {
        const [cx, cy] = key.split(',').map(Number);
        const x0 = cx * 16, y0 = cy * 16, x1 = x0 + 16, y1 = y0 + 16;
        for (let x = x0; x < x1; x++) {
          for (let y = y0; y < y1; y++) {
            const n = ((x * 73856093) ^ (y * 19349663)) & 255;
            let shade = 0.92 + (n / 255) * 0.16;
            if (x % 16 === 0 || y % 16 === 0) shade *= 1.35;
            const tint: [number, number, number] = (x % 16 === 0 || y % 16 === 0) ? [0.95, 1, 1.06] : [1, 1, 1];
            gb.quad([x, y, 0], [x + 1, y, 0], [x + 1, y + 1, 0], [x, y + 1, 0], uvGround, tint, shade);
          }
        }
        if (!claimed.has(`${cx + 1},${cy}`)) {
          gb.quad([x1, y0, 0], [x1, y1, 0], [x1, y1, -SKIRT], [x1, y0, -SKIRT], uvGround, [0.62, 0.66, 0.72], 1.0);
        }
        if (!claimed.has(`${cx},${cy + 1}`)) {
          gb.quad([x0, y1, 0], [x1, y1, 0], [x1, y1, -SKIRT], [x0, y1, -SKIRT], uvGround, [0.44, 0.48, 0.54], 1.0);
        }
      }
      for (const m of s.machines) {
        const def = resolveVisual(m);
        if (!def) continue;
        const pad = 0.1;
        gb.quad(
          [m.x - pad, m.y - pad, 0.012], [m.x + def.w + pad, m.y - pad, 0.012],
          [m.x + def.w + pad, m.y + def.d + pad, 0.012], [m.x - pad, m.y + def.d + pad, 0.012],
          this.atlas.uvOf('__white'), [0.03, 0.035, 0.045], 1.0,
        );
      }
      this.ground = this.upload(this.ground, gb.data, gb.count);
      this.groundQuads = gb.count / 6;
    }
    this.quadCount += this.groundQuads;

    // ── 建筑 ──
    const sb = new MeshBuilder();
    const ghostB = new MeshBuilder();
    for (const m of s.machines) {
      const def = resolveVisual(m);
      if (!def) continue;
      const active = m.status === 'running';
      const key = def.tileKey;
      const tiles = this.tilesFor(key, active, this.animFrame, def.tier);
      const isMulti = !!def.multiblock;
      const rot = isMulti ? 0 : m.rot;
      if (ghostIds.has(m.id)) {
        ghostB.box(m.x, m.y, def.w, def.d, def.h, tiles.top, tiles.side, tiles.front, this.atlas, [0.16, 0.2, 0.26], 0, rot);
        continue;
      }
      let tint: [number, number, number] = m.id === this.selectedId ? [1.22, 1.22, 1.06] : [1, 1, 1];
      if (this.overlay === 'power') {
        tint = def.isPowerNode ? (m.status === 'no-power' ? [1.1, 0.55, 0.55] : [1.05, 1.12, 1.2]) : [0.42, 0.45, 0.5];
      } else if (this.overlay === 'fluid') {
        tint = def.isFluidNode ? [0.95, 1.1, 1.2] : [0.42, 0.45, 0.5];
      } else if (this.overlay === 'item') {
        tint = def.isChest ? [1.15, 1.12, 0.9] : [0.65, 0.68, 0.72];
      }
      // EBF 等带中间线圈层的多方块：底层底座 + 中间两层线圈 + 顶层外壳
      if (isMulti && def.coilKey && def.h >= 4 && this.atlas.has(def.coilKey)) {
        sb.box(m.x, m.y, def.w, def.d, 1, tiles.top, tiles.side, tiles.front, this.atlas, tint, 0, 0);
        sb.box(m.x, m.y, def.w, def.d, def.h - 2, def.coilKey, def.coilKey, def.coilKey, this.atlas, tint, 1, 0);
        sb.box(m.x, m.y, def.w, def.d, 1, tiles.top, tiles.side, tiles.front, this.atlas, tint, def.h - 1, 0);
      } else if (key === 'chest' && def.w === 2 && def.d === 1 && this.atlas.has('vanilla:dchest_front_l')) {
        // MC 原版 2×1 大箱子：左半 + 右半拼出居中的锁扣
        sb.box(m.x, m.y, 1, 1, def.h, 'vanilla:dchest_top_l', 'vanilla:chest_side', 'vanilla:dchest_front_l', this.atlas, tint, 0, 0);
        sb.box(m.x + 1, m.y, 1, 1, def.h, 'vanilla:dchest_top_r', 'vanilla:chest_side', 'vanilla:dchest_front_r', this.atlas, tint, 0, 0);
      } else {
        sb.box(m.x, m.y, def.w, def.d, def.h, tiles.top, tiles.side, tiles.front, this.atlas, tint, 0, rot);
      }
      if (isMulti) {
        const activeCtrl = `mb:${key}:ctrl:active`;
        const ctrl = active && this.atlas.has(activeCtrl) ? activeCtrl : `mb:${key}:ctrl`;
        if (this.atlas.has(ctrl)) {
          const cx = m.x + Math.floor(def.w / 2);
          const cz = def.coilKey ? 0 : Math.max(0, Math.floor(def.h / 2) - 1);
          if (m.rot === 1) {
            const fx = m.x + def.w + 0.01;
            const cy = m.y + Math.floor(def.d / 2);
            sb.quad(
              [fx, cy, cz], [fx, cy + 1, cz], [fx, cy + 1, cz + 1], [fx, cy, cz + 1],
              this.atlas.uvOf(ctrl), [1, 1, 1], 0.92,
            );
          } else {
            const fy = m.y + def.d + 0.01;
            sb.quad(
              [cx, fy, cz], [cx + 1, fy, cz], [cx + 1, fy, cz + 1], [cx, fy, cz + 1],
              this.atlas.uvOf(ctrl), [1, 1, 1], 0.92,
            );
          }
        }
        if (key === 'brick_blast_furnace') {
          const chimTex = active ? 'bbf_chimney_active' : 'bbf_chimney';
          const cx = m.x + 1, cy = m.y + 1, zt = def.h + 0.012;
          sb.quad(
            [cx, cy, zt], [cx + 1, cy, zt], [cx + 1, cy + 1, zt], [cx, cy + 1, zt],
            this.atlas.uvOf(chimTex), [1, 1, 1], 1.0,
          );
        }
      }
      // 状态灯：顶面前缘一条细带，不遮住机器贴图
      const col = STATUS_COLOR[m.status] ?? [0.6, 0.6, 0.6];
      const z = def.h + 0.018;
      const pad = 0.18;
      sb.quad(
        [m.x + pad, m.y + def.d - 0.22, z], [m.x + def.w - pad, m.y + def.d - 0.22, z],
        [m.x + def.w - pad, m.y + def.d - 0.13, z], [m.x + pad, m.y + def.d - 0.13, z],
        this.atlas.uvOf('__white'), col, 1.0,
      );
    }
    this.structures = this.upload(this.structures, sb.data, sb.count);
    this.ghostBuf = this.upload(this.ghostBuf, ghostB.data, ghostB.count);
    this.quadCount += (sb.count + ghostB.count) / 6;

    // ── 管线 ──
    const pb = new MeshBuilder();
    for (const w of s.wires) {
      const level = (w as Wire & { level?: number }).level ?? 0;
      if (level < 0 && !this.mezzanine) continue;
      if (level < 0 && this.mezzanine) { /* 夹层视图里照常画 */ }
      const path = paths[w.id] ?? [];
      const isTripped = !!w.tripped;
      const isHighlighted = w.id === this.highlightedWire;
      const ovMatch = this.overlay === 'normal' || this.overlay === w.medium;
      let col: [number, number, number] = isTripped
        ? [1.0, 0.28, 0.28]
        : isHighlighted
          ? [0.55, 0.95, 1.0]
          : (PIPE_COLOR[w.medium] ?? [1, 1, 1]);
      if (!ovMatch && !isHighlighted && !isTripped) {
        col = [col[0] * 0.28, col[1] * 0.28, col[2] * 0.28];
      } else if (this.overlay !== 'normal' && ovMatch && !isTripped) {
        col = [Math.min(1.2, col[0] * 1.28), Math.min(1.2, col[1] * 1.28), Math.min(1.2, col[2] * 1.28)];
      }
      const pipeTex = (isTripped || isHighlighted) ? '__white' : `pipe:${w.medium}`;
      const last = path[path.length - 1];
      if (!path.length) {
        const a = s.machines.find(m => m.id === w.a);
        const b = s.machines.find(m => m.id === w.b);
        if (a && b) {
          const def = resolveVisual(a), def2 = resolveVisual(b);
          const ax = a.x + (def?.w ?? 1) / 2, ay = a.y + (def?.d ?? 1) / 2;
          const bx = b.x + (def2?.w ?? 1) / 2, by = b.y + (def2?.d ?? 1) / 2;
          this.pipeSeg(pb, ax, ay, 0.1, bx, by, 0.1, col, pipeTex);
          continue;
        }
      }
      for (let i = 0; i < path.length - 1; i++) {
        const [x0, y0, z0] = path[i];
        const [x1, y1, z1] = path[i + 1];
        this.pipeSeg(pb, x0 + 0.5, y0 + 0.5, z0 + 0.1, x1 + 0.5, y1 + 0.5, z1 + 0.1, col, pipeTex);
      }
      // 端点：把管线接到机器"身上"，消除半格缝隙
      const first = path[0];
      const aM = s.machines.find(m => m.id === w.a);
      const bM = s.machines.find(m => m.id === w.b);
      const nub = (m: Machine | undefined, cell: Cell | undefined) => {
        if (!m || !cell) return;
        const def = resolveVisual(m);
        if (!def) return;
        const cx = m.x + def.w / 2, cy = m.y + def.d / 2;
        this.pipeSeg(pb, cx, cy, cell[2] + 0.16, cell[0] + 0.5, cell[1] + 0.5, cell[2] + 0.16, col, pipeTex);
      };
      nub(aM, first);
      nub(bM, last);
      // 有向流向脉冲点（a → b）：让玩家一眼看清物品/流体往哪边流
      if (w.medium !== 'power' && ovMatch && path.length >= 2) {
        const pulseCol: [number, number, number] = w.medium === 'fluid' ? [0.78, 0.96, 1.0] : [1.0, 0.92, 0.55];
        for (let i = 0; i < path.length - 1; i++) {
          const [x0, y0, z0] = path[i];
          const [x1, y1, z1] = path[i + 1];
          const segLen = Math.hypot(x1 - x0, y1 - y0);
          if (segLen < 0.5) continue;
          const step = 3;
          for (let d = (this.flowPhase * step) % step; d < segLen; d += step) {
            const t = d / segLen;
            const px = x0 + 0.5 + (x1 - x0) * t;
            const py = y0 + 0.5 + (y1 - y0) * t;
            const pz = z0 + (z1 - z0) * t + 0.16;
            const r = 0.085;
            pb.quad(
              [px - r, py - r, pz], [px + r, py - r, pz],
              [px + r, py + r, pz], [px - r, py + r, pz],
              this.atlas.uvOf('__white'), pulseCol, 1.0,
            );
          }
        }
      }
      // 夹层：把 z=-1 的管线接到机器
      if (last && last[2] < 0 && aM) {
        const def = resolveVisual(aM);
        if (def) {
          this.pipeSeg(pb, aM.x + def.w / 2, aM.y + def.d / 2, -0.9, last[0] + 0.5, last[1] + 0.5, -0.9, col, pipeTex);
          this.pipeSeg(pb, aM.x + def.w / 2, aM.y + def.d / 2, 0.1, aM.x + def.w / 2, aM.y + def.d / 2, -0.9, col, pipeTex);
        }
      }
    }
    this.pipes = this.upload(this.pipes, pb.data, pb.count);
    this.quadCount += pb.count / 6;

    // ── 报警标记 ──
    const mb = new MeshBuilder();
    for (const m of s.machines) {
      if (m.status === 'running' || m.status === 'idle') continue;
      const def = resolveVisual(m);
      if (!def) continue;
      const col = STATUS_COLOR[m.status] ?? [0.8, 0.8, 0.8];
      const cx = m.x + def.w / 2, cy = m.y + def.d / 2, z = def.h + 0.3;
      const r = 0.16;
      // 菱形（两个三角形）朝上
      mb.quad(
        [cx, cy - r, z], [cx + r, cy, z], [cx, cy + r, z], [cx - r, cy, z],
        this.atlas.uvOf('__white'), col, 1.0,
      );
      mb.line([cx, cy, z - 0.24], [cx, cy, z - 0.03], col);
    }
    this.markers = this.upload(this.markers, mb.data, mb.count);
    this.quadCount += mb.count / 6;
  }

  private pipeSeg(b: MeshBuilder, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, col: [number, number, number], tex = '__white'): void {
    const dx = x1 - x0, dy = y1 - y0;
    const len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * 0.095, ny = (dx / len) * 0.095;
    b.quad(
      [x0 + nx, y0 + ny, z0], [x1 + nx, y1 + ny, z1], [x1 - nx, y1 - ny, z1], [x0 - nx, y0 - ny, z0],
      this.atlas.uvOf(tex), col, 1.0,
    );
  }

  /** 机器三面贴图：优先 GT 合成面（含 4 帧 ACTIVE 动画），其次机壳，最后兜底 */
  private tilesFor(type: string, active = false, frame = 0, tierHint?: number): { top: string; side: string; front: string } {
    const a = this.atlas;
    if (a.has(`mb:${type}:body`)) {
      const body = `mb:${type}:body`;
      return { top: body, side: body, front: body };
    }
    if (type === 'stone_furnace' && !a.has('m:stone_furnace:front')) {
      return {
        top: 'platform_furnace_side',
        side: 'platform_furnace_side',
        front: active ? 'platform_furnace_active' : 'platform_furnace',
      };
    }
    const tier = tierHint ?? MACHINE_BY_ID[type]?.tier ?? 1;
    const fb = tier >= 4 ? 'casing:hv' : tier === 3 ? 'casing:mv' : tier === 2 ? 'casing:lv' : 'casing:bronze';
    const side = a.has(`m:${type}:side`) ? `m:${type}:side` : `${fb}:side`;
    const topAnim = `m:${type}:top:active:${frame % 4}`;
    const topActive = `m:${type}:top:active`;
    const frontAnim = `m:${type}:front:active:${frame % 4}`;
    const frontActive = `m:${type}:front:active`;
    const top = active && a.has(topAnim)
      ? topAnim
      : (active && a.has(topActive))
        ? topActive
        : (a.has(`m:${type}:top`) ? `m:${type}:top` : `${fb}:top`);
    const front = active && a.has(frontAnim)
      ? frontAnim
      : (active && a.has(frontActive))
        ? frontActive
        : (a.has(`m:${type}:front`) ? `m:${type}:front` : side);
    return { top, side, front };
  }



  setCursor(cell: { x: number; y: number; w: number; d: number; color: [number, number, number]; ok: boolean; rot?: 0 | 1 | 2 | 3 } | null): void {
    const b = new MeshBuilder();
    if (cell) {
      const { x, y, w, d, color, rot } = cell;
      const z = 0.05;
      b.quad([x, y, z], [x + w, y, z], [x + w, y + d, z], [x, y + d, z], this.atlas.uvOf('__white'), color, 1.0);
      if (rot !== undefined) {
        const edge: [number, number, number] = [1, 0.96, 0.6];
        const z2 = 0.08;
        const t = 0.16;
        if (rot === 0) b.quad([x, y + d - t, z2], [x + w, y + d - t, z2], [x + w, y + d, z2], [x, y + d, z2], this.atlas.uvOf('__white'), edge, 1.0);
        else if (rot === 1) b.quad([x + w - t, y, z2], [x + w, y, z2], [x + w, y + d, z2], [x + w - t, y + d, z2], this.atlas.uvOf('__white'), edge, 1.0);
        else if (rot === 2) b.quad([x, y, z2], [x + w, y, z2], [x + w, y + t, z2], [x, y + t, z2], this.atlas.uvOf('__white'), edge, 1.0);
        else b.quad([x, y, z2], [x + t, y, z2], [x + t, y + d, z2], [x, y + d, z2], this.atlas.uvOf('__white'), edge, 1.0);
      }
    }
    this.cursorBuf = this.upload(this.cursorBuf, b.data, b.count);
  }

  render(game: Game): void {
    void game;
    const gl = this.gl;
    this.resize();
    this.updateCamera();
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.uniform1i(this.uTex, 0);

    if (this.mezzanine) {
      gl.depthMask(false);
      gl.uniform1f(this.uAlpha, 0.16);
      if (this.ground) this.draw(this.ground);
      gl.uniform1f(this.uAlpha, 0.4);
      if (this.structures) this.draw(this.structures);
      gl.uniform1f(this.uAlpha, 1);
      gl.depthMask(true);
      if (this.pipes) this.draw(this.pipes);
      if (this.markers) this.draw(this.markers);
    } else {
      gl.uniform1f(this.uAlpha, 1);
      if (this.ground) this.draw(this.ground);
      if (this.structures) this.draw(this.structures);
      if (this.pipes) this.draw(this.pipes);
      if (this.markers) this.draw(this.markers);
    }
    const cursor = this.cursorBuf;
    if (cursor && cursor.count > 0) {
      gl.depthMask(false);
      gl.uniform1f(this.uAlpha, 0.38);
      this.draw(cursor);
      gl.uniform1f(this.uAlpha, 1);
      gl.depthMask(true);
    }
    const ghost = this.ghostBuf;
    if (ghost && ghost.count > 0) {
      gl.depthMask(false);
      gl.uniform1f(this.uAlpha, 0.66);
      this.draw(ghost);
      gl.uniform1f(this.uAlpha, 1);
      gl.depthMask(true);
    }
  }

  private draw(b: GLBuf): void {
    const gl = this.gl;
    gl.bindVertexArray(b.vao);
    gl.drawArrays(gl.TRIANGLES, 0, b.count);
  }

  // ── 拾取 ─────────────────────────────────────────────
  private rayAt(px: number, py: number): { origin: [number, number, number]; dir: [number, number, number] } {
    const rect = this.canvas.getBoundingClientRect();
    const ndcX = ((px - rect.left) / rect.width) * 2 - 1;
    const ndcY = 1 - ((py - rect.top) / rect.height) * 2;
    const near = transformPoint(this.invVP, [ndcX, ndcY, -1]);
    const far = transformPoint(this.invVP, [ndcX, ndcY, 1]);
    const dir: [number, number, number] = [far[0] - near[0], far[1] - near[1], far[2] - near[2]];
    const len = Math.hypot(dir[0], dir[1], dir[2]) || 1;
    return { origin: near, dir: [dir[0] / len, dir[1] / len, dir[2] / len] };
  }

  pickMachine(state: GameState, px: number, py: number, resolveVisual?: VisualResolver): Machine | null {
    const ray = this.rayAt(px, py);
    const getVis = resolveVisual ?? (m => this.defaultVisual(m));
    let best: { m: Machine; t: number } | null = null;
    for (const m of state.machines) {
      const def = getVis(m);
      if (!def) continue;
      const t = rayAABB(ray, [m.x, m.y, 0], [m.x + def.w, m.y + def.d, def.h]);
      if (t !== null && (!best || t < best.t)) best = { m, t };
    }
    return best?.m ?? null;
  }

  pickCell(px: number, py: number): { x: number; y: number } | null {
    const ray = this.rayAt(px, py);
    const hit = rayPlaneZ(ray, 0);
    if (!hit) return null;
    return { x: Math.floor(hit[0]), y: Math.floor(hit[1]) };
  }

  /** 找出遮挡住该格的高结构 */
  occluders(state: GameState, cx: number, cy: number, resolveVisual?: VisualResolver): Set<string> {
    const out = new Set<string>();
    const target: [number, number, number] = [cx + 0.5, cy + 0.5, 0.02];
    const eye: [number, number, number] = [
      target[0] + EYE_DIR[0] * 60,
      target[1] + EYE_DIR[1] * 60,
      60 * EYE_DIR[2],
    ];
    const dir: [number, number, number] = [eye[0] - target[0], eye[1] - target[1], eye[2] - target[2]];
    const len = Math.hypot(dir[0], dir[1], dir[2]);
    const ray = {
      origin: target,
      dir: [dir[0] / len, dir[1] / len, dir[2] / len] as [number, number, number],
    };
    const getVis = resolveVisual ?? (m => this.defaultVisual(m));
    for (const m of state.machines) {
      const def = getVis(m);
      if (!def || def.h < 2) continue;
      if (m.x === cx && m.y === cy) continue;
      const t = rayAABB(ray, [m.x, m.y, 0], [m.x + def.w, m.y + def.d, def.h]);
      if (t !== null && t < 58) out.add(m.id);
    }
    return out;
  }

  /** 将屏幕像素位移正确换算到 z=0 地面平面上的世界坐标位移 */
  screenDeltaToWorld(dx: number, dy: number): [number, number] {
    const rect = this.canvas.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const p0 = rayPlaneZ(this.rayAt(cx, cy), 0);
    const p1 = rayPlaneZ(this.rayAt(cx + dx, cy + dy), 0);
    if (!p0 || !p1) return [0, 0];
    return [p1[0] - p0[0], p1[1] - p0[1]];
  }

  worldToScreen(x: number, y: number, z: number): { x: number; y: number } {
    const p = transformPoint(this.vp, [x, y, z]);
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: rect.left + ((p[0] + 1) / 2) * rect.width,
      y: rect.top + ((1 - p[1]) / 2) * rect.height,
    };
  }
}

export type { Cell, GtIdleVisualSpec };