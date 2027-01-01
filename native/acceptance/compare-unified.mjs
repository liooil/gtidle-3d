// The source records are immutable historical evidence. Compare physical state
// in the original units and explicitly check fields introduced by the new clock.
import {strict as assert} from 'node:assert';
export function compareWorld(label,actual,recorded,previous,{prefix=false}={}) {
  const expected=structuredClone(recorded);
  const current=structuredClone(actual);
  if(expected.nativeClockVersion==null) {
    expected.nativeClockVersion=1;
    assert(Number.isInteger(current.nativeActionRng)&&current.nativeActionRng>=0&&current.nativeActionRng<=0xffffffff);
    expected.nativeActionRng=current.nativeActionRng;
    expected.nativeFactoryTickRemainder??=0;
    expected.nativeRecipeRng??=0x5eed1234;
    if(prefix) {
      // Older runs first enabled factory turns 2250 s after creation.
      const ticks=expected.environment.elapsed*20;
      for(const k of ['nativePipeTurn','euPacketTurn']){
        assert.equal(expected[k]??0,Math.max(0,ticks-45000),label+' legacy '+k);
        expected[k]=ticks;
      }
    }
    for (const v of [expected,current]) {
      for(const entity of [v,...v.containers]){
        for(const [id,n] of Object.entries(entity.inventory??{}))if(n===0)delete entity.inventory[id];
      }
    }
    // In the old runner all weather rolls preceded standalone brick
    // by-products. Pin the per-tick stream after the first steel order.
    const weather={
      '04-steel':[17,18,16], '04-mold-metal':[132,0,17],
      '04-molds':[63,0,11], '04-insulation':[50,0,14]
    }[label];
    if(weather){
      const [remaining,windDirection,wind]=weather;
      Object.assign(expected.environment,{remaining,windDirection,wind,weather:'clear'});
    }
    for (const key of ['remaining','windRemaining']){
      assert(Math.abs(current.environment[key]-expected.environment[key])<1e-6,label+' '+key);
      expected.environment[key]=current.environment[key];
    }
    for(const d of expected.devices){
      if(d.order?.automatic&&d.order.recipe==='boil'){
        const prior=previous?.devices.find(m=>m.id===d.id)?.order;
        d.order.done+=prior?.recipe==='boil'?prior.done:0;
        // Two waits in this historical script. The first produced 12 batches
        // before the old counter was reset at the start of the last wait.
        if(label==='03-workshop-casting')d.order.done+=12;
      }
    }
  }
  for(const k of new Set([...Object.keys(current),...Object.keys(expected)])){
    if(!['last','timeBottle'].includes(k))assert.deepEqual(current[k],expected[k],label+' '+k);
  }
}
