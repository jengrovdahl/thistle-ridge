// Lets the app open with no signal. Always uses the newest version when online.
const C='trs-v1',F=['/','/app.js','/store.js','/calc.js','/style.css','/vendor/react.js','/vendor/react-dom.js','/vendor/jspdf.js'];
self.addEventListener('install',e=>e.waitUntil(caches.open(C).then(c=>c.addAll(F)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==location.origin||u.pathname.startsWith('/api/'))return;
  e.respondWith(fetch(e.request).then(r=>{if(r.ok&&!u.search){const c=r.clone();e.waitUntil(caches.open(C).then(x=>x.put(e.request,c)));}return r;}).catch(()=>caches.match(e.request,{ignoreSearch:true}).then(r=>r||Response.error())));});
