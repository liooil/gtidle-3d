/**
 * 可选离线包：在空目录手动运行以下 PowerShell（使用 curl 原样保存，不要编辑/转换换行）。
 * 设置中一次选中全部七个文件。本模块不下载、不持久化；刷新后需重新选择。
 *
 * $dist = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2/dist'
 * $model = 'https://huggingface.co/Xenova/bge-small-zh-v1.5/resolve/75c43b069aac4d136ba6bc1122f995fedcfd2781'
 * 'transformers.min.js','ort-wasm-simd-threaded.jsep.mjs','ort-wasm-simd-threaded.jsep.wasm' | ForEach-Object {
 *   curl.exe -fL --retry 2 "$dist/$_" -o $_
 * }
 * 'config.json','tokenizer.json','tokenizer_config.json','onnx/model_quantized.onnx' | ForEach-Object {
 *   curl.exe -fL --retry 2 "$model/$_" -o (Split-Path -Leaf $_)
 * }
 */
const ASSETS = [
  ['transformers.min.js', 871803, '489ae9fa3deae4eed28f83b9f94a32342c63cffdabd56ad990f76d28c858a1c2'],
  ['ort-wasm-simd-threaded.jsep.mjs', 44484, '08fb86ec433c78bfb032c5d84a68b8e8e5a8d81268fa39e24314179a5767a5b9'],
  ['ort-wasm-simd-threaded.jsep.wasm', 21596019, 'c46655e8a94afc45338d4cb2b840475f88e5012d524509916e505079c00bfa39'],
  ['config.json', 716, 'd4193ead3a810fd694fa8a31d7fc72fbaebc0668b603e398734bf2f6538ff42f'],
  ['tokenizer.json', 439125, '48cea5d44424912a6fd1ea647bf4fe50b55ab8b1e5879c3275f80e339e8fae26'],
  ['tokenizer_config.json', 367, 'e6f3b96db926a37d4039995fbf5ad17de158dfb8f6343d607e4dbaad18d75f5a'],
  ['model_quantized.onnx', 24010842, '15b717c382bcb518ba457b93ea6850ede7f4f1cd8937454aa06972366cd19bcc'],
] as const;

// Inline a module Worker for both the standalone IIFE userscript and the web client.
// Only the verified bytes are used, never a second read of a user-provided file.
const WORKER_SOURCE = `
const manifest = ${JSON.stringify(ASSETS)};
const model = 'Xenova/bge-small-zh-v1.5';
async function load(files) {
  const bytes = new Map();
  for (const [name, size, hash] of manifest) {
    const file = files.find(f => f.name === name);
    const data = await file.arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', data);
    const hex = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
    if (data.byteLength !== size || hex !== hash) throw new Error('SHA-256 校验失败：' + name);
    bytes.set(name, data);
  }

  const urls = [];
  const moduleURL = name => {
    const url = URL.createObjectURL(new Blob([bytes.get(name)], {type: 'text/javascript'}));
    urls.push(url);
    return url;
  };
  // Intercept even unexpected fetches: no network or fallback to the host page's resources.
  const prefix = '/models/' + model + '/';
  self.fetch = async url => {
    const path = typeof url === 'string' && url.startsWith(prefix) ? url.slice(prefix.length) : '';
    const name = path === 'onnx/model_quantized.onnx' ? 'model_quantized.onnx' : path;
    const data = bytes.get(name);
    if (!data) return new Response(null, {status: 404});
    const type = name.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream';
    return new Response(data, {headers: {'Content-Type': type, 'Content-Length': String(data.byteLength)}});
  };
  try {
    const {env, pipeline} = await import(moduleURL('transformers.min.js'));
    Object.assign(env, {allowLocalModels: true, allowRemoteModels: false, localModelPath: '/models/',
      useBrowserCache: false, useFSCache: false, useCustomCache: false});
    const wasm = env.backends.onnx.wasm;
    Object.assign(wasm, {numThreads: 1, proxy: false,
      // ORT's glue cannot resolve a relative WASM file against an import.meta.url of blob:.
      wasmPaths: {mjs: moduleURL('ort-wasm-simd-threaded.jsep.mjs'),
                  wasm: prefix + 'ort-wasm-simd-threaded.jsep.wasm'}});
    return await pipeline('feature-extraction', model, {device: 'wasm', dtype: 'q8', local_files_only: true});
  } finally {
    bytes.clear();
    urls.forEach(url => URL.revokeObjectURL(url));
  }
}

self.onmessage = async ({data: files}) => {
  try {
    const extract = await load(files);
    self.onmessage = async ({data: texts}) => {
      try {
        const rows = [];
        for (let i = 0; i < texts.length; i += 2) {
          const output = await extract(texts.slice(i, i + 2), {pooling: 'cls', normalize: true});
          rows.push(...output.tolist());
          output.dispose();
        }
        self.postMessage({rows});
      } catch { self.postMessage({error: '本地向量推理失败'}); }
    };
    self.postMessage({ready: true});
  } catch (e) {
    const message = e.message?.startsWith('SHA-256') ? e.message : '离线模型加载失败，请检查 WASM 支持和站点 CSP';
    self.postMessage({error: message});
  }
};
`;

