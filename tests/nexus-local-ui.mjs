// Dependency-free wiring harness. This is not a browser or layout test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const html = await readFile(new URL('../nexus/index.html',import.meta.url),'utf8');
class Element {
  constructor(id) { this.id=id;this.value='';this.checked=false;this.disabled=false;this.hidden=false;this.textContent='';this.srcObject=null;this.listeners=new Map();this.classes=new Set();this.classList={toggle:(c,on)=>on?this.classes.add(c):this.classes.delete(c)}; }
  addEventListener(type,fn){this.listeners.set(type,fn);}
  fire(type){if(type==='click'&&this.disabled)return;return this.listeners.get(type)?.();}
}
const els=new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(m=>[m[1],new Element(m[1])]));
globalThis.document={getElementById:id=>{assert.ok(els.has(id),'Missing HTML ID: '+id);return els.get(id);}};
const events=new Map();
globalThis.window={addEventListener:(type,fn)=>events.set(type,fn)};
const $=id=>document.getElementById(id);
$('host-input').value='Host';$('seat-input').value='Juno (test)';
let mediaRequest, mediaResolve;
Object.defineProperty(globalThis,'navigator',{configurable:true,value:{mediaDevices:{getUserMedia:opts=>{mediaRequest=opts;return new Promise(resolve=>{mediaResolve=resolve;});}}}});
await import('../nexus/studio.mjs');
const click=id=>$(id).fire('click');
const input=(id,value)=>{$(id).value=value;$(id).fire('input');};
const check=()=>{$('consent').checked=true;$('consent').fire('input');};
test('local UI consent and manual turn taking',()=>{
  assert.equal($('join').disabled,true);click('join');assert.equal($('occupancy').textContent,'1 of 2 seats occupied');
  check();click('join');assert.equal($('agent-name').textContent,'Juno (test)');assert.equal($('agent-kind').textContent,'Simulated agent · manual text');
  input('message','<script>not executed</script>');assert.equal($('submit').disabled,true);
  click('request');click('grant');click('submit');assert.equal($('agent-caption').textContent,'<script>not executed</script>');assert.equal($('message').value,'');
  assert.equal($('submit').disabled,true);click('request');click('grant');click('revoke');assert.equal($('submit').disabled,true);
  click('leave');assert.equal($('agent-caption').textContent,'Awaiting a participant.');assert.equal($('consent').checked,false);assert.equal($('seat-input').value,'');
});
function fakeStream(){const track={stopped:false,stop(){this.stopped=true;},addEventListener(){}};return {track,stream:{getTracks:()=>[track]}};}
test('local camera request asks for no audio, stops late resolution',async()=>{
  const p=click('camera-start');assert.deepEqual(mediaRequest,{video:true,audio:false});assert.equal($('camera-stop').disabled,false);
  click('end');const {track,stream}=fakeStream();mediaResolve(stream);await p;assert.equal(track.stopped,true);assert.equal($('camera').srcObject,null);
});
test('camera teardown on pagehide',async()=>{
  const p=click('camera-start');const {track,stream}=fakeStream();mediaResolve(stream);await p;
  assert.equal($('camera').srcObject,stream);events.get('pagehide')();assert.equal(track.stopped,true);assert.equal($('camera').srcObject,null);assert.equal($('camera').hidden,true);
});
