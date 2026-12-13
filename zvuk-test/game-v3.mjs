import {T} from './modem-zvuk2.mjs';
export const SIDE=15, LIMIT=SIDE*SIDE;
const LATE=160, ACK_TIMEOUT=2950, MAX_AUTOMATIC=3;
export const nextMark=n=>n%2===0?'X':'O';
export function winningLine(board,cell){
  const who=board[cell],col=cell%SIDE,row=Math.floor(cell/SIDE);
  if(!who)return [];
  for(const [dx,dy] of [[1,0],[0,1],[1,1],[1,-1]]){
    const hits=[cell];
    for(const dir of [-1,1]) {
      for(let j=1;j<SIDE;j++){
        const x=col+dir*j*dx,y=row+dir*j*dy;
        if(x<0||x>=SIDE||y<0||y>=SIDE||board[y*SIDE+x]!==who)break;
        if(dir===-1)hits.unshift(y*SIDE+x);else hits.push(y*SIDE+x);
      }
    }
    if(hits.length>=5)return hits;
  }
  return [];
}
export function randomNonce(){
  const a=new Uint32Array(1); crypto.getRandomValues(a);return (a[0]&0xffffff)||1;
}
export class Game{
  constructor({send,change,clock=globalThis,nonce=randomNonce}){
    this.send=send;this.change=change;this.clock=clock;this.nonce=nonce;
    this.queue=new Set();this.epoch=0;this.reset();
  }
  delay(fn,ms){const id=this.clock.setTimeout(()=>{this.queue.delete(id);fn();},ms);this.queue.add(id);return id;}
  emit(){this.change?.(this);}
  reset(){
    this.epoch++;
    for(const id of this.queue)this.clock.clearTimeout(id);
    this.queue.clear();this.role='';this.phase='idle';this.h=0;this.g=0;this.code='';
    this.transport='sound';this.netLost=false;this.offered=0;this.inviting=false;this.answering=0;this.board=Array(LIMIT).fill('');this.moves=[];this.line=[];
    this.winner='';this.pending=null;this.notice='';this.emit();
  }
  hosting(code){
    this.reset();this.role='host';this.phase='hosting';this.code=code;this.h=this.nonce();
    this.notice='Čekám, až se soupeř připojí.';this.emit();this.invite();
  }
  joining(code){
    this.reset();this.role='guest';this.phase='listening';this.code=code;this.g=this.nonce();
    this.notice='Poslouchám. Na druhém telefonu zvol Založit hru.';this.emit();
  }
  connectedLan(role,code,{h,g}){
    this.reset();this.role=role;this.transport='lan';this.code=code;this.h=h;this.g=g;
    this.phase='ready';this.notice=role==='host'?'Spojeno přes Wi-Fi. Můžeš spustit hru.':'Spojeno přes Wi-Fi. Čekám na start od hostitele.';
    this.emit();
  }
  lostLan(){
    if(this.transport!=='lan')return;
    this.clearPending();this.netLost=true;
    this.notice='Místní spojení se přerušilo. Otevři novou hru.';this.emit();
  }
  local(){
    this.reset();this.role='local';this.phase='playing';this.emit();
  }
  async tx(p){
    try{ return await this.send(p)!==false; }catch{return false;}
  }
  packet(type,seq=0,cell=0){return {type,h:this.h,g:this.g,seq,cell};}
  invite(){
    if(this.phase!=='hosting'||this.inviting)return;
    const epoch=this.epoch;
    this.inviting=true;this.notice='Vysílám pozvánku…';this.emit();
    this.tx({...this.packet(T.INVITE),g:Number(this.code)}).then(ok=>{
      if(epoch!==this.epoch)return;
      this.inviting=false;
      if(this.phase==='hosting'){
        this.notice=ok?'Čekám na přijetí pozvánky.':'Pozvánka se neodeslala. Zkus ji poslat znovu.'; this.emit();
      }
    });
  }
  accept(){
    if(this.phase!=='offered'||!this.offered)return;
    this.h=this.offered;this.phase='joining';this.begin(this.packet(T.JOIN),T.READY,'Čekám na potvrzení připojení.');
  }
  reject(){
    if(this.phase!=='offered')return;
    this.offered=0;this.phase='listening';this.notice='Pozvánka odmítnuta. Poslouchám dál.';this.emit();
  }
  start(){
    if(this.role!=='host'||this.phase!=='ready'||this.pending||this.answering||this.netLost)return;
    this.begin(this.packet(T.START,0,255),T.ACK,'Čekám na potvrzení startu.');
  }
  begin(packet,expect,text){
    if(this.pending)return;
    const p={packet,expect,text,attempt:0,waiting:false,expired:false,timer:null};
    this.pending=p;this.trySend(p);
  }
  trySend(p){
    if(p!==this.pending||p.waiting)return;
    p.expired=false;p.waiting=true;p.attempt++;
    this.notice=p.attempt===1?p.text:'Zkouším znovu. '+p.text;
    this.emit();
    this.tx(p.packet).then((ok)=>{
      if(p!==this.pending)return;
      p.timer=this.delay(()=>{
        if(p!==this.pending)return;
        p.waiting=false;
        if(p.attempt<MAX_AUTOMATIC)this.trySend(p);
        else {p.expired=true;this.notice='Potvrzení nepřišlo. Přibliž telefony a pošli zprávu znovu.';this.emit();}
      },ok?(this.transport==='lan'?1400:ACK_TIMEOUT):120+Math.floor(Math.random()*60));
    });
  }
  retry(){
    const p=this.pending;
    if(!p?.expired)return;
    p.attempt=2;this.trySend(p);
  }
  clearPending(){
    const p=this.pending;
    if(!p)return;
    if(p.timer!=null){this.clock.clearTimeout(p.timer);this.queue.delete(p.timer);}
    this.pending=null;
  }
  answer(p){
    const epoch=this.epoch;
    this.answering++;
    this.emit();
    this.delay(async()=>{
      if(epoch!==this.epoch)return;
      await this.tx(p);
      if(epoch===this.epoch){this.answering--;this.emit();}
    },this.transport==='lan'?0:LATE);
  }
  append(cell){
    const mark=nextMark(this.moves.length);
    this.board[cell]=mark;this.moves.push(cell);
    this.line=winningLine(this.board,cell);this.winner=this.line.length?mark:'';
  }
  ended(){return Boolean(this.winner)||this.moves.length===LIMIT;}
  mark(){return this.role==='host'?'X':this.role==='guest'?'O':null;}
  turn(){return nextMark(this.moves.length);}
  allowed(cell){
    return this.phase==='playing'&&!this.netLost&&!this.ended()&&!this.pending&&!this.answering&&Number.isInteger(cell)&&cell>=0&&cell<LIMIT&&
      !this.board[cell]&&(this.role==='local'||this.mark()===this.turn());
  }
  play(cell){
    if(!this.allowed(cell))return false;
    this.notice='';
    if(this.role==='local'){this.append(cell);this.emit();return true;}
    this.begin(this.packet(T.MOVE,this.moves.length+1,cell),T.ACK,'Čekám na potvrzení tahu.');
    return true;
  }
  receive(p){
    if(p.type===T.INVITE&&this.role==='guest'&&(this.phase==='listening'||this.phase==='offered')&&p.g===Number(this.code)){
      if(this.phase==='offered')return;
      this.phase='offered';this.offered=p.h;this.notice='Přišla pozvánka ke hře.';this.emit();return;
    }
    if(!this.role||!this.h||p.h!==this.h)return;
    if(p.type===T.JOIN&&p.g&&this.role==='host'&&['hosting','ready'].includes(this.phase)){
      if(this.g&&p.g!==this.g)return;
      this.g=p.g;this.phase='ready';this.notice='Soupeř je připojený. Můžeš spustit hru.';this.emit();
      this.answer(this.packet(T.READY));return;
    }
    if(!this.g||p.g!==this.g)return;
    if(p.type===T.READY&&this.role==='guest'&&this.phase==='joining'){
      this.clearPending();this.phase='ready';this.notice='Připojeno. Čekám na start od hostitele.';this.emit();return;
    }
    if(p.type===T.START&&this.role==='guest'&&p.seq===0&&p.cell===255){
      if(this.phase==='joining'||this.phase==='ready'){
        this.clearPending();this.phase='playing';this.notice='';this.emit();
      }
      if(this.phase==='playing')this.answer(this.packet(T.ACK,0,255));
      return;
    }
    const waiting=this.pending;
    if(p.type===T.ACK&&waiting?.expect===T.ACK&&p.seq===waiting.packet.seq&&p.cell===waiting.packet.cell){
      this.clearPending();this.notice='';
      if(waiting.packet.type===T.START)this.phase='playing';
      else if(waiting.packet.type===T.MOVE&&!this.board[p.cell])this.append(p.cell);
      this.emit();return;
    }
    if(p.type!==T.MOVE||this.phase!=='playing'||p.cell>=LIMIT||p.seq<1)return;
    const theirMark=this.mark()==='X'?'O':'X';
    if(nextMark(p.seq-1)!==theirMark)return;
    if(p.seq<=this.moves.length){
      if(this.moves[p.seq-1]===p.cell)this.answer(this.packet(T.ACK,p.seq,p.cell));
      return;
    }
    if(this.ended()||this.board[p.cell])return;
    if(waiting?.packet.type===T.MOVE&&p.seq===this.moves.length+2&&p.cell!==waiting.packet.cell){
      const last=waiting.packet.cell;this.clearPending();this.append(last);
    }
    if(this.ended()||p.seq!==this.moves.length+1||this.board[p.cell])return;
    this.append(p.cell);this.notice='';this.emit();this.answer(this.packet(T.ACK,p.seq,p.cell));
  }
}
