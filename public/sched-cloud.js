/* PublicaYa · Programadas en segundo plano + notificaciones push (FCM).
   - PYSched: al programar, sube el video a Cloudflare R2 (r2-upload, igual que al publicar) y crea la fila en scheduled_posts
     con la clave de R2 en video_path y la hora en UTC. NUNCA usa Supabase Storage.
     La publica la función process-scheduled (cron de GitHub cada 5 min) aunque la app esté cerrada. Luego reconcilia el estado aquí.
     Si falla la subida a R2 o guardar la fila, se muestra el error exacto y NO se programa nada (no cae al modo local).
   - PYPush: en la app Android pide permiso, obtiene el token de FCM y lo guarda en device_tokens.
   Aquí NO hay ninguna clave: todo va con la sesión del usuario (RLS). X no se puede publicar en segundo plano: si se elige X, todo sigue como antes (con la app abierta). */
(function(g){'use strict';
const cfg=()=>g.PY_CONFIG||{},MAX=150*1024*1024,DAY=864e5,SERVER_PIDS=['youtube','tiktok','instagram','facebook'];
const live=()=>!!(g.Cloud&&Cloud.enabled&&Cloud.user&&Cloud.user());
const uid=()=>{try{return Cloud.user().id}catch{return null}};
const jget=k=>{try{return JSON.parse(localStorage.getItem(k)||'{}')}catch{return{}}};
async function token(){
 try{if(Cloud.token)return await Cloud.token()}catch{}
 try{const k=Object.keys(localStorage).find(x=>/^sb-.*-auth-token$/.test(x));return k?(JSON.parse(localStorage.getItem(k)).access_token||null):null}catch{return null}}
async function call(path,opt){
 const t=await token();if(!t)throw new Error('Sin sesión');
 const r=await fetch(cfg().SUPABASE_URL+path,Object.assign({},opt,{headers:Object.assign({Authorization:'Bearer '+t,apikey:cfg().SUPABASE_KEY},(opt&&opt.headers)||{})}));
 if(!r.ok){const x=await r.text().catch(()=>'');throw new Error('HTTP '+r.status+' '+x.slice(0,200))}
 return r}
const rest=(p,o)=>call('/rest/v1/'+p,Object.assign({},o,{headers:Object.assign({'Content-Type':'application/json'},(o&&o.headers)||{})}));
const ws=()=>{try{return S.ws}catch{return''}};
const fallback=m=>{try{g.toast(m+' Se publicará solo con la app abierta.','err')}catch{}return false};
/* id de la cuenta en el servidor (social_accounts) según los mapas que guardan youtube.js, tiktok.js y meta.js */
function accountId(pid,h,w){
 const key=pid==='youtube'?'py_yt':pid==='tiktok'?'py_tt':'py_meta',m=jget(key);
 return m[pid==='youtube'||pid==='tiktok'?w+'|'+h:w+'|'+pid+'|'+h]||null}
/* Subida a R2 con el mismo flujo de la app (r2-upload: sign → PUT → confirm). keep_hours alarga la vida del archivo hasta la hora programada. */
async function stage(file,keepHours){
 const a=await g.r2Api('r2-upload',{action:'sign',size:file.size,type:file.type||'video/mp4',name:file.name||'video.mp4'});
 await new Promise((ok,no)=>{const x=new XMLHttpRequest();x.open('PUT',a.url);x.setRequestHeader('Content-Type',a.content_type||'video/mp4');
  x.onload=()=>x.status>=200&&x.status<300?ok():no(new Error('R2 respondió '+x.status+' al subir el video.'));
  x.onerror=()=>no(new Error('Se cortó la conexión al subir el video a R2.'));x.send(file)});
 await g.r2Api('r2-upload',{action:'confirm',key:a.key,keep_hours:keepHours});
 return a.key}

const PYSched={
 /* ¿se puede programar en el servidor? Si no, avisa por qué y queda el modo de antes (con la app abierta). */
 can(md,tg,ts){
  if(!live())return false;
  if(!(md instanceof Blob)||!tg||!tg.length)return false;
  if(typeof g.r2Api!=='function')return fallback('No está disponible el almacenamiento temporal (R2).');
  if(tg.some(t=>!SERVER_PIDS.includes(t.pid)))return fallback('X no se puede publicar desde el servidor.');
  if(md.size>MAX)return fallback('El video pesa más de 150 MB.');
  if(ts&&ts>Date.now()+30*DAY)return fallback('Programar a más de 30 días no se puede en segundo plano.');
  const w=ws(),miss=tg.filter(t=>!accountId(t.pid,t.h,w));
  if(miss.length)return fallback('Falta identificar en el servidor la cuenta '+miss.map(t=>t.h).join(', ')+' (reconéctala).');
  return true},
 /* sube el video a R2 y crea la fila (hora en UTC). Devuelve {sid,key}. Si algo falla LANZA el error exacto (y limpia R2). */
 async create(o){
  const u=uid(),sid=crypto.randomUUID(),w=ws(),tx=v=>typeof v==='string'?{title:'',desc:v,tags:[]}:(v||{});
  const hours=Math.min(744,Math.max(24,Math.ceil((o.ts-Date.now())/36e5)+24));
  let key=null,step='Subida a R2';
  try{
   key=await stage(o.md,hours);step='Guardar la programación';
   const nets=o.tg.map(t=>({pid:t.pid,handle:t.h,account_id:accountId(t.pid,t.h,w),text:tx(o.texts[t.pid])})),first=tx(o.texts[o.tg[0].pid]);
   await rest('scheduled_posts',{method:'POST',headers:{Prefer:'return=minimal'},body:JSON.stringify({id:sid,user_id:u,workspace_id:w,video_path:key,title:String(first.title||o.nm||'Video').slice(0,200),description:String(first.desc||''),nets,scheduled_for:new Date(o.ts).toISOString(),status:'pending'})});
   return{sid,key}
  }catch(err){
   if(key)g.r2Api('r2-delete',{keys:[key]}).catch(()=>{});
   const e=new Error(step+': '+((err&&err.message)||'error desconocido'));e.cause=err;throw e}},
 /* alerta visible: aviso rojo + aviso persistente hasta que se cierre */
 alert(e){const m='No se programó la publicación. '+((e&&e.message)||'Error desconocido');try{g.toast(m,'err')}catch{}try{g.notify&&g.notify(m)}catch{}},
 async cancelRemote(sid,key){
  try{await rest('scheduled_posts?id=eq.'+sid,{method:'DELETE'})}catch{}
  if(key)try{await g.r2Api('r2-delete',{keys:[key]})}catch{}},
 cancel(localId){const e=social.sched().find(x=>x.id===localId);if(e&&e.sid&&live())PYSched.cancelRemote(e.sid,e.rkey)},
 /* sincroniza el estado de lo programado en el servidor con la lista local */
 async reconcile(){
  if(!live()||this.busy)return;const l=social.sched(),mine=l.filter(e=>e.sid);if(!mine.length)return;
  this.busy=true;
  try{
   const r=await rest('scheduled_posts?select=id,status,error_message&id=in.('+mine.map(e=>e.sid).join(',')+')'),rows=await r.json(),by=new Map(rows.map(x=>[x.id,x]));
   let ch=false,done=false,cur=social.sched();
   for(const e of mine){
    const x=by.get(e.sid),c=cur.find(y=>y.id===e.id);if(!c)continue;
    if(!x||x.status==='done'){cur=cur.filter(y=>y.id!==e.id);ch=true;if(x)done=true}
    else if(x.status==='failed'&&c.state!=='failed'){c.state='failed';c.errs=Object.fromEntries(c.targets.map(t=>[t.pid+'|'+t.h,x.error_message||'error']));ch=true}}
   if(ch){social.saveSched(cur);if(done&&g.PYHist)PYHist.pull();try{if(S.tab==='sched'||S.tab==='hist')render()}catch{}}
  }catch(e){console.warn('programadas:',e&&e.message)}
  finally{this.busy=false}}
};
g.PYSched=PYSched;
setTimeout(()=>PYSched.reconcile(),3000);
setInterval(()=>{if(!document.hidden)PYSched.reconcile()},60000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)PYSched.reconcile()});

