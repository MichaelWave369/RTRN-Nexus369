// Same-origin loopback-only companion. No proxy endpoint, persistence, tools, or arbitrary upstream.
import { createServer } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
export const STUDIO_PORT = 8765;
export const OLLAMA_PORT = 11439;
export const PROMPT_LIMIT = 2000;
const MAX_OUTPUT = 1200, BODY_LIMIT = 8192, MODEL_BODY_LIMIT = 1024*1024;
const root = new URL('./',import.meta.url);
const staticFiles = new Map([
  ['/nexus/', 'index.html'], ['/nexus/index.html','index.html'],
  ['/nexus/studio.css','studio.css'], ['/nexus/studio.mjs','studio.mjs'],
  ['/nexus/seat-protocol.mjs','seat-protocol.mjs'], ['/nexus/seat-session.mjs','seat-session.mjs'],
  ['/nexus/model-panel.mjs','model-panel.mjs']
]);
const types = {html:'text/html; charset=utf-8',css:'text/css; charset=utf-8',mjs:'text/javascript; charset=utf-8'};
const CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob:; media-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const fail = (code,message) => Object.assign(new Error(message),{code});
export const validateModel = model => typeof model === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._/-]*(?::[a-zA-Z0-9._-]+)?$/.test(model) && model.length<=128 && !/cloud/i.test(model);
async function limitedJSON(body, limit) {
  if (!body) throw fail(400,'Missing body.');
  let size=0;const chunks=[];
  for await (const chunk of body) {
    const b=Buffer.from(chunk);size+=b.length;
    if(size>limit) throw fail(413,'Body too large.');
    chunks.push(b);
  }
  try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw fail(400,'Invalid JSON.');}
}
function tokenEqual(a,b) {
  if(typeof a!=='string')return false;
  const aa=Buffer.from(a),bb=Buffer.from(b);
  return aa.length===bb.length && timingSafeEqual(aa,bb);
}
const exactPrompt = body => body && typeof body==='object' && !Array.isArray(body) && Object.keys(body).length===1 &&
  Object.hasOwn(body,'prompt') && typeof body.prompt==='string' && body.prompt.trim().length>0 && body.prompt.length<=PROMPT_LIMIT;

export function createNexusServer({ model, generate }) {
  if(!validateModel(model)||typeof generate!=='function')throw new Error('Select an installed local-only model.');
  const token=randomBytes(32).toString('hex');
  let busy=false;
  const server=createServer(async(req,res)=>{
    const origin='http://127.0.0.1:'+server.address().port;
    const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':CSP,'Cross-Origin-Resource-Policy':'same-origin'};
    const reply=(code,data)=>{if(!res.destroyed&&!res.writableEnded){res.writeHead(code,{...headers,'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data));}};
    if(req.headers.host!==origin.slice(7) || (req.headers.origin && req.headers.origin!==origin) ||
       (req.headers['sec-fetch-site'] && !['same-origin','none'].includes(req.headers['sec-fetch-site']))) return reply(403,{error:'Loopback origin required.'});
    const path=req.url;
    if(req.method==='GET' && path==='/'){res.writeHead(302,{...headers,Location:'/nexus/'});return res.end();}
    if(req.method==='GET' && staticFiles.has(path)){
      const file=staticFiles.get(path);
      try{const content=await readFile(new URL(file,root));res.writeHead(200,{...headers,'Content-Type':types[file.split('.').pop()]});res.end(content);}
      catch{reply(404,{error:'Local file unavailable.'});}
      return;
    }
    if(req.method==='GET' && path==='/api/status'){
      if(req.headers['x-nexus-intent']!=='status')return reply(403,{error:'Explicit same-origin adapter check required.'});
      return reply(200,{model,token,mode:'isolated-ollama'});
    }
    if(req.method!=='POST'||path!=='/api/draft')return reply(404,{error:'Route not available.'});
    if(req.headers.origin!==origin || !tokenEqual(req.headers['x-nexus-token'],token) ||
      req.headers['content-type']?.split(';')[0].trim().toLowerCase()!=='application/json')return reply(403,{error:'Origin, token and JSON required.'});
    if(!/^\d+$/.test(req.headers['content-length']??'') || Number(req.headers['content-length'])>BODY_LIMIT) {
      res.setHeader('Connection','close');return reply(413,{error:'Bounded request body required.'});
    }
    if(busy)return reply(409,{error:'One draft at a time.'});
    // Reserve before reading asynchronous input; release on every path.
    busy=true;
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),60000);
    res.once('close',()=>{if(!res.writableEnded)controller.abort();});
    try {
      const body=await limitedJSON(req,BODY_LIMIT);
      if(!exactPrompt(body))return reply(400,{error:'Only one explicit prompt of 1–2000 characters is permitted.'});
      const output=await generate(body.prompt,controller.signal);
      if(controller.signal.aborted)throw fail(504,'Draft canceled or timed out.');
      if(typeof output!=='string'||!output.trim()||output.length>MAX_OUTPUT)throw fail(502,'Model reply empty or longer than the seat limit.');
      reply(200,{model,text:output.trim()});
    }catch(err){reply([400,413,502,503,504].includes(err.code)?err.code:controller.signal.aborted?504:502,{error:[400,413].includes(err.code)?err.message:controller.signal.aborted?'Draft canceled or timed out.':'Local model draft unavailable or exceeds the seat limit.'});}
    finally{clearTimeout(timer);busy=false;}
  });
  server.requestTimeout=12000;server.headersTimeout=10000;server.keepAliveTimeout=2000;
  return server;
}

// Only the dedicated daemon at the fixed loopback port; redirects are refused.
export function makeOllamaGenerate(model, fetchImpl=globalThis.fetch) {
  if(!validateModel(model))throw new Error('Cloud or invalid model identifier rejected.');
  return async (prompt,signal)=>{
    const response=await fetchImpl('http://127.0.0.1:'+OLLAMA_PORT+'/api/generate',{
      method:'POST',redirect:'error',signal,headers:{'Content-Type':'application/json'},
      body:JSON.stringify({model,prompt,system:'Give one concise text-only contribution to a human-moderated roundtable. No tool actions. Keep the reply under 1200 characters.',stream:false,options:{num_predict:180},keep_alive:0})
    });
    if(!response.ok)throw fail(502,'Local generation failed.');
    const result=await limitedJSON(response.body,MODEL_BODY_LIMIT);
    if(result.done!==true||typeof result.response!=='string')throw fail(502,'Incomplete response.');
    return result.response;
  };
}
