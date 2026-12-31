import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp,readFile,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const dir=await mkdtemp(join(tmpdir(),'rtrn-export-recovery-')),source=join(dir,'short.webm');
execFileSync('ffmpeg',['-v','error','-y','-f','lavfi','-i','testsrc2=s=160x90:r=25:d=4','-f','lavfi','-i','sine=frequency=440:sample_rate=48000:duration=4','-c:v','libvpx','-b:v','250k','-c:a','libopus','-shortest',source]);
const html=await readFile(new URL('../index.html',import.meta.url)),guest=await readFile(new URL('../rtrn-live-guest.js',import.meta.url));
const server=createServer((req,res)=>{
 const path=new URL(req.url,'http://localhost').pathname;
 if(path==='/'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(html);return}
 if(path==='/rtrn-live-guest.js'){res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8'});res.end(guest);return}
 res.writeHead(404);res.end();
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser=await chromium.launch({executablePath:process.env.RTRN_CHROMIUM_PATH||undefined,args:['--autoplay-policy=no-user-gesture-required']});
try{
 const context=await browser.newContext({acceptDownloads:true}),page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:'+server.address().port);
 await page.locator('#rtrnBroadcastTab').click();
 const fold=page.locator('#rtrnVideoEditorFold');if(!await fold.evaluate(el=>el.open))await fold.locator(':scope > summary').click();
 await page.locator('#rtrnVideoImport').setInputFiles(source);
 await page.waitForFunction(()=>Number(document.getElementById('rtrnDeleteEnd').max)>3.9);
 const player=page.locator('#rtrnReviewPlayer'),originalURL=await player.getAttribute('src'),duration=await player.evaluate(v=>v.duration);
 for(const [id,value] of [['rtrnDeleteStart',1],['rtrnDeleteEnd',2]])await page.locator('#'+id).evaluate((el,v)=>{el.value=String(v);el.dispatchEvent(new Event('input',{bubbles:true}))},value);
 await page.locator('#rtrnDeleteSection').click();
 const save=page.locator('#rtrnDeleteExport'),deletions=page.locator('#rtrnDeletedRanges span'),manual=page.locator('#rtrnDeleteDownload');
 assert.equal(await deletions.count(),1);
 // A browser playback Promise that never settles must not lock the editor.
 await page.evaluate(()=>{
  const play=HTMLMediaElement.prototype.play;window.__stallExport=true;
  HTMLMediaElement.prototype.play=function(){return this.dataset.rtrnExport==='1'&&window.__stallExport?new Promise(()=>{}):play.call(this)};
 });
 await save.click();
 await page.waitForFunction(()=>document.getElementById('rtrnDeleteStatus').textContent.includes('Video playback timed out'),null,{timeout:30000});
 assert(await save.isEnabled(),'Save must be unlocked after a stalled playback');
 assert.equal(await deletions.count(),1,'A failed export retains the deletion');
 assert.equal(await player.getAttribute('src'),originalURL);
 assert.equal(await page.locator('video[data-rtrn-export]').count(),0,'Stalled playback is released');
 console.log('Stalled media playback: explicit timeout; export re-enabled; original and editing ranges retained.');
 // Retry with the same range, but stall the optional library transaction.
 await page.evaluate(()=>{
  window.__stallExport=false;
  const transaction=IDBDatabase.prototype.transaction;
  IDBDatabase.prototype.transaction=function(store,mode,...args){
   if(this.name==='RTRN_Saved_Shows_V6'&&store==='shows'&&mode==='readwrite')return {objectStore:()=>({put:()=>({})})};
   return transaction.call(this,store,mode,...args);
  };
 });
 const autoPromise=page.waitForEvent('download',{timeout:45000});await save.click();
 const automatic=await autoPromise,autoFile=join(dir,'automatic.webm');await automatic.saveAs(autoFile);
 await manual.waitFor({state:'visible'});
 const manualPromise=page.waitForEvent('download',{timeout:15000});await manual.click();
 const manualDownload=await manualPromise,manualFile=join(dir,'manual.webm');await manualDownload.saveAs(manualFile);
 assert((await readFile(autoFile)).equals(await readFile(manualFile)),'Manual download retrieves exactly the same completed video');
 await page.waitForFunction(()=>document.getElementById('rtrnDeleteStatus').textContent.includes('library save could not be confirmed'),null,{timeout:20000});
 assert(await save.isEnabled(),'Library timeout unlocks the editor');
 assert.equal(await deletions.count(),1);assert.equal(await player.getAttribute('src'),originalURL);
 const newDuration=Number(execFileSync('ffprobe',['-v','error','-show_entries','format=duration','-of','csv=p=0',manualFile],{encoding:'utf8'}).trim());
 assert(Math.abs(newDuration-(duration-1))<.65,'Retried output has the expected shortened duration: '+newDuration);
 execFileSync('ffmpeg',['-v','error','-i',manualFile,'-f','null','-']);
 assert.deepEqual(errors,[]);
 console.log('Stalled library write: finished video available through automatic and manual downloads; matching bytes; shortened media decodes; editor unlocked.');
 await context.close();
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));await rm(dir,{recursive:true,force:true})}
