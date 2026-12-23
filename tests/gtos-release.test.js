import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import { expect, it, vi } from 'vitest';
import { VERSION } from '../src/gtos/changelog';

const script = id => readFileSync(new URL('../dist/' + id + '.user.js', import.meta.url), 'utf8');
const plus = script('gtos-plus');

it('ships separate GTOS+ and 3D userscripts', () => {
  expect(plus.match(/@version\s+(\S+)/)?.[1]).toBe(VERSION);
  expect(plus).toMatch(/@grant\s+none/);
  expect(plus).toMatch(/@sandbox\s+raw/);
  expect(plus).not.toMatch(/@connect|@resource|__GTIDLE_3D|gt3d-|GM_|\.tick\s*\(/);
  expect(script('gtidle-3d')).not.toMatch(/__GTIDLE_GTOS_PLUS__|#quick-command-form|nativeStarter/);
});

// Load the published IIFE with classic-script lexical bindings, not a real save or browser.
it.each(['0.13.11', '0.13.12'])('mounts once on the original %s form and saves once per write', version => {
  const element = () => Object.assign(new EventTarget(), { append: vi.fn(), before: vi.fn(), dataset: {} });
  const input = Object.assign(element(), { value: 'config d1 circuit=2', focus: vi.fn(), select: vi.fn() });
  const form = Object.assign(element(), { querySelector: () => input });
  const log = element();
  const controls = {
    h2: { firstChild: { nodeType: 3, textContent: 'GTOS' } },
    '#quick-command-form': form, '#quick-command-result': log, '#gtos-help': element(),
    '#gtos-prev': element(), '#gtos-next': element(),
  };
  const dialog = Object.assign(element(), { open: true, querySelector: id => controls[id] });
  const state = { mode: 'demo', history: {}, stats: {}, timeBottle: { seconds: 120.5, rate: 1 },
    environment: { elapsed: 0 } };
  const game = { state, save: vi.fn(), setDimension: vi.fn(), setTimeRate: vi.fn(),
    advanceTime(simulated) { state.environment.elapsed += simulated; return { simulated, spent: 0 }; } };
  const native = vi.fn(() => ({ text: 'ok', changed: true }));
  const page = createContext({
    Node: { TEXT_NODE: 3 },
    game, native, render: vi.fn(), EDITION: { version }, window: element(),
    document: Object.assign(element(), {
      readyState: 'complete', getElementById: () => null, createElement: element,
      querySelector: id => id === '#dialog' ? dialog : null,
    }),
    MutationObserver: class { observe() {} }, performance: { now: () => 0 }, clearTimeout,
  });
  runInContext("const Game = game, ui = { dim: 'overworld' }, ITEMS = {}, RECIPES = [], runGTOS = native;", page);
  runInContext(plus, page);
  const first = page.window.__GTIDLE_GTOS_PLUS__;
  expect(first.version).toBe(VERSION);
  expect(first.Game).toBe(game);
  expect(state.nativeStarter).toBe(800);
  runInContext(plus, page);
  expect(page.window.__GTIDLE_GTOS_PLUS__).toBe(first);
  expect(controls.h2.firstChild.textContent).toBe('GTOS+');
  expect(form.dataset.gtosPlus).toBe('true');
  expect(form.dispatchEvent(new Event('submit', { cancelable: true }))).toBe(false);
  expect(native.mock.calls).toEqual([['config d1 circuit=2']]);
  expect(game.save).toHaveBeenCalledOnce();
  expect(page.render).toHaveBeenCalledOnce();
  expect(first.runGTOS('fees').text).toContain('800/800');
  expect(game.save).toHaveBeenCalledOnce();
  dialog.querySelector = id => id === '#quick-command-form[data-gtos-plus]' ? form : controls[id];
  first.runGTOS('speed on');
  expect(state.environment.elapsed).toBe(120.5);
  expect(state.timeBottle.seconds).toBe(0);
  expect(state.nativeStarter).toBe(800);
  expect(game.save).toHaveBeenCalledTimes(2);
});
