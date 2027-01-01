// Development parity probe. Run four isolated pulses in the original core.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {inflateSync} from 'node:zlib';
import {bootGtIdle} from './simulate-save.mjs';
const {game, version} = bootGtIdle({seed:1, now:1760000000000});
assert.equal(version,'0.13.12');
const db = JSON.parse(inflateSync(readFileSync(new URL('../data/t2-catalog.z', import.meta.url))));
for (const [type, energy, steam] of [
  ['turbine',128,299], ['mvSteamTurbine',512,1366], ['hvSteamTurbine',2048,6144],
]) {
  game.reset();
  const d = {id:'d1',type,dim:'overworld',deployed:true,storage:null,order:null,
    buffer:{steam:16000,water:0},itemBuffer:{in:{},out:{}},energy:0,progress:0,
    paused:false,output:'machine'};
  game.state.devices.push(d);
  for (let i=0;i<4;i++) game.advanceTime(.05);
  assert.equal(d.energy, energy);
  assert.equal(16000-d.buffer.steam, steam);
  const observed = (energy+d.fluidEnergy.eu)/steam;
  assert.ok(Math.abs(observed-db.grid.devices[type].steam)<1e-12);
  console.log(type, energy,'EU',steam,'mB',observed,'EU/mB');
}

const clean=db.grid.devices.cleanroom.cell;
assert.deepEqual([clean.capacity,clean.inV,clean.inA],[16000,32,2]);
for(const [energy,cleanliness,online] of [[800,0,true],[40,10000,false],[0,10000,false]]){
  game.reset();
  const d={id:'d1',type:'cleanroom',dim:'overworld',deployed:true,storage:null,order:null,
    buffer:{steam:0,water:0},itemBuffer:{in:{},out:{}},energy,cleanliness,progress:0,
    paused:false,output:'machine'};
  game.state.devices.push(d);
  for(let i=0;i<20;i++)game.advanceTime(.05);
  assert.equal(d.energy,0);
  assert.equal(d.cleanroomOnline,online);
  assert(Math.abs(d.cleanliness-(cleanliness||100/6.75))<1e-8);
  console.log('cleanroom',energy,'EU over one second',d.cleanliness,'online',online);
}
