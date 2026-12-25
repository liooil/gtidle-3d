import { describe, expect, it } from 'vitest';
import { filterItemIds, inventoryFirst } from '../src/userscript/port-filter';

describe('容器物品端口候选', () => {
  const catalog = {
    wood: {}, water: { fluid: true }, iron: {}, chest: { container: true },
    coal: {}, drill: { device: true }, copper: {}, saw: { tool: true },
  };

  it('按目录顺序稳定分区，不按库存插入顺序或数量排序', () => {
    const ids = Object.freeze(['wood', 'iron', 'coal', 'copper']);
    const stock = Object.freeze({ copper: 64, iron: 1 });
    expect(inventoryFirst(ids, stock)).toEqual(['iron', 'copper', 'wood', 'coal']);
  });

  it('缺失、空库存、非正数和目录外物品均不影响顺序', () => {
    const ids = filterItemIds(catalog);
    const inventories: Array<Record<string, number> | undefined> = [undefined, {}, { copper: 0, coal: -1, missing: 9 }];
    for (const stock of inventories) {
      expect(inventoryFirst(ids, stock)).toEqual(['wood', 'iron', 'coal', 'copper']);
    }
  });

  it('排除流体、容器、设备、工具，即使库存中有这些物品', () => {
    const stock = { water: 1, chest: 2, drill: 3, saw: 1, coal: 1 };
    expect(inventoryFirst(filterItemIds(catalog), stock)).toEqual(['coal', 'wood', 'iron', 'copper']);
  });

  it('搜索只保留合法命中并在两组内保留命中顺序', () => {
    const hits = ['coal', 'copper', 'unknown', 'water', 'wood', 'iron', 'constructor'];
    const stock = { iron: 1, copper: 1, unknown: 2, water: 1 };
    expect(inventoryFirst(filterItemIds(catalog, hits), stock)).toEqual(['copper', 'iron', 'coal', 'wood']);
    expect(inventoryFirst(['wood', 'copper'], stock)).toEqual(['copper', 'wood']);
    expect(inventoryFirst([], stock)).toEqual([]);
  });

  it('先分区再分页，末页的库存项可出现在首页且不重复', () => {
    const ids = Array.from({ length: 193 }, (_, i) => String(i));
    const ordered = inventoryFirst(ids, { 192: 1, 97: 1 });
    expect(ordered.slice(0, 96)).toEqual(['97', '192', ...ids.slice(0, 94)]);
    expect(ordered.slice(96)).toEqual(ids.filter(id => id !== '97' && id !== '192').slice(94));
  });
});
