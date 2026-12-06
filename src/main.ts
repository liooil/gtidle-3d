import { App } from './ui/app';

const app = new App();
declare global {
  interface Window { __gtidle?: App }
}
window.__gtidle = app;
