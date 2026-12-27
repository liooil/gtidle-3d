import {mergeRoster} from './merge-roster.mjs';
import fs from 'node:fs';
import {equipment,families,plans} from './pre2-specs.mjs';
export function adapt3d(patch){
 const art=fs.readFileSync('extensions/gt-nh.png').toString('base64');
 const data="const ncFaces='data:image/png;base64,"+art+"',ncPlans="+JSON.stringify(plans)+";\n"+mergeRoster.toString()+'\nconst ncSpecs='+JSON.stringify(equipment)+',ncFamilies='+JSON.stringify(families)+';\n';
 patch('  class MachineAlbum {',data+fs.readFileSync('extensions/machines.js','utf8')+'\n'+fs.readFileSync('extensions/harbor.js','utf8')+'\n'+fs.readFileSync('extensions/collection.js','utf8')+'\n  class MachineAlbum {');
 patch('registerStructures(bridge.STRUCTURES ?? []);','ncRegister(bridge); registerStructures(bridge.STRUCTURES ?? []);');
 patch('const uv = p.part === "h" ? coil :','const uv = key==="nc_spaceElevator" && /^[1-8]$/.test(p.part) ? atlas.uvOf("mb:nc_spaceElevator:"+p.part) : p.part === "h" ? coil :');
 patch('await this.loadTankTiles();','await this.loadTankTiles(); await ncAtlas(this);');
 patch('return [...multi.map((id) => entry(id, "多方块")),','return mergeRoster([...multi.map((id) => entry(id, "多方块")),');
 patch('...single.map((id) => entry(id, "单方块"))];',`...single.map((id) => entry(id, "单方块")),
   ...ncFamilies.map(members=>{const id=members[0];return {...entry(id,ncSpecs[id].category),members,series:ncSpecs[id].series}})]);`);
 patch('shell.append(this.root);\n    }\n    root = document.createElement("section");','shell.append(this.root);ncHeader(this);\n    }\n    root = document.createElement("section");');
 patch('const states = albumStates(this.rows, ownedMachineIds(this.bridge), devices, containers);',`const owned=ownedMachineIds(this.bridge);
      const states = albumStates(this.rows, owned, devices, containers);
      for(const [i,row] of this.rows.entries()) states[i].id=states[i].instance?.type||row.members.find(k=>owned.has(k))||row.id;
      const score=states.filter(s=>s.lit).length+' / '+states.length;
      this.ncCount.textContent=score;
      const ncState=states.map(s=>s.id+':'+s.lit).join(',');
      if(this.ncState!==ncState){this.layout=null;this.views=[]}
      this.ncState=ncState;
      this.score=score;`);
 patch('for (const [count] of workshops) {','for (const [count] of arguments[2].docks) {');
 patch('this.layout = albumLayout(width, height, models, this.rows.findIndex((r) => r.group === "单方块"));','this.layout = ncStage(this,states);');
 patch('paintStage(this.stage.getContext("2d"), this.skyline, this.layout);','');
 patch('const playback = albumPlayback(id, def.tileKey, lit);','const playback = lit && ncSpecs[id] ? "cycle" : albumPlayback(id, def.tileKey, lit);');
}
