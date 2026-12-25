import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { CRAFT_VERSION } from '../src/craft/changelog';
import { PLUGIN_VERSION } from '../src/userscript/changelog';

const script = name => readFileSync(new URL('../dist/gtidle-' + name + '.user.js', import.meta.url), 'utf8');

it('ships standalone craft and 3D userscripts with disjoint UIs', () => {
  const craft = script('craft'), three = script('3d');
  expect(craft).toMatch(/^\/\/ ==UserScript==\s+\/\/ @name .*合成中心/);
  expect(craft.match(/@version\s+(\S+)/)?.[1]).toBe(CRAFT_VERSION);
  expect(craft).toContain('gt3d-checklist');
  expect(craft).not.toMatch(/__GTIDLE_3D_WIDGET__|GtIdle3DWidget|GTIDLE_SPECS|WebGL|@resource/);
  expect(three.match(/@version\s+(\S+)/)?.[1]).toBe(PLUGIN_VERSION);
  expect(three).not.toMatch(/CraftingChecklistUI|CraftAtlas|gt3d-chk|gt3d-btn-chk|gt3d-checklist|gt3d-atlas|solveCraftingChecklist/);
  expect(three).toContain('MachineAlbum');
  const runtime = three.replace(/const PLUGIN_CHANGELOG = \[[\s\S]*?\n  \];/, '');
  expect(runtime).not.toMatch(/StructureGuide|GuideCanvas|gt3d-guide|sg-head|ma-caption|data-zoom|拥有状态|结构图鉴|合成中心/);
});
