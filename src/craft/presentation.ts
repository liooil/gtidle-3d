import type { GtIdleRecipe } from '../gtidle/bridge';

const paths = {
  grid: 'M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 14h6v6h-6z',
  stock: 'M3 7l9-4 9 4v11l-9 4-9-4z M3 7l9 4 9-4 M12 11v11 M8 5l9 4',
  locate: 'M12 2v5m0 10v5M2 12h5m10 0h5 M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0 M11 12h2',
  swap: 'M3 7h17l-4-4M21 17H4l4 4',
  split: 'M4 12h5q3 0 3-3V6h8m-3-3 3 3-3 3M9 12q3 0 3 3v3h8m-3-3 3 3-3 3',
  plan: 'M4 4h12v7M4 4v16h7M8 8h4m-4 4h2m3 5h9m-4.5-4.5v9',
  machine: 'M3 21V9l6 4V9l6 4 1-10h4l1 18H3z M7 17h2m4 0h2',
  down: 'M5 9l7 7 7-7',
  remove: 'M6 6l12 12M6 18 18 6',
  done: 'M4 12l5 5L20 6',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l4 2',
  tool: 'M20 5l-4 4-2-2 4-4a6 6 0 0 0-8 7l-7 7a3 3 0 0 0 4 4l7-7a6 6 0 0 0 6-9z',
  lock: 'M8 11V7a4 4 0 0 1 8 0v4M6 11h12v9H6z M12 15v2',
  unlock: 'M8 11V7a4 4 0 0 1 7.5-2M6 11h12v9H6z M12 15v2',
};

export function glyph(name: keyof typeof paths) {
  return `<svg class="ca-glyph" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
}

export function escapeHtml(s: string): string {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function hint(text: string, label = text) {
  return `data-craft-tip="${escapeHtml(text)}" aria-label="${escapeHtml(label)}"`;
}

export function setHint(el: HTMLElement, text: string) {
  el.dataset.craftTip = text;
  el.setAttribute('aria-label', text);
}

// itemImage 自带原版提示属性。仅清理合成中心使用的副本，保留 alt 和配方快捷键。
export function craftIcon(html = '') {
  if (!html) return '';
  const template = document.createElement('template');
  template.innerHTML = html;
  template.content.querySelectorAll('svg title').forEach(title => title.remove());
  for (const el of template.content.querySelectorAll('[title],[data-tooltip]')) {
    el.removeAttribute('title');
    el.removeAttribute('data-tooltip');
  }
  return template.innerHTML;
}

export function recipeFacts(r: GtIdleRecipe): string[] {
  const facts: string[] = [];
  if (r.seconds) facts.push(`${r.seconds} 秒/批`);
  if (r.eut) facts.push(`${r.eut} EU/t`);
  if (r.heat) facts.push(`≥ ${r.heat} K`);
  if (r.circuit != null) facts.push(`电路 ${r.circuit}`);
  return facts;
}

// 未知原因保留中性提示，完整宿主消息由详情展示。
export function issueLabel(reason: string) {
  if (/材料或空间/.test(reason)) return '受限';
  if (/空间|已满|容量/.test(reason)) return '空间不足';
  if (/工具|耐久/.test(reason)) return '缺工具';
  if (/原料|材料|缺少/.test(reason)) return '缺料';
  return '受限';
}

export function stockBar(owned: number, needed: number) {
  const percent = needed > 0 ? Math.max(0, Math.min(100, owned / needed * 100)) : 0;
  return `<span class="ca-meter" aria-hidden="true"><i style="width:${percent}%"></i></span>`;
}
