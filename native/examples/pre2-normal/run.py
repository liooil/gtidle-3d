"""Only executes the standalone Rust binary. All checkpoints are CLI outputs."""
from pathlib import Path
import sys,os,json,subprocess,time,hashlib,shutil,gzip,argparse
here=Path(__file__).resolve().parent
root=here.parents[2]
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('through',nargs='?',type=int,help='last plan index, or segment count in archive mode')
parser.add_argument('--out',type=Path,help='new, empty directory for a standalone rerun')
parser.add_argument('--replay',action='store_true',help='local development run in the separate replay directory')
parser.add_argument('--pack',type=Path,help='command archive for a new run, requires --out')
parser.add_argument('--strict',action='store_true',help='halt on any difference from the recorded save hashes')
opts=parser.parse_args()
if opts.pack and not opts.out:parser.error('--pack requires --out')
if opts.strict and not opts.pack:parser.error('--strict requires --pack')
if opts.out and opts.replay:parser.error('choose either --out or --replay')
replay=opts.replay
out=opts.out.resolve() if opts.out else root/('.astra/pre2-native-replay' if replay else '.astra/pre2-native-run')
out.mkdir(parents=True,exist_ok=True)
if opts.out and any(out.iterdir()):parser.error('--out must be empty')
exe=out/'gtidle-test.exe'
if not exe.exists():shutil.copyfile(root/'native/target/gtos-dev/gtidle-test.exe',exe)
env=dict(os.environ,PATH=str(out))
sha=lambda f:hashlib.sha256(f.read_bytes()).hexdigest()
j=lambda f:json.loads(f.read_text(encoding='utf-8-sig'))
dump=lambda f,v:f.write_text(json.dumps(v,ensure_ascii=False,indent=1),encoding='utf8')
ver=subprocess.check_output([exe,'-V'],cwd=out,env=env).decode()
assert '1.0.0-pre2' in ver and '15e0b3d7d45d2dad5388ef8029355dd7e7bfbce75098e9ff60f80cc94f319f3a' in ver
idx=out/'chain.json'
chain=j(idx) if idx.exists() else []
def step(name,cmd,idle=0):
 prev=chain[-1] if chain else None
 assert name == steps[len(chain)]['name']
 file=out/(name+'.json')
 assert not file.exists()
 tmp=out/'candidate.json'
 assert not tmp.exists()
 if prev:
  inp=out/(prev['name']+'.json')
  assert sha(inp)==prev['sha']
  shutil.copyfile(inp,tmp)
 now=(prev['seen'] if prev else 1760000000000)+idle*1000
 lines=cmd.splitlines()
 assert not any(not x.strip() or x.split()[0] in ('give','sandbox','weather','wind','time','tp','date','speed-on') or x.startswith('speed on') for x in lines)
 args=[exe,tmp]+([] if prev else ['--new','--seed','18'])+['--now-ms',str(now),'-c',cmd]
 start=time.monotonic()
 r=subprocess.run(args,cwd=out,env=env,capture_output=True)
 wall=round((time.monotonic()-start)*1000)
 if r.returncode:
  if tmp.exists():tmp.rename(out/('rejected-'+str(time.time_ns())+'.json'))
  raise RuntimeError(name+' '+(r.stdout+r.stderr).decode(errors='replace')[-640:])
 s=j(tmp); b=s['timeBottle'];assert s['mode']=='demo' and b['rate']==1
 off=b['totalOffline']-(prev['totalOffline'] if prev else 0)
 assert abs(off-idle)<1e-4,(off,idle)
 row=dict(name=name,sha=sha(tmp),prev=prev['sha'] if prev else None,exe=sha(exe),seen=b['seenAt'],totalOffline=b['totalOffline'],offline=off,balance=b['seconds'],fee=off+(prev['balance'] if prev else 0)-b['seconds'],elapsed=s['environment']['elapsed'],clicks=s['stats']['clicks'],commands=len(lines),wall=wall,moon=s.get('space',{}).get('moonLanded',False),online=(s.get('orbit') or {}).get('online',False))
 (out/(name+'.log')).write_bytes(r.stdout+r.stderr)
 (out/(name+'.gtos')).write_text(cmd,encoding='utf8')
 tmp.rename(file);chain.append(row);dump(idx.with_suffix('.tmp'),chain);idx.with_suffix('.tmp').replace(idx)
 if opts.pack and row['sha']!=steps[len(chain)-1]['sha']:
  if opts.strict:raise RuntimeError('different checkpoint hash at '+name)
  if not (out/'first-difference.txt').exists():
   (out/'first-difference.txt').write_text(name,encoding='utf8')
   print('First hash difference:',name,flush=True)
 if len(chain)%10==0 or len(chain)>=437:print(name,row['elapsed'],row['balance'],wall,flush=True)
if __name__=='__main__':
 changes=j(out/'changes.json') if replay and (out/'changes.json').exists() else {}
 steps=[]
 if opts.pack:
  pack=json.loads(gzip.decompress(opts.pack.read_bytes()))
  assert pack['schema']=='gtos-command-sequence/v2' and pack['buildId'] in ver
  assert pack['seed']==18 and pack['startMs']==1760000000000
  steps=pack['segments'][:opts.through]
  import re
  for item in steps:
   assert set(item)=={'name','cmd','idle','exe','sha'}
   assert re.fullmatch(r'[A-Za-z0-9_-]+',item['name'])
   assert item['idle']>=0 and int(item['idle'])==item['idle']
   item['idle']=int(item['idle'])
 for i,r in enumerate([] if opts.pack else j(here/'earth.json')+j(here/'industry.json'),1):
  if opts.through is not None and i>opts.through:break
  if str(i) in changes:r=changes[str(i)]
  if r.get('joined'):continue
  steps.extend(r.get('before',[]))
  steps.append(r)
 assert len(chain)<=len(steps)
 for spec,logged in zip(steps,chain):
  assert spec['name']==logged['name'] and spec['idle']==logged['offline']
  assert (out/(logged['name']+'.gtos')).read_text(encoding='utf8')==spec['cmd']
 for r in steps[len(chain):]:step(r['name'],r['cmd'],r['idle'])
 if chain:print('segments',len(chain),'last',chain[-1]['name'],'online',chain[-1]['online'],chain[-1]['sha'])
 if opts.pack and len(steps)==len(pack['segments']) and not chain[-1]['online']:
  raise RuntimeError('Reached end of route without service')
