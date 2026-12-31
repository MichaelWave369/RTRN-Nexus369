// POSIX process-lifecycle test. This fake executable checks the actual launch environment,
// serves deterministic Ollama-shaped replies, and is removed afterward. No real model.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,chmod,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,delimiter} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {STUDIO_PORT,OLLAMA_PORT} from '../nexus/local-server.mjs';

test('dedicated fake daemon launches cloud-disabled on fixed loopback and answers only explicit drafts',{skip:process.platform==='win32',timeout:20000},async()=>{
 const dir=await mkdtemp(join(tmpdir(),'nexus-daemon-'));
 const bin=join(dir,'ollama');
 const fake=`#!/usr/bin/env node
const http=require('node:http');
if(process.argv[2]!=='serve'||process.env.OLLAMA_NO_CLOUD!=='1'||process.env.OLLAMA_HOST!=='127.0.0.1:${OLLAMA_PORT}')process.exit(12);
const s=http.createServer(async(req,res)=>{
 if(req.url==='/api/tags'){res.setHeader('content-type','application/json');return res.end(JSON.stringify({models:[{name:'qwen:4b',size:99,digest:'a'.repeat(64)}]}));}
 if(req.url==='/api/generate'&&req.method==='POST'){let b='';for await(const c of req)b+=c;const v=JSON.parse(b);if(v.model!=='qwen:4b'||v.prompt!=='fixture prompt'||v.stream!==false)return res.writeHead(400).end();res.setHeader('content-type','application/json');return res.end(JSON.stringify({done:true,response:'fixture response'}));}
 res.writeHead(404).end();
});s.listen(${OLLAMA_PORT},'127.0.0.1');process.on('SIGTERM',()=>{s.closeAllConnections();s.close(()=>process.exit(0));});
`;
 let child,exit;
 try{
  await writeFile(bin,fake);await chmod(bin,0o700);
  child=spawn(process.execPath,[fileURLToPath(new URL('../nexus/serve-local.mjs',import.meta.url)),'--model','qwen:4b'],{env:{...process.env,PATH:dir+delimiter+process.env.PATH},stdio:['ignore','pipe','pipe']});
  exit=once(child,'exit');let out='',err='';child.stdout.on('data',d=>out+=d);child.stderr.on('data',d=>err+=d);
  for(let i=0;i<80&&!out.includes('Nexus local studio:')&&child.exitCode===null;i++)await delay(100);
  assert.match(out,/Nexus local studio:/,err);
  const origin='http://127.0.0.1:'+STUDIO_PORT;
  const status=await fetch(origin+'/api/status',{headers:{'X-Nexus-Intent':'status'}});
  const {token,model}=await status.json();assert.equal(model,'qwen:4b');
  const draft=await fetch(origin+'/api/draft',{method:'POST',headers:{Origin:origin,'X-Nexus-Token':token,'Content-Type':'application/json'},body:JSON.stringify({prompt:'fixture prompt'})});
  assert.equal(draft.status,200);assert.deepEqual(await draft.json(),{model,text:'fixture response'});
  child.kill('SIGTERM');const [code]=await exit;assert.equal(code,0);
  await assert.rejects(fetch('http://127.0.0.1:'+OLLAMA_PORT+'/api/tags',{signal:AbortSignal.timeout(1000)}));
 }finally{
  if(child&&child.exitCode===null&&child.signalCode===null){child.kill('SIGTERM');await Promise.race([exit,delay(2000)]);}
  await rm(dir,{recursive:true,force:true});
 }
});
