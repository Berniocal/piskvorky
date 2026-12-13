import assert from 'node:assert/strict';
import {waveform,Detector,T,encode} from '../modem-zvuk2.mjs';
import {Game,winningLine,SIDE,LIMIT} from '../game-zvuk2.mjs';
function makeRandom(seed=234569812){return()=>{seed=(Math.imul(seed,1664525)+1013904223)|0;return ((seed>>>0)/4294967296)*2-1;}}
const comparison=[];
let seed=17;
for(const sr of [44100,48000]){
 for(const tone of [60,130,220,319,405]){
   const packet={type:T.MOVE,h:0x5845cd,g:0x8841dd,seq:85,cell:tone%225};
   let rand=makeRandom(seed++),rendered=waveform(packet,sr);
   for(const environment of [0,1,2,3]){
     const res=[],d=new Detector(sr,p=>res.push(p));
     const y=new Float32Array(rendered.length+Math.floor(sr*.42)),offset=Math.floor(sr*.13);
     const echo=Math.floor(sr*.009),echo2=Math.floor(sr*.019);
     for(let i=0;i<y.length;i++){
       const t=i/sr, j=i-offset;
       const instrumental=(.5*Math.sin(2*Math.PI*180*t)+.18*Math.sin(2*Math.PI*900*t)+.05*Math.sin(2*Math.PI*1750*t))*.69;
       const amplitude=[1,.25,.18,.13][environment],noise=[0,.006,.010,.008][environment];
       let direct=rendered[j]||0;
       if(environment===2)direct+=.24*(rendered[j-echo]||0)+.10*(rendered[j-echo2]||0);
       if(environment===3)direct+=.30*(rendered[j-echo]||0);
       y[i]=amplitude*direct+noise*(rand()+instrumental);
     }
     for(let i=0;i<y.length;i+=128)d.push(y.subarray(i,i+128));
     comparison.push({sr,environment,result:res.length===1&&JSON.stringify(res[0])===JSON.stringify(packet)});
   }
 }
}
assert.deepEqual(comparison.filter(x=>!x.result),[]);
for(const sr of [44100,48000]){
  let decoded=[],d=new Detector(sr,p=>decoded.push(p)),rnd=makeRandom();
  for(let ix=0;ix<43200;ix+=128){
    let x=Float32Array.from({length:128},(_,j)=>.02*rnd()+.08*Math.sin(2*Math.PI*1975*(ix+j)/sr));
    d.push(x);
  }
  assert.equal(decoded.length,0);
  const p={type:T.MOVE,h:123,g:456,seq:1,cell:219}, signal=waveform(p,sr);
  const corrupted=signal.slice();
  corrupted.fill(0,Math.floor(sr*.755),Math.ceil(sr*.84));
  d.push(corrupted);d.push(new Float32Array(sr/4|0));
  assert.equal(decoded.length,0);
  d.push(signal);d.push(new Float32Array(sr/4|0));
  assert.deepEqual(decoded,[p]);
}
assert.throws(()=>encode({type:15,h:0,g:100}));
const voiceChecks=[];
const packetV2={type:T.INVITE,h:0x934ae9,g:18242,seq:0,cell:0};
for(const rate of [8000,16000,22050,44100,48000]){
 for(const clockSkew of [-.001,0,.001]){
  const sourceRate=48000,wave=waveform(packetV2,sourceRate);
  const channel=new Float32Array(Math.round(rate*.071)+Math.ceil((wave.length/sourceRate+.22)*rate));
  const packetList=[],monitor=[],random=makeRandom(831124+rate);
  const decoder=new Detector(rate,p=>packetList.push(p),m=>monitor.push(m));
  let a=0,b=0;const lc=1-Math.exp(-2*Math.PI*1800/rate);
  const head=Math.round(rate*.071);
  const sample=(i,j=0)=>{
    const x=(i-head-j*rate)*sourceRate*(1+clockSkew)/rate;const k=Math.floor(x);
    return ((wave[k]||0)*(1-(x-k))+(wave[k+1]||0)*(x-k));
  };
  for(let i=0;i<channel.length;i++){
    const t=i/rate,human=.03*(.6*Math.sin(2*Math.PI*180*t)+.18*Math.sin(2*Math.PI*370*t));
    const input=sample(i)+.29*sample(i,.009)+.12*sample(i,.026)+.08*sample(i,.057)+.022*random()+human;
    a+=lc*(input-a);b+=lc*(a-b);
    channel[i]=.33*Math.tanh(b*3);
  }
  for(let i=0;i<channel.length;i+=128)decoder.push(channel.subarray(i,i+128));
  assert.deepEqual(packetList,[packetV2],`Voice-filtered channel ${rate} Hz, drift ${clockSkew}`);
  assert(monitor.some(m=>m.kind==='sync')&&monitor.some(m=>m.kind==='level'&&m.tone));
  voiceChecks.push([rate,clockSkew]);
 }
}

