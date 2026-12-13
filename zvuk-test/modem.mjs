export const SYMBOL = .084, ACTIVE = .051;
export const T = Object.freeze({INVITE:1, JOIN:2, START:3, MOVE:4, ACK:5, READY:6});
const PREAMBLE=[256,257,256,257], N=11;
const low=Array.from({length:16},(_,i)=>1875+i*100);
const high=Array.from({length:16},(_,i)=>3625+i*100);
const mark=[5375,5575];
const FREQ=[...low,...high,...mark];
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
  const d=[0xa0|type,h>>16,h>>8&255,h&255,g>>16,g>>8&255,g&255,seq,cell];
  const c=crc(d); return [...PREAMBLE,...d,c>>8,c&255];
}
function decode(b){
  if(b.length!==N||(b[0]&0xf0)!==0xa0||!Object.values(T).includes(b[0]&15)||
     crc(b.slice(0,9))!==(b[9]<<8|b[10]))return null;
  let h=b[1]<<16|b[2]<<8|b[3],g=b[4]<<16|b[5]<<8|b[6],seq=b[7],cell=b[8];
  if(!h||seq>225)return null;
  return {type:b[0]&15,h,g,seq,cell};
}
export function tones(symbol){
  return symbol>=256?[mark[symbol-256]]:[low[symbol>>4],high[symbol&15]];
}
export function waveform(packet,sr){
  const samples=new Float32Array(Math.round((PREAMBLE.length+N)*SYMBOL*sr));
  const symbols=encode(packet), envelope=.006;
  for(let i=0;i<symbols.length;i++){
    const a=Math.round(i*SYMBOL*sr), n=Math.round(ACTIVE*sr);
    const fs=tones(symbols[i]), ts=fs.map(f=>2*Math.PI*f/sr);
    const amp=fs.length===1?.21:.12;
    for(let j=0;j<n;j++){
      const ramp=Math.min(1,j/(envelope*sr),(n-1-j)/(envelope*sr));
      let y=0; for(const t of ts)y+=Math.sin(t*j);
      samples[a+j]=amp*y*(.5-.5*Math.cos(Math.PI*ramp));
    }
  }
  return samples;
}
export class Detector{
  constructor(sr,onPacket) {
    this.sr=sr; this.onPacket=onPacket; this.n=Math.round(sr*.018);
    this.hop=Math.round(sr*.006);this.ring=new Float32Array(this.n);this.buf=new Float32Array(this.n);
    this.at=0;this.samples=0;this.next=this.n;this.symbol=-1;this.candidate=-1;this.same=0;
    this.pre=0;this.data=null;this.last=-1e9;this.coef=FREQ.map(f=>2*Math.cos(2*Math.PI*f/sr));
  }
  clearPacket(){
    this.symbol=-1;this.candidate=-1;this.same=0;this.pre=0;this.data=null;this.last=-1e9;
  }
  push(block) {
    for(let i=0;i<block.length;i++){
      this.ring[this.at]=block[i]; if(++this.at===this.n)this.at=0;
      if(++this.samples<this.next)continue;
      this.next+=this.hop;
      let v=this.measure();
      if(v===this.candidate)this.same++;else{this.candidate=v;this.same=1;}
      if(this.same===2&&v!==this.symbol){
        this.symbol=v;
        if(v!==-1)this.feed(v,this.samples/this.sr);
      }
    }
  }
  measure(){
    const n=this.n;let power=0, average=0;
    for(let j=0,k=this.at;j<n;j++,k=k+1===n?0:k+1){const x=this.ring[k]; this.buf[j]=x;power+=x*x;average+=x;}
    power-=average*average/n;
    if(power/n<2.0e-8)return -1;
    const gain=2/(n*power), p=[];
    for(const c of this.coef){
      let a=0,b=0;
      for(let j=0;j<n;j++){const v=this.buf[j]+c*a-b;b=a;a=v;}
      p.push(gain*(a*a+b*b-c*a*b));
    }
    const peak=(first,last)=>{
      let best=-1,b=0,s=0;
      for(let i=first;i<last;i++)if(p[i]>b){s=b;b=p[i];best=i;}else if(p[i]>s)s=p[i];
      return [best,b,s];
    };
    let [a,ap,as]=peak(0,16),[b,bp,bs]=peak(16,32);
    let [m,mp,ms]=peak(32,34);
    if(mp>.55&&mp>3.1*Math.max(ap,bp,ms))return 256+m-32;
    if(ap>.10&&bp>.10&&ap+bp>.37&&ap>2.0*as&&bp>2.0*bs&&mp<.25)return a*16+b-16;
    return -1;
  }
  feed(symbol,t){
    const gap=t-this.last;
    if(gap>.160||gap<.035){this.pre=0;this.data=null;}
    this.last=t;
    if(symbol>=256){
      this.data=null;
      this.pre=symbol===PREAMBLE[this.pre]?this.pre+1:symbol===PREAMBLE[0]?1:0;
      if(this.pre===PREAMBLE.length){this.data=[];this.pre=0;}
      return;
    }
    if(!this.data){this.pre=0;return;}
    this.data.push(symbol);
    if(this.data.length===N){
      const packet=decode(this.data);this.data=null;
      if(packet)this.onPacket(packet);
    }
  }
}
