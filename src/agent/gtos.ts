import { mobilePanel, nativeExit, yieldOthers } from '../gtidle/navigation';
import { getPageWindow, type GtIdleLiveBridge } from '../userscript/bridge';
import type { GtosApprovalCommand, SaveSnapshot } from './types';

type GtosPlusCategory = GtosApprovalCommand['category'];
type GtosPlusPolicy = { verb?: unknown; category?: unknown; riskNote?: unknown };
type GtosPlusHost = {
  Game: GtIdleLiveBridge['Game'];
  runGTOS: (cmd: string) => { text: string; changed?: boolean; open?: () => void };
  commandPolicy?: { version?: number; classify?: (line: string) => GtosPlusPolicy | null };
};

const GTOS_PLUS_CATEGORIES = new Set<GtosPlusCategory>(['read', 'write', 'ui', 'sandbox', 'unknown']);

function getGtosPlusHost(game?: GtIdleLiveBridge['Game']): GtosPlusHost | undefined {
  if (typeof window === 'undefined') return undefined;
  const host = (getPageWindow() as Window & { __GTIDLE_GTOS_PLUS__?: GtosPlusHost }).__GTIDLE_GTOS_PLUS__;
  return host && (!game || host.Game === game) ? host : undefined;
}


const GTOS_ALIASES: Record<string, string> = {
  帮助: 'help',
  管材: 'materials',
  库存: 'stock',
  结构: 'structures',
  查找: 'find',
  列表: 'find',
  list: 'find',
  状态: 'info',
  部署: 'deploy',
  建造: 'build',
  节点: 'node',
  编号: 'rename',
  定位: 'locate',
  配置: 'config',
  过滤: 'filter',
  接口: 'ports',
  连接: 'connect',
  线路: 'links',
  断开: 'disconnect',
  暂停: 'pause',
  启动: 'resume',
  恢复: 'resume',
  配方: 'recipes',
  下单: 'order',
  添加卡片: 'attach',
  移动: 'move',
};

const READ_ONLY_VERBS = new Set([
  'help',
  'materials',
  'stock',
  'structures',
  'find',
  'info',
  'ports',
  'links',
  'recipes',
]);

const WRITE_VERBS = new Set([
  'deploy',
  'build',
  'node',
  'rename',
  'config',
  'connect',
  'disconnect',
  'attach',
  'move',
  'pause',
  'resume',
  'order',
]);

const UI_VERBS = new Set(['locate', 'filter']);
const SANDBOX_VERBS = new Set(['give', 'weather', 'time', 'date', 'wind', 'tp']);

const RISK_NOTES: Record<string, string> = {
  deploy: '从库存部署设备到当前维度',
  build: '消耗库存材料建造多方块/结构',
  node: '消耗基础管材与工具耐久新建节点',
  connect: '消耗线缆/管道材料与工具耐久建立连接',
  disconnect: '消耗工具耐久并断开连接回收材料',
  config: '修改机器配置（焊接模式可能消耗电量与焊料）',
  order: '为机器下达制造订单',
  move: '移动设备在 2D 连接画布中的位置',
  rename: '修改设备/容器自定义名称',
  attach: '将容器添加到连接画布',
  pause: '暂停机器运行',
  resume: '恢复机器运行',
  locate: '切换游戏页面并居中定位到设备',
  filter: '打开游戏原生过滤配置弹窗',
};

