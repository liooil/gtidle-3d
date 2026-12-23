export interface SourceModuleEntry {
  index: number;
  name: string;
  sizeBytes: number;
  lineCount: number;
  preview: string;
  skippedReason?: string;
}

export interface IndexedSourceModule extends SourceModuleEntry {
  lines: string[];
}

export interface SourceGrepHit {
  module: string;
  line: number;
  text: string;
}

export interface SourceIndexBundle {
  version: string;
  scriptUrl: string;
  totalModules: number;
  indexedModules: IndexedSourceModule[];
  skippedModules: SourceModuleEntry[];
}

const LARGE_DATA_THRESHOLD_BYTES = 750_000;

function detectSkipReason(code: string, index: number): string | undefined {
  const head = code.slice(0, 400);
  if (/Generated native machine loops|machine-sounds\.json/i.test(head)) {
    return 'audio-assets';
  }
  if (/import-wither-sound|wither-sound/i.test(head)) {
    return 'audio-assets';
  }
  if (/pinyin-pro/i.test(head)) {
    return 'vendor-pinyin';
  }
  if (/Generated catalog: each item and recipe/i.test(head) && code.length > LARGE_DATA_THRESHOLD_BYTES) {
    return 'catalog-data-table (use memory tools instead)';
  }
  if (code.length > 1_500_000 && index !== 6) {
    return 'oversized-generated-data';
  }
  return undefined;
}

