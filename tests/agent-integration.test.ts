import { describe, expect, it, vi } from 'vitest';
import { GtosSnapshotManager } from '../src/agent/gtos';
import type { PermissionMode } from '../src/agent/types';
import { recall } from '../src/agent/memory';
import { executeAgentTool, getAgentToolDefinitions, type AgentToolContext } from '../src/agent/tools';
import { detectGameScriptUrl } from '../src/agent/source-index';

it('recalls only opted-in, pinned or keyword-matched notes, up to four', async () => {
  const text = '*少维护\n花园发电\n主世界炼钢';
  expect(await recall({ enabled: false, text }, '花园')).toEqual([]);
  expect(await recall({ enabled: true, text }, '花园')).toEqual(['少维护', '花园发电']);
  expect(await recall({ enabled: true, text }, '物流')).toEqual(['少维护']);
  expect(await recall({ enabled: true, text: text + '\n花园 A\n花园 B\n花园 C' }, '花园'))
    .toEqual(['少维护', '花园发电', '花园 A', '花园 B']);
});

it('prefers only a same-origin game script over client and foreign scripts', () => {
  const origin = 'https://game.test';
  const scripts = ['https://other.test/script.js', origin + '/mp-client.js', origin + '/script.bundle.js?v=2'].map(src => ({ src }));
  const doc = { querySelectorAll: () => scripts, location: { origin }, baseURI: origin } as unknown as Document;
  expect(detectGameScriptUrl(doc)).toBe(scripts[2].src);
  scripts.pop(); expect(detectGameScriptUrl(doc)).toBeNull();
});

describe('GTOS permissions', () => {
  const modes = ['readonly', 'workspace', 'full'] as const;
  const nonReads = ['暂停 d1', 'locate d1', '/give iron 3', 'unknown', 'find x\npause d1', 'config d1 auto=on'];

  function setup(permissionMode: PermissionMode, multiplayer = false) {
    const runGTOS = vi.fn((cmd: string) => ({ text: 'ok', changed: cmd === '暂停 d1' }));
    const snapshots = new GtosSnapshotManager();
    const approve = vi.fn<AgentToolContext['requestGtosApproval']>(async req => ({
      approvedCommands: req.commands.map(c => c.raw), rejectedCommands: [],
    }));
    const bridge = { Game: { state: {} }, ui: { dim: 'garden1' }, runGTOS };
    const ctx = { multiplayer, permissionMode, bridge, snapshots, requestGtosApproval: approve } as unknown as AgentToolContext;
    const call = async (...commands: string[]) => JSON.parse(await executeAgentTool('gtos_execute', JSON.stringify({commands}), ctx));
    return { ctx, bridge, snapshots, runGTOS, approve, call };
  }

  it.each(modes)('%s executes pure reads without approval or snapshot', async mode => {
    const { call, runGTOS, approve, snapshots } = setup(mode);
    expect(await call('find', 'info d1')).toMatchObject({
      permissionMode: mode, approved: true, autoApproved: true, autoApprovedReadOnly: true, anyChanged: false,
    });
    expect(runGTOS).toHaveBeenCalledTimes(2);
    expect(approve).not.toHaveBeenCalled();
    expect(snapshots.latest()).toBeNull();
  });

  it('blocks the entire readonly batch for any non-read', async () => {
    const { call, runGTOS, approve, snapshots } = setup('readonly');
    for (const command of nonReads) {
      for (const commands of [[command], ['find', command]]) {
        expect(await call(...commands)).toMatchObject({
          permissionMode: 'readonly', blocked: true, approved: false, blockedCommands: [command], executed: [],
        });
      }
    }
    expect(approve).not.toHaveBeenCalled();
    expect(runGTOS).not.toHaveBeenCalled();
    expect(snapshots.latest()).toBeNull();
  });

  it('requests workspace approval for the whole batch and runs only checked commands', async () => {
    const { call, runGTOS, approve, snapshots } = setup('workspace');
    approve.mockResolvedValueOnce({ approvedCommands: [], rejectedCommands: ['暂停 d1'] });
    expect(await call('暂停 d1')).toMatchObject({ approved: false, autoApproved: false, executed: [] });
    expect(runGTOS).not.toHaveBeenCalled();
    expect(snapshots.latest()).toBeNull();
    approve.mockResolvedValueOnce({ approvedCommands: ['暂停 d1'], rejectedCommands: ['find'] });
    expect(await call('find', '暂停 d1')).toMatchObject({
      approved: true, autoApproved: false, anyChanged: true, rejectedCommands: ['find'],
    });
    expect(approve).toHaveBeenCalledTimes(2);
    expect(approve.mock.calls[1][0].commands.map(c => c.raw)).toEqual(['find', '暂停 d1']);
    expect(runGTOS.mock.calls).toEqual([['暂停 d1']]);
    expect(snapshots.latest()?.commands).toEqual(['暂停 d1']);
  });

  it.each(['active', 'dimension', 'save', 'command'])('rechecks %s after approval', async change => {
    const { ctx, bridge, call, approve, runGTOS } = setup('workspace');
    approve.mockImplementationOnce(async () => {
      if (change === 'active') ctx.active = () => false;
      if (change === 'dimension') bridge.ui.dim = 'moon';
      if (change === 'save') bridge.Game.state = {};
      return { approvedCommands: [change === 'command' ? 'resume d1' : '暂停 d1'], rejectedCommands: [] };
    });
    expect((await call('暂停 d1')).error).toMatch(/操作取消|未获授权/);
    expect(runGTOS).not.toHaveBeenCalled();
  });

  it('executes full-access writes and mixed batches after taking a snapshot without approval', async () => {
    for (const commands of [['暂停 d1'], ['find', ...nonReads]]) {
      const { call, runGTOS, approve, snapshots } = setup('full');
      const capture = vi.spyOn(snapshots, 'capture');
      const result = await call(...commands);
      expect(result).toMatchObject({
        permissionMode: 'full', approved: true, autoApproved: true, autoApprovedReadOnly: false, anyChanged: true,
      });
      expect(approve).not.toHaveBeenCalled();
      expect(capture).toHaveBeenCalledTimes(1);
      expect(capture.mock.invocationCallOrder[0]).toBeLessThan(runGTOS.mock.invocationCallOrder[0]);
      expect(snapshots.latest()).toMatchObject({ id: result.snapshotId, commands });
      expect(runGTOS.mock.calls.map(([cmd]) => cmd)).toEqual(commands);
    }
  });

  it.each(['workspace', 'full'] as const)('cancels the entire %s batch when snapshot capture fails', async mode => {
    const { call, runGTOS, snapshots } = setup(mode);
    vi.spyOn(snapshots, 'capture').mockReturnValue(null);
    expect((await call('find', '暂停 d1')).error).toContain('无法创建写入前快照');
    expect(runGTOS).not.toHaveBeenCalled();
  });

  it.each(modes)('keeps multiplayer read-only in %s mode', async mode => {
    const { call, runGTOS, approve } = setup(mode, true);
    expect(getAgentToolDefinitions(true, true).find(x => x.function.name === 'gtos_execute')?.function.description).toContain('只读');
    for (const command of [...nonReads, 'move d1 0 0']) {
      expect((await call('find', command)).error).toContain('联机版 GTOS 仅允许只读');
    }
    expect(runGTOS).not.toHaveBeenCalled();
    await call('find');
    expect(runGTOS).toHaveBeenCalledTimes(1);
    expect(approve).not.toHaveBeenCalled();
  });
});
