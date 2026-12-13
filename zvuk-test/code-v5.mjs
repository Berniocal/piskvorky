import {T} from './modem-zvuk2.mjs';
import {randomNonce} from './game-v3.mjs';

const LABEL='bernio-piskvorky-5';
const prefix='bernio-piskvorky-v5-';
export const FIVE=/^\d{5}$/;
const nonce=n=>Number.isInteger(n)&&n>0&&n<=0xffffff;
const id=c=>prefix+c;
const validPacket=(p,h,g)=>p?.h===h&&p?.g===g&&[T.START,T.MOVE,T.ACK].includes(p.type)&&
  Number.isInteger(p.seq)&&p.seq>=0&&p.seq<=225&&Number.isInteger(p.cell)&&p.cell>=0&&p.cell<=255;

// PeerServer only passes connection metadata. The ordered WebRTC data channel
// carries all application data, and no STUN/TURN relay is configured.
export class CodePair {
  constructor({state,packet,PeerClass=globalThis.peerjs?.Peer??globalThis.Peer,clock=globalThis}={}){
    this.state=state;this.packet=packet;this.PeerClass=PeerClass;this.clock=clock;
    this.mode='code';this.dead=false;this.ready=false;
  }
  start(role,code){
    if(this.dead||this.peer||!['host','guest'].includes(role)||!FIVE.test(code))return;
    if(typeof this.PeerClass!=='function'){this.fail('broker');return;}
    this.role=role;this.code=code;this.h=role==='host'?randomNonce():0;this.g=role==='guest'?randomNonce():0;
    const c=crypto.getRandomValues(new Uint32Array(2));
    const ownId=role==='host'?id(code):`${prefix}guest-${c[0].toString(16)}-${c[1].toString(16)}`;
    const config={iceServers:[],iceTransportPolicy:'all',iceCandidatePoolSize:0};
    this.timer('broker',7500);
    try{
      this.peer=new this.PeerClass(ownId,{secure:true,config,debug:0});
      this.peer.on('error',e=>{
        if(this.dead||this.ready)return;
        if(e?.type==='unavailable-id'&&this.role==='host')this.fail('taken');
        else if(e?.type==='peer-unavailable')this.fail('missing');
        else if(e?.type==='webrtc')this.fail('direct');
        else this.fail('broker');
      });
      this.peer.on('disconnected',()=>{if(!this.dead&&!this.ready)this.fail('broker');});
      this.peer.on('connection',conn=>{
        if(this.dead||this.role!=='host'||this.conn||conn.label!==LABEL||conn.metadata?.v!==5){
          conn.close();return;
        }
        this.wire(conn);
      });
      this.peer.on('open',()=>{
        if(this.dead)return;
        if(role==='host'){
          this.state?.('waiting-code');
          if(!this.conn&&!this.ready)this.timer('expired',180000);
        }else{
          this.state?.('joining-code');
          this.timer('direct',10000);
          try{this.wire(this.peer.connect(id(code),{reliable:true,serialization:'json',label:LABEL,metadata:{v:5}}));}
          catch{this.fail('direct');}
        }
      });
    }catch{this.fail('broker');}
  }
  timer(reason,ms){
    this.clearTimer();
    this.later=this.clock.setTimeout(()=>{if(!this.dead&&!this.ready)this.fail(reason);},ms);
  }
  clearTimer(){if(this.later!==undefined){this.clock.clearTimeout(this.later);this.later=undefined;}}
  wire(conn){
    if(!conn)throw new Error('Přímé spojení nešlo vytvořit.');
    this.conn=conn;this.timer('direct',10000);
    conn.on('open',()=>{
      if(this.dead)return;
      if(this.role==='guest')this.safeSend({pair:5,g:this.g});
    });
    conn.on('data',p=>this.incoming(p));
    conn.on('close',()=>{if(this.dead)return;this.ready?this.state?.('closed'):this.fail('direct');});
    conn.on('error',()=>{if(this.dead)return;this.ready?this.state?.('closed'):this.fail('direct');});
  }
  incoming(p){
    if(this.dead||!p||typeof p!=='object')return;
    if(this.ready){
      if(validPacket(p,this.h,this.g))this.packet?.(p);
      return;
    }
    if(p.pair!==5)return;
    if(this.role==='host'){
      if(!this.g&&nonce(p.g)&&p.h===undefined&&p.ack===undefined){
        this.g=p.g;
        this.safeSend({pair:5,h:this.h,g:this.g});
      }else if(p.ack===true&&p.h===this.h&&p.g===this.g&&nonce(this.g))this.connected();
    }else if(nonce(p.h)&&p.g===this.g&&p.ack===undefined){
      this.h=p.h;
      if(this.safeSend({pair:5,h:this.h,g:this.g,ack:true}))this.connected();
    }
  }
  safeSend(p){
    if(this.dead||!this.conn?.open)return false;
    try{this.conn.send(p);return true;}catch{return false;}
  }
  connected(){
    if(this.ready||this.dead)return;
    this.ready=true;
    this.clearTimer();
    // Closing signaling releases the five-digit room ID, not the live channel.
    try{this.peer.disconnect();}catch{}
    this.state?.('ready');
  }
  send(packet){return this.ready&&this.safeSend(packet);}
  fail(reason){
    if(this.dead||this.ready)return;
    this.stop();
    this.state?.('code-error',reason);
  }
  stop(){
    this.dead=true;this.clearTimer();
    try{this.conn?.close();}catch{}
    try{this.peer?.destroy();}catch{}
  }
}
