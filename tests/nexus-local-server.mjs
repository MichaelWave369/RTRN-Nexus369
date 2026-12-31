import {test} from 'node:test';
import assert from 'node:assert/strict';
import {request as httpRequest} from 'node:http';
import {createNexusServer,makeOllamaGenerate,validateModel,OLLAMA_PORT} from '../nexus/local-server.mjs';
const model='qwen:4b';
async function fixture(generate,fn){
 const server=createNexusServer({model,generate});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+server.address().port;
 const status=await fetch(base+'/api/status',{headers:{'X-Nexus-Intent':'status'}});
 const auth=await status.json();
 const post=(body,headers={})=>fetch(base+'/api/draft',{method:'POST',headers:{Origin:base,'X-Nexus-Token':auth.token,'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
 try{await fn({base,auth,post});}finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
}
test('local model identifiers reject cloud and arbitrary URLs',()=>{assert.equal(validateModel(model),true);for(const x of ['qwen:cloud','deepseek-v3.2:cloud','https://other','',null])assert.equal(validateModel(x),false);});
test('only explicit prompt forwarded; no automatic draft or transcript',async()=>{const seen=[];await fixture(async p=>{seen.push(p);return 'draft';},async({base,auth,post})=>{assert.equal(auth.mode,'isolated-ollama');assert.deepEqual(seen,[]);assert.equal((await fetch(base+'/nexus/')).status,200);assert.equal((await fetch(base+'/api/status')).status,403);assert.deepEqual(seen,[]);const r=await post({prompt:'exact prompt'});assert.equal(r.status,200);assert.deepEqual(await r.json(),{model,text:'draft'});assert.deepEqual(seen,['exact prompt']);});});
test('cross-origin, token and host checks reject before generation',async()=>{let calls=0;await fixture(async()=>{calls++;return 'x';},async({base,post})=>{assert.equal((await post({prompt:'x'},{Origin:'https://evil.example'})).status,403);assert.equal((await post({prompt:'x'},{'X-Nexus-Token':'wrong'})).status,403);assert.equal((await post({prompt:'x'},{'Content-Type':'text/plain'})).status,403);assert.equal((await fetch(base+'/api/status',{headers:{'X-Nexus-Intent':'status','Sec-Fetch-Site':'cross-site'}})).status,403);assert.equal(calls,0);});});
test('prompt fields and lengths bounded; no arbitrary model/tool/URL',async()=>{let calls=0;await fixture(async()=>{calls++;return 'x';},async({post})=>{for(const body of [{prompt:'x',model:'other'},{prompt:'x',url:'http://other'},{prompt:'x',tools:[]},{prompt:' '},{prompt:'a'.repeat(2001)},[]])assert.equal((await post(body)).status,400);assert.equal((await post({prompt:'x'.repeat(9000)})).status,413);assert.equal(calls,0);});});
test('only one draft in flight; second request rejected',async()=>{let release,started;const ready=new Promise(r=>started=r);await fixture(()=>{started();return new Promise(r=>release=r);},async({post})=>{const first=post({prompt:'one'});await ready;assert.equal((await post({prompt:'two'})).status,409);release('one');assert.equal((await first).status,200);});});
test('output cap and failure do not leak raw upstream error',async()=>{let i=0;await fixture(async()=>{if(i++===0)return 'x'.repeat(1201);throw new Error('private upstream info');},async({post})=>{assert.equal((await post({prompt:'x'})).status,502);const r=await post({prompt:'x'});assert.equal(r.status,502);assert.equal(JSON.stringify(await r.json()).includes('private upstream info'),false);});});
test('no static directory traversal or generic proxy',async()=>{await fixture(async()=>'',async({base})=>{for(const path of ['/README.md','/nexus/serve-local.mjs','/api/tags','/api/generate','/nexus/../README.md'])assert.equal((await fetch(base+path)).status,404);});});
test('Ollama request has fixed loopback destination, bounded parameters and no tools',async()=>{const gen=makeOllamaGenerate(model,async(url,opt)=>{assert.equal(url,'http://127.0.0.1:'+OLLAMA_PORT+'/api/generate');assert.equal(opt.redirect,'error');const b=JSON.parse(opt.body);assert.equal(b.model,model);assert.equal(b.prompt,'exact');assert.equal(b.stream,false);assert.equal(b.options.num_predict,180);assert.equal(b.keep_alive,0);assert.equal(Object.hasOwn(b,'tools'),false);return new Response(JSON.stringify({done:true,response:'draft'}));});assert.equal(await gen('exact',new AbortController().signal),'draft');});

test('DNS-rebinding-style Host mismatch is denied',async()=>{await fixture(async()=>{throw new Error('unexpected generation');},async({base})=>{
 const status=await new Promise((resolve,reject)=>{const r=httpRequest(base+'/api/status',{headers:{Host:'untrusted.example','X-Nexus-Intent':'status'}},res=>{res.resume();resolve(res.statusCode);});r.on('error',reject);r.end();});
 assert.equal(status,403);
});});
test('client disconnect aborts pending adapter work',async()=>{let started,stopped;const ready=new Promise(r=>started=r),aborted=new Promise(r=>stopped=r);
 await fixture((prompt,signal)=>{started();return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>{stopped();reject(new Error('aborted'));},{once:true}));},async({base,auth})=>{
 const ac=new AbortController();const p=fetch(base+'/api/draft',{method:'POST',headers:{Origin:base,'X-Nexus-Token':auth.token,'Content-Type':'application/json'},body:JSON.stringify({prompt:'cancel'}),signal:ac.signal});
 await ready;ac.abort();await assert.rejects(p);await Promise.race([aborted,new Promise((_,reject)=>{const t=setTimeout(()=>reject(new Error('abort not observed')),2000);t.unref();})]);
 });});
