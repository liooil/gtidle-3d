if (top === window && location.origin === "http://tauri.localhost") {
  document.addEventListener("DOMContentLoaded", () => {
    const racing = () => window.RaceRun?.active() || Game.state.run?.kind === "race";
    const initialRace = !!racing();
    // A session switch replaces ui and all game objects. Re-enter after the
    // original game's save completes to unload every listener in race mode.
    let switching = false;
    const check = async () => {
      if (switching || initialRace === !!racing()) return;
      switching = true;
      await Game.runSettled();
      if (Game.save() !== false) location.reload();
      else switching = false;
    };
    new MutationObserver(check).observe(document.getElementById("app"), {childList:true});
    if (initialRace) return;
    const unsafeWindow=window;
    const GM_getResourceURL = name => name === 'atlas' ? window.__GTIDLE_3D_ATLAS_URL__ : '';
    const GM_getValue = (key,fallback) => JSON.parse(localStorage.getItem('gm:'+key) ?? 'null') ?? fallback;
    const GM_setValue = (key,value) => localStorage.setItem('gm:'+key,JSON.stringify(value));
    function GM_xmlhttpRequest(o) {
      let stopped=false;
      const {method,url,data}=o;
      window.__TAURI_INTERNALS__.invoke('deepseek',{method,url,data:data??null,authorization:o.headers.Authorization})
        .then(res=>{if(!stopped && !racing()) o.onload(res)}, e=>{
          if(!stopped) e==="timeout" ? o.ontimeout?.() : o.onerror?.(e);
        });
      return {abort(){stopped=true;o.onabort?.()}};
    }
    // Per-script closures keep the userscripts' globals private.
    function install(name, fn) {
      try { fn(); } catch (e) { console.error(name,e); }
    }
    /*SCRIPTS*/
  }, {once:true});
}