/* ---------- Notificaciones push (FCM) en la app Android ---------- */
const PP=()=>g.Capacitor&&Capacitor.Plugins&&Capacitor.Plugins.PushNotifications;
const native=()=>{try{return !!(g.Capacitor&&Capacitor.isNativePlatform&&Capacitor.isNativePlatform())}catch{return false}};
let hooked=false,regFor=null,lastTok=null;
const pushOff=()=>{try{return localStorage.getItem('py_push')==='0'}catch{return false}};   /* interruptor del menú lateral */
async function saveTok(t){
 const u=uid();if(!u||!t)return;lastTok=t;if(pushOff())return;const k=u+'|'+t;if(localStorage.getItem('py_fcm')===k)return;
 try{await rest('device_tokens?on_conflict=user_id,fcm_token',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify({user_id:u,fcm_token:t,platform:'android',updated_at:new Date().toISOString()})});localStorage.setItem('py_fcm',k)}
 catch(e){console.warn('push token:',e&&e.message)}}
async function initPush(){
 const P=PP();if(!P||!native()||!live()||pushOff())return;const u=uid();if(regFor===u)return;
 try{
  let p=await P.checkPermissions();if(p.receive==='prompt'||p.receive==='prompt-with-rationale')p=await P.requestPermissions();
  if(p.receive!=='granted')return;
  if(!hooked){hooked=true;
   P.addListener('registration',t=>saveTok(t&&t.value));
   P.addListener('registrationError',e=>console.warn('push:',e&&e.error));
   P.addListener('pushNotificationReceived',n=>{try{g.toast((n.title?n.title+': ':'')+(n.body||''),'ok')}catch{}PYSched.reconcile()});
   P.addListener('pushNotificationActionPerformed',()=>PYSched.reconcile());
   try{await P.createChannel({id:'default',name:'Publicaciones',description:'Avisos de publicaciones programadas',importance:4,visibility:1,vibration:true})}catch{}}
  regFor=u;await P.register();if(lastTok)saveTok(lastTok)
 }catch(e){console.warn('push:',e&&e.message)}}
