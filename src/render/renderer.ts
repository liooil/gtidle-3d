import { cropWorkshopUV, workshopFaces, workshopLidHeight } from './workshop';
import { collectorRim, collectorSurface, rimWidth } from '../core/multiblock';
import { hologramColors, type Hologram } from '../core/hologram';
import { steamRotors } from '../core/industrial';
import { layerPitch, modelFor, visibleBlocks, type Inspection, type Blueprint, type Part } from '../core/multiblock';
import type { Cell } from '../core/routing';
import type { NodeStatus, SceneData, SceneNode } from '../core/types';
import type { GtIdleVisualSpec } from '../gtidle/catalog';
import { Atlas, textureFrame } from './atlas';
import { mat4Invert, mat4IsoView, mat4LookAt, mat4Multiply, mat4Ortho, rayAABB, rayPlaneZ, transformPoint, type Mat4 } from './math';

export const BASE_PPU = 64 / Math.SQRT2;
type RGB = [number, number, number];
const PORT_TINT: Partial<Record<Part, RGB>> = {
  i: [.32,.91,.67], o: [1,.60,.26], e: [1,.88,.26],
  f: [.3,.72,1], g: [.63,.51,.97], r: [.67,.73,.78],
  H: [.76,.90,.96], d: [.35,.43,.48], u: [1,.47,.16], k: [.85,.58,.32], q: [.82,.64,.23],
};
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
export type DimBiome = 'overworld' | 'nether' | 'garden' | 'end' | 'moon';
export type WeatherKind = 'clear' | 'rain' | 'thunder' | 'snow';

export function resolveDimBiome(dimId: string): DimBiome {
  if (dimId === 'nether') return 'nether';
  if (dimId === 'garden' || /^garden\d+$/.test(dimId)) return 'garden';
  if (dimId === 'end') return 'end';
  if (dimId === 'moon') return 'moon';
  return 'overworld';
}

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
  textureKey?: string;
  gauges?: number;
  multiblock?: boolean;
  inspection?: Inspection;
  liquid?: { level: number; color: RGB };
  smelteryColor?: number;
  emittingSteam?: boolean;
  residualHeat?: boolean;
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

export interface PortraitView {
  x: number; y: number; width: number; height: number;
  def: RenderVisual;
  running: boolean;
  surfaceColor?: number;
  shadow?: boolean;
  /** Album views share one camera scale and reserve space even when unlit. */
  pixelsPerUnit?: number;
  rise?: number;
}

// Flip Y for readPixels and reserve headroom for steam above the boiler.
export function portraitProjection({ w, d, h }: Pick<RenderVisual, 'w' | 'd' | 'h'>,
  width: number, height: number, rise: number, pixelsPerUnit?: number): Mat4 {
  const span = (w + d) * Math.SQRT1_2;
  const ppu = pixelsPerUnit ?? .92 * Math.min(width / span, height / (span / 2 + (h + rise) * Math.sqrt(.75)));
  const halfW = width / (2 * ppu), halfH = height / (2 * ppu);
  const offset = (h + rise) * Math.sqrt(.375);
  const view = mat4IsoView([w / 2 - offset, d / 2 - offset, 0]);
  return mat4Multiply(mat4Ortho(-halfW, halfW, halfH, -halfH, .1, 1000), view);
}

type Point3 = [number, number, number];

