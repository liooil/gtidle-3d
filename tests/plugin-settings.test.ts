import { afterEach, describe, expect, it, vi } from 'vitest';
import { viewPreference } from '../src/userscript/settings';

describe('scene preference compatibility', () => {
  it.each(['prefer','showNames','showGroups','overheadTranslucent'] as const)('%s uses explicit zero', id => {
    for (const value of [null, '1', 'false', '', 'x']) expect(viewPreference(id,value,false)).toBe(true);
    expect(viewPreference(id,'0',true)).toBe(false);
  });
  it.each(['showGlassRoof','showIds'] as const)('%s uses explicit one', id => {
    for (const value of [null, '0', 'invalid']) expect(viewPreference(id,value,false)).toBe(false);
    expect(viewPreference(id,'1',true)).toBe(true);
  });
  it('uses the phone default only when no map choice has been made', () => {
    expect(viewPreference('minimapCollapsed',null,true)).toBe(true);
    expect(viewPreference('minimapCollapsed',null,false)).toBe(false);
    expect(viewPreference('minimapCollapsed','0',true)).toBe(false);
    expect(viewPreference('minimapCollapsed','1',false)).toBe(true);
  });
});

describe('AI storage boundaries', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });
  const key = 'gtidle_agent_settings_v1';
  const legacy = 'gm:' + key;
  function site() {
    const store = new Map<string,string>();
    const localStorage = { getItem:(k:string)=>store.get(k), setItem:(k:string,v:string)=>store.set(k,v) };
    const host = {localStorage};
    vi.stubGlobal('window',host);
    vi.stubGlobal('unsafeWindow',host);
    vi.stubGlobal('ncMatches',vi.fn());
    return store;
  }
  it('defaults to workspace and high without settings', async () => {
    const config = await import('../src/agent/config');
    expect(config.loadSettings()).toMatchObject({permissionMode:'workspace', thinkingMode:'high'});
  });
  it.each([
    ['readonly', 'low', 'readonly', 'low'],
    ['workspace', 'high', 'workspace', 'high'],
    ['full', 'max', 'full', 'max'],
    ['invalid', 'invalid', 'workspace', 'high'],
    [true, 42, 'workspace', 'high'],
    [undefined, 'off', 'workspace', 'low'],
  ])('parses permission %s and thinking %s', async (permissionMode, thinkingMode, permission, thinking) => {
    vi.stubGlobal('GM_getValue', () => JSON.stringify({permissionMode, thinkingMode}));
    const config = await import('../src/agent/config');
    expect(config.loadSettings()).toMatchObject({permissionMode:permission, thinkingMode:thinking});
  });
  it('keeps GM data private even with a web catalog and a failed GM write', async () => {
    const store = site();
    vi.stubGlobal('GM_info',{});
    vi.stubGlobal('GM_getValue',()=>JSON.stringify({thinkingMode:'off',panelWidth:500}));
    vi.stubGlobal('GM_setValue',()=>{throw Error();});
    const config = await import('../src/agent/config');
    expect(config.loadSettings()).toEqual({...config.DEFAULT_SETTINGS,thinkingMode:'low',panelWidth:500});
    expect(()=>config.saveSettings({panelDocked:false})).toThrow();
    expect(store.size).toBe(0);
  });
  it('migrates the double encoded site record without overwriting newer preferences', async () => {
    const store = site();
    store.set(legacy,JSON.stringify(JSON.stringify({apiKey:'fixture',panelWidth:510,thinkingMode:'high'})));
    store.set(key,JSON.stringify({thinkingMode:'low'}));
    const config = await import('../src/agent/config');
    const saved = config.loadSettings();
    expect(saved).toMatchObject({panelWidth:510,thinkingMode:'low'});
    expect(config.maskApiKey(saved.apiKey)).toBe('••••••');
    expect(JSON.parse(store.get(legacy)!)).not.toHaveProperty('apiKey');
    config.saveSettings({apiKey:'',permissionMode:'full',thinkingMode:'max'});
    expect(JSON.parse(store.get(key)!)).toMatchObject({permissionMode:'full',thinkingMode:'max'});
    store.set(legacy,JSON.stringify({apiKey:'old'}));
    expect(config.loadSettings().apiKey).toBe('');
  });
  it('leaves a legacy record intact on storage failure', async () => {
    const store = site();
    store.set(legacy,JSON.stringify({apiKey:'fixture'}));
    window.localStorage.setItem = () => { throw Error(); };
    const config = await import('../src/agent/config');
    expect(config.loadSettings().apiKey.length).toBeGreaterThan(0);
    expect(store.has(key)).toBe(false);
    expect(JSON.parse(store.get(legacy)!)).toHaveProperty('apiKey');
  });
});
