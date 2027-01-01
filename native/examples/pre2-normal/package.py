"""Publish a command-only archive plus the verified run ledger. No save import."""
import json, gzip, hashlib, ast
from pathlib import Path

here=Path(__file__).resolve().parent
root=here.parents[2]
out=root/'.astra/pre2-native-run'
docs=root/'docs'
read=lambda f:json.loads(f.read_text(encoding='utf8'))
encode=lambda v:(json.dumps(v,indent=2,ensure_ascii=False)+'\n').encode()
sha=lambda f:hashlib.sha256(f.read_bytes()).hexdigest()
m=read(out/'readback.json')
rows=read(out/'chain.json')
assert m['chainSha256']==sha(out/'chain.json') and m['sha']==rows[-1]['sha']
assert m['moon'] and m['online'] and m['lift'] and m['normal']=='demo' and m['seed']==18
assert len(m['stages'])==29 and sum(x['paid'] for x in m['delivered'])==2711
labels=next(ast.literal_eval(line[7:]) for line in (root/'.astra/pre2-roadmap/poster.py').read_text(encoding='utf-8-sig').splitlines() if line.startswith('labels='))
for s,label in zip(m['stages'],labels,strict=True):s['label']=label
for k,t in m['sum'].items():assert sum(s[k] for s in m['stages'])==t
pack=dict(schema='gtos-command-sequence/v2',seed=m['seed'],buildId=m['buildId'],startMs=m['startedAtMs'],segments=[])
for i,r in enumerate(rows):
    p=out/r['name']
    cmd=p.with_suffix('.gtos').read_text(encoding='utf8')
    assert len(cmd.splitlines())==r['commands'] and 'engine' not in r
    assert r['prev']==(rows[i-1]['sha'] if i else None)
    assert sha(p.with_suffix('.json'))==r['sha']
    pack['segments'].append(dict(name=r['name'],idle=r['offline'],cmd=cmd,exe=r['exe'],sha=r['sha']))
assert len(pack['segments'])==m['sum']['segments']
route=here/'route.json.gz'
route.write_bytes(gzip.compress(encode(pack),mtime=0))
m.update(schema='pre2-normal-clear/v2-native',runtime='GTOS Rust gtos-dev',routeSha256=sha(route),
         limits=['开发时钟，命令在纯原生 CLI 执行','分段开发实跑，编译哈希逐段保存，不保证统一新版本逐段复现','原版只作读回和抽样对照，未证明全程逐帧等价'])
m['trial']['previousCheckpointSeconds']=rows[-2]['elapsed']
assert m['sum']['time']==m['sum']['elapsed']+m['sum']['offline']
assert sum(s['time'] for s in m['stages'])==m['sum']['time']
assert m['trial']['firstOnlineTimeSeconds']==m['trial']['firstOnlineCheckpointSeconds']+rows[-1]['totalOffline']
assert m['trial']['previousCheckpointTimeSeconds']==rows[-2]['elapsed']+rows[-2]['totalOffline']
assert not rows[-2]['online'] and rows[-1]['online']
(docs/'pre2-normal-clear-data.json').write_bytes(encode(m))
a=m['sum']; t=m['trial']
doc=f"""# 新巨像通航实测 · 纯原生 GTOS

**1.0.0-pre2 · 普通档 demo · seed 18**　[路线图](pre2-clear-roadmap.md) · [完整账单](pre2-normal-clear-data.json) · [命令包](../native/examples/pre2-normal/route.json.gz) · [复核说明](../native/examples/pre2-normal/README.md)

从空目录新建普通档。共 {a['segments']:,} 个成功检查点，每段复制前一段输出，所有动作均由 Rust CLI 执行。只用开发时钟推进时间并按正常规则结算离线额度。不用沙盒、赠物、预置档或改档。原版独立读回 29 个阶段末档，终档已登月、太空电梯正式通航、最终任务 `lift-online` 完成。

### 通航时结算

- 玩家总用时 **{a['time']:,} 秒**（wait 推进 {a['elapsed']:,} 秒 + 正常离线结算 {a['offline']:,} 秒）。成功段 CLI 子进程累计 {a['wallMs']/1000:,.3f} 秒，包含启动与存盘，不包含失败重试、编译与人工排查。这个数不代表发布版游玩时长。
- **{a['commands']:,}** 行 GTOS = {a['nonWaitActions']:,} 条非等待操作 + {a['waitCommands']:,} 条等待 + {a['queries']:,} 条查询。批量命令按行计。游戏统计点击 **{a['clicks']:,}** 次。
- 瓶秒结算：离线 {a['offline']:,} 秒按正常规则转为等量瓶秒，动作扣费 {a['fee']:,}，余额 {m['balance']:,}。开局额度另耗 {a['starter']} 点。
- 非可选 {m['required']}/173，主线标记 {m['main']}/156，全部 {m['all']}/205。缺少的非可选项为 {', '.join(m['gaps'])}。科研 {len(m['studies'])} 项，机队装机合计 {m['fleet']:,}，着陆 {len(m['landed'])} 处。
- 期间随开发更新原生程序，共 {len(m['binaries'])} 个可执行文件哈希。此表只记这条连续存档链。新编译版的调度、掉落以及合同编号可能改变后续指令，不能保证用一个版本逐行照抄就能复现。独立复跑的数据没有并入此表。

### 试车与终点

建塔前原版读回已付清 **2,711 件**。用 ZPM 反应堆接通电梯 {t['machine']}，按 {t['eut']:,} EU/t 累积有效供电 {t['paidSeconds']} 秒，合计 {t['EU']:,} EU。玩家用时第 {t['startTimeSeconds']:,} 秒启动，供电有间断。第 {t['previousCheckpointTimeSeconds']:,} 秒尚未通航，再推进 1 秒后确认通航。两次检查相隔 1 秒，无法从它们断言更精确的触发时刻。

### 逐阶段账单

阶段用时 = wait 推进的游戏秒 + 正常离线秒。操作列不含等待。第 24 段集中采集与战斗，没有执行等待，259,200 秒用时全部来自离线。阶段末档名加上 .json 即本地证据文件，完整哈希见账单；用时两分项保留在账单 JSON。

|阶段|用时|命令|操作|等待|查询|点击|扣费|瓶秒余量|阶段末档|
|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
"""
for s in m['stages']:
    doc+=f"|{s['n']} {s['label']}|"+'|'.join(f"{s[k]:,}" for k in ('time','commands','nonWaitActions','waitCommands','queries','clicks','fee','balance'))+f"|`{s['end']}`|\n"
doc+=f"""
### 校验入口

- 内容构建 `{m['buildId']}`
- 链清单 `.astra/pre2-native-run/chain.json`，SHA-256 `{m['chainSha256']}`
- 终档 `.astra/pre2-native-run/{m['prefix']}.json`，SHA-256 `{m['sha']}`
- 纯指令包 SHA-256 `{m['routeSha256']}`。包内没有存档或脚本执行器。
- 原版读取能确认保存结果。动作抽检能确认所比字段，无法证明所有随机序列、并行调度和每个游戏帧完全相同。
"""
(docs/'pre2-normal-clear.md').write_text(doc,encoding='utf8')
print(m['routeSha256'],len(rows),len(m['binaries']))
