import type { AgentSettings } from './types';

export const DEEPSEEK_API_BASE = 'https://api.deepseek.com';
export const DEEPSEEK_DEFAULT_MODEL = 'deepseek-flash' as const;
export const AGENT_VERSION = '0.5.0';

export const SETTINGS_KEY = 'gtidle_agent_settings_v1';

declare const GM_getValue: ((key: string, defaultValue?: unknown) => unknown) | undefined;
declare const GM_setValue: ((key: string, value: unknown) => void) | undefined;

export const DEFAULT_SETTINGS: AgentSettings = {
  apiKey: '',
  model: DEEPSEEK_DEFAULT_MODEL,
  thinkingMode: 'high',
  permissionMode: 'workspace',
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

// Only the pre2 web factory supplies the catalog helper alongside its GM shim.
// Never fall back from a failing userscript store to the site's localStorage.
declare const ncMatches: unknown;
declare const GM_info: unknown;
declare const unsafeWindow: Window;
export const siteStore = typeof GM_info === 'undefined' && typeof ncMatches === 'function'
  && typeof unsafeWindow !== 'undefined' && unsafeWindow === window;
const legacyKey = 'gm:' + SETTINGS_KEY;

function readSettingsRecord(key: string): Partial<AgentSettings> {
  try {
    let value = JSON.parse(window.localStorage.getItem(key) || '{}');
    if (key === legacyKey && typeof value === 'string') value = JSON.parse(value);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch { return {}; }
}

function writeSiteSettings({ apiKey, thinkingMode, permissionMode, panelDocked, panelWidth }: AgentSettings) {
  window.localStorage.setItem(SETTINGS_KEY, JSON.stringify({ apiKey, thinkingMode, permissionMode, panelDocked, panelWidth }));
  const legacy = readSettingsRecord(legacyKey);
  if (legacy.apiKey) {
    delete legacy.apiKey;
    window.localStorage.setItem(legacyKey, JSON.stringify(legacy));
  }
}

export function loadSettings(): AgentSettings {
  if (!siteStore) return parseSettings(gmGet(SETTINGS_KEY));
  const saved = readSettingsRecord(SETTINGS_KEY);
  const legacy = readSettingsRecord(legacyKey);
  // An explicit empty string wins even if a stale GM copy survives cleanup.
  const migrate = typeof saved.apiKey !== 'string' || (saved.apiKey !== '' && !saved.apiKey.trim());
  const settings = parseSettings(JSON.stringify({ ...legacy, ...saved, apiKey: migrate ? legacy.apiKey : saved.apiKey }));
  if (migrate && settings.apiKey) {
    try { writeSiteSettings(settings); } catch { /* leave the original intact */ }
  }
  return settings;
}

function parseSettings(raw: string | null): AgentSettings {
  if (!raw) return { ...DEFAULT_SETTINGS };
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : '',
      model: DEEPSEEK_DEFAULT_MODEL,
      thinkingMode: parsed.thinkingMode === 'low' || parsed.thinkingMode === 'off' ? 'low'
        : parsed.thinkingMode === 'max' ? 'max' : 'high',
      permissionMode: parsed.permissionMode === 'readonly' || parsed.permissionMode === 'full' ? parsed.permissionMode : 'workspace',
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
  if (siteStore) writeSiteSettings(next);
  else gmSet(SETTINGS_KEY, JSON.stringify(next));
  return next;
}

export function maskApiKey(key: string): string {
  const k = key.trim();
  if (!k) return '未配置';
  if (k.length <= 10) return '••••••';
  return `${k.slice(0, 5)}••••${k.slice(-4)}`;
}
