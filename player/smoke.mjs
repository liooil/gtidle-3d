import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
const exe = 'target/GTIdle-v0.13.11-Test-T2.3-Windows-x64.exe';
for (const flag of ['--help','--licenses']) {
  const r=spawnSync(exe,[flag],{encoding:'utf8', timeout:5000});
  assert.equal(r.status,0,r.stderr);
  assert.match(r.stdout,flag==='--help'?/--save-interval/:/serde_json/);
}
const invalid=spawnSync(exe,['catalog.json','--json','--read-only','--rounds=1'],{encoding:'utf8',timeout:10000});
assert.equal(invalid.status,1);
assert.ok(JSON.parse(invalid.stdout).error);
