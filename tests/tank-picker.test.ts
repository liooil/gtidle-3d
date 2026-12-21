import { describe, expect, it, vi } from 'vitest';
import type { GtIdleLiveBridge } from '../src/userscript/bridge';
import { readyTank, tankChoices, tankPlan } from '../src/userscript/tank-picker';

function fixture() {
  const data = { material: 'iron', width: 3, height: 4, wall: 'plate', gauge: 'glass' };
  const row = { id: 'recipe', out: 'mini', name: '铁质蓄水器 3×3×4', input: { plate: 33, valve: 1 } };
  const bridge = {
    Game: { state: {}, buildMax: vi.fn(() => 0) },
    STRUCTURES: [row, { id: 'big', out: 'big' }, { id: 'machine', out: 'machine' }],
    ITEMS: { mini: { rcTank: data }, big: { rcTank: { ...data, width: 9, height: 8, material: 'stainless' } } },
  } as unknown as GtIdleLiveBridge;
  return { bridge, game: bridge.Game, row };
}

describe('RC 蓄水器规格', () => {
  it('枚举原生配方而非拼接 ID，并排除普通结构', () => {
    const { bridge } = fixture();
    const choices = tankChoices(bridge);
    expect(choices.map(t => [t.row.id, t.out, t.limit])).toEqual([['recipe', 'mini', 9], ['big', 'big', 265]]);
    expect(choices[0].label).toBe('铁质');
  });

  it('原生上限优先，清理非法输入后用同一配置查询材料和可建数', () => {
    const { bridge, game } = fixture();
    const limit = vi.fn(() => 6);
    Object.assign(game, { tankGaugeLimit: limit });
    game.structureInputs = vi.fn(() => ({ custom: 10 }));
    const tank = tankChoices(bridge)[0];
    expect(limit).toHaveBeenCalledWith('mini');
    for (const [count, gauges] of [[NaN, 0], [-3, 0], [1.5, 1], [9, 6]]) {
      expect(tankPlan(game, tank, count)).toEqual({ gauges, input: { custom: 10 }, max: 0 });
      expect(game.structureInputs).toHaveBeenLastCalledWith('recipe', { gauges });
      expect(game.buildMax).toHaveBeenLastCalledWith('recipe', { gauges });
    }
  });

  it('回退时只替换壁板，不改原生配方或阀门', () => {
    const { bridge, game, row } = fixture();
    expect(tankPlan(game, tankChoices(bridge)[0], 99).input).toEqual({ plate: 24, valve: 1, glass: 9 });
    expect(row.input).toEqual({ plate: 33, valve: 1 });
  });

  it('仅看可用时计入用玻璃补足壁板的规格，仍遵守原生可建判断', () => {
    const { bridge, game } = fixture();
    const tank = tankChoices(bridge)[0];
    const stock: Record<string, number> = { plate: 28, glass: 5 };
    const pick = () => readyTank(game, [tank], id => stock[id] ?? 0);
    expect(pick()).toBeUndefined();
    game.buildMax = (_, opts) => opts?.gauges === 5 ? 1 : 0;
    expect(pick()).toEqual({ tank, gauges: 5 });
    stock.glass--;
    expect(pick()).toBeUndefined();
    game.state.mode = 'sandbox';
    game.buildMax = () => 1;
    expect(pick()?.gauges).toBe(0);
  });

  it('停用结构仅读静态材料，不触发游戏调用', () => {
    const { bridge, game, row } = fixture();
    Object.assign(row, { retiredStructure: true });
    game.structureInputs = vi.fn();
    expect(tankPlan(game, tankChoices(bridge)[0], 1)).toEqual({ input: row.input, max: 0, gauges: 0 });
    expect(game.structureInputs).not.toHaveBeenCalled();
    expect(game.buildMax).not.toHaveBeenCalled();
  });
});
