import { createCommandRunner } from './session';
import { initializeStarter, speedWarning } from './balance';
import type { CommandState, GtosHost } from './types';
import { VERSION } from './changelog';

// GTOSConsole owns opening, focus, Escape/backquote, and configurationPaused.
// The page's lexical runGTOS is const. Bind only the newly created form, never
// a second launch shortcut or a second modal.
export function installGtos(bridge: GtosHost, dialog: HTMLDialogElement) {
  let report: (text: string, running: boolean, failed?: boolean) => void = () => {};
  const run = createCommandRunner(bridge, {
    ready: () => !document.hidden && dialog.open && !!dialog.querySelector('#quick-command-form[data-gtos-plus]'),
    report: (...args) => report(...args),
  });
  dialog.addEventListener('close', () => run.stopSpeed());
  window.addEventListener('pagehide', () => run.stopSpeed());
  document.addEventListener('visibilitychange', () => { if (document.hidden) run.stopSpeed(); });
  // A fresh start/reset replaces Game.state and renders #app. Let the host
  // persist this marker at its next normal save, without forcing a write.
  const app = document.getElementById('app');
  const initialize = () => initializeStarter(bridge.Game.state as unknown as CommandState);
  initialize();
  if (app) new MutationObserver(initialize).observe(app, { childList: true });
  const histories = new WeakMap<object, string[]>();
  function bind(panel: HTMLDialogElement) {
    const form = panel.querySelector<HTMLFormElement>('#quick-command-form');
    const input = form?.querySelector<HTMLInputElement>('#quick-command-input');
    const log = panel.querySelector<HTMLElement>('#quick-command-result');
    const prev = panel.querySelector<HTMLButtonElement>('#gtos-prev');
    const next = panel.querySelector<HTMLButtonElement>('#gtos-next');
    const help = panel.querySelector<HTMLButtonElement>('#gtos-help');
    if (!form || form.dataset.gtosPlus || !input || !log || !prev || !next || !help) return;
    form.dataset.gtosPlus = 'true';
    const title = panel.querySelector('h2')?.firstChild;
    if (title?.nodeType === Node.TEXT_NODE) title.textContent = title.textContent?.replace('GTOS', 'GTOS+') ?? '';
    input.placeholder = 'help · 命令列表';
    log.firstElementChild?.append('\nGTOS+ ' + VERSION + ' · fees 查费用，关窗恢复实时生产。\n' + speedWarning);
    const meter = document.createElement('div');
    meter.hidden = true;
    const label = document.createElement('span');
    const stop = document.createElement('button');
    stop.type = 'button';
    stop.textContent = '停止加速';
    stop.addEventListener('click', () => submit('speed off'));
    meter.append(label, stop);
    form.before(meter);
    report = (text, running, failed) => {
      const finished = !meter.hidden && !running;
      label.textContent = text + ' ';
      meter.hidden = !running;
      if (finished && panel.open) {
        const summary = document.createElement('span');
        summary.textContent = text;
        if (failed) summary.className = 'gtos-error';
        log.append(summary);
        log.scrollTop = log.scrollHeight;
      }
    };

    const history = histories.get(bridge.Game.state) ?? [];
    histories.set(bridge.Game.state, history);
    let cursor = history.length, draft = '', composing = false;
    const update = () => {
      prev.disabled = cursor === 0;
      next.disabled = cursor === history.length;
    };
    const focus = () => input.focus({ preventScroll: true });
    const recall = (delta: number) => {
      if (cursor === history.length) draft = input.value;
      cursor = Math.max(0, Math.min(history.length, cursor + delta));
      input.value = history[cursor] ?? draft;
      focus();
      input.setSelectionRange(input.value.length, input.value.length);
      update();
    };
    const submit = (raw: string) => {
      const line = raw.trim();
      if (!line || composing) return;
      if (history.at(-1) !== line) history.push(line);
      if (history.length > 50) history.shift();
      cursor = history.length;
      draft = '';
      update();
      const entry = document.createElement('span');
      entry.textContent = '> ' + line + '\n';
      try {
        const result = run(line);
        input.value = '';
        if (result.close || result.open) {
          panel.close();
          result.open?.();
          return;
        }
        entry.append(result.text || '完成');
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (!panel.open) { bridge.notify?.(message); return; }
        entry.className = 'gtos-error';
        entry.append(message);
        input.select();
      } finally {
        histories.set(bridge.Game.state, history);
      }
      log.append(entry);
      while (log.childElementCount > 30) log.firstElementChild?.remove();
      log.scrollTop = Math.max(0, entry.offsetTop - 12);
      focus();
    };

    // Capture before the host's onsubmit/onclick. This also works when the
    // userscript runs in an isolated world with separate event properties.
    const intercept = (el: HTMLElement, type: string, action: () => void) =>
      el.addEventListener(type, e => {
        e.preventDefault();
        e.stopImmediatePropagation();
        action();
      }, true);
    intercept(form, 'submit', () => submit(input.value));
    intercept(help, 'click', () => submit('help'));
    intercept(prev, 'click', () => recall(-1));
    intercept(next, 'click', () => recall(1));
    input.addEventListener('compositionstart', () => { composing = true; });
    input.addEventListener('compositionend', () => { composing = false; });
    input.addEventListener('keydown', e => {
      if (composing || e.isComposing || e.keyCode === 229 || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.stopImmediatePropagation();
      e.preventDefault();
      recall(e.key === 'ArrowUp' ? -1 : 1);
    }, true);
    update();
  }
  new MutationObserver(() => {
    if (!dialog.querySelector('#quick-command-form[data-gtos-plus]')) run.stopSpeed();
    bind(dialog);
  }).observe(dialog, { childList: true });
  bind(dialog);
  return run;
}
