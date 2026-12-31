import assert from 'node:assert/strict';

// A route selects ordered parent/child pairs; a lit node alone does not identify an edge.
export async function checkRoute(page, selected, chain) {
  const failures = await page.evaluate(({selected,chain})=>{
    const all=s=>[...document.querySelectorAll('#craft-stars '+s)];
    const errors=[], ice='rgb(83, 239, 255)', white='rgb(255, 255, 255)';
    const stars=all('[data-star]'), rays=all('[data-ray]');
    const pairs=rays.map(r=>r.dataset.from+'/'+r.dataset.ray);
    if(!stars.length||new Set(pairs).size!==pairs.length||new Set(rays.map(r=>r.dataset.ray)).size!==stars.length-1)
      errors.push('graph');
    const links=chain.map((i,j)=>(chain[j-1]??0)+'/'+i);
    if(links.some(k=>!pairs.includes(k))) errors.push('missing route');
    for(const b of stars) {
      const i=+b.dataset.star, fixed=i===selected, along=!i||chain.includes(i);
      const style=getComputedStyle(b);
      if((b.ariaPressed==='true')!==fixed||b.classList.contains('along')!==along||
         style.borderTopColor!==(fixed?white:along?ice:b.hasAttribute('data-hub')?'rgba(192, 221, 255, 0.63)':'rgba(170, 204, 255, 0.333)')||
         (fixed&&!style.boxShadow.includes(white))||(!fixed&&style.boxShadow.includes(white)))
        errors.push(['node',i,style.borderTopColor,style.boxShadow]);
    }
    for(const ray of rays) {
      const i=+ray.dataset.ray, active=links.includes(ray.dataset.from+'/'+i), style=getComputedStyle(ray);
      const emphasis=innerWidth>890?1.95:1.85;
      const bridge=stars[+ray.dataset.from].dataset.island!==stars[i].dataset.island;
      if(bridge!==ray.classList.contains('bridge')) errors.push(['bridge',i]);
      if(ray.classList.contains('lit')!==active||style.stroke!==(active?ice:bridge?'rgb(167, 202, 250)':'rgb(195, 222, 253)')||
         +style.opacity!==(active?1:bridge?.4:chain.length?.56:ray.classList.contains('other')?.58:.75)||
         (active ? parseFloat(style.strokeWidth)!==emphasis : parseFloat(style.strokeWidth)>=emphasis))
        errors.push(['edge',i,style.stroke,style.opacity,style.strokeWidth]);
    }
    if(all('.cs-dial').length||all('.cs-islands ellipse').length!==new Set(stars.map(b=>b.dataset.island)).size)
      errors.push('islands');
    return errors;
  },{selected,chain});
  assert.deepEqual(failures,[]);
}