function inferModuleSlug(code: string, index: number): string {
  const lines = code.split(/\r?\n/).slice(0, 20);
  const pad = String(index).padStart(3, '0');
  for (const raw of lines) {
    const l = raw.trim();
    if (!l || l === '"use strict";' || l === "'use strict';") continue;
    if (/^\/\/\s*Generated from src\/core/i.test(l)) return `mod-${pad}-core.js`;
    if (/const\s+GAME_CHANGELOG\b/.test(l)) return `mod-${pad}-changelog.js`;
    if (/const\s+GTOS_GUIDE\b/.test(l)) return `mod-${pad}-gtos-guide.js`;
    if (/const\s+runGTOS\b/.test(l)) return `mod-${pad}-gtos.js`;
    if (/const\s+GTOSConsole\b/.test(l)) return `mod-${pad}-gtos-console.js`;
    const fnMatch = l.match(/^(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/);
    if (fnMatch) return `mod-${pad}-${fnMatch[1]}.js`;
    const varMatch = l.match(/^(?:const|let|var|class)\s+([A-Za-z_$][\w$]*)/);
    if (varMatch && varMatch[1].length >= 2) return `mod-${pad}-${varMatch[1]}.js`;
  }
  if (/runGTOS\s*=/.test(code)) return `mod-${pad}-gtos.js`;
  if (/GTOSConsole\s*=/.test(code)) return `mod-${pad}-gtos-console.js`;
  if (/GTOS_GUIDE\s*=/.test(code)) return `mod-${pad}-gtos-guide.js`;
  return `mod-${pad}.js`;
}

function firstMeaningfulLine(code: string): string {
  for (const raw of code.split(/\r?\n/).slice(0, 12)) {
    const l = raw.trim();
    if (!l || l === '"use strict";' || l === "'use strict';") continue;
    return l.slice(0, 120);
  }
  return '';
}

/**
 * Parse a GTIdle classic bundle (which embeds `const modules=[...];`)
 * into virtual source modules, filtering out audio/vendor/huge catalog tables.
 */
export function parseGtIdleBundleSource(
  bundleText: string,
  version = 'unknown',
  scriptUrl = 'inline',
): SourceIndexBundle {
  const marker = 'const modules=[';
  const startIdx = bundleText.indexOf(marker);
  let rawModules: string[] = [];

  if (startIdx >= 0) {
    const arrStart = startIdx + 'const modules='.length;
    const loopAnchor = bundleText.lastIndexOf('];for(const ');
    const arrEnd = loopAnchor > arrStart ? loopAnchor + 1 : bundleText.lastIndexOf('];') + 1;
    if (arrEnd > arrStart) {
      const parsed = JSON.parse(bundleText.slice(arrStart, arrEnd)) as unknown;
      if (Array.isArray(parsed)) {
        rawModules = parsed.filter((x): x is string => typeof x === 'string');
      }
    }
  }

  // Fallback: single-script source if not packed via modules[]
  if (!rawModules.length) {
    rawModules = [bundleText];
  }

  const indexedModules: IndexedSourceModule[] = [];
  const skippedModules: SourceModuleEntry[] = [];
  const usedNames = new Set<string>();

  rawModules.forEach((code, index) => {
    let name = inferModuleSlug(code, index);
    if (usedNames.has(name)) name = `mod-${String(index).padStart(3, '0')}.js`;
    usedNames.add(name);

    const skipReason = detectSkipReason(code, index);
    const preview = firstMeaningfulLine(code);
    if (skipReason) {
      skippedModules.push({
        index,
        name,
        sizeBytes: code.length,
        lineCount: 0,
        preview,
        skippedReason: skipReason,
      });
      return;
    }

    const lines = code.split(/\r?\n/);
    indexedModules.push({
      index,
      name,
      sizeBytes: code.length,
      lineCount: lines.length,
      preview,
      lines,
    });
  });

  return {
    version,
    scriptUrl,
    totalModules: rawModules.length,
    indexedModules,
    skippedModules,
  };
}

export function grepSourceIndex(
  index: SourceIndexBundle,
  pattern: string,
  opts?: { moduleFilter?: string; caseInsensitive?: boolean; maxHits?: number },
): { hits: SourceGrepHit[]; truncated: boolean; error?: string } {
  const maxHits = Math.max(1, Math.min(opts?.maxHits ?? 60, 150));
  let regex: RegExp;
  try {
    regex = new RegExp(pattern, opts?.caseInsensitive ? 'i' : '');
  } catch (e) {
    return { hits: [], truncated: false, error: `无效正则：${e instanceof Error ? e.message : String(e)}` };
  }

  const modFilter = opts?.moduleFilter?.trim().toLowerCase() ?? '';
  const hits: SourceGrepHit[] = [];
  let truncated = false;

  for (const mod of index.indexedModules) {
    if (modFilter && !mod.name.toLowerCase().includes(modFilter)) continue;
    for (let i = 0; i < mod.lines.length; i++) {
      const line = mod.lines[i];
      if (regex.test(line)) {
        hits.push({
          module: mod.name,
          line: i + 1,
          text: line.length > 260 ? `${line.slice(0, 260)}…` : line,
        });
        if (hits.length >= maxHits) {
          truncated = true;
          return { hits, truncated };
        }
      }
    }
  }
  return { hits, truncated };
}

export function readSourceModule(
  index: SourceIndexBundle,
  moduleName: string,
  startLine = 1,
  limit = 120,
): { module?: string; totalLines?: number; startLine?: number; endLine?: number; content?: string; error?: string } {
  const q = moduleName.trim().toLowerCase();
  const mod = index.indexedModules.find(m => m.name.toLowerCase() === q)
    ?? index.indexedModules.find(m => m.name.toLowerCase().includes(q));
  if (!mod) {
    return { error: `未找到源码模块「${moduleName}」，请先用 source_list_modules 查看模块名` };
  }
  const start = Math.max(1, Math.min(Math.floor(startLine), mod.lines.length));
  const count = Math.max(1, Math.min(Math.floor(limit), 250));
  const end = Math.min(mod.lines.length, start + count - 1);
  const slice = mod.lines.slice(start - 1, end).map((line, idx) => {
    const text = line.length > 400 ? `${line.slice(0, 400)}…` : line;
    return `${start + idx}: ${text}`;
  });
  return {
    module: mod.name,
    totalLines: mod.lines.length,
    startLine: start,
    endLine: end,
    content: slice.join('\n'),
  };
}

export function detectGameScriptUrl(doc: Document = document): string | null {
  const scripts = Array.from(doc.querySelectorAll('script[src]')) as HTMLScriptElement[];
  const candidate = scripts.find(s => {
    try {
      const u = new URL(s.src, doc.baseURI);
      return u.origin === doc.location.origin && /\/script(?:\.bundle)?\.js$/i.test(u.pathname);
    } catch {
      return false;
    }
  });
  return candidate ? candidate.src : null;
}

export class LiveSourceIndexLoader {
  private cached: SourceIndexBundle | null = null;
  private loading: Promise<SourceIndexBundle> | null = null;
  private readonly versionProvider: () => string;
  private readonly cacheGet?: (version: string) => Promise<SourceIndexBundle | null>;
  private readonly cachePut?: (bundle: SourceIndexBundle) => Promise<void>;

  constructor(
    versionProvider: () => string,
    cache?: {
      get: (version: string) => Promise<SourceIndexBundle | null>;
      put: (bundle: SourceIndexBundle) => Promise<void>;
    },
  ) {
    this.versionProvider = versionProvider;
    this.cacheGet = cache?.get;
    this.cachePut = cache?.put;
  }

  getLoaded(): SourceIndexBundle | null {
    return this.cached;
  }

  async ensureLoaded(signal?: AbortSignal): Promise<SourceIndexBundle> {
    signal?.throwIfAborted();
    const ver = this.versionProvider() || 'unknown';
    const scriptUrl = detectGameScriptUrl();
    if (!scriptUrl) throw Error('未检测到同源游戏脚本 script.js / script.bundle.js');
    const cacheKey = `${ver}::${scriptUrl}`;
    if (this.cached?.version === cacheKey) return this.cached;
    if (this.loading) return this.loading;

    this.loading = (async () => {
      if (this.cacheGet) {
        try {
          const hit = await this.cacheGet(cacheKey);
          if (hit && hit.indexedModules?.length) {
            this.cached = hit;
            return hit;
          }
        } catch {
          /* ignore cache read error */
        }
      }

      const resp = await fetch(scriptUrl, { credentials: 'same-origin', mode: 'same-origin', signal });
      if (!resp.ok) {
        throw new Error(`拉取同源脚本失败：HTTP ${resp.status}`);
      }
      const text = await resp.text();
      const bundle = parseGtIdleBundleSource(text, cacheKey, scriptUrl);
      this.cached = bundle;
      if (this.cachePut) {
        try {
          await this.cachePut(bundle);
        } catch {
          /* ignore cache write error */
        }
      }
      return bundle;
    })();

    try {
      return await this.loading;
    } finally {
      this.loading = null;
    }
  }
}
