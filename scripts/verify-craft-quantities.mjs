import assert from 'node:assert/strict';
import { checkColors, checkRoute } from './verify-craft-colors.mjs';
import { mkdirSync } from 'node:fs';

export async function checkQuantities(page) {
  const dir = process.env.STAR_DIR;
  if (dir) mkdirSync(dir,{recursive:true});
  const $ = s=>page.locator(s);
  const act = key=>$('[data-cs="'+key+'"]');
  const star = id=>$('[data-star]:has([data-recipe-item="'+id+'"])').first();
  const read = id=>star(id).locator('.cs-ratio');
  const caption = $('.cs-caption');
  const solves = ()=>page.evaluate(()=>window.quantitySolves);
  const shot = async name=>{
    // At high zoom even (0,0) may land on a star. Park over a real control.
    await act('close').hover();
    await page.waitForTimeout(160);
    if (dir) await page.screenshot({path:dir+'/'+name+'.png'});
  };
  const size = async width=>{
    await page.setViewportSize({width,height:width===1440?900:width===960?670:844});
    await page.waitForTimeout(100);
  };
  await page.addInitScript(()=>localStorage.removeItem('idle-greg-save-v081-moon'));
  await page.emulateMedia({reducedMotion:'reduce'});
  await $('#gtidle-craft-launch').waitFor();
  async function prepare(kind) {
    await size(1440);
    await page.evaluate(kind=>{
      const space=['rocket','simple','stop','dense','exact209'].includes(kind),plankOnly=kind==='plankOnly';
      const overrides={};
      function expand(id,d){
        if(d>4||overrides[id]) return;
        const r=Catalog.recipes(id,'makes')[0];
        if(!r)return;
        overrides[id]=r.id;
        for(const k of Object.keys(r.input||{}))expand(k,d+1);
      }
      if(space){
        if(kind==='rocket'||kind==='dense'||kind==='exact209') expand('rocket',0);
        if(kind==='rocket') delete overrides.ingotHeavy1;
      }
      else overrides.plank='plank';
      const id=space?'rocket':plankOnly?'plank':'chest';
      const plan={id:'a',name:space?'火箭计划':'林间小屋',deductStock:kind!=='legacy',checkedSteps:[],
        stopItems:kind==='rocket'?['ingotHeavy1']:kind==='stop'?['mod_IndustrialCraft2_blockRubber_0']:space?[]:['log','flint'],recipeOverrides:overrides,
        targets:[{itemId:id,qty:space?1:plankOnly?12:3,recipeId:space?Catalog.recipes(id,'makes')[0].id:id}]};
      if(kind==='exact209') {
        // An additional real 209-node fixture with no blank readings.
        plan.stopItems=['ingotHeavy1','mod_GalacticraftCore_item_basicItem_19','aluminiumTriplePlate'];
        for(const k of plan.stopItems) delete overrides[k];
        // These two additional inputs are now visible on the direct routes.
        for(const itemId of ['siliconSGPlate','tinFineWire']) plan.targets.push({itemId,qty:1,recipeId:''});
      }
      if(kind==='dense') plan.targets=['siliconSGHotIngot','rocket','rocketControlComputerT1','display',
        'heavyDutyPlateT1','chest','stick','steelPlate','stainlessSteelScrew'].map(itemId=>({
          itemId,qty:itemId==='siliconSGHotIngot'?4:itemId==='stick'?2:1,
          recipeId:itemId==='stick'?'sticks':Catalog.recipes(itemId,'makes')[0]?.id}));
      if(kind==='empty') plan.targets=[];
      if(kind==='multi') plan.targets.push({itemId:'stick',qty:2,recipeId:'sticks'});
      localStorage.setItem('gtidle3d.checklists.v1',JSON.stringify({activeId:'a',plans:[plan]}));
    },kind);
    await page.reload();
    await $('#gtidle-craft-launch').waitFor();
    await page.evaluate(kind=>{
      Game.sandbox({powerGrid:false});
      Object.assign(Game.state,{mode:'normal',inventory:kind==='exact209'?{}:kind==='rocket'?
        {rocketFin:4,rocketNoseCone:1,rocketEngine:1,heavyDutyPlateT1:3,smallFuelCanisterModule:1,log:100}:
        ['simple','stop','dense'].includes(kind)?{log:100}:{log:12,plank:6,flint:4},containers:[],devices:Game.state.devices.filter(d=>d.type==='bench'),
        edges:[],groups:[],bookmarks:{items:[],recipes:[]}});
      render();
      selectCatalogItem(kind==='rocket'?'rocket':'chest');
    },kind);
    await $('#gtidle-craft-launch').click();
    if (kind==='plankOnly'||kind==='empty') {
      await $('button[data-view=atlas]').click();
      await $('[data-starmap]').click();
    } else {
      await $('button[data-view=plan]').click();
      await $('[data-sky=target][data-item='+(['simple','dense','stop','rocket','exact209'].includes(kind)?'rocket':'chest')+']').click();
    }
    await $('#craft-stars:not(.growing)').waitFor();

    assert.equal(await $('#cs-title').innerText(),'✧ 合成星图');
    assert.equal(await $('.cs-name,.cs-branches,.cs-legend,[data-fact],[data-star][data-craft-tip]').count(),0);
    assert.doesNotMatch(await $('#craft-stars').innerText(),/拥有数量|可自动合成|看工序/);
  }
  const inspect=async (kind,detail=false)=>{
    // At high zoom even (0,0) may land on a star. Park over a real control.
    await act('close').hover();
    const result=await page.evaluate(detail=>{
      const stars=[...document.querySelectorAll('[data-star]')];
      const ratios=stars.map(b=>b.querySelector('.cs-ratio'));
      const failures=[];
      const rects=ratios.map(e=>e&&!e.hidden?e.getBoundingClientRect():null);
      const stage=document.querySelector('.cs-stage').getBoundingClientRect();
      const ui=[...document.querySelectorAll('.cs-note,.cs-title,[data-cs=reset],.cs-nav,.cs-switch,.cs-exit')]
        .map(el=>el.getBoundingClientRect()).filter(r=>r.width);
      const layer=document.querySelector('.cs-window'), css=getComputedStyle(layer);
      if(css.clipPath!=='none'||css.maskImage!=='none'||layer.offsetWidth!==innerWidth||layer.offsetHeight!==innerHeight)
        failures.push('clipped window');
      if(document.querySelector('#craft-stars :is([data-cs=expand],[data-cs=view],[data-cs=out],[data-cs=in])')) failures.push('zoom buttons');
      if(!detail && (document.querySelector('#craft-stars.panned')||
         document.querySelector('.cs-world').offsetWidth!==Math.round(stage.width))) failures.push('not overview');
      let visible=0,short=0,hits=0,onscreen=0;
      const fonts=[], chars=[];
      const boxes=stars.map(e=>e.getBoundingClientRect());
      for(const [i,b] of stars.entries()) {
        const r=rects[i],box=boxes[i];
        const hit=t=>b.contains(document.elementFromPoint(t.x+t.width/2,t.y+t.height/2));
        const inside=t=>t.left>=Math.max(0,stage.left)-1 && t.right<=Math.min(innerWidth,stage.right)+1 &&
          t.top>=-1 && t.bottom<=innerHeight+1 &&
          !ui.some(u=>t.left<u.right && t.right>u.left && t.top<u.bottom && t.bottom>u.top);
        if(box.width>0 && box.height>0 && getComputedStyle(b).opacity==='1' && inside(box) && hit(box)) visible++;
        else if(!detail) failures.push(['icon',i,box.toJSON()]);
        const text=ratios[i]?.textContent||'';
        const [have,want]=text.split('/').map(Number);
        const deficit=have<want;
        if(deficit) short++;
        if(deficit!==b.hasAttribute('data-short')||deficit!==b.ariaLabel.includes('低于需求')) failures.push(['short',i]);
        if (ratios[i] && !r) failures.push(['hidden',i]);
        if (r) {
          const style=getComputedStyle(ratios[i]);
          const left=ratios[i].querySelector('b');
          if(style.color!=='rgb(228, 239, 255)'||style.fontWeight!=='500'||!!left!==deficit||
            (left&&(left.textContent!==String(have)||ratios[i].lastChild.nodeValue!=='/'+want||
              getComputedStyle(left).color!=='rgb(255, 161, 96)'||getComputedStyle(left).fontWeight!=='700'))||
            ratios[i].ariaHidden!=='true') failures.push(['color',i,style.color]);
          if(!/^(?:[1-9]\d*|\d+\/\d+)$/.test(text)||r.height<6||r.width<text.length*2||
             r.x<box.x+box.width/2-.1||r.y<box.y+box.height/2-.1||
             !ratios[i].checkVisibility({opacityProperty:true,visibilityProperty:true})||ratios[i].scrollWidth>ratios[i].clientWidth+1)
            failures.push(['label',i,text,r.width,r.height]);
          fonts.push(r.height);
          chars.push(r.width/text.length);
          if(r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight&&
            !ui.some(u=>r.left<u.right&&r.right>u.left&&r.top<u.bottom&&r.bottom>u.top)) {
            onscreen++;
            if(hit(r)) hits++; else failures.push(['hit',i]);
          }
        } else if(b.innerText!=='') failures.push(['blank',i]);
        for(const [j,t] of [...rects,...boxes].entries()) {
          if(r && t && i!==j%stars.length && r.x<t.right&&r.right>t.x&&r.top<t.bottom&&r.bottom>t.top) failures.push(['overlap',i,j]);
        }
        if(!detail && r && (!inside(r)||!hit(r))) failures.push(['label bounds',i]);
      }
      const bounds=[Math.min(...boxes.map(r=>r.left)),Math.min(...boxes.map(r=>r.top)),
        Math.max(...boxes.map(r=>r.right)),Math.max(...boxes.map(r=>r.bottom))].map(Math.round);
      return {n:stars.length,visible,bounds,short,onscreen,hits,
        minHeight:+Math.min(...fonts).toFixed(2),minChar:+Math.min(...chars).toFixed(2),labels:rects.filter(Boolean).length,
        layers:Math.max(...stars.map(b=>+b.dataset.depth)),width:innerWidth,disc:document.querySelector('.cs-world').offsetWidth,
        errors:failures.slice(0,5),known:ratios.filter(e=>e?.textContent.includes('/')).length,blank:ratios.filter(e=>!e).length};
    },detail);
    console.log(kind,JSON.stringify(result));
    await shot(kind+'-'+result.width);
    assert.deepEqual(result.errors,[]);
    assert.equal(result.labels,result.n-result.blank);
    if(!detail) {
      assert.equal(result.visible,result.n);
      assert.equal(result.hits,result.labels);
    }
    return result;
  };
  const signature=()=>page.evaluate(()=>({
    stars:[...document.querySelectorAll('[data-star]')].map(b=>[b.querySelector('[data-recipe-item]')?.dataset.recipeItem,
      b.style.left,b.style.top,b.style.width,b.querySelector('.cs-ratio')?.textContent??null]),
    rays:[...document.querySelectorAll('[data-ray]')].map(p=>[p.getAttribute('d'),p.getAttribute('stroke')]),
    recipe:document.querySelector('.cs-ribbon').dataset.bookmarkRecipe,
  }));
  const atlas=async id=>{
    await page.evaluate(id=>selectCatalogItem(id),id);
    await $('button[data-view=atlas]').click();
    await $('[data-starmap]').click();
  };
  if (process.argv.includes('--colors')) {
    await prepare('plankOnly');
    return checkColors(page,size,solves);
  }
  await prepare('empty');
  for(const width of [1440,390]) {
    await size(width);
    await inspect('empty');
    assert.equal(await read('chest').count(),0);
    assert.equal(await read('plank').innerText(),'6');
    assert.ok((await $('.cs-ratio').allTextContents()).every(s=>!s.includes('/')));
  }
  // Both branches contain logs. Unknown stock and zero use the same visual
  // blank, so assert that every accessible name still changes on recovery.
  const logs=$('[data-star]:has([data-recipe-item=log])');
  assert.equal(await logs.count(),1);
  assert.equal(await logs.evaluate(b=>document.querySelectorAll('[data-ray="'+b.dataset.star+'"]').length),2);
  await page.evaluate(()=>{
    window.stockReader=Game.craftQuantityReader;
    Game.craftQuantityReader=function(...args) {
      const reader=window.stockReader.apply(this,args);
      return {...reader,owned:id=>id==='log'?NaN:reader.owned(id)};
    };
  });
  await page.waitForFunction(()=>document.querySelector('[data-star]:has([data-recipe-item=log])').ariaLabel.includes('库存不可读'));
  assert.equal(await logs.locator('.cs-ratio').count(),0);
  await logs.click();
  assert.match(await caption.innerText(),/库存不可读/);
  assert.doesNotMatch(await caption.innerText(),/持有 0/);
  await page.evaluate(()=>{ Game.craftQuantityReader=window.stockReader; Game.state.inventory.log=0; });
  await page.waitForFunction(()=>[...document.querySelectorAll('[data-star]:has([data-recipe-item=log])')]
    .every(b=>b.ariaLabel.includes('拥有 0')));
  assert.equal(await logs.locator('.cs-ratio').count(),0);
  assert.match(await caption.innerText(),/持有 0/);
  console.log('OK unavailable to zero, repeated accessible labels',await logs.count());
  await prepare('plankOnly');
  for(const width of [1440,390]) {
    await size(width);
    await inspect('atlas-chest');
    const chest=await signature();
    assert.equal(await read('chest').count(),0);
    assert.equal(await read('plank').innerText(),'6/12');
    assert.equal(await read('log').innerText(),'12/3');
    assert.equal(await read('flint').count(),0);
    assert.equal(await star('flint').count(),0);
    await $('button[data-display=all]').click();
    assert.equal(await read('flint').innerText(),'4');
    await star('flint').click();
    assert.match(await caption.innerText(),/燧石/);
    await star('chest').click();
    assert.match(await caption.innerText(),/木箱/);
    await $('button[data-display=demand]').click();
    await read('plank').click();
    if(width===390)await act('fold').click();
    await act('relation').click();
    assert.match(await $('.cs-face').innerText(),/林间小屋/);
    assert.match(await $('.cs-face').innerText(),/需求 12/);
    await act('dismiss').click();
    await act('root').click();
    assert.equal(await read('plank').innerText(),'6/12');
    const plank=await signature();
    await shot('recenter-plank-'+width);
    await act('back').click();
    assert.deepEqual(await signatureAfterRootClick(),chest);
    await act('close').click();
    await $('button[data-view=plan]').click();
    await $('[data-sky=target][data-item=plank]').click();
    assert.deepEqual(await signature(),plank);
    await shot('plan-plank-'+width);
    await act('close').click();
    await atlas('plank');
    assert.deepEqual(await signature(),plank);
    await shot('atlas-plank-'+width);
    if(width===390)await act('fold').click();
    await act('catalog-uses').click();
    assert.equal(await $('.ca-pages [data-mode=uses]').getAttribute('aria-pressed'),'true');
    await atlas('chest');
    assert.deepEqual(await signature(),chest);
    console.log('OK same tree, quantity + icon clicks, target, recenter, return, atlas',width,chest.stars.map(s=>s.at(-1)));
  }
  async function signatureAfterRootClick() {
    await $('[data-star="0"]').click();
    return signature();
  }
  const blank=await star('chest').elementHandle();
  await page.evaluate(()=>{Game.state.inventory.chest=2;});
  await page.waitForTimeout(1700);
  assert.equal(await read('chest').count(),0);
  if(await act('fold').isVisible()&&!await act('preview').isVisible())await act('fold').click();
  await act('preview').click();
  assert.match(await $('.ca-available:visible').innerText(),/木箱 2/);
  await act('dismiss').click();
  await page.evaluate(()=>{Game.state.inventory.chest=0;});
  await page.waitForFunction(()=>!document.querySelector('[data-star="0"] .cs-ratio'));
  assert.ok(await blank.evaluate(b=>b.isConnected));
  await prepare('wood');
  for(const width of [1440,390]) {
    await size(width);
    assert.equal((await inspect('wood')).labels,4);
    for(const [id,expected] of Object.entries({chest:'0/3',plank:'6/12',log:'12/15',flint:'4/3'}))
      assert.equal(await read(id).innerText(),expected);
    const chest=await signature();
    await read('chest').click();
    assert.match(await caption.innerText(),/木箱/);
    await act('close').click();
    await atlas('chest');
    assert.deepEqual(await signature(),chest);
    await shot('atlas-target-'+width);
    await act('close').click();
    await $('button[data-view=plan]').click();
    await $('[data-sky=target][data-item=chest]').click();
  }
  await size(1440);
  for (const [id,entry,toggle] of [['plank','step','[data-toggle-feed=plank]'],['log','material','[data-stock]']]) {
    await read(id).click();
    await act('root').click();
    const expected=await signature();
    await act('close').click();
    await $(toggle).click();
    await $('[data-sky='+entry+'][data-item='+id+']').click();
    assert.deepEqual(await signature(),expected);
    await act('close').click();
    await atlas(id);
    assert.deepEqual(await signature(),expected);
    await act('close').click();
    await $('button[data-view=plan]').click();
    await $('[data-sky=target][data-item=chest]').click();
    console.log('OK same tree via',entry,'atlas and re-root');
  }
  await read('plank').hover();
  assert.match(await caption.innerText(),/木板/);
  await page.mouse.move(0,0);
  assert.match(await caption.innerText(),/木箱/);
  await read('plank').click();
  await shot('plank');
  assert.equal(await star('plank').getAttribute('aria-pressed'),'true');
  assert.match(await caption.innerText(),/本地可做 12 批 · 产出 24/);
  const node=await star('plank').elementHandle();
  const before=await solves();
  if(await act('fold').isVisible()&&!await act('preview').isVisible())await act('fold').click();
  await act('preview').click();
  await $('.cs-face [data-batch]').fill('2');
  await $('.cs-face .ca-presets button').last().click();
  assert.equal(await $('.cs-face [data-batch]').inputValue(),'12');
  await act('dismiss').click();
  await act('uses').click();
  assert.match(await caption.innerText(),/木箱用 12/);
  await page.waitForTimeout(3100);
  assert.equal(await solves(),before);
  assert.equal(await read('plank').innerText(),'6/12');
  assert.equal(await page.evaluate(()=>Game.count('log')),12);
  await page.evaluate(()=>{Game.state.inventory.plank=30;});
  await page.waitForFunction(()=>document.querySelector('.cs-ratio') && document.querySelector('.cs-world').innerText.includes('30/12'));
  assert.equal(await solves(),before+1);
  assert.ok(await node.evaluate(b=>b.isConnected&&b.getAttribute('aria-pressed')==='true'));
  await star('chest').click();
  await inspect('stock');
  await size(390);
  await inspect('stock');
  await star('log').click();
  await act('fold').click();
  await page.evaluate(()=>{const d=Game.state.devices.find(d=>d.deployed);d.itemBuffer??={in:{},out:{}};d.itemBuffer.out.log=3;});
  await page.waitForFunction(()=>document.querySelector('.cs-caption').innerText.includes('机器内 3'));
  assert.equal(await read('log').innerText(),'15/12');
  await $('button[data-display=all]').click();
  assert.equal(await read('log').innerText(),'12');
  await act('fold').click();
  assert.match(await caption.innerText(),/机器内 3/);
  await $('button[data-display=demand]').click();
  await act('fold').click();
  await page.evaluate(()=>{Game.state.devices.find(d=>d.deployed).itemBuffer.out.log=0;Game.state.inventory.log=15;});
  await page.waitForFunction(()=>!document.querySelector('.cs-caption').innerText.includes('机器内'));
  assert.equal(await read('log').innerText(),'15/12');
  assert.doesNotMatch(await caption.innerText(),/机器内/);
  await page.evaluate(()=>{Game.state.inventory.chest=3;});
  await page.waitForFunction(()=>document.querySelector('.cs-world').innerText.includes('3/3'));
  assert.equal(await read('flint').count(),0);
  await star('plank').waitFor({state:'detached'});
  await $('button[data-display=all]').click();
  await star('plank').click();
  await act('fold').click();
  await act('root').click();
  assert.equal(await read('plank').innerText(),'30');
  if(await act('fold').isVisible()&&!await act('preview').isVisible())await act('fold').click();
  await act('preview').click();
  assert.match(await $('.cs-face .ca-available').innerText(),/木板 30/);
  await page.evaluate(()=>{Game.state.inventory.plank=12345678;});
  await page.waitForFunction(()=>document.querySelector('.cs-face').innerText.includes('12345678'));
  await shot('long-390');
  await act('dismiss').click();
  await page.waitForFunction(()=>document.querySelector('[data-star="0"] .cs-ratio')?.textContent==='12345678');
  await inspect('long-stock');
  await prepare('multi');
  assert.equal(await read('plank').innerText(),'6/14');
  assert.deepEqual(await $('[data-star]:has([data-recipe-item=log]) .cs-ratio').allInnerTexts(),['12/16']);
  await prepare('legacy');
  assert.equal(await read('log').innerText(),'12/15');
  assert.doesNotMatch(await caption.innerText(),/理论用量/);
  await prepare('exact209');
  assert.equal(await $('[data-ray]').count(),284);
  for(const width of [1440,960,651,390]) {
    await size(width);
    const full=await inspect('exact209');
    assert.deepEqual([full.n,full.layers,full.hits,full.short],[209,6,209,209]);
    await shot('exact209-'+width);
    const stage=await $('.cs-stage').boundingBox();
    await page.mouse.move(stage.x+stage.width/2,stage.y+stage.height/2);
    await page.mouse.wheel(0,-100);
    await $('#craft-stars.panned').waitFor();
    assert.equal((await inspect('exact209-wheel',true)).labels,209);
    await act('reset').click();
    assert.deepEqual(await inspect('exact209-back'),full);
  }
  async function checkMotion(overview,width) {
    const stage=await $('.cs-stage').boundingBox();
    // Sample real wheel events and the browser's intermediate animation frames.
    await page.emulateMedia({reducedMotion:'no-preference'});
    const x=Math.floor(stage.x+stage.width*.62),y=Math.floor(stage.y+stage.height*.42);
    for(const direction of [-1,1]) {
      await page.mouse.move(x,y);
      const end=overview.disc*(direction===-1?Math.exp(.168*2):1);
      await page.evaluate(({end,x,y})=>{
        const w=document.querySelector('.cs-world'),start=w.getBoundingClientRect();
        const rx=(x-start.x)/start.width,ry=(y-start.y)/start.height;
        const labels=[...w.querySelectorAll('.cs-ratio')];
        window.samples=[];
        const record=()=>{
          const r=w.getBoundingClientRect();
          if(r.width!==window.samples.at(-1)?.width){
            let count=0,short=0,errors=0;
            const boxes=[...w.querySelectorAll('[data-star]')].map(el=>({r:el.getBoundingClientRect(),el}));
            const panels=[...document.querySelectorAll('.cs-note,.cs-title,.cs-switch,.cs-nav,.cs-exit,[data-cs=reset]')].map(el=>el.getBoundingClientRect());
            let hits=0;
            for(const b of labels) {
              const t=b.getBoundingClientRect(),cs=getComputedStyle(b);
              if(t.width>0&&t.height>0&&b.checkVisibility({opacityProperty:true,visibilityProperty:true}))count++;
              const crosses=q=>t.left<q.right&&t.right>q.left&&t.top<q.bottom&&t.bottom>q.top;
              if(boxes.some(q=>q.el!==b.parentElement&&crosses(q.r)))errors++;
              boxes.push({el:b.parentElement,r:t});
              if(t.left>=0&&t.top>=0&&t.right<=innerWidth&&t.bottom<=innerHeight&&!panels.some(crosses)) {
                if(!b.contains(document.elementFromPoint(t.x+t.width/2,t.y+t.height/2)))errors++;
                else hits++;
              }
              const [owned,need]=b.textContent.split('/').map(Number);
              if(owned<need)short++;
              const left=b.querySelector('b');
              if(cs.color!=='rgb(228, 239, 255)'||!!left!==(owned<need)||
                (left&&(left.textContent!==String(owned)||getComputedStyle(left).color!=='rgb(255, 161, 96)')))errors++;
            }
            window.samples.push({width:r.width,count,short,errors,hits,drift:Math.hypot(x-r.x-r.width*rx,y-r.y-r.height*ry)});
          }
          if(Math.abs(r.width-end)>.03 && window.samples.length<100)requestAnimationFrame(record);
          else window.recorded=true;
        };
        window.recorded=false;
        record();
      },{end,x,y});
      await page.mouse.wheel(0,100*direction);
      await page.mouse.wheel(0,100*direction);
      await page.waitForFunction(()=>window.recorded);
      const frames=await page.evaluate(()=>window.samples);
      const values=frames.map(f=>f.width);
      const drift=Math.max(...frames.map(f=>f.drift));
      console.log('motion',width,direction,{drift,frames:frames.length,minHits:Math.min(...frames.map(f=>f.hits)),widths:values.map(Math.round)});
      assert.ok(frames.length>=5 && drift<1);
      assert.ok(frames.every((f,i)=>f.count===overview.labels&&f.short===overview.short&&!f.errors&&(!i||(values[i-1]-f.width)*direction>0)));
      await page.waitForTimeout(110);
      assert.equal(await $('.cs-world').evaluate(el=>el.getBoundingClientRect().width),values.at(-1));
      const active=await inspect((overview.known?'demand-':'explore-')+(direction===-1?'smooth-in':'smooth-out'),true);
      assert.deepEqual([active.labels,active.short],[overview.labels,overview.short]);
    }
    await page.emulateMedia({reducedMotion:'reduce'});
  }
  await prepare('rocket');
  assert.equal(await read('heavyDutyPlateT1').textContent(),'3/13');
  for(const width of [1440,960,651,390]){
    await size(width);
    // Cold-open the actual map at this viewport instead of relying on resize.
    await act('close').click();
    await $('[data-sky=target][data-item=rocket]').click();
    await $('#craft-stars:not(.growing)').waitFor();
    assert.equal(await $('[data-star]').count(),198);
    const needStats=await inspect('rocket-demand');
    assert.deepEqual([needStats.known,needStats.short,needStats.hits],[198,196,198]);
    await checkMotion(needStats,width);
    await $('button[data-display=all]').click();
    assert.equal(await $('[data-star]').count(),216);
    const base=await page.evaluate(()=>{
      const original={...Game.state.inventory};
      for(const el of document.querySelectorAll('[data-star] [data-recipe-item]')){
        const id=el.dataset.recipeItem;
        Game.state.inventory[id] ||= 123;
      }
      return original;
    });
    await page.waitForFunction(()=>document.querySelectorAll('.cs-ratio').length===216);
    const count=await solves();
    const overview=await inspect('rocket');
    await checkRoute(page,0,[]);
    // Same 1.8 rocket plan (formerly 209 occurrences). The old layer quotas
    // no longer drop complete branches, and retained molds have their own nodes.
    assert.equal(overview.n,216);
    assert.equal(await $('[data-ray]').count(),306);
    assert.equal(overview.layers,6);
    assert.equal(overview.known,0);
    assert.equal(overview.blank,0);
    assert.equal(overview.short,0);
    assert.ok(overview.minHeight>=8);
    assert.ok(await read('rocket').isVisible());
    const leaf=$('[data-star="215"]');
    await leaf.click();
    await checkRoute(page,215,[2,14,47,99,168,215]);
    assert.equal(await leaf.getAttribute('aria-pressed'),'true');
    assert.equal(await $('.cs-reading').innerText(),'持有 '+await leaf.locator('.cs-ratio').textContent());
    await shot('selected-'+width);
    const stage=await $('.cs-stage').boundingBox();
    const wheel=async direction=>{
      const before=await $('.cs-world').evaluate(el=>Math.round(el.getBoundingClientRect().width));
      await page.mouse.move(stage.x+stage.width/2,stage.y+stage.height/2);
      await page.mouse.wheel(0,direction*100);
      await page.waitForFunction(before=>Math.round(document.querySelector('.cs-world').getBoundingClientRect().width)!==before,before);
    };
    const verify=async name=>{
      const stats=await inspect(name,true);
      assert.equal(stats.labels,overview.labels);
      assert.equal(stats.short,overview.short);
    };
    await checkMotion(overview,width);
    const steps=Math.ceil(Math.log(Math.max(4,3300/overview.disc))/.168);
    for(let k=1;k<=steps;k++) {
      await wheel(-1);
      if(k===5) {
        await verify('wheel');
        const edge=await page.evaluate(()=>{
          const w=document.querySelector('.cs-window');
          const hits=[...w.querySelectorAll('[data-star]')].map(el=>{
            const b=el.getBoundingClientRect();
            return {x:b.x+b.width/2,y:b.y+b.height/2,el};
          }).filter(({x,y,el})=>el.contains(document.elementFromPoint(x,y)));
          const left=hits.filter(p=>p.x<innerWidth*.15),right=hits.filter(p=>p.x>innerWidth*.82);
          return {x:left[0].x,y:left[0].y,left:left.length,right:right.length};
        });
        assert.ok(edge.left>0&&edge.right>0);
        const start=await $('.cs-world').boundingBox();
        await page.mouse.move(edge.x,edge.y);
        await page.mouse.down();
        await page.mouse.move(edge.x+40,edge.y+10,{steps:3});
        await page.mouse.up();
        assert.ok(Math.abs((await $('.cs-world').boundingBox()).x-start.x-40)<1);
        assert.equal(await leaf.getAttribute('aria-pressed'),'true');
        await verify('pan');
        console.log('OK edge pan',width,edge);
      }
    }
    assert.equal(await $('.cs-world').evaluate(el=>Math.round(el.getBoundingClientRect().width)),Math.max(3300,overview.disc*4));
    assert.equal(await leaf.getAttribute('aria-pressed'),'true');
    await verify('max');
    await checkRoute(page,215,[2,14,47,99,168,215]);
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowRight');
    await verify('detail');
    await leaf.locator('.cs-ratio').click();
    await page.keyboard.press('ArrowRight');
    const report=await page.evaluate(()=>{
      const map=document.querySelector('#craft-stars'),errors=[];
      const start=performance.now();
      for(let i=1;i<=216;i++){
        map.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight'}));
        const b=document.querySelector('[data-star][aria-pressed=true]');
        const r=(b.querySelector('.cs-ratio')??b).getBoundingClientRect();
        if(Number(b.dataset.star)!==i%216||!b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))
          errors.push(i);
      }
      return {errors,ms:Math.round(performance.now()-start)};
    });
    console.log('cycle',width,report);
    assert.deepEqual(report.errors,[]);
    await page.keyboard.press('ArrowLeft');
    await shot('outer-'+width);
    await $('[data-star="215"] .cs-ratio').click();
    assert.equal(await $('[data-star="215"]').getAttribute('aria-pressed'),'true');
    for(let k=1;k<=steps;k++) {
      await wheel(1);
      if(k===3) await verify('shrinking');
    }
    assert.equal(await $('[data-star="215"]').getAttribute('aria-pressed'),'true');
    await star('rocket').click();
    assert.deepEqual(await inspect('full'),overview);
    assert.equal(await solves(),count);
    await page.evaluate(stock=>{Game.state.inventory=stock},base);
    await page.waitForFunction(()=>!document.querySelector('[data-star="0"] .cs-ratio'));
    await $('button[data-display=demand]').click();
    assert.deepEqual(await inspect('restored'),needStats);
    if(width===390) {
      await star('heavyDutyPlateT1').click();
      await act('fold').click();
      await act('uses').click();
      assert.match(await caption.innerText(),/用 8/);
      assert.match(await caption.innerText(),/用 4/);
      assert.match(await caption.innerText(),/用 1/);
      await shot('plate-390');
      await star('rocket').click();
      await wheel(-1);
      await act('reset').click();
      assert.deepEqual(await inspect('zoom-back'),needStats);
    }
    assert.equal(await solves(),count+1);
  }
  const count=await solves();
  const plate=await star('heavyDutyPlateT1').elementHandle();
  await page.waitForTimeout(3000);
  assert.equal(await solves(),count);
  await page.evaluate(()=>{
    window.ratioWrites=0;
    window.observer=new MutationObserver(changes=>{window.ratioWrites+=changes.filter(m=>m.target.matches('.cs-ratio')).length;});
    observer.observe(document.querySelector('.cs-world'),{subtree:true,childList:true});
    Game.state.inventory.heavyDutyPlateT1=4;
  });
  await page.waitForFunction(()=>document.querySelector('.cs-world').textContent.includes('4/13'));
  const writes=await page.evaluate(()=>{observer.disconnect();return window.ratioWrites;});
  assert.ok(writes>0 && writes<216);
  assert.equal(await solves(),count+1);
  assert.ok(await plate.evaluate(b=>b.isConnected));
  console.log('dense idle 3s +0 solves; change +1 solve, writes',writes);
  for(const [kind,n] of [['simple',21],['stop',20],['dense',216]]) {
    await prepare(kind);
    if(kind==='dense') {
      for(const theme of ['classic','ae','endfield']) {
        await page.evaluate(t=>{Game.state.settings.uiTheme=t;applyUITheme();},theme);
        for(const w of [1440,960,651,390]) {
          await size(w);
          assert.equal((await inspect('dense-demand-'+theme)).short,212);
        }
      }
    }
    if(kind!=='simple')await $('button[data-display=all]').click();
    assert.equal(await $('[data-star]').count(),n);
    for(const theme of kind==='dense'?['classic','ae','endfield']:['classic']) {
      await page.evaluate(t=>{Game.state.settings.uiTheme=t; applyUITheme();},theme);
      for(const width of kind==='dense'?[1440,960,651,390]:[1440,390]) {
        await size(width);
        const sample=await inspect(kind+'-'+theme);
        if(kind==='dense')assert.equal(sample.blank,216);
      }
    }
    if(kind==='simple') {
      const start=await solves();
      await page.evaluate(()=>{Game.state.bookmarks.recipes=['plank'];});
      await page.waitForFunction(n=>window.quantitySolves>n,start);
      assert.equal(await read('rocket').innerText(),'0/1');
      await page.evaluate(()=>{Game.state.bookmarks.recipes=[Catalog.recipes('heavyDutyPlateT1','makes')[0].id];});
      await page.waitForFunction(()=>document.querySelector('.cs-context')?.textContent.includes('请重开'));
      assert.ok((await $('.cs-ratio').allTextContents()).every(r=>!r.includes('/')));
      await shot('changed-route');
    }
    await act('close').click();
  }
  console.log('OK off-list, trial, idle, transfer, multi, legacy inventory, dense');
}
