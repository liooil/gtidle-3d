import {strict as assert} from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {classify,verify} from './fetch-gtidle.mjs';

const base='http://127.0.0.1/game/';
assert.equal(classify('<title>upload v0.13.12</title><script src="script.js"></script>',base).ready,false);
assert.throws(()=>classify('<title>v1.0.0-pre2</title><script src="script.js"></script>',base));
assert.throws(()=>classify('<html>blocked</html>',base));
const tags=['content','app','engine','ui/world'].map(f=>'<script src="./'+f+'.js?v=1"></script>').join('');
assert(classify(tags,base).ready);
const fixture=process.argv[2];
const dir=fs.mkdtempSync(path.resolve('web.part-test-'));
let mode='legacy',retried=false;
const server=http.createServer((req,r)=>{
  if(req.url==='/')return r.end('<iframe src="/game/index.html"></iframe>');
  const name=decodeURIComponent(req.url.slice('/game/'.length));
  if(!req.url.startsWith('/game/')||name.includes('..')||!/^[\w.-][\w./-]*$/.test(name))return r.writeHead(403).end();
  if(mode==='legacy')return r.end('<title>Toy v0.13.12</title><script src="script.js"></script>');
  if(mode==='bad-index')return r.end(tags);
  if(name==='app.js'&&mode==='missing')return r.writeHead(404).end();
  if(name==='app.js'&&mode==='changed')return r.end('changed');
  if(name==='app.js'&&mode==='full'&&!retried){retried=true;return r.writeHead(503).end()}
  r.end(fs.readFileSync(path.join(fixture,name)));
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const wrapper='http://127.0.0.1:'+server.address().port+'/';
const web=path.join(dir,'web');
const run=async(...args)=>JSON.parse((await promisify(execFile)(process.execPath,['tools/fetch-gtidle.mjs','--toy-url',wrapper,'--out',web,...args])).stdout);
try{
  assert.deepEqual(await run(),{ready:false,version:'v0.13.12',toyBase:wrapper+'game/'});
  assert(!fs.existsSync(web));
  mode='bad-index';
  await assert.rejects(run('--detect-only'),/SHA-256 mismatch: index.html/);
  console.log('PASS legacy skip, layout detection, unexpected index rejected');
  if(fixture){
    assert.equal(verify(fixture),7172);
    mode='missing';await assert.rejects(run(),/app.js: HTTP 404/);
    mode='changed';await assert.rejects(run(),/SHA-256 mismatch: app.js/);
    assert.deepEqual(fs.readdirSync(dir),[]);
    mode='full';
    const res=await run('--fot');assert(res.ready);
    await assert.rejects(run('--expect-base','https://changed.invalid/'),/changed between jobs/);
    assert.equal((await run('--expect-base',res.toyBase)).verified,7172);
    assert(retried);
    fs.writeFileSync(path.join(web,'unexpected.txt'),'extra');
    assert.throws(()=>verify(web),/unexpected.txt/);
    console.log('PASS pre2 7172 HTTP downloads, retry, drift, missing, changed, extra and rollback');
  }
}finally{
  server.close();
  fs.rmSync(dir,{recursive:true,force:true});
}
