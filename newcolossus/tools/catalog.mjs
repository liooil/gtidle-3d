import fs from 'node:fs';

function load(s) {
 const data={};
 for(const line of s.split(/\r?\n/)){
   const m=line.match(/^const (ITEMS|STRUCTURES|RECIPES|TEXTURE_FILES|TEXTURE_MEDIA)=(.*);$/);
   if(m)data[m[1]]=m[2].startsWith('JSON.parse(')?JSON.parse(JSON.parse(m[2].slice(11,-1))):JSON.parse(m[2]);
 }
 return data;
}
export const now=load(fs.readFileSync('web/content.js','utf8'));
// Preserve the atlas order without shipping the v0.13.12 game bundle.
const delta=JSON.parse(fs.readFileSync('manifests/devices.json','utf8'));
export const added=delta.added;
export const structures=now.STRUCTURES.filter(s=>delta.structures.includes(s.id));
if(added.length!==423 || structures.length!==104) throw Error('Incompatible pre2 catalogue');
