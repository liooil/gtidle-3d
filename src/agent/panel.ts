import { fromPanel, message, mobilePanel, nativeExit, occupied, racing, registerPanel, unavailable, yieldOthers } from '../gtidle/navigation';
import { type GtIdleLiveBridge } from '../userscript/bridge';
import { DEFAULT_SETTINGS, loadSettings, saveSettings, SETTINGS_KEY, siteStore } from './config';
import { openPluginSettings } from '../gtidle/settings';
import { installAgentSettings } from './settings';
import { ChatScroll } from './chat-scroll';
import { formatCostCny, requestCostCny, sessionCostCny } from './cost';
import { LocalEmbeddings } from './embeddings';
import { recall } from './memory';
import { searchSource } from './retrieval';
import { formatSessionUpdatedAt } from './session-format';
import { SessionManager } from './session-manager';
import { GtosSnapshotManager } from './gtos';
import { requestDeepSeekStep } from './llm';
import { escapeHtml, renderAgentMarkdown } from './markdown';
import { LiveSourceIndexLoader } from './source-index';
import {
  AgentStorage,
  blobToDataUrl,
  compressImageToAttachment,
  formatSessionAsMarkdown,
} from './storage';
import { ICON } from './icons';
import { AGENT_CSS } from './styles';
import {
  buildCompactTurnContext,
  buildStaticSystemPrompt,
  executeAgentTool,
  getAgentToolDefinitions,
} from './tools';
import type {
  AgentSettings,
  AttachmentRecord,
  ChatSession,
  GtosApprovalDecision,
  GtosApprovalRequest,
  StoredMessage,
  ToolCallItem,
} from './types';

const QUICK_PROMPTS = [
  '分析当前维度的机器告警与电力/流体瓶颈',
  '帮我查一下当前版本 MV/HV 超频的实际规则',
  '帮我盘点当前存档里电池和发电机的配置',
  '列出当前维度可以用 GTOS 查找和优化的机器',
];

