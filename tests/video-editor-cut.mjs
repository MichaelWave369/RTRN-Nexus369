import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

// Deterministic local test material: three solid colors and three isolated
// sine waves. A shortened file alone is not proof that the right section
// disappeared: inspect its decoded picture AND audio instead.
const dir=await mkdtemp(join(tmpdir(),'rtrn-editor-cut-'));
const source=join(dir,'three-sections.webm');
execFileSync('ffmpeg',['-v','error','-y',
  '-f','lavfi','-i','color=c=red:s=160x90:r=24:d=1.5','-f','lavfi','-i','sine=frequency=330:sample_rate=48000:duration=1.5',
  '-f','lavfi','-i','color=c=green:s=160x90:r=24:d=1.5','-f','lavfi','-i','sine=frequency=660:sample_rate=48000:duration=1.5',
  '-f','lavfi','-i','color=c=blue:s=160x90:r=24:d=1.5','-f','lavfi','-i','sine=frequency=990:sample_rate=48000:duration=1.5',
  '-filter_complex','[0:v][1:a][2:v][3:a][4:v][5:a]concat=n=3:v=1:a=1[v][a]','-map','[v]','-map','[a]',
  '-c:v','libvpx','-b:v','200k','-c:a','libopus',source]);
const html=await readFile(new URL('../index.html',import.meta.url));
const guestScript=await readFile(new URL('../rtrn-live-guest.js',import.meta.url));
const server=createServer((req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  if(path==='/'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(html);return}
  if(path==='/rtrn-live-guest.js'){res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8'});res.end(guestScript);return}
  res.writeHead(404);res.end();
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser=await chromium.launch({executablePath:process.env.RTRN_CHROMIUM_PATH||undefined,args:['--autoplay-policy=no-user-gesture-required']});
const url='http://127.0.0.1:'+server.address().port;
try{
  const context=await browser.newContext({viewport:{width:1280,height:900},acceptDownloads:true});
  const page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(url);
  await page.locator('#rtrnBroadcastTab').click();
  const fold=page.locator('#rtrnVideoEditorFold');
  if(!await fold.evaluate(el=>el.open))await fold.locator(':scope > summary').click();
  const player=page.locator('#rtrnReviewPlayer'),status=page.locator('#rtrnShowLibStatus');
  const selectSource=async()=>{
    // Clear file-input value so the same source can be selected again after opening an edited copy.
    await page.locator('#rtrnVideoImport').setInputFiles([]);
    await page.locator('#rtrnVideoImport').setInputFiles(source);
    await page.waitForFunction(()=>{const v=document.getElementById('rtrnReviewPlayer');return v.readyState>=2&&Number.isFinite(v.duration)&&v.duration>4});
  };
  await selectSource();
  const originalDuration=await player.evaluate(v=>v.duration);
  let originalURL=await player.getAttribute('src');
  const range=async(start,end)=>{
    await page.locator('#rtrnEditStart').fill(String(start));
    await page.locator('#rtrnEditEnd').fill(String(end));
    await page.locator('#rtrnCutSelection').click();
  };
  await range(2,1);
  assert.match(await status.textContent(),/End time greater than Start time/);
  await range(0,originalDuration);
  assert.match(await status.textContent(),/entire video/);
  await range(1.35,3.15);
  assert.match(await page.locator('#rtrnEditMode').textContent(),/Cut selected: 1.35s – 3.15s.*Edited length about/);
  assert.equal(await page.locator('#rtrnPreviewEdit').textContent(),'Preview original');
  // Seek before the selection and play, as the host would. The preview must jump.
  await player.evaluate(v=>{v.currentTime=1.15;return v.play()});
  await page.waitForFunction(()=>{const v=document.getElementById('rtrnReviewPlayer');return !v.seeking&&v.currentTime>=3.15&&v.currentTime<3.8});
  await player.evaluate(v=>v.pause());
  await page.locator('#rtrnPreviewEdit').click();
  assert.equal(await page.locator('#rtrnPreviewEdit').textContent(),'Preview cut');
  await player.evaluate(v=>{v.currentTime=1.6;return v.play()});
  await page.waitForFunction(()=>{const v=document.getElementById('rtrnReviewPlayer');return !v.seeking&&v.currentTime>1.7&&v.currentTime<2.8});
  await player.evaluate(v=>v.pause());
  assert.equal(await player.getAttribute('src'),originalURL,'Preview does not overwrite or replace the source');
  const decode=async(name,start,end,keep,removed)=>{
    await range(start,end);
    const promise=page.waitForEvent('download',{timeout:45000});
    await page.locator('#rtrnExportEdited').click();
    const download=await promise,file=join(dir,name+'.webm');
    await download.saveAs(file);
    await page.waitForFunction(()=>document.getElementById('rtrnShowLibStatus').textContent.includes('Edited copy exported'),null,{timeout:30000});
    const duration=Number(execFileSync('ffprobe',['-v','error','-show_entries','format=duration','-of','csv=p=0',file],{encoding:'utf8'}).trim());
    const expected=originalDuration-(Math.min(originalDuration,end)-start);
    assert(Math.abs(duration-expected)<.55,`${name}: expected about ${expected}s, got ${duration}s`);
    const pixels=execFileSync('ffmpeg',['-v','error','-i',file,'-vf','fps=12,scale=1:1','-an','-f','rawvideo','-pix_fmt','rgb24','pipe:1']);
    const count=[0,0,0];for(let i=0;i+2<pixels.length;i+=3){
      const rgb=[pixels[i],pixels[i+1],pixels[i+2]],max=Math.max(...rgb),min=Math.min(...rgb);
      if(max>70&&max-min>50)count[rgb.indexOf(max)]++;
    }
    assert(keep.every(c=>count[c]>=4),name+' lost one of the retained sections: '+count);
    assert.equal(count[removed],0,name+' contains video from the removed section: '+count);
    assert.equal(await player.getAttribute('src'),originalURL,'Export leaves the original preview intact');
    if(name==='middle'){
      const pcm=execFileSync('ffmpeg',['-v','error','-i',file,'-vn','-ac','1','-ar','8000','-f','f32le','pipe:1']);
      const amplitude=hz=>{let re=0,im=0,n=pcm.length/4;for(let i=0;i<n;i++){const x=pcm.readFloatLE(i*4),phase=2*Math.PI*hz*i/8000;re+=x*Math.cos(phase);im+=x*Math.sin(phase)}return 2*Math.hypot(re,im)/n};
      const first=amplitude(330),cut=amplitude(660),last=amplitude(990);
      assert(first>.005&&last>.005,'Retained audio is present');
      assert(cut<Math.min(first,last)*.18,'Removed section audio leaked: '+JSON.stringify({first,cut,last}));
    }
    console.log('Decoded '+name+' cut:',duration.toFixed(2)+'s',count,'retained color frames');
    return duration;
  };
  const middle=await decode('middle',1.35,3.15,[0,2],1);
  await page.locator('#rtrnOpenEdited').click();
  await page.waitForFunction(expected=>{const v=document.getElementById('rtrnReviewPlayer');return Number.isFinite(v.duration)&&Math.abs(v.duration-expected)<.55},middle);
  assert.notEqual(await player.getAttribute('src'),originalURL,'Open edited copy lets the user continue editing the downloaded result');
  await selectSource();originalURL=await player.getAttribute('src');
  await decode('beginning',0,1.65,[1,2],0);
  await decode('end',2.85,originalDuration,[0,1],2);
  await range(1.35,3.15);
  await page.locator('#rtrnExportEdited').click();
  await page.locator('#rtrnCancelEdit').click();
  await page.waitForFunction(()=>document.getElementById('rtrnShowLibStatus').textContent.includes('Export stopped'));
  assert(await page.locator('#rtrnExportEdited').isEnabled(),'Cancel restores the editor');
  assert.deepEqual(errors,[]);
  await context.close();
  console.log('Video editor cut preview, original toggle, middle/start/end picture and audio exports, reopen, cancellation and original preservation passed.');
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));await rm(dir,{recursive:true,force:true})}
