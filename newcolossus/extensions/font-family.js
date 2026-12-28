// Presentation only. Independent of game profiles and plugin eligibility.
;(() => {
  'use strict';
  if (window !== top) return;
  const key = 'nc.fontFamily.v1';
  const choices = [
    ['theme','跟随主题（默认）',''],
    ['sans','系统无衬线','system-ui, sans-serif'],
    ['serif','系统衬线','serif'],
    ['mono','等宽','monospace'],
    ['yahei','微软雅黑','"Microsoft YaHei", sans-serif'],
    ['deng','等线','DengXian, sans-serif'],
    ['song','宋体','SimSun, serif'],
    ['kai','楷体','KaiTi, serif'],
    ['hei','黑体','SimHei, sans-serif'],
    ['custom','自定义 CSS 字体族','']
  ];
  const preset = id => choices.find(c => c[0] === id);
  function valid(s) {
    if (typeof s !== 'string' || !s.trim() || s.length > 200 ||
        /[;{}<>\\@()\x00-\x1f\x7f-\x9f\u2028\u2029]/.test(s)) return false;
    const name = /^(?:"[^"]+"|'[^']+'|[\p{L}\p{M}\p{N}_ -]+)$/u;
    return s.split(',').every(part => {
      const t = part.trim();
      return name.test(t) && !/^(?:revert(?:-layer)?|initial|inherit|unset|default|["']\s*["'])$/i.test(t);
    }) && CSS.supports('font-family',s);
  }
  let id = 'theme', custom = '';
  try {
    const pref = JSON.parse(localStorage.getItem(key));
    if (pref?.id === 'custom') {
      if (valid(pref.value)) { id = 'custom'; custom = pref.value.trim(); }
    } else if (preset(pref?.id)) id = pref.id;
  } catch {}
  function apply() {
    document.getElementById('nc-font-family-style')?.remove();
    if (id === 'theme') return;
    const style = document.createElement('style');
    style.id = 'nc-font-family-style';
    style.textContent = 'html:root,body,#app,#dialog,#toast,.drag-ghost,.exchange-ghost,.sm-drag-ghost{}';
    document.head.append(style);
    style.sheet.cssRules[0].style.setProperty('--font', id === 'custom' ? custom : preset(id)[2], 'important');
  }
  function install() {
    if (typeof window.settingsPage !== 'function' || !document.head) return;
    const css = document.createElement('style');
    css.textContent = [
      '#nc-font-row{flex-wrap:wrap;gap:12px}',
      '#nc-font-row>div{max-width:100%;min-width:0;flex:1 1 17em}',
      '#nc-font-row section{display:flex;gap:8px;align-items:center}',
      '#nc-font-row section[hidden]{display:none}',
      '#nc-font-row select,#nc-font-row input{font-family:var(--font);min-width:0;flex:1;width:100%;padding:9px;border:1px solid var(--line);border-radius:6px;color:var(--text);background:var(--panel)}',
      '#nc-font-row .nc-font-edit{margin-top:8px}',
      '#nc-font-row [role=status]:empty{display:none}'
    ].join('\n');
    document.head.append(css);
    apply();
    const original = window.settingsPage;
    window.settingsPage = function(...args) {
      // The host filters settings by exact heading before it renders each tab.
      const html = original.apply(this,args);
      if (!html.includes('theme-settings')) return html;
      const page = document.createElement('template');
      page.innerHTML = html;
      const theme = page.content.querySelector('.settings-row.theme-settings');
      if (!theme) return html;
      const row = document.createElement('div');
      row.className = 'settings-row';
      row.id = 'nc-font-row';
      row.innerHTML = '<div><h3>界面字体族</h3><p>仅在本机生效。缺少所选字体时自动回退。</p></div>'+
        '<div><section><select aria-label="界面字体族" id="nc-font-select"></select>'+
        '<button type="button" id="nc-font-reset">恢复默认</button></section>'+
        '<section class="nc-font-edit" hidden><input aria-label="自定义 CSS 字体族" autocomplete="off" spellcheck="false">'+
        '<button type="button" id="nc-font-apply">应用</button></section><p role="status"></p></div>';
      const select = row.querySelector('select');
      for (const [value,title] of choices) select.add(new Option(title,value,id === value,id === value));
      row.querySelector('.nc-font-edit').hidden = id !== 'custom';
      const input = row.querySelector('input');
      input.placeholder = '"Microsoft YaHei", sans-serif';
      input.setAttribute('value',custom);
      theme.after(row);
      return page.innerHTML;
    };
    function save(row, next) {
      const input = row.querySelector('input'), status = row.querySelector('[role=status]');
      status.textContent = '';
      row.querySelector('.nc-font-edit').hidden = next !== 'custom';
      if (next === 'custom') {
        if (!valid(input.value)) {
          status.textContent = '请输入有效的本机字体名列表，用英文逗号分隔，限 200 字符。';
          return;
        }
        custom = input.value.trim();
        input.value = custom;
      } else {
        input.value = custom = '';
      }
      id = next;
      row.querySelector('select').value = id;
      apply();
      try {
        if (id === 'theme') localStorage.removeItem(key);
        else localStorage.setItem(key, JSON.stringify({id,value:custom}));
      } catch {}
    }
    document.addEventListener('change', e => {
      if (e.target.id !== 'nc-font-select') return;
      const row = e.target.closest('#nc-font-row');
      if (e.target.value === 'custom') {
        row.querySelector('.nc-font-edit').hidden = false;
        row.querySelector('input').focus();
      } else if (preset(e.target.value)) save(row,e.target.value);
    });
    document.addEventListener('click', e => {
      if (e.target.id === 'nc-font-reset') save(e.target.closest('#nc-font-row'),'theme');
      if (e.target.id === 'nc-font-apply') save(e.target.closest('#nc-font-row'),'custom');
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Enter' && e.target.matches?.('#nc-font-row input') && !e.isComposing) {
        e.preventDefault();
        save(e.target.closest('#nc-font-row'),'custom');
      }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',install,{once:true});
  else install();
})();
