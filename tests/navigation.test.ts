import { describe,it,expect,vi,afterEach } from 'vitest';
import { prefer3D, isRequest, check, emit, listen, locate, cancelled, type Request } from '../src/gtidle/navigation';
import type { GtIdleLiveBridge } from '../src/gtidle/bridge';

const request:Request={v:1,requestId:'r',source:'agent',nodeId:'d1',intent:'auto'};
function fixture(){
  vi.stubGlobal('window',globalThis);
  vi.stubGlobal('document',Object.assign(new EventTarget(),{hidden:false,querySelector:()=>null}));
  return {Game:{state:{},node:()=>({id:'d1',dim:'home',type:'mill'})},ui:{dim:'home'}} as unknown as GtIdleLiveBridge;
}
afterEach(()=>vi.unstubAllGlobals());
describe('locate v1',()=>{
  it.each([null,'','1','false','corrupt'])('defaults on for %s',v=>expect(prefer3D(v)).toBe(true));
  it('only disables on explicit zero',()=>expect(prefer3D('0')).toBe(false));
  it('rejects invalid requests',()=>{
    expect(isRequest(request)).toBe(true);
    for(const patch of [{nodeId:'<img>'},{v:2},{source:'x'},{intent:'execute'},{nodeId:'x'.repeat(129)}])
      expect(isRequest({...request,...patch})).toBe(false);
  });
  it('guards stale, race, hidden, missing and unavailable worlds',()=>{
    const b=fixture();
    expect(check(b,request)).toBe('');
    expect(check(b,{...request,dim:'else'})).toContain('变化');
    expect(check(b,{...request,expectedType:'box'})).toContain('变化');
    Object.assign(b.Game,{canVisitDimension:()=>false});
    expect(check(b,request)).toContain('不可达');
    b.Game.node=()=>null;
    expect(check(b,request)).toContain('不存在');
    Object.assign(document,{hidden:true});
    expect(check(b,request)).toContain('等待');
    Object.assign(b.Game.state,{run:{kind:'race'}});
    expect(check(b,request)).toContain('竞速');
  });
  it('correlates string-only events and cancels on save replacement',async()=>{
    const b=fixture();
    listen('locate',(d,e)=>{
      expect(typeof (e as CustomEvent).detail).toBe('string');
      e.preventDefault();
      emit('locate-result',{...d,status:'focused',view:'3d',requestId:'other'});
      b.Game.state={...b.Game.state};
      emit('locate-result',{...d,status:'focused',view:'3d'});
    });
    expect(await locate(b,request)).toEqual(cancelled());
  });
  it('client abort cancels only the claimed request',async()=>{
    const b=fixture(),ctrl=new AbortController(),calls:string[]=[];
    listen('locate',(d,e)=>{e.preventDefault();calls.push(String(d.requestId));});
    listen('locate-cancel',d=>calls.push(String(d.requestId)));
    const result=locate(b,request,ctrl.signal);
    ctrl.abort();
    expect(await result).toEqual(cancelled());
    expect(calls).toEqual([calls[0],calls[0]]);
  });
});
