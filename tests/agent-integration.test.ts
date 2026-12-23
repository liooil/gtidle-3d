import { expect, it, vi } from 'vitest';
import { recall } from '../src/agent/memory';
import { executeAgentTool, getAgentToolDefinitions, type AgentToolContext } from '../src/agent/tools';
import { detectGameScriptUrl } from '../src/agent/source-index';

it('recalls only explicit notes with opt-in, pins, relevance and lexical fallback', async () => {
  const model = vi.fn().mockRejectedValue(new Error('offline'));
  const text = '*少维护\n花园发电\n主世界炼钢';
  expect(await recall({ enabled: false, text }, '花园', model)).toEqual([]);
  expect(model).not.toHaveBeenCalled();
  expect(await recall({ enabled: true, text }, '花园', model)).toEqual(['少维护', '花园发电']);
  expect(await recall({enabled:true, text:'物品管道'}, '物流', async () => [[1,0],[1,0]])).toEqual(['物品管道']);
});

it('prefers only a same-origin game script over client and foreign scripts', () => {
  const origin = 'https://game.test';
  const scripts = ['https://other.test/script.js', origin + '/mp-client.js', origin + '/script.bundle.js?v=2'].map(src => ({ src }));
  const doc = { querySelectorAll: () => scripts, location: { origin }, baseURI: origin } as unknown as Document;
  expect(detectGameScriptUrl(doc)).toBe(scripts[2].src);
  scripts.pop(); expect(detectGameScriptUrl(doc)).toBeNull();
});

it('rejects multiplayer writes and invalidated approvals before invoking GTOS', async () => {
  const runGTOS = vi.fn(() => ({ text: 'ok' }));
  let active = true;
  const ctx = { multiplayer: true, autoApproveReadOnlyGtos: true, active: () => active,
    bridge: { Game: { state: {} }, ui: { dim: 'garden1' }, runGTOS },
    requestGtosApproval: async () => { active = false; return { approvedCommands: ['info d1'], rejectedCommands: [] }; },
  } as unknown as AgentToolContext;
  const call = (...commands: string[]) => executeAgentTool('gtos_execute', JSON.stringify({commands}), ctx);
  expect(getAgentToolDefinitions(true, true).find(x => x.function.name === 'gtos_execute')?.function.description).toContain('只读');
  for (const command of ['暂停 d1','move d1 0 0','/give iron 3','find x\npause d1','config d1 auto=on']) {
    expect(JSON.parse(await call('find', command)).error).toBeTruthy();
  }
  expect(runGTOS).not.toHaveBeenCalled();
  await call('find'); expect(runGTOS).toHaveBeenCalledTimes(1);
  ctx.autoApproveReadOnlyGtos = false;
  expect(JSON.parse(await call('info d1')).error).toBeTruthy();
  expect(runGTOS).toHaveBeenCalledTimes(1);
});
