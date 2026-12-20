import { describe, expect, it, vi } from 'vitest';
import { assembledLayers, placementState, shortages } from '../src/core/hologram';
import { liveBuildStructure, type GtIdleLiveBridge } from '../src/userscript/bridge';

function fixture() {
  const placeFactoryEntity = vi.fn(() => ({ id: 'd9' }));
  const moveNode = vi.fn();
  const bridge = { ui: {}, attempt: (fn: () => unknown) => fn(), Game: {
    state: { positions: { 'connection:overworld:d1': { x: 320, y: 0, w: 300, h: 560 } } },
    cardSize: () => ({ width: 300, height: 560 }), placeFactoryEntity, moveNode,
  } } as unknown as GtIdleLiveBridge;
  return { bridge, placeFactoryEntity, moveNode };
}

describe('holographic construction', () => {
  it('prioritizes collisions and lists only missing quantities', () => {
    expect(placementState(true, false)).toBe('conflict');
    expect(placementState(false, false)).toBe('missing');
    expect(placementState(false, true)).toBe('ok');
    expect(shortages({brick: 26, steel: 2}, id => id === 'brick' ? 20 : 3)).toEqual([{id:'brick', missing:6}]);
  });
  it('builds up from the base without exceeding the roof', () => {
    expect([0, 219, 220, 440, 1000].map(ms => assembledLayers(ms, 3))).toEqual([1,1,2,3,3]);
  });
  it('does not spend materials when a neighboring 2D card would overlap', () => {
    const { bridge, placeFactoryEntity } = fixture();
    expect(liveBuildStructure(bridge, 'overworld', 'cokeOven', {x:1,y:1,type:'cokeOven'}).ok).toBe(false);
    expect(placeFactoryEntity).not.toHaveBeenCalled();
  });
  it('converts cell coordinates and moves exactly the created building', () => {
    const { bridge, moveNode, placeFactoryEntity } = fixture();
    const result = liveBuildStructure(bridge, 'overworld', 'cokeOven', {x:4,y:2,type:'cokeOven'});
    expect(result).toEqual({ok:true,id:'d9',relocated:true});
    expect(placeFactoryEntity).toHaveBeenCalledTimes(1);
    expect(moveNode).toHaveBeenCalledWith('d9',640,640);
  });
  it('reports placement fallback without attempting to construct twice', () => {
    const { bridge, moveNode, placeFactoryEntity } = fixture();
    moveNode.mockImplementation(() => { throw Error('occupied'); });
    expect(liveBuildStructure(bridge, 'overworld', 'cokeOven', {x:4,y:2,type:'cokeOven'})).toEqual({ok:true,id:'d9',relocated:false});
    expect(placeFactoryEntity).toHaveBeenCalledTimes(1);
  });
});
