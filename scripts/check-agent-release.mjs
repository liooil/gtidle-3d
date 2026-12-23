import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
const read = file => readFileSync(new URL(file, import.meta.url));
const user = read('../dist/gtidle-agent.user.js').toString();
const native = read('../dist/gtidle-agent.mp.js');
const version = user.match(/^\/\/ @version\s+(\d+\.\d+\.\d+)$/m)?.[1];
assert.ok(version && user.startsWith('// ==UserScript=='), 'Invalid release userscript');
assert.ok(native.toString().startsWith(`// GTIdle MP Agent v${version}\n`), 'Agent versions differ');
assert.ok(native.equals(read('../../gtidle-multiplayer/public/gtidle-agent.js')), 'Multiplayer agent out of date');
assert.ok(read('../../gtidle-multiplayer/public/mp-client.js').includes('gtidle-agent-scope'), 'Multiplayer loader missing');
for (const name of ['source_search', 'game_plan_materials', 'game_analyze_line', 'save_analyze_power']) {
  assert.ok(user.includes(name) && native.includes(name), `Missing shared tool: ${name}`);
}
console.log(`GTIdle Agent ${version} · multiplayer SHA-256 ${createHash('sha256').update(native).digest('hex')}`);
