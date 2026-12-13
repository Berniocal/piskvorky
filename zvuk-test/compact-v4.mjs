// Fixed-width fields for the data-only WebRTC description; QR alphanumerics (RFC 9285).
export const SHORT_PREFIX='PZ4:', MAX_SHORT=250;
const digits='0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';
const ascii=new TextEncoder(), text=new TextDecoder('ascii');
const VALID_CRED=/^[0-9A-Za-z+/\-_.]{4,80}$/;
const uuid=/^([\da-f]{8})-([\da-f]{4})-([\da-f]{4})-([\da-f]{4})-([\da-f]{12})\.local\.?$/i;
const hex=b=>b.toString(16).padStart(2,'0');
const check=(condition,msg='Zkrácený kód není platný.')=>{if(!condition)throw new Error(msg);};
const crc=bytes=>{let n=0xffff;for(const b of bytes){n^=b<<8;for(let i=0;i<8;i++)n=((n<<1)^((n&0x8000)?0x1021:0))&65535;}return n;};
export function encode45(bytes){
  let s='';
  for(let i=0;i<bytes.length;i+=2){
    let n=bytes[i];const pair=i+1<bytes.length;if(pair)n=n*256+bytes[i+1];
    s+=digits[n%45]+digits[Math.floor(n/45)%45]+(pair?digits[Math.floor(n/2025)]:'');
  }
  return s;
}
export function decode45(s){
  check(s.length%3!==1);
  const a=[];
  for(let i=0;i<s.length;i+=3){
    const pair=i+2<s.length,x=digits.indexOf(s[i]),y=digits.indexOf(s[i+1]),z=pair?digits.indexOf(s[i+2]):0;
    check(Math.min(x,y,z)>=0);
    const n=x+45*y+2025*z;check(n<=(pair?65535:255));
    if(pair)a.push(n>>8);a.push(n&255);
  }
  return a;
}
function packCandidate(c,seen){
  const n=seen.indexOf(c.host);
  if(n>=0)return [(c.tcp?4:0)|3,c.port>>8,c.port&255,n];
  seen.push(c.host);
  const parts=c.host.split('.'),mdns=c.host.match(uuid);
  let mode,payload;
  if(parts.length===4&&parts.every(x=>/^\d{1,3}$/.test(x)&&Number(x)<=255)){
    mode=0;payload=parts.map(Number);
  }else if(mdns){
    mode=1;payload=mdns.slice(1).join('').match(/../g).map(s=>parseInt(s,16));
  }else{
    mode=2;payload=[c.host.length,...ascii.encode(c.host)];
  }
  return [(c.tcp?4:0)|mode,c.port>>8,c.port&255,...payload];
}
export function compact(o){
  const lines=o.s.split(/\r?\n/),read=name=>lines.find(x=>x.startsWith(name))?.slice(name.length);
  const mid=read('a=mid:'),uf=read('a=ice-ufrag:'),pw=read('a=ice-pwd:');
  const fp=read('a=fingerprint:sha-256 '),role=['actpass','active','passive'].indexOf(read('a=setup:'));
  const sctp=Number(read('a=sctp-port:'));
  check(/^[A-Za-z0-9_-]{1,16}$/.test(mid??'')&&VALID_CRED.test(uf??'')&&VALID_CRED.test(pw??''));
  check(/^([A-Fa-f0-9]{2}:){31}[A-Fa-f0-9]{2}$/.test(fp??'')&&role>=0);
  check(Number.isInteger(sctp)&&sctp>=1&&sctp<=65535);
  check(!lines.some(x=>x==='a=ice-lite'||x.startsWith('a=sctpmap:')));
  const cand=[];
  for(const l of lines.filter(l=>l.startsWith('a=candidate:'))){
    const f=l.split(/\s+/),tcp=f[2]==='tcp';
    if(f[1]!=='1'||!['udp','tcp'].includes(f[2])||f[7]!=='host')continue;
    if(tcp&&l.match(/(?:^| )tcptype (\S+)/)?.[1]!=='active')continue;
    cand.push({host:f[4],port:Number(f[5]),priority:Number(f[3]),tcp});
  }
  check(cand.length>0);
  cand.sort((a,b)=>a.tcp-b.tcp||b.priority-a.priority);
  // First collect useful datagram routes. Keep all original candidates in the text fallback.
  const offer=o.t==='offer',prefix=[offer?role:4|role],int=(n,count)=>Array.from({length:count},(_,i)=>(n>>>((count-1-i)*8))&255);
  prefix.push(...int(Number(o.c),3),...int(o.h,3));
  if(!offer)prefix.push(...int(o.g,3));
  const asField=s=>[s.length,...ascii.encode(s)];
  prefix.push(...asField(uf),...asField(pw),...asField(mid),...int(sctp,2),...fp.split(':').map(x=>parseInt(x,16)));
  const seen=[], cs=[], combo=new Set();
  for(const c of cand){
    const key=[c.host,c.port,c.tcp].join(':');
    if(combo.has(key))continue;
    const trial=seen.slice(),bytes=packCandidate(c,trial);
    const projected=prefix.length+1+cs.reduce((n,x)=>n+x.length,0)+bytes.length+2;
    if(SHORT_PREFIX.length+Math.ceil(projected*1.5)+1>MAX_SHORT)continue;
    combo.add(key);cs.push(bytes);seen.splice(0,seen.length,...trial);
    if(cs.length===4)break;
  }
  check(cs.length>0);
  const p=[...prefix,cs.length,...cs.flat()];
  // A terminal colon ensures chat/text field trimming cannot remove a Base45 space.
  return SHORT_PREFIX+encode45([...p,...int(crc(p),2)])+':';
}
export function expand(s){
  check(s.startsWith(SHORT_PREFIX)&&s.endsWith(':')&&s.length<=MAX_SHORT);
  const b=decode45(s.slice(SHORT_PREFIX.length,-1));
  check(b.length>=50);const end=b.length-2;
  check(crc(b.slice(0,end))===((b[end]<<8)|b[end+1]));
  let i=0;
  const bytes=n=>{check(i+n<=end);const r=b.slice(i,i+n);i+=n;return r;};
  const get=()=>bytes(1)[0], int=n=>bytes(n).reduce((a,c)=>a*256+c,0);
  const field=()=>text.decode(new Uint8Array(bytes(get())));
  const flags=get(),role=['actpass','active','passive'][flags&3],offer=!(flags&4);
  check(flags<7&&Boolean(role));const c=int(3),h=int(3),g=offer?0:int(3);
  const uf=field(),pw=field(),mid=field(),sctp=int(2),fp=bytes(32).map(hex).join(':').toUpperCase();
  check(c<=99999&&h>0&&(offer||g>0)&&VALID_CRED.test(uf)&&VALID_CRED.test(pw)&&/^[A-Za-z0-9_-]{1,16}$/.test(mid)&&sctp>0);
  const count=get(),hosts=[],routes=[];check(count>=1&&count<=4);
  for(let j=0;j<count;j++){
    const f=get(),port=int(2);check(f<=7&&port>0);const kind=f&3,tcp=Boolean(f&4);
    let host;
    if(kind===3){host=hosts[get()];check(Boolean(host));}
    else{
      if(kind===0)host=bytes(4).join('.');
      else if(kind===1){const x=bytes(16).map(hex).join('');host=[x.slice(0,8),x.slice(8,12),x.slice(12,16),x.slice(16,20),x.slice(20)].join('-')+'.local';}
      else host=field();
      check(/^[A-Za-z0-9.:-]{1,128}$/.test(host));hosts.push(host);
    }
    const priority=(tcp?1518280447:2122260223)-256*j;
    routes.push(`a=candidate:${j+1} 1 ${tcp?'tcp':'udp'} ${priority} ${host} ${port} typ host${tcp?' tcptype active':''}`);
  }
  check(i===end);
  const lines=['v=0',`o=- ${offer?h:g} 2 IN IP4 127.0.0.1`,'s=-','t=0 0',
    `a=group:BUNDLE ${mid}`,'a=msid-semantic: WMS','m=application 9 UDP/DTLS/SCTP webrtc-datachannel',
    'c=IN IP4 0.0.0.0',...routes,'a=end-of-candidates',`a=ice-ufrag:${uf}`,
    `a=ice-pwd:${pw}`,`a=fingerprint:sha-256 ${fp}`,`a=setup:${role}`,`a=mid:${mid}`,
    `a=sctp-port:${sctp}`,'a=max-message-size:65536',''];
  return {v:1,t:offer?'offer':'answer',c:String(c).padStart(5,'0'),h,g,s:lines.join('\r\n')};
}
