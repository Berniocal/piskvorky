import {Detector} from './modem.mjs';
class AudioMoves extends AudioWorkletProcessor{
  constructor(){
    super();this.muted=false;
    this.detector=new Detector(sampleRate,p=>this.port.postMessage(p));
    this.port.onmessage=e=>{this.muted=e.data===true;this.detector.clearPacket();};
  }
  process(inputs){
    const x=inputs[0]?.[0];
    if(x&&!this.muted)this.detector.push(x);
    return true;
  }
}
registerProcessor('piskvorky-listen',AudioMoves);
