// Explicit operator command. Starts a separate Ollama daemon; never alters the normal service.
import { spawn } from 'node:child_process';
import { createServer as createProbe } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { createNexusServer, makeOllamaGenerate, validateModel, STUDIO_PORT, OLLAMA_PORT } from './local-server.mjs';
const args=process.argv.slice(2), model=args[1];
if(args.length!==2||args[0]!=='--model'||!validateModel(model)){
  console.error('Usage: node nexus/serve-local.mjs --model <installed-local-model:tag> (cloud names refused)');
  process.exit(2);
}
async function assertFree(port){
  const probe=createProbe();
  await new Promise((resolve,reject)=>{probe.once('error',reject);probe.listen(port,'127.0.0.1',resolve);});
  await new Promise(resolve=>probe.close(resolve));
}
let daemon, server, closed=false, daemonFailed=false;
function shutdown(code=0){
  if(closed)return;closed=true;
  server?.closeAllConnections();server?.close();
  if(daemon && daemon.exitCode===null) daemon.kill();
  process.exitCode=code;
}
process.on('SIGINT',()=>shutdown());process.on('SIGTERM',()=>shutdown());
try{
  await assertFree(STUDIO_PORT);await assertFree(OLLAMA_PORT);
  daemon=spawn('ollama',['serve'],{
    env:{...process.env,OLLAMA_HOST:'127.0.0.1:'+OLLAMA_PORT,OLLAMA_NO_CLOUD:'1'},
    stdio:'ignore',windowsHide:true,shell:false
  });
  daemon.once('error',()=>{daemonFailed=true;if(server)shutdown(1);});
  daemon.once('exit',()=>{daemonFailed=true;if(server)shutdown(1);});
  let local=null;
  for(let i=0;i<60 && !closed && !daemonFailed;i++){
    try{
      const r=await fetch('http://127.0.0.1:'+OLLAMA_PORT+'/api/tags',{redirect:'error',signal:AbortSignal.timeout(1000)});
      if(r.ok){local=await r.json();break;}
    }catch{}
    await delay(500);
  }
  if(closed)returnExit();
  if(!local||daemonFailed)throw new Error('Dedicated Ollama daemon failed to start.');
  if(!Array.isArray(local.models)||!local.models.some(m=>(m.name===model||m.model===model)&&Number.isFinite(m.size)&&m.size>0&&typeof m.digest==='string'&&/^(sha256:)?[a-f0-9]{64}$/i.test(m.digest)))
    throw new Error('Selected model is not an installed local model. Use an exact tag from ollama list; no model is pulled.');
  if(closed||daemonFailed)throw new Error('Startup canceled.');
  server=createNexusServer({model,generate:makeOllamaGenerate(model)});
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(STUDIO_PORT,'127.0.0.1',resolve);});
  console.log('Nexus local studio: http://127.0.0.1:'+STUDIO_PORT+'/nexus/ · model: '+model+' · separate cloud-disabled daemon · Ctrl+C stops the companion.');
}catch(err){if(!closed){console.error('Nexus companion: '+err.message);shutdown(1);}}
function returnExit(){throw new Error('Startup canceled.');}
