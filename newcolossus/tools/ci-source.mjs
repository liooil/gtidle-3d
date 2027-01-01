import fs from 'node:fs';
import {detect} from './fetch-gtidle.mjs';

const env=process.env;
const isTag=env.GITHUB_REF?.startsWith('refs/tags/newcolossus-v');
const version=isTag?env.GITHUB_REF.slice('refs/tags/newcolossus-v'.length):
  env.DATE_VERSION||new Date(Date.now()+8*3600000).toISOString().slice(0,10).replaceAll('-','.');
if(!/^\d{4}\.\d{2}\.\d{2}$/.test(version))throw Error('Use newcolossus-vYYYY.MM.DD or date YYYY.MM.DD');
const wrapper=env.TOY_URL||'https://www.bilibili.com/toy/GTIdle/';
if(!/^https:\/\/www\.bilibili\.com\/toy\/GTIdle\/?$/.test(wrapper))throw Error('CI only accepts the official toy wrapper');
const result=await detect(wrapper);
const message=result.ready?'pre2 index verified, checking all assets in both builds':
  '等待 toy 更新 · bilibili toy currently serves '+result.version+' (not pre2); skipping build';
console.log(JSON.stringify(result),message);
if(env.GITHUB_STEP_SUMMARY)fs.appendFileSync(env.GITHUB_STEP_SUMMARY,'### '+message+'\n\n'+result.toyBase+'\n');
if(env.GITHUB_OUTPUT)for(const [key,value] of Object.entries({...result,date:version,wrapper}))
  fs.appendFileSync(env.GITHUB_OUTPUT,key+'='+value+'\n');
