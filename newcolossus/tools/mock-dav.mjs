import http from 'node:http';
import {createHash} from 'node:crypto';
const auth='Basic '+Buffer.from('测试:假:凭据').toString('base64');
export async function mock(port,{cors=false}={}){
  const state={files:new Map(),events:[],fault:null};
  const server=http.createServer(async(req,res)=>{
    const {method,url,headers}=req, match=headers['if-match'],none=headers['if-none-match'];
    const reply=(status,body='')=>{
      state.events.push([method,status,match?'match':none?'new':'-',headers.authorization===auth]);
      res.writeHead(status);res.end(body);
    };
    if(cors){
      // A pooled preflight socket can cause Chromium to resubmit a dropped PUT.
      res.setHeader('Connection','close');
      res.setHeader('Access-Control-Allow-Origin','*');
      res.setHeader('Access-Control-Allow-Methods','GET, HEAD, PUT, DELETE, OPTIONS, PROPFIND, MKCOL');
      res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type, If-Match, If-None-Match, Depth, Cache-Control, Pragma');
      res.setHeader('Access-Control-Expose-Headers','ETag, Content-Digest, Content-Length, Last-Modified');
      res.setHeader('Access-Control-Allow-Private-Network','true');
      if(method==='OPTIONS'&&headers['access-control-request-method'])return reply(204);
    }
    if(headers.authorization!==auth)return reply(401);
    if(method==='OPTIONS'||method==='MKCOL')return reply(204);
    if(method==='PROPFIND')return reply(207);
    res.setHeader('Connection','close'); // avoid transparent stale-connection retries in Chromium
    const fault=state.fault;
    if(typeof fault==='number')return reply(fault);
    if(fault==='redirect'){res.setHeader('Location','http://localhost:'+port+'/leak');return reply(307)}
    if(url==='/IdleGreg/')return reply(200);
    if(!/^\/IdleGreg\/nc-pre2-slot-0[123]\.json$/.test(url))return reply(403);
    const data=state.files.get(url);
    if(data){
      if(fault!=='weak'&&fault!=='ignore'&&((match&&match!==data.tag)||none==='*'))return reply(412);
    }else if(method!=='PUT')return reply(404);
    if(method==='PUT'){
      if(!headers['content-length'])return reply(411);
      const chunks=[];
      for await(const chunk of req)chunks.push(chunk);
      const bytes=Buffer.concat(chunks),tag='"'+createHash('sha256').update(bytes).digest('hex')+'"';
      state.files.set(url,{bytes,tag});
      if(fault==='drop'){state.events.push(['PUT','lost']);return res.destroy()}
      return reply(data?204:201);
    }
    if(method==='DELETE'){state.files.delete(url);return reply(204)}
    let b=data.bytes;
    if(fault==='html')b=Buffer.from('<html>Login</html>');
    if(fault==='invalid')b=Buffer.from('{}');
    if(fault==='oversize')b=Buffer.alloc(8000001,32);
    res.setHeader('ETag',(fault==='weak'?'W/':'')+data.tag);
    res.setHeader('Content-Type',fault==='html'?'text/html':'application/json');
    if(fault!=='oversize')res.setHeader('Content-Length',b.length);
    res.setHeader('Last-Modified',new Date().toUTCString());
    res.setHeader('Content-Digest','sha-256=:'+(fault==='digest'?'AAAA':createHash('sha256').update(b).digest('base64'))+':');
    reply(200,b);
  });
  await new Promise((resolve,reject)=>server.once('error',reject).listen(port,'127.0.0.1',resolve));
  port=server.address().port;
  return Object.assign(state,{port,close:()=>{server.close();server.closeAllConnections()}});
}
