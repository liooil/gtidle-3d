// Deterministic text excerpts from the standalone player. Keep the complete command
// output beside the excerpts. No rendering API and no save writes are involved.
import {strict as assert} from 'node:assert';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
const dir=resolve(process.argv[2]),out=resolve(process.argv[3]);
const real=dir===resolve('native/acceptance/release');
const exe=resolve('native/target/release/gtidle-test'+(process.platform==='win32'?'.exe':''));
const read=p=>readFileSync(p,'utf8');
mkdirSync(out);
const sections=[
  ['矿机与矿仓',[
    ['05-mine-frame','info dig','info mineStock'],
    ['05-mine-shift','power dig','info mineStock','flows']
  ]],
  ['值班前后，供水、原油与电网',[
    ...['11-watch-ready','11-watch','11-watch-reload'].map(k=>[k,'power dig','power deepmine','power LCR','info oilwell','info west','info oilStill','flows'])
  ]],
  ['洁净室与工作站',[
    ['09-cleanroom','info clean','power clean'],
    ['09-workstations','info clean','info mvCircuitAssembler','inventory circuitEV'],
    ['09-mainframes','info clean','inventory circuitIV']
  ]],
  ['航天备料与专罐',[
    ['10-lunar-plates','info imploder','inventory heavyDutyPlateT1','inventory stainlessSteelTinyDust'],
    ['11-pad','inventory rocketEngine','inventory launchPad','inventory heavyDutyPlateT1'],
    ['11-nasa','info nasaWorkbench','inventory landerModule','inventory rocketControlComputerT1'],
    ['11-fuel','info LCR','info propellant','space','flows']
  ]],
  ['安装、发射与着陆',[
    ...['11-ready-to-launch','11-countdown','11-ascent','11-moon'].map(k=>[k,'space','info propellant','goal moon'])
  ]]
];
let body='# 独立发布 EXE 只读输出节选\n\n'+(real?'发布新档，墙钟记录。':'开发时钟预演输入，发布版只读加载。')+
  '下列各行取自标准输出。省略冗长的设备 JSON 和无关支线，完整原文见同名文本。流量计均为累计值。\n';
for(const [title,sets] of sections){
  body+='\n## '+title+'\n';
  for(const [name,...cmd] of sets){
    const file=resolve(dir,name+'.json'),raw=read(file);
    const commands=['status',...cmd];
    const result=spawnSync(exe,[file,'--read-only',...commands.flatMap(c=>['-c',c])],
      {encoding:'utf8',cwd:out,env:{...process.env,PATH:''}});
    assert.equal(result.status,0,name+' '+result.stderr);
    assert.equal(read(file),raw);
    writeFileSync(resolve(out,name+'.txt'),result.stdout,{flag:'wx'});
    const excerpt=result.stdout.trim().split(/\r?\n/).filter(l=>{
      if(l.startsWith('终端仅查询'))return false;
      if(l.startsWith('{'))return l.includes('"phase"');
      if(/^e\d+ /.test(l))return /^e(64|167|168|176|366|523|728|845|1478|184[1456]) /.test(l);
      return l.length<240;
    });
    body+='\n### ['+name+']('+name+'.txt)\n\n~~~text\n'+excerpt.join('\n')+'\n~~~\n';
  }
}
writeFileSync(resolve(out,'README.md'),body,{flag:'wx'});
console.log(sections.length,'sections');
