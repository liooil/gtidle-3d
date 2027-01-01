import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';

export async function fontSmoke({js,wait,log,shot,restart}) {
 const key='nc.fontFamily.v1', custom='"Courier New", "Microsoft YaHei", monospace';
 const click=sel=>js('document.querySelector('+JSON.stringify(sel)+').click()');
 const settings=async()=>{
   await wait("document.readyState==='complete'&&typeof window.settingsPage==='function'");
   await js("document.querySelector('[data-run=stay]')?.click()");
   await wait("!document.querySelector('#run-welcome')");
   await click('[data-action="tab"][data-id="settings"]');
   await click('[data-action="settings-sub"][data-id="画面"]');
   await wait("document.querySelector('#nc-font-select')?.offsetWidth");
   await js("document.querySelector('#nc-font-row').scrollIntoView({block:'center',behavior:'instant'})");
   await delay(450);
 };
 const read=async phase=>{
   const s=await js(`(()=>{
    const el=document.querySelector('#nc-font-row'),rect=el.getBoundingClientRect();
    return {family:[document.body,...document.querySelectorAll('#app,#dialog,#toast')].map(e=>getComputedStyle(e).fontFamily),
      vars:[document.documentElement,document.body,...document.querySelectorAll('#app,#dialog,#toast')].map(e=>getComputedStyle(e).getPropertyValue('--font').trim()),
      theme:document.documentElement.dataset.uiTheme,selected:el.querySelector('select').value,count:el.querySelectorAll('option').length,
      value:el.querySelector('input').value,storage:localStorage.getItem('nc.fontFamily.v1'),style:!!document.querySelector('#nc-font-family-style'),
      fits:el.scrollWidth<=el.clientWidth+1&&rect.right<=innerWidth+1,rows:document.querySelectorAll('#nc-font-row').length};
   })()`);
   log(phase,s);assert.equal(s.rows,1);assert.equal(s.count,10);assert(s.fits);
   return s;
 };
 const choose=value=>js(`(()=>{const s=document.querySelector('#nc-font-select');s.value=${JSON.stringify(value)};s.dispatchEvent(new Event('change',{bubbles:true}));})()`);
 const input=async v=>{await js("document.querySelector('#nc-font-row input').value="+JSON.stringify(v));await click('#nc-font-apply')};
 const theme=async id=>{await click('[data-action="ui-theme"][data-id="'+id+'"]');await wait("document.documentElement.dataset.uiTheme==="+JSON.stringify(id));await delay(400)};
 const check=(s,name)=>{assert(s.style);assert(s.vars.every(v=>v.includes(name)));assert(s.family[0].includes(name));assert(s.family[1].includes(name))};
 await settings();await click('#nc-font-reset');await theme('classic');
 const orig=await read('theme baseline');
 await choose('yahei');check(await read('preset'),'Microsoft YaHei');
 await choose('serif');check(await read('serif'),'serif');
 await choose('custom');await input(custom);
 const applied=await read('custom');check(applied,'Courier New');
 assert(!await js("Game.exportSave().includes('Courier New')"));
 for(const bad of ['x; } url(x)','var(--font)','inherit','x'.repeat(201),'bad@font','a,,b','x\\y','<style>']){
   await input(bad);
   assert(await js("!!document.querySelector('#nc-font-row [role=status]').textContent"));
   assert.equal(await js("localStorage.getItem('nc.fontFamily.v1')"),applied.storage);
 }
 await shot('font-invalid');
 await input(custom);
 for(const t of ['ae','endfield','classic']){
   await theme(t);
   const s=await read(t);check(s,'Courier New');assert.equal(s.value,custom);
   if(t==='endfield')await shot('font-theme');
 }
 await choose('theme');
 const restored=await read('theme restored');assert(!restored.style&&!restored.storage);assert.deepEqual(restored.vars,orig.vars);assert.deepEqual(restored.family,orig.family);
 await choose('custom');await input(custom);await delay(3500);await restart();await settings();
 const saved=await read('restarted');check(saved,'Courier New');assert.equal(saved.selected,'custom');assert.equal(saved.value,custom);await shot('font-restarted');
 await js("localStorage.setItem('"+key+"',JSON.stringify({id:'custom',value:'x; } body{display:none}/*'}))");
 await delay(3500);await restart();await settings();
 const safe=await read('malformed storage ignored');assert(!safe.style&&safe.selected==='theme'&&!safe.value);assert.match(safe.storage,/display:none/);await theme('classic');assert.deepEqual((await read('safe classic')).vars,orig.vars);
 await choose('song');check(await read('song'),'SimSun');await click('#nc-font-reset');assert.equal((await read('reset')).storage,null);
 log('font PASS',true);
}
