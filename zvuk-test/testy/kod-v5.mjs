import {strict as assert} from 'node:assert';
import {EventEmitter} from 'node:events';
import {CodePair} from '../code-v5.mjs';
import {Game} from '../game-v3.mjs';
import {T} from '../modem-zvuk2.mjs';
const delay=()=>new Promise(r=>setImmediate(r));
async function until(test){for(let n=0;n<40&&!test();n++)await new Promise(r=>setTimeout(r,5));assert.ok(test());}
const hostRegistry=new Map();
class Connection extends EventEmitter{
  constructor(){super();this.open=false;}
  close(){
    if(!this.open)return;
    this.open=false;this.other.open=false;
    queueMicrotask(()=>{this.emit('close');this.other.emit('close');});
  }
  send(data){
    assert.ok(this.open);queueMicrotask(()=>{if(this.other.open)this.other.emit('data',JSON.parse(JSON.stringify(data)));});
  }
}
class Peer extends EventEmitter{
  constructor(id,options){
    super();this.id=id;this.options=options;
    const duplicate=hostRegistry.has(id);
    if(!duplicate)hostRegistry.set(id,this);
    queueMicrotask(()=>duplicate?this.emit('error',{type:'unavailable-id'}):this.emit('open'));
  }
  connect(id,opts){
    assert.equal(opts.reliable,true);assert.equal(opts.serialization,'json');
    const remote=hostRegistry.get(id),conn=Object.assign(new Connection(),opts),other=Object.assign(new Connection(),opts);
    conn.other=other;other.other=conn;
    if(!remote){queueMicrotask(()=>this.emit('error',{type:'peer-unavailable'}));return conn;}
    queueMicrotask(()=>{remote.emit('connection',other);conn.open=other.open=true;other.emit('open');conn.emit('open');});
    return conn;
  }
  disconnect(){
    this.disconnected=true;
    if(hostRegistry.get(this.id)===this)hostRegistry.delete(this.id);
    this.emit('disconnected');
  }
  destroy(){this.disconnect();}
}
const seenHost=[],seenGuest=[];
let a,b,g1,g2;
const callbacks=(read,record,g)=>({
  state(s,why){
    record.push(s+(why?':'+why:''));
    if(s==='ready'){const c=read();g().connectedLan(c.role,c.code,c);}
    if(s==='closed')g().lostLan();
  },
  packet:p=>g().receive(p),
  PeerClass:Peer
});
g1=new Game({send:p=>a.send(p)});g2=new Game({send:p=>b.send(p)});
a=new CodePair(callbacks(()=>a,seenHost,()=>g1));
b=new CodePair(callbacks(()=>b,seenGuest,()=>g2));
a.start('host','05223');await delay();
const collision=[];const x=new CodePair({PeerClass:Peer,state:(s,e)=>collision.push([s,e])});
x.start('host','05223');await delay();
assert.deepEqual(collision,[['code-error','taken']]);
const absent=[];const y=new CodePair({PeerClass:Peer,state:(s,e)=>absent.push([s,e])});
y.start('guest','05224');await delay();
assert.deepEqual(absent,[['joining-code',undefined],['code-error','missing']]);
b.start('guest','05223');await delay();
assert.deepEqual(seenHost,['waiting-code','ready']);assert.deepEqual(seenGuest,['joining-code','ready']);
assert.equal(g1.phase,'ready');assert.equal(g2.phase,'ready');
assert.ok(a.peer.disconnected&&b.peer.disconnected);
assert.equal(hostRegistry.size,0);
assert.deepEqual(a.peer.options.config.iceServers,[]);
assert.deepEqual(b.peer.options.config.iceServers,[]);
g1.start();await until(()=>g1.phase==='playing'&&g2.phase==='playing'&&!g2.answering);
assert.equal(g1.phase,'playing');assert.equal(g2.phase,'playing');
g1.play(110);await until(()=>g1.moves.length===1&&g2.moves.length===1&&!g2.answering);
g2.play(111);await until(()=>g1.moves.length===2&&g2.moves.length===2&&!g1.answering);
assert.deepEqual(g1.moves,[110,111]);assert.deepEqual(g2.moves,[110,111]);
// Bad nonce must not advance the remote board.
b.conn.send({type:T.MOVE,seq:3,h:0,g:123,cell:112});
await delay();assert.deepEqual(g1.moves,[110,111]);
b.stop();await delay();assert.ok(g1.netLost);a.stop();
const clock={setTimeout(fn,ms){assert.equal(ms,7500);this.fn=fn;return 0;},clearTimeout(){this.fn=null;}};
class Silent extends EventEmitter{destroy(){}}
const timeout=[];new CodePair({PeerClass:Silent,clock,state:(s,e)=>timeout.push([s,e])}).start('guest','05223');
clock.fn();assert.deepEqual(timeout,[['code-error','broker']]);
console.log('Pětimístný kód s úvodní nulou, kolize, nenalezený kód, výpadek služby, uzavření signálního serveru a dva místní tahy: OK.');
