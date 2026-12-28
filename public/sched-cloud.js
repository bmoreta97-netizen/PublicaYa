/* PublicaYa · Programadas en segundo plano + notificaciones push (FCM).
   - PYSched: al programar, sube el video a Supabase Storage (media/<uid>/sched/<id>.mp4) y crea la fila en scheduled_posts (hora en UTC).
     La publica la función process-scheduled (cron de GitHub cada 5 min) aunque la app esté cerrada. Luego reconcilia el estado aquí.
   - PYPush: en la app Android pide permiso, obtiene el token de FCM y lo guarda en device_tokens.
   Aquí NO hay ninguna clave: todo va con la sesión del usuario (RLS). X no se puede publicar en segundo plano: si se elige X, todo sigue como antes (con la app abierta). */
(function(g){'use strict';
const cfg=()=>g.PY_CONFIG||{},MAX=50*1024*1024,SERVER_PIDS=['youtube','tiktok','instagram','facebook'];
const live=()=>!!(g.Cloud&&Cloud.enabled&&Cloud.user&&Cloud.user());
const uid=()=>{try{return Cloud.user().id}catch{return null}};
const jget=k=>{try{return JSON.parse(localStorage.getItem(k)||'{}')}catch{return{}}};
async function token(){
 try{if(Cloud.token)return await Cloud.token()}catch{}
 try{const k=Object.keys(localStorage).find(x=>/^sb-.*-auth-token$/.test(x));return k?(JSON.parse(localStorage.getItem(k)).access_token||null):null}catch{return null}}
async function call(path,opt){
 const t=await token();if(!t)throw new Error('Sin sesión');
 const r=await fetch(cfg().SUPABASE_URL+path,Object.assign({},opt,{headers:Object.assign({Authorization:'Bearer '+t,apikey:cfg().SUPABASE_KEY},(opt&&opt.headers)||{})}));
 if(!r.ok){const x=await r.text().catch(()=>'');throw new Error('HTTP '+r.status+' '+x.slice(0,160))}
 return r}
const rest=(p,o)=>call('/rest/v1/'+p,Object.assign({},o,{headers:Object.assign({'Content-Type':'application/json'},(o&&o.headers)||{})}));
const ws=()=>{try{return S.ws}catch{return''}};
/* id de la cuenta en el servidor (social_accounts) según los mapas que guardan youtube.js, tiktok.js y meta.js */
function accountId(pid,h,w){
 const key=pid==='youtube'?'py_yt':pid==='tiktok'?'py_tt':'py_meta',m=jget(key);
 return m[pid==='youtube'||pid==='tiktok'?w+'|'+h:w+'|'+pid+'|'+h]||null}

const PYSched={
 /* ¿se puede programar en el servidor? (si no, queda el modo de antes: con la app abierta) */
 can(md,tg){
  if(!live()||!(md instanceof Blob)||!tg||!tg.length)return false;
  if(tg.some(t=>!SERVER_PIDS.includes(t.pid)))return false;
  if(md.size>MAX){try{g.toast('El video pesa más de 50 MB: se publicará solo con la app abierta.','err')}catch{}return false}
  const w=ws();return tg.every(t=>!!accountId(t.pid,t.h,w))},
 /* sube el video y crea la fila; la hora va en UTC (toISOString). Si falla, vuelve al modo local. */
 async create(o){
  const u=uid(),sid=crypto.randomUUID(),path=u+'/sched/'+sid+'.mp4',w=ws();let up=false;
  try{
   const tx=v=>typeof v==='string'?{title:'',desc:v,tags:[]}:(v||{});
   const nets=o.tg.map(t=>({pid:t.pid,handle:t.h,account_id:accountId(t.pid,t.h,w),text:tx(o.texts[t.pid])}));
   await call('/storage/v1/object/media/'+path,{method:'POST',headers:{'Content-Type':o.md.type||'video/mp4'},body:o.md});up=true;
   const first=tx(o.texts[o.tg[0].pid]);
   await rest('scheduled_posts',{method:'POST',headers:{Prefer:'return=minimal'},body:JSON.stringify({id:sid,user_id:u,workspace_id:w,video_path:path,title:String(first.title||o.nm||'Video').slice(0,200),description:String(first.desc||''),nets,scheduled_for:new Date(o.ts).toISOString(),status:'pending'})});
   const l=social.sched(),e=l.find(x=>x.id===o.id);if(e){e.sid=sid;social.saveSched(l)}
   else await PYSched.cancelRemote(sid)   /* la cancelaron mientras subía */
  }catch(err){
   if(up)call('/storage/v1/object/media/'+path,{method:'DELETE'}).catch(()=>{});
   const l=social.sched(),e=l.find(x=>x.id===o.id);if(e){delete e.server;social.saveSched(l)}
   try{g.toast('No se pudo programar en el servidor ('+(err&&err.message||'error').slice(0,80)+'). Se publicará solo con la app abierta.','err')}catch{}}},
 async cancelRemote(sid){
  try{await rest('scheduled_posts?id=eq.'+sid,{method:'DELETE'})}catch{}
  try{await call('/storage/v1/object/media/'+uid()+'/sched/'+sid+'.mp4',{method:'DELETE'})}catch{}},
 cancel(localId){const e=social.sched().find(x=>x.id===localId);if(e&&e.sid&&live())PYSched.cancelRemote(e.sid)},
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
async function saveTok(t){
 const u=uid();if(!u||!t)return;lastTok=t;const k=u+'|'+t;if(localStorage.getItem('py_fcm')===k)return;
 try{await rest('device_tokens?on_conflict=user_id,fcm_token',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify({user_id:u,fcm_token:t,platform:'android',updated_at:new Date().toISOString()})});localStorage.setItem('py_fcm',k)}
 catch(e){console.warn('push token:',e&&e.message)}}
async function initPush(){
 const P=PP();if(!P||!native()||!live())return;const u=uid();if(regFor===u)return;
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
g.PYPush={init:initPush};
setInterval(()=>{if(regFor!==uid())initPush()},8000);
setTimeout(initPush,2500);
})(window);
