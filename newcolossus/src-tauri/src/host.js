(() => {
  if (window !== top || location.origin !== "http://tauri.localhost") return;
  const invoke = (cmd, args) => window.__TAURI_INTERNALS__.invoke(cmd, args);
  let timer;
  const display = cmd => invoke("display", {cmd}).catch(e => console.error("显示设置", e));
  Object.defineProperty(window, "GregHost", {value: Object.freeze({
    display, core: Object.freeze({invoke(cmd, data) {
      if (!["save_snapshot","read_snapshot"].includes(cmd)) return Promise.reject(Error("未知快照指令"));
      return invoke(cmd, data);
    }})
  })});
  addEventListener("resize", () => {
    clearTimeout(timer);
    timer=setTimeout(() => display("get"), 220);
  });
})();
