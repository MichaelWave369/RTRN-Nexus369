import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
const root = new URL('../nexus/', import.meta.url);
const files = new Map([['/nexus/','index.html'],['/nexus/index.html','index.html'],['/nexus/studio.css','studio.css'],['/nexus/studio.mjs','studio.mjs'],['/nexus/seat-protocol.mjs','seat-protocol.mjs'],['/nexus/seat-session.mjs','seat-session.mjs'],['/nexus/model-panel.mjs','model-panel.mjs']]);
const mime = {html:'text/html',css:'text/css',mjs:'text/javascript'};
const server = createServer(async(req,res)=>{
  const file = files.get(new URL(req.url,'http://localhost').pathname);
  if (!file) {res.writeHead(404);res.end();return;}
  try{res.writeHead(200,{'content-type':mime[file.split('.').pop()]});res.end(await readFile(new URL(file,root)));}
  catch{res.writeHead(500);res.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
let browser;
try {
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH || undefined,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
  const context=await browser.newContext({viewport:{width:1280,height:920},permissions:['camera']});
  const page=await context.newPage();
  const errors=[], outgoing=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(!r.url().startsWith(origin+'/'))outgoing.push(r.url());});
  const id=n=>page.locator('#'+n), click=async n=>id(n).click();
  await page.goto(origin+'/nexus/');
  await page.waitForFunction(()=>document.getElementById('host-seat').classList.contains('active'));
  assert.equal(await id('join').isDisabled(),true);
  assert.equal(await id('submit').isDisabled(),true);
  await id('consent').check();await click('join');
  assert.equal(await id('agent-name').textContent(),'Juno (test)');
  assert.equal(await id('agent-kind').textContent(),'Simulated agent · manual text');
  await click('request');await click('grant');await click('sample');await click('submit');
  assert.match(await id('agent-caption').textContent(),/not a model response/);
  assert.equal(await id('submit').isDisabled(),true);
  await click('request');await click('grant');await id('message').fill('<img src=x onerror=alert(1)>');await click('submit');
  assert.equal(await id('agent-caption').textContent(),'<img src=x onerror=alert(1)>');
  assert.equal(await id('agent-caption').locator('img').count(),0);
  await click('request');await click('grant');await click('revoke');
  assert.equal(await id('submit').isDisabled(),true);
  if(process.env.NEXUS_SCREENSHOT) await page.screenshot({path:process.env.NEXUS_SCREENSHOT,fullPage:true});
  await click('leave');
  assert.equal(await id('agent-caption').textContent(),'Awaiting a participant.');
  assert.equal(await id('consent').isChecked(),false);
  assert.equal(await id('contribution-count').textContent(),'0 contributions');
  assert.equal(await id('seat-input').inputValue(),'');
  await click('camera-start');
  await page.waitForFunction(()=>document.getElementById('camera').srcObject?.getVideoTracks().some(t=>t.readyState==='live'));
  assert.equal(await id('camera').evaluate(v=>v.srcObject.getAudioTracks().length),0);
  const track=await id('camera').evaluateHandle(v=>v.srcObject.getVideoTracks()[0]);
  await click('end');
  assert.equal(await track.evaluate(t=>t.readyState),'ended');
  await track.dispose();
  assert.equal(await id('camera').evaluate(v=>v.srcObject),null);
  await id('seat-input').fill('Local test');await id('consent').check();await click('join');await click('request');await click('grant');await click('sample');await click('submit');
  await page.reload();
  await page.waitForFunction(()=>document.getElementById('host-seat').classList.contains('active'));
  assert.equal(await id('occupancy').textContent(),'1 of 2 seats occupied');
  assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);
  for(const width of [360, 768, 1280]){
    await page.setViewportSize({width,height:900});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'horizontal overflow at '+width);
  }
  assert.deepEqual(outgoing,[]);assert.deepEqual(errors,[]);
  await context.close();
  console.log('PASS: consent, stage placement, turn-taking, literal text, revoke, leave, camera-only fake device, shutdown, reload, storage, local-only requests and 3 viewport widths.');
} finally {await browser?.close();await new Promise(resolve=>server.close(resolve));}
