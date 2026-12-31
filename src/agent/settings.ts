import type { GtIdleLiveBridge } from '../gtidle/bridge';
import { registerSettings } from '../gtidle/settings';
import { AGENT_VERSION, DEEPSEEK_DEFAULT_MODEL, maskApiKey, siteStore } from './config';
import type { LocalEmbeddings } from './embeddings';
import { testDeepSeekBalance } from './llm';
import type { AgentStorage } from './storage';
import type { AgentSettings, ThinkingMode } from './types';

export function installAgentSettings(
  bridge: GtIdleLiveBridge, mp: boolean, storage: AgentStorage, model: LocalEmbeddings,
  current: () => AgentSettings, change: (patch: Partial<AgentSettings>) => boolean, signal: AbortSignal,
) {
  const section = document.createElement('section');
  const location = mp ? 'Key 仅在当前连接内存中保留，断线或切换账号后请重新输入。'
    : siteStore ? 'Key 明文保存在此浏览器的本地存储（localStorage），同源脚本可读取。共用设备请勿输入，可随时点「清除 Key」。' : '保存在油猴隔离存储中。';
  section.innerHTML = `
    <h2>AI 助手 <small>v${AGENT_VERSION} · ${DEEPSEEK_DEFAULT_MODEL}</small></h2>
    <div class="gt-part">
      <h3>DeepSeek API Key · <span data-role="key-mask"></span></h3>
      <p>${location}发送时，对话、附图、相关笔记和工具结果会直传 DeepSeek。本地查无需 Key。</p>
      <input type="password" aria-label="新的 DeepSeek API Key" data-role="api-key" placeholder="输入新 Key，留空保留当前值" autocomplete="off" spellcheck="false">
      <div class="gt-actions">
        <button type="button" data-act="save-key">保存 Key</button>
        <button type="button" data-act="test-key">测试连接</button>
        <button type="button" data-act="clear-key">清除 Key</button>
      </div>
      <p role="status" data-role="test-result"></p>
    </div>
    <div class="gt-part">
      <div class="gt-fields">
        <label>思考模式
          <select data-role="thinking-select">
            <option value="high">深度思考</option>
            <option value="low">轻思考</option>
            <option value="off">关闭思考</option>
          </select>
        </label>
        <label><input type="checkbox" data-role="auto-ro">只读 GTOS 命令自动执行</label>
      </div>
      <p>${mp ? '联机仅支持只读命令。' : typeof bridge.runGTOS === 'function' ? '写入命令仍需审批。' : '当前游戏未提供 GTOS。'}更改在下一次请求时生效。</p>
    </div>
    <div class="gt-part">
      <h3>偏好与工程计划</h3>
      <label><input type="checkbox" data-role="recall" disabled>允许跨会话引用笔记</label>
      <textarea aria-label="偏好与工程计划笔记" data-role="notes" disabled maxlength="6000" placeholder="每行一条，例如花园只规划发电。以 * 开头固定引用。"></textarea>
      <p>笔记保存在本机 IndexedDB${mp ? '，按世界与玩家分开' : ''}。每次最多引用 4 条。清空后保存可删除，已发送的引用仍在原会话中。</p>
      <div class="gt-actions"><button type="button" data-act="save-notes" disabled>保存笔记和引用偏好</button>
        <span role="status" data-role="notes-state"></span></div>
    </div>
    <div class="gt-part">
      <h3>本地语义增强</h3>
      <p>选择 BGE 中文离线包的全部 7 个文件（约 47 MB），校验后仅本页有效。</p>
      <input type="file" multiple accept=".js,.mjs,.wasm,.json,.onnx" data-role="model-files" hidden>
      <div class="gt-actions">
        <button type="button" data-act="model-on">载入离线包</button>
        <button type="button" data-act="model-off">卸载</button>
        <span role="status" data-role="model-state">关键词检索</span>
      </div>
    </div>
    <div class="gt-part">
      <h3>桌面窗口</h3>
      <div class="gt-fields">
        <label><input type="checkbox" data-role="docked">停靠在右侧</label>
        <label>宽度（像素）<input type="number" min="340" max="860" data-role="width"></label>
      </div>
      <p>按 F8 或点 AI 助手可回到对话。</p>
    </div>
    <p role="status" data-role="error"></p>`;

  const field = (id: string) => section.querySelector<HTMLInputElement>('[data-role=' + id + ']')!;
  const action = (id: string) => section.querySelector<HTMLButtonElement>('[data-act=' + id + ']')!;
  const password = field('api-key');
  const result = field('test-result');
  const thinking = section.querySelector<HTMLSelectElement>('select')!;
  const auto = field('auto-ro');
  const docked = field('docked');
  const width = field('width');
  let testId = 0;
  function refresh() {
    const settings = current();
    thinking.value = settings.thinkingMode;
    auto.checked = settings.autoApproveReadOnlyGtos;
    docked.checked = settings.panelDocked;
    width.value = String(settings.panelWidth);
    field('key-mask').textContent = maskApiKey(settings.apiKey);
  }
  function save(patch: Partial<AgentSettings>) {
    try {
      const stored = change(patch);
      field('error').textContent = stored ? '' : '本地设置未能完整保存，更改仅本页有效。请检查浏览器存储权限和空间。';
      if (patch.apiKey !== undefined) {
        resetKey();
        result.textContent = patch.apiKey
          ? (stored ? '已保存' : '当前页面已启用 Key')
          : (stored ? '已清除' : '已清除当前页面的 Key，本地存储可能仍有记录，请检查浏览器权限后重试。');
      }
    } catch {
      refresh();
      field('error').textContent = '无法保存，请检查存储权限和剩余空间。';
    }
  }
  thinking.onchange = () => save({thinkingMode: thinking.value as ThinkingMode});
  auto.onchange = () => save({autoApproveReadOnlyGtos: auto.checked});
  docked.onchange = () => save({panelDocked: docked.checked});
  width.onchange = () => {
    if (width.value && width.validity.valid) save({panelWidth: width.valueAsNumber});
    else refresh();
  };
  function resetKey() {
    ++testId;
    password.value = '';
    result.textContent = '';
  }
  password.oninput = () => { ++testId; result.textContent = ''; };
  action('save-key').onclick = () => {
    if (!password.value.trim()) { result.textContent = '当前 Key 未更改'; return; }
    save({apiKey: password.value.trim()});
  };
  action('clear-key').onclick = () => {
    resetKey();
    save({apiKey: ''});
  };
  action('test-key').onclick = async event => {
    if (!event.isTrusted) return;
    const pending = password.value.trim();
    const key = pending || current().apiKey;
    if (!key) { result.textContent = '请先填写 API Key'; return; }
    const id = ++testId;
    result.textContent = '检测中…';
    const response = await testDeepSeekBalance(key).catch(() => null);
    if (id !== testId) return;
    result.textContent = response?.ok
      ? response.msg + (pending ? '，请保存新 Key' : '')
      : '连接失败，请检查 Key 和网络。';
  };

  const notes = section.querySelector<HTMLTextAreaElement>('textarea')!;
  const recall = field('recall');
  const saveNotes = action('save-notes');
  const feedback = field('notes-state');
  let dirty = false;
  async function readNotes() {
    if (dirty || signal.aborted) return;
    try {
      const saved = await storage.readNotes();
      if (dirty || signal.aborted) return;
      notes.value = saved.text;
      recall.checked = saved.enabled;
      notes.disabled = recall.disabled = saveNotes.disabled = false;
      feedback.textContent = '';
    } catch { feedback.textContent = '无法读取本地笔记'; }
  }
  void readNotes();
  window.addEventListener('focus', readNotes, {signal});
  notes.oninput = recall.onchange = () => {
    dirty = true;
    feedback.textContent = '尚未保存';
  };
  saveNotes.onclick = async () => {
    saveNotes.disabled = true;
    const text = notes.value, enabled = recall.checked;
    try {
      await storage.saveNotes({text, enabled});
      if (notes.value === text && recall.checked === enabled) {
        dirty = false;
        feedback.textContent = '已保存';
      }
    } catch { feedback.textContent = '保存失败，请检查本地存储。'; }
    finally { saveNotes.disabled = false; }
  };

  const files = field('model-files'), info = field('model-state');
  action('model-on').onclick = () => files.click();
  let generation = 0;
  action('model-off').onclick = () => {
    ++generation;
    model.dispose();
    info.textContent = '关键词检索';
  };
  files.onchange = async () => {
    const selected = Array.from(files.files ?? []);
    files.value = '';
    if (!selected.length || signal.aborted) return;
    const id = ++generation;
    info.textContent = '校验与加载中…';
    try {
      await model.enable(selected);
      if (id === generation) info.textContent = 'BGE 中文 · WASM q8 已启用';
    } catch {
      if (id === generation) info.textContent = model.enabled ? '加载失败，仍使用原离线包' : '请核对全部 7 个文件，已回退到关键词检索。';
    }
  };
  refresh();
  registerSettings(bridge, 'agent', section, resetKey, signal);
  return { refresh, resetKey };
}
