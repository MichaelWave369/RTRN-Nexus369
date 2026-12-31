import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp,readFile,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

// Five synthetic color plates and isolated test tones; two nonadjacent sections
// must disappear from the actual exported video and audio.
const dir=await mkdtemp(join(tmpdir(),'rtrn-delete-sections-')),source=join(dir,'five-sections.webm');
const colors=['red','green','blue','yellow','magenta'],frequencies=[300,450,610,760,920];
const args=['-v','error','-y'];
for(const [i,color] of colors.entries())args.push('-f','lavfi','-i','color=c='+color+':s=160x90:r=25:d=1.2','-f','lavfi','-i','sine=frequency='+frequencies[i]+':sample_rate=48000:duration=1.2');
args.push('-filter_complex',colors.map((_,i)=>'['+2*i+':v]['+(2*i+1)+':a]').join('')+'concat=n=5:v=1:a=1[v][a]','-map','[v]','-map','[a]','-c:v','libvpx','-b:v','200k','-c:a','libopus',source);
execFileSync('ffmpeg',args);
const html=await readFile(new URL('../index.html',import.meta.url));
const guest=await readFile(new URL('../rtrn-live-guest.js',import.meta.url));
const server=createServer((req,res)=>{
 const path=new URL(req.url,'http://localhost').pathname;
 if(path==='/'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(html);return;}
 if(path==='/rtrn-live-guest.js'){res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8'});res.end(guest);return}
 res.writeHead(404);res.end();
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser=await chromium.launch({executablePath:process.env.RTRN_CHROMIUM_PATH||undefined,args:['--autoplay-policy=no-user-gesture-required']});
const url='http://127.0.0.1:'+server.address().port;
try{
 for(const [viewport,mobile] of [[{width:1280,height:900},false],[{width:390,height:844},true]]){
  const context=await browser.newContext({viewport,isMobile:mobile,hasTouch:mobile,acceptDownloads:true});
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(url);
  await page.locator('#rtrnBroadcastTab').click();
  const fold=page.locator('#rtrnVideoEditorFold');
  if(!await fold.evaluate(el=>el.open))await fold.locator(':scope > summary').click();
  const player=page.locator('#rtrnReviewPlayer'),status=page.locator('#rtrnDeleteStatus'),track=page.locator('#rtrnDeleteTrack'),deletions=page.locator('#rtrnDeletedRanges span');
  assert(await page.locator('#rtrnDeleteSection').isDisabled(),'Delete is disabled without a source');
  await page.locator('#rtrnVideoImport').setInputFiles(source);
  await page.waitForFunction(()=>Number(document.getElementById('rtrnDeleteEnd').max)>5.9);
  const duration=await player.evaluate(v=>v.duration),originalURL=await player.getAttribute('src');
  const sliderSelect=async(start,end)=>{
   await page.locator('#rtrnDeleteStart').evaluate((el,v)=>{el.value=String(v);el.dispatchEvent(new Event('input',{bubbles:true}));},start);
   await page.locator('#rtrnDeleteEnd').evaluate((el,v)=>{el.value=String(v);el.dispatchEvent(new Event('input',{bubbles:true}));},end);
  };
  const drag=async(start,end)=>{
   await track.scrollIntoViewIfNeeded();
   const b=await track.boundingBox();
   await page.mouse.move(b.x+b.width*start/duration,b.y+b.height/2);
   await page.mouse.down();await page.mouse.move(b.x+b.width*end/duration,b.y+b.height/2,{steps:10});await page.mouse.up();
  };
  if(mobile)await sliderSelect(1.05,2.55);else await drag(1.05,2.55);
  assert(await page.locator('#rtrnDeleteSelection').isVisible(),'Selected region is visible');
  assert(await page.locator('#rtrnDeleteSection').isEnabled());
  await page.locator('#rtrnDeleteSection').click();
  assert.equal(await deletions.count(),1);assert.match(await status.textContent(),/Section deleted/);
  const selectSecond=async()=>{await sliderSelect(3.45,4.95);await page.locator('#rtrnDeleteSection').click();assert.equal(await deletions.count(),2)};
  await selectSecond();
  await page.locator('#rtrnDeleteUndo').click();assert.equal(await deletions.count(),1,'Undo removes only the most recent deletion');
  await selectSecond();
  assert.match(await page.locator('#rtrnDeleteSummary').textContent(),/2 deleted sections/);
  await sliderSelect(0,duration);await page.locator('#rtrnDeleteSection').click();
  assert.match(await status.textContent(),/entire video/);
  assert.equal(await deletions.count(),2,'Rejecting a whole-video deletion keeps the previous edits');
  assert(await page.locator('#rtrnDeleteExport').isEnabled());
  // Overlapping edits are merged, and undo restores the previous set of ranges.
  await sliderSelect(1.6,2.8);await page.locator('#rtrnDeleteSection').click();assert.equal(await deletions.count(),2);
  await page.locator('#rtrnDeleteUndo').click();assert.equal(await deletions.count(),2);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Quick delete fits the viewport');
  assert(await page.locator('#rtrnCutSelection').isVisible()&&await page.locator('#rtrnBleepSelection').isVisible(),'Legacy Cut and Bleep tools stay available');
  if(mobile){
   await page.locator('#rtrnDeleteRestore').click();assert.equal(await deletions.count(),0);assert(await page.locator('#rtrnDeleteExport').isDisabled());
   assert.deepEqual(errors,[]);await context.close();console.log('Phone quick delete: selection, delete, merge, undo, restore, validation and layout passed.');continue;
  }
  // Re-enable the edited preview if selection or undo toggled it to original.
  if(await page.locator('#rtrnDeletePreview').textContent()==='Preview with deletions')await page.locator('#rtrnDeletePreview').click();
  await player.evaluate(v=>{v.currentTime=.85;return v.play()});
  await page.waitForFunction(()=>{const v=document.getElementById('rtrnReviewPlayer');return !v.seeking&&v.currentTime>2.5&&v.currentTime<3.25});
  await player.evaluate(v=>{v.pause();v.currentTime=3.25;return v.play()});
  await page.waitForFunction(()=>{const v=document.getElementById('rtrnReviewPlayer');return !v.seeking&&v.currentTime>=4.95&&v.currentTime<5.7});
  await player.evaluate(v=>v.pause());
  await page.locator('#rtrnDeletePreview').click();
  await player.evaluate(v=>{v.currentTime=1.4;return v.play()});
  await page.waitForFunction(()=>{const v=document.getElementById('rtrnReviewPlayer');return !v.seeking&&v.currentTime>1.5&&v.currentTime<2.3});
  await player.evaluate(v=>v.pause());
  const promise=page.waitForEvent('download',{timeout:45000});
  await page.locator('#rtrnDeleteExport').click();
  const download=await promise,file=join(dir,'deleted-output.webm');await download.saveAs(file);
  await page.waitForFunction(()=>document.getElementById('rtrnDeleteStatus').textContent.includes('Edited copy exported'),null,{timeout:30000});
  const newDuration=Number(execFileSync('ffprobe',['-v','error','-show_entries','format=duration','-of','csv=p=0',file],{encoding:'utf8'}).trim());
  assert(Math.abs(newDuration-(duration-3))<.65,'Both deleted intervals are removed from exported duration: '+newDuration);
  const pixels=execFileSync('ffmpeg',['-v','error','-i',file,'-vf','fps=12,scale=1:1','-an','-f','rawvideo','-pix_fmt','rgb24','pipe:1']);
  const count=[0,0,0,0,0];
  for(let i=0;i+2<pixels.length;i+=3){
   const [r,g,b]=[pixels[i],pixels[i+1],pixels[i+2]];
   if(r>110&&g<70&&b<70)count[0]++;
   else if(g>80&&r<70&&b<70)count[1]++;
   else if(b>110&&r<70&&g<70)count[2]++;
   else if(r>100&&g>100&&b<70)count[3]++;
   else if(r>100&&b>100&&g<70)count[4]++;
  }
  assert(count[0]>=4&&count[2]>=4&&count[4]>=4,'All three retained colors remain: '+count);
  assert(count[1]===0&&count[3]===0,'Both deleted colors disappear: '+count);
  const pcm=execFileSync('ffmpeg',['-v','error','-i',file,'-vn','-ac','1','-ar','8000','-f','f32le','pipe:1']);
  const amplitudes=frequencies.map(hz=>{let re=0,im=0,n=pcm.length/4;for(let i=0;i<n;i++){const value=pcm.readFloatLE(i*4),phase=2*Math.PI*hz*i/8000;re+=value*Math.cos(phase);im+=value*Math.sin(phase)}return 2*Math.hypot(re,im)/n});
  const retained=Math.min(amplitudes[0],amplitudes[2],amplitudes[4]);
  assert(retained>.003&&Math.max(amplitudes[1],amplitudes[3])<retained*.2,'Removed audio tones must be absent, retained audio present: '+amplitudes);
  assert.equal(await player.getAttribute('src'),originalURL,'Original remains open and untouched');
  await page.locator('#rtrnDeleteOpenEdited').click();
  await page.waitForFunction(expected=>{const v=document.getElementById('rtrnReviewPlayer');return Number.isFinite(v.duration)&&Math.abs(v.duration-expected)<.6},newDuration);
  assert.equal(await deletions.count(),0,'Opening the shortened copy starts a new edit timeline');
  assert.notEqual(await player.getAttribute('src'),originalURL);
  assert.deepEqual(errors,[]);await context.close();
  console.log('Quick delete desktop export: '+newDuration.toFixed(2)+'s, retained colors '+count+', both discarded audio tones absent.');
 }
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));await rm(dir,{recursive:true,force:true})}
