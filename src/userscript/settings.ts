import type { GtIdleLiveBridge } from '../gtidle/bridge';
import { preferenceKey, prefer3D } from '../gtidle/navigation';
import { registerSettings } from '../gtidle/settings';
import { PLUGIN_VERSION } from './changelog';

const labels = {
  prefer: '定位时优先打开 3D',
  showNames: '显示自定义名称',
  showIds: '显示机器和容器 ID',
  showGroups: '显示产线编组和地坪',
  showGlassRoof: '显示主世界玻璃顶棚',
  overheadTranslucent: '架空管廊半透明',
  minimapCollapsed: '收起小地图',
};
type Field = keyof typeof labels;
const fields = Object.keys(labels) as Field[];
const storageKey = (id: Field) => id === 'prefer' ? preferenceKey : 'gtidle3d.' + id + '.v1';

export function viewPreference(id: Field, value: string | null, mobile: boolean) {
  if (id === 'prefer') return prefer3D(value);
  if (id === 'minimapCollapsed' && value === null) return mobile;
  if (id === 'showNames' || id === 'showGroups' || id === 'overheadTranslucent') return value !== '0';
  return value === '1';
}

export function installViewSettings(bridge: GtIdleLiveBridge, changed: (id: Field) => void) {
  const section = document.createElement('section');
  const row = (id: Field) => `<label><input type="checkbox" data-view="${id}">${labels[id]}</label>`;
  section.innerHTML = `
    <h2>3D 工厂 <small>v${PLUGIN_VERSION}</small></h2>
    <div>
      ${row('prefer')}
      <p>从 AI 或合成清单、星图定位时自动进入 3D。关闭后跟随当前画布，已在 3D 时仍在场景内定位。</p>
    </div>
    <div class="gt-part">
      <h3>场景显示</h3>
      <div class="gt-fields">${fields.slice(1).map(row).join('')}</div>
    </div>
    <p role="status"></p>`;
  const status = section.querySelector<HTMLElement>('[role=status]')!;
  const inputs = new Map<Field, HTMLInputElement>();
  const state = {} as Record<Field, boolean>;
  const temporary = new Set<Field>();
  const mobile = matchMedia('(max-width:820px)');
  let autoMap = false;
  function read(id: Field, value: string | null) {
    if (id === 'minimapCollapsed') autoMap = value === null;
    inputs.get(id)!.checked = state[id] = viewPreference(id, value, mobile.matches);
  }
  function apply(id: Field, value: string | null) {
    read(id, value);
    status.textContent = temporary.size ? '无法保存到浏览器，部分更改仅本页有效。' : '';
    changed(id);
  }
  function write(id: Field, enabled: boolean) {
    const value = enabled ? '1' : '0';
    try {
      localStorage.setItem(storageKey(id), value);
      temporary.delete(id);
    } catch { temporary.add(id); }
    apply(id, value);
  }
  for (const id of fields) {
    const input = section.querySelector<HTMLInputElement>('[data-view=' + id + ']')!;
    inputs.set(id, input);
    let value = null;
    try { value = localStorage.getItem(storageKey(id)); } catch { /* use defaults */ }
    read(id, value);
    input.onchange = () => write(id, input.checked);
  }
  mobile.addEventListener('change', () => { if (autoMap) apply('minimapCollapsed', null); });
  window.addEventListener('storage', event => {
    if (event.storageArea && event.storageArea !== localStorage) return;
    for (const id of fields) {
      if (event.key !== null && event.key !== storageKey(id)) continue;
      temporary.delete(id);
      apply(id, event.newValue);
    }
  });
  registerSettings(bridge, '3d', section);
  return { get: (id: Field) => state[id], write };
}
