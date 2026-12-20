const CACHE='mfp-spec-v19-catalog-sync-1';
const ASSETS=['./','./index.html','./styles.css','./app.js','./copiers.json','./manifest.webmanifest','./icon-180.png','./icon-192.png','./icon-512.png'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('mfp-spec-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
async function networkFirst(request,url){
 const cache=await caches.open(CACHE);
 try{
   const response=await fetch(request);
   if(!response.ok)throw new Error(String(response.status));
   await cache.put(request,response.clone());
   return response;
 }catch{
   const cached=await cache.match(request)||(request.mode==='navigate'&&await cache.match('./index.html'));
   if(!cached)return new Response(null,{status:503});
   if(url.pathname.endsWith('/copiers.json')){
     const headers=new Headers(cached.headers);
     headers.set('X-Catalog-Offline','1');
     return new Response(cached.body,{status:200,headers});
   }
   return cached;
 }
}
self.addEventListener('fetch',e=>{
 const req=e.request,url=new URL(req.url);
 if(req.method!=='GET'||url.origin!==self.location.origin||!url.href.startsWith(self.registration.scope))return;
 if(req.mode==='navigate'||/\/(copiers|catalog-update)\.json$/.test(url.pathname)){
   e.respondWith(networkFirst(req,url));return;
 }
 e.respondWith(caches.open(CACHE).then(async c=>await c.match(req)||await fetch(req)));
});
