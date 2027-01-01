import { fileURLToPath } from 'node:url';
// Offline, build/test only. No DOM, persistence, AppData, Tauri or network.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

export const buildId = '15e0b3d7d45d2dad5388ef8029355dd7e7bfbce75098e9ff60f80cc94f319f3a';
const hashes = {
  'content.js': 'f767f18e54ffa375bfc07017c4e70109635069b1e556eaffeea254edf944fdbe',
  'catalog.js': '448c4e0f32cf44128734d782c12c7360f81e35d7e46f2738fea3beca51120991',
  'engine.js': 'd81720ea5c67640c66ffb8cb814a428404bfe835e674c6d947bf8f42d3ee870d',
};
export const hash = bytes => createHash('sha256').update(bytes).digest('hex');

export function bootPre2(web = process.env.GTIDLE_WEB || fileURLToPath(new URL('../../../gtidle/web/', import.meta.url))) {
  if (!web) throw Error('请传入离线 pre2 web 目录');
  assert.equal(readFileSync(join(web,'build-id.txt'),'utf8').trim(), buildId, 'pre2 build-id');
  const ctx = vm.createContext({});
  const run = (code, filename) => vm.runInContext(code, ctx, { filename, displayErrors:false });
  run(`
    const localStorage = { getItem(){return null}, setItem(){}, removeItem(){} };
    Date.now = () => 1760000000000;
    Math.random = (()=>{let seed=1;return ()=>{
      let t=seed=(seed+0x6d2b79f5)>>>0;
      t=Math.imul(t^(t>>>15),t|1);
      t^=t+Math.imul(t^(t>>>7),t|61);
      return ((t^(t>>>14))>>>0)/4294967296;
    }})();
  `, 'pre2-fixture');
  for (const [file, expected] of Object.entries(hashes)) {
    const bytes = readFileSync(join(web,file));
    assert.equal(hash(bytes), expected, file + ' SHA-256');
    run(bytes.toString('utf8'), file);
    if (file === 'content.js') assert.deepEqual(JSON.parse(run('JSON.stringify(EDITION)')),
      {version:'1.0.0-pre2', moonOnly:false, elevator:true}, 'pre2 EDITION');
  }
  const rt = run(`({game:Game, catalog:{items:ITEMS,fuels:ELECTRIC.fuels}, version:EDITION.version,
    defs:{RECIPES,STRUCTURES,MILESTONES,Catalog,MV,SNOW_POOL,HARVEST_BALANCE,SMELTERY_ALLOYS,
          SMELTERY_BASIN,SMELTERY_FLUID_TEXTURES,TINKER_METALS,ORBIT,AGRICULTURE,EDITION}})`);
  rt.game.reset();
  return rt;
}
