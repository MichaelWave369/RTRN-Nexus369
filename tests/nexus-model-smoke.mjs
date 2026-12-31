// Real browser + loopback HTTP + deterministic fake model; no Ollama or internet required.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createNexusServer,STUDIO_PORT } from '../nexus/local-server.mjs';
const calls=[];
const server=createNexusServer({model:'qwen:4b',generate:async(p)=>{calls.push(p);return 'Reviewed local draft.';}});
await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(STUDIO_PORT,'127.0.0.1',resolve);});
let browser;
try{
 browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined});
 const page=await browser.newPage({viewport:{width:1280,height:900}});
 const errors=[],external=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('request',r=>{if(!r.url().startsWith('http://127.0.0.1:'+STUDIO_PORT+'/'))external.push(r.url());});
 const id=s=>page.locator('#'+s),click=s=>id(s).click();
 await page.goto('http://127.0.0.1:'+STUDIO_PORT+'/nexus/');
 await page.waitForFunction(()=>document.getElementById('host-seat').classList.contains('active'));
 assert.deepEqual(calls,[]);await id('seat-mode').selectOption('model');await id('consent').check();
 assert.equal(await id('join').isDisabled(),true);await click('model-connect');
 await page.waitForFunction(()=>document.getElementById('model-status').textContent.includes('qwen:4b'));
 await id('seat-input').fill('Local model');await click('join');assert.match(await id('agent-kind').textContent(),/qwen:4b/);
 await click('request');await click('grant');await id('model-prompt').fill('Only this text');
 assert.equal(await id('model-generate').isDisabled(),true);await id('model-consent').check();await click('model-generate');
 await page.waitForFunction(()=>document.getElementById('model-draft').value==='Reviewed local draft.');
 assert.deepEqual(calls,['Only this text']);assert.equal(await id('agent-caption').textContent(),'No contribution yet.');
 await click('model-publish');assert.equal(await id('agent-caption').textContent(),'Reviewed local draft.');
 assert.equal(await id('model-publish').isDisabled(),true);await click('end');assert.equal(await id('agent-caption').textContent(),'Awaiting a participant.');
 for(const width of [360,768,1280]){await page.setViewportSize({width,height:900});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);}
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 console.log('PASS: real browser, loopback API, explicit prompt, reviewed draft, model attribution, one-use floor, no external network, responsive layout. Fake model only.');
}finally{await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
