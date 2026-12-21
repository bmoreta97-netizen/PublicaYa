/* PublicaYa · Notificaciones del sistema (Android) con el logo de la app.
   - Icono pequeño = silueta del logo (android-notif/drawable/ic_stat_publicaya.xml) + color de acento; el icono de la app lo pone Android.
   - Canales separados: errores, publicaciones enviadas y recordatorios (el usuario puede ajustar cada uno).
   - RECORDATORIOS de publicaciones programadas: se agendan en el sistema, así que suenan AUNQUE LA APP ESTÉ CERRADA.
   - "Publicado" se avisa cuando la app está en segundo plano. Los errores avisan siempre.
   Nota honesta: el envío de las publicaciones ocurre dentro de la app. Con la app cerrada no se puede enviar ni saber si salió bien;
   para eso hace falta publicar desde el servidor y usar notificaciones push (Firebase). */
(function(g){'use strict';
const LN=()=>g.Capacitor&&Capacitor.Plugins&&Capacitor.Plugins.LocalNotifications;
const ICON={smallIcon:'ic_stat_publicaya',iconColor:'#7C93FF'};
const CH={
 ok:{id:'publicaya_ok',name:'Publicaciones enviadas',description:'Avisos cuando tu publicación sale bien',importance:4},
 err:{id:'publicaya_error',name:'Errores de publicación',description:'Avisos cuando algo falla al publicar',importance:5},
 rec:{id:'publicaya',name:'Avisos de publicación',description:'Recordatorios de publicaciones programadas',importance:5}};
const nid=()=>Math.floor((Date.now()+Math.random()*1000)%2147483000);
const rid=e=>Math.abs(Number(e.id)%2147483000)||1;
const plName=p=>{try{return PL(p).name}catch{return String(p)}};
const REM='py_rem';
const getRem=()=>{try{return JSON.parse(localStorage.getItem(REM)||'[]')}catch{return[]}};
const setRem=l=>{try{localStorage.setItem(REM,JSON.stringify(l))}catch{}};

async function channels(){const ln=LN();if(!ln)return;
 for(const c of Object.values(CH)){try{await ln.createChannel({...c,visibility:1,vibration:true,lights:true,lightColor:'#7C93FF'})}catch{}}}

/* Permiso + canales (reemplaza a la versión de index.html, con la misma lógica) */
g.askNotifPerm=async function(){try{const ln=LN();
 if(ln){const p=await ln.checkPermissions();if(p.display!=='granted')await ln.requestPermissions();await channels();return}
 if('Notification' in window&&Notification.permission==='default')Notification.requestPermission()}catch{}};

/* Notificación inmediata (errores, publicado...) con icono, color y canal */
g.sysNotify=async function(title,body,kind){try{const ln=LN();
 if(ln){const p=await ln.checkPermissions();if(p.display!=='granted')return;
  const k=kind||(/fall|error|no se pudo|✕|⚠/i.test(String(title))?'err':'ok');
  await ln.schedule({notifications:[{id:nid(),title,body,largeBody:body,summaryText:'PublicaYa',channelId:CH[k].id,...ICON,extra:{kind:k}}]});return}
 if('Notification' in window&&Notification.permission==='granted'){
  const reg=navigator.serviceWorker&&await navigator.serviceWorker.getRegistration();
  if(reg)return reg.showNotification(title,{body,icon:'icons/icon-192.png',badge:'icons/icon-192.png'});
  new Notification(title,{body,icon:'icons/icon-192.png'})}}catch{}};

/* ---- Recordatorios de publicaciones programadas (suenan con la app cerrada) ---- */
async function cancelRem(ids){const ln=LN();if(!ln||!ids.length)return;try{await ln.cancel({notifications:ids.map(id=>({id}))})}catch{}}
async function syncReminders(list){const ln=LN();if(!ln)return;
 const want=new Map();(list||[]).forEach(e=>{if(e&&e.state!=='failed'&&Number(e.ts)>Date.now())want.set(rid(e),e)});
 const have=getRem();
 await cancelRem(have.filter(id=>!want.has(id)));
 const p=await ln.checkPermissions().catch(()=>({}));
 if(p.display!=='granted'){setRem([]);return}
 await channels();
 const add=[];
 want.forEach((e,id)=>{if(have.includes(id))return;
  const nets=[...new Set((e.targets||[]).map(t=>plName(t.pid)))].join(', ');
  const body='«'+String(e.name||'Tu publicación').slice(0,60)+'» estaba programada para ahora'+(nets?' ('+nets+')':'')+'. Ábrela para enviarla.';
  add.push({id,title:'PublicaYa · Hora de publicar',body,largeBody:body,summaryText:'PublicaYa',schedule:{at:new Date(Number(e.ts)+20000),allowWhileIdle:true},channelId:CH.rec.id,...ICON,extra:{kind:'sched',id:e.id}})});
 if(add.length)try{await ln.schedule({notifications:add})}catch{}
 setRem([...want.keys()])}

/* ---- Enganches: no cambian el comportamiento, solo agregan avisos ---- */
try{if(typeof social!=='undefined'&&social.saveSched){
 const s0=social.saveSched.bind(social);
 social.saveSched=function(list){const r=s0(list);try{syncReminders(list)}catch{}return r}}}catch{}

if(typeof g.runSched==='function'){            /* si la app ya está enviando esa publicación, el recordatorio sobra */
 const r0=g.runSched;
 g.runSched=function(id){try{const i=rid({id});cancelRem([i]);setRem(getRem().filter(x=>x!==i))}catch{}return r0.apply(this,arguments)}}

if(typeof g.addHist==='function'){              /* "Publicado" cuando la app está en segundo plano (varias redes = 1 aviso) */
 const a0=g.addHist;let q=[],tm=0;
 g.addHist=function(j){const r=a0.apply(this,arguments);
  try{if(document.hidden){q.push(j);clearTimeout(tm);tm=setTimeout(()=>{const l=q;q=[];if(!l.length)return;
   const nets=[...new Set(l.map(x=>plName(x.pid)))].join(', ');
   g.sysNotify('PublicaYa · ✓ Publicación enviada','Se publicó en '+nets+'.','ok')},2500)}}catch{}
  return r}}

/* Al tocar una notificación: ir a la pantalla correcta */
try{const ln=LN();if(ln&&ln.addListener)ln.addListener('localNotificationActionPerformed',e=>{
 try{const k=e&&e.notification&&e.notification.extra&&e.notification.extra.kind;
  S.tab=k==='ok'?'hist':'sched';if(typeof render==='function')render()}catch{}})}catch{}

/* Al abrir la app y al volver a ella: reordena los recordatorios con la lista real */
const resync=()=>{try{syncReminders(social.sched())}catch{}};
setTimeout(resync,3000);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')setTimeout(resync,800)});
g.PYNotify={syncReminders,channels};
})(window);
