// Local microphone-only character effects. No media uploads or external services.
// Two overlapping, interpolated delay grains change pitch without changing the
// recording duration. A dry bypass preserves the normal microphone sound.
const VOICES = {
  normal:   {pitch:1, wet:0, ring:0, tremolo:0, wobble:0, hz:40},
  deep:     {pitch:0.75, wet:1, ring:0, tremolo:0, wobble:0, hz:40},
  giant:    {pitch:0.61, wet:1, ring:0, tremolo:0, wobble:0, hz:40},
  chipmunk: {pitch:1.58, wet:1, ring:0, tremolo:0, wobble:0, hz:40},
  cartoon:  {pitch:1.27, wet:1, ring:0, tremolo:0, wobble:0, hz:40},
  robot:    {pitch:1, wet:0, ring:0.74, tremolo:0, wobble:0, hz:47},
  alien:    {pitch:1.22, wet:1, ring:0.45, tremolo:0.16, wobble:0.05, hz:73},
  wobbly:   {pitch:0.89, wet:1, ring:0, tremolo:0.20, wobble:0.035, hz:40}
};
class RTRNCharacterVoice extends AudioWorkletProcessor {
  constructor() {
    super();
    this.window = Math.max(64, Math.round(sampleRate*0.048));
    this.minimum = Math.max(2, Math.round(sampleRate*0.004));
    this.buffer = new Float32Array(this.window+this.minimum+4);
    this.write = 0;
    this.phase = 0.25;
    this.ringPhase = 0;
    this.slowPhase = 0;
    this.current = {...VOICES.normal};
    this.target = VOICES.normal;
    this.smooth = 1-Math.exp(-1/(sampleRate*0.018));
    this.port.onmessage = ({data}) => {
      if (data?.type==='voice' && Object.prototype.hasOwnProperty.call(VOICES,data.preset)) this.target=VOICES[data.preset];
    };
  }
  tap(phase) {
    const length=this.buffer.length;
    const position=(this.write-this.minimum-phase*this.window+length)%length;
    const index=Math.floor(position), fraction=position-index;
    return this.buffer[index]+(this.buffer[(index+1)%length]-this.buffer[index])*fraction;
  }
  process(inputs, outputs) {
    const input=inputs[0]?.[0], output=outputs[0]?.[0];
    if (!output) return true;
    const c=this.current, t=this.target, smooth=this.smooth;
    for (let i=0;i<output.length;i++) {
      const dry=input?.[i]||0;
      this.buffer[this.write]=dry;
      c.pitch+=(t.pitch-c.pitch)*smooth;
      c.wet+=(t.wet-c.wet)*smooth;
      c.ring+=(t.ring-c.ring)*smooth;
      c.tremolo+=(t.tremolo-c.tremolo)*smooth;
      c.wobble+=(t.wobble-c.wobble)*smooth;
      c.hz+=(t.hz-c.hz)*smooth;
      const slow=Math.sin(this.slowPhase*2*Math.PI);
      const ratio=c.pitch+c.wobble*slow;
      const p=this.phase, q=(p+0.5)%1;
      const weight=0.5-0.5*Math.cos(p*2*Math.PI);
      const pitched=this.tap(p)*weight+this.tap(q)*(1-weight);
      let value=dry+(pitched-dry)*c.wet;
      value*=1-c.ring+c.ring*Math.cos(this.ringPhase*2*Math.PI);
      value*=1-c.tremolo*(0.5+0.5*slow);
      output[i]=value;
      this.phase=(p+(1-ratio)/this.window+1)%1;
      this.ringPhase=(this.ringPhase+c.hz/sampleRate)%1;
      this.slowPhase=(this.slowPhase+5.1/sampleRate)%1;
      this.write=(this.write+1)%this.buffer.length;
    }
    // This node is explicitly mono. Silence any unexpected extra channels.
    for(let channel=1;channel<outputs[0].length;channel++) outputs[0][channel].fill(0);
    return true;
  }
}
registerProcessor('rtrn-character-voice', RTRNCharacterVoice);