class Clock{
  now=0;last=0;timers=new Map();
  setTimeout=(fn,ms)=>{this.timers.set(++this.last,{at:this.now+ms,fn});return this.last;};
  clearTimeout=id=>this.timers.delete(id);
  async advance(ms){
    const end=this.now+ms;
    for(;;){
      await Promise.resolve();
      const p=[...this.timers].sort((a,b)=>a[1].at-b[1].at)[0];
      if(!p||p[1].at>end)break;
      this.now=p[1].at;this.timers.delete(p[0]);p[1].fn();await Promise.resolve();await Promise.resolve();
    }
    this.now=end;await Promise.resolve();await Promise.resolve();
  }
}
const time=new Clock(), traffic=[];
let dropAck=0, dropMove=0;
function sendTo(other,p) {
  traffic.push(p);
  return new Promise(resolve=>time.setTimeout(()=>{
    if(p.type===T.ACK&&p.seq>=1&&dropAck>0)dropAck--;
    else if(p.type===T.MOVE&&dropMove>0)dropMove--;
    else other().receive({...p});
    resolve(true);
  },300));
}
const h=new Game({send:p=>sendTo(()=>g,p),clock:time,nonce:()=>111111});
const g=new Game({send:p=>sendTo(()=>h,p),clock:time,nonce:()=>222222});
g.joining('00571');h.hosting('55555');await time.advance(500);
assert.equal(g.phase,'listening');
h.hosting('00571');await time.advance(500);
assert.equal(g.phase,'offered');g.accept();await time.advance(1200);
assert.deepEqual([h.phase,g.phase],['ready','ready']);
h.start();await time.advance(1200);
assert.deepEqual([h.phase,g.phase],['playing','playing']);
assert(!g.play(6));
dropMove=1;dropAck=1;assert(h.play(0));
await time.advance(9000);
assert.deepEqual(h.moves,[0]);assert.deepEqual(g.moves,[0]);
assert.equal(traffic.filter(p=>p.type===T.MOVE&&p.seq===1).length,3);
dropMove=3;assert(g.play(18));
await time.advance(10000);
assert(g.pending.expired);assert.deepEqual(h.moves,[0]);
g.retry();await time.advance(1500);
assert.equal(g.pending,null);
assert.deepEqual(h.moves,[0,18]);assert.deepEqual(g.moves,[0,18]);
for(const [a,b] of [[1,19],[2,20],[3,21],[4,null]]){
 assert(h.play(a));await time.advance(1400);
 if(b!==null){assert(g.play(b));await time.advance(1400);}
}
assert.deepEqual(h.line,[0,1,2,3,4]);assert.deepEqual(g.line,[0,1,2,3,4]);assert(h.ended()&&g.ended());
assert.deepEqual(h.board,g.board);assert(!g.play(7));
h.reset();assert.equal(h.phase,'idle');assert(!h.pending);
assert.equal(h.board.filter(Boolean).length,0);
const b=Array(LIMIT).fill('');for(let i=0;i<5;i++)b[(i+2)*SIDE+12-i]='O';
assert.equal(winningLine(b,2*SIDE+12).length,5);
const edge=Array(LIMIT).fill('');for(let i=12;i<=16;i++)edge[i]='X';
assert.equal(winningLine(edge,15).length,0);
console.log(JSON.stringify({acousticPackets:comparison.length,conditions:['čistý','zeslabený se šumem','rušený s ozvěnou','tišší s ozvěnou'],sampleRates:[44100,48000],voiceFilteredAndResampled:voiceChecks.length,diagnosticsVerified:true,malformedAndNoiseIgnored:true,lossAndRetry:true,manualResend:true,boardWinAndEdges:true},null,2));
