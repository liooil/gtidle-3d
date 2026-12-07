import { Atlas } from './render/atlas';
import { App } from './ui/app';

declare global {
  interface Window { __gtidle?: App }
}

const boot = document.getElementById('boot');
try {
  const atlas = await Atlas.load();
  const app = new App(atlas);
  window.__gtidle = app;
  boot?.classList.add('hidden');
} catch (e) {
  if (boot) boot.textContent = '启动失败：' + String(e);
  throw e;
}
