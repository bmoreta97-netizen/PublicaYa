/* PublicaYa · service worker: la app se abre aunque no haya internet.
   Cambia CACHE (v1 -> v2) cada vez que publiques una versión nueva. */
const CACHE='publicaya-v106';
const SHELL=['./config.js','./legal.css','./drawer.css','./drawer.js','./theme-light.css','./historial.css','./legal.js','./privacidad.html','./terminos.html','./eliminar-datos.html','./cloud.js','./xlsx-export.js','./youtube.js','./cover-strip.js','./tiktok.js','./meta.js','./hist-sync.js','./sched-cloud.js','./gemini.js','./subburn.js','./i18n.js','./vendor/supabase.js','./','./index.html','./manifest.webmanifest','./tailwind.css','./app.css','./theme.css','./icons/logo-mark.png','./icons/logo-full.png','./icons/icon-192.png','./icons/icon-512.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL)));self.skipWaiting()});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==CACHE).map(x=>caches.delete(x)))));self.clients.claim()});
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  if(new URL(e.request.url).origin!==location.origin)return;
  e.respondWith(fetch(e.request).then(r=>{const c=r.clone();caches.open(CACHE).then(x=>x.put(e.request,c));return r})
    .catch(()=>caches.match(e.request).then(m=>m||caches.match('./index.html'))));
});
/* TODO notificaciones push (Supabase + Web Push):
self.addEventListener('push',e=>{const d=e.data?e.data.json():{};e.waitUntil(self.registration.showNotification(d.title||'PublicaYa',{body:d.body,icon:'icons/icon-192.png'}))}); */
