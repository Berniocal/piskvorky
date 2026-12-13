import {waveform,T,Detector} from './modem-zvuk2.mjs';
import {Game,LIMIT,SIDE,randomNonce} from './game-v3.mjs';
import {Lan,unpack} from './lan-v4.mjs';
import {QRCamera,drawCode} from './qr-v4.mjs';
import {CodePair,FIVE} from './code-v5.mjs';
const $=id=>document.getElementById(id);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let audio=null,connecting=false,loopGeneration=0;
let lan=null,qrCam=null,pairing='',pairingRoute='',lanEpoch=0,ownQR=null,busyQR=false;
class Acoustic {
  async open(received,onLost,onMonitor){
    if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia)throw new Error('Mikrofon vyžaduje otevření v zabezpečeném prohlížeči.');
    const Context=window.AudioContext||window.webkitAudioContext;
    if(!Context)throw new Error('Tento prohlížeč neumí přenášet tahy zvukem.');
    this.ctx=new Context();
    const resuming=this.ctx.resume();resuming.catch(()=>{});
    this.stream=await navigator.mediaDevices.getUserMedia({video:false,audio:{echoCancellation:false,autoGainControl:false,noiseSuppression:false,channelCount:1}});
    await this.ctx.resume();
    this.mic=this.ctx.createMediaStreamSource(this.stream);
    const receivedSafe=p=>{if(!this.closed&&!this.busy)received(p);};
    const monitorSafe=p=>{if(!this.closed&&!this.busy)onMonitor(p);};
    if(this.ctx.audioWorklet){
      try{
        await this.ctx.audioWorklet.addModule(new URL('listen-zvuk2.mjs',import.meta.url).href);
        this.rx=new AudioWorkletNode(this.ctx,'piskvorky-listen',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1]});
        this.rx.port.onmessage=e=>{
          if(e.data.kind==='packet')receivedSafe(e.data.packet);else monitorSafe(e.data);
        };
      }catch{this.rx=null;}
    }
    if(!this.rx){
      if(!this.ctx.createScriptProcessor)throw new Error('Tento prohlížeč neumí potřebné zpracování zvuku.');
      this.detector=new Detector(this.ctx.sampleRate,receivedSafe,monitorSafe);
      this.rx=this.ctx.createScriptProcessor(1024,1,1);
      this.rx.onaudioprocess=e=>{
        e.outputBuffer.getChannelData(0).fill(0);
        if(!this.closed&&!this.busy)this.detector.push(e.inputBuffer.getChannelData(0));
      };
    }
    // Both detector implementations output only silence, never microphone audio.
    this.mic.connect(this.rx).connect(this.ctx.destination);
    for(const t of this.stream.getAudioTracks())t.addEventListener('ended',()=>{if(!this.closed)onLost();});
  }
  mute(value){
    this.rx?.port?.postMessage(value);
    this.detector?.clearPacket();
  }
  async say(p){
    if(this.closed||this.busy||!this.rx||this.ctx.state!=='running')return false;
    this.busy=true;this.mute(true);
    try{
      const ctx=this.ctx, data=waveform(p,ctx.sampleRate);
      const buf=ctx.createBuffer(1,data.length,ctx.sampleRate);buf.copyToChannel(data,0);
      const node=ctx.createBufferSource();this.tx=node;node.buffer=buf;node.connect(ctx.destination);
      await new Promise(resolve=>{node.onended=resolve;node.start(ctx.currentTime+.018);});
      await sleep(55);
      return !this.closed;
    }finally{
      this.tx=null;this.busy=false;
      if(!this.closed)this.mute(false);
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
let diagnosticUntil=0;
function monitor(m){
  if(m.kind==='level'){
    const db=Number.isFinite(m.db)?m.db:-110;
    $('mic-meter').value=Math.max(0,Math.min(100,(db+82)*1.75));
    if(Date.now()>diagnosticUntil){
      const label=m.synced?'Přijímám zvukovou zprávu…':m.tone?'Tón slyším. Čekám na celou zprávu.':db>=-65?'Mikrofon slyší okolí. Čekám na pípnutí.':'Mikrofon běží, zatím je ticho.';
      $('mic-feedback').textContent=label;
    }
  }else if(m.kind==='sync'){
    diagnosticUntil=Date.now()+1300;$('mic-feedback').textContent='Zachytil jsem začátek zvukové zprávy.';
  }else if(m.kind==='rejected'){
    diagnosticUntil=Date.now()+2400;$('mic-feedback').textContent='Signál byl neúplný. Pošli pozvánku znovu.';
  }
}
function receivedPacket(p){
  diagnosticUntil=Date.now()+2600;
  $('mic-feedback').textContent=p.type===T.INVITE&&game.role==='guest'&&p.g!==Number(game.code)?
    'Pozvánku slyším, ale má jiný kód.':'Zvuková zpráva přijata.';
  game.receive(p);
}
const cells=[];
for(let i=0;i<LIMIT;i++){
  const button=document.createElement('button');button.type='button';button.className='cell';
  button.dataset.cell=String(i);$('board').append(button);cells.push(button);
}
function visible(id,b){$(id).hidden=!b;}
function render(s){
  const idle=s.phase==='idle',local=s.role==='local',host=s.role==='host';
  visible('setup',idle&&!pairing);visible('lan-setup',idle&&pairingRoute==='qr');visible('code-setup',idle&&pairingRoute==='code');visible('room',!idle);visible('play',s.phase==='playing');visible('mic-panel',!idle&&!local&&s.transport==='sound');
  if(idle)return;
  $('room-title').textContent=local?'Hra na jednom telefonu':s.transport==='lan'?'Hra přes Wi-Fi':host?'Tvoje hra':'Hra se soupeřem';
  $('room-code').textContent=local?'':`Kód: ${s.code}`;
  visible('accept',s.phase==='offered');visible('reject',s.phase==='offered');
  visible('invite',s.phase==='hosting');$('invite').disabled=Boolean(s.inviting);
  visible('start',host&&s.phase==='ready'&&!s.pending&&!s.netLost);$('start').disabled=Boolean(s.answering);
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
const game=new Game({send:p=>game.transport==='lan'?(lan?.send(p)??false):(audio?.say(p)??false),change:render});
function message(text){$('setup-message').textContent=text;visible('setup-message',Boolean(text));}
function randomCode(){const a=new Uint32Array(1);crypto.getRandomValues(a);return String(10000+(a[0]%90000));}
function stop(){
  ++loopGeneration;
  audio?.stop();audio=null;closeLan();game.reset();
  message('');$(navigator.onLine===false?'lan-host':'online-code').focus();
}
async function connect(role){
  if(connecting||pairing||game.phase!=='idle')return;
  let code=$('code').value;
  if(!code&&role==='host'){$('code').value=code=randomCode();}
  if(!/^\d{5}$/.test(code)){message('Zadej přesně pět číslic.');$('code').focus();return;}
  connecting=true;
  for(const id of ['host','join','local'])$(id).disabled=true;
  message('Povol přístup k mikrofonu.');
  const modem=new Acoustic();
  try{
    $('mic-meter').value=0;$('mic-feedback').textContent='Čekám na první zvuk z mikrofonu…';diagnosticUntil=0;
    await modem.open(receivedPacket,()=>{stop();message('Mikrofon se odpojil. Zkus se připojit znovu.');},monitor);
    audio=modem;message('');
    $('code').blur();
    if(role==='host'){
      game.hosting(code);
      const gen=++loopGeneration;
      let sent=1;
      const repeat=()=>{if(gen===loopGeneration&&game.phase==='hosting'&&sent<3){sent++;game.invite();setTimeout(repeat,7300);}};
      setTimeout(repeat,7300);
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
function closeLan(){
  ++lanEpoch;pairing='';pairingRoute='';ownQR=null;busyQR=false;
  qrCam?.stop();qrCam=null;lan?.stop();lan=null;
}
function lanText(text){$('lan-status').textContent=text;}
function showOwn(token){
  ownQR=token;$('lan-out').value=token.text;visible('lan-own-text',true);
  visible('lan-camera-panel',false);visible('lan-qr-panel',true);
  if(!token.qr){visible('lan-qr-panel',false);$('lan-paste-options').open=true;lanText('Tento prohlížeč pro párování potřebuje textový kód. Je pod tímto návodem.');return;}
  try{drawCode($('lan-qr'),token.qr);}catch(e){visible('lan-qr-panel',false);$('lan-paste-options').open=true;lanText(e.message);}
}
function linkState(state,mine,detail){
  if(lan!==mine)return;
  if(state==='waiting-code'){
    codeText('Na druhém telefonu zadej stejný kód a vyber Připojit kódem.');
    return;
  }
  if(state==='joining-code'){
    codeText('Hledám soupeře a propojuji oba telefony…');
    return;
  }
  if(state==='code-error'){
    const failures={
      taken:'Tenhle kód už někdo používá. Vrať se a zadej jiný.',
      missing:'Hru s tímhle kódem jsem nenašel. Zkontroluj číslo nebo nejdřív založ hru na druhém telefonu.',
      expired:'Platnost kódu vypršela. Založ novou hru nebo použij QR.',
      direct:'Přímé spojení nevzniklo. Ověř stejnou Wi-Fi na obou telefonech a případně zkus QR.',
      broker:'Internetové párování teď není dostupné. Zkus spojení přes QR bez internetu.'
    };
    codeText(failures[detail]??failures.broker);
    return;
  }
  if(state==='ready'){
    qrCam?.stop();qrCam=null;pairing='';pairingRoute='';ownQR=null;
    $('lan-out').value='';$('lan-in').value='';
    game.connectedLan(mine.role,mine.code,{h:mine.h,g:mine.g});
  }else if(state==='closed'||state==='failed'){
    if(game.transport==='lan')game.lostLan();
    else if(pairing){
      lanText('Spojení se nepodařilo. Ověř, že jsou oba mobily na stejné Wi-Fi nebo hotspotu, a založ novou hru.');
    }
  }else if(state==='slow'){
    lanText('Spojení zatím nevzniklo. Jsou oba mobily na stejné Wi-Fi? Síť pro hosty někdy přímé spojení neumožňuje.');
  }
}
function createLan(){
  let here;
  here=new Lan({state:s=>linkState(s,here),packet:p=>game.receive(p)});
  return here;
}
function startCameraScan(){
  if(!qrCam?.stream){$('lan-paste-options').open=true;lanText('Fotoaparát není dostupný. Zkus textový kód.');return;}
  visible('lan-qr-panel',false);visible('lan-camera-panel',true);
  visible('lan-scan',false);visible('lan-back-to-qr',pairing==='host'&&Boolean(ownQR));
  lanText(pairing==='host'?'Namiř fotoaparát na QR odpověď druhého telefonu.':'Namiř fotoaparát na QR pozvánku na telefonu hostitele.');
  qrCam.scan(useLanCode).catch(e=>{visible('lan-camera-panel',false);$('lan-paste-options').open=true;lanText(e.message);});
}
async function beginLan(role){
  if(connecting||pairing||game.phase!=='idle')return;
  pairing=role;pairingRoute='qr';const epoch=++lanEpoch;render(game);$('lan-paste').disabled=false;$('lan-copy').textContent='Kopírovat můj kód';$('lan-scan').textContent=role==='host'?'Načíst odpověď':'Načíst pozvánku';
  visible('lan-qr-panel',false);visible('lan-camera-panel',false);visible('lan-scan',false);visible('lan-back-to-qr',false);
  visible('lan-paste-options',false);visible('lan-own-text',false);$('lan-paste-options').open=false;
  $('lan-in').value='';$('lan-out').value='';
  lanText('Povol fotoaparát pro načtení QR kódu.');
  qrCam=new QRCamera($('lan-camera'));
  let camOK=true;
  try{await qrCam.open();}catch{camOK=false;}
  if(epoch!==lanEpoch)return;
  visible('lan-paste-options',true);
  if(role==='guest'){
    if(camOK)startCameraScan();else{$('lan-paste-options').open=true;lanText('Fotoaparát není povolený. Můžeš použít textový kód pozvánky.');}
    return;
  }
  lanText('Připravuji místní spojení…');
  try{
    lan=createLan();
    const mine=lan;
    const token=await mine.host(randomCode(),randomNonce());
    if(epoch!==lanEpoch||lan!==mine)return;
    lanText(camOK?'Na druhém telefonu dej Připojit přes QR a naskenuj tento QR. Pak na tomto telefonu načti jeho odpověď.':'Na druhém telefonu načti tuto pozvánku. Tady pak vlož text odpovědi.');
    showOwn(token);visible('lan-scan',camOK);
  }catch(e){if(epoch===lanEpoch){lanText(e.message||'Místní spojení se nepodařilo.');lan?.stop();lan=null;}}
}
async function useLanCode(value){
  if(!pairing||pairingRoute!=='qr'||busyQR)return;
  const epoch=lanEpoch;
  busyQR=true;$('lan-paste').disabled=true;
  try{
    const token=value.trim();
    const preview=unpack(token);
    if(pairing==='guest'){
      if(preview.t!=='offer')throw new Error('Tohle je odpověď, ne pozvánka od hostitele.');
      lan?.stop();lan=createLan();const mine=lan;
      lanText('Připravuji QR odpověď…');
      const code=await mine.guest(token,randomNonce());
      if(epoch!==lanEpoch||lan!==mine)return;
      lanText('Ukaž tuto QR odpověď hostiteli. Hru spustí on.');
      showOwn(code);visible('lan-back-to-qr',false);
    }else{
      if(!lan)throw new Error('Nejdřív vytvoř pozvánku.');
      if(preview.t!=='answer')throw new Error('Tohle je pozvánka, ne odpověď druhého telefonu.');
      const current=lan;
      lanText('Propojuji oba telefony přes jejich místní síť…');
      visible('lan-camera-panel',false);visible('lan-qr-panel',false);
      await current.finish(token);
    }
  }catch(e){
    if(epoch===lanEpoch){
      lanText(e.message||'Kód se nepodařilo použít.');
      visible('lan-scan',Boolean(qrCam?.stream));visible('lan-back-to-qr',pairing==='host'&&Boolean(ownQR));
      if(!qrCam?.stream)$('lan-paste-options').open=true;
    }
  }finally{if(epoch===lanEpoch){busyQR=false;$('lan-paste').disabled=false;}}
}
function codeText(text){$('code-wait-status').textContent=text;}
function switchHints(){
  const offline=navigator.onLine===false;
  visible('pair-by-code',!offline);visible('offline-code-hint',offline);
  if(offline){
    $('qr-choice').open=true;
    if(pairingRoute==='code'&&game.phase==='idle')lan?.fail('broker');
  }
}
function beginCode(role){
  if(connecting||pairing||game.phase!=='idle')return;
  if(navigator.onLine===false){switchHints();return;}
  const entry=$('online-code');
  if(role==='host'&&!entry.value)entry.value=randomCode();
  if(!FIVE.test(entry.value)){message('Zadej přesně pět číslic.');entry.focus();return;}
  const code=entry.value;message('');
  pairing=role;pairingRoute='code';++lanEpoch;render(game);
  $('code-wait-number').textContent=code;
  codeText('Otevírám párování přes internet…');
  let here;
  here=new CodePair({state:(s,detail)=>linkState(s,here,detail),packet:p=>game.receive(p)});
  lan=here;here.start(role,code);
}
$('online-code').addEventListener('input',e=>{e.target.value=e.target.value.replace(/\D/g,'').slice(0,5);message('');});
$('online-code').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();beginCode('guest');}});
$('code-host').onclick=()=>beginCode('host');$('code-join').onclick=()=>beginCode('guest');
$('code-leave').onclick=()=>{closeLan();render(game);$(navigator.onLine===false?'lan-host':'online-code').focus();};
$('code-use-qr').onclick=()=>{const role=pairing;closeLan();$('qr-choice').open=true;beginLan(role);};
window.addEventListener('online',switchHints);window.addEventListener('offline',switchHints);switchHints();
$('lan-host').onclick=()=>beginLan('host');$('lan-join').onclick=()=>beginLan('guest');
$('lan-leave').onclick=()=>{closeLan();render(game);};
$('lan-scan').onclick=()=>startCameraScan();
$('lan-back-to-qr').onclick=()=>{qrCam?.pause();if(ownQR){lanText('Na druhém telefonu naskenuj tuto pozvánku.');showOwn(ownQR);visible('lan-scan',true);}};
$('lan-paste').onclick=()=>useLanCode($('lan-in').value);
$('lan-copy').onclick=async()=>{
  try{await navigator.clipboard.writeText($('lan-out').value);$('lan-copy').textContent='Zkopírováno';}
  catch{$('lan-out').select();}
};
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
window.addEventListener('pagehide',()=>{++loopGeneration;audio?.stop();audio=null;closeLan();game.reset();});
if('serviceWorker' in navigator&&window.isSecureContext){
  navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).then(()=>navigator.serviceWorker.ready).then(()=>{
    $('offline').textContent='Na tomto telefonu je hra připravená i bez internetu.';
  }).catch(()=>{$('offline').textContent='Offline uložení se v tomto prohlížeči nepovedlo.';});
}
