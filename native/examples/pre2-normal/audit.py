"""Offline verification of the native-only chain. This never writes a save."""
from pathlib import Path
import hashlib,json,collections,sys
here=Path(__file__).resolve().parent
out=here.parents[2]/('.astra/pre2-native-replay' if '--replay' in sys.argv else '.astra/pre2-native-run')
read=lambda f:json.loads(f.read_text(encoding="utf-8-sig"))
route=read(here/'earth.json')+read(here/'industry.json')
if '--replay' in sys.argv:
 changes=read(out/'changes.json')
 route=[changes.get(str(i),v)for i,v in enumerate(route,1)]
route=[x for r in route if not r.get('joined') for x in [*r.get('before',[]),r]]
chain=read(out/'chain.json')
assert len(chain)<=len(route)
prev=None
ops=collections.Counter()
reports=[]
for i,r in enumerate(chain):
 spec=route[i]
 assert spec['name']==r['name'] and r['prev']==prev and 'engine' not in r
 name=out/r['name']
 cmd=name.with_suffix('.gtos').read_text(encoding='utf8')
 assert cmd==spec['cmd'] and r['commands']==len(cmd.splitlines()),name
 for l in cmd.splitlines():
  tokens=l.split()
  assert tokens[0] not in ("give","sandbox","tp","weather","time","speed-on","set","seed","wind","date") and (tokens[0]!='speed' or len(tokens)==1 or tokens[1]=='off'),l
  ops[tokens[0]]+=1
 raw=name.with_suffix('.json').read_bytes()
 prev=hashlib.sha256(raw).hexdigest()
 assert r['sha']==prev
 s=json.loads(raw)
 assert s['mode']=='demo' and s['timeBottle']['rate']==1
 b=s['timeBottle']
 assert (b['seconds'],b['totalOffline'],s['environment']['elapsed'],s['stats']['clicks'])==(r['balance'],r['totalOffline'],r['elapsed'],r['clicks'])
 assert abs(spec['idle']-r['offline'])<1e-5
 assert abs((chain[i-1]['balance'] if i else 0)+r['offline']-r['fee']-r['balance'])<1e-5 and r['fee']>=0
 assert (out/(r['name']+'.log')).exists()
 assert r['seen']==b['seenAt']
 if i and r['elapsed']<chain[i-1]['elapsed']:raise AssertionError(name)
 if r['online']:assert s['orbit']['online'] and s['space']['moonLanded']
print('chain',len(chain),'commands',sum(ops.values()),'wait',ops['wait'],'fees',sum(r['fee']for r in chain),'CLI wall ms',sum(r['wall']for r in chain),'last',chain[-1])
if '--final' in sys.argv:
 assert len(chain)==len(route) and s['orbit']['online'] is True
