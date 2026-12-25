import type { AgentSettings } from './types';

export const DEEPSEEK_API_BASE = 'https://api.deepseek.com';
export const DEEPSEEK_DEFAULT_MODEL = 'deepseek-flash' as const;
export const AGENT_VERSION = '0.2.10';

const SETTINGS_KEY = 'gtidle_agent_settings_v1';

declare const GM_getValue: ((key: string, defaultValue?: unknown) => unknown) | undefined;
declare const GM_setValue: ((key: string, value: unknown) => void) | undefined;

export const DEFAULT_SETTINGS: AgentSettings = {
  apiKey: '',
  model: DEEPSEEK_DEFAULT_MODEL,
  thinkingMode: 'high',
  autoApproveReadOnlyGtos: true,
  panelDocked: true,
  panelWidth: 440,
};

function gmGet(key: string): string | null {
  try {
    if (typeof GM_getValue === 'function') {
      const v = GM_getValue(key, null);
      return typeof v === 'string' ? v : v != null ? JSON.stringify(v) : null;
    }
  } catch {
    /* ignore */
  }
  return null;
}

function gmSet(key: string, val: string): void {
  try {
    if (typeof GM_setValue === 'function') {
      GM_setValue(key, val);
      return;
    }
  } catch {
    /* ignore */
  }
  throw Error('油猴隔离存储不可用，请检查 GM_setValue 权限');
}

export function loadSettings(): AgentSettings {
  const raw = gmGet(SETTINGS_KEY);
  if (!raw) return { ...DEFAULT_SETTINGS };
  try {
    const parsed = JSON.parse(raw) as Partial<AgentSettings>;
    return {
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : '',
      model: DEEPSEEK_DEFAULT_MODEL,
      thinkingMode: parsed.thinkingMode === 'low' || parsed.thinkingMode === 'off' ? parsed.thinkingMode : 'high',
      autoApproveReadOnlyGtos: typeof parsed.autoApproveReadOnlyGtos === 'boolean' ? parsed.autoApproveReadOnlyGtos : true,
      panelDocked: typeof parsed.panelDocked === 'boolean' ? parsed.panelDocked : true,
      panelWidth: typeof parsed.panelWidth === 'number' && parsed.panelWidth >= 340 && parsed.panelWidth <= 860 ? Math.round(parsed.panelWidth) : 440,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(patch: Partial<AgentSettings>): AgentSettings {
  const next: AgentSettings = { ...loadSettings(), ...patch, model: DEEPSEEK_DEFAULT_MODEL };
  next.apiKey = next.apiKey.trim();
  gmSet(SETTINGS_KEY, JSON.stringify(next));
  return next;
}

export function maskApiKey(key: string): string {
  const k = key.trim();
  if (!k) return '未配置';
  if (k.length <= 10) return '••••••';
  return `${k.slice(0, 5)}••••${k.slice(-4)}`;
}
