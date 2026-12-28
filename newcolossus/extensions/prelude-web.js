    function GM_xmlhttpRequest(o) {
      const controller = new AbortController();
      let settled = false, timer;
      function finish(event, value) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (event !== 'onload') controller.abort();
        o[event]?.(value);
      }
      async function request() {
        const {method, url, headers, data} = o;
        const balance = method === 'GET' && url === 'https://api.deepseek.com/user/balance';
        const chat = method === 'POST' && url === 'https://api.deepseek.com/chat/completions';
        if (!balance && !chat) throw Error('仅允许 DeepSeek 余额查询和对话请求');
        const response = await fetch(url, {
          method, headers, body: chat ? data : undefined, signal: controller.signal,
          redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer'
        });
        const {status} = response;
        const reader = o.onprogress && response.body?.getReader();
        if (!reader) return {status, responseText: await response.text()};
        const decoder = new TextDecoder();
        let responseText = '';
        // The Agent slices the cumulative text at its previous UTF-16 length.
        while (!settled) {
          const {done, value} = await reader.read();
          if (settled || done) break;
          if (racing()) return finish('onabort');
          const chunk = decoder.decode(value, {stream:true});
          if (chunk) {
            responseText += chunk;
            o.onprogress({status, responseText});
          }
        }
        return {status, responseText: responseText + decoder.decode()};
      }
      if (o.timeout > 0) timer = setTimeout(() => finish('ontimeout'), o.timeout);
      request().then(result => {
        if (!settled) finish(racing() ? 'onabort' : 'onload', result);
      }, error => finish('onerror', error));
      return {abort: () => finish('onabort')};
    }
