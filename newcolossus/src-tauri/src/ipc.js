// WebView2 omits Origin on protocol fetch when web security is disabled.
// Use Tauri's JSON message channel and keep its per-launch frame check.
;(() => {
  if (window !== top || location.origin !== 'http://tauri.localhost') return;
  const key = __INVOKE_KEY__;
  Object.defineProperty(window.__TAURI_INTERNALS__, 'postMessage', {
    value({cmd, callback, error, payload, options}) {
      window.ipc.postMessage(JSON.stringify({
        cmd, callback, error, payload,
        options: {...options, customProtocolIpcBlocked: true},
        __TAURI_INVOKE_KEY__: key
      }));
    }
  });
})();