export function portraitFootprint({ w, d }: Pick<RenderVisual, 'w' | 'd'>,
  layer: 'contact' | 'outer'): [Point3, Point3, Point3, Point3] {
  // Expanding all four sides adds 4 * pad to the projected span (w + d).
  // Even a single block must fit the same 92% framing as its model.
  const outer = Math.min(.16, (w + d) * .02);
  const p = layer === 'contact' ? outer * .6 : outer;
  return [[-p, -p, 0], [w + p, -p, 0], [w + p, d + p, 0], [-p, d + p, 0]];
}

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
  /** 无限平面地面缓冲（花园维度的无尽超平坦草地，随镜头平移/缩放零开销无限铺满） */
  private infiniteGround: GLBuf | null = null;
  private infiniteGroundKey = '';
  private shadows: GLBuf | null = null;
  private shadowSig = '';
  private shadowQuads = 0;
  private zoneFill: GLBuf | null = null;
  private zoneBorder: GLBuf | null = null;
  private fencesBuf: GLBuf | null = null;
  private fenceSig = '';
  private fenceQuads = 0;
  /** 固定 16×16 平台的玻璃顶棚（真实平台相对地面 z=5） */
  private roofBuf: GLBuf | null = null;
  private glowstoneBuf: GLBuf | null = null;
  showGlassRoof = false;
  private structures: GLBuf | null = null;
  private effects: { kind: 'steam' | 'rotor' | 'fire' | 'bubbles'; x: number; y: number; z: number; side: boolean; level: number }[] = [];
  private effectBuf: GLBuf | null = null;
  private effectTick = -1;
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
  private hologramBuf: GLBuf | null = null;
  assembly: { id: string; layers: number } | null = null;
  private weatherBuf: GLBuf | null = null;
  private weatherSplashBuf: GLBuf | null = null;

  mezzanine = false;
  /** 架空管段（z >= 1）常规视图下是否半透明显示（默认开启） */
  overheadTranslucent = true;
  overlay: OverlayMode = 'normal';
  theme: RenderTheme = 'classic';
  dimBiome: DimBiome = 'overworld';
  weather: WeatherKind = 'clear';
  /** 降雨/降雪风偏角（度，与原版 Game.environment().rainAngle 对齐） */
  rainAngle = 0;
  highlightedWire: string | null = null;
  selectedId: string | null = null;
  /** 多选/编组选中高亮集合（含所有成员时整组高亮并连带高亮关联管线） */
  selectedIds: Set<string> = new Set();
  /** 3D 地板工业分区框（GTIdle boardGroups 地坪标线） */
  zones: FloorZone[] = [];
  /** 主世界已申领区块归属映射（chunkKey -> ownerId），用于沿每片领地外沿绘制 3D 橡木栅栏与火把（仅主世界显示） */
  chunkOwners: Record<string, string> | null = null;
  /** 当前维度已安装世界锚的区块列表（用于在 3D 区块中心绘制紫金世界锚方尖碑与能量光柱） */
  worldAnchors: { cx: number; cy: number; enabled: boolean }[] = [];
  /** 3D 搜索匹配高亮集合（非 null 时：命中建筑亮金高亮，未命中柔和压暗） */
  searchMatchIds: Set<string> | null = null;
  /** 拖拽/移动单台或整组机器时的实时 3D 预览状态（含机器虚影与简化连线预览） */
  movePreview: { id: string; x: number; y: number; ok: boolean; nodes?: { id: string; x: number; y: number }[] } | null = null;
  private portraitTime?: number;
  private readonly animatedTiles = new Set<string>();
  private readonly uploadedFrames = new Map<string, number>();
  private readonly framePixels = new Map<string, ImageData>();
  flowPhase = 0;
  zoom = 0.5;
  center: [number, number] = [8, 8];
  private dpr = 1;
  private sizeDirty = true;
  vp: Mat4 = mat4Multiply(mat4Ortho(-1, 1, -1, 1, 0.1, 1000), mat4LookAt([0, 0, 10], [0, 0, 0], [0, 1, 0]));
  private invVP: Mat4 = mat4Invert(this.vp);
  quadCount = 0;

  constructor(private canvas: HTMLCanvasElement, atlas: Atlas) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: true, premultipliedAlpha: false, preserveDrawingBuffer: true });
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
    this.chunkTex = this.bakeChunkTexture('classic', 'overworld');

    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    // 透明清屏，让下方 .gt3d-stage 的维度专属大气背景图自然透出
    gl.clearColor(0, 0, 0, 0);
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
    this.refreshChunkTexture();
  }

  /** 切换 3D 维度生态（主世界草地 / 下界地狱岩 / 花园翠绿草坪 / 末地石 / 月球灰岩） */
  setDimension(dimId: string): void {
    const next = resolveDimBiome(dimId);
    if (this.dimBiome === next) return;
    this.dimBiome = next;
    this.refreshChunkTexture();
  }

  /** 同步原版天气（晴天 / 雨天 / 雷暴 / 下雪）与风偏角 */
  setWeather(weather: WeatherKind, rainAngle = 0): void {
    this.weather = weather;
    this.rainAngle = Number.isFinite(rainAngle) ? rainAngle : 0;
    if (weather === 'clear') {
      if (this.weatherBuf) this.weatherBuf.count = 0;
      if (this.weatherSplashBuf) this.weatherSplashBuf.count = 0;
    }
  }

  private refreshChunkTexture(): void {
    const gl = this.gl;
    gl.clearColor(0, 0, 0, 0);
    const oldTex = this.chunkTex;
    this.chunkTex = this.bakeChunkTexture(this.theme, this.dimBiome);
    if (oldTex) gl.deleteTexture(oldTex);
    this.groundSig = '';
    this.shadowSig = '';
  }

  private bakeChunkTexture(theme: RenderTheme, biome: DimBiome): WebGLTexture {
    const gl = this.gl;
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;

    if (theme === 'ae') {
      // AE2 灰紫终端斜边网格板 + ME 青色区块界线（轻微混入维度色调）
      const tint = biome === 'nether' ? [1.08, 0.92, 0.92] : biome === 'garden' ? [0.92, 1.06, 0.95] : [1, 1, 1];
      for (let gx = 0; gx < 16; gx++) {
        for (let gy = 0; gy < 16; gy++) {
          const ox = gx * 16, oy = gy * 16;
          const n = (((gx * 73856093) ^ (gy * 19349663)) & 15) - 7;
          const isBorder = gx === 0 || gy === 0;
          const baseR = Math.min(255, Math.round(((isBorder ? 174 : 158) + n) * tint[0]));
          const baseG = Math.min(255, Math.round(((isBorder ? 190 : 162) + n) * tint[1]));
          const baseB = Math.min(255, Math.round(((isBorder ? 204 : 182) + n) * tint[2]));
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
    } else if (theme === 'endfield') {
      // 终末地（Endfield）高对比浅白工程网格底板 + 细工业点阵 + 炭黑区块界线
      for (let gx = 0; gx < 16; gx++) {
        for (let gy = 0; gy < 16; gy++) {
          const ox = gx * 16, oy = gy * 16;
          const n = (((gx * 73856093) ^ (gy * 19349663)) & 7) - 3;
          const isBorder = gx === 0 || gy === 0;
          const v = (isBorder ? 232 : 241) + n;
          const tr = biome === 'nether' ? 6 : biome === 'garden' ? -5 : 0;
          const tg = biome === 'garden' ? 4 : biome === 'nether' ? -6 : 0;
          const tb = biome === 'nether' ? -8 : biome === 'garden' ? -4 : -2;
          ctx.fillStyle = `rgb(${Math.min(255, v + tr)},${Math.min(255, v + tg)},${Math.min(255, v + tb)})`;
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
    } else {
      // 经典模式：按维度定制 MC 风格像素生态地面纹理（16×16 区块预烘焙）
      const dstImg = ctx.createImageData(256, 256);
      const dst = dstImg.data;
      const hash2 = (x: number, y: number, seed = 0) => {
        let h = Math.imul(x + 374761393, 668265263) ^ Math.imul(y + 1274126177, 2246822519) ^ Math.imul(seed + 1, 3266489917);
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
      };

      for (let gx = 0; gx < 16; gx++) {
        for (let gy = 0; gy < 16; gy++) {
          const isChunkEdge = gx === 0 || gy === 0;
          const tileRand = hash2(gx, gy, 11);
          for (let py = 0; py < 16; py++) {
            for (let px = 0; px < 16; px++) {
              const wx = gx * 16 + px;
              const wy = gy * 16 + py;
              const pRand = hash2(wx, wy, 3);
              const pRand2 = hash2(wx >> 1, wy >> 1, 7);
              const isCellGrid = px === 0 || py === 0;
              let r = 46, g = 58, b = 48;

              if (biome === 'overworld') {
                // 主世界：自然苔藓草地 + 淡泥土/鹅卵石斑点 + 低对比工程格线
                const grassShade = 0.86 + tileRand * 0.14 + (pRand - 0.5) * 0.16;
                r = 66 * grassShade;
                g = 104 * grassShade;
                b = 58 * grassShade;
                if (pRand2 > 0.84) {
                  r += 10; g += 18; b += 6;
                } else if (pRand < 0.08) {
                  r = 82 * grassShade; g = 74 * grassShade; b = 60 * grassShade;
                }
                if (isCellGrid) { r *= 0.88; g *= 0.90; b *= 0.88; }
                if (isChunkEdge) { r = r * 1.18 + 12; g = g * 1.22 + 16; b = b * 1.14 + 8; }
              } else if (biome === 'nether') {
                // 下界：暗红地狱岩 + 深玄武岩裂纹 + 炽热岩浆脉络微光
                const nShade = 0.82 + tileRand * 0.18 + (pRand - 0.5) * 0.24;
                r = 96 * nShade;
                g = 40 * nShade;
                b = 38 * nShade;
                if (pRand2 > 0.86 && pRand > 0.65) {
                  r = 185; g = 86; b = 32;
                } else if (pRand < 0.14) {
                  r = 56 * nShade; g = 26 * nShade; b = 28 * nShade;
                }
                if (isCellGrid) { r *= 0.84; g *= 0.82; b *= 0.82; }
                if (isChunkEdge) { r = r * 1.3 + 26; g = g * 1.18 + 10; b = b * 1.05 + 6; }
              } else if (biome === 'garden') {
                // 花园：永久正午明媚翡翠草坪 + 棋盘式修剪草纹 + 零星野花点缀
                const checker = ((gx + gy) & 1) ? 1.04 : 0.96;
                const gShade = (0.90 + tileRand * 0.12 + (pRand - 0.5) * 0.14) * checker;
                r = 88 * gShade;
                g = 148 * gShade;
                b = 76 * gShade;
                if (pRand2 > 0.86) { r += 14; g += 22; b += 10; }
                if (px > 3 && px < 13 && py > 3 && py < 13 && hash2(wx, wy, 99) > 0.9965) {
                  const fc = hash2(gx, gy, 53);
                  if (fc < 0.35) { r = 246; g = 222; b = 96; }
                  else if (fc < 0.7) { r = 244; g = 166; b = 192; }
                  else { r = 245; g = 250; b = 255; }
                }
                if (isCellGrid) { r *= 0.91; g *= 0.93; b *= 0.91; }
                if (isChunkEdge) { r = r * 1.16 + 14; g = g * 1.18 + 18; b = b * 1.12 + 10; }
              } else if (biome === 'end') {
                // 末地：淡米黄末地石多孔纹理 + 淡紫虚空区块线
                const eShade = 0.88 + tileRand * 0.12 + (pRand - 0.5) * 0.18;
                r = 186 * eShade;
                g = 182 * eShade;
                b = 132 * eShade;
                if (pRand < 0.12) { r *= 0.78; g *= 0.77; b *= 0.74; }
                if (isCellGrid) { r *= 0.91; g *= 0.90; b *= 0.89; }
                if (isChunkEdge) { r = r * 0.95 + 16; g = g * 0.88 + 8; b = b * 1.12 + 24; }
              } else {
                // 月球：银灰月壤 + 环形山微坑纹理
                const mShade = 0.85 + tileRand * 0.16 + (pRand - 0.5) * 0.2;
                r = 112 * mShade;
                g = 116 * mShade;
                b = 126 * mShade;
                if (pRand2 < 0.16) { r *= 0.78; g *= 0.79; b *= 0.82; }
                if (isCellGrid) { r *= 0.88; g *= 0.89; b *= 0.90; }
                if (isChunkEdge) { r = r * 1.2 + 12; g = g * 1.22 + 14; b = b * 1.28 + 18; }
              }

              const di = (wy * 256 + wx) * 4;
              dst[di] = Math.max(0, Math.min(255, Math.round(r)));
              dst[di + 1] = Math.max(0, Math.min(255, Math.round(g)));
              dst[di + 2] = Math.max(0, Math.min(255, Math.round(b)));
              dst[di + 3] = 255;
            }
          }
        }
      }
      ctx.putImageData(dstImg, 0, 0);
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
    this.uploadedFrames.clear();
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
    if (this.dimBiome === 'garden') {
      this.syncInfiniteGardenGround(halfW, halfH);
    }
  }

  /** 为无边界花园维度动态生成覆盖整屏视野的无缝平铺草坪（REPEAT 纹理采样，任意拖动/缩放永无尽头） */
  private syncInfiniteGardenGround(halfW: number, halfH: number): void {
    const reachChunks = Math.ceil((Math.max(halfW, halfH) * 2.6) / 16) + 4;
    const cCx = Math.floor(this.center[0] / 16);
    const cCy = Math.floor(this.center[1] / 16);
    const step = Math.max(1, Math.floor(reachChunks / 4));
    const snapX = Math.floor(cCx / step) * step;
    const snapY = Math.floor(cCy / step) * step;
    const pad = reachChunks + step;
    const minC_X = snapX - pad;
    const maxC_X = snapX + pad + 1;
    const minC_Y = snapY - pad;
    const maxC_Y = snapY + pad + 1;
    const key = `${minC_X},${minC_Y},${maxC_X},${maxC_Y}`;
    if (key === this.infiniteGroundKey && this.infiniteGround) return;
    this.infiniteGroundKey = key;

    const x0 = minC_X * 16;
    const x1 = maxC_X * 16;
    const y0 = minC_Y * 16;
    const y1 = maxC_Y * 16;
    const spanCX = maxC_X - minC_X;
    const spanCY = maxC_Y - minC_Y;
    const gb = new MeshBuilder();
    gb.quad(
      [x0, y0, 0], [x1, y0, 0], [x1, y1, 0], [x0, y1, 0],
      [0, spanCY, spanCX, 0],
      [1, 1, 1],
      1.0,
    );
    this.infiniteGround = this.upload(this.infiniteGround, gb.data, gb.count);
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
    if (this.dimBiome === 'garden') {
      const w = this.canvas.width || 1, h = this.canvas.height || 1;
      const ppu = BASE_PPU * this.zoom * this.dpr;
      this.syncInfiniteGardenGround(w / 2 / ppu, h / 2 / ppu);
      this.groundQuads = 1;
    } else {
      const gSig = this.theme + '|' + this.dimBiome + '|' + s.chunks.join('|');
      if (gSig !== this.groundSig || !this.ground) {
        this.groundSig = gSig;
        const gb = new MeshBuilder();
        const claimed = new Set(s.chunks);
        const SKIRT = 1.6;
        // 按维度调整浮岛侧壁裙边色（主世界泥土岩层 / 下界深红地狱岩 / 花园暖棕土层 / 末地暗石 / 月岩）
        const skirtEast: [number, number, number] = this.theme !== 'classic'
          ? [0.62, 0.66, 0.74]
          : this.dimBiome === 'overworld' ? [0.64, 0.50, 0.36]
          : this.dimBiome === 'nether' ? [0.56, 0.24, 0.22]
          : this.dimBiome === 'end' ? [0.68, 0.65, 0.48]
          : [0.56, 0.58, 0.64];
        const skirtSouth: [number, number, number] = [skirtEast[0] * 0.72, skirtEast[1] * 0.72, skirtEast[2] * 0.74];
        for (const key of s.chunks) {
          const [cx, cy] = key.split(',').map(Number);
          const x0 = cx * 16, y0 = cy * 16, x1 = x0 + 16, y1 = y0 + 16;
          // 1 区块 = 1 quad，直接映射 0..1 到预烘焙的 256×256 区块贴图
          gb.quad([x0, y0, 0], [x1, y0, 0], [x1, y1, 0], [x0, y1, 0], [0, 1, 1, 0], [1, 1, 1], 1.0);
          // 暴露侧壁裙边：采样贴图内非边界行（0.0625..0.1625），水平铺满 16 格不拉伸
          if (!claimed.has(`${cx + 1},${cy}`)) {
            gb.quad([x1, y0, 0], [x1, y1, 0], [x1, y1, -SKIRT], [x1, y0, -SKIRT], [0, 0.0625, 1, 0.1625], skirtEast, 1.0);
          }
          if (!claimed.has(`${cx},${cy + 1}`)) {
            gb.quad([x0, y1, 0], [x1, y1, 0], [x1, y1, -SKIRT], [x0, y1, -SKIRT], [0, 0.0625, 1, 0.1625], skirtSouth, 1.0);
          }
        }
        this.ground = this.upload(this.ground, gb.data, gb.count);
        this.groundQuads = gb.count / 6;
      }
    }
    this.quadCount += this.groundQuads;

    // ── 主世界 3D 木栅栏与照明火把（仅在主世界对已申领领地外边界绘制，MC 风格立柱 + 双横栏 + 亮焰火把）──
    const ownerEntries = this.dimBiome === 'overworld'
      ? (this.chunkOwners && Object.keys(this.chunkOwners).length > 0
          ? Object.entries(this.chunkOwners).sort((a, b) => a[0].localeCompare(b[0]))
          : s.chunks.map(k => [k, 'self'] as [string, string]))
      : [];
    const aSig = this.worldAnchors.map(a => `${a.cx},${a.cy}:${a.enabled ? 1 : 0}`).sort().join(';');
    const fSig = this.dimBiome + '|' + ownerEntries.map(([k, o]) => `${k}=${o}`).join(';') + '|A:' + aSig;
    if (fSig !== this.fenceSig || !this.fencesBuf) {
      this.fenceSig = fSig;
      const fb = new MeshBuilder();
      const whiteUV = this.atlas.uvOf('__white');
      const ownerMap = new Map(ownerEntries);
      const woodPost: [number, number, number] = [0.58, 0.41, 0.23];
      const woodRail: [number, number, number] = [0.68, 0.50, 0.29];
      const torchStick: [number, number, number] = [0.46, 0.30, 0.16];
      const flameOuter: [number, number, number] = [1.0, 0.58, 0.14];
      const flameCore: [number, number, number] = [1.0, 0.94, 0.54];

      const addPost = (px: number, py: number, withTorch: boolean) => {
        const pw = 0.13;
        fb.prism(px - pw, py - pw, 0, px + pw, py + pw, 0.68, whiteUV, woodPost);
        if (withTorch) {
          // 火把只放在围栏上，避免方形光晕盖住草地。
          const sw = 0.055;
          fb.prism(px - sw, py - sw, 0.68, px + sw, py + sw, 0.98, whiteUV, torchStick);
          fb.prism(px - 0.085, py - 0.085, 0.98, px + 0.085, py + 0.085, 1.15, whiteUV, flameOuter);
          fb.prism(px - 0.05, py - 0.05, 1.12, px + 0.05, py + 0.05, 1.24, whiteUV, flameCore);
        }
      };

      for (const [key, owner] of ownerMap) {
        const [cx, cy] = key.split(',').map(Number);
        const x0 = cx * 16, y0 = cy * 16, x1 = x0 + 16, y1 = y0 + 16;
        const inset = 0.22;

        // 北边界 (-Y)
        if (ownerMap.get(`${cx},${cy - 1}`) !== owner) {
          const y = y0 + inset;
          fb.prism(x0 + inset, y - 0.05, 0.22, x1 - inset, y + 0.05, 0.34, whiteUV, woodRail);
          fb.prism(x0 + inset, y - 0.05, 0.46, x1 - inset, y + 0.05, 0.58, whiteUV, woodRail);
          for (let i = 0; i <= 16; i += 2) {
            const px = Math.min(x1 - inset, Math.max(x0 + inset, x0 + i));
            addPost(px, y, i === 0 || i === 8 || i === 16);
          }
        }
        // 南边界 (+Y)
        if (ownerMap.get(`${cx},${cy + 1}`) !== owner) {
          const y = y1 - inset;
          fb.prism(x0 + inset, y - 0.05, 0.22, x1 - inset, y + 0.05, 0.34, whiteUV, woodRail);
          fb.prism(x0 + inset, y - 0.05, 0.46, x1 - inset, y + 0.05, 0.58, whiteUV, woodRail);
          for (let i = 0; i <= 16; i += 2) {
            const px = Math.min(x1 - inset, Math.max(x0 + inset, x0 + i));
            addPost(px, y, i === 0 || i === 8 || i === 16);
          }
        }
        // 西边界 (-X)
        if (ownerMap.get(`${cx - 1},${cy}`) !== owner) {
          const x = x0 + inset;
          fb.prism(x - 0.05, y0 + inset, 0.22, x + 0.05, y1 - inset, 0.34, whiteUV, woodRail);
          fb.prism(x - 0.05, y0 + inset, 0.46, x + 0.05, y1 - inset, 0.58, whiteUV, woodRail);
          for (let i = 2; i <= 14; i += 2) {
            addPost(x, y0 + i, i === 8);
          }
        }
        // 东边界 (+X)
        if (ownerMap.get(`${cx + 1},${cy}`) !== owner) {
          const x = x1 - inset;
          fb.prism(x - 0.05, y0 + inset, 0.22, x + 0.05, y1 - inset, 0.34, whiteUV, woodRail);
          fb.prism(x - 0.05, y0 + inset, 0.46, x + 0.05, y1 - inset, 0.58, whiteUV, woodRail);
          for (let i = 2; i <= 14; i += 2) {
            addPost(x, y0 + i, i === 8);
          }
        }
      }

      // 与 PlatformPlan 一致：每个 16×16 顶棚在 3、6、9、12 交点嵌入萤石。
      const rb = new MeshBuilder();
      const lamps = new MeshBuilder();
      for (const [key] of ownerMap) {
        const [cx, cy] = key.split(',').map(Number);
        const rx0 = cx * 16, ry0 = cy * 16, rx1 = rx0 + 16, ry1 = ry0 + 16;
        rb.quad([rx0, ry0, 5], [rx1, ry0, 5], [rx1, ry1, 5], [rx0, ry1, 5], whiteUV, [0.62, 0.82, 1.0], 1.0);
        for (let x = rx0 + 3; x < rx1 - 1; x += 3) for (let y = ry0 + 3; y < ry1 - 1; y += 3) {
          lamps.prism(x, y, 4.84, x + 1, y + 1, 5, whiteUV, [0.85, 0.52, 0.18]);
          // 用暖色像素表现发光面，不依赖额外图集。
          for (const [dx, dy] of [[0.10, 0.10], [0.55, 0.09], [0.09, 0.54], [0.53, 0.52]]) {
            const u = x + dx, v = y + dy;
            lamps.quad([u, v, 5], [u + 0.36, v, 5], [u + 0.36, v + 0.36, 5], [u, v + 0.36, 5], whiteUV, [1, 0.94, 0.58], 1);
          }
        }
      }
      this.roofBuf = this.upload(this.roofBuf, rb.data, rb.count);
      this.glowstoneBuf = this.upload(this.glowstoneBuf, lamps.data, lamps.count);

      // ── 3D 世界锚（Railcraft 风格：黑曜石底座 + 鎏金框 + 紫晶核心 + 启用时垂直能量光柱）──
      const anchorObsidian: [number, number, number] = [0.18, 0.14, 0.24];
      const anchorGold: [number, number, number] = [0.95, 0.78, 0.24];
      const anchorCoreOn: [number, number, number] = [0.74, 0.38, 1.0];
      const anchorCoreOff: [number, number, number] = [0.36, 0.34, 0.42];
      const anchorBeam: [number, number, number] = [0.68, 0.36, 1.0];
      for (const a of this.worldAnchors) {
        // 放在区块东北角内侧 (cx*16 + 1.2, cy*16 + 1.2)，既醒目又几乎不挡中心产线
        const ax = a.cx * 16 + 1.2;
        const ay = a.cy * 16 + 1.2;
        fb.prism(ax - 0.42, ay - 0.42, 0, ax + 0.42, ay + 0.42, 0.26, whiteUV, anchorObsidian);
        fb.prism(ax - 0.32, ay - 0.32, 0.26, ax + 0.32, ay + 0.32, 0.88, whiteUV, anchorGold);
        fb.prism(ax - 0.20, ay - 0.20, 0.36, ax + 0.20, ay + 0.20, 1.18, whiteUV, a.enabled ? anchorCoreOn : anchorCoreOff);
        if (a.enabled) {
          // 激活态：向天空射出细长紫晶能量光柱 + 地面微弱紫色光环
          fb.prism(ax - 0.08, ay - 0.08, 1.18, ax + 0.08, ay + 0.08, 4.6, whiteUV, anchorBeam);
          fb.quad(
            [ax - 0.85, ay - 0.85, 0.02], [ax + 0.85, ay - 0.85, 0.02],
            [ax + 0.85, ay + 0.85, 0.02], [ax - 0.85, ay + 0.85, 0.02],
            whiteUV, anchorCoreOn, 0.42,
          );
        }
      }
      this.fencesBuf = this.upload(this.fencesBuf, fb.data, fb.count);
      this.fenceQuads = fb.count / 6;
    }
    this.quadCount += this.fenceQuads;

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
    this.effects.length = 0;
    this.animatedTiles.clear();
    this.effectTick = -1;
    const db = new MeshBuilder(); // 抽屉正面物品与数量贴花层
    for (const m of s.nodes) {
      const def = resolveVisual(m);
      if (!def) continue;
      const model = this.machineModel(def, m);
      const { tiles, isMulti, plan, rot } = model;
      if (ghostIds.has(m.id)) {
        const dark: RGB = [0.16, 0.2, 0.26];
        if (!this.drawWorkshop(ghostB, model.key, rot, m.x, m.y, dark)) {
          ghostB.box(m.x, m.y, def.w, def.d, def.h, tiles.top, tiles.side, tiles.front, this.atlas, dark, 0, rot);
        }
        continue;
      }
      // 如果当前机器正在拖拽移动（单机或整组），则在目标位置画 3D 半透明虚影，原位轻微压暗
      const mpPos = previewMap.get(m.id);
      if (mpPos && this.movePreview) {
        const pTint: [number, number, number] = this.movePreview.ok ? [0.72, 1.18, 0.92] : [1.25, 0.45, 0.45];
        if (plan) {
          this.drawBlueprint(ghostB, plan, def, m, mpPos.x, mpPos.y, pTint, undefined, true);
        } else if (isMulti && def.coilKey && def.h >= 4 && this.atlas.has(def.coilKey)) {
          ghostB.box(mpPos.x, mpPos.y, def.w, def.d, 1, tiles.top, tiles.side, tiles.front, this.atlas, pTint, 0, 0);
          ghostB.box(mpPos.x, mpPos.y, def.w, def.d, def.h - 2, def.coilKey, def.coilKey, def.coilKey, this.atlas, pTint, 1, 0);
          ghostB.box(mpPos.x, mpPos.y, def.w, def.d, 1, tiles.top, tiles.side, tiles.front, this.atlas, pTint, def.h - 1, 0);
        } else if (!this.drawWorkshop(ghostB, model.key, rot, mpPos.x, mpPos.y, pTint)) {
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
      this.drawMachine(sb, def, m, tint, model, mpPos ? 'moving' : 'scene');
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
      if (def.topMeter !== null && (!def.inspection || def.inspection.mode === 'full')) {
        const meter: TopMeter = def.topMeter ?? { ratio: 1, color: STATUS_COLOR[m.status] ?? [0.6, 0.6, 0.6] };
        const ratio = Math.max(0, Math.min(1, meter.ratio));
        const surface = workshopLidHeight(model.key) ?? def.h;
        const zBg = surface + 0.016;
        const zFg = surface + 0.022;
        const pad = def.w > 1 ? 0.22 : 0.11;
        const barDepth = plan?.openBasin ? .09 : def.d >= 3 ? 0.22 : 0.17;
        const marginFront = plan?.openBasin ? .04 : def.d >= 3 ? 0.14 : 0.09;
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


  // Factory meshes keep the base UV between topology rebuilds. Advance only the
  // active 16x16 GPU tiles; the CPU atlas and numbered portrait frames never change.
  private updateMaterials(seconds: number) {
    const { atlas, gl } = this;
    const origin = (key: string) => {
      const [u, v] = atlas.uvOf(key);
      return [Math.floor(u * atlas.size), Math.floor(v * atlas.size)] as const;
    };
    for (const key of this.animatedTiles) {
      const frame = textureFrame(atlas.animations[key], seconds);
      if (this.uploadedFrames.get(key) === frame) continue;
      const src = key + ':' + frame;
      let pixels = this.framePixels.get(src);
      if (!pixels) {
        pixels = atlas.ctx.getImageData(...origin(src), atlas.tileSize, atlas.tileSize);
        this.framePixels.set(src, pixels);
      }
      gl.bindTexture(gl.TEXTURE_2D, this.tex);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, ...origin(key), gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      this.uploadedFrames.set(key, frame);
    }
  }

  private material(key: string) {
    const strip = this.atlas.animations[key];
    if (!strip) return key;
    if (this.portraitTime !== undefined) return key + ':' + textureFrame(strip, this.portraitTime);
    this.animatedTiles.add(key);
    return key;
  }

  /** 独立 60fps 轻量流向箭头层：每帧只重建活跃/高亮管线的极少顶点，实现丝滑方向流动 */
  updateFlowPulses(nowSec: number): void {
    this.updateMaterials(nowSec);
    this.updateIndustry(nowSec);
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

  /** 独立 60fps 3D 天气粒子层（主世界下雨/雷暴斜向立体雨丝+地面水花，下雪轻飘雪花；随镜头平移与缩放自动铺满视野） */
  updateWeather(nowSec: number): void {
    if (this.dimBiome !== 'overworld' || this.weather === 'clear') {
      if (this.weatherBuf) this.weatherBuf.count = 0;
      if (this.weatherSplashBuf) this.weatherSplashBuf.count = 0;
      return;
    }
    const w = this.canvas.width || 1;
    const h = this.canvas.height || 1;
    const ppu = BASE_PPU * this.zoom * this.dpr;
    const halfW = w / 2 / ppu;
    const halfH = h / 2 / ppu;
    // 视口内覆盖面积（世界单位）
    const spanX = Math.min(72, Math.max(18, (halfW + halfH * 1.45) * 1.35));
    const spanY = spanX;
    const cx0 = this.center[0];
    const cy0 = this.center[1];
    // 以 1 格为步长锁定世界网格锚点，保证镜头平移时雨滴在世界空间中自然连续，不产生“贴玻璃”感
    const anchorX = Math.floor(cx0);
    const anchorY = Math.floor(cy0);
    const minX = anchorX - Math.ceil(spanX * 0.5);
    const minY = anchorY - Math.ceil(spanY * 0.5);
    const isThunder = this.weather === 'thunder';
    const isSnow = this.weather === 'snow';
    const whiteUV = this.atlas.uvOf('__white');
    const wb = new MeshBuilder();
    const sb = new MeshBuilder();

    // 屏幕右向单位向量 (rx, ry, 0) = (+SQRT1_2, -SQRT1_2, 0)
    const rx = Math.SQRT1_2;
    const ry = -Math.SQRT1_2;
    // 风向偏移：把原版 rainAngle 映射为屏幕右方向的水平倾斜
    const windAngleRad = (Math.max(-24, Math.min(24, this.rainAngle || (isThunder ? -14 : -8))) * Math.PI) / 180;
    const windSlope = Math.tan(windAngleRad);
    const zTop = isSnow ? 15 : 17;
    const count = isSnow ? 180 : isThunder ? 320 : 230;
    // 线宽按缩放做像素级补偿，保证无论拉远还是拉近都能清晰看到纤细雨丝
    const pxWorld = 1 / Math.max(12, BASE_PPU * this.zoom);

    // 确定性哈希，保证每个采样槽位粒子平滑连续
    const hash01 = (n: number): number => {
      const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
      return s - Math.floor(s);
    };

    if (isSnow) {
      const snowCol: [number, number, number] = [0.95, 0.98, 1.0];
      const halfS = Math.max(0.06, pxWorld * 2.1);
      const ux = -Math.SQRT1_2 * 0.5;
      const uy = -Math.SQRT1_2 * 0.5;
      const uz = Math.sqrt(0.75);
      for (let i = 0; i < count; i++) {
        const h1 = hash01(i * 3 + 1);
        const h2 = hash01(i * 3 + 2);
        const h3 = hash01(i * 3 + 3);
        const speed = 2.2 + h3 * 1.6;
        const prog = ((nowSec * speed) / zTop + h2) % 1;
        const z = (1 - prog) * zTop;
        const sway = Math.sin(nowSec * (1.4 + h3 * 1.2) + i) * 0.45;
        const drift = (zTop - z) * windSlope * 0.5 + sway;
        const bx = minX + h1 * spanX + rx * drift;
        const by = minY + hash01(i * 7 + 5) * spanY + ry * drift;
        const r = halfS * (0.75 + h3 * 0.55);
        const p0: [number, number, number] = [bx - rx * r - ux * r, by - ry * r - uy * r, z - uz * r];
        const p1: [number, number, number] = [bx + rx * r - ux * r, by + ry * r - uy * r, z - uz * r];
        const p2: [number, number, number] = [bx + rx * r + ux * r, by + ry * r + uy * r, z + uz * r];
        const p3: [number, number, number] = [bx - rx * r + ux * r, by - ry * r + uy * r, z + uz * r];
        wb.quad(p0, p1, p2, p3, whiteUV, snowCol, 0.92 + h3 * 0.08);
      }
    } else {
      const rainCol: [number, number, number] = isThunder ? [0.76, 0.90, 1.0] : [0.72, 0.88, 1.0];
      const splashCol: [number, number, number] = [0.80, 0.93, 1.0];
      const halfWDrop = Math.max(0.022, pxWorld * (isThunder ? 1.15 : 0.95));
      const dropLen = isThunder ? 1.55 : 1.22;
      for (let i = 0; i < count; i++) {
        const h1 = hash01(i * 5 + 1);
        const h2 = hash01(i * 5 + 2);
        const h3 = hash01(i * 5 + 3);
        const h4 = hash01(i * 5 + 4);
        const speed = (isThunder ? 24 : 18) + h3 * 7;
        const phase = (nowSec * speed) / zTop + h2;
        const prog = phase - Math.floor(phase);
        const zBot = (1 - prog) * zTop;
        const zHead = zBot + dropLen * (0.75 + h4 * 0.55);
        // 落点锚定在世界坐标，顶部沿风向反推，落地后在落点激起小水花
        const landX = minX + h1 * spanX;
        const landY = minY + h4 * spanY;
        const x0 = landX + rx * (zBot * windSlope);
        const y0 = landY + ry * (zBot * windSlope);
        const x1 = landX + rx * (zHead * windSlope);
        const y1 = landY + ry * (zHead * windSlope);
        const shade = 0.85 + h3 * 0.15;
        wb.quad(
          [x0 - rx * halfWDrop, y0 - ry * halfWDrop, zBot],
          [x0 + rx * halfWDrop, y0 + ry * halfWDrop, zBot],
          [x1 + rx * halfWDrop, y1 + ry * halfWDrop, zHead],
          [x1 - rx * halfWDrop, y1 - ry * halfWDrop, zHead],
          whiteUV, rainCol, shade,
        );
        // 约 28% 的雨滴在落地瞬间（prog > 0.90）在 z=0.04 地面激起像素水花环
        if (i % 4 === 0 && prog > 0.88) {
          const spT = (prog - 0.88) / 0.12;
          const sr = 0.08 + spT * 0.24;
          const st = Math.max(0.025, pxWorld * 1.0);
          const sz = 0.045;
          // 菱形/方形细水花边框（4 条极细短边）
          sb.quad([landX - sr, landY - sr, sz], [landX + sr, landY - sr, sz], [landX + sr, landY - sr + st, sz], [landX - sr, landY - sr + st, sz], whiteUV, splashCol, 1 - spT * 0.5);
          sb.quad([landX - sr, landY + sr - st, sz], [landX + sr, landY + sr - st, sz], [landX + sr, landY + sr, sz], [landX - sr, landY + sr, sz], whiteUV, splashCol, 1 - spT * 0.5);
          sb.quad([landX - sr, landY - sr, sz], [landX - sr + st, landY - sr, sz], [landX - sr + st, landY + sr, sz], [landX - sr, landY + sr, sz], whiteUV, splashCol, 1 - spT * 0.5);
          sb.quad([landX + sr - st, landY - sr, sz], [landX + sr, landY - sr, sz], [landX + sr, landY + sr, sz], [landX + sr - st, landY + sr, sz], whiteUV, splashCol, 1 - spT * 0.5);
        }
      }
    }

    this.weatherBuf = this.upload(this.weatherBuf, wb.data, wb.count);
    this.weatherSplashBuf = this.upload(this.weatherSplashBuf, sb.data, sb.count);
  }

  // Only moving parts are streamed. Static walls and routing stay in the scene buffers.
  private updateIndustry(seconds: number): void {
    if (!this.effects.length) { if (this.effectBuf) this.effectBuf.count = 0; return; }
    const tick = Math.floor(seconds * 24);
    if (this.effectTick === tick) return;
    this.effectTick = tick;
    const b = new MeshBuilder();
    this.drawIndustry(b, seconds);
    this.effectBuf = this.upload(this.effectBuf, b.data, b.count);
  }

  private drawIndustry(b: MeshBuilder, seconds: number): void {
    const white = this.atlas.uvOf('__white');
    for (const { kind, x, y, z, side, level } of this.effects) {
      const t = seconds + x * .37 + y * .21;
      const point = (u: number, v: number): [number,number,number] => side
        ? [x+1.043, y+u, z+v] : [x+u, y+1.043, z+v];
      if (kind === 'rotor') {
        this.rotor(b, x, y, z, side, t * 3.2);
      } else if (kind === 'fire') {
        for (let i = 0; i < 5; i++) {
          const u = .27 + i * .115, h = .41 + .11*Math.sin(t*12+i*2) + (2-Math.abs(i-2))*.08;
          b.quad(point(u-.058,.23),point(u+.058,.23),point(u+.04,h),point(u-.04,h),white,i%2 ? [1,.74,.14] : [1,.32,.045],1);
        }
      } else if (kind === 'steam') {
        for (let i = 0; i < 4; i++) {
          const a = ((t*.83 + i*.25) % 1 + 1) % 1, radius = .055 + .05*Math.sin(a*Math.PI);
          const u = x+.5+.21*a+.08*Math.sin(t*3+i), v = y+.5+.09*Math.cos(t*3+i);
          const h = z+1.15+a*.94;
          b.prism(u-radius,v-radius,h,u+radius,v+radius,h+.11,white,[.73,.84,.95]);
        }
      } else {
        for (let i=0; i<3; i++) {
          const u = .3+i*.19+.025*Math.sin(t*6+i), v = .19 + (((t*.6+i/3)%1+1)%1)*level*.6;
          b.quad(point(u,v),point(u+.045,v),point(u+.045,v+.045),point(u,v+.045),white,[.85,.98,1],1);
        }
      }
    }
  }

  /** 用独立的颜色、深度缓冲绘制透明图鉴，不切换游戏相机或重建场景。 */
  drawPortrait(canvas: HTMLCanvasElement, def: RenderVisual): void {
    this.drawPortraits(canvas, [{ x: 0, y: 0, width: canvas.width, height: canvas.height, def, running: true }]);
  }

  /** One FBO and one readback for the whole batch. Without a clock, preserve the static preview API. */
  drawPortraits(canvas: HTMLCanvasElement, views: PortraitView[], seconds?: number): void {
    const { width, height } = canvas;
    const ctx = canvas.getContext('2d');
    const gl = this.gl;
    if (!ctx || !width || !height || gl.isContextLost()) return;

    const mesh = new MeshBuilder();
    const ranges: { shadowStart: number; first: number; count: number; vp: Mat4 }[] = [];
    const sceneEffects = this.effects;
    try {
      this.effects = [];
      this.portraitTime = seconds ?? 0;
      for (const { def, running, surfaceColor, width, height, shadow, pixelsPerUnit, rise: reserved } of views) {
        const shadowStart = mesh.count;
        if (shadow) {
          const white = this.atlas.uvOf('__white');
          mesh.quad(...portraitFootprint(def, 'outer'), white, [.03, .06, .09], 1);
          mesh.quad(...portraitFootprint(def, 'contact'), white, [.03, .06, .09], 1);
        }
        const first = mesh.count;
        const m: SceneNode = { id: '', type: def.tileKey, x: 0, y: 0, rot: 0,
          status: running ? 'running' : 'idle', progress: 0 };
        this.effects.length = 0;
        this.drawMachine(mesh, def, m, [1, 1, 1], this.machineModel(def, m), seconds === undefined ? 'portrait' : 'scene');
        if (running && seconds !== undefined) this.drawPortraitProcess(mesh, def, surfaceColor);
        if (seconds !== undefined && this.effects.length) this.drawIndustry(mesh, seconds);

        const rise = this.effects.some(e => e.kind === 'steam' && e.z >= def.h - 1) ? 1.2 : 0;
        const vp = portraitProjection(def, width, height, reserved ?? rise, pixelsPerUnit);
        ranges.push({ shadowStart, first, count: mesh.count - first, vp });
      }
    } finally {
      this.effects = sceneEffects;
      this.portraitTime = undefined;
    }
    const image = ctx.createImageData(width, height);

    const viewport: Int32Array = gl.getParameter(gl.VIEWPORT);
    const drawFB = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING);
    const readFB = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
    const rb = gl.getParameter(gl.RENDERBUFFER_BINDING);
    const vao = gl.getParameter(gl.VERTEX_ARRAY_BINDING);
    const vbo = gl.getParameter(gl.ARRAY_BUFFER_BINDING);
    const texture = gl.getParameter(gl.TEXTURE_BINDING_2D);
    const fb = gl.createFramebuffer();
    const color = gl.createRenderbuffer(), depth = gl.createRenderbuffer();
    let buf: GLBuf | null = null;
    try {
      if (!fb || !color || !depth) return;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.bindRenderbuffer(gl.RENDERBUFFER, color);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, width, height);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color);
      gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, width, height);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) return;

      // 渲染器只使用一个程序和纹理单元 0；直接输出非预乘 RGBA，避免透明贴图被二次混合。
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.disable(gl.BLEND);
      gl.bindTexture(gl.TEXTURE_2D, this.tex);
      gl.uniform1f(this.uAlpha, 1);
      buf = this.upload(null, mesh.data, mesh.count);
      views.forEach(({ x, y, width, height }, i) => {
        const { vp, shadowStart, first, count } = ranges[i];
        gl.viewport(x, y, width, height);
        gl.uniformMatrix4fv(this.uVP, false, vp);
        if (shadowStart < first) {
          // Straight RGBA: the tighter quad replaces the outer one. Leave depth
          // untouched so neither shadow can paint over the machine's own base.
          gl.depthMask(false);
          gl.uniform1f(this.uAlpha, .23);
          gl.drawArrays(gl.TRIANGLES, shadowStart, 6);
          gl.uniform1f(this.uAlpha, .51);
          gl.drawArrays(gl.TRIANGLES, shadowStart + 6, 6);
          gl.uniform1f(this.uAlpha, 1);
          gl.depthMask(true);
        }
        gl.drawArrays(gl.TRIANGLES, first, count);
      });
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(image.data.buffer));
    } finally {
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, drawFB);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, readFB);
      gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.enable(gl.BLEND);
      gl.uniformMatrix4fv(this.uVP, false, this.vp);
      gl.viewport(viewport[0], viewport[1], viewport[2], viewport[3]);
      if (buf) {
        gl.deleteVertexArray(buf.vao);
        gl.deleteBuffer(buf.vbo);
      }
      gl.deleteFramebuffer(fb);
      gl.deleteRenderbuffer(color);
      gl.deleteRenderbuffer(depth);
    }
    ctx.putImageData(image, 0, 0);
  }

  private static drawMelt(mesh: MeshBuilder, atlas: Atlas, def: RenderVisual, color: number,
    ox: number, oy: number, sheen = 1, pitch = 1) {
    const rgb: RGB = [(color >> 16) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255];
    const x = ox + def.w - 1, y = oy + def.d - 1, z = (def.h - 1) * pitch + 1 - .18;
    mesh.quad([ox + 1, oy + 1, z], [x, oy + 1, z], [x, y, z], [ox + 1, y, z], atlas.uvOf('__white'), rgb, sheen);
  }

  /** Process samples for the collection only. Never add these to the live factory. */
  private drawPortraitProcess(mesh: MeshBuilder, def: RenderVisual, surfaceColor: PortraitView['surfaceColor']) {
    const key = def.tileKey;
    if (key === 'shape:smeltery' && surfaceColor !== undefined) {
      const t = this.portraitTime ?? 0;
      const sheen = 1 + .08 * Math.sin(2 * t) + .035 * Math.sin(4.7 * t);
      Renderer.drawMelt(mesh, this.atlas, def, surfaceColor, 0, 0, sheen);
    } else if (key === 'shape:steamFuser' || key === 'shape:steamOven' || key === 'gt_printer_lv') {
      // Rear-facing steam hatches aren't visible in the fixed isometric view.
      // Show their exhaust above the roof, as for GT's TOP_SMOKE printer.
      this.effects.push({ kind: 'steam', x: (def.w-1)/2, y: (def.d-1)/2, z: def.h - 1, side: false, level: 0 });
    } else if (key === 'gt_ebf') {
      this.effects.push({ kind: 'steam', x: 1, y: 1, z: def.h - 1, side: false, level: 0 });
    } else if (key === 'gt_electrolyzer_lv' || key === 'gt_chemical_bath_lv') {
      this.effects.push({ kind: 'bubbles', x: 0, y: 0, z: 0, side: false, level: .91 });
    } else if (key === 'stone_furnace' || key === 'brick_blast_furnace') {
      const brick = key === 'brick_blast_furnace';
      const x = def.w / 2, y = def.d + .02, z = brick ? 1.26 : .125;
      const r = brick ? .29 : .3125, top = z + (brick ? .48 : .31);
      mesh.quad([x-r,y,z], [x+r,y,z], [x+r,y,top], [x-r,y,top],
        this.atlas.uvOf(this.material('mc:fire_layer_0')), [1,1,1], 1);
    }
  }

  private machineModel(def: RenderVisual, m: SceneNode) {
    const active = m.status === 'running';
    const key = def.tileKey;
    const tiles = this.tilesFor(key, active, def.tier);
    const isMulti = !!def.multiblock || key === 'portal' || key === 'gardenPortal';
    const plan = isMulti ? modelFor(def) : undefined;
    const rot = isMulti ? 0 : m.rot;
    return { key, active, tiles, isMulti, plan, rot };
  }

  private drawWorkshop(mesh: MeshBuilder, key: string, rot: number, x: number, y: number, tint: RGB) {
    const faces = workshopFaces(key, rot);
    if (!faces) return false;
    const world = ([u,v,z]: [number, number, number]): [number, number, number] => [x+u/16, y+v/16, z/16];
    for (const { vertices: [a,b,c,d], tile, crop, normal } of faces) {
      mesh.quad(world(a), world(b), world(c), world(d), cropWorkshopUV(this.atlas.uvOf(tile), crop),
        tint, normal === 'z' ? SHADE_TOP : normal === 'x' ? SHADE_X : SHADE_Y);
    }
    return true;
  }

  /** 只画机器本体；图鉴与实景共用贴图、箱子拼接和控制器，图鉴不加入装配裁切或动态效果。 */
  private drawMachine(sb: MeshBuilder, def: RenderVisual, m: SceneNode, tint: RGB,
    model: ReturnType<Renderer['machineModel']>, mode: 'scene' | 'moving' | 'portrait'): void {
    const { key, active, tiles, isMulti, plan, rot } = model;
    if (plan) {
      const preview = mode === 'portrait';
      this.drawBlueprint(sb, plan, def, m, m.x, m.y, tint, preview ? undefined : def.inspection, preview);
      // Contents belong to the physical furnace, independent of its work state.
      // Move ghosts and holograms bypass this path.
      if (!preview && key === 'shape:smeltery' && def.smelteryColor !== undefined &&
          this.assembly?.id !== m.id) {
        const view = def.inspection;
        if (view?.mode !== 'layer' || view.layer === def.h - 1) {
          Renderer.drawMelt(sb, this.atlas, def, def.smelteryColor, m.x, m.y, 1, view?.mode === 'explode' ? layerPitch : 1);
        }
      }
      return;
    }
    if (!isMulti && this.drawWorkshop(sb, key, rot, m.x, m.y, tint)) return;
    // EBF 等带中间线圈层的多方块：底层底座 + 中间两层线圈 + 顶层外壳
    if (isMulti && def.coilKey && def.h >= 4 && this.atlas.has(def.coilKey)) {
      sb.box(m.x, m.y, def.w, def.d, 1, tiles.top, tiles.side, tiles.front, this.atlas, tint, 0, 0);
      sb.box(m.x, m.y, def.w, def.d, def.h - 2, def.coilKey, def.coilKey, def.coilKey, this.atlas, tint, 1, 0);
      sb.box(m.x, m.y, def.w, def.d, 1, tiles.top, tiles.side, tiles.front, this.atlas, tint, def.h - 1, 0);
    } else {
      sb.box(m.x, m.y, def.w, def.d, def.h, tiles.top, tiles.side, tiles.front, this.atlas, tint, 0, rot);
    }
    if (!isMulti && steamRotors.has(key) && (rot === 0 || rot === 1)) {
      this.rotorWindow(sb, m.x, m.y, 0, rot === 1, active && mode === 'scene');
    }
    if (!isMulti) return;
    const activeCtrl = `mb:${key}:ctrl:active`;
    const ctrl = active && this.atlas.has(activeCtrl) ? this.material(activeCtrl) : `mb:${key}:ctrl`;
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

  private rotor(b: MeshBuilder, x: number, y: number, z: number, side: boolean, angle: number): void {
    const uv = this.atlas.uvOf('__white');
    const at = (a: number, radius: number): [number,number,number] => {
      const u = .5 + Math.cos(a)*radius, v = z+.5 + Math.sin(a)*radius;
      return side ? [x+1.046, y+u, v] : [x+u, y+1.046, v];
    };
    for (let i = 0; i < 6; i++) {
      const a = angle + i*Math.PI/3;
      b.quad(at(a,.07),at(a+.82,.07),at(a+.48,.385),at(a-.16,.345),uv,i%2 ? [.48,.65,.74] : [.87,.94,1],1);
    }
  }

  private rotorWindow(b: MeshBuilder, x: number, y: number, z: number, side: boolean, running: boolean): void {
    const white = this.atlas.uvOf('__white');
    const frame = (inset: number, depth: number, color: RGB) => {
      if (side) b.prism(x+1,y+inset,z+inset,x+1+depth,y+1-inset,z+1-inset,white,color);
      else b.prism(x+inset,y+1,z+inset,x+1-inset,y+1+depth,z+1-inset,white,color);
    };
    frame(.06,.028,[.12,.17,.21]);
    frame(.425,.065,[.94,.65,.24]);
    if (running) this.effects.push({kind:'rotor', x,y,z,side,level:0});
    else this.rotor(b,x,y,z,side,0);
  }

  private drawPortal(mesh: MeshBuilder, plan: Blueprint, garden: boolean, x: number, y: number, tint: RGB, view?: Inspection, active = false): void {
    const frame = this.atlas.uvOf(garden ? 'casing:mc_garden_portal:side' : 'casing:mc_obsidian:side');
    const surface = this.atlas.uvOf(garden ? 'field:gardenPortal' : active ? this.material('mc:portal') : 'field:portal');
    for (const b of visibleBlocks(plan, 0, view?.mode, view?.layer)) {
      if (b.part === 'F') mesh.prism(x+b.x,y,b.z,x+b.x+1,y+1,b.z+1,frame,tint);
    }
    const [u,v,u1,v1] = surface;
    const sheet = (z: number, height: number, lower: number) => {
      const left = x+1, right = x+plan.w-1, mid = y+.5;
      mesh.quad([left,mid,z],[right,mid,z],[right,mid,z+height],[left,mid,z+height],
        [u,v1-(v1-v)*(lower+height)/3,u1,v1-(v1-v)*lower/3],tint,1);
    };
    if (view?.mode === 'layer') {
      if (view.layer>0 && view.layer<4) sheet(view.layer,1,view.layer-1);
    } else if (view?.mode === 'explode') {
      for (let z=1;z<=3;z++) sheet(z*layerPitch,1,z-1);
    } else sheet(1,3,0);
  }

  private drawBlueprint(mesh: MeshBuilder, plan: Blueprint, def: RenderVisual, m: SceneNode,
    ox: number, oy: number, tint: RGB, view?: Inspection, preview = false): void {
    const key = def.tileKey, active = m.status === 'running';
    if (key === 'portal' || key === 'gardenPortal') {
      this.drawPortal(mesh, plan, key === 'gardenPortal', ox, oy, tint, view, active && this.portraitTime !== undefined);
      return;
    }
    const atlas = this.atlas, white = atlas.uvOf('__white');
    const boiler = key.startsWith('power_boiler_');
    const live = active && !preview;
    const casing = boiler && def.tier < 3 ? 'bronze' : key === 'power_reactor' ? 'plascrete' : 'solid_steel';
    const texture = key.startsWith('shape:') || key === 'schematic' ? def.textureKey ?? key : key;
    const body = atlas.uvOf(atlas.has(`mb:${texture}:body`) ? `mb:${texture}:body` : `casing:${casing}:side`);
    const control = boiler ? 'steam_boiler' : key === 'power_reactor' ? 'gt_chemical_reactor_mv' : 'steam_turbine';
    const face = `mb:${texture}:ctrl`;
    const ctrl = atlas.uvOf(atlas.has(face)
      ? (active && atlas.has(face + ':active') ? this.material(face + ':active') : face)
      : this.tilesFor(control, active && !def.residualHeat).front);
    const coil = atlas.uvOf(def.coilKey ?? 'mb:gt_ebf:coil');
    const heat: RGB = active ? [tint[0] * 1.65, tint[1] * 0.83, tint[2] * 0.50] : tint;
    const facingX = m.rot === 1;
    for (const p of visibleBlocks(plan, m.rot, view?.mode, view?.layer)) {
      if (!preview && this.assembly?.id === m.id && p.z >= this.assembly.layers) continue;
      const x = ox + p.x, y = oy + p.y, z = p.z, top = z + 1;
      if (plan.openBasin && p.z > 0) {
        for (const [a,b,c,d] of collectorRim(p.x,p.y)) {
          mesh.prism(x+a,y+b,z,x+c,y+d,top,body,tint);
        }
        const t = rimWidth;
        const left = x + (p.x ? 0 : t), right = x + (p.x ? 1-t : 1);
        const back = y + (p.y ? 0 : t), front = y + (p.y ? 1-t : 1);
        const level = def.liquid?.level ?? 0;
        const depth = z + collectorSurface(level);
        const water: RGB = level > 0 ? [.18*tint[0], .57*tint[1], .88*tint[2]] : [.19,.14,.10];
        const surface = active && level > 0 && this.portraitTime !== undefined
          ? atlas.uvOf(this.material('mc:water_still')) : white;
        mesh.quad([left,back,depth],[right,back,depth],[right,front,depth],[left,front,depth],surface,water,1);
        continue;
      }
      if (p.part === 'w' || p.part === 'j' || (p.part === 'q' && key.startsWith('rcTank_'))) {
        const mat = key.split('_')[1];
        const tile = `rc:${mat}:${p.part}`;
        const panel = atlas.uvOf(atlas.has(tile) ? tile : 'casing:solid_steel:side');
        if (p.part === 'j') {
          const ratio = def.liquid?.level ?? 0;
          const fill = Math.max(0, Math.min(1, ratio * plan.h - Math.round(z / (view?.mode === 'explode' ? layerPitch : 1))));
          mesh.prism(x+.03,y+.03,z+.02,x+.97,y+.97,z+.98,white,[.13,.21,.26]);
          if (fill > 0 && def.liquid) mesh.prism(x+.02,y+.02,z+.01,x+.98,y+.98,z+fill,white,def.liquid.color);
          for (const dz of [0,.90]) mesh.prism(x,y,z+dz,x+1,y+1,z+dz+.10,white,[.65,.74,.78]);
          for (const dx of [0,.9]) {
            mesh.prism(x+dx,y+.91,z,x+dx+.1,y+1,top,white,[.60,.72,.76]);
            mesh.prism(x+.91,y+dx,z,x+1,y+dx+.1,top,white,[.60,.72,.76]);
          }
        } else {
          if (p.top) mesh.quad([x,y,top],[x+1,y,top],[x+1,y+1,top],[x,y+1,top],panel,tint,SHADE_TOP);
          if (p.front) mesh.quad([x,y+1,z],[x+1,y+1,z],[x+1,y+1,top],[x,y+1,top],panel,tint,SHADE_Y);
          if (p.right) mesh.quad([x+1,y+1,z],[x+1,y,z],[x+1,y,top],[x+1,y+1,top],panel,tint,SHADE_X);
        }
        continue;
      }
      // Vertical return lines break at floor seams so exploded/layer views stay accurate.
      if ((boiler || key === 'power_reactor') && p.x === def.w-1 && p.y === 0 && p.right) {
        for (const offset of [.22, .62]) {
          const u = x+1.01, v = y+offset;
          const copper: RGB = [.83*tint[0],.47*tint[1],.22*tint[2]];
          mesh.prism(u,v,z,u+.12,v+.12,top,white,copper);
          mesh.prism(u-.01,v-.03,z+.08,u+.15,v+.15,z+.21,white,[.30,.38,.44]);
        }
      }
      if (p.part === 'b' && p.front) {
        for (const dz of [.25,.45,.65]) mesh.prism(x+.13,y+1,z+dz,x+.87,y+1.035,z+dz+.085,white,[.14,.16,.18]);
      }
      if (p.part === 'A' || p.part === 'l') {
        const frame: RGB = p.part === 'l' ? [.65,.85,.9] : def.tier >= 2 ? [.48,.53,.58] : [.73,.48,.24];
        for (const dz of [0,.91]) {
          for (const dv of [0,.91]) {
            mesh.prism(x,y+dv,z+dz,x+1,y+dv+.09,z+dz+.09,white,frame);
            mesh.prism(x+dv,y,z+dz,x+dv+.09,y+1,z+dz+.09,white,frame);
          }
        }
        for (const u of [0,.91]) for (const v of [0,.91]) mesh.prism(x+u,y+v,z+.09,x+u+.09,y+v+.09,top-.09,white,frame);
        continue;
      }
      if (p.part === 'P') {
        // Exposed copper pipe bundle and two collars in section / layer views.
        for (const u of [.25,.65]) for (const v of [.25,.65]) {
          mesh.prism(x+u-.09,y+v-.09,z,x+u+.09,y+v+.09,top,white,[.91,.53,.26]);
        }
        for (const dz of [.06,.83]) mesh.prism(x+.11,y+.11,z+dz,x+.91,y+.91,z+dz+.09,white,[.39,.52,.59]);
        continue;
      }
      if (p.part === 'v' && key === 'power_reactor') {
        // A sight glass, not a change to the machine's storage capacity.
        const level = Math.min(1, Math.max(0, def.liquid?.level ?? 0));
        const side = p.right && p.x === def.w - 1;
        for (const dz of [0,.86]) mesh.prism(x,y,z+dz,x+1,y+1,z+dz+.14,white,[.40,.60,.66]);
        for (const u of [0,.92]) for (const v of [0,.92]) mesh.prism(x+u,y+v,z+.14,x+u+.08,y+v+.08,z+.86,white,[.68,.85,.87]);
        if (level > 0 && def.liquid) {
          mesh.prism(x+.08,y+.08,z+.14,x+.92,y+.92,z+.14+.72*level,white,def.liquid.color);
          if (live && level > .1) this.effects.push({kind:'bubbles',x,y,z,side,level});
        }
        continue;
      }
      if (p.part === 't' && p.front) this.rotorWindow(mesh,x,y,z,false,live);
      if (p.part === 't' && p.right) this.rotorWindow(mesh,x,y,z,true,live);
      if (p.part === 'm' && p.top && boiler && live && def.emittingSteam) {
        this.effects.push({kind:'steam',x,y,z,side:false,level:0});
      }
      if (p.part === 'H' && (p.front || p.right) && live && key.startsWith('shape:steam') && this.portraitTime !== undefined) {
        this.effects.push({kind:'steam', x:x + (p.right ? .7 : 0), y:y + (p.front ? .7 : 0), z:z - .7, side:false, level:0});
      }
      if (p.part === 's' && (boiler || key === 'coke_oven') && (facingX ? p.right : p.front)) {
        if (live && !def.residualHeat) this.effects.push({kind:'fire',x,y,z,side:facingX,level:0});
      }
      const uv = p.part === 'h' ? coil : p.part === 'I' ? atlas.uvOf('casing:steel:side') : body;
      const tone = p.part === 'h' ? heat : tint;
      if (p.top) mesh.quad([x,y,top], [x+1,y,top], [x+1,y+1,top], [x,y+1,top], uv, tone, SHADE_TOP);
      if (p.front) mesh.quad([x,y+1,z], [x+1,y+1,z], [x+1,y+1,top], [x,y+1,top], uv, tone, SHADE_Y);
      if (p.right) mesh.quad([x+1,y+1,z], [x+1,y,z], [x+1,y,top], [x+1,y+1,top], uv, tone, SHADE_X);
      if (p.part === 'V' && p.top) {
        mesh.prism(x+.07,y+.07,top,x+.93,y+.93,top+.018,white,[.18,.25,.29]);
        for (let j=0; j<5; j++) {
          const v = y+.13+j*.16;
          mesh.prism(x+.13,v,top+.018,x+.87,v+.078,top+.045,white,[.69,.84,.88]);
        }
      }
      if (p.part === 'D') {
        const upper = p.z > 2 || (p.z === 2 && view?.mode !== 'explode');
        const panel = (a: number,b: number,c: number,d: number,color: RGB) => {
          if (facingX) mesh.prism(x+1,y+a,z+b,x+1.02,y+c,z+d,white,color);
          else mesh.prism(x+a,y+1,z+b,x+c,y+1.02,z+d,white,color);
        };
        panel(.05,0,.95,1,[.41,.49,.54]);
        const inset: RGB = upper ? [.20,.39,.46] : [.68,.74,.78];
        if (facingX) mesh.prism(x+1.02,y+.16,z+.13,x+1.04,y+.84,z+.84,white,inset);
        else mesh.prism(x+.16,y+1.02,z+.13,x+.84,y+1.04,z+.84,white,inset);
      }
      if (p.part === 's' && key === 'shape:cleanroom' && p.top) {
        mesh.quad([x,y,top+.01],[x+1,y,top+.01],[x+1,y+1,top+.01],[x,y+1,top+.01],ctrl,tint,1);
      }
      if (p.part === 'm' && p.top) {
        mesh.prism(x+.1,y+.1,top,x+.9,y+.9,top+.07,white,[.17,.19,.22]);
        for (let i = 0; i < 4; i++) {
          const v = y+.17+i*.19;
          mesh.prism(x+.16,v,top+.07,x+.84,v+.085,top+.12,white,active ? [1,.59,.22] : [.56,.61,.66]);
        }
      }
      if (p.part === 's') {
        if (facingX && p.right) mesh.quad([x+1.01,y+1,z],[x+1.01,y,z],[x+1.01,y,top],[x+1.01,y+1,top],ctrl,tint,.90);
        if (!facingX && p.front) mesh.quad([x,y+1.01,z],[x+1,y+1.01,z],[x+1,y+1.01,top],[x,y+1.01,top],ctrl,tint,.96);
      }
      const port = PORT_TINT[p.part];
      if (!port) continue;
      const frame: RGB = [.13,.16,.19];
      const light: RGB = [port[0]*tint[0],port[1]*tint[1],port[2]*tint[2]];
      if (p.front && p.y === def.d-1) {
        mesh.prism(x+.15,y+1,z+.15,x+.85,y+1.04,z+.85,white,frame);
        mesh.prism(x+.26,y+1.04,z+.26,x+.74,y+1.06,z+.74,white,light);
      }
      if (p.right && p.x === def.w-1) {
        mesh.prism(x+1,y+.15,z+.15,x+1.04,y+.85,z+.85,white,frame);
        mesh.prism(x+1.04,y+.26,z+.26,x+1.06,y+.74,z+.74,white,light);
      }
      if (p.top && (view?.mode === 'explode' || view?.mode === 'layer')) {
        mesh.prism(x+.17,y+.17,top,x+.83,y+.83,top+.015,white,frame);
        mesh.prism(x+.27,y+.27,top+.015,x+.73,y+.73,top+.03,white,light);
      }
    }
  }

  private tilesFor(type: string, active = false, tierHint?: number): { top: string; side: string; front: string } {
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
    const face = (name: string, fallback: string) => {
      const key = 'm:' + type + ':' + name;
      if (active && a.has(key + ':active')) return this.material(key + ':active');
      return a.has(key) ? key : fallback;
    };
    const side = face('side', fb + ':side');
    return { top: face('top', fb + ':top'), side, front: face('front', side) };
  }


  setHologram(h: Hologram | null): void {
    if (!h) { if (this.hologramBuf) this.hologramBuf.count = 0; return; }
    const mesh = new MeshBuilder(), white = this.atlas.uvOf('__white');
    const color = hologramColors[h.state];
    for (const p of visibleBlocks(h.plan, 0)) {
      const x = h.x + p.x, y = h.y + p.y, z = p.z;
      const tint: RGB = p.part === 's' ? [1, 1, 1] : color;
      if (h.plan.openBasin && z > 0) {
        for (const [a,b,c,d] of collectorRim(p.x,p.y)) mesh.prism(x+a,y+b,z,x+c,y+d,z+1,white,tint);
        continue;
      }
      mesh.prism(x+.035, y+.035, z+.035, x+.965, y+.965, z+.965, white, tint);
    }
    this.hologramBuf = this.upload(this.hologramBuf, mesh.data, mesh.count);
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

  private drawRoof(): void {
    if (!this.showGlassRoof || this.dimBiome !== 'overworld' || !this.roofBuf?.count) return;
    const gl = this.gl;
    gl.depthMask(false);
    gl.uniform1f(this.uAlpha, 0.16);
    this.draw(this.roofBuf);
    if (this.glowstoneBuf?.count) {
      gl.uniform1f(this.uAlpha, this.mezzanine ? 0.40 : 0.78);
      this.draw(this.glowstoneBuf);
    }
    gl.uniform1f(this.uAlpha, 1);
    gl.depthMask(true);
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
      const activeGround = this.dimBiome === 'garden' ? this.infiniteGround : this.ground;
      if (activeGround) this.draw(activeGround);
      gl.bindTexture(gl.TEXTURE_2D, this.tex);
      gl.uniform1f(this.uAlpha, 0.34);
      if (this.structures) this.draw(this.structures);
      if (this.effectBuf?.count) this.draw(this.effectBuf);
      this.drawRoof();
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
      const activeGround = this.dimBiome === 'garden' ? this.infiniteGround : this.ground;
      if (activeGround) this.draw(activeGround);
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
      if (this.fencesBuf && this.fencesBuf.count > 0) this.draw(this.fencesBuf);
      if (this.structures) this.draw(this.structures);
      if (this.effectBuf?.count) this.draw(this.effectBuf);
      this.drawRoof();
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
    const hologram = this.hologramBuf;
    if (hologram && hologram.count > 0) {
      gl.depthMask(false);
      gl.disable(gl.DEPTH_TEST);
      gl.uniform1f(this.uAlpha, .34);
      this.draw(hologram);
      gl.uniform1f(this.uAlpha, 1);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
    }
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
    // 3D 天气粒子（立体雨丝 + 地面水花 / 雪花），带深度测试以自然穿梭于高大机器与多方块之间
    if (this.dimBiome === 'overworld' && this.weather !== 'clear') {
      gl.bindTexture(gl.TEXTURE_2D, this.tex);
      gl.depthMask(false);
      if (this.weatherSplashBuf && this.weatherSplashBuf.count > 0) {
        gl.uniform1f(this.uAlpha, 0.42);
        this.draw(this.weatherSplashBuf);
      }
      if (this.weatherBuf && this.weatherBuf.count > 0) {
        gl.uniform1f(this.uAlpha, this.weather === 'snow' ? 0.78 : this.weather === 'thunder' ? 0.62 : 0.52);
        this.draw(this.weatherBuf);
      }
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
      const v = def.inspection;
      const base = v?.mode === 'layer' ? v.layer : 0;
      const height = v?.mode === 'explode' ? (def.h - 1) * layerPitch + 1 : v?.mode === 'layer' ? base + 1 : def.h;
      const t = rayAABB(ray, [m.x, m.y, base], [m.x + def.w, m.y + def.d, height]);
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
