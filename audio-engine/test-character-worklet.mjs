import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('./rtrn-character-worklet.js',import.meta.url),'utf8');
for(const rate of [44100,48000]){
  let Processor;
  vm.runInNewContext(source,{sampleRate:rate,AudioWorkletProcessor:class {constructor(){this.port={}}},
    registerProcessor:(name,ctor)=>{assert.equal(name,'rtrn-character-voice');Processor=ctor}});
  const node=new Processor();
  const render=(preset,seconds=0.8,freq=440)=>{
    node.port.onmessage({data:{type:'voice',preset}});
    const n=Math.ceil(seconds*rate/128)*128, input=new Float32Array(n),output=new Float32Array(n);
    for(let i=0;i<n;i++)input[i]=.3*Math.sin(i*2*Math.PI*freq/rate);
    for(let i=0;i<n;i+=128)assert(node.process([[input.subarray(i,i+128)]],[[output.subarray(i,i+128)]]));
    assert(output.every(Number.isFinite),preset+' is finite');
    return {input,output,steady:output.subarray(Math.floor(n/2))};
  };
  const rms=s=>Math.sqrt(s.reduce((sum,v)=>sum+v*v,0)/s.length);
  const dominant=s=>{
    let best=0,peak=-1;
    for(let hz=180;hz<=850;hz+=2){
      let re=0,im=0;
      for(let i=0;i<s.length;i+=8){
        const theta=2*Math.PI*hz*i/rate, value=s[i];
        re+=value*Math.cos(theta);im+=value*Math.sin(theta);
      }
      const power=re*re+im*im;if(power>peak){peak=power;best=hz}
    }
    return best;
  };
  const normal=render('normal');
  assert.deepEqual(normal.output,normal.input,'Normal voice is a clean bypass');
  for(const [preset,range] of [['deep',[260,380]],['giant',[210,340]],['chipmunk',[575,800]],['cartoon',[480,630]]]){
    const {steady}=render(preset),hz=dominant(steady);
    assert(hz>=range[0]&&hz<=range[1],preset+' pitch measured '+hz+' Hz');
    assert(rms(steady)>.04,preset+' must not be silent');
    console.log(rate,preset,hz+' Hz');
  }
  for(const preset of ['robot','alien','wobbly']){
    const {input,output,steady}=render(preset);
    assert(rms(steady)>.03,preset+' must not be silent');
    assert(rms(output.map((v,i)=>v-input[i]))>.05,preset+' must audibly transform the input');
  }
  const restore=render('normal');
  assert(rms(restore.steady.map((v,i)=>v-restore.input[i+Math.floor(restore.input.length/2)]))<.0001,'Switching back restores clean voice');
  for(let i=0;i<100;i++)node.process([[]],[[new Float32Array(128)]]);
  const silent=new Float32Array(128);
  node.process([[]],[[silent]]);
  assert(silent.every(v=>v===0),'Missing or muted input is silent');
}
console.log('Character voice worklet: pitch, effects, live switching, bypass and silence passed.');
