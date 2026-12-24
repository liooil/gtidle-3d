import { formatSessionSize } from './session-format';
import type { SessionUsage } from './session-usage';
import type { AgentStorage } from './storage';
import type { ChatSession } from './types';

/** Settings section. Keep selections tied to the snapshot the user reviewed. */
export class SessionManager {
  private readonly total: HTMLElement;
  private readonly open: HTMLButtonElement;
  private readonly cleanup: HTMLElement;
  private readonly list: HTMLElement;
  private readonly all: HTMLInputElement;
  private readonly summary: HTMLElement;
  private readonly remove: HTMLButtonElement;
  private usage?: SessionUsage;
  private request = 0;

  constructor(root: HTMLElement, private readonly storage: AgentStorage,
    private readonly currentId: () => string | undefined,
    private readonly onDelete: (sessions: ChatSession[]) => Promise<void>) {
    root.innerHTML = `
      <div class="gtag-sec-title">会话管理
        <button type="button" class="gtag-btn outline" data-act="cleanup" aria-expanded="false" disabled>清理会话</button>
      </div>
      <div data-role="session-total" role="status" title="会话和消息的 UTF-8 字节数，含附件信息及去重后的图片大小"></div>
      <div class="gtag-cleanup" hidden>
        <div class="gtag-cleanup-bar">
          <label class="gtag-check"><input type="checkbox" data-role="select-all">全选</label>
          <span class="gtag-note">按更新时间 · 最旧在前</span>
        </div>
        <div class="gtag-session-list" role="group" aria-label="选择要删除的会话"></div>
        <div class="gtag-note">每项含引用的图片。共享图片仅在所有引用会话都删除时释放。</div>
        <div data-role="cleanup-summary" role="status"></div>
        <div class="gtag-cleanup-bar">
          <button type="button" class="gtag-btn outline" data-act="cancel-cleanup">取消</button>
          <button type="button" class="gtag-btn outline danger" data-act="delete-selected" disabled>删除所选</button>
        </div>
      </div>
      <div class="gtag-row">
        <button type="button" class="gtag-btn outline" data-act="export-md" title="导出当前会话为 Markdown">导出 MD</button>
        <button type="button" class="gtag-btn outline" data-act="export-json" title="导出当前会话为 JSON 完整备份">导出 JSON</button>
        <button type="button" class="gtag-btn outline" data-act="import-json" title="导入 JSON 会话">导入 JSON</button>
      </div>`;
    this.total = root.querySelector('[data-role=session-total]')!;
    this.open = root.querySelector('[data-act=cleanup]')!;
    this.cleanup = root.querySelector('.gtag-cleanup')!;
    this.list = root.querySelector('.gtag-session-list')!;
    this.all = root.querySelector('[data-role=select-all]')!;
    this.summary = root.querySelector('[data-role=cleanup-summary]')!;
    this.remove = root.querySelector('[data-act=delete-selected]')!;
    this.open.onclick = () => this.cleanup.hidden ? this.showList() : this.cancel();
    root.querySelector<HTMLButtonElement>('[data-act=cancel-cleanup]')!.onclick = () => this.cancel();
    this.all.onchange = () => {
      for (const box of this.list.querySelectorAll('input')) box.checked = this.all.checked;
      this.updateSelection();
    };
    this.list.onchange = () => this.updateSelection();
    this.remove.onclick = () => void this.confirmRemoval();
  }

  private cancel(): void {
    this.cleanup.hidden = true;
    this.open.setAttribute('aria-expanded', 'false');
    this.list.replaceChildren();
    this.open.focus({ preventScroll: true });
  }

  reset(): void {
    this.request++;
    this.usage = undefined;
    this.open.disabled = true;
    if (!this.cleanup.hidden) this.cancel();
  }

  async refresh(busy: boolean): Promise<void> {
    this.reset();
    const request = this.request;
    this.total.textContent = '正在估算会话占用…';
    try {
      const usage = await this.storage.sessionUsage();
      if (request !== this.request) return;
      this.usage = usage;
      this.total.textContent = `全部 ${usage.rows.size} 个会话 · 约 ${formatSessionSize(usage.totalBytes)}${busy ? '（生成结束后可清理）' : ''}`;
      this.total.title = `${usage.totalBytes} B · 估算会话、消息、附件信息的 UTF-8 字节和去重后的图片大小`;
      this.open.disabled = busy || !usage.rows.size;
    } catch {
      if (request === this.request) this.total.textContent = '无法读取会话占用，请重新打开设置。';
    }
  }

  private showList(): void {
    if (!this.usage) return;
    const date = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'short', hour12: false });
    const rows = [...this.usage.rows.values()].sort((a, b) => a.session.updatedAt - b.session.updatedAt);
    for (const { session, bytes } of rows) {
      const row = document.createElement('label');
      row.className = 'gtag-session-row';
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.value = session.id;
      const name = document.createElement('span');
      name.className = 'gtag-session-row-title';
      name.title = name.textContent = session.title || '新对话';
      const details = document.createElement('span');
      details.className = 'gtag-note';
      const current = session.id === this.currentId() ? '当前 · ' : '';
      const time = session.updatedAt > 0 && Number.isFinite(new Date(session.updatedAt).getTime())
        ? date.format(session.updatedAt) : '时间未知';
      details.textContent = `${current}${time} · ${formatSessionSize(bytes)}`;
      row.append(box, name, details);
      this.list.append(row);
    }
    this.updateSelection();
    this.cleanup.hidden = false;
    this.open.setAttribute('aria-expanded', 'true');
    this.list.scrollTop = 0;
    this.all.focus({ preventScroll: true });
    this.cleanup.scrollIntoView({ block: 'nearest' });
  }

  private updateSelection(): Set<string> {
    const selected = new Set(Array.from(this.list.querySelectorAll<HTMLInputElement>('input:checked'), box => box.value));
    this.all.checked = selected.size === this.list.childElementCount;
    this.all.indeterminate = selected.size > 0 && !this.all.checked;
    this.remove.disabled = !selected.size;
    const size = formatSessionSize(this.usage!.reclaimableBytes(selected));
    this.summary.textContent = `已选 ${selected.size} 个 · 预计释放 ${size}`;
    return selected;
  }

  private async confirmRemoval(): Promise<void> {
    if (!this.usage) return;
    const selected = this.updateSelection();
    if (!selected.size) return;
    const current = selected.has(this.currentId() ?? '') ? '（含当前会话）' : '';
    if (!window.confirm(`永久删除 ${selected.size} 个会话${current}？\n${this.summary.textContent}\n所选会话的消息和不再被引用的图片将一并删除，无法撤销。`)) return;
    const sessions = Array.from(selected, id => this.usage!.rows.get(id)!.session);
    this.remove.disabled = true;
    try {
      await this.onDelete(sessions);
    } catch (error) {
      await this.refresh(false);
      this.total.textContent += ` · 清理失败：${error instanceof Error ? error.message : String(error)}`;
    }
  }
}
