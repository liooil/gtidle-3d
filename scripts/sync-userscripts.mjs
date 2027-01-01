import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const outputs = ['gtidle-3d', 'gtos-plus'].map(id => {
  const raw = readFileSync(new URL('../dist/' + id + '.user.js', import.meta.url), 'utf8');
  const body = raw.replace(/^\/\/ ==UserScript==[\s\S]*?\/\/ ==\/UserScript==\s*/, '');
  if (!body || body === raw) throw Error('Invalid userscript header for ' + id);
  return { path: new URL('../dist/site-input/' + id + '.js', import.meta.url), body };
});
// Candidate inputs only. The site is generated from the pinned Web release.
mkdirSync(new URL('../dist/site-input/', import.meta.url), { recursive: true });
for (const { path, body } of outputs) {
  writeFileSync(path, body, 'utf8');
  console.log('Synced', path.pathname);
}
