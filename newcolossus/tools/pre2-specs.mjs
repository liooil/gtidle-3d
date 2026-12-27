import fs from 'node:fs';
export const plans=JSON.parse(fs.readFileSync('extensions/layers.json','utf8'));
import {added,structures,now} from './catalog.mjs';
export const equipment={};
const groups=new Map();
for(const id of added){
 const i=now.ITEMS[id], s=structures.find(r=>r.out===id);
 const v=i.voltage||'';
 const category=s?'结构':i.meRole?'AE':i.ocRole?'OC':i.rsRole?'红石':/^machine/.test(id)?'加工':/rocket/.test(id)?'航天':i.container?'储存':'动力';
 let family=id;
 if(s)family=id.split('_')[0].replace(/(bacterialVat|activeTransformer)(LuV|IV|ZPM|UV)$/,'$1').replace(/(DrillingPlant)\d.*$/,'$1').replace(/fusionComputer\d/,'fusionComputer');
 else if(category==='加工')family='process:'+i.machineType;
 else if(/^batteryBuffer/.test(id))family=id.replace(/(EV|IV|LuV|ZPM|UV)$/,'');
 else if(/^(wetTransformer|highAmpTransformer|transformer|superTank|naquadahReactor)/.test(id))family=id.match(/^(wetTransformer|highAmpTransformer|transformer|superTank|naquadahReactor)/)[0];
 else if(i.ocRole)family='oc:'+i.ocRole;
  const p=plans[id], r=p?.rows;
 equipment[id]={category,family,v,style:!!p,w:r?.[0][0].length??1,h:r?.length??1,d:r?.[0].length??1,exact:p?.label};
 if(!groups.has(family))groups.set(family,[]);
 groups.get(family).push(id);
}
export const families=[...groups.values()].sort((a,b)=>'AE OC 红石 航天 结构 储存 动力 加工'.indexOf(equipment[a[0]].category)-'AE OC 红石 航天 结构 储存 动力 加工'.indexOf(equipment[b[0]].category));
// Merge by functional family, retaining separate power technologies and special displays.
export function seriesFor(id){
 const {family,category}=equipment[id];
 if(category==='加工')return now.ITEMS[id].machineType==='lvElectricFurnace'?'lvOven':now.ITEMS[id].machineType;
 if(/^batteryBuffer/.test(id))return 'batteryBuffer4by4LV';
 if(/^transformer/.test(id))return 'transformerMVLV';
 if(/^(ev|iv)GasTurbine/.test(id))return 'lvGasTurbine';
 if(/^rocket[2-7]$/.test(id))return 'rocket2';
 if(/^bioLab/.test(id))return 'bioLab';
 if(/^chemicalPlant/.test(id))return 'chemicalPlant';
 if(/^airIntake/.test(id))return 'airIntake';
 if(/^hvBlastFurnace/.test(id))return 'mvKanthalBlastFurnace';
 return family;
}
for(const id of added)equipment[id].series=seriesFor(id);