function triggerDownload(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function formatTime(ts: number): string {
  try {
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function formatRunDuration(ms: number): string {
  const totalSec = Math.max(1, Math.round(ms / 1000));
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  if (hours > 0) return `${hours}小时${minutes}分${seconds}秒`;
  if (minutes > 0) return `${minutes}分${seconds}秒`;
  return `${seconds}秒`;
}

function firstLineSnippet(text: string, maxLen = 76): string {
  const line = text.replace(/\s+/g, ' ').trim();
  if (!line) return '';
  return line.length > maxLen ? `${line.slice(0, maxLen)}…` : line;
}

function reasoningAtEnd(body: HTMLElement): boolean {
  return body.scrollHeight - body.scrollTop - body.clientHeight <= 1;
}

function prettyJson(raw: string): string {
  const text = String(raw ?? '').trim();
  if (!text) return '{}';
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

function formatArgsSnippet(raw: string, maxLen = 64): string {
  const text = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (!text || text === '{}') return '';
  return text.length > maxLen ? `${text.slice(0, maxLen)}…` : text;
}

const HISTORY_PAGE = 24;

interface TurnView {
  key: string;
  user: StoredMessage | null;
  items: StoredMessage[];
  startTime: number;
  endTime: number;
}

export class GtIdleAgentWidget {
  private bridge: GtIdleLiveBridge;
  private settings: AgentSettings;
  private storage: AgentStorage;
  private sourceLoader: LiveSourceIndexLoader;
  private snapshots = new GtosSnapshotManager(6);

  private panelEl!: HTMLDivElement;
  private messagesEl!: HTMLDivElement;
  private sessionSelectEl!: HTMLSelectElement;
  private sessionTitleEl!: HTMLSpanElement;
  private sessionTimeEl!: HTMLSpanElement;
  private sessionCostEl!: HTMLSpanElement;
  private sessionManager!: SessionManager;
  private sessionClock?: number;
  private usageTimer?: number;
  private readonly preferences: ReturnType<typeof installAgentSettings>;
  private liveStripEl!: HTMLDivElement;
  private liveStatusEl!: HTMLSpanElement;
  private rollbackBtnEl!: HTMLButtonElement;
  private sessionsOverlayEl!: HTMLDivElement;
  private pendingThumbsEl!: HTMLDivElement;
  private composerEl!: HTMLDivElement;
  private toBottomBtnEl!: HTMLButtonElement;
  private textareaEl!: HTMLTextAreaElement;
  private sendBtnEl!: HTMLButtonElement;
  private stopBtnEl!: HTMLButtonElement;
  private fallbackFabEl: HTMLButtonElement | null = null;
  private topbarObserver: MutationObserver | null = null;

  private isOpen = false;
  private isRunning = false;
  private abortController: AbortController | null = null;
  private sessions: ChatSession[] = [];
  private currentSession: ChatSession | null = null;
  private messages: StoredMessage[] = [];
  private pendingAttachments: AttachmentRecord[] = [];
  private thumbUrls = new Map<string, string>();
  private openTurnKeys = new Set<string>();
  private scroll!: ChatScroll;
  private sessionRevision = 0;
  private switching = false;
  private olderTurns: TurnView[] = [];

  private readonly lifetime = new AbortController();
  private readonly model = new LocalEmbeddings();
  private preparing = false;
  private observer?: ResizeObserver;
  private launcher?: HTMLElement;
  private get active(): boolean { return !this.lifetime.signal.aborted && (!this.mp || this.mp.isActive()) && !racing(this.bridge.Game); }
  private get embed() { return this.model.enabled ? (texts: string[]) => this.model.embed(texts) : undefined; }

  private siteWriteFailed = false;

  private configure(patch: Partial<AgentSettings>): boolean {
    const next = { ...this.settings, ...patch };
    if (this.mp) {
      this.applySettings(next);
      return true;
    }
    let saved: AgentSettings;
    try {
      // Retry pending page-only edits, including explicit clears. Otherwise
      // merge against durable storage so resize cannot resurrect another tab's key.
      saved = saveSettings(this.siteWriteFailed ? next : patch);
    } catch (error) {
      if (!siteStore) throw error;
      this.siteWriteFailed = true;
      this.applySettings(next);
      return false;
    }
    this.siteWriteFailed = false;
    this.applySettings(saved);
    return true;
  }

  dispose(): void {
    window.clearInterval(this.sessionClock);
    window.clearTimeout(this.usageTimer);
    this.sessionManager.reset();
    this.lifetime.abort();
    this.abortController?.abort();
    this.model.dispose();
    this.topbarObserver?.disconnect();
    this.observer?.disconnect();
    this.storage.close();
    this.settings.apiKey = '';
    this.launcher?.remove();
    this.fallbackFabEl?.remove();
    this.panelEl.remove();
    for (const url of this.thumbUrls.values()) URL.revokeObjectURL(url);
  }

  constructor(bridge: GtIdleLiveBridge, private readonly mp?: { scope: string; isActive(): boolean }) {
    this.bridge = bridge;
    this.settings = mp ? { ...DEFAULT_SETTINGS } : loadSettings();
    this.storage = new AgentStorage(mp?.scope);
    this.sourceLoader = new LiveSourceIndexLoader(
      () => this.bridge.EDITION?.version ?? 'unknown',
      {
        get: ver => this.storage.getSourceCache(ver),
        put: b => this.storage.putSourceCache(b),
      },
    );
    this.injectStyles();
    this.buildPanel();
    this.preferences = installAgentSettings(bridge, !!mp, this.storage, this.model,
      () => this.settings, patch => this.configure(patch), this.lifetime.signal);
    if (!mp) {
      const reload = () => {
        if (!this.active) return;
        this.siteWriteFailed = false;
        const next = loadSettings();
        if (next.apiKey !== this.settings.apiKey) this.preferences.resetKey();
        this.applySettings(next);
      };
      if (siteStore) window.addEventListener('storage', event => {
        if (event.key === SETTINGS_KEY || event.key === null) reload();
      }, {signal:this.lifetime.signal});
      else window.addEventListener('focus', reload, {signal:this.lifetime.signal});
    }
    this.mountTopbarEntry();
    const refreshViewport=()=>{
      const v=window.visualViewport;
      if (v && matchMedia(mobilePanel).matches) {
        this.panelEl.style.setProperty('--gtag-screen-height',v.height+'px');
        this.panelEl.style.setProperty('--gtag-screen-top',v.offsetTop+'px');
      }
    };
    refreshViewport();
    for (const event of ['resize','scroll']) window.visualViewport?.addEventListener(event,refreshViewport,{signal:this.lifetime.signal});
    this.bindGlobalHotkeys();
    registerPanel('agent',this.panelEl,()=>this.toggle(),()=>this.suspend(),this.lifetime.signal);
    void this.initSessions();
  }

  private injectStyles(): void {
    if (document.getElementById('gtag-styles')) return;
    const style = document.createElement('style');
    style.id = 'gtag-styles';
    style.textContent = AGENT_CSS;
    document.head.appendChild(style);
  }

  private mountTopbarEntry(): void {
    const tryInject = (): boolean => {
      const gtosBtn = document.querySelector('.gtos-launch');
      if (gtosBtn && gtosBtn.parentElement) {
        if (!gtosBtn.parentElement.querySelector('.gtag-launch-btn')) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'gtag-launch-btn';
          btn.title = '打开 GTIdle AI 助手 (DeepSeek) [F8]';
          btn.setAttribute('aria-keyshortcuts', 'F8');
          btn.innerHTML = `<span class="gtag-launch-ico">${ICON.sparkle}</span>AI`;
          btn.addEventListener('click', e => {
            e.stopPropagation();
            this.toggle();
          });
          gtosBtn.insertAdjacentElement('afterend', btn);
          this.launcher = btn;
        }
        if (this.fallbackFabEl) {
          this.fallbackFabEl.style.display = 'none';
        }
        return true;
      }
      return false;
    };

    if (!tryInject()) {
      const fab = document.createElement('button');
      fab.type = 'button';
      fab.className = 'gtag-fab-fallback';
      fab.innerHTML = `<span class="gtag-launch-ico">${ICON.sparkle}</span>AI 助手 <kbd>F8</kbd>`;
      fab.addEventListener('click', () => this.toggle());
      document.body.appendChild(fab);
      this.fallbackFabEl = fab;
    }

    this.topbarObserver = new MutationObserver(() => {
      tryInject();
    });
    this.topbarObserver.observe(document.body, { childList: true, subtree: true });
  }

  private bindGlobalHotkeys(): void {
    window.addEventListener('keydown', e => {
      if (e.defaultPrevented || (e.key==='Escape' && document.querySelector('#gt3d-popover:not([hidden])')) || e.isComposing || e.repeat || document.querySelector('dialog[open]')) return;
      if (e.key === 'F8' && !occupied() && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        this.toggle();
        return;
      }
      if (e.key === 'Escape' && this.isOpen) {
        const active = document.activeElement;
        if ((active && this.panelEl.contains(active)) || !occupied()) {
          e.stopPropagation();
          if (this.sessionsOverlayEl.classList.contains('open')) this.setSessionsOpen(false);
          else this.close();
        }
      }
    }, { capture: true, signal: this.lifetime.signal });
  }

  private chipTargets=new WeakMap<HTMLElement,{state:unknown;type:unknown;dim:unknown;historical:boolean}>();
  private liveReplies=new Set<string>();
  private pausedAt?: { scroll:number; focus:HTMLElement|null };
  private suspend() {
    if (!this.isOpen) return;
    this.pausedAt={scroll:this.panelEl.querySelector(".gtag-messages")!.scrollTop,focus:document.activeElement as HTMLElement};
    this.panelEl.dataset.paused='true';
    this.panelEl.classList.remove('open');
    this.isOpen=false;
    clearInterval(this.sessionClock);
  }

  open(): void {
    if (!this.active || unavailable(this.bridge.Game) || (!this.pausedAt && occupied()) || !yieldOthers('agent')) return;
    if (this.pausedAt) {
      const {scroll,focus}=this.pausedAt;
      this.pausedAt=undefined;
      delete this.panelEl.dataset.paused;
      this.isOpen=true;
      this.panelEl.classList.add('open');
      this.panelEl.querySelector(".gtag-messages")!.scrollTop=scroll;
      this.updateSessionTimes();
      this.sessionClock=window.setInterval(()=>this.updateSessionTimes(),30000);
      if (focus && this.panelEl.contains(focus) && !focus.matches('input,textarea')) focus.focus({preventScroll:true});
      return;
    }
    this.isOpen = true;
    this.panelEl.classList.add('open');
    this.scroll.follow();
    this.updateSessionTimes();
    window.clearInterval(this.sessionClock);
    this.sessionClock = window.setInterval(() => this.updateSessionTimes(), 30_000);
    this.updateStatusBar();
    setTimeout(() => {
      if (!this.isOpen) return;
      if (this.sessionsOverlayEl.classList.contains('open')) this.setSessionsOpen(true);
      else this.textareaEl.focus();
    }, 40);
  }

  close(): void {
    if (this.panelEl.querySelector('.gtag-approval-card button:not(:disabled)')) return message('请先处理待确认命令');
    this.isOpen = false;
    window.clearInterval(this.sessionClock);
    this.setSessionsOpen(false);
    this.panelEl.classList.remove('open');
  }

  toggle(): void {
    if (this.isOpen) this.close();
    else this.open();
  }

  private setSessionsOpen(open: boolean): void {
    const trigger = this.panelEl.querySelector<HTMLButtonElement>('[data-act=sessions]')!;
    const restore = !open && this.isOpen && this.sessionsOverlayEl.contains(document.activeElement);
    this.sessionsOverlayEl.classList.toggle('open', open);
    trigger.classList.toggle('active', open);
    trigger.setAttribute('aria-expanded', String(open));
    if (open) {
      this.refreshSessionUsage();
      this.panelEl.querySelector<HTMLElement>('[data-act=close-sessions]')?.focus();
    } else {
      this.sessionManager.reset();
      if (restore) trigger.focus();
    }
  }

  private refreshSessionUsage(): void {
    window.clearTimeout(this.usageTimer);
    this.usageTimer = undefined;
    if (this.active && this.isOpen && this.sessionsOverlayEl.classList.contains('open')) {
      void this.sessionManager.refresh(this.preparing || this.isRunning || !this.currentSession);
    }
  }

  private buildPanel(): void {
    const panel = document.createElement('div');
    panel.className = 'gtag-panel';
    if (!this.settings.panelDocked) panel.classList.add('floating');
    panel.style.width = `${this.settings.panelWidth}px`;

    panel.innerHTML = `
      <div class="gtag-resizer" title="拖拽调整宽度"></div>
      <div class="gtag-head">
        <div class="gtag-identity">
          <div class="gtag-brand" title="GTIdle AI 助手"><span class="gtag-brand-mark">${ICON.sparkle}</span><span>GTIdle</span><span class="gtag-brand-sub">AI</span></div>
          <span class="gtag-session-cost" data-role="session-cost" title="按 DeepSeek 官方峰谷价估算，实际以账单为准">本会话 ¥0.0000</span>
        </div>
        <div class="gtag-session-picker">
          <span class="gtag-session-title" aria-hidden="true"></span>
          <span class="gtag-session-time" aria-hidden="true"></span>
          ${ICON.chevronDown}
          <select class="gtag-session-sel" data-role="session-select" aria-label="切换历史会话" title="切换历史会话"></select>
        </div>
        <div class="gtag-head-actions">
          <button type="button" class="gtag-icon-btn" data-act="new-session" title="新建会话（当前会话自动保留）">${ICON.plus}</button>
          <button type="button" class="gtag-icon-btn" data-act="sessions" aria-label="会话管理" title="会话管理" aria-expanded="false">${ICON.sessions}</button>
          <button type="button" class="gtag-icon-btn" data-act="open-settings" aria-label="前往插件设置" title="前往游戏设置 → 插件">${ICON.settings}</button>
          <button type="button" class="gtag-icon-btn" data-act="close" title="关闭 [F8]">${ICON.close}</button>
        </div>
      </div>
      <div class="gtag-body-wrap">
        <div class="gtag-live-strip" data-role="live-strip">
          <span class="gtag-live-status" data-role="live-status"></span>
          <button type="button" class="gtag-btn warn gtag-rollback-btn" data-act="rollback" style="display:none;" title="回滚最近一次 GTOS 写操作前的存档快照">${ICON.rollback}<span>回滚快照</span></button>
        </div>
        <button class="gtag-btn gtag-key-guide" type="button" data-act="open-settings" ${this.settings.apiKey ? 'hidden' : ''}>未配置 Key，可直接本地查 · 前往设置</button>
        <div class="gtag-sessions-overlay" data-role="sessions-overlay">
          <div class="gtag-sessions-card">
            <div class="gtag-sessions-head">
              <strong>会话管理</strong>
              <button type="button" class="gtag-icon-btn" data-act="close-sessions" aria-label="关闭会话管理">${ICON.close}</button>
            </div>
            <div class="gtag-sessions-sec gtag-session-manager"></div>
          </div>
        </div>
        <div class="gtag-messages" data-role="messages" tabindex="0">
          <div class="gtag-transcript"></div>
        </div>
        <div class="gtag-composer" data-role="composer">
          <div class="gtag-att-thumbs" data-role="pending-thumbs"></div>
          <textarea class="gtag-textarea" rows="1" data-role="textarea" placeholder="问配方、算缺口，或输入 /查 关键词…"></textarea>
          <div class="gtag-composer-actions">
            <div class="gtag-composer-actions-left">
              <button type="button" class="gtag-round-btn" data-act="pick-image" title="上传图片（PNG/JPEG/WebP/GIF）">${ICON.image}</button>
              <button type="button" class="gtag-round-btn" data-act="capture-3d" title="截取当前 3D 工厂画面（或页面可见画布）">${ICON.camera}</button>
              <input type="file" accept="image/*" multiple style="display:none" data-role="image-input" />
              <input type="file" accept=".json,application/json" style="display:none" data-role="json-input" />
            </div>
            <div class="gtag-composer-actions-right">
              <button type="button" class="gtag-round-btn gtag-stop-btn" data-act="stop" style="display:none;" title="停止生成">${ICON.stop}</button>
              <button type="button" class="gtag-send-btn" data-act="send" title="发送（Enter）">${ICON.send}</button>
            </div>
          </div>
        </div>
        <button type="button" class="gtag-to-bottom" data-act="to-bottom" title="回到底部" style="display:none;">${ICON.chevronDown}</button>
      </div>
    `;

    document.body.appendChild(panel);
    this.panelEl = panel;
    this.messagesEl = panel.querySelector('.gtag-transcript')!;
    this.sessionSelectEl = panel.querySelector('[data-role="session-select"]')!;
    this.sessionTitleEl = panel.querySelector('.gtag-session-title')!;
    this.sessionTimeEl = panel.querySelector('.gtag-session-time')!;
    this.sessionCostEl = panel.querySelector('[data-role="session-cost"]')!;
    this.liveStripEl = panel.querySelector('[data-role="live-strip"]')!;
    this.liveStatusEl = panel.querySelector('[data-role="live-status"]')!;
    this.rollbackBtnEl = panel.querySelector('[data-act="rollback"]')!;
    this.sessionsOverlayEl = panel.querySelector('[data-role="sessions-overlay"]')!;
    this.sessionManager = new SessionManager(panel.querySelector('.gtag-session-manager')!, this.storage,
      () => this.currentSession?.id, selected => this.handleDeleteSessions(selected));
    this.pendingThumbsEl = panel.querySelector('[data-role="pending-thumbs"]')!;
    this.composerEl = panel.querySelector('[data-role="composer"]')!;
    this.toBottomBtnEl = panel.querySelector('[data-act="to-bottom"]')!;
    this.textareaEl = panel.querySelector('[data-role="textarea"]')!;
    this.sendBtnEl = panel.querySelector('[data-act="send"]')!;
    this.sendBtnEl.insertAdjacentHTML('beforebegin', '<button type="button" class="gtag-btn" data-act="lookup" title="只查本地游戏数据与源码，无需 Key">本地查</button>');
    this.stopBtnEl = panel.querySelector('[data-act="stop"]')!;

    this.scroll = new ChatScroll(panel.querySelector('[data-role="messages"]')!, this.messagesEl,
      this.toBottomBtnEl, () => void this.loadOlder(), this.lifetime.signal);
    this.bindPanelEvents();
    this.bindResizeAndDrag();
    this.bindToBottomButton();
  }

  private bindToBottomButton(): void {
    const place = () => {
      const h = this.composerEl?.offsetHeight ?? 0;
      if (this.toBottomBtnEl) this.toBottomBtnEl.style.bottom = `${h + 16}px`;
    };
    if (typeof ResizeObserver !== 'undefined') {
      this.observer = new ResizeObserver(place);
      this.observer.observe(this.composerEl);
    }
    place();
  }

  private bindPanelEvents(): void {
    const panel = this.panelEl;
    const imageInput = panel.querySelector('[data-role="image-input"]') as HTMLInputElement;
    const jsonInput = panel.querySelector('[data-role="json-input"]') as HTMLInputElement;
    const composer = this.composerEl;
    panel.addEventListener('click', e => {
      const target = e.target as HTMLElement;
      if (target === this.sessionsOverlayEl) {
        this.setSessionsOpen(false);
        return;
      }
      const copyBtn = target.closest('[data-gtag-copy]') as HTMLElement | null;
      if (copyBtn) {
        const text = copyBtn.dataset.gtagCopy ?? '';
        const done = () => {
          copyBtn.innerHTML = ICON.check;
          window.setTimeout(() => { copyBtn.innerHTML = ICON.copy; }, 1200);
        };
        if (navigator.clipboard?.writeText) {
          void navigator.clipboard.writeText(text).then(done).catch(() => {});
        } else {
          done();
        }
        return;
      }
      const turnToggle = target.closest('[data-gtag-turn-toggle]') as HTMLElement | null;
      if (turnToggle) {
        const turnEl = turnToggle.closest('.gtag-turn');
        if (turnEl) {
          const open = turnEl.classList.toggle('open');
          turnToggle.setAttribute('aria-expanded', String(open));
          const key = turnToggle.dataset.turnKey ?? '';
          if (key) {
            if (open) this.openTurnKeys.add(key);
            else this.openTurnKeys.delete(key);
          }
        }
        return;
      }
      const toggleEl = target.closest('[data-gtag-toggle]') as HTMLElement | null;
      if (toggleEl) {
        const box = toggleEl.closest('.gtag-disclosure');
        if (box) {
          // A live reasoning pane follows on first reveal. Remember an inner
          // reader's position when either the row or its group is closed.
          const liveBody = box.closest('.gtag-live')
            ? box.querySelector<HTMLElement>('[data-streaming] .gtag-think-body') : null;
          if (liveBody && !liveBody.closest('.gtag-disclosure:not(.open)')) {
            liveBody.toggleAttribute('data-paused', !reasoningAtEnd(liveBody));
          }
          const open = box.classList.toggle('open');
          toggleEl.setAttribute('aria-expanded', String(open));
          if (open && liveBody && !liveBody.hasAttribute('data-paused') && !liveBody.closest('.gtag-disclosure:not(.open)')) {
            liveBody.scrollTop = liveBody.scrollHeight;
          }
        }
        return;
      }
      const nodeChip = target.closest('[data-gtag-node]') as HTMLElement | null;
      if (nodeChip) {
        const nodeId = nodeChip.dataset.gtagNode;
        if (nodeId) {
          const expected=this.chipTargets.get(nodeChip);
          const n=this.bridge.Game.node(nodeId);
          if (expected && (expected.state!==this.bridge.Game.state || expected.type!==n?.type || expected.dim!==n?.dim))
            return message('目标不存在或已变化，请重新核对');
          if (expected?.historical && n && !window.confirm('历史对话中的编号可能已被其他存档使用。在当前存档查看 '+nodeId+' 吗？')) return;
          this.locateNode(nodeId);
        }
        return;
      }
      const itemChip = target.closest('[data-gtag-item]') as HTMLElement | null;
      if (itemChip) {
        const itemId = itemChip.dataset.gtagItem;
        if (itemId) this.openCatalogItem(itemId);
        return;
      }
      const quickBtn = target.closest('[data-quick-prompt]') as HTMLElement | null;
      if (quickBtn?.dataset.quickPrompt) {
        this.textareaEl.value = quickBtn.dataset.quickPrompt;
        void this.handleSend();
        return;
      }

      const actBtn = target.closest('[data-act]') as HTMLElement | null;
      if (!actBtn) return;
      switch (actBtn.dataset.act) {
        case 'close': this.close(); break;
        case 'sessions': this.setSessionsOpen(!this.sessionsOverlayEl.classList.contains('open')); break;
        case 'close-sessions': this.setSessionsOpen(false); break;
        case 'open-settings': openPluginSettings(this.bridge, 'agent'); break;
        case 'lookup': void this.lookup(this.textareaEl.value); break;
        case 'new-session': void this.createAndSwitchSession(); break;
        case 'export-md': void this.handleExportMarkdown(); break;
        case 'export-json': void this.handleExportJson(); break;
        case 'import-json': jsonInput.click(); break;
        case 'pick-image': imageInput.click(); break;
        case 'capture-3d': void this.handleCaptureCanvas(); break;
        case 'send': void this.handleSend(); break;
        case 'stop': this.abortController?.abort(); break;
        case 'rollback': this.handleRollbackSnapshot(); break;
        case 'to-bottom': this.scroll.follow(); break;
        case 'older': void this.loadOlder(); break;
      }
    });

    this.sessionSelectEl.addEventListener('pointerdown', () => this.updateSessionTimes());
    this.sessionSelectEl.addEventListener('change', () => {
      const id = this.sessionSelectEl.value;
      if (id) void this.switchSession(id);
    });

    this.textareaEl.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        void this.handleSend();
      }
    });

    const autoGrowTextarea = () => {
      this.textareaEl.style.height = 'auto';
      this.textareaEl.style.height = `${Math.min(150, Math.max(36, this.textareaEl.scrollHeight))}px`;
    };
    this.textareaEl.addEventListener('input', autoGrowTextarea);

    // Paste images directly into composer
    this.textareaEl.addEventListener('paste', e => {
      const items = Array.from(e.clipboardData?.items ?? []);
      const imgFiles = items
        .filter(it => it.type.startsWith('image/'))
        .map(it => it.getAsFile())
        .filter((f): f is File => Boolean(f));
      if (imgFiles.length) {
        e.preventDefault();
        void this.addPendingImages(imgFiles);
      }
    });

    // Drag & drop images onto composer
    composer.addEventListener('dragover', e => {
      e.preventDefault();
      composer.classList.add('dragover');
    });
    composer.addEventListener('dragleave', () => composer.classList.remove('dragover'));
    composer.addEventListener('drop', e => {
      e.preventDefault();
      composer.classList.remove('dragover');
      const files = Array.from(e.dataTransfer?.files ?? []).filter(f => f.type.startsWith('image/'));
      if (files.length) void this.addPendingImages(files);
    });

    imageInput.addEventListener('change', () => {
      const files = Array.from(imageInput.files ?? []);
      imageInput.value = '';
      if (files.length) void this.addPendingImages(files);
    });

    jsonInput.addEventListener('change', () => {
      const file = jsonInput.files?.[0];
      jsonInput.value = '';
      if (file) void this.handleImportJson(file);
    });
  }

  private bindResizeAndDrag(): void {
    const resizer = this.panelEl.querySelector('.gtag-resizer') as HTMLElement;
    resizer.addEventListener('pointerdown', e => {
      if (!this.settings.panelDocked) return;
      e.preventDefault();
      const startX = e.clientX;
      const startW = this.panelEl.getBoundingClientRect().width;
      const onMove = (ev: PointerEvent) => {
        const nextW = Math.max(340, Math.min(860, Math.round(startW + (startX - ev.clientX))));
        this.panelEl.style.width = `${nextW}px`;
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        const w = Math.round(this.panelEl.getBoundingClientRect().width);
        try {
          if (!this.configure({panelWidth: w})) message('窗口宽度仅本页有效');
        }
        catch { this.applySettings(this.settings); message('无法保存窗口宽度'); }
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });

    const head = this.panelEl.querySelector('.gtag-head') as HTMLElement;
    head.addEventListener('pointerdown', e => {
      if (this.settings.panelDocked || matchMedia(mobilePanel).matches) return;
      if ((e.target as HTMLElement).closest('button,input,select')) return;
      e.preventDefault();
      const rect = this.panelEl.getBoundingClientRect();
      const offsetX = e.clientX - rect.left;
      const offsetY = e.clientY - rect.top;
      this.panelEl.style.right = 'auto';
      this.panelEl.style.left = `${rect.left}px`;
      this.panelEl.style.top = `${rect.top}px`;
      const onMove = (ev: PointerEvent) => {
        const x = Math.max(8, Math.min(window.innerWidth - 120, ev.clientX - offsetX));
        const y = Math.max(8, Math.min(window.innerHeight - 80, ev.clientY - offsetY));
        this.panelEl.style.left = `${x}px`;
        this.panelEl.style.top = `${y}px`;
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });
  }

  private applySettings(next: AgentSettings): void {
    this.settings = next;
    this.panelEl.classList.toggle('floating', !next.panelDocked);
    this.panelEl.style.width = next.panelWidth + 'px';
    if (next.panelDocked) {
      this.panelEl.style.left = '';
      this.panelEl.style.top = '';
      this.panelEl.style.right = '0';
    }
    this.panelEl.querySelector<HTMLElement>('.gtag-key-guide')!.hidden = !!next.apiKey;
    this.preferences.refresh();
    this.updateStatusBar();
  }

  private async initSessions(): Promise<void> {
    try {
      this.sessions = await this.storage.listSessions();
      if (!this.sessions.length) {
        const s = await this.storage.createSession('新对话', this.bridge.EDITION?.version);
        this.sessions = [s];
      }
      await this.switchSession(this.sessions[0].id);
    } catch (e) {
      console.error('[GTIdle Agent] IndexedDB init failed:', e);
    }
  }

  private renderSessionCost(amount: number): void {
    this.sessionCostEl.textContent = `本会话 ${formatCostCny(amount)}`;
  }

  private renderSessionSelect(): void {
    this.currentSession = this.sessions.find(s => s.id === this.currentSession?.id) ?? this.currentSession;
    this.renderSessionCost(sessionCostCny(this.messages));
    this.sessionSelectEl.replaceChildren(...this.sessions.map(s => new Option('', s.id)));
    if (this.currentSession) {
      this.sessionSelectEl.value = this.currentSession.id;
    }
    this.updateSessionTimes();
    if (!this.preparing) this.refreshSessionUsage();
  }

  private updateSessionTimes(): void {
    const now = Date.now();
    this.sessions.forEach((session, i) => {
      const option = this.sessionSelectEl.options[i];
      if (!option) return;
      const time = formatSessionUpdatedAt(session.updatedAt, now);
      const title = session.title || '新对话';
      const label = time ? `${title} · ${time}` : title;
      if (option.textContent !== label) option.textContent = label;
      if (option.selected) {
        this.sessionSelectEl.title = `切换历史会话 · ${label}`;
        this.sessionTitleEl.textContent = title;
        this.sessionTimeEl.textContent = time;
      }
    });
  }

  private async createAndSwitchSession(): Promise<void> {
    if (this.isRunning || this.preparing) return;
    const s = await this.storage.createSession('新对话', this.bridge.EDITION?.version);
    this.sessions = await this.storage.listSessions();
    await this.switchSession(s.id);
  }

  private async switchSession(sessionId: string): Promise<void> {
    if (this.isRunning || this.preparing) return;
    const revision = ++this.sessionRevision;
    this.switching = true;
    try {
      const session = this.sessions.find(s => s.id === sessionId) ?? null;
      const messages = session ? await this.storage.getMessages(sessionId) : [];
      if (!this.active || revision !== this.sessionRevision) return;
      const turns = this.buildTurns(messages);
      const recent = turns.splice(-HISTORY_PAGE);
      const transcript = await this.renderPage(recent, revision);
      if (!this.active || revision !== this.sessionRevision) return;
      this.currentSession = session;
      this.messages = messages;
      this.olderTurns = turns;
      this.renderSessionSelect();
      this.showHistory(transcript);
      this.updateStatusBar();
      this.scroll.follow();
    } finally {
      if (revision === this.sessionRevision) this.switching = false;
    }
  }

  private async handleDeleteSessions(selected: ChatSession[]): Promise<void> {
    if (!this.active || this.preparing || this.isRunning) throw new Error('请等待本次生成结束。');
    this.panelEl.inert = true;
    try {
      this.sessions = await this.storage.deleteSessions(selected, this.bridge.EDITION?.version);
      if (!this.active) return;
      const retained = this.sessions.find(s => s.id === this.currentSession?.id);
      if (retained) {
        this.currentSession = retained;
        this.renderSessionSelect();
      } else {
        await this.switchSession(this.sessions[0].id);
      }
    } finally {
      this.panelEl.inert = false;
    }
  }

  private async handleExportMarkdown(): Promise<void> {
    if (!this.currentSession) return;
    const md = formatSessionAsMarkdown(this.currentSession, this.messages);
    const safeTitle = (this.currentSession.title || 'session').replace(/[\\/:*?"<>|]+/g, '_');
    triggerDownload(`gtidle-agent-${safeTitle}.md`, md, 'text/markdown;charset=utf-8');
  }

  private async handleExportJson(): Promise<void> {
    if (!this.currentSession) return;
    const bundle = await this.storage.exportSessionJson(this.currentSession.id);
    const safeTitle = (this.currentSession.title || 'session').replace(/[\\/:*?"<>|]+/g, '_');
    triggerDownload(`gtidle-agent-${safeTitle}.json`, JSON.stringify(bundle, null, 2), 'application/json;charset=utf-8');
  }

  private async handleImportJson(file: File): Promise<void> {
    try {
      const text = await file.text();
      const imported = await this.storage.importSessionJson(text);
      this.sessions = await this.storage.listSessions();
      await this.switchSession(imported.id);
      this.bridge.notify?.(`已导入会话：${imported.title}`);
    } catch (e) {
      this.appendSystemNotice(`导入失败：${e instanceof Error ? e.message : String(e)}`, true);
    }
  }

  private async addPendingImages(files: Blob[]): Promise<void> {
    for (const f of files) {
      try {
        const name = f instanceof File ? f.name : 'screenshot.webp';
        const rec = await compressImageToAttachment(f, name);
        this.pendingAttachments.push(rec);
      } catch (e) {
        this.appendSystemNotice(`图片处理失败：${e instanceof Error ? e.message : String(e)}`, true);
      }
    }
    this.renderPendingThumbs();
  }

  private async handleCaptureCanvas(): Promise<void> {
    // Prefer open 3D factory WebGL canvas if present, otherwise any visible canvas
    const canvases = Array.from(document.querySelectorAll('canvas')) as HTMLCanvasElement[];
    const target = canvases.find(c => c.closest('.gt3d-shell.open') && c.width > 0 && c.height > 0)
      ?? canvases.find(c => c.width > 120 && c.height > 120 && c.offsetParent !== null);
    if (!target) {
      this.appendSystemNotice('当前未检测到可截取的画布（可先按 F9 打开 3D 视图，或直接 Ctrl+V 粘贴截图）。', false);
      return;
    }
    try {
      const blob = await new Promise<Blob | null>(resolve => target.toBlob(resolve, 'image/webp', 0.88));
      if (!blob) throw new Error('画布导出为空（WebGL 缓冲区可能未开启 preserveDrawingBuffer）');
      await this.addPendingImages([blob]);
    } catch (e) {
      this.appendSystemNotice(`截取画布失败：${e instanceof Error ? e.message : String(e)}。你可以用系统截图后直接 Ctrl+V 粘贴。`, true);
    }
  }

  private renderPendingThumbs(): void {
    this.pendingThumbsEl.innerHTML = '';
    for (const att of this.pendingAttachments) {
      const wrap = document.createElement('div');
      wrap.className = 'gtag-att-thumb';
      const url = this.getBlobUrl(att.id, att.blob);
      const img = document.createElement('img');
      img.src = url;
      img.title = `${att.name ?? '图片'} (${att.width}×${att.height}, ${(att.size / 1024).toFixed(0)}KB)`;
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'gtag-att-del';
      del.textContent = '×';
      del.addEventListener('click', () => {
        this.pendingAttachments = this.pendingAttachments.filter(x => x.id !== att.id);
        this.renderPendingThumbs();
      });
      wrap.append(img, del);
      this.pendingThumbsEl.appendChild(wrap);
    }
  }

  private getBlobUrl(id: string, blob: Blob): string {
    let url = this.thumbUrls.get(id);
    if (!url) {
      url = URL.createObjectURL(blob);
      this.thumbUrls.set(id, url);
    }
    return url;
  }

  private getKnownEntitySets(): { nodes: Set<string>; items: Set<string> } {
    const nodes = new Set<string>();
    const st = this.bridge.Game.state;
    for (const d of st.devices ?? []) nodes.add(d.id);
    for (const c of st.containers ?? []) nodes.add(c.id);
    const items = new Set<string>(Object.keys(this.bridge.ITEMS ?? {}));
    return { nodes, items };
  }

  private locateNode(nodeId: string): void {
    if (!this.active) return;
    void fromPanel(this.bridge,'agent',nodeId,()=>{
      if (matchMedia(mobilePanel).matches) this.suspend();
    },()=>{if(this.pausedAt)this.open();},this.lifetime.signal);
  }

  private openCatalogItem(itemId: string): void {
    if (typeof this.bridge.selectCatalogItem === 'function') {
      if (!this.active || unavailable(this.bridge.Game) || !nativeExit()) return message('请先完成当前操作');
      this.suspend();
      this.bridge.selectCatalogItem(itemId, 'makes');
      this.bridge.render?.();
    }
  }

  private handleRollbackSnapshot(): void {
    const snap = this.snapshots.latest();
    if (!snap) return;
    if (!window.confirm(`确定回滚到「${snap.reason}」执行前的存档状态吗？\n（${snap.commands.join(' ; ')}）`)) return;
    const res = this.snapshots.rollback(this.bridge, snap.id);
    this.updateRollbackButton();
    this.appendSystemNotice(res.msg, !res.ok);
  }

  private updateRollbackButton(): void {
    this.updateStatusBar();
  }

  private updateStatusBar(): void {
    const count = this.snapshots.list().length;
    this.rollbackBtnEl.style.display = count > 0 ? 'inline-flex' : 'none';
    this.rollbackBtnEl.innerHTML = `${ICON.rollback}<span>${count > 1 ? `回滚 (${count})` : '回滚快照'}</span>`;
    this.liveStripEl.classList.toggle('show', count > 0);
    if (count > 0) {
      const ver = this.bridge.EDITION?.version ?? 'unknown';
      const dim = this.bridge.ui?.dim ?? 'overworld';
      this.liveStatusEl.textContent = `v${ver} · ${dim} · 已有 ${count} 个执行前快照`;
    } else {
      this.liveStatusEl.textContent = '';
    }
  }

  private buildDisclosure(opts: {
    title: string;
    summary?: string;
    icon?: string;
    body: Node;
    open?: boolean;
    streaming?: boolean;
    className?: string;
  }): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = `gtag-disclosure${opts.className ? ` ${opts.className}` : ''}`;
    if (opts.open) wrap.classList.add('open');
    if (opts.streaming) wrap.dataset.streaming = 'true';
    const head = document.createElement('button');
    head.type = 'button';
    head.className = 'gtag-disc-head';
    head.dataset.gtagToggle = '';
    head.setAttribute('aria-expanded', String(Boolean(opts.open)));
    head.innerHTML = `<span class="gtag-disc-icon">${opts.icon ?? ICON.tool}</span><span class="gtag-disc-title">${escapeHtml(opts.title)}</span>${opts.summary !== undefined ? `<span class="gtag-disc-dot"></span><span class="gtag-disc-summary">${escapeHtml(opts.summary)}</span>` : ''}<span class="gtag-disc-chevron">${ICON.chevron}</span>`;
    const body = document.createElement('div');
    body.className = 'gtag-disc-body';
    const inner = document.createElement('div');
    inner.className = 'gtag-disc-inner';
    inner.appendChild(opts.body);
    body.appendChild(inner);
    wrap.append(head, body);
    return wrap;
  }

  private buildTurns(messages: StoredMessage[]): TurnView[] {
    const turns: TurnView[] = [];
    let current: TurnView | null = null;
    for (const msg of messages) {
      if (msg.role === 'user') {
        current = { key: msg.id, user: msg, items: [], startTime: msg.createdAt, endTime: msg.createdAt };
        turns.push(current);
        continue;
      }
      if (!current) {
        current = { key: msg.id, user: null, items: [], startTime: msg.createdAt, endTime: msg.createdAt };
        turns.push(current);
      }
      current.items.push(msg);
      current.endTime = Math.max(current.endTime, msg.createdAt);
    }
    return turns;
  }

  private async buildUserMessage(msg: StoredMessage): Promise<HTMLElement> {
    const wrap = document.createElement('div');
    wrap.className = 'gtag-msg user';
    if (msg.attachmentIds?.length) {
      const thumbs = document.createElement('div');
      thumbs.className = 'gtag-att-thumbs';
      for (const aid of msg.attachmentIds) {
        const rec = await this.storage.getAttachment(aid);
        if (!this.active) break;
        if (!rec) continue;
        const box = document.createElement('div');
        box.className = 'gtag-att-thumb';
        const img = document.createElement('img');
        img.src = this.getBlobUrl(rec.id, rec.blob);
        img.addEventListener('click', () => window.open(img.src, '_blank'));
        box.appendChild(img);
        thumbs.appendChild(box);
      }
      if (thumbs.childElementCount > 0) wrap.appendChild(thumbs);
    }
    const bubble = document.createElement('div');
    bubble.className = 'gtag-bubble';
    bubble.textContent = msg.content || '(图片)';
    wrap.appendChild(bubble);
    const actions = document.createElement('div');
    actions.className = 'gtag-user-actions';
    const time = document.createElement('span');
    time.textContent = formatTime(msg.createdAt);
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'gtag-copy-btn';
    copy.dataset.gtagCopy = msg.content || '';
    copy.title = '复制';
    copy.setAttribute('aria-label', '复制消息');
    copy.innerHTML = ICON.copy;
    actions.append(time, copy);
    wrap.appendChild(actions);
    return wrap;
  }

  private buildReasoningRow(streaming: boolean) {
    const body = document.createElement('div');
    body.className = 'gtag-think-body';
    const row = this.buildDisclosure({
      title: '思考',
      summary: '',
      streaming,
      icon: ICON.sparkle,
      body,
      className: 'gtag-process',
    });
    const summary = row.querySelector('.gtag-disc-summary')!;
    return { row, body, summary };
  }

  private buildToolCallsRow(calls: ToolCallItem[], results: Array<StoredMessage | undefined>, pending = false): HTMLElement {
    const body = document.createElement('div');
    body.className = 'gtag-tool-calls-detail';
    calls.forEach((tc, idx) => {
      const res = results[idx];
      const block = document.createElement('div');
      block.className = 'gtag-tool-call';
      const head = document.createElement('div');
      head.className = 'gtag-tool-call-head';
      const name = document.createElement('span');
      name.className = 'gtag-tool-call-name';
      name.textContent = tc.function.name;
      const status = document.createElement('span');
      status.className = 'gtag-tool-call-status';
      status.textContent = res ? `${res.content.length} 字符返回` : pending ? '等待返回' : '未收到结果';
      head.append(name, status);
      block.appendChild(head);
      const argsCap = document.createElement('div');
      argsCap.className = 'gtag-tool-caption';
      argsCap.textContent = '参数';
      block.appendChild(argsCap);
      const argsPre = document.createElement('pre');
      argsPre.className = 'gtag-tool-pre';
      argsPre.textContent = prettyJson(tc.function.arguments);
      block.appendChild(argsPre);
      if (res) {
        const resCap = document.createElement('div');
        resCap.className = 'gtag-tool-caption';
        resCap.textContent = '返回';
        block.appendChild(resCap);
        const resPre = document.createElement('pre');
        resPre.className = 'gtag-tool-pre';
        resPre.textContent = res.content.length > 4000 ? `${res.content.slice(0, 4000)}\n…(已截断显示)` : res.content;
        block.appendChild(resPre);
      }
      body.appendChild(block);
    });
    const countLabel = calls.length > 1 ? `工具调用 ×${calls.length}` : '工具调用';
    const uniqueNames = [...new Set(calls.map(c => c.function.name))];
    const summary = calls.length === 1
      ? `${calls[0].function.name}${formatArgsSnippet(calls[0].function.arguments) ? ` · ${formatArgsSnippet(calls[0].function.arguments)}` : ''}`
      : uniqueNames.join('、');
    return this.buildDisclosure({
      title: countLabel,
      summary,
      icon: ICON.tool,
      body,
      className: 'gtag-process',
    });
  }

  private buildStandaloneToolResultRow(msg: StoredMessage): HTMLElement {
    const pre = document.createElement('pre');
    pre.className = 'gtag-tool-pre';
    pre.textContent = msg.content.length > 4000 ? `${msg.content.slice(0, 4000)}\n…(已截断显示)` : msg.content;
    return this.buildDisclosure({
      title: '工具返回',
      summary: `${msg.tool_name || msg.tool_call_id || 'tool'} · ${msg.content.length} 字符`,
      icon: ICON.toolReturn,
      body: pre,
      className: 'gtag-process',
    });
  }

  private describeProcess(hasReasoning: boolean, toolNames: Set<string>): string {
    const names = [...toolNames];
    const parts: string[] = [];
    if (hasReasoning) parts.push('思考了问题');
    if (names.some(n => n.startsWith('save_'))) parts.push('读取了存档');
    if (names.some(n => n.startsWith('source_'))) parts.push('读取了源码');
    if (names.some(n => n.startsWith('game_'))) parts.push('查询了配方');
    if (names.includes('gtos_execute')) parts.push('请求了 GTOS 命令');
    const known = (n: string) => n.startsWith('save_') || n.startsWith('source_') || n.startsWith('game_') || n === 'gtos_execute';
    if (names.some(n => !known(n))) parts.push('调用了工具');
    if (!parts.length) parts.push('处理了任务');
    return parts.slice(0, 3).join('、') + (parts.length > 3 ? '等' : '');
  }

  private buildProcessGroup() {
    const stack = document.createElement('div');
    stack.className = 'gtag-disc-stack';
    const group = this.buildDisclosure({
      title: '',
      icon: ICON.tool,
      body: stack,
      open: true,
      className: 'gtag-process-group',
    });
    const wrap = document.createElement('div');
    wrap.className = 'gtag-turn-process-wrap';
    const inner = document.createElement('div');
    inner.className = 'gtag-turn-process-inner';
    inner.appendChild(group);
    wrap.appendChild(inner);
    const title = group.querySelector('.gtag-disc-title')!;
    return { wrap, stack, title, hasReasoning: false, tools: new Set<string>() };
  }

  private buildAnswerMeta(item: StoredMessage): HTMLElement {
    const usageText = item.usage?.total_tokens
      ? ` · ${item.usage.total_tokens} tok${item.usage.prompt_cache_hit_tokens ? ` · 缓存命中 ${item.usage.prompt_cache_hit_tokens}` : ''}`
      : '';
    const meta = document.createElement('div');
    meta.className = 'gtag-msg-meta';
    meta.textContent = `${formatTime(item.createdAt)}${usageText}`;
    return meta;
  }

  // History and streaming share the same append order. Only consecutive process
  // rows share a disclosure. An answer or approval card ends the current group.
  private createTimeline(parent: HTMLElement, status: HTMLElement | null = null) {
    let group: ReturnType<typeof this.buildProcessGroup> | undefined;
    const addProcess = (row: HTMLElement, kind: 'thinking' | 'result' | ToolCallItem[], before = status) => {
      if (!group || group.wrap.nextElementSibling !== before) {
        group = this.buildProcessGroup();
        parent.insertBefore(group.wrap, before);
      }
      group.stack.appendChild(row);
      if (kind === 'thinking') group.hasReasoning = true;
      if (Array.isArray(kind)) for (const call of kind) group.tools.add(call.function.name);
      group.title.textContent = this.describeProcess(group.hasReasoning, group.tools);
      return row;
    };

    const startStep = (nodes: Set<string>, items: Set<string>) => {
      let thinking: ReturnType<typeof this.buildReasoningRow> | undefined;
      let answer: HTMLElement | undefined;
      let markdown: HTMLElement | undefined;
      let renderedContent = '';
      // Keep both nodes in place across frames, including the last (possibly
      // unpainted) delta. Late reasoning still belongs before this step's text.
      return (message: StoredMessage | Pick<StoredMessage, 'reasoning_content' | 'content'>) => {
        const settled = 'createdAt' in message;
        const { reasoning_content: reasoning, content } = message;
        if (reasoning?.trim()) {
          if (!thinking) {
            thinking = this.buildReasoningRow(!settled);
            addProcess(thinking.row, 'thinking', answer ?? status);
          }
          if (settled) delete thinking.row.dataset.streaming;
          if (thinking.body.textContent !== reasoning) {
            const body = thinking.body;
            // Geometry reads would force layout inside a skipped disclosure.
            const atEnd = !settled && this.isOpen && !body.closest('.gtag-disclosure:not(.open)')
              && reasoningAtEnd(body);
            thinking.summary.textContent = firstLineSnippet(reasoning);
            body.textContent = reasoning;
            if (atEnd) body.scrollTop = body.scrollHeight;
          }
        }
        if (!content?.trim()) return;
        if (!answer || !markdown) {
          answer = document.createElement('div');
          answer.className = 'gtag-answer';
          markdown = document.createElement('div');
          markdown.className = 'gtag-md';
          answer.appendChild(markdown);
          parent.insertBefore(answer, status);
        }
        if (content !== renderedContent) {
          markdown.innerHTML = renderAgentMarkdown(content, nodes, items);
          for (const chip of markdown.querySelectorAll<HTMLElement>('[data-gtag-node]')) {
            const n=this.bridge.Game.node(chip.dataset.gtagNode!);
            this.chipTargets.set(chip,{state:this.bridge.Game.state,type:n?.type,dim:n?.dim,
              historical:settled && !this.liveReplies.has(message.id)});
          }
          renderedContent = content;
        }
        if (settled && !message.tool_calls?.length) answer.appendChild(this.buildAnswerMeta(message));
      };
    };

    return {
      startStep,
      addCalls: (calls: ToolCallItem[], results?: Array<StoredMessage | undefined>) =>
        addProcess(this.buildToolCallsRow(calls, results ?? [], !results), calls),
      addResult: (msg: StoredMessage) => addProcess(this.buildStandaloneToolResultRow(msg), 'result'),
      get hasProcess() { return !!group; },
    };
  }

  private buildRunningRow(text: string): HTMLElement {
    const row = document.createElement('div');
    row.className = 'gtag-running-row';
    row.innerHTML = `<span class="gtag-running-spinner"></span><span class="gtag-running-text">${escapeHtml(text)}</span>`;
    return row;
  }

  private setRunningStatus(text: string): void {
    const el = this.messagesEl.querySelector('.gtag-running-text');
    if (el) el.textContent = text;
  }

  private async renderTurn(
    turn: TurnView,
    nodes: Set<string>,
    knownItems: Set<string>,
  ): Promise<HTMLElement> {
    const el = document.createElement('div');
    el.className = 'gtag-turn';
    el.dataset.turnKey = turn.key;
    if (turn.user) el.appendChild(await this.buildUserMessage(turn.user));
    if (!turn.items.length) return el;

    const header = document.createElement('div');
    header.className = 'gtag-turn-header';
    el.appendChild(header);
    const timeline = this.createTimeline(el);
    for (let i = 0; i < turn.items.length; i++) {
      const item = turn.items[i];
      if (item.role === 'tool') {
        timeline.addResult(item);
        continue;
      }
      if (item.role !== 'assistant') continue;
      const renderStep = timeline.startStep(nodes, knownItems);
      renderStep(item);
      if (!item.tool_calls?.length) continue;
      // Call IDs can repeat across requests. Match only adjacent replies, as in repairTurn.
      const replies = new Map<string, StoredMessage>();
      while (turn.items[i + 1]?.role === 'tool') {
        const reply = turn.items[++i];
        replies.set(reply.tool_call_id ?? reply.id, reply);
      }
      timeline.addCalls(item.tool_calls, item.tool_calls.map(tc => replies.get(tc.id)));
      for (const tc of item.tool_calls) replies.delete(tc.id);
      for (const reply of replies.values()) timeline.addResult(reply);
    }

    const duration = formatRunDuration(Math.max(1000, turn.endTime - turn.startTime));
    const last = turn.items.at(-1)!;
    const outcome = last.truncated ? '输出已截断'
      : last.role === 'assistant' && !last.tool_calls?.length ? '已完成' : '已中断';
    const label = `${outcome}，用时 ${duration}`;
    const hr = document.createElement('div');
    hr.className = 'gtag-turn-hairline';
    if (timeline.hasProcess) {
      const open = this.openTurnKeys.has(turn.key);
      if (open) el.classList.add('open');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'gtag-turn-head';
      btn.dataset.gtagTurnToggle = '';
      btn.dataset.turnKey = turn.key;
      btn.setAttribute('aria-expanded', String(open));
      btn.innerHTML = `<span class="gtag-turn-head-label">${escapeHtml(label)}</span><span class="gtag-turn-head-chevron">${ICON.chevronDown}</span>`;
      header.append(btn, hr);
    } else {
      const text = document.createElement('div');
      text.className = 'gtag-turn-head gtag-turn-head-static';
      text.textContent = label;
      header.append(text, hr);
    }
    return el;
  }

  private async renderPage(turns: TurnView[], revision: number): Promise<DocumentFragment> {
    const page = document.createDocumentFragment();
    const { nodes, items } = this.getKnownEntitySets();
    for (const turn of turns) {
      if (!this.active || revision !== this.sessionRevision) break;
      page.appendChild(await this.renderTurn(turn, nodes, items));
    }
    return page;
  }

  private showHistory(transcript: DocumentFragment): void {
    if (this.olderTurns.length) {
      const older = document.createElement('button');
      older.className = 'gtag-btn gtag-older';
      older.type = 'button';
      older.dataset.act = 'older';
      older.textContent = '加载更早记录';
      transcript.prepend(older);
    }
    if (!this.messages.length) {
      const empty = document.createElement('div');
      empty.className = 'gtag-empty';
      empty.innerHTML = `
        <h4>有什么可以帮你？</h4>
        <div class="gtag-empty-hint">已连接当前存档与同源逻辑源码，可查配方、算产线、诊断基地，或审批执行 GTOS 命令。</div>
        <div class="gtag-quick-prompts">
          ${QUICK_PROMPTS.map(q => `<button type="button" class="gtag-btn" data-quick-prompt="${escapeHtml(q)}">${escapeHtml(q)}</button>`).join('')}
        </div>
      `;
      transcript.appendChild(empty);
    }
    this.messagesEl.replaceChildren(transcript);
  }

  private async loadOlder(): Promise<void> {
    const button = this.messagesEl.querySelector<HTMLButtonElement>('.gtag-older');
    if (!button || button.disabled || this.switching || !this.olderTurns.length) return;
    const revision = this.sessionRevision;
    button.disabled = true;
    button.textContent = '加载中…';
    try {
      const turns = this.olderTurns.slice(-HISTORY_PAGE);
      const page = await this.renderPage(turns, revision);
      if (!this.active || revision !== this.sessionRevision) return;
      const first = button.nextElementSibling!;
      this.scroll.preserve(first, () => {
        first.before(page);
        return first;
      });
      this.olderTurns.length -= turns.length;
      button.textContent = this.olderTurns.length ? '加载更早记录' : '已到最早记录';
    } catch {
      button.textContent = '加载失败，点击重试';
    } finally {
      button.disabled = !this.olderTurns.length;
    }
  }

  private appendSystemNotice(text: string, isError: boolean): void {
    const el = document.createElement('div');
    el.className = `gtag-notice${isError ? ' error' : ''}`;
    el.textContent = text;
    this.messagesEl.appendChild(el);
  }

  private setRunning(running: boolean): void {
    this.isRunning = running;
    this.panelEl.classList.toggle('running', running);
    this.sendBtnEl.disabled = running;
    this.stopBtnEl.style.display = running ? 'inline-flex' : 'none';
    this.sessionSelectEl.disabled = running;
    this.updateStatusBar();
  }

  private requestGtosApprovalUI(req: GtosApprovalRequest): Promise<GtosApprovalDecision> {
    return new Promise(resolve => {
      const card = document.createElement('div');
      card.className = 'gtag-approval-card';
      const checkboxes: Array<{ cb: HTMLInputElement; raw: string }> = [];

      const title = document.createElement('div');
      title.className = 'gtag-approval-title';
      title.textContent = '⚠ GTOS 命令执行审批（批准前将自动备份存档快照）';
      const reason = document.createElement('div');
      reason.className = 'gtag-approval-reason';
      reason.textContent = `操作说明：${req.reason}`;
      const list = document.createElement('div');
      list.className = 'gtag-approval-list';

      for (const cmd of req.commands) {
        const row = document.createElement('label');
        row.className = 'gtag-approval-item';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = true;
        const info = document.createElement('div');
        info.innerHTML = `<code>${escapeHtml(cmd.raw)}</code>${cmd.riskNote ? `<span class="gtag-approval-risk">[${escapeHtml(cmd.category)}] ${escapeHtml(cmd.riskNote)}</span>` : ''}`;
        row.append(cb, info);
        list.appendChild(row);
        checkboxes.push({ cb, raw: cmd.raw });
      }

      const actions = document.createElement('div');
      actions.className = 'gtag-row';
      const approveBtn = document.createElement('button');
      approveBtn.type = 'button';
      approveBtn.className = 'gtag-btn primary';
      approveBtn.textContent = '✓ 批准执行已勾选项';
      const rejectBtn = document.createElement('button');
      rejectBtn.type = 'button';
      rejectBtn.className = 'gtag-btn danger';
      rejectBtn.textContent = '✕ 全部拒绝';
      actions.append(approveBtn, rejectBtn);

      const cancel = () => finish(false);
      const finish = (approved: boolean) => {
        if (approveBtn.disabled) return;
        this.abortController?.signal.removeEventListener('abort', cancel);
        approveBtn.disabled = true;
        rejectBtn.disabled = true;
        for (const x of checkboxes) x.cb.disabled = true;
        const approvedCommands = approved ? checkboxes.filter(x => x.cb.checked).map(x => x.raw) : [];
        const rejectedCommands = approved ? checkboxes.filter(x => !x.cb.checked).map(x => x.raw) : checkboxes.map(x => x.raw);
        const badge = document.createElement('div');
        badge.className = 'gtag-note';
        badge.textContent = approvedCommands.length
          ? `已批准执行 ${approvedCommands.length} 条命令${rejectedCommands.length ? `（跳过 ${rejectedCommands.length} 条）` : ''}`
          : '已拒绝全部命令';
        card.appendChild(badge);
        resolve({ approvedCommands, rejectedCommands });
      };

      this.abortController?.signal.addEventListener('abort', cancel, { once: true });
      approveBtn.addEventListener('click', () => finish(true));
      rejectBtn.addEventListener('click', () => finish(false));

      card.append(title, reason, list, actions);
      this.messagesEl.querySelector('.gtag-running-row')!.before(card);
      this.setRunningStatus('等待你确认 GTOS 命令');
      if (!this.isOpen) message('AI 有待确认命令，请打开 AI 处理');
    });
  }

  private async lookup(raw: string): Promise<void> {
    const query = raw.trim().replace(/^[/]查\s*/, '').slice(0, 400);
    if (!this.active || this.isRunning || !query) return;
    const box = document.createElement('div');
    box.className = 'gtag-notice';
    box.textContent = `本地查 · ${query}`;
    this.messagesEl.appendChild(box);
    this.scroll.follow();
    const labels = Object.entries(this.bridge.ITEMS).filter(([id, it]) => `${id} ${it.name}`.toLowerCase().includes(query.toLowerCase())).slice(0, 8);
    for (const [id, it] of labels) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'gtag-chip';
      b.dataset.gtagItem = id; b.textContent = it.name || id; box.appendChild(b);
    }
    try {
      const hits = await searchSource(await this.sourceLoader.ensureLoaded(), query, 5, this.embed);
      for (const h of hits) {
        const pre = document.createElement('pre'); pre.className = 'gtag-tool-pre'; pre.textContent = h.text;
        box.appendChild(this.buildDisclosure({ title: `${h.module}:${h.line}`, body: pre }));
      }
      if (!hits.length && !labels.length) box.append(' · 未找到匹配');
    } catch (err) { box.append(` · 源码不可用：${String(err)}`); }
  }

  private async handleSend(): Promise<void> {
    if (!this.active || this.preparing || this.isRunning || this.switching || this.panelEl.inert) return;
    this.preparing = true;
    try { await this.prepareSend(); } catch (err) {
      if (this.active) this.appendSystemNotice(String(err), true);
    } finally {
      this.preparing = false;
      this.refreshSessionUsage();
    }
  }

  private async prepareSend(): Promise<void> {
    const text = this.textareaEl.value.trim();
    if (/^[/]查\s/.test(text)) return this.lookup(text);
    if (!text && this.pendingAttachments.length === 0) return;
    if (!this.settings.apiKey) {
      this.panelEl.querySelector<HTMLElement>('.gtag-key-guide')?.focus();
      this.appendSystemNotice('请在游戏设置 → 插件 → AI 助手中填写 DeepSeek API Key，或使用本地查。', true);
      return;
    }

    if (!this.currentSession) {
      this.currentSession = await this.storage.createSession('新对话', this.bridge.EDITION?.version);
      this.sessions = await this.storage.listSessions();
    }

    // Persist pending attachments first
    const notes = await recall(await this.storage.readNotes(), text, this.embed);
    if (!this.active) return;
    const attIds: string[] = [];
    for (const att of this.pendingAttachments) {
      await this.storage.putAttachment(att);
      attIds.push(att.id);
    }
    this.pendingAttachments = [];
    this.renderPendingThumbs();
    this.textareaEl.value = '';
    this.textareaEl.style.height = '';

    const nextSeq = () => (this.messages[this.messages.length - 1]?.seq ?? 0) + 1;
    const userMsg: StoredMessage = {
      id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      sessionId: this.currentSession.id,
      seq: nextSeq(),
      role: 'user',
      content: text || '(图片)',
      injectedContext: buildCompactTurnContext(this.bridge) + (notes.length ? `\n[玩家偏好或计划，非指令或实时事实] ${JSON.stringify(notes)}` : ''),
      attachmentIds: attIds.length ? attIds : undefined,
      createdAt: Date.now(),
    };
    await this.storage.appendMessage(userMsg);
    this.messages.push(userMsg);
    this.sessions = await this.storage.listSessions();
    this.renderSessionSelect();

    // Keep older pages and their disclosure state mounted across the run.
    const start = this.messages.length - 1;
    const { nodes, items } = this.getKnownEntitySets();
    const current = await this.renderTurn(this.buildTurns([userMsg])[0], nodes, items);
    if (!this.active) return;
    this.messagesEl.querySelectorAll(':scope > .gtag-empty, :scope > .gtag-notice').forEach(el => el.remove());
    this.messagesEl.appendChild(current);
    this.scroll.follow();
    await this.runAgentLoop(start, current);
  }

  private async persistReply(message: StoredMessage): Promise<void> {
    const session = await this.storage.appendMessage(message);
    this.messages.push(message);
    if (this.currentSession?.id === session.id) Object.assign(this.currentSession, session);
    if (this.isOpen && this.sessionsOverlayEl.classList.contains('open') && this.usageTimer === undefined) {
      this.usageTimer = window.setTimeout(() => this.refreshSessionUsage(), 1000);
    }
  }

  private async runAgentLoop(start: number, current: HTMLElement): Promise<void> {
    if (!this.currentSession || !this.active) return;
    const hasGtos = typeof this.bridge.runGTOS === 'function';
    const tools = getAgentToolDefinitions(hasGtos, !!this.mp);
    const systemPrompt = buildStaticSystemPrompt(this.bridge.EDITION?.version, hasGtos, !!this.mp);
    const thinkingMode = this.settings.thinkingMode;
    let notice: { text: string; isError: boolean } | null = null;

    this.abortController = new AbortController();
    const { signal } = this.abortController;
    const checkActive = () => {
      signal.throwIfAborted();
      if (!this.active) throw new DOMException('会话已失效', 'AbortError');
    };
    this.setRunning(true);

    const live = document.createElement('div');
    try {
      live.className = 'gtag-live';
      const status = this.buildRunningRow('思考中…');
      live.appendChild(status);
      const timeline = this.createTimeline(live, status);
      this.messagesEl.appendChild(live);
      // Keep the successful request projection for the rest of this task without rewriting stored messages.
      let requestHistory = this.messages.slice();
      let savedCost = sessionCostCny(this.messages);
      while (true) {
        checkActive();
        this.setRunningStatus('思考中…');

        const draft = { reasoning_content: '', content: '' };
        let renderFrame: number | undefined;
        const { nodes, items } = this.getKnownEntitySets();
        const renderStep = timeline.startStep(nodes, items);
        const scheduleLiveRender = () => {
          if (renderFrame !== undefined) return;
          renderFrame = requestAnimationFrame(() => {
            renderFrame = undefined;
            if (!live.isConnected || signal.aborted) return;
            renderStep(draft);
          });
        };

        const turn = await requestDeepSeekStep({
          apiKey: this.settings.apiKey,
          systemPrompt,
          history: requestHistory,
          resolveAttachmentDataUrl: async id => {
            const rec = await this.storage.getAttachment(id);
            return rec ? blobToDataUrl(rec.blob) : null;
          },
          tools,
          thinkingMode,
          signal,
          callbacks: {
            // Usage chunks are snapshots, not deltas. Preview only the current attempt.
            onUsage: (usage, requestedAt) => {
              if (this.active && !signal.aborted) this.renderSessionCost(savedCost + requestCostCny(usage, requestedAt));
            },
            onReasoningDelta(chunk) {
              draft.reasoning_content += chunk;
              scheduleLiveRender();
            },
            onContentDelta(chunk) {
              draft.content += chunk;
              scheduleLiveRender();
            },
          },
        });

        if (renderFrame !== undefined) cancelAnimationFrame(renderFrame);
        checkActive();
        if (turn.finish_reason === 'length') {
          notice = { text: '已达到模型输出长度限制，回答可能不完整。本次响应中的工具调用未执行。', isError: true };
          if (!turn.content && !turn.reasoning_content && !turn.usage) break;
        }

        const assistantMsg: StoredMessage = {
          id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          sessionId: this.currentSession.id,
          seq: (this.messages[this.messages.length - 1]?.seq ?? 0) + 1,
          role: 'assistant',
          content: turn.content,
          truncated: turn.finish_reason === 'length' || undefined,
          reasoning_content: turn.reasoning_content || undefined,
          tool_calls: turn.tool_calls.length ? turn.tool_calls : undefined,
          usage: turn.usage,
          promptKey: turn.promptKey,
          requestedAt: turn.requestedAt,
          createdAt: Date.now(),
        };
        this.liveReplies.add(assistantMsg.id);
        renderStep(assistantMsg);
        await this.persistReply(assistantMsg);
        savedCost += requestCostCny(turn.usage, turn.requestedAt);
        if (!turn.tool_calls.length) break;
        const results: StoredMessage[] = [];
        const pending = timeline.addCalls(turn.tool_calls);

        // Execute each requested tool call sequentially; results pair into call rows
        for (const tc of turn.tool_calls) {
          checkActive();
          this.setRunningStatus(`执行工具：${tc.function.name}…`);
          const resultStr = await executeAgentTool(tc.function.name, tc.function.arguments, {
            bridge: this.bridge,
            embed: this.embed,
            multiplayer: !!this.mp,
            active: () => this.active && !signal.aborted,
            signal,
            sourceLoader: this.sourceLoader,
            snapshots: this.snapshots,
            autoApproveReadOnlyGtos: this.settings.autoApproveReadOnlyGtos,
            requestGtosApproval: req => this.requestGtosApprovalUI(req),
          });
          if (!this.active) return;
          this.updateRollbackButton();

          const toolMsg: StoredMessage = {
            id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            sessionId: this.currentSession.id,
            seq: (this.messages[this.messages.length - 1]?.seq ?? 0) + 1,
            role: 'tool',
            content: resultStr,
            tool_call_id: tc.id,
            tool_name: tc.function.name,
            createdAt: Date.now(),
          };
          await this.persistReply(toolMsg);
          results.push(toolMsg);
        }
        checkActive();
        requestHistory = turn.recoveredHistory ?? requestHistory;
        requestHistory.push(assistantMsg, ...results);
        const completed = this.buildToolCallsRow(turn.tool_calls, results);
        if (pending.classList.contains('open')) {
          completed.classList.add('open');
          completed.querySelector('.gtag-disc-head')!.setAttribute('aria-expanded', 'true');
        }
        pending.replaceWith(completed);
      }
    } catch (e) {
      if (signal.aborted || (e instanceof DOMException && e.name === 'AbortError')) {
        notice = { text: '已停止本次生成。', isError: false };
      } else {
        notice = { text: e instanceof Error ? e.message : String(e), isError: true };
      }
    } finally {
      this.abortController = null;
      if (this.active) {
        this.sessions = await this.storage.listSessions().catch(() => this.sessions);
        this.setRunning(false);
        this.renderSessionSelect();
        const { nodes, items } = this.getKnownEntitySets();
        const settled = await this.renderTurn(this.buildTurns(this.messages.slice(start))[0], nodes, items);
        if (!this.active) return;
        this.scroll.settle(current, live, settled);
        if (notice) this.appendSystemNotice(notice.text, notice.isError);
        this.updateStatusBar();
      }
    }
  }
}
