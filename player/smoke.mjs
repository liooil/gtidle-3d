import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const exe = resolve(process.argv[2] ?? 'target/GTIdle-v0.13.12-Test-T3.0-Windows-x64.exe');
const sha = process.argv[3] ?? process.env.GTIDLE_BUILD_SHA ?? 'dev/unknown';
const cwd = mkdtempSync(join(tmpdir(), 'gtidle-player-smoke-'));
const file = join(cwd, '合成 测试.json');
const read = () => readFileSync(file, 'utf8');
let checks = 0;
function run(args, status = 0, input = '') {
  const r = spawnSync(exe, args, {
    cwd, input, env: { SystemRoot: process.env.SystemRoot, PATH: '' },
    encoding: 'utf8', timeout: 30000,
  });
  assert.equal(r.status, status, JSON.stringify({args, error: r.error, out: r.stdout, err: r.stderr}));
  ++checks;
  return r.stdout;
}
try {
  const version = run(['--version']).trim();
  assert.match(version, /GTIdle 0\.13\.12 · CLI T3\.0/);
  assert.ok(version.endsWith('commit ' + sha), version);
  assert.equal(run(['-V']).trim(), version);
  const help = run(['--help']);
  for (const s of ['--no-repl','--save-interval','@after','autosave [秒|off]','disable','enable','--version']) {
    assert.ok(help.includes(s), s);
  }
  assert.match(help, /status\s+progress\s+goal/);
  assert.doesNotMatch(help, /--now-ms|clock tick/);
  assert.doesNotMatch(run(['--no-repl', '--help']), /@after/);
  assert.match(run(['--licenses']), /serde_json/);
  assert.ok(JSON.parse(run([file,'--json','--read-only','--rounds=1'], 1)).error);
  assert.match(run([file,'--new','--seed','18','-c','status']), /GTIdle 0\.13\.12 demo overworld/);
  const before = read();
  run([file,'--new','-c','save'], 1);
  assert.match(run([file,'--read-only','-c','autosave']), /只读/);
  for (const command of ['save','autosave 1','autosave off']) {
    run([file,'--read-only','-c',command], 1);
  }
  for (const command of ['run 60','wait 1','clock tick','pause d2','resume d2','autosave 0','autosave 86401']) {
    run([file,'-c',command], 1);
  }
  run(['gtos',file,'-c','status'], 1);
  run([file,'--no-repl','-c','status'], 1);
  const stats = JSON.parse(run([file,'--no-repl','--read-only','--rounds','1','--json']));
  assert.deepEqual([stats.noRepl,stats.rounds,stats.elapsedTicks,stats.writes,stats.written], [true,1,80,0,false]);
  for (const key of ['simulationMs','factoryMs','saveMs','lagTicks','load']) assert.ok(Number.isFinite(stats[key]));
  assert.equal(read(),before);
  assert.match(run([file],0,'status\nautosave off\nsave\nquit\n'), /demo overworld[\s\S]*自动保存已关闭[\s\S]*已保存/);
  assert.match(run([file,'-c','autosave 3\nautosave\nsave']), /自动保存每 3 秒[\s\S]*已保存/);
  const old = JSON.parse(before);
  for (const key of ['nativeClockVersion','nativeActionRng','nativeStarter']) delete old[key];
  old.nativeRecipeRng = 18;
  old.timeBottle.seenAt = 1000;
  old.timeBottle.seconds = 0.025;
  writeFileSync(file, JSON.stringify(old));
  assert.match(run([file,'-c','save']), /已保存/);
  const migrated = JSON.parse(read());
  assert.equal(migrated.nativeClockVersion,1);
  assert.equal(migrated.timeBottle.seconds,0.025);
  assert.equal(migrated.timeBottle.seenAt,migrated.last);
  assert.equal(migrated.environment.elapsed,old.environment.elapsed);
  assert.match(run([file,'--read-only','-c','status']), /GTIdle 0\.13\.12 demo overworld/);
  console.log('PASS', checks, 'isolated player invocations,', version);
} finally {
  rmSync(cwd,{recursive:true,force:true});
}
