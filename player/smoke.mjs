import { spawnSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import assert from 'node:assert/strict';
const exe = 'target/GTIdle-v0.13.12-Test-T2.3-Windows-x64.exe';
for (const flag of ['--help','--licenses']) {
  const r=spawnSync(exe,[flag],{encoding:'utf8', timeout:5000});
  assert.equal(r.status,0,r.stderr);
  assert.match(r.stdout,flag==='--help'?/--save-interval/:/serde_json/);
}
const gtosHelp=spawnSync(exe,['gtos','--help'],{encoding:'utf8',timeout:5000});
assert.equal(gtosHelp.status,0,gtosHelp.stderr);
assert.match(gtosHelp.stdout,/gtidle-test gtos \[--new\]/);
assert.match(gtosHelp.stdout,/status\s+progress\s+goal/);
const invalid=spawnSync(exe,['catalog.json','--json','--read-only','--rounds=1'],{encoding:'utf8',timeout:10000});
assert.equal(invalid.status,1);
assert.ok(JSON.parse(invalid.stdout).error);
const temp='target/smoke-gtos.json'; if (existsSync(temp)) rmSync(temp);
try {
  const made=spawnSync(exe,['gtos',temp,'--new','--seed','18','-c','status'],{encoding:'utf8',timeout:15000});
  assert.equal(made.status,0,made.stderr || made.stdout);
  const query=spawnSync(exe,['gtos',temp,'--read-only','-c','status'],{encoding:'utf8',timeout:15000});
  assert.equal(query.status,0,query.stderr || query.stdout);
  assert.match(query.stdout,/GTIdle 0\.13\.12 demo overworld/);
} finally { if (existsSync(temp)) rmSync(temp); }
