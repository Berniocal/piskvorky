const KEY='piskvorky-offline-04';
const filenames=['./', 'index.html', 'style-zvuk2.css', 'wifi-v4.css', 'app-v4.mjs', 'game-v3.mjs', 'lan-v4.mjs', 'qr-v4.mjs', 'compact-v4.mjs', 'modem-zvuk2.mjs', 'listen-zvuk2.mjs', 'manifest.webmanifest', 'icon.svg', 'vendor/qrcode.mjs', 'vendor/jsqr.js', 'vendor/fflate.mjs'];
const base=self.registration.scope,paths=new Set(filenames.map(file=>new URL(file,base).href));
self.addEventListener('install',e=>e.waitUntil(caches.open(KEY).then(c=>c.addAll(filenames)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(Promise.all([self.clients.claim(),caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==KEY&&k.startsWith('piskvorky-offline-')).map(k=>caches.delete(k))))])));
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  const u=new URL(e.request.url);
  u.search='';u.hash='';
  if(!paths.has(u.href))return;
  if(e.request.mode==='navigate'){
    e.respondWith(fetch(e.request).catch(()=>caches.open(KEY).then(c=>c.match(new URL('index.html',base)))));
  }else{
    e.respondWith(caches.open(KEY).then(c=>c.match(u.href)).then(r=>r||fetch(e.request)));
  }
});
