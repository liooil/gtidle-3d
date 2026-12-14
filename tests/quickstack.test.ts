import { describe, expect, it } from 'vitest';
import { liveRenameNode, type GtIdleLiveBridge, type StorageCell } from '../src/userscript/bridge';
import { discardContainerFluid, discardTransferSource, quickStackBackpackToWorld, rankQuickStackTargets, transferToStorage } from '../src/userscript/transfer';

describe('快速归仓（Quick-Stack）算法', () => {
  it('按目标容器现有数量降序挑选最多者（并列按 id 稳定排序）', () => {
    const ranked = rankQuickStackTargets('iron', [
      { id: 'c1', inventory: { iron: 12, copper: 50 } },
      { id: 'c2', inventory: { iron: 128 } },
      { id: 'c3', inventory: { copper: 20 } },
      { id: 'c4', inventory: { iron: 128 } },
    ]);
    expect(ranked).toEqual([
      { id: 'c2', count: 128 },
      { id: 'c4', count: 128 },
      { id: 'c1', count: 12 },
    ]);
  });

  it('优先投入最多箱子；最多箱子满时自动顺延次多箱；跳过工具与实体格；忽略其他维度和垃圾桶', () => {
    const bag: (StorageCell | null)[] = [
      { item: 'iron', n: 32 },
      { item: 'copper', n: 64 },
      { item: 'wrench', n: 1 },                  // 工具：必须跳过
      { item: 'bucket', n: 1, entity: 'b1' },    // 实体桶：必须跳过
      { item: 'steel', n: 10 },                  // 本维度无箱子有钢：不移动
      { item: 'gold', n: 16 },                   // 仅下界箱子有金：跨维度不移动
    ];
    const chestState: Record<string, { slots: number; cells: StorageCell[]; inv: Record<string, number> }> = {
      cSmall: { slots: 10, cells: [{ item: 'iron', n: 10 }], inv: { iron: 10 } },
      cBigFull: { slots: 1, cells: [{ item: 'iron', n: 64 }], inv: { iron: 64 } }, // 最多但已满
      cCopperBig: { slots: 10, cells: [{ item: 'copper', n: 200 }], inv: { copper: 200 } },
      cCopperSmall: { slots: 10, cells: [{ item: 'copper', n: 50 }], inv: { copper: 50 } },
      cNether: { slots: 10, cells: [{ item: 'gold', n: 100 }], inv: { gold: 100 } },
    };

    let saved = 0;
    const bridge = {
      ui: { dim: 'overworld' },
      ITEMS: {
        chest: { name: '木箱', container: true, slots: 27 },
        trashItem: { name: '物品垃圾桶', container: false, slots: 0, trashKind: 'item' },
        iron: { name: '铁锭' },
        copper: { name: '铜锭' },
        steel: { name: '钢锭' },
        gold: { name: '金锭' },
        wrench: { name: '扳手', tool: true },
        bucket: { name: '铁桶' },
      },
      Game: {
        state: {
          devices: [],
          edges: [],
          positions: {},
          containers: [
            { id: 'cSmall', type: 'chest', dim: 'overworld', deployed: true, label: '次铁箱', inventory: chestState.cSmall.inv },
            { id: 'cBigFull', type: 'chest', dim: 'overworld', deployed: true, label: '满铁箱', inventory: chestState.cBigFull.inv },
            { id: 'cCopperBig', type: 'chest', dim: 'overworld', deployed: true, label: '主铜箱', inventory: chestState.cCopperBig.inv },
            { id: 'cCopperSmall', type: 'chest', dim: 'overworld', deployed: true, label: '副铜箱', inventory: chestState.cCopperSmall.inv },
            { id: 'cNether', type: 'chest', dim: 'nether', deployed: true, inventory: chestState.cNether.inv },
            { id: 'cTrash', type: 'trashItem', dim: 'overworld', deployed: true, inventory: { steel: 999 } },
          ],
        },
        storageCells: (id: string) => (id === 'inventory' ? bag : chestState[id]?.cells ?? []),
        moveStorageCell: (from: string, index: number, to: string) => {
          if (from !== 'inventory') throw new Error('unexpected from');
          const c = bag[index];
          if (!c) throw new Error('empty');
          const dst = chestState[to];
          if (!dst || dst.cells.length >= dst.slots) throw new Error('目标库存空间不足');
          dst.cells.push({ ...c });
          dst.inv[c.item] = (dst.inv[c.item] ?? 0) + c.n;
          bag[index] = null;
        },
        save: () => { saved++; },
      },
      render: () => {},
      attempt: (fn: () => unknown) => fn(),
    } as unknown as GtIdleLiveBridge;

    const summary = quickStackBackpackToWorld(bridge, 'overworld');
    expect(summary.ok).toBe(true);
    expect(summary.movedStacks).toBe(2);
    expect(summary.movedItems).toBe(96);
    expect(summary.skippedFull).toBe(0);
    expect(saved).toBe(1);

    // 铜进入数量最多的 cCopperBig（200 > 50）
    expect(chestState.cCopperBig.inv.copper).toBe(264);
    expect(chestState.cCopperSmall.inv.copper).toBe(50);
    // 铁尝试 cBigFull 满后自动顺延进入 cSmall
    expect(chestState.cSmall.inv.iron).toBe(42);
    expect(chestState.cBigFull.inv.iron).toBe(64);
    // 工具、实体桶、无匹配钢、跨维度金全部原封不动留在背包
    expect(bag.filter(Boolean).map(c => c!.item)).toEqual(['wrench', 'bucket', 'steel', 'gold']);
  });

  it('精准分堆搬运：支持仅移 1 个或半组，且目标箱满时自动合回原格保持原子性', () => {
    const bag: (StorageCell | null)[] = [{ item: 'iron', n: 64 }, null, null];
    const chest: (StorageCell | null)[] = [null];
    const fullChest: (StorageCell | null)[] = [{ item: 'copper', n: 64 }];

    const bridge = {
      ui: { dim: 'overworld' },
      ITEMS: { iron: { name: '铁锭' }, copper: { name: '铜锭' } },
      Game: {
        state: { devices: [], containers: [], edges: [], positions: {} },
        splitStorageCell: (_id: string, idx: number, n: number) => {
          const c = bag[idx]!;
          const empty = bag.indexOf(null);
          c.n -= n;
          bag[empty] = { item: c.item, n };
          return empty;
        },
        moveStorageCell: (from: string, idx: number, to: string, target: number | null) => {
          if (from === 'inventory' && to === 'inventory' && target !== null) {
            bag[target]!.n += bag[idx]!.n;
            bag[idx] = null;
            return;
          }
          const dst = to === 'cOk' ? chest : fullChest;
          const slot = dst.indexOf(null);
          if (slot < 0) throw new Error('目标库存空间不足');
          dst[slot] = { ...bag[idx]! };
          bag[idx] = null;
        },
      },
      attempt: (fn: () => unknown) => fn(),
    } as unknown as GtIdleLiveBridge;

    // 1) 精准移动 1 个铁锭到 cOk
    const r1 = transferToStorage(bridge, 'overworld', { kind: 'storage', ownerId: 'inventory', index: 0, item: 'iron', n: 64 }, 'cOk', null, 1);
    expect(r1.ok).toBe(true);
    expect(bag[0]).toEqual({ item: 'iron', n: 63 });
    expect(chest[0]).toEqual({ item: 'iron', n: 1 });

    // 2) 尝试移动半组 (32) 到满箱 cFull -> 失败并自动合回 bag[0] = 63，不残留拆分碎片
    const r2 = transferToStorage(bridge, 'overworld', { kind: 'storage', ownerId: 'inventory', index: 0, item: 'iron', n: 63 }, 'cFull', null, 32);
    expect(r2.ok).toBe(false);
    expect(bag[0]).toEqual({ item: 'iron', n: 63 });
    expect(bag[1]).toBeNull();
  });

  it('自定义重命名：容器调用原版 configureContainer、普通机器写入/清除 .label，超长与控制字符被拦截', () => {
    const chest: { id: string; type: string; label?: string } = { id: 'c10', type: 'chest' };
    const machine: { id: string; type: string; label?: string } = { id: 'd20', type: 'assembler' };
    let cfgCalls = 0;

    const bridge = {
      ITEMS: {
        chest: { name: '木箱', container: true, slots: 27 },
        assembler: { name: '组装机', device: true },
      },
      Game: {
        node: (id: string) => (id === 'c10' ? chest : id === 'd20' ? machine : null),
        configureContainer: (id: string, label?: string) => {
          cfgCalls++;
          if (id === 'c10') chest.label = label;
        },
      },
      attempt: (fn: () => unknown) => fn(),
    } as unknown as GtIdleLiveBridge;

    expect(liveRenameNode(bridge, 'c10', '  主力铁箱  ')).toEqual({ ok: true, label: '主力铁箱' });
    expect(cfgCalls).toBe(1);
    expect(chest.label).toBe('主力铁箱');

    expect(liveRenameNode(bridge, 'd20', '电路组装一号')).toEqual({ ok: true, label: '电路组装一号' });
    expect(machine.label).toBe('电路组装一号');

    // 留空恢复默认
    expect(liveRenameNode(bridge, 'd20', '   ')).toEqual({ ok: true, label: '' });
    expect(machine.label).toBeUndefined();

    // 超过 24 字符拒绝
    expect(liveRenameNode(bridge, 'd20', 'a'.repeat(25)).ok).toBe(false);
  });

  it('物品垃圾桶丢弃（整格与分堆）及液体容器丢弃（指定量与全部余液）', () => {
    const bag: ({ item: string; n: number } | null)[] = [{ item: 'stone', n: 64 }, null];
    const tank = { id: 'c2102', type: 'mod_IronTanks_goldTank_0', fluids: { sulfuricAcid: 48000 } };
    const bridge = {
      ui: { dim: 'garden1' },
      ITEMS: { stone: { name: '圆石' }, sulfuricAcid: { name: '硫酸', fluid: true } },
      Game: {
        storageEntity: (id: string) => (id === 'c2102' ? tank : null),
        splitStorageCell: (_owner: string, idx: number, n: number) => {
          const c = bag[idx]!;
          c.n -= n;
          bag[1] = { item: c.item, n };
          return 1;
        },
        discardStorageCell: (_owner: string, idx: number) => { bag[idx] = null; },
        discard: (fid: string, n: number, _dim?: string, cid?: string | null) => {
          if (cid === 'c2102') tank.fluids[fid as 'sulfuricAcid'] -= n;
        },
      },
      attempt: (fn: () => unknown) => fn(),
    } as unknown as GtIdleLiveBridge;

    // 1) 丢弃半组 (32)
    expect(discardTransferSource(bridge, 'garden1', { kind: 'storage', ownerId: 'inventory', index: 0, item: 'stone', n: 64 }, 32).ok).toBe(true);
    expect(bag[0]).toEqual({ item: 'stone', n: 32 });
    expect(bag[1]).toBeNull();

    // 2) 丢弃剩余整格 (32)
    expect(discardTransferSource(bridge, 'garden1', { kind: 'storage', ownerId: 'inventory', index: 0, item: 'stone', n: 32 }, 32).ok).toBe(true);
    expect(bag[0]).toBeNull();

    // 3) 储罐丢弃部分液体 (8000 mB) 再全部清空
    expect(discardContainerFluid(bridge, 'garden1', 'c2102', 'sulfuricAcid', 8000).ok).toBe(true);
    expect(tank.fluids.sulfuricAcid).toBe(40000);
    expect(discardContainerFluid(bridge, 'garden1', 'c2102', 'sulfuricAcid', 'all').ok).toBe(true);
    expect(tank.fluids.sulfuricAcid).toBe(0);
  });
});
