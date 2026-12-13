import {strict as assert} from 'node:assert';
import {compact,encode45,decode45,MAX_SHORT} from '../compact-v4.mjs';
import {pack,unpack,localSdp} from '../lan-v4.mjs';
import {drawCode} from '../qr-v4.mjs';
const fingerprint=Array.from({length:32},(_,i)=>((i*71+13)%256).toString(16).padStart(2,'0').toUpperCase()).join(':');
const routes=[
 'a=candidate:22 1 udp 2122260223 192.168.10.5 57788 typ host generation 0',
 'a=candidate:32 1 udp 2122194687 62e233d5-bd44-410f-a8f5-24250feece9b.local 56000 typ host generation 0',
 'a=candidate:64 1 tcp 1518280447 62e233d5-bd44-410f-a8f5-24250feece9b.local 9 typ host tcptype active generation 0',
 'a=candidate:43 1 udp 2122260223 fd85:75d:eee0::32 54577 typ host generation 0',
];
const sdp=(role,more,opts={})=>['v=0','o=- 194306084126879093 2 IN IP4 127.0.0.1','s=-','t=0 0',
 'a=group:BUNDLE 0','a=msid-semantic: WMS','m=application 9 UDP/DTLS/SCTP webrtc-datachannel','c=IN IP4 0.0.0.0',
 ...more,'a=end-of-candidates',`a=ice-ufrag:${opts.uf??'h/+9'}`,`a=ice-pwd:${opts.pw??'If+rVONX9IcYlmrBSmnuWp7b'}`,'a=ice-options:trickle',
 'a=fingerprint:sha-256 '+fingerprint,'a=setup:'+role,'a=mid:0','a=sctp-port:5000','a=max-message-size:262144',''].join('\r\n');
const offer={v:1,t:'offer',c:'00042',h:1234,g:0,s:localSdp(sdp('actpass',routes))};
const answer={v:1,t:'answer',c:'00042',h:1234,g:777,s:localSdp(sdp('active',routes.slice(1,3)))};
assert.equal(encode45([...new TextEncoder().encode('AB')]),'BB8');
assert.deepEqual(decode45('BB8'),[65,66]);
assert.throws(()=>decode45('XXYY'));
assert.throws(()=>decode45(':::'));
assert.deepEqual(unpack(pack(offer)),offer);
const parts=[];
for(const [name,entry] of [
 ['pozvánka IPv4', {...offer,s:localSdp(sdp('actpass',[routes[0]]))}],
 ['odpověď mDNS',answer],['kombinovaná síť',offer],
 ['dlouhé údaje',{...offer,s:localSdp(sdp('actpass',routes,{pw:'b'.repeat(65)}))}],
 ['pouze IPv6',{...offer,s:localSdp(sdp('actpass',[routes[3]]))}],
 ['pasivní odpověď',{...answer,s:localSdp(sdp('passive',[routes[0]]))}]
]){
 const short=compact(entry),long=pack(entry),from=unpack(short);
 assert.deepEqual({...from,s:null},{...entry,s:null});
 assert.ok(from.s.includes(fingerprint));
 for(const attr of ['ice-ufrag','ice-pwd','setup','sctp-port','mid']){
   const line=x=>x.split('\r\n').find(l=>l.startsWith('a='+attr+':'));
   assert.equal(line(from.s),line(entry.s));
 }
 assert.ok(from.s.includes('typ host'));
 assert.ok(short.length<=MAX_SHORT);
 assert.throws(()=>unpack(short.slice(0,20)+(short[20]==='A'?'B':'A')+short.slice(21)));
 assert.throws(()=>unpack(short.slice(0,-2)+':'));
 const c={getContext:()=>({fillRect(){}})};
 const before=drawCode(c,long),after=drawCode(c,short);
 assert.ok(after+12<=before,JSON.stringify({name,before,after}));
 parts.push({name,before,after,long:long.length,short:short.length});
}
const offnet={...offer,s:offer.s.replaceAll('192.168.10.5','198.51.100.10')};
assert.throws(()=>unpack(compact(offnet)),/adres|připojení/);
assert.throws(()=>compact({...offer,s:offer.s.replace(fingerprint,'01:FF')}));
console.log(JSON.stringify(parts,null,2));
