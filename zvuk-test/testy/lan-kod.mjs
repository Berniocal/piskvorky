import {strict as assert} from 'node:assert';
import {localHost,localSdp,pack,unpack} from '../lan-v3.mjs';
const direct=[
  'a=candidate:1 1 udp 2122260223 192.168.10.5 57788 typ host generation 0',
  'a=candidate:2 1 tcp 1518280447 e7e1ef79.local 9 typ host tcptype active',
  'a=candidate:3 1 udp 2122260223 fde2:1::a 57791 typ host',
];
const outside=[
  'a=candidate:4 1 udp 2122260223 198.51.100.1 57782 typ host',
  'a=candidate:5 1 udp 2122260223 192.168.10.8 57783 typ relay',
  'a=candidate:6 1 udp 2122260223 192.168.10.8 57784 typ srflx',
];
const core=['v=0','o=- 22 2 IN IP4 127.0.0.1','s=-','t=0 0',
  'm=application 9 UDP/DTLS/SCTP webrtc-datachannel','c=IN IP4 0.0.0.0',
  'a=ice-ufrag:ACD1','a=ice-pwd:SomeLocalPassword921','a=fingerprint:sha-256 FF:FE',
  'a=setup:actpass','a=mid:0','a=sctp-port:5000'];
const sdp=(...more)=>[...core,...more,''].join('\r\n');
const parsed=localSdp(sdp(...direct,...outside),[direct[0]]);
for(const row of direct)assert.ok(parsed.includes(row));
for(const row of outside)assert.ok(!parsed.includes(row));
assert.equal(parsed.match(/^a=candidate:/gm).length,3);
assert.throws(()=>localSdp(sdp(...outside)),/nenašel místní/);
assert.throws(()=>localSdp(sdp(direct[0],'m=audio bogus')),/místní hře/);
assert.throws(()=>localSdp(sdp(direct[0]).replace('ACD1','xy')),/připojovací údaje/);
for(const value of ['10.0.0.5','172.31.0.4','192.168.0.5','169.254.1.3','my-test-name.local.','fd20::1','fe80::a'])
  assert.ok(localHost(value),value);
for(const value of ['999.0.0.0','192.168.999.4','localhost','192.168.1.4.com','10.2.3','172.15.1.9','8.8.8.8','::1','2001:4860::1'])
  assert.ok(!localHost(value),value);
const original={v:1,t:'offer',c:'00042',h:1234,g:0,s:parsed};
const payload=pack(original);
assert.ok(payload.length<1000);
assert.deepEqual(unpack(payload),original);
assert.deepEqual(unpack(pack({...original,t:'answer',g:777})),{...original,t:'answer',g:777});
assert.throws(()=>unpack(pack({...original,t:'answer'})));
assert.throws(()=>unpack(pack({...original,h:0})));
assert.throws(()=>unpack(pack({...original,s:sdp(...outside)})));
assert.throws(()=>unpack(payload+'!'));
assert.throws(()=>unpack('https://example.com/piskvorky'));
console.log('Místní ICE adresy, filtrování vzdálených adres, pozvánka a odpověď i odmítnutí poškozených QR kódů: OK.');
