import {gzipSync,gunzipSync} from './vendor/fflate.mjs';
import {compact,expand,SHORT_PREFIX} from './compact-v4.mjs';
import {T} from './modem-zvuk2.mjs';
const HEADER='PZ3:', LIMIT=2100, credentials=/^[0-9A-Za-z+/\-_.]{4,256}$/;
function localHost(address){
  if(/^[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*\.local\.?$/i.test(address))return true;
  if(/^(?:10\.|192\.168\.|169\.254\.|172\.(?:1[6-9]|2[0-9]|3[01])\.)\d{1,3}(?:\.\d{1,3}){0,2}$/.test(address)){
    const parts=address.split('.');
    return parts.length===4&&parts.every(x=>Number(x)<=255);
  }
  return /^(?:fc[0-9a-f]{2}:|fd[0-9a-f]{2}:|fe[89ab][0-9a-f]:)[0-9a-f:]+$/i.test(address);
}
function localCandidate(text){
  if(!text.startsWith('a=candidate:'))return false;
  const f=text.split(/\s+/);
  return f.length>=8&&['udp','tcp'].includes(f[2].toLowerCase())&&localHost(f[4])&&
    /^\d+$/.test(f[5])&&Number(f[5])>0&&Number(f[5])<=65535&&f[6]==='typ'&&f[7]==='host';
}
function localSdp(sdp,extra=[]){
  if(typeof sdp!=='string'||sdp.length>9000||!sdp.startsWith('v=0'))throw new Error('Tohle není kód pro piškvorky.');
  const lines=sdp.trim().split(/\r?\n/), media=lines.filter(x=>x.startsWith('m='));
  if(media.length!==1||!media[0].startsWith('m=application '))throw new Error('Kód nepatří místní hře.');
  const safe=lines.filter(x=>!x.startsWith('a=candidate:')&&x!=='a=end-of-candidates');
  const cand=[...new Set([...lines,...extra].filter(localCandidate))].slice(0,12);
  if(!cand.length)throw new Error('Prohlížeč nenašel místní připojení. Ověř Wi-Fi a případné povolení místní sítě.');
  if(!safe.some(x=>x.startsWith('a=fingerprint:'))||!safe.some(x=>x.startsWith('a=ice-ufrag:')&&credentials.test(x.slice(12)))||
     !safe.some(x=>x.startsWith('a=ice-pwd:')&&credentials.test(x.slice(10))))throw new Error('Neplatné připojovací údaje.');
  return [...safe,...cand,'a=end-of-candidates',''].join('\r\n');
}
function b64(binary){
  let a='';for(let i=0;i<binary.length;i++)a+=String.fromCharCode(binary[i]);
  return btoa(a).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
}
function unpack(s){
  if(typeof s==='string'&&s.startsWith(SHORT_PREFIX)){
    const o=expand(s);
    // Reject the whole code rather than silently accepting a spurious or remote route.
    const n=o.s.split('\n').filter(x=>x.startsWith('a=candidate:')).length;
    o.s=localSdp(o.s);
    if(o.s.split('\n').filter(x=>x.startsWith('a=candidate:')).length!==n)throw new Error('Zkrácený kód obsahuje neplatnou adresu.');
    return o;
  }
  if(typeof s!=='string'||s.length>LIMIT||!s.startsWith(HEADER)||!/^[A-Za-z0-9_-]+$/.test(s.slice(4)))throw new Error('Tento kód není pozvánka nebo odpověď z piškvorek.');
  const raw=atob(s.slice(4).replace(/-/g,'+').replace(/_/g,'/'));
  const bytes=Uint8Array.from(raw,x=>x.charCodeAt(0));
  // gzip stores the declared expanded length at the end. Bound decompression too.
  if(bytes.length<18||new DataView(bytes.buffer).getUint32(bytes.length-4,true)>12000)throw new Error('Kód je příliš dlouhý.');
  const buffer=gunzipSync(bytes,{out:new Uint8Array(12000)});
  if(buffer.length>12000)throw new Error('Kód je příliš dlouhý.');
  let o;
  try{o=JSON.parse(new TextDecoder().decode(buffer).replace(/\0+$/,''));}catch{throw new Error('Kód se nepodařilo přečíst.');}
  const nonce=x=>Number.isInteger(x)&&x>0&&x<=0xffffff;
  if(!o||o.v!==1||!['offer','answer'].includes(o.t)||!/^\d{5}$/.test(o.c)||!nonce(o.h)||
    (o.t==='answer'?!nonce(o.g):o.g!==0))throw new Error('Tenhle kód patří jiné nebo starší hře.');
  o.s=localSdp(o.s);return o;
}
function pack(o){
  const payload=HEADER+b64(gzipSync(new TextEncoder().encode(JSON.stringify(o)),{level:6,mtime:0}));
  if(payload.length>LIMIT)throw new Error('Pozvánka je příliš velká. Zkus spojení znovu jen na jedné Wi-Fi síti.');
  return payload;
}
function waitIce(pc,ms=2600){
  if(pc.iceGatheringState==='complete')return Promise.resolve();
  return new Promise(resolve=>{
    let timer;
    function done(){clearTimeout(timer);pc.removeEventListener('icegatheringstatechange',check);resolve();}
    function check(){if(pc.iceGatheringState==='complete')done();}
    timer=setTimeout(done,ms);pc.addEventListener('icegatheringstatechange',check);
  });
}
export class Lan {
  constructor({state,packet}={}){
    const PC=globalThis.RTCPeerConnection||globalThis.webkitRTCPeerConnection;
    if(!PC)throw new Error('Tento prohlížeč místní spojení nepodporuje.');
    this.pc=new PC({iceServers:[],iceTransportPolicy:'all',iceCandidatePoolSize:0});
    this.ice=[];this.died=false;this.state=state;this.packet=packet;
    this.pc.addEventListener('icecandidate',e=>{if(e.candidate?.candidate)this.ice.push('a='+e.candidate.candidate);});
    this.pc.addEventListener('connectionstatechange',()=>{
      if(!this.died&&this.pc.connectionState==='failed')this.state?.('failed');
    });
    this.pc.addEventListener('datachannel',e=>{if(e.channel.label==='piskvorky-lan-v3')this.wire(e.channel);else e.channel.close();});
  }
  wire(ch){
    this.dc=ch;ch.binaryType='arraybuffer';
    ch.addEventListener('open',()=>{clearTimeout(this.failTimer);if(!this.died)this.state?.('ready');});
    ch.addEventListener('close',()=>{if(!this.died)this.state?.('closed');});
    ch.addEventListener('message',e=>{
      if(this.died||typeof e.data!=='string'||e.data.length>500)return;
      let p;try{p=JSON.parse(e.data);}catch{return;}
      if(p?.h!==this.h||p?.g!==this.g||![T.START,T.MOVE,T.ACK].includes(p.type)||
        !Number.isInteger(p.seq)||p.seq<0||p.seq>225||!Number.isInteger(p.cell)||p.cell<0||p.cell>255)return;
      this.packet?.(p);
    });
  }
  describe(t){
    const entry={v:1,t,c:this.code,h:this.h,g:this.g,s:localSdp(this.pc.localDescription?.sdp,this.ice)};
    let qr='';
    try{qr=compact(entry);}catch{} // No dense QR when a browser sends an unusual format.
    return {qr,text:pack(entry)};
  }
  async host(code,h){
    this.code=code;this.h=h;this.g=0;this.role='host';
    this.wire(this.pc.createDataChannel('piskvorky-lan-v3',{ordered:true}));
    await this.pc.setLocalDescription(await this.pc.createOffer());
    await waitIce(this.pc);
    return this.describe('offer');
  }
  async guest(text,g){
    const o=unpack(text);
    if(o.t!=='offer')throw new Error('Nejdřív naskenuj pozvánku z telefonu, který hru založil.');
    this.role='guest';this.code=o.c;this.h=o.h;this.g=g;
    await this.pc.setRemoteDescription({type:'offer',sdp:o.s});
    await this.pc.setLocalDescription(await this.pc.createAnswer());
    await waitIce(this.pc);
    return this.describe('answer');
  }
  async finish(text){
    const o=unpack(text);
    if(o.t!=='answer'||o.c!==this.code||o.h!==this.h)throw new Error('Odpověď je pro jinou pozvánku. Naskenuj QR právě z této hry.');
    this.g=o.g;
    await this.pc.setRemoteDescription({type:'answer',sdp:o.s});
    this.waitConnected();
  }
  waitConnected(){
    clearTimeout(this.failTimer);
    this.failTimer=setTimeout(()=>{if(!this.died&&this.dc?.readyState!=='open')this.state?.('slow');},8000);
  }
  send(packet){
    if(this.died||this.dc?.readyState!=='open')return false;
    this.dc.send(JSON.stringify(packet));return true;
  }
  stop(){
    this.died=true;clearTimeout(this.failTimer);this.dc?.close();this.pc.close();
  }
}
export {pack,unpack,localHost,localSdp};
