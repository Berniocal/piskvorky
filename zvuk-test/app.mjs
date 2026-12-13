import {waveform,T} from './modem.mjs';
import {Game,LIMIT,SIDE} from './game.mjs';
const $=id=>document.getElementById(id);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let audio=null,connecting=false,loopGeneration=0;
class Acoustic {
  async open(received,onLost){
    if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia)throw new Error('Mikrofon vyžaduje otevření v zabezpečeném prohlížeči.');
    const Context=window.AudioContext||window.webkitAudioContext;
    if(!Context)throw new Error('Tento prohlížeč neumí přenášet tahy zvukem.');
    this.ctx=new Context();
    const resuming=this.ctx.resume();resuming.catch(()=>{});
    this.stream=await navigator.mediaDevices.getUserMedia({video:false,audio:{echoCancellation:false,autoGainControl:false,noiseSuppression:false,channelCount:1}});
    if(!this.ctx.audioWorklet)throw new Error('Tento prohlížeč neumí potřebné zpracování zvuku.');
    await this.ctx.audioWorklet.addModule(new URL('listen.mjs',import.meta.url));
    await this.ctx.resume();
    this.mic=this.ctx.createMediaStreamSource(this.stream);
    this.rx=new AudioWorkletNode(this.ctx,'piskvorky-listen',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1]});
    this.silent=this.ctx.createGain();this.silent.gain.value=0;
    this.mic.connect(this.rx).connect(this.silent).connect(this.ctx.destination);
    this.rx.port.onmessage=e=>{if(!this.closed&&!this.busy)received(e.data);};
    for(const t of this.stream.getAudioTracks())t.addEventListener('ended',()=>{if(!this.closed)onLost();});
  }
  async say(p){
    if(this.closed||this.busy||!this.rx||this.ctx.state!=='running')return false;
    this.busy=true;this.rx.port.postMessage(true);
    try{
      const ctx=this.ctx, data=waveform(p,ctx.sampleRate);
      const buf=ctx.createBuffer(1,data.length,ctx.sampleRate);buf.copyToChannel(data,0);
      const node=ctx.createBufferSource();this.tx=node;node.buffer=buf;node.connect(ctx.destination);
      await new Promise(resolve=>{node.onended=resolve;node.start(ctx.currentTime+.018);});
      await sleep(55);
      return !this.closed;
    }finally{
      this.tx=null;this.busy=false;
      if(!this.closed)this.rx.port.postMessage(false);
    }
  }
  stop(){
    this.closed=true;
    try{this.tx?.stop();}catch{}
    this.stream?.getTracks().forEach(t=>t.stop());
    this.mic?.disconnect();this.rx?.disconnect();this.silent?.disconnect();
    this.ctx?.close().catch(()=>{});
  }
}
const cells=[];
for(let i=0;i<LIMIT;i++){
  const button=document.createElement('button');button.type='button';button.className='cell';
  button.dataset.cell=String(i);$('board').append(button);cells.push(button);
}
function visible(id,b){$(id).hidden=!b;}
function render(s){
  const idle=s.phase==='idle',local=s.role==='local',host=s.role==='host';
  visible('setup',idle);visible('room',!idle);visible('play',s.phase==='playing');
  if(idle)return;
  $('room-title').textContent=local?'Hra na jednom telefonu':host?'Tvoje hra':'Hra se soupeřem';
  $('room-code').textContent=local?'':`Kód: ${s.code}`;
  visible('accept',s.phase==='offered');visible('reject',s.phase==='offered');
  visible('invite',s.phase==='hosting');$('invite').disabled=Boolean(s.inviting);
  visible('start',host&&s.phase==='ready'&&!s.pending);$('start').disabled=Boolean(s.answering);
  visible('retry',Boolean(s.pending?.expired));
  $('retry').textContent=s.pending?.packet.type===T.MOVE?'Poslat tah znovu':'Poslat zprávu znovu';
  let status=s.notice;
  if(s.phase==='playing'&&!status){
    if(s.winner)status=local?(s.winner==='X'?'Vyhrály křížky!':'Vyhrála kolečka!'):
      s.winner===s.mark()?'Vyhrál jsi!':'Vyhrál soupeř.';
    else if(s.ended())status='Remíza. Hrací plocha je plná.';
    else if(s.answering)status='Potvrzuju soupeři přijetí.';
    else if(local)status=s.turn()==='X'?'Na tahu jsou křížky.':'Na tahu jsou kolečka.';
    else status=s.mark()===s.turn()?`Jsi na tahu (${host?'×':'○'}).`:'Na tahu je soupeř.';
  }
  if($('status').textContent!==status)$('status').textContent=status;
  if(s.phase!=='playing')return;
  const prev=s.moves.at(-1), pending=s.pending?.packet.type===T.MOVE?s.pending.packet.cell:-1;
  for(let i=0;i<LIMIT;i++){
    const c=cells[i],p=s.board[i],q=i===pending,win=s.line.includes(i);
    const glyph= p==='X'?'×':p==='O'?'○':q?(host?'×':'○'):'';
    if(c.textContent!==glyph)c.textContent=glyph;
    c.className='cell'+(p?' '+p.toLowerCase():'')+(i===prev?' last':'')+(q?' pending':'')+(win?' win':'');
    c.setAttribute('aria-disabled',String(!s.allowed(i)));
    c.setAttribute('aria-label',`${Math.floor(i/SIDE)+1}. řádek, ${i%SIDE+1}. sloupec, ${p==='X'?'křížek':p==='O'?'kolečko':q?'čeká na potvrzení':'volno'}`);
    c.tabIndex=i===0||i===prev?0:-1;
  }
}
const game=new Game({send:p=>audio?.say(p)??false,change:render});
function message(text){$('setup-message').textContent=text;visible('setup-message',Boolean(text));}
function randomCode(){const a=new Uint32Array(1);crypto.getRandomValues(a);return String(10000+(a[0]%90000));}
function stop(){
  ++loopGeneration;
  audio?.stop();audio=null;game.reset();
  message('');$('code').focus();
}
async function connect(role){
  if(connecting||game.phase!=='idle')return;
  let code=$('code').value;
  if(!code&&role==='host'){$('code').value=code=randomCode();}
  if(!/^\d{5}$/.test(code)){message('Zadej přesně pět číslic.');$('code').focus();return;}
  connecting=true;
  for(const id of ['host','join','local'])$(id).disabled=true;
  message('Povol přístup k mikrofonu.');
  const modem=new Acoustic();
  try{
    await modem.open(p=>game.receive(p),()=>{stop();message('Mikrofon se odpojil. Zkus se připojit znovu.');});
    audio=modem;message('');
    $('code').blur();
    if(role==='host'){
      game.hosting(code);
      const gen=++loopGeneration;
      let sent=1;
      const repeat=()=>{if(gen===loopGeneration&&game.phase==='hosting'&&sent<3){sent++;game.invite();setTimeout(repeat,4500);}};
      setTimeout(repeat,4500);
    }else game.joining(code);
  }catch(e){
    modem.stop();
    const output=e.name==='NotAllowedError'?'Bez povoleného mikrofonu spojení nepůjde. Povol ho v nastavení webu nebo hraj na jednom mobilu.':
      e.name==='NotFoundError'?'Nenašel jsem dostupný mikrofon.': e.message||'Mikrofon se nepodařilo spustit.';
    message(output);
  }finally{
    connecting=false;for(const id of ['host','join','local'])$(id).disabled=false;
  }
}
$('code').addEventListener('input',e=>{e.target.value=e.target.value.replace(/\D/g,'').slice(0,5);message('');});
$('host').onclick=()=>connect('host');$('join').onclick=()=>connect('guest');
$('local').onclick=()=>{game.local();cells[0].focus();};
$('leave').onclick=stop;$('accept').onclick=()=>game.accept();$('reject').onclick=()=>game.reject();
$('invite').onclick=()=>game.invite();$('start').onclick=()=>game.start();$('retry').onclick=()=>game.retry();
$('board').addEventListener('click',e=>{const c=e.target.closest('button[data-cell]');if(c)game.play(Number(c.dataset.cell));});
$('board').addEventListener('keydown',e=>{
  const c=e.target.closest('button[data-cell]');if(!c)return;
  const i=Number(c.dataset.cell),k=e.key,row=Math.floor(i/SIDE),col=i%SIDE;
  let j=i;
  if(k==='ArrowRight'&&col<SIDE-1)j=i+1;if(k==='ArrowLeft'&&col>0)j=i-1;
  if(k==='ArrowDown'&&row<SIDE-1)j=i+SIDE;if(k==='ArrowUp'&&row>0)j=i-SIDE;
  if(j!==i){e.preventDefault();cells[j].focus();}
});
window.addEventListener('pagehide',()=>{++loopGeneration;audio?.stop();audio=null;game.reset();});
if('serviceWorker' in navigator&&window.isSecureContext){
  navigator.serviceWorker.register('./sw.js').then(()=>navigator.serviceWorker.ready).then(()=>{
    $('offline').textContent='Na tomto telefonu je hra připravená i bez internetu.';
  }).catch(()=>{$('offline').textContent='Offline uložení se v tomto prohlížeči nepovedlo.';});
}