/* Token de ESTE dispositivo */
const curTok=()=>{if(lastTok)return lastTok;try{const v=localStorage.getItem('py_fcm')||'',i=v.indexOf('|');return i>0?v.slice(i+1):''}catch{return''}};
/* Quita ese token de device_tokens: el servidor deja de enviarle push. Lee la sesión de forma síncrona para poder llamarse justo antes de cerrar sesión. */
function dropTok(){
 const t=curTok(),u=uid();let jwt=null;
 try{const k=Object.keys(localStorage).find(x=>/^sb-.*-auth-token$/.test(x));jwt=k?(JSON.parse(localStorage.getItem(k)).access_token||null):null}catch{}
 try{localStorage.removeItem('py_fcm')}catch{}
 regFor=null;
 if(!t||!u||!jwt)return Promise.resolve();
 return fetch(cfg().SUPABASE_URL+'/rest/v1/device_tokens?user_id=eq.'+u+'&fcm_token=eq.'+encodeURIComponent(t),{method:'DELETE',keepalive:true,headers:{Authorization:'Bearer '+jwt,apikey:cfg().SUPABASE_KEY}}).catch(()=>{})}
g.PYPush={init:initPush,off:()=>dropTok(),on:async()=>{regFor=null;await initPush()}};
/* Al cerrar sesión (por cualquier vía que use authService.signOut) se borra el token: no llegan push de una cuenta cerrada */
try{if(typeof authService!=='undefined'&&authService.signOut){const _so=authService.signOut;authService.signOut=function(){dropTok();return _so.apply(authService,arguments)}}}catch{}
setInterval(()=>{if(regFor!==uid())initPush()},8000);
setTimeout(initPush,2500);
})(window);
