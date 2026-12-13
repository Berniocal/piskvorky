import qrcode from './vendor/qrcode.mjs';
export function drawCode(canvas,data){
  try{
    const code=qrcode(0,'M');
    code.addData(data,'Byte');code.make();
    const modules=code.getModuleCount(),padding=4,step=Math.max(3,Math.floor(460/(modules+padding*2)));
    canvas.width=canvas.height=(modules+padding*2)*step;
    const c=canvas.getContext('2d',{alpha:false});
    c.fillStyle='#fff';c.fillRect(0,0,canvas.width,canvas.height);c.fillStyle='#111';
    for(let i=0;i<modules;i++)for(let j=0;j<modules;j++)if(code.isDark(i,j))c.fillRect((j+padding)*step,(i+padding)*step,step,step);
  }catch{throw new Error('Z připojovacího kódu nejde udělat QR. Použij textovou variantu.');}
}
export class QRCamera{
  constructor(video){this.video=video;this.canvas=document.createElement('canvas');this.c=this.canvas.getContext('2d',{willReadFrequently:true});}
  async open(){
    if(!navigator.mediaDevices?.getUserMedia)throw new Error('Prohlížeč nemá přístup k fotoaparátu. Zkus textový kód.');
    this.stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}},audio:false});
    if(this.stopped){this.stream.getTracks().forEach(t=>t.stop());return;}
    this.video.srcObject=this.stream;
  }
  async scan(result){
    if(!this.stream)throw new Error('Fotoaparát není povolený.');
    if(typeof globalThis.jsQR!=='function')throw new Error('Nenačetla se čtečka QR kódů. Zkus obnovit stránku.');
    this.pause();const tag=this.tag;
    await this.video.play();
    const step=()=>{
      if(tag!==this.tag||this.stopped)return;
      const v=this.video;
      if(v.readyState>=2&&v.videoWidth>0){
        const width=Math.min(v.videoWidth,720),height=Math.round(v.videoHeight*width/v.videoWidth);
        if(this.canvas.width!==width||this.canvas.height!==height){this.canvas.width=width;this.canvas.height=height;}
        this.c.drawImage(v,0,0,width,height);
        const frame=this.c.getImageData(0,0,width,height);
        const qr=globalThis.jsQR(frame.data,width,height,{inversionAttempts:'dontInvert'});
        if(qr?.data?.startsWith('PZ3:')){this.pause();result(qr.data);return;}
      }
      this.clock=setTimeout(step,165);
    };
    step();
  }
  pause(){this.tag=(this.tag??0)+1;clearTimeout(this.clock);this.video.pause();}
  stop(){
    this.stopped=true;this.pause();this.stream?.getTracks().forEach(t=>t.stop());this.video.srcObject=null;
  }
}