export function tokenizeGtosCommand(raw: string): string[] {
  const line = String(raw ?? '').trim().replace(/^\//, '');
  const tokens = line.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) || [];
  return tokens.map(t => t.replace(/^["']|["']$/g, ''));
}

export function classifyLegacyGtosCommand(raw: string): GtosApprovalCommand {
  const trimmed = String(raw ?? '').trim();
  if (/[\r\n;\u0000]/.test(trimmed)) return { raw: trimmed, verb: '', category: 'unknown' };
  const tokens = tokenizeGtosCommand(trimmed);
  if (!tokens.length) {
    return { raw: trimmed, verb: '', category: 'unknown', riskNote: '空命令' };
  }
  const first = tokens[0].toLowerCase();
  const verb = GTOS_ALIASES[first] ?? GTOS_ALIASES[tokens[0]] ?? first;

  if (READ_ONLY_VERBS.has(verb)) {
    return { raw: trimmed, verb, category: 'read' };
  }
  if (verb === 'config' && tokens.length <= 2) {
    return { raw: trimmed, verb, category: 'ui', riskNote: '无参数 config 会打开原生配置弹窗' };
  }
  if (UI_VERBS.has(verb)) {
    return { raw: trimmed, verb, category: 'ui', riskNote: RISK_NOTES[verb] };
  }
  if (SANDBOX_VERBS.has(verb)) {
    return { raw: trimmed, verb, category: 'sandbox', riskNote: '沙盒模式专用命令' };
  }
  if (WRITE_VERBS.has(verb)) {
    return { raw: trimmed, verb, category: 'write', riskNote: RISK_NOTES[verb] };
  }
  return { raw: trimmed, verb, category: 'unknown', riskNote: '未知命令，需人工确认' };
}

/**
 * GTOS+ owns the full-invocation policy for its extension commands. Only an explicit
 * `read` from the live host with the same Game instance can auto-approve; legacy
 * GTOS commands and older GTOS+ hosts keep the static fallback classifier.
 */
export function classifyGtosCommand(raw: string, game?: GtIdleLiveBridge['Game']): GtosApprovalCommand {
  const trimmed = String(raw ?? '').trim();
  const policyApi = getGtosPlusHost(game)?.commandPolicy;
  if (policyApi?.version === 1 && typeof policyApi.classify === 'function') {
    try {
      const policy = policyApi.classify(trimmed);
      if (policy) {
        const category = policy.category;
        if (typeof category === 'string' && GTOS_PLUS_CATEGORIES.has(category as GtosPlusCategory)) {
          return {
            raw: trimmed,
            verb: typeof policy.verb === 'string' ? policy.verb : '',
            category: category as GtosPlusCategory,
            ...(typeof policy.riskNote === 'string' ? { riskNote: policy.riskNote } : {}),
          };
        }
        return { raw: trimmed, verb: '', category: 'unknown', riskNote: 'GTOS+ 返回了无效的命令策略，需人工确认' };
      }
    } catch {
      return { raw: trimmed, verb: '', category: 'unknown', riskNote: 'GTOS+ 命令策略读取失败，需人工确认' };
    }
  }
  return classifyLegacyGtosCommand(trimmed);
}

export function isAllReadOnlyGtos(cmds: GtosApprovalCommand[]): boolean {
  return cmds.length > 0 && cmds.every(c => c.category === 'read');
}

export class GtosSnapshotManager {
  private snapshots: SaveSnapshot[] = [];
  private readonly maxSnapshots: number;

  constructor(maxSnapshots = 5) {
    this.maxSnapshots = maxSnapshots;
  }

  capture(bridge: GtIdleLiveBridge, reason: string, commands: string[]): SaveSnapshot | null {
    try {
      const rawSave = typeof bridge.Game.exportSave === 'function'
        ? bridge.Game.exportSave()
        : JSON.stringify(bridge.Game.state);
      if (!rawSave) return null;
      const snap: SaveSnapshot = {
        id: `snap_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        createdAt: Date.now(),
        reason,
        commands: [...commands],
        rawSave,
      };
      this.snapshots.unshift(snap);
      if (this.snapshots.length > this.maxSnapshots) {
        this.snapshots.length = this.maxSnapshots;
      }
      return snap;
    } catch {
      return null;
    }
  }

  list(): SaveSnapshot[] {
    return [...this.snapshots];
  }

  latest(): SaveSnapshot | null {
    return this.snapshots[0] ?? null;
  }

  rollback(bridge: GtIdleLiveBridge, snapshotId?: string): { ok: boolean; msg: string } {
    const snap = snapshotId
      ? this.snapshots.find(s => s.id === snapshotId)
      : this.snapshots[0];
    if (!snap) return { ok: false, msg: '没有可回滚的执行前快照' };
    if (typeof bridge.Game.importSave !== 'function') {
      return { ok: false, msg: '当前游戏运行时不支持 Game.importSave，无法自动回滚' };
    }
    try {
      bridge.Game.importSave(snap.rawSave);
      bridge.Game.save?.();
      bridge.render?.();
      this.snapshots = this.snapshots.filter(s => s.id !== snap.id);
      return { ok: true, msg: `已回滚至「${snap.reason}」执行前快照（${snap.commands.length} 条命令已撤销）` };
    } catch (e) {
      return { ok: false, msg: `回滚失败：${e instanceof Error ? e.message : String(e)}` };
    }
  }
}

export interface GtosExecItemResult {
  command: string;
  ok: boolean;
  changed: boolean;
  output: string;
}

export function executeGtosBatch(
  bridge: GtIdleLiveBridge,
  commands: string[],
  snapshots?: GtosSnapshotManager,
  reason = 'GTOS 批量执行',
): { results: GtosExecItemResult[]; snapshotId?: string; anyChanged: boolean } {
  if (typeof bridge.runGTOS !== 'function') {
    return {
      anyChanged: false,
      results: commands.map(c => ({
        command: c,
        ok: false,
        changed: false,
        output: '当前游戏版本未开放 runGTOS（需 GTIdle v0.13.7+）',
      })),
    };
  }

  const classified = commands.map(c => classifyGtosCommand(c, bridge.Game));
  const hasWrite = classified.some(c => c.category !== 'read');
  const snap = hasWrite && snapshots ? snapshots.capture(bridge, reason, commands) : null;
  if (hasWrite && snapshots && !snap) throw Error('无法创建写入前快照，整批 GTOS 命令已取消');

  // Resolve at execution time, after the usual approval and snapshot checks.
  // The optional console commits each write itself. Leave the native bridge intact.
  const enhanced = getGtosPlusHost(bridge.Game)?.runGTOS;
  const results: GtosExecItemResult[] = [];
  let anyChanged = false;

  for (const raw of commands) {
    const info = classifyGtosCommand(raw, bridge.Game);
    try {
      const res = enhanced ? enhanced(raw) : bridge.runGTOS(raw);
      if (res && typeof res.open === 'function') {
        if (info.verb === 'locate') {
          if (!nativeExit()) throw Error('请先完成当前操作');
          if (typeof matchMedia==='function' && matchMedia(mobilePanel).matches && !yieldOthers()) throw Error('请先收起当前面板');
          res.open();
          results.push({ command: raw, ok: true, changed: false, output: '已交给游戏定位目标设备' });
        } else {
          res.open();
          results.push({ command: raw, ok: true, changed: false, output: '已打开游戏原生交互窗口，请在界面中完成操作' });
        }
      } else {
        const changed = Boolean(res?.changed);
        if (changed) anyChanged = true;
        results.push({
          command: raw,
          ok: true,
          changed,
          output: String(res?.text ?? 'OK'),
        });
      }
    } catch (e) {
      results.push({
        command: raw,
        ok: false,
        changed: false,
        output: e instanceof Error ? e.message : String(e),
      });
    }
  }

  if (anyChanged && !enhanced) {
    try { bridge.Game.save?.(); } catch { /* ignore */ }
    try { bridge.render?.(); } catch { /* ignore */ }
  }

  return { results, snapshotId: snap?.id, anyChanged };
}
