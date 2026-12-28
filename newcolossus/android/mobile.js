(() => {
  if (window !== top || location.href !== 'file:///android_asset/web/launch.html') return;
  // Keep the small touch surface clear until the user opts into group labels.
  const groups='gtidle3d.showGroups.v1';
  if(localStorage.getItem(groups)===null)localStorage.setItem(groups,'0');
  const style=document.createElement('style');
  style.textContent='@media(max-width:440px){.gt3d-top .gt3d-brand{display:none!important}.gt3d-shell .gt3d-top{gap:4px!important}.gt3d-shell .gt3d-top .gt3d-btn{min-height:32px;padding-inline:7px!important}}';
  document.head.append(style);
  const pending=new Map();
  let seq=0;
  window.ncRequest=({method,url,authorization,data})=>new Promise((resolve,reject)=>{
    const id=++seq;
    if (!GregAndroid.send(id,method,url,authorization,data||'')) return reject('请求地址、授权格式或长度不合法');
    pending.set(id,{resolve,reject});
  });
  window.ncResult=(id,status,responseText)=>{
    const job=pending.get(id);
    pending.delete(id);
    if(job) status>0?job.resolve({status,responseText}):job.reject(responseText);
  };
  const q=s=>document.querySelector(s);
  window.ncBack=()=>{
    const dialog=q('#nc-dav[open]')||q('dialog[open]');
    if(dialog){
      if(dialog.dispatchEvent(new Event('cancel',{cancelable:true}))) dialog.close();
      return true;
    }
    if(q('.gtag-panel.open')){
      const panel=q('.gtag-settings-overlay.open [data-act="close-settings"]')||q('.gtag-panel.open [data-act="close"]');
      panel?.click();return true;
    }
    if(q('#gt3d-checklist.open')){ q('#gt3d-chk-close')?.click();return true }
    if(q('.gt3d-shell.open')){
      const a=window.__GTIDLE_3D_WIDGET__?.album;
      if(q('.ma-album:not([hidden])'))a.close();
      else document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true,cancelable:true}));
      return true;
    }
    if(typeof Game!=="undefined" && Game.save()===false)return true;
    return false;
  };
  document.addEventListener('visibilitychange',()=>{if(document.hidden && typeof Game!=="undefined") Game.save()});
})();
