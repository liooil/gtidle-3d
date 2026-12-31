import { installGtos } from './console';
import { CHANGELOG, VERSION } from './changelog';
import type { GtosHost } from './types';
import { classifyGtosCommand, COMMAND_POLICY_VERSION, type GtosCommandPolicy } from './policy';

// @grant none, @sandbox raw. These are lexical bindings in the game's classic
// script, so read them directly in the page realm, not as window.Game etc.
declare const Game: GtosHost['Game'], ui: GtosHost['ui'], ITEMS: GtosHost['ITEMS'];
declare const RECIPES: GtosHost['RECIPES'], STRUCTURES: GtosHost['STRUCTURES'];
declare const EDITION: GtosHost['EDITION'], runGTOS: GtosHost['runGTOS'];
declare const render: GtosHost['render'], notify: GtosHost['notify'];

declare global {
  interface Window {
    __GTIDLE_GTOS_PLUS__?: {
      version: string; changelog: string[]; Game: GtosHost['Game'];
      runGTOS: ReturnType<typeof installGtos>;
      commandPolicy: {
        version: number;
        classify(line: string): GtosCommandPolicy | null;
      };
    };
  }
}

function mount() {
  if (window.__GTIDLE_GTOS_PLUS__) return;
  const dialog = document.querySelector<HTMLDialogElement>('#dialog');
  if (!dialog || typeof Game === 'undefined' || !Game.state?.timeBottle || !Game.setDimension ||
      typeof runGTOS !== 'function' || typeof ui === 'undefined' || typeof ITEMS === 'undefined' ||
      typeof render !== 'function' || typeof RECIPES === 'undefined') return;
  if ((Game.state as {run?:{kind?:string}}).run?.kind==='race') return;
  const host: GtosHost = {
    Game, ui, ITEMS, RECIPES, runGTOS, render,
    STRUCTURES: typeof STRUCTURES === 'undefined' ? [] : STRUCTURES,
    EDITION: typeof EDITION === 'undefined' ? undefined : EDITION,
    notify: typeof notify === 'function' ? notify : undefined,
  };
  window.__GTIDLE_GTOS_PLUS__ = {
    version: VERSION, changelog: CHANGELOG, Game, runGTOS: installGtos(host, dialog),
    commandPolicy: { version: COMMAND_POLICY_VERSION, classify: classifyGtosCommand },
  };
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
else mount();
