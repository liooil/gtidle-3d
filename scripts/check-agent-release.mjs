import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
const read = file => readFileSync(new URL(file, import.meta.url));
const user = read('../dist/gtidle-agent.user.js').toString();
const native = read('../dist/gtidle-agent.mp.js');
const version = user.match(/^\/\/ @version\s+(\d+\.\d+\.\d+)$/m)?.[1];
assert.ok(version && user.startsWith('// ==UserScript=='), 'Invalid release userscript');
assert.ok(native.toString().startsWith(`// GTIdle MP Agent v${version}\n`), 'Agent versions differ');
// The deployed plugin is adapted by New Colossus, so validate its own manifest.
const manifest = JSON.parse(read('../../gtidle/site/public/pwa/version.json'));
const plugin = manifest.plugins.find(p => p.id === 'gtidle-agent');
assert.equal(plugin?.url, '/plugins/gtidle-agent.js');
assert.equal(plugin.version, version, 'Site and userscript versions differ');
const hosted = read('../../gtidle/site/public/plugins/gtidle-agent.js');
assert.equal(hosted.length, plugin.bytes);
assert.equal(createHash('sha256').update(hosted).digest('hex'), plugin.digest);
console.log('Site plugin digest verified', plugin.digest);
for (const name of ['source_search', 'game_plan_materials', 'game_analyze_line', 'save_analyze_power']) {
  assert.ok(user.includes(name) && native.includes(name), `Missing shared tool: ${name}`);
}
console.log(`GTIdle Agent ${version} · multiplayer SHA-256 ${createHash('sha256').update(native).digest('hex')}`);
