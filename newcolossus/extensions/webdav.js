// Installed inside prelude's private scope. No network traffic before a user action.
const KEY='nc.webdav.v1', MAX=8_000_000, utf8=new TextEncoder();
const filenames=[1,2,3].map(i=>'nc-pre2-slot-0'+i+'.json');
const ordinary=()=>!racing() && !Game.recoveryPending && Game.runStatus().type==='normal';
const manager=saveManagerPanel;
saveManagerPanel=function(...args){
  const html=manager.apply(this,args);
  return ordinary()?html.replace('</h3>','</h3><button id="nc-cloud">WebDAV 云存档</button>'):html;
};
document.addEventListener('click',ev=>{
  if(ev.target.closest?.('#nc-cloud') && ordinary() && !document.getElementById('nc-dav'))openCloud();
});
class Problem extends Error {}
function requireOk(condition,message){if(!condition)throw new Problem(message)}
const errors={
  401:'认证失败，请检查账号与应用密码',403:'权限不足',404:'未找到，请检查地址并预建目录',
  405:'不支持该方法',409:'目录不存在或发生冲突',411:'服务要求明确的请求长度',
  412:'远端已变更，请刷新后核对',413:'服务器拒绝大文件',423:'文件已锁定',
  429:'请求过多，请稍后手动刷新',501:'服务不支持条件请求',507:'云端空间不足'
};
function checked(response,allowed){
  if(!allowed.includes(response.status)){
    response.body?.cancel().catch(()=>{});
    const err=new Problem(response.status+' · '+(errors[response.status]||'响应异常，请核对服务器'));
    err.status=response.status;
    throw err;
  }
}
function base(config){
  let u;
  try{u=new URL(config.url)}catch{throw new Problem('请填写完整的 HTTPS WebDAV 地址')}
  requireOk(!u.username&&!u.password&&!u.search&&!u.hash,'地址不能携带账号、密码、参数或片段');
  requireOk(u.protocol==='https:'||(config.loop && u.protocol==='http:' && u.hostname==='127.0.0.1'),
    '仅允许 HTTPS。回环 HTTP 需单独确认');
  const dirs=config.dir.split('/').filter(Boolean);
  requireOk(!config.dir.startsWith('/') && dirs.every(d=>!/^\.{1,2}$|[\\\x00-\x1f]/.test(d)),'请填写相对目录');
  u.pathname=u.pathname.replace(/\/?$/,'/')+dirs.map(d=>encodeURIComponent(d)+'/').join('');
  requireOk(config.user && !config.user.includes(':') && config.pass,'需填写用户名（不含冒号）与应用密码');
  return u.href;
}
function validate(raw){
  requireOk(typeof raw==='string' && utf8.encode(raw).length<=MAX,'存档超过 8,000,000 字节或已不可用');
  requireOk(!/^\s*</.test(raw),'收到 HTML 登录页或 XML，非存档');
  let data,state;
  try{data=JSON.parse(raw);state=Game.inspectSave(raw).state}
  catch{throw new Problem('Game.inspectSave 校验失败，拒绝存档')}
  requireOk([data,state].every(x=>x.mode!=='sandbox' && (!x.run?.kind||x.run.kind==='normal')),'只允许普通档');
  return raw;
}
const digest=async bytes=>btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))));
async function readSave(r){
  checked(r,[200]);
  if(/html|xml/i.test(r.headers.get('Content-Type')) || Number(r.headers.get('Content-Length'))>MAX || !r.body){
    await r.body?.cancel();
    throw new Problem('收到 HTML/XML、空响应或超过 8,000,000 字节');
  }
  const reader=r.body.getReader(), chunks=[];
  let size=0;
  while(true){
    const {done,value}=await reader.read();
    if(done)break;
    size+=value.length;
    if(size>MAX){await reader.cancel();throw new Problem('下载超过 8,000,000 字节')}
    chunks.push(value);
  }
  const bytes=new Uint8Array(await new Blob(chunks).arrayBuffer()), hash=await digest(bytes);
  const declared=r.headers.get('Content-Digest')||r.headers.get('Digest')||'';
  if(/sha-256/i.test(declared))requireOk(declared.match(/sha-256\s*=\s*:?([a-z0-9+/=]+)/i)?.[1]===hash,'SHA-256 摘要不符');
  let raw;
  try{raw=new TextDecoder('utf-8',{fatal:true}).decode(bytes)}catch{throw new Problem('存档不是有效 UTF-8')}
  return {raw:validate(raw),hash};
}
function openCloud(){
  const d=document.createElement('dialog');
  d.id='nc-dav';
  d.innerHTML='<style>'+
    '#nc-dav{box-sizing:border-box;margin:auto;width:min(94vw,620px);max-height:90dvh;overflow:auto;padding:16px;background:#15251f;color:#edf5de;border:1px solid #658672;border-radius:14px;font:14px/1.5 system-ui;overscroll-behavior:contain}'+
    '#nc-dav::backdrop{background:#081511b8}#nc-dav :is(input:not([type=checkbox]),select){box-sizing:border-box;width:100%;min-width:0;color:#fff;background:#0e1916;padding:8px;border:1px solid #50685d;border-radius:6px;font-size:16px}'+
    '#nc-dav button{background:#30493d;color:#f3f4dc;min-height:36px;padding:5px 10px;border:1px solid #547360;border-radius:7px;font-size:14px;cursor:pointer}#nc-dav button:disabled{opacity:.45}'+
    '#nc-dav .bar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:7px 0}#nc-dav summary{cursor:pointer;padding:6px 0}#nc-dav section{border-top:1px solid #486256;padding-top:7px;margin-top:10px}'+
    '#nc-dav small{display:block;color:#b9cdbf;overflow-wrap:anywhere}#nc-dav [role=status]{position:sticky;top:0;background:#1c3128;padding:8px;border-left:3px solid #ebc578;color:#ffe29a;overflow-wrap:anywhere;z-index:1}'+
    '#nc-dav #confirm{background:#784535}#nc-dav strong{font-size:18px;flex:1}</style>'+
    '<div class="bar"><strong>WebDAV 云存档</strong><button id="exit">关闭</button></div>'+
    '<div role="status" aria-live="polite"></div><small id="last"></small>'+
    '<details><summary>连接设置 · 请预建远端目录</summary>'+
    '<label>WebDAV 地址<input id="url" type="url" placeholder="https://…/dav/" autocomplete="off"></label>'+
    '<label>相对目录（可留空）<input id="dir" autocomplete="off"></label>'+
    '<label>用户名<input id="user" autocomplete="off"></label>'+
    '<label>应用密码<input id="pass" type="password" autocomplete="new-password"></label>'+
    '<label><input type="checkbox" id="loop"> 允许 127.0.0.1 明文 HTTP，仅限本机测试</label>'+
    '<small>保存后凭据明文存于本应用 localStorage。请用专用密码。更换地址或账号须重新输入。清除仅移除配置。</small>'+
    '<div class="bar"><button id="save">保存配置</button><button id="clear">清除配置</button></div></details>'+
    '<small id="target"></small><div class="bar"><button id="test">测试连接</button><button id="refresh">刷新三个槽</button></div>'+
    '<label>上传来源<select id="local"><option value="">当前普通档</option></select></label>'+
    '<small>仅手动同步。空槽条件新增，有强 ETag 且通过条件检查才允许覆盖或删除。下载只新增本机备份。</small>'+
    filenames.map((name,i)=>'<section data-slot="'+i+'"><b>'+name+'</b><small>待刷新</small><div class="bar"><button id="put'+i+'">上传</button><button id="get'+i+'">下载为新备份</button><button id="del'+i+'">删除远端</button></div></section>').join('');
  document.body.append(d);
  const q=s=>d.querySelector(s), input=id=>q('#'+id), status=q('[role=status]');
  let config=null,dirty=false,busy=false,slots=[],pending=null,controller;
  const fields=['url','dir','user','pass','loop'];
  const message=text=>{status.textContent=text};
  function reset(){
    pending=null;slots=[];
    d.querySelectorAll('section small').forEach(el=>el.textContent='待刷新');
    for(const id of fields)input(id).value=config?.[id]??(id==='dir'?'IdleGreg/':'');
    input('pass').value='';input('pass').placeholder=config?'已保存':'';
    input('loop').checked=!!config?.loop;
    dirty=false;
    q('details').open=!config;
    input('target').textContent=config?base(config):'尚未配置';
    input('last').textContent=config?.last||'';
    message(config?'已配置 · 尚未连接':'保存配置后手动测试连接');
  }
  try{config=JSON.parse(localStorage.getItem(KEY));if(config)base(config)}catch{config=null}
  reset();
  const local=input('local');
  async function reloadLocal(){
    const rows=await SaveVault.listLocal();
    local.length=1;
    for(const row of rows)if(row.kind!=='race'&&row.mode!=='sandbox')local.add(new Option(row.name,row.id));
  }
  reloadLocal().catch(()=>message('无法读取本机存档列表'));
  d.onkeydown=d.onkeyup=ev=>ev.stopPropagation();
  d.onclose=()=>{controller?.abort();d.remove()};
  d.oninput=ev=>{
    if(pending){pending=null;message('操作已取消')}
    if(fields.includes(ev.target.id)){
      if(['url','dir','user'].includes(ev.target.id)){input('pass').value='';input('pass').placeholder='请重新输入'}
      dirty=true;message('请保存修改后再连接');
    }
  };
  function success(text){
    message(text);
    config.last='上次成功 · '+new Date().toLocaleString()+' · '+text;
    input('last').textContent=config.last;
    localStorage.setItem(KEY,JSON.stringify(config));
  }
  function request(method,index,headers={},body){
    requireOk(ordinary() && d.open,'已退出普通档或关闭面板');
    const url=base(config)+(index===null?'':filenames[index]);
    const auth=btoa(Array.from(utf8.encode(config.user+':'+config.pass),v=>String.fromCharCode(v)).join(''));
    return fetch(url,{method,headers:{Authorization:'Basic '+auth,...headers},body,credentials:'omit',
      redirect:'error',referrerPolicy:'no-referrer',cache:'no-store',signal:controller.signal});
  }
  async function scan(i){
    const r=await request('HEAD',i);
    checked(r,[200,404]);
    const tag=r.headers.get('ETag'), strong=/^"[\x21\x23-\x7e\x80-\xff]*"$/.test(tag);
    const slot=slots[i]={empty:r.status===404,tag:strong?tag:null};
    const el=q('[data-slot="'+i+'"] small');
    el.textContent=slot.empty?'空槽 · 仅条件新增':[(r.headers.get('Content-Length')??'?')+' B',
      r.headers.get('Last-Modified')||'时间未知',strong?'ETag '+tag:'无强 ETag · 只读'].join(' · ');
    return slot;
  }
  async function operate(id,confirmed){
    if(id==='clear'){
      localStorage.removeItem(KEY);config=null;reset();return;
    }
    if(id==='save'){
      const cfg={url:input('url').value.trim(),user:input('user').value,dir:input('dir').value.trim(),
        pass:input('pass').value||(!dirty&&config?.pass),loop:input('loop').checked};
      base(cfg);localStorage.setItem(KEY,JSON.stringify(cfg));config=cfg;reset();return;
    }
    requireOk(config&&!dirty,'请先保存配置');
    if(id==='test'){
      let r=await request('HEAD',null);
      if([405,501].includes(r.status))r=await request('PROPFIND',null,{Depth:'0'});
      checked(r,[200,204,207]);
      requireOk(!/html/i.test(r.headers.get('Content-Type')),'收到 HTML，请核对 WebDAV 地址');
      await r.body?.cancel();
      return success('目录可访问，写权限未验证');
    }
    if(id==='refresh'){
      slots=[];
      for(const i of filenames.keys())await scan(i);
      return success('已刷新三个固定槽');
    }
    const i=Number(id.at(-1)), name=filenames[i];
    if(id.startsWith('get')){
      const {raw}=await readSave(await request('GET',i));
      requireOk(ordinary()&&d.open,'已退出普通档或关闭面板');
      await SaveVault.putLocal(raw,'云端备份 '+(i+1)+' · '+new Date().toLocaleString(),{kind:'backup'});
      await reloadLocal();
      return success('槽 '+(i+1)+' 已加入本机备份，当前进度未改变。请在存档页读取副本');
    }
    const remove=id.startsWith('del'),slot=slots[i];
    requireOk(slot,'请先刷新三个槽');
    requireOk(!remove||!slot.empty,'远端为空');
    requireOk(slot.empty||slot.tag,'无强 ETag，只读。请选择空槽');
    if(!slot.empty&&!confirmed){
      pending=id;
      message('确认'+(remove?'删除远端 ':'用「'+local.selectedOptions[0].text+'」覆盖 ')+name+'？');
      for(const [value,text] of [['confirm','确认操作'],['cancel','取消']]){
        const b=document.createElement('button');b.id=value;b.textContent=text;status.append(' ',b);
      }
      return;
    }
    const raw=remove?undefined:validate(local.value?(await SaveVault.getLocal(local.value))?.raw:Game.exportSave());
    const expected=remove?null:await digest(utf8.encode(raw));
    if(!slot.empty){
      // A failed precondition MUST be honored. This probe does not write anything.
      const probe=await request('HEAD',i,{'If-Match':'"nc-'+crypto.randomUUID()+'"'});
      if(probe.status!==412){
        slot.tag=null;q('[data-slot="'+i+'"] small').textContent='条件校验未通过 · 只读';
        checked(probe,[200,204,405,501]);
        throw new Problem('服务未验证条件头，已禁用覆盖和删除');
      }
    }
    const headers=slot.empty?{'If-None-Match':'*'}:{'If-Match':slot.tag};
    if(!remove)headers['Content-Type']='application/json; charset=utf-8';
    slots[i]=null;
    let reply;
    try{
      reply=await request(remove?'DELETE':'PUT',i,headers,raw);
      checked(reply,remove?[200,204]:[200,201,204]);
      await reply.body?.cancel();
    }catch(err){
      if(err.status && err.status<500)throw err;
      // No resubmission. Check the resulting state even if the response was lost.
      reply=null;
      if(err.status)message(err.message);
    }
    const notice=status.textContent;
    try{
      const now=await scan(i);
      if(remove)requireOk(now.empty,'文件仍存在');
      else requireOk(!now.empty && (await readSave(await request('GET',i))).hash===expected,'回读摘要不符');
    }catch(err){
      throw new Problem((notice==='处理中…'?'':notice+' · ')+'结果未确认，请刷新核对，未重试。'+(err instanceof Problem?err.message:''));
    }
    success((reply?'':'回执异常，已核对远端 · ')+name+(remove?' 已确认不存在':' 上传回读一致'));
  }
  d.onclick=async ev=>{
    ev.stopPropagation();
    let id=ev.target.closest('button')?.id;
    if(!id)return;
    if(id==='exit'){d.close();return}
    if(busy)return;
    if(id==='cancel'){pending=null;message('操作已取消');return}
    const confirmed=id==='confirm';
    if(confirmed)id=pending;
    pending=null;
    if(!id)return;
    busy=true;
    const controls=[...d.querySelectorAll('button:not(#exit),input,select')];
    controls.forEach(el=>el.disabled=true);
    controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),45000);
    message('处理中…');
    try{await operate(id,confirmed)}
    catch(err){message(err instanceof Problem?err.message:controller.signal.aborted?
      '超时或取消，请刷新核对':'请求失败，请检查网络、证书、重定向或本机存储')}
    finally{clearTimeout(timeout);controls.forEach(el=>el.disabled=false);busy=false}
  };
  d.showModal();
}
