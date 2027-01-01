async function loadDesktopSource(version, scriptUrl, signal) {
  const indexedModules=[], skippedModules=[];
  const scripts=[...new Set(Array.from(document.scripts, s=>s.getAttribute('src'))
    .filter(path=>path && /^(ui\/)?[a-z0-9-]+\.js$/i.test(path)))];
  for (const [index,name] of scripts.entries()) {
    signal?.throwIfAborted();
    if (/^(content|machine-sound-data|orbit-rocket-models|catalog-pinyin|native-launch-data)\.js$/.test(name)) {
      skippedModules.push({index,name,skippedReason:'静态数据',sizeBytes:0,lineCount:0,preview:''});
      continue;
    }
    // Chromium Fetch does not handle file: resources. Only the local script names above qualify.
    let code;
    if(location.protocol==='file:'){
      code=await new Promise((resolve,reject)=>{
        const xhr=new XMLHttpRequest(), abort=()=>xhr.abort();
        xhr.open('GET',name);
        xhr.onload=()=>xhr.responseText?resolve(xhr.responseText):reject(Error('读取失败 '+name));
        xhr.onerror=xhr.onabort=()=>reject(Error('读取失败 '+name));
        xhr.onloadend=()=>signal?.removeEventListener('abort',abort);
        signal?.addEventListener('abort',abort,{once:true});
        xhr.send();
      });
    }else{
      const response=await fetch(name,{mode:'same-origin',signal});
      if(!response.ok)throw Error('读取失败 '+name);
      code=await response.text();
    }
    const lines=code.split(/\r?\n/);
    indexedModules.push({index,name,sizeBytes:code.length,lineCount:lines.length,preview:lines[0].slice(0,120),lines});
  }
  const lines=ncCatalog().map(r=>r.line);
  indexedModules.push({index:scripts.length,name:'pre2-machines.js',sizeBytes:new TextEncoder().encode(lines.join('\n')).length,lineCount:lines.length,preview:lines[0],lines});
  return {version,scriptUrl,totalModules:scripts.length+1,indexedModules,skippedModules};
}
