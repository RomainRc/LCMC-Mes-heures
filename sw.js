const CACHE='lcmc-heures-interface-20261207-1';
const ASSETS=['./','index.html','styles.css?v=20260920-2','theme-v2.css?v=20261102-1','lcmc-ui.css?v=20261207-1','app.js?v=20261207-1','lcmc-system-bars.js?v=20261102-1','manifest.webmanifest','LCMC-icon.png','header-icon.webp','header-tractor.webp','earth-tile.webp','lcmc-nunito.woff2'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(ASSETS)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('lcmc-heures-')&&key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET'||new URL(event.request.url).origin!==self.location.origin)return;
  event.respondWith(fetch(event.request).then(response=>{
    if(response.ok){const copy=response.clone();event.waitUntil(caches.open(CACHE).then(cache=>cache.put(event.request,copy)));}
    return response;
  }).catch(async()=>{
    const cached=await caches.match(event.request,{ignoreSearch:true});
    if(cached)return cached;
    if(event.request.mode==='navigate')return await caches.match('index.html')||Response.error();
    return Response.error();
  }));
});
