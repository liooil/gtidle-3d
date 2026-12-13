import type { Cell } from '../core/routing';
import type { NodeStatus, SceneData, SceneNode } from '../core/types';
import type { GtIdleVisualSpec } from '../gtidle/catalog';
import { Atlas } from './atlas';
import { mat4Invert, mat4IsoView, mat4LookAt, mat4Multiply, mat4Ortho, rayAABB, rayPlaneZ, transformPoint, type Mat4 } from './math';

export const BASE_PPU = 64 / Math.SQRT2;
const EYE_DIR: [number, number, number] = [Math.sqrt(0.375), Math.sqrt(0.375), 0.5];
// 标准等距主光来自左上：顶面最亮，左下正面 (+Y) 次亮，右下侧面 (+X) 偏暗
const SHADE_TOP = 1.0, SHADE_Y = 0.82, SHADE_X = 0.62;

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

  tri(
    p0: [number, number, number], p1: [number, number, number], p2: [number, number, number],
    uv: [number, number, number, number],
    color: [number, number, number], shade: number,
  ): void {
    const [u0, v0, u1, v1] = uv;
    const verts: [[number, number, number], number, number][] = [
      [p0, u0, v1], [p1, u1, v1], [p2, (u0 + u1) * 0.5, v0],
    ];
    for (const [p, u, v] of verts) {
      this.data.push(p[0], p[1], p[2], u, v, color[0], color[1], color[2], shade);
      this.count++;
    }
  }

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

  /** 任意中心与尺寸的 3D 立方体（用于真实 3D 体积管道/弯头/接头，画顶、+x、+y 三可见面） */
  prism(
    x0: number, y0: number, z0: number,
    x1: number, y1: number, z1: number,
    uv: [number, number, number, number],
    tint: [number, number, number],
  ): void {
    // 顶 (+z)
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], uv, tint, SHADE_TOP);
    // 右下 (+x)：y1 在屏左、y0 在屏右，确保贴图左右不镜像
    this.quad([x1, y1, z0], [x1, y0, z0], [x1, y0, z1], [x1, y1, z1], uv, tint, SHADE_X);
    // 前 (+y)
    this.quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], uv, tint, SHADE_Y);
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
    // +x 面（右下可见面）：按格平铺，y+dy+1 在屏左、y+dy 在屏右
    for (let dy = 0; dy < d; dy++) {
      for (let dz = 0; dz < h; dz++) {
        this.quad(
          [x + w, y + dy + 1, y0 + dz], [x + w, y + dy, y0 + dz],
          [x + w, y + dy, y0 + dz + 1], [x + w, y + dy + 1, y0 + dz + 1],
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

interface FlowPulseTrack {
  /** 沿实际流动方向展开的 3D 连续点列（已含中心 +0.5 偏移与反转处理） */
  pts: [number, number, number][];
  /** 累计弧长表，长度与 pts 相同 */
  cumLen: number[];
  totalLen: number;
  r: number;
  step: number;
  speed: number;
  color: [number, number, number];
  emphasized: boolean;
  showUnderground: boolean;
}

const STATUS_COLOR: Record<NodeStatus, [number, number, number]> = {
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
export type RenderTheme = 'classic' | 'ae' | 'endfield';

export interface TopMeter {
  /** 填充比例 0..1 */
  ratio: number;
  /** 填充 RGB 颜色 (0..1) */
  color: [number, number, number];
}

export interface FloorZone {
  id: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  color: [number, number, number];
  selected: boolean;
}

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
  /** 可选高清正面贴花 UV（来自独立 decalTex，用于抽屉正面绘制物品图标与数量） */
  frontDecalUV?: [number, number, number, number] | null;
  /** 顶部迷你进度 / 电量 / 储量条：null 表示不绘制，undefined 回退旧版状态指示灯 */
  topMeter?: TopMeter | null;
}
export type VisualResolver = (m: SceneNode) => RenderVisual | null;

export class Renderer {
  readonly gl: WebGL2RenderingContext;
  readonly atlas: Atlas;
  private prog: WebGLProgram;
  private tex: WebGLTexture;
  private chunkTex: WebGLTexture;
  private decalTex: WebGLTexture | null = null;
  private decals: GLBuf | null = null;
  private uVP: WebGLUniformLocation;
  private uTex: WebGLUniformLocation;
  private uAlpha: WebGLUniformLocation;
  private ground: GLBuf | null = null;
  private groundSig = '';
  private groundQuads = 0;
  private shadows: GLBuf | null = null;
  private shadowSig = '';
  private shadowQuads = 0;
  private zoneFill: GLBuf | null = null;
  private zoneBorder: GLBuf | null = null;
  private structures: GLBuf | null = null;
  private pipes: GLBuf | null = null;
  /** 架空管段（z >= 1）：常规视图下走 Depth Prepass 干净半透明，流体 Overlay 或选中高亮时实心呈现 */
  private overheadPipes: GLBuf | null = null;
  private highlightPipes: GLBuf | null = null;
  private pulses: GLBuf | null = null;
  private overheadPulses: GLBuf | null = null;
  private highlightPulses: GLBuf | null = null;
  private pulseTracks: FlowPulseTrack[] = [];
  private lastPulseTime = -1;
  private markers: GLBuf | null = null;
  private ghostBuf: GLBuf | null = null;
  private cursorBuf: GLBuf | null = null;

  mezzanine = false;
  /** 架空管段（z >= 1）常规视图下是否半透明显示（默认开启） */
  overheadTranslucent = true;
  overlay: OverlayMode = 'normal';
  theme: RenderTheme = 'classic';
  highlightedWire: string | null = null;
  selectedId: string | null = null;
  /** 多选/编组选中高亮集合（含所有成员时整组高亮并连带高亮关联管线） */
  selectedIds: Set<string> = new Set();
  /** 3D 地板工业分区框（GTIdle boardGroups 地坪标线） */
  zones: FloorZone[] = [];
  /** 3D 搜索匹配高亮集合（非 null 时：命中建筑亮金高亮，未命中柔和压暗） */
  searchMatchIds: Set<string> | null = null;
  /** 拖拽/移动单台或整组机器时的实时 3D 预览状态（含机器虚影与简化连线预览） */
  movePreview: { id: string; x: number; y: number; ok: boolean; nodes?: { id: string; x: number; y: number }[] } | null = null;
  animFrame = 0;
  flowPhase = 0;
  zoom = 0.5;
  center: [number, number] = [8, 8];
  private dpr = 1;
  private sizeDirty = true;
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

    // 预烘焙一张 256×256 的 16×16 区块地砖纹理（支持 classic / ae / endfield 三套主题）
    this.chunkTex = this.bakeChunkTexture('classic');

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

  /** 切换 3D 渲染主题（经典深灰 / AE2 灰紫终端 / 终末地黑白工业风），同步更新清屏色、区块地砖纹理与接触阴影 */
  setTheme(next: RenderTheme): void {
    if (this.theme === next) return;
    this.theme = next;
    const gl = this.gl;
    if (next === 'ae') {
      gl.clearColor(0.118, 0.125, 0.165, 1); // #1e202a 深 ME 灰紫
    } else if (next === 'endfield') {
      gl.clearColor(0.918, 0.918, 0.902, 1); // #eaeae6 终末地工程纸白
    } else {
      gl.clearColor(0.043, 0.051, 0.063, 1); // #0b0d10 经典工业深色
    }
    const oldTex = this.chunkTex;
    this.chunkTex = this.bakeChunkTexture(next);
    if (oldTex) gl.deleteTexture(oldTex);
    this.groundSig = '';
    this.shadowSig = '';
  }

  private bakeChunkTexture(theme: RenderTheme): WebGLTexture {
    const gl = this.gl;
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;

    if (theme === 'classic') {
      const uv = this.atlas.uvOf('platform_tile');
      const S = this.atlas.size;
      const sx = Math.floor(uv[0] * S);
      const sy = Math.floor(uv[1] * S);
      const sw = Math.max(1, Math.round((uv[2] - uv[0]) * S));
      const sh = Math.max(1, Math.round((uv[3] - uv[1]) * S));

      const tileCanvas = document.createElement('canvas');
      tileCanvas.width = 16;
      tileCanvas.height = 16;
      const tctx = tileCanvas.getContext('2d')!;
      tctx.imageSmoothingEnabled = false;
      tctx.drawImage(this.atlas.canvas, sx, sy, sw, sh, 0, 0, 16, 16);
      const srcImg = tctx.getImageData(0, 0, 16, 16).data;
      const dstImg = ctx.createImageData(256, 256);
      const dst = dstImg.data;

      for (let gx = 0; gx < 16; gx++) {
        for (let gy = 0; gy < 16; gy++) {
          const n = ((gx * 73856093) ^ (gy * 19349663)) & 255;
          let shade = 0.92 + (n / 255) * 0.16;
          let tr = 1, tg = 1, tb = 1;
          if (gx === 0 || gy === 0) {
            shade *= 1.35;
            tr = 0.95; tg = 1.0; tb = 1.06;
          }
          for (let py = 0; py < 16; py++) {
            for (let px = 0; px < 16; px++) {
              const si = (py * 16 + px) * 4;
              const di = ((gy * 16 + py) * 256 + (gx * 16 + px)) * 4;
              dst[di] = Math.min(255, Math.round(srcImg[si] * tr * shade));
              dst[di + 1] = Math.min(255, Math.round(srcImg[si + 1] * tg * shade));
              dst[di + 2] = Math.min(255, Math.round(srcImg[si + 2] * tb * shade));
              dst[di + 3] = 255;
            }
          }
        }
      }
      ctx.putImageData(dstImg, 0, 0);
    } else if (theme === 'ae') {
      // AE2 灰紫终端斜边网格板 + ME 青色区块界线
      for (let gx = 0; gx < 16; gx++) {
        for (let gy = 0; gy < 16; gy++) {
          const ox = gx * 16, oy = gy * 16;
          const n = (((gx * 73856093) ^ (gy * 19349663)) & 15) - 7;
          const isBorder = gx === 0 || gy === 0;
          const baseR = (isBorder ? 174 : 158) + n;
          const baseG = (isBorder ? 190 : 162) + n;
          const baseB = (isBorder ? 204 : 182) + n;
          ctx.fillStyle = `rgb(${baseR},${baseG},${baseB})`;
          ctx.fillRect(ox, oy, 16, 16);
          // 经典 AE 凹凸像素边
          ctx.fillStyle = isBorder ? '#32a9c2' : '#cfd3e2';
          ctx.fillRect(ox, oy, 16, 1);
          ctx.fillRect(ox, oy, 1, 16);
          ctx.fillStyle = isBorder ? '#1d768c' : '#7a7f96';
          ctx.fillRect(ox + 15, oy, 1, 16);
          ctx.fillRect(ox, oy + 15, 16, 1);
          // 格角小铆钉点
          ctx.fillStyle = isBorder ? '#d6f7ff' : '#e4e7f2';
          ctx.fillRect(ox + 2, oy + 2, 1, 1);
        }
      }
    } else {
      // 终末地（Endfield）高对比浅白工程网格底板 + 细工业点阵 + 炭黑区块界线
      for (let gx = 0; gx < 16; gx++) {
        for (let gy = 0; gy < 16; gy++) {
          const ox = gx * 16, oy = gy * 16;
          const n = (((gx * 73856093) ^ (gy * 19349663)) & 7) - 3;
          const isBorder = gx === 0 || gy === 0;
          const v = (isBorder ? 232 : 241) + n;
          ctx.fillStyle = `rgb(${v},${v},${v - 2})`;
          ctx.fillRect(ox, oy, 16, 16);
          // 浅灰细网格线 & 区块深炭界线
          ctx.fillStyle = isBorder ? '#9a9a94' : '#d8d8d3';
          ctx.fillRect(ox, oy, 16, 1);
          ctx.fillRect(ox, oy, 1, 16);
          // 交叉点工程点阵标记
          ctx.fillStyle = isBorder ? '#242424' : '#b2b2ab';
          ctx.fillRect(ox, oy, 2, 2);
        }
      }
    }

    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    return tex;
  }

  /** 当动态图集新增贴图后重新上传到 GPU */
  syncTexture(): void {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.atlas.canvas);
  }

  /** 上传高清贴花画布（如 64×64/格 抽屉物品与数量图集）到独立 GPU 纹理 */
  syncDecalTexture(canvas: HTMLCanvasElement): void {
    const gl = this.gl;
    if (!this.decalTex) {
      this.decalTex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, this.decalTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    } else {
      gl.bindTexture(gl.TEXTURE_2D, this.decalTex);
    }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
  }

  resize(): void {
    this.sizeDirty = false;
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
    const view = mat4IsoView([this.center[0], this.center[1], 0], 200);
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

  private defaultVisual(m: SceneNode): RenderVisual {
    return { w: 1, d: 1, h: 1, tier: 1, tileKey: m.type };
  }

  buildScene(s: SceneData, paths: Record<string, Cell[]>, ghostIds: Set<string>, resolveVisual: VisualResolver): void {
    this.quadCount = 0;

    // ── 地面（每区块仅 1 个 quad，片元着色器做图集内平铺 + 逐格哈希 + 区块边界线）──
    const gSig = s.chunks.join('|');
    if (gSig !== this.groundSig || !this.ground) {
      this.groundSig = gSig;
      const gb = new MeshBuilder();
      const claimed = new Set(s.chunks);
      const SKIRT = 1.6;
      for (const key of s.chunks) {
        const [cx, cy] = key.split(',').map(Number);
        const x0 = cx * 16, y0 = cy * 16, x1 = x0 + 16, y1 = y0 + 16;
        // 1 区块 = 1 quad，直接映射 0..1 到预烘焙的 256×256 区块贴图
        gb.quad([x0, y0, 0], [x1, y0, 0], [x1, y1, 0], [x0, y1, 0], [0, 1, 1, 0], [1, 1, 1], 1.0);
        // 暴露侧壁裙边：采样贴图内非边界行（0.0625..0.1625），水平铺满 16 格不拉伸
        if (!claimed.has(`${cx + 1},${cy}`)) {
          gb.quad([x1, y0, 0], [x1, y1, 0], [x1, y1, -SKIRT], [x1, y0, -SKIRT], [0, 0.0625, 1, 0.1625], [0.62, 0.66, 0.74], 1.0);
        }
        if (!claimed.has(`${cx},${cy + 1}`)) {
          gb.quad([x0, y1, 0], [x1, y1, 0], [x1, y1, -SKIRT], [x0, y1, -SKIRT], [0, 0.0625, 1, 0.1625], [0.44, 0.48, 0.56], 1.0);
        }
      }
      this.ground = this.upload(this.ground, gb.data, gb.count);
      this.groundQuads = gb.count / 6;
    }
    this.quadCount += this.groundQuads;

    // ── 接触阴影（与地面解耦，移动机器不触发地面重建）──
    const shSig = this.theme + '|' + s.nodes.map(m => `${m.id}:${m.x},${m.y}`).join(';');
    if (shSig !== this.shadowSig || !this.shadows) {
      this.shadowSig = shSig;
      const shb = new MeshBuilder();
      const shCol: [number, number, number] =
        this.theme === 'endfield' ? [0.68, 0.68, 0.66]
        : this.theme === 'ae' ? [0.42, 0.44, 0.52]
        : [0.03, 0.035, 0.045];
      for (const m of s.nodes) {
        const def = resolveVisual(m);
        if (!def) continue;
        const pad = 0.1;
        shb.quad(
          [m.x - pad, m.y - pad, 0.012], [m.x + def.w + pad, m.y - pad, 0.012],
          [m.x + def.w + pad, m.y + def.d + pad, 0.012], [m.x - pad, m.y + def.d + pad, 0.012],
          this.atlas.uvOf('__white'), shCol, 1.0,
        );
      }
      this.shadows = this.upload(this.shadows, shb.data, shb.count);
      this.shadowQuads = shb.count / 6;
    }
    this.quadCount += this.shadowQuads;

    // ── 3D 地板工业分区框（编组地坪填充 + 实线安全划线边框）──
    const zfb = new MeshBuilder();
    const zbb = new MeshBuilder();
    const whiteUV = this.atlas.uvOf('__white');
    for (const z of this.zones) {
      const zF = 0.008;
      const zB = 0.015;
      const col = z.color;
      const borderCol: [number, number, number] = z.selected
        ? [Math.min(1, col[0] * 1.28 + 0.14), Math.min(1, col[1] * 1.28 + 0.14), Math.min(1, col[2] * 1.28 + 0.14)]
        : col;
      // 半透明地坪填充
      zfb.quad([z.x0, z.y0, zF], [z.x1, z.y0, zF], [z.x1, z.y1, zF], [z.x0, z.y1, zF], whiteUV, col, 1.0);
      // 四条工业地坪边框线
      const bw = z.selected ? 0.14 : 0.09;
      zbb.quad([z.x0, z.y0, zB], [z.x1, z.y0, zB], [z.x1, z.y0 + bw, zB], [z.x0, z.y0 + bw, zB], whiteUV, borderCol, 1.0);
      zbb.quad([z.x0, z.y1 - bw, zB], [z.x1, z.y1 - bw, zB], [z.x1, z.y1, zB], [z.x0, z.y1, zB], whiteUV, borderCol, 1.0);
      zbb.quad([z.x0, z.y0 + bw, zB], [z.x0 + bw, z.y0 + bw, zB], [z.x0 + bw, z.y1 - bw, zB], [z.x0, z.y1 - bw, zB], whiteUV, borderCol, 1.0);
      zbb.quad([z.x1 - bw, z.y0 + bw, zB], [z.x1, z.y0 + bw, zB], [z.x1, z.y1 - bw, zB], [z.x1 - bw, z.y1 - bw, zB], whiteUV, borderCol, 1.0);
    }
    this.zoneFill = this.upload(this.zoneFill, zfb.data, zfb.count);
    this.zoneBorder = this.upload(this.zoneBorder, zbb.data, zbb.count);
    this.quadCount += (zfb.count + zbb.count) / 6;

    // ── 选中态关联拓扑：支持单选、多选与整组拖拽，找出直接相连的对端机器 ──
    const previewMap = new Map<string, { x: number; y: number }>();
    if (this.movePreview) {
      if (this.movePreview.nodes && this.movePreview.nodes.length > 0) {
        for (const n of this.movePreview.nodes) previewMap.set(n.id, { x: n.x, y: n.y });
      } else {
        previewMap.set(this.movePreview.id, { x: this.movePreview.x, y: this.movePreview.y });
      }
    }
    const focusSet = new Set<string>();
    if (previewMap.size > 0) {
      for (const id of previewMap.keys()) focusSet.add(id);
    } else {
      for (const id of this.selectedIds) focusSet.add(id);
      if (this.selectedId) focusSet.add(this.selectedId);
    }
    const connectedPeers = new Set<string>();
    const hasSelection = focusSet.size > 0;
    if (hasSelection) {
      for (const w of s.wires) {
        if (focusSet.has(w.a) && !focusSet.has(w.b)) connectedPeers.add(w.b);
        else if (focusSet.has(w.b) && !focusSet.has(w.a)) connectedPeers.add(w.a);
      }
    }

    // ── 建筑 ──
    const sb = new MeshBuilder();
    const ghostB = new MeshBuilder();
    const db = new MeshBuilder(); // 抽屉正面物品与数量贴花层
    for (const m of s.nodes) {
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
      // 如果当前机器正在拖拽移动（单机或整组），则在目标位置画 3D 半透明虚影，原位轻微压暗
      const mpPos = previewMap.get(m.id);
      if (mpPos && this.movePreview) {
        const pTint: [number, number, number] = this.movePreview.ok ? [0.72, 1.18, 0.92] : [1.25, 0.45, 0.45];
        if (isMulti && def.coilKey && def.h >= 4 && this.atlas.has(def.coilKey)) {
          ghostB.box(mpPos.x, mpPos.y, def.w, def.d, 1, tiles.top, tiles.side, tiles.front, this.atlas, pTint, 0, 0);
          ghostB.box(mpPos.x, mpPos.y, def.w, def.d, def.h - 2, def.coilKey, def.coilKey, def.coilKey, this.atlas, pTint, 1, 0);
          ghostB.box(mpPos.x, mpPos.y, def.w, def.d, 1, tiles.top, tiles.side, tiles.front, this.atlas, pTint, def.h - 1, 0);
        } else {
          ghostB.box(mpPos.x, mpPos.y, def.w, def.d, def.h, tiles.top, tiles.side, tiles.front, this.atlas, pTint, 0, rot);
        }
      }
      let tint: [number, number, number] =
        mpPos
          ? [0.48, 0.52, 0.58]
          : focusSet.has(m.id)
            ? [1.26, 1.24, 1.05]
            : this.searchMatchIds
              ? (this.searchMatchIds.has(m.id) ? [1.34, 1.28, 0.88] : [0.42, 0.45, 0.52])
              : connectedPeers.has(m.id)
                ? [1.1, 1.13, 1.18]
                : [1, 1, 1];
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
              [fx, cy + 1, cz], [fx, cy, cz], [fx, cy, cz + 1], [fx, cy + 1, cz + 1],
              this.atlas.uvOf(ctrl), [1, 1, 1], 0.85,
            );
          } else {
            const fy = m.y + def.d + 0.01;
            sb.quad(
              [cx, fy, cz], [cx + 1, fy, cz], [cx + 1, fy, cz + 1], [cx, fy, cz + 1],
              this.atlas.uvOf(ctrl), [1, 1, 1], 0.92,
            );
          }
        }
        if (key === 'brick_blast_furnace' || key === 'brickBlast') {
          const chimTex = active ? 'bbf_chimney_active' : 'bbf_chimney';
          const cx = m.x + 1, cy = m.y + 1, zt = def.h + 0.012;
          sb.quad(
            [cx, cy, zt], [cx + 1, cy, zt], [cx + 1, cy + 1, zt], [cx, cy + 1, zt],
            this.atlas.uvOf(chimTex), [1, 1, 1], 1.0,
          );
        }
      }
      // 抽屉正面物品图标与数量贴花（紧贴正面 +Y / +X，完美跟随等距 3D 透视与深度遮挡）
      if (def.frontDecalUV && this.decalTex) {
        const eps = 0.014;
        if (rot === 1) {
          const fx = m.x + def.w + eps;
          db.quad(
            [fx, m.y + def.d, 0], [fx, m.y, 0], [fx, m.y, def.h], [fx, m.y + def.d, def.h],
            def.frontDecalUV, tint, 0.96,
          );
        } else {
          const fy = m.y + def.d + eps;
          db.quad(
            [m.x, fy, 0], [m.x + def.w, fy, 0], [m.x + def.w, fy, def.h], [m.x, fy, def.h],
            def.frontDecalUV, tint, 0.96,
          );
        }
      }
      // 顶部迷你条：深色底槽 + 按比例填充彩色条（加工进度 / 电量 / 容器储量 / 流体液位）
      if (def.topMeter !== null) {
        const meter: TopMeter = def.topMeter ?? { ratio: 1, color: STATUS_COLOR[m.status] ?? [0.6, 0.6, 0.6] };
        const ratio = Math.max(0, Math.min(1, meter.ratio));
        const zBg = def.h + 0.016;
        const zFg = def.h + 0.022;
        const pad = def.w > 1 ? 0.22 : 0.11;
        const barDepth = def.d >= 3 ? 0.22 : 0.17;
        const marginFront = def.d >= 3 ? 0.14 : 0.09;
        const x0 = m.x + pad;
        const x1 = m.x + def.w - pad;
        const y1 = m.y + def.d - marginFront;
        const y0 = y1 - barDepth;
        const trackCol: [number, number, number] = this.theme === 'endfield' ? [0.18, 0.19, 0.22] : [0.09, 0.11, 0.14];
        const whiteUV = this.atlas.uvOf('__white');
        // 底槽
        sb.quad([x0, y0, zBg], [x1, y0, zBg], [x1, y1, zBg], [x0, y1, zBg], whiteUV, trackCol, 1.0);
        // 填充条（内缩一点留出清晰底槽边框）
        const insetX = 0.03;
        const insetY = 0.028;
        const innerW = Math.max(0, (x1 - x0) - insetX * 2);
        if (ratio > 0.005 && innerW > 0) {
          const fx0 = x0 + insetX;
          const fx1 = fx0 + innerW * ratio;
          sb.quad(
            [fx0, y0 + insetY, zFg], [fx1, y0 + insetY, zFg],
            [fx1, y1 - insetY, zFg], [fx0, y1 - insetY, zFg],
            whiteUV, meter.color, 1.0,
          );
        }
      }
    }
    this.structures = this.upload(this.structures, sb.data, sb.count);
    this.decals = this.upload(this.decals, db.data, db.count);
    this.ghostBuf = this.upload(this.ghostBuf, ghostB.data, ghostB.count);
    this.quadCount += (sb.count + db.count + ghostB.count) / 6;

    // ── 管线（真实 3D 体积方管 + 弯头接头 + 选中机器关联连线高亮 + 透视穿透层）──
    const pb = new MeshBuilder();
    const opb = new MeshBuilder(); // 架空层（z >= 1）独立 VBO，供常规视图做无自重叠干净半透明
    const hpb = new MeshBuilder(); // 关联/悬停高亮管线（额外做一层浅透视叠加，被遮挡或走地下也能一眼看清）
    const pulseTracks: FlowPulseTrack[] = [];
    // 同介质/同态共享管段体素边去重：多条同网电缆或同源母管共走一段干线时只绘 1 次，消除 Z-fighting 并显著降顶点数
    const drawnSegs = new Set<string>();
    const drawnJoints = new Set<string>();
    const drawnStubs = new Set<string>();
    const pipeHalfOf = (medium: string): number =>
      medium === 'power' ? 0.085 : medium === 'fluid' ? 0.135 : 0.12;

    const HIGHLIGHT_COLOR: Record<string, [number, number, number]> = this.theme === 'endfield'
      ? { item: [0.92, 0.62, 0.04], fluid: [0.06, 0.58, 0.88], power: [0.78, 0.16, 0.72] }
      : { item: [1.0, 0.84, 0.32], fluid: [0.42, 0.9, 1.0], power: [1.0, 0.48, 0.96] };

    const nodeById = new Map(s.nodes.map(n => [n.id, n]));
    const previewEndpoint = (m: SceneNode): { x: number; y: number; w: number; d: number; h: number } => {
      const def = resolveVisual(m) ?? { w: 1, d: 1, h: 1 };
      const mpPos = previewMap.get(m.id);
      if (mpPos) {
        return { x: mpPos.x, y: mpPos.y, w: def.w, d: def.d, h: def.h };
      }
      return { x: m.x, y: m.y, w: def.w, d: def.d, h: def.h };
    };

    for (const w of s.wires) {
      const isPreviewWire = previewMap.size > 0 && (previewMap.has(w.a) || previewMap.has(w.b));
      let path = paths[w.id] ?? [];
      if (isPreviewWire) {
        const ma = nodeById.get(w.a), mb = nodeById.get(w.b);
        if (ma && mb) {
          const pa = previewEndpoint(ma), pb2 = previewEndpoint(mb);
          const ax = pa.x + Math.floor(pa.w / 2), ay = pa.y + Math.floor(pa.d / 2);
          const bx = pb2.x + Math.floor(pb2.w / 2), by = pb2.y + Math.floor(pb2.d / 2);
          // 简化局部预览布线：直接起低架正交折线（零 A* 开销，放下后再做完整 3D 体素 A*）
          const pz = w.medium === 'power' ? 1 : 0;
          path = ax === bx || ay === by
            ? [[ax, ay, pz], [bx, by, pz]]
            : [[ax, ay, pz], [bx, ay, pz], [bx, by, pz]];
        }
      }
      if (!path.length) continue;

      const isTripped = !!w.tripped;
      const isHoverWire = w.id === this.highlightedWire;
      const isSelectedWire = hasSelection && (focusSet.has(w.a) || focusSet.has(w.b));
      const isEmphasized = isHoverWire || isSelectedWire;
      const ovMatch = this.overlay === 'normal' || this.overlay === w.medium;

      let col: [number, number, number] = isTripped
        ? [1.0, 0.28, 0.28]
        : isHoverWire
          ? [0.65, 1.0, 1.0]
          : isSelectedWire
            ? (HIGHLIGHT_COLOR[w.medium] ?? [1.0, 0.92, 0.55])
            : (PIPE_COLOR[w.medium] ?? [1, 1, 1]);

      if (!isEmphasized && !isTripped) {
        if (!ovMatch) {
          col = [col[0] * 0.25, col[1] * 0.25, col[2] * 0.25];
        } else if (hasSelection) {
          // 选中某台机器时压暗无关管线，让关联拓扑瞬间跳出来
          col = [col[0] * 0.34, col[1] * 0.34, col[2] * 0.34];
        } else if (this.overlay !== 'normal' && ovMatch) {
          col = [Math.min(1.2, col[0] * 1.28), Math.min(1.2, col[1] * 1.28), Math.min(1.2, col[2] * 1.28)];
        }
      }

      const pipeTex = (isTripped || isHoverWire) ? '__white' : `pipe:${w.medium}`;
      const uv = this.atlas.uvOf(pipeTex);
      const r = pipeHalfOf(w.medium) * (isHoverWire ? 1.22 : isSelectedWire ? 1.12 : 1.0);
      const bufForZ = (z0: number, z1: number): MeshBuilder =>
        isEmphasized ? hpb : (z0 >= 1 && z1 >= 1 ? opb : pb);
      const showUnderground = this.mezzanine || isEmphasized;
      const dedupBucket = isEmphasized ? `H:${w.medium}` : `N:${w.medium}:${isTripped ? 1 : 0}:${ovMatch ? 1 : 0}`;

      const drawSeg = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
        if (!showUnderground && z0 < 0 && z1 < 0) return;
        const steps = Math.abs(x1 - x0) + Math.abs(y1 - y0) + Math.abs(z1 - z0);
        if (steps <= 1) {
          const ax = Math.min(x0, x1), bx = Math.max(x0, x1);
          const ay = Math.min(y0, y1), by = Math.max(y0, y1);
          const az = Math.min(z0, z1), bz = Math.max(z0, z1);
          const ek = `${dedupBucket}|${ax},${ay},${az}-${bx},${by},${bz}`;
          if (drawnSegs.has(ek)) return;
          drawnSegs.add(ek);
          const cz0 = !showUnderground && z0 < 0 ? 0.02 : z0 + 0.5;
          const cz1 = !showUnderground && z1 < 0 ? 0.02 : z1 + 0.5;
          bufForZ(z0, z1).prism(
            ax + 0.5 - r, ay + 0.5 - r, Math.min(cz0, cz1) - r,
            bx + 0.5 + r, by + 0.5 + r, Math.max(cz0, cz1) + r,
            uv, col,
          );
          return;
        }
        // 沿直段按体素边合并连续未绘制区间，避免重复绘制重合干线
        const dx = Math.sign(x1 - x0), dy = Math.sign(y1 - y0), dz = Math.sign(z1 - z0);
        let runStart = -1;
        let runOverhead = false;
        const flushRun = (endStep: number) => {
          if (runStart < 0) return;
          const sx0 = x0 + dx * runStart, sy0 = y0 + dy * runStart, sz0 = z0 + dz * runStart;
          const sx1 = x0 + dx * endStep, sy1 = y0 + dy * endStep, sz1 = z0 + dz * endStep;
          const cz0 = !showUnderground && sz0 < 0 ? 0.02 : sz0 + 0.5;
          const cz1 = !showUnderground && sz1 < 0 ? 0.02 : sz1 + 0.5;
          (isEmphasized ? hpb : runOverhead ? opb : pb).prism(
            Math.min(sx0, sx1) + 0.5 - r, Math.min(sy0, sy1) + 0.5 - r, Math.min(cz0, cz1) - r,
            Math.max(sx0, sx1) + 0.5 + r, Math.max(sy0, sy1) + 0.5 + r, Math.max(cz0, cz1) + r,
            uv, col,
          );
          runStart = -1;
        };
        for (let s = 0; s < steps; s++) {
          const cx0 = x0 + dx * s, cy0 = y0 + dy * s, cz0 = z0 + dz * s;
          const cx1 = cx0 + dx, cy1 = cy0 + dy, cz1 = cz0 + dz;
          const ax = Math.min(cx0, cx1), bx = Math.max(cx0, cx1);
          const ay = Math.min(cy0, cy1), by = Math.max(cy0, cy1);
          const az = Math.min(cz0, cz1), bz = Math.max(cz0, cz1);
          const ek = `${dedupBucket}|${ax},${ay},${az}-${bx},${by},${bz}`;
          const segOverhead = cz0 >= 1 && cz1 >= 1;
          if (drawnSegs.has(ek)) {
            flushRun(s);
          } else {
            if (runStart >= 0 && segOverhead !== runOverhead) flushRun(s);
            drawnSegs.add(ek);
            if (runStart < 0) { runStart = s; runOverhead = segOverhead; }
          }
        }
        flushRun(steps);
      };

      if (path.length === 1) {
        const [x, y, z] = path[0];
        drawSeg(x, y, z, x, y, z);
      } else {
        for (let i = 0; i < path.length - 1; i++) {
          const [x0, y0, z0] = path[i];
          const [x1, y1, z1] = path[i + 1];
          drawSeg(x0, y0, z0, x1, y1, z1);
        }
      }

      // 拐点/垂直起落点加一圈接头法兰
      const jr = r + 0.03;
      for (let i = 1; i < path.length - 1; i++) {
        const [jx, jy, jz] = path[i];
        if (!showUnderground && jz < 0) continue;
        const jk = `${dedupBucket}|${jx},${jy},${jz}`;
        if (drawnJoints.has(jk)) continue;
        drawnJoints.add(jk);
        bufForZ(jz, jz).prism(
          jx + 0.5 - jr, jy + 0.5 - jr, jz + 0.5 - jr,
          jx + 0.5 + jr, jy + 0.5 + jr, jz + 0.5 + jr,
          uv, [Math.min(1.25, col[0] * 1.12), Math.min(1.25, col[1] * 1.12), Math.min(1.25, col[2] * 1.12)],
        );
      }

      // 端口短接（简化预览线已直接连至机器中心，无需短接）
      const aM = isPreviewWire ? undefined : nodeById.get(w.a);
      const bM = isPreviewWire ? undefined : nodeById.get(w.b);
      const drawPortStub = (m: SceneNode | undefined, cell: Cell | undefined) => {
        if (!m || !cell) return;
        const def = resolveVisual(m);
        if (!def) return;
        const [cx, cy, cz] = cell;
        if (!showUnderground && cz < 0) return;
        const sk = `${dedupBucket}|${m.id}|${cx},${cy},${cz}`;
        if (drawnStubs.has(sk)) return;
        drawnStubs.add(sk);
        const px = cx + 0.5, py = cy + 0.5, pz = cz + 0.5;
        const tx = Math.max(m.x, Math.min(m.x + def.w, px));
        const ty = Math.max(m.y, Math.min(m.y + def.d, py));
        const tz = Math.max(0, Math.min(def.h, pz));
        const minX = Math.min(px, tx) - r, maxX = Math.max(px, tx) + r;
        const minY = Math.min(py, ty) - r, maxY = Math.max(py, ty) + r;
        const minZ = Math.min(pz, tz) - r, maxZ = Math.max(pz, tz) + r;
        bufForZ(cz, cz).prism(minX, minY, minZ, maxX, maxY, maxZ, uv, col);
      };
      drawPortStub(aM, path[0]);
      drawPortStub(bM, path[path.length - 1]);

      // 采集 60fps 独立有向流向箭头轨道：仅在「真实有流量」或「选中/悬停高亮」时流动，平时空闲管保持安静
      const liveFlow = typeof w.flow === 'number' && Number.isFinite(w.flow) ? w.flow : 0;
      const hasFlow = liveFlow > 1e-4;
      const allowPulse = path.length >= 2 && (isEmphasized || (hasFlow && ovMatch && (w.medium !== 'power' || this.overlay === 'power')));
      if (allowPulse) {
        const ordered = w.reverse ? [...path].reverse() : path;
        const pts: [number, number, number][] = ordered.map(([cx, cy, cz]) => [cx + 0.5, cy + 0.5, cz + 0.5]);
        const cumLen: number[] = [0];
        let totalLen = 0;
        for (let i = 0; i < pts.length - 1; i++) {
          const a = pts[i], b = pts[i + 1];
          totalLen += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
          cumLen.push(totalLen);
        }
        if (totalLen >= 0.75) {
          const pulseCol: [number, number, number] = isEmphasized
            ? (this.theme === 'endfield' ? [0.1, 0.1, 0.1] : [1.0, 1.0, 1.0])
            : w.medium === 'fluid'
              ? (w.flowColor ?? [0.72, 0.96, 1.0])
              : w.medium === 'power'
                ? [0.98, 0.72, 1.0]
                : [1.0, 0.92, 0.48];
          // 速度按流量温和调制（既流畅不刺眼，也能直观看出快慢）
          const speed = w.medium === 'power'
            ? 3.2
            : hasFlow
              ? Math.min(3.4, 1.8 + Math.log10(1 + liveFlow) * 0.45)
              : 1.9;
          pulseTracks.push({
            pts,
            cumLen,
            totalLen,
            r,
            step: isEmphasized ? 2.4 : 3.4,
            speed,
            color: pulseCol,
            emphasized: isEmphasized,
            showUnderground,
          });
        }
      }
    }
    this.pipes = this.upload(this.pipes, pb.data, pb.count);
    this.overheadPipes = this.upload(this.overheadPipes, opb.data, opb.count);
    this.highlightPipes = this.upload(this.highlightPipes, hpb.data, hpb.count);
    this.pulseTracks = pulseTracks;
    this.updateFlowPulses(this.lastPulseTime >= 0 ? this.lastPulseTime : 0);
    this.quadCount += (pb.count + opb.count + hpb.count) / 6;

    // ── 报警标记 ──
    const mb = new MeshBuilder();
    for (const m of s.nodes) {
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


  /** 机器三面贴图：优先 GT 合成面（含 4 帧 ACTIVE 动画），其次机壳，最后兜底 */
  /** 独立 60fps 轻量流向箭头层：每帧只重建活跃/高亮管线的极少顶点，实现丝滑方向流动 */
  updateFlowPulses(nowSec: number): void {
    this.lastPulseTime = nowSec;
    const nb = new MeshBuilder();
    const ob = new MeshBuilder();
    const hb = new MeshBuilder();
    const whiteUV = this.atlas.uvOf('__white');

    for (const tr of this.pulseTracks) {
      const offset = ((nowSec * tr.speed) % tr.step + tr.step) % tr.step;
      const halfW = tr.r * (tr.emphasized ? 0.95 : 0.82);
      const headLen = tr.r * (tr.emphasized ? 1.55 : 1.35);
      const tailLen = tr.r * (tr.emphasized ? 0.72 : 0.62);

      let segIdx = 0;
      for (let dist = offset; dist < tr.totalLen - 0.12; dist += tr.step) {
        while (segIdx < tr.cumLen.length - 2 && tr.cumLen[segIdx + 1] < dist) segIdx++;
        const s0 = tr.cumLen[segIdx];
        const s1 = tr.cumLen[segIdx + 1];
        const segLen = s1 - s0;
        if (segLen < 1e-4) continue;
        const a = tr.pts[segIdx];
        const b = tr.pts[segIdx + 1];
        // 跳过未开启夹层透视时的地下段
        if (!tr.showUnderground && a[2] < 0.01 && b[2] < 0.01) continue;
        const t = (dist - s0) / segLen;
        const px = a[0] + (b[0] - a[0]) * t;
        const py = a[1] + (b[1] - a[1]) * t;
        const pz = a[2] + (b[2] - a[2]) * t;
        const dx = (b[0] - a[0]) / segLen;
        const dy = (b[1] - a[1]) / segLen;
        const dz = (b[2] - a[2]) / segLen;
        const buf = tr.emphasized ? hb : (pz >= 1.0 ? ob : nb);

        if (Math.abs(dz) > 0.7) {
          // 垂直立管段：画在 +Y / +X 两个可见侧面上，尖端指向上/下实际流动方向
          const zTip = pz + dz * headLen;
          const zBase = pz - dz * tailLen;
          const fy = py + tr.r + 0.025;
          buf.tri([px - halfW, fy, zBase], [px + halfW, fy, zBase], [px, fy, zTip], whiteUV, tr.color, 1.0);
          const fx = px + tr.r + 0.025;
          buf.tri([fx, py - halfW, zBase], [fx, py + halfW, zBase], [fx, py, zTip], whiteUV, tr.color, 0.92);
        } else {
          // 水平管段：画在管顶平面上，尖端严格指向流动方向 (dx, dy)
          const perpX = -dy;
          const perpY = dx;
          const zTop = pz + tr.r + 0.026;
          const tip: [number, number, number] = [px + dx * headLen, py + dy * headLen, zTop];
          const left: [number, number, number] = [px - dx * tailLen + perpX * halfW, py - dy * tailLen + perpY * halfW, zTop];
          const right: [number, number, number] = [px - dx * tailLen - perpX * halfW, py - dy * tailLen - perpY * halfW, zTop];
          buf.tri(left, right, tip, whiteUV, tr.color, 1.0);
        }
      }
    }

    this.pulses = this.upload(this.pulses, nb.data, nb.count);
    this.overheadPulses = this.upload(this.overheadPulses, ob.data, ob.count);
    this.highlightPulses = this.upload(this.highlightPulses, hb.data, hb.count);
  }

  get activePulseTrackCount(): number {
    return this.pulseTracks.length;
  }

  private tilesFor(type: string, active = false, frame = 0, tierHint?: number): { top: string; side: string; front: string } {
    const a = this.atlas;
    if (a.has(`mb:${type}:body`)) {
      const body = `mb:${type}:body`;
      const top = a.has(`mb:${type}:top`) ? `mb:${type}:top` : body;
      return { top, side: body, front: body };
    }
    if (type === 'stone_furnace' && !a.has('m:stone_furnace:front')) {
      return {
        top: 'platform_furnace_side',
        side: 'platform_furnace_side',
        front: active ? 'platform_furnace_active' : 'platform_furnace',
      };
    }
    const tier = tierHint ?? 1;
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

  render(): void {
    const gl = this.gl;
    if (this.sizeDirty || this.canvas.width <= 1 || this.canvas.height <= 1) this.resize();
    this.updateCamera();
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.uniform1i(this.uTex, 0);

    if (this.mezzanine) {
      gl.depthMask(false);
      gl.uniform1f(this.uAlpha, 0.14);
      gl.bindTexture(gl.TEXTURE_2D, this.chunkTex);
      if (this.ground) this.draw(this.ground);
      gl.bindTexture(gl.TEXTURE_2D, this.tex);
      gl.uniform1f(this.uAlpha, 0.34);
      if (this.structures) this.draw(this.structures);
      gl.depthMask(true);
      gl.uniform1f(this.uAlpha, 1);
      if (this.pipes) this.draw(this.pipes);
      if (this.overheadPipes && this.overheadPipes.count > 0) this.draw(this.overheadPipes);
      if (this.pulses && this.pulses.count > 0) this.draw(this.pulses);
      if (this.overheadPulses && this.overheadPulses.count > 0) this.draw(this.overheadPulses);
      if (this.highlightPipes && this.highlightPipes.count > 0) this.draw(this.highlightPipes);
      if (this.highlightPulses && this.highlightPulses.count > 0) this.draw(this.highlightPulses);
      if (this.markers) this.draw(this.markers);
    } else {
      gl.uniform1f(this.uAlpha, 1);
      gl.bindTexture(gl.TEXTURE_2D, this.chunkTex);
      if (this.ground) this.draw(this.ground);
      gl.bindTexture(gl.TEXTURE_2D, this.tex);
      if (this.zoneFill && this.zoneFill.count > 0) {
        gl.depthMask(false);
        gl.uniform1f(this.uAlpha, this.theme === 'endfield' ? 0.16 : 0.14);
        this.draw(this.zoneFill);
        gl.uniform1f(this.uAlpha, 1);
        gl.depthMask(true);
      }
      if (this.zoneBorder && this.zoneBorder.count > 0) {
        gl.depthMask(false);
        gl.uniform1f(this.uAlpha, 0.88);
        this.draw(this.zoneBorder);
        gl.uniform1f(this.uAlpha, 1);
        gl.depthMask(true);
      }
      if (this.shadows) this.draw(this.shadows);
      if (this.structures) this.draw(this.structures);
      if (this.decalTex && this.decals && this.decals.count > 0) {
        gl.bindTexture(gl.TEXTURE_2D, this.decalTex);
        this.draw(this.decals);
        gl.bindTexture(gl.TEXTURE_2D, this.tex);
      }
      if (this.pipes) this.draw(this.pipes);
      if (this.pulses && this.pulses.count > 0) this.draw(this.pulses);
      // 架空管段（z >= 1）：流体 Overlay 实心显示；常规/电力/物流视图用 Depth Prepass 做干净半透明（防自重叠且不遮挡下方机器）
      if (this.overheadPipes && this.overheadPipes.count > 0) {
        if (!this.overheadTranslucent || this.overlay === 'fluid') {
          this.draw(this.overheadPipes);
          if (this.overheadPulses && this.overheadPulses.count > 0) this.draw(this.overheadPulses);
        } else {
          // Pass 1: 仅写最近表面深度（不改颜色），彻底消除管壁与法兰自重叠发脏
          gl.colorMask(false, false, false, false);
          this.draw(this.overheadPipes);
          gl.colorMask(true, true, true, true);
          // Pass 2: 仅对最近表面以均匀半透明着色
          gl.depthFunc(gl.LEQUAL);
          gl.depthMask(false);
          gl.uniform1f(this.uAlpha, this.theme === 'endfield' ? 0.44 : 0.48);
          this.draw(this.overheadPipes);
          if (this.overheadPulses && this.overheadPulses.count > 0) {
            gl.uniform1f(this.uAlpha, 0.85);
            this.draw(this.overheadPulses);
          }
          gl.depthFunc(gl.LESS);
          gl.depthMask(true);
          gl.uniform1f(this.uAlpha, 1);
        }
      }
      if (this.highlightPipes && this.highlightPipes.count > 0) {
        this.draw(this.highlightPipes);
        if (this.highlightPulses && this.highlightPulses.count > 0) this.draw(this.highlightPulses);
        // 被建筑或地板遮住的关联管段画一层半透明透视线，不用虚化机器就能完整追清整条连线
        gl.depthMask(false);
        gl.depthFunc(gl.GREATER);
        gl.uniform1f(this.uAlpha, 0.42);
        this.draw(this.highlightPipes);
        if (this.highlightPulses && this.highlightPulses.count > 0) {
          gl.uniform1f(this.uAlpha, 0.72);
          this.draw(this.highlightPulses);
        }
        gl.depthFunc(gl.LESS);
        gl.uniform1f(this.uAlpha, 1);
        gl.depthMask(true);
      }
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

  pickMachine(state: SceneData, px: number, py: number, resolveVisual?: VisualResolver): SceneNode | null {
    const ray = this.rayAt(px, py);
    const getVis = resolveVisual ?? (m => this.defaultVisual(m));
    let best: { m: SceneNode; t: number } | null = null;
    for (const m of state.nodes) {
      const def = getVis(m);
      if (!def) continue;
      const t = rayAABB(ray, [m.x, m.y, 0], [m.x + def.w, m.y + def.d, def.h]);
      if (t !== null && (!best || t < best.t)) best = { m, t };
    }
    return best?.m ?? null;
  }

  /** 精确浮点世界坐标拾取（z = 0 平面），用于无漂移的光标中心缩放 */
  pickWorld(px: number, py: number): [number, number] | null {
    const ray = this.rayAt(px, py);
    const hit = rayPlaneZ(ray, 0);
    if (!hit) return null;
    return [hit[0], hit[1]];
  }

  pickCell(px: number, py: number): { x: number; y: number } | null {
    const w = this.pickWorld(px, py);
    if (!w) return null;
    return { x: Math.floor(w[0]), y: Math.floor(w[1]) };
  }

  /** 找出遮挡住该格的高结构 */
  occluders(state: SceneData, cx: number, cy: number, resolveVisual?: VisualResolver): Set<string> {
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
    for (const m of state.nodes) {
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