export async function checkColors(page,size,solves) {
  const $=s=>page.locator('#craft-stars '+s);
  const star=i=>$('[data-star="'+i+'"]');
  const pins=$('.cs-pins'), caption=$('.cs-caption');
  const plank=$('[data-star]:has([data-recipe-item=plank])');
  const read=plank.locator('.cs-ratio');
  let fixed=await read.elementHandle();
  const pinsState=()=>pins.locator('button').evaluateAll(bs=>bs.map(b=>[b.dataset.bookmarkItem||b.dataset.bookmarkRecipe,b.ariaPressed]));
  const checkInk=async (text,accent)=>{
    for(const el of [read,$('.cs-reading')]) {
      assert.deepEqual(await el.evaluate(el=>{
        const b=el.querySelector('b');
        const ink=e=>[getComputedStyle(e).color,getComputedStyle(e).fontWeight];
        return [el.textContent,ink(el),b?[b.textContent,...ink(b),el.lastChild.nodeValue]:null];
      }),[text,['rgb(228, 239, 255)','500'],accent?[text.split('/')[0],'rgb(255, 161, 96)','700','/12']:null]);
    }
    assert.equal((await plank.getAttribute('aria-label')).includes('低于需求'),accent);
  };
  const stock=async (qty,accent)=>{
    const oldSize=await $('[data-star]').count();
    await page.evaluate(q=>{Game.state.inventory.plank=q;},qty);
    // The log disappears only when planks cover the target. A change of
    // membership can replace buttons, changes of the numerator alone cannot.
    const size=accent?3:2;
    await page.waitForFunction(([q,n])=>document.querySelectorAll('[data-star]').length===n &&
      document.querySelector('[data-star]:has([data-recipe-item=plank]) .cs-ratio')?.textContent===q+'/12',[qty,size]);
    if(size===oldSize)assert.ok(await fixed.evaluate(el=>el.isConnected));
    fixed=await read.elementHandle();
    await checkInk(qty+'/12',accent);
    await checkRoute(page,size-1,[size-1]);
  };
  await page.mouse.move(0,0);
  await checkRoute(page,0,[]);
  assert.deepEqual(await $('[data-star]').evaluateAll(bs=>bs.map(b=>b.querySelector('.cs-ratio')?.textContent??null)),
    [null,'12/3','6/12']);
  assert.equal(await $('.cs-ratio b').count(),1);
  // Even if composited over pure white, the text backing keeps the ink legible.
  const lum=rgb=>rgb.reduce((sum,v,i)=>sum+[.2126,.7152,.0722][i]*
    (v<=10?v/3294.6:((v/255+.055)/1.055)**2.4),0);
  const base=lum([3,11,27].map(v=>v*239/255+16));
  const contrasts=[[255,161,96],[228,239,255]].map(rgb=>(lum(rgb)+.05)/(base+.05));
  assert.ok(contrasts.every(c=>c>8));
  console.log('OK ink vs backing over white',contrasts);
  const before=await solves();
  await star(1).click();
  await checkRoute(page,1,[1]);
  assert.equal(await $('[data-ray="1"]').count(),2);
  await page.keyboard.press('ArrowUp');
  await checkRoute(page,0,[]);
  await star(2).click();
  await page.keyboard.press('ArrowDown');
  await checkRoute(page,1,[1]);
  await page.keyboard.press('ArrowUp');
  await checkRoute(page,0,[]);
  await star(2).click();
  await checkRoute(page,2,[2]);
  assert.equal(await solves(),before);
  for(const flag of ['item','recipe']) {
    await pins.locator('[data-bookmark-'+flag+']').click();
    await $('[data-star="2"][data-favorite-'+flag+']').waitFor();
  }
  const both=[['plank','true'],['plank','true']];
  assert.deepEqual(await pinsState(),both);
  await $('[data-cs=preview]').click();
  await $('.cs-face [data-batch]').fill('2');
  assert.match(await $('.cs-face').innerText(),/2 批/);
  await $('[data-cs=dismiss]').click();
  await star(1).hover();
  await checkRoute(page,2,[1]);
  assert.match(await caption.innerText(),/原木.*12\/3/);
  assert.equal(await $('.cs-note button:visible').count(),0);
  assert.deepEqual(await pinsState(),both);
  await $('.cs-portrait').hover();
  assert.ok(await pins.isVisible());
  assert.match(await caption.innerText(),/木板.*6\/12/);
  await $('[data-cs=preview]').click();
  assert.equal(await $('.cs-face [data-batch]').inputValue(),'2');
  await $('[data-cs=dismiss]').click();
  await star(2).focus();
  assert.deepEqual(await pinsState(),both);
  await checkRoute(page,2,[2]);
  await $('button[data-display=all]').click();
  assert.equal(await read.innerText(),'6');
  await star(1).hover();
  assert.match(await caption.innerText(),/原木.*持有\s*12/);
  assert.doesNotMatch(await caption.innerText(),/林间小屋|需求|固定时|计划/);
  assert.equal(await $('.cs-note button:visible').count(),0);
  await star(2).focus();
  await star(3).hover();
  await checkRoute(page,2,[3]);
  await page.keyboard.press('Tab');
  for (const mode of ['demand','all']) {
    assert.equal(await $('button[data-display='+mode+']:focus').count(),1);
    await page.keyboard.press('Tab');
  }
  assert.equal(await $('[data-cs=close]:focus').count(),1);
  await page.keyboard.press('Tab');
  await checkRoute(page,2,[2]);
  assert.ok(await $('.cs-caption button:focus').count());
  await star(1).hover();
  assert.ok(await $('.cs-caption button:focus').count());
  await checkRoute(page,2,[2]);
  await page.mouse.move(0,0);
  await star(2).click();
  await page.mouse.move(0,0);
  await $('button[data-display=demand]').click();
  fixed=await read.elementHandle();
  console.log('OK shared log, stable shortest edge, keyboard focus, read-only hover, pins, trial restore');
  for(const width of [1440,390]) {
    await size(width);
    for(const theme of ['classic','ae','endfield']) {
      await page.evaluate(t=>{Game.state.settings.uiTheme=t;applyUITheme();},theme);
      await checkRoute(page,2,[2]);
      await checkInk('6/12',true);
      const bg=await read.evaluate(el=>getComputedStyle(el).backgroundColor);
      assert.equal(bg,'rgba(3, 11, 27, 0.937)');
      assert.deepEqual(await pinsState(),both);
      console.log('OK',theme,width,'moon / warm numerator, white selection, ice route, two pins',bg);
    }
    const rect=await read.boundingBox();
    for(const fraction of [.12,.83]) {
      await star(1).click();
      await page.mouse.click(rect.x+rect.width*fraction,rect.y+rect.height/2);
      await checkRoute(page,2,[2]);
    }
    await page.mouse.move(0,0);
    for(const n of [0,11,12,11,30,6]) await stock(n,n<12);
    console.log('OK click both sides, live 0→11→12→11→30→6 /12',width);
  }
}
