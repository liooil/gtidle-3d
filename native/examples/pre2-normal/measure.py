"""Reconcile CLI logs against successful checkpoints; never edit a save."""
from pathlib import Path
from collections import Counter,defaultdict
import json,re,hashlib,sys
root=Path(__file__).resolve().parents[3]
out=root/('.astra/pre2-native-replay' if '--replay' in sys.argv else '.astra/pre2-native-run')
changes=json.loads((out/'changes.json').read_text(encoding='utf8')) if '--replay' in sys.argv else {}
steps=[]
index=0
for p in ['earth','industry']:
 for r in json.loads(Path(__file__).with_name(p+'.json').read_text(encoding='utf8')):
  index+=1
  r=changes.get(str(index),r)
  if r.get('joined'):continue
  stage=r['name'].split('-')[1]
  steps.extend((stage,x) for x in [*r.get('before',[]),r])
chain=json.loads((out/'chain.json').read_text(encoding='utf8'))
total=Counter()
groups=defaultdict(Counter)
labels={}
prev={}
for r,(stage,plan) in zip(chain,steps,strict=False):
 name=r['name']
 assert plan['name']==name and r['prev']==prev.get('sha')
 cmd=(out/(name+'.gtos')).read_text(encoding='utf8')
 assert cmd==plan['cmd']
 labels.setdefault(stage,dict(start=name)).update(end=name,sha=r['sha'],balance=r['balance'])
 lines=cmd.splitlines()
 query=sum(bool(re.match(r'^(status|fees|inventory|info|flows|goal|power|ports|parts|links|space|storage|pad-info)( |$)|^(speed|wither|dim|elevator)$',l)) for l in lines)
 times=[float(l.split()[1])for l in lines if l.startswith('wait ')]
 elapsed=r['elapsed']-prev.get('elapsed',0)
 assert abs(elapsed-sum(times))<1e-5,(name,elapsed,sum(times))
 log=(out/(name+'.log')).read_text(encoding='utf8')
 fees=re.findall(r'耗瓶 ([\d.]+) 秒 +开局额度消耗 (\d+)',log)
 assert sum(float(f)for f,a in fees)==r['fee'],(name,fees,r['fee'])
 delta=dict(segments=1,commands=len(lines),queries=query,waitCommands=len(times),actions=len(lines)-query,nonWaitActions=len(lines)-query-len(times),elapsed=elapsed,offline=r['offline'],time=elapsed+r['offline'],fee=r['fee'],starter=sum(int(a)for f,a in fees),wallMs=r['wall'],clicks=r['clicks']-prev.get('clicks',0))
 total.update(delta);groups[stage].update(delta)
 prev=r
assert len(steps)>=len(chain) and prev==chain[-1]
print(total)
report=dict(sum=total,stages=[dict(n=k,**labels[k],**v)for k,v in groups.items()],sha=prev['sha'],prefix=prev['name'],online=prev['online'],balance=prev['balance'],chainSha256=hashlib.sha256((out/'chain.json').read_bytes()).hexdigest())
(out/'metrics.json').write_text(json.dumps(report,indent=1),encoding='utf8')
