export const SYMBOL = .073, ACTIVE = .054;
export const T = Object.freeze({INVITE:1, JOIN:2, START:3, MOVE:4, ACK:5, READY:6});
const PREAMBLE=[16,17,16,17,16,17], N=11;
const FREQ=[...Array.from({length:16},(_,i)=>1050+i*100),2760,2970];
export function crc(bytes) {
  let n=65535;
  for(const x of bytes){
    n^=x<<8;
    for(let i=0;i<8;i++) n=((n<<1)^((n&32768)?0x1021:0))&65535;
  }
  return n;
}
export function encode({type,h,g,seq=0,cell=0}){
  if(!Object.values(T).includes(type)||!Number.isInteger(h)||h<1||h>0xffffff||
     !Number.isInteger(g)||g<0||g>0xffffff||!Number.isInteger(seq)||seq<0||seq>225||
     !Number.isInteger(cell)||cell<0||cell>255)throw new Error('Zprávu nelze odeslat.');
  const d=[0xb0|type,h>>16,h>>8&255,h&255,g>>16,g>>8&255,g&255,seq,cell];
  const c=crc(d);return [...PREAMBLE,...[...d,c>>8,c&255].flatMap(x=>[x>>4,x&15])];
}
function decode(b){
  if(b.length!==N||(b[0]&0xf0)!==0xb0||!Object.values(T).includes(b[0]&15)||
     crc(b.slice(0,9))!==(b[9]<<8|b[10]))return null;
  let h=b[1]<<16|b[2]<<8|b[3],g=b[4]<<16|b[5]<<8|b[6],seq=b[7],cell=b[8];
  if(!h||seq>225)return null;
  return {type:b[0]&15,h,g,seq,cell};
}
export function tones(symbol){return [FREQ[symbol]];}
export function waveform(packet,sr){
  const symbols=encode(packet), envelope=.008;
  const samples=new Float32Array(Math.round(symbols.length*SYMBOL*sr));
  for(let i=0;i<symbols.length;i++){
    const a=Math.round(i*SYMBOL*sr), n=Math.round(ACTIVE*sr);
    const t=2*Math.PI*FREQ[symbols[i]]/sr;
    for(let j=0;j<n;j++){
      const ramp=Math.min(1,j/(envelope*sr),(n-1-j)/(envelope*sr));
      samples[a+j]=.23*Math.sin(t*j)*(.5-.5*Math.cos(Math.PI*ramp));
    }
  }
  return samples;
}
export class Detector{
  constructor(sr,onPacket,onMonitor=()=>{}) {
    this.sr=sr;this.onPacket=onPacket;this.onMonitor=onMonitor;
    this.n=Math.round(sr*.022);this.hop=Math.round(sr*.006);
    this.ring=new Float32Array(this.n);this.buf=new Float32Array(this.n);
    this.coef=FREQ.map(f=>2*Math.cos(2*Math.PI*f/sr));
    this.at=0;this.samples=0;this.next=this.n;this.level=0;this.lastReport=0;
    this.votes=new Uint8Array(16);this.clearPacket();
  }
  clearPacket(){
    this.symbol=-1;this.candidate=-1;this.same=0;this.pre=[];
    this.frame=null;this.lastMark=-1e9;this.votes.fill(0);
  }
  push(block) {
    for(let i=0;i<block.length;i++){
      this.ring[this.at]=block[i];if(++this.at===this.n)this.at=0;
      if(++this.samples<this.next)continue;
      this.next+=this.hop;
      const t=this.samples/this.sr,v=this.measure();
      if(this.frame){this.capture(v,t);}
      else{
        if(v===this.candidate)this.same++;else{this.candidate=v;this.same=1;}
        if(this.same===2&&v!==this.symbol){this.symbol=v;if(v>=16)this.sync(v,t);}
      }
      if(t-this.lastReport>.12){
        this.lastReport=t;
        this.onMonitor({kind:'level',db:Math.round(20*Math.log10(Math.max(1e-8,this.level))),tone:v>=0,synced:Boolean(this.frame)});
      }
    }
  }
  measure(){
    const n=this.n;let power=0,average=0;
    for(let j=0,k=this.at;j<n;j++,k=k+1===n?0:k+1){const x=this.ring[k];this.buf[j]=x;power+=x*x;average+=x;}
    power=Math.max(0,power-average*average/n);
    this.level=Math.sqrt(power/n);
    if(power/n<2.5e-9)return -1;
    const gain=2/(n*power);let best=0,second=0,index=-1;
    for(let f=0;f<this.coef.length;f++){
      const c=this.coef[f];let a=0,b=0;
      for(let j=0;j<n;j++){const v=this.buf[j]+c*a-b;b=a;a=v;}
      const p=gain*(a*a+b*b-c*a*b);
      if(p>best){second=best;best=p;index=f;}else if(p>second)second=p;
    }
    const marker=index>=16;
    return best>(marker?.19:.14)&&best>(marker?2.0:1.55)*second?index:-1;
  }
  sync(symbol,t){
    const gap=t-this.lastMark;this.lastMark=t;
    if(gap<.038||gap>.107)this.pre=[];
    if(symbol===PREAMBLE[this.pre.length])this.pre.push(t);
    else this.pre=symbol===PREAMBLE[0]?[t]:[];
    if(this.pre.length!==PREAMBLE.length)return;
    const estimate=(t-this.pre[0])/(this.pre.length-1);
    // Refresh from preamble, but do not chase scheduling jitter or room reflections.
    const period=Math.min(SYMBOL*1.0025,Math.max(SYMBOL*.9975,estimate));
    this.frame={period,center:t+period+.017,nibbles:[]};
    this.pre=[];this.votes.fill(0);
    this.onMonitor({kind:'sync'});
  }
  capture(v,t){
    const frame=this.frame;
    if(t<frame.center-.014)return;
    if(t<=frame.center+.014){if(v>=0&&v<16)this.votes[v]++;return;}
    let best=-1,n=0,runner=0;
    for(let i=0;i<16;i++){
      if(this.votes[i]>n){runner=n;best=i;n=this.votes[i];}
      else if(this.votes[i]>runner)runner=this.votes[i];
    }
    if(n<2||n<=runner){
      this.clearPacket();this.onMonitor({kind:'rejected'});return;
    }
    frame.nibbles.push(best);this.votes.fill(0);
    if(frame.nibbles.length===N*2){
      const p=decode(Array.from({length:N},(_,i)=>frame.nibbles[2*i]<<4|frame.nibbles[2*i+1]));
      this.clearPacket();
      if(p)this.onPacket(p);else this.onMonitor({kind:'rejected'});
    }else frame.center+=frame.period;
  }
}