interface Request {
  texts: string[];
  resolve: (rows: number[][]) => void;
  reject: (error: Error) => void;
}

/** Session-only. Failures reject so the caller can keep its lexical ranking unchanged. */
export class LocalEmbeddings {
  private worker?: Worker;
  private url?: string;
  private timer?: ReturnType<typeof setTimeout>;
  private queue: Request[] = [];
  private ready = false;

  get enabled(): boolean { return this.ready; }

  async enable(files: FileList | readonly File[]): Promise<void> {
    this.dispose();
    const selected = Array.from(files);
    if (selected.length !== ASSETS.length) throw new Error('请选择全部 7 个离线文件');
    for (const [name, size] of ASSETS) {
      if (!selected.some(f => f.name === name && f.size === size)) {
        throw new Error('离线包缺少文件或大小不符：' + name);
      }
    }
    if (typeof Worker === 'undefined' || !globalThis.crypto?.subtle) {
      throw new Error('需要支持 Worker、Web Crypto 的安全环境（HTTPS 或 localhost）');
    }
    try {
      this.url = URL.createObjectURL(new Blob([WORKER_SOURCE], { type: 'text/javascript' }));
      const worker = this.worker = new Worker(this.url, { type: 'module' });
      worker.onerror = worker.onmessageerror = () => {
        if (this.worker === worker) this.stop(new Error('本地向量 Worker 无法运行，请检查站点 CSP'));
      };
      worker.onmessage = ({ data }) => {
        if (this.worker !== worker) return;
        const current = this.queue[0];
        if (!current || data?.error) return this.stop(new Error(data?.error || '本地向量响应异常'));
        if (!this.ready) {
          if (data?.ready !== true) return this.stop(new Error('本地向量初始化失败'));
          this.ready = true;
          this.releaseURL();
        } else if (!Array.isArray(data?.rows) || data.rows.length !== current.texts.length ||
          !data.rows.every((row: unknown) => Array.isArray(row) && row.length === 512 && row.every(Number.isFinite))) {
          return this.stop(new Error('本地向量格式错误'));
        }
        clearTimeout(this.timer);
        this.queue.shift();
        current.resolve(data.rows ?? []);
        if (this.queue.length) this.send(this.queue[0].texts);
      };
    } catch (error) {
      this.dispose();
      throw error;
    }
    await new Promise<number[][]>((resolve, reject) => {
      this.queue.push({ texts: [], resolve, reject });
      this.send(selected);
    });
  }

  async embed(texts: string[]): Promise<number[][]> {
    if (!this.ready) throw new Error('本地向量未启用');
    if (!texts.length) return [];
    if (texts.length > 16 || this.queue.length >= 4) throw new Error('本地向量请求过多');
    return new Promise((resolve, reject) => {
      this.queue.push({ texts: texts.map(text => text.slice(0, 1024)), resolve, reject });
      if (this.queue.length === 1) this.send(this.queue[0].texts);
    });
  }

  private send(payload: File[] | string[]): void {
    this.timer = setTimeout(() => this.stop(new Error('本地向量超时')), this.ready ? 20_000 : 60_000);
    try { this.worker!.postMessage(payload); }
    catch { this.stop(new Error('无法传输本地向量请求')); }
  }

  private releaseURL(): void {
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = undefined;
  }

  private stop(error: Error): void {
    this.ready = false;
    clearTimeout(this.timer);
    this.worker?.terminate(); // Also frees WASM memory and any in-flight Worker-owned URLs.
    this.worker = undefined;
    this.releaseURL();
    for (const request of this.queue.splice(0)) request.reject(error);
  }

  dispose(): void { this.stop(new Error('本地向量已关闭')); }
}
