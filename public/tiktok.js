/* PublicaYa · TikTok real (Content Posting API).
   - Conectar: la app pide a Supabase la dirección de TikTok, el usuario autoriza en el navegador y vuelve a la app (publicaya://auth?tt=ok).
   - Subir: el video va a Supabase Storage y la función "tiktok-upload" lo envía a TikTok (FILE_UPLOAD) y borra el archivo temporal.
   Aquí NO hay ninguna clave: el secreto de TikTok y los tokens viven solo en Supabase (Edge Functions → Secrets).
   Se carga DESPUÉS de youtube.js y solo actúa sobre TikTok: YouTube, X y las demás redes siguen exactamente igual. */
(function(g){'use strict';
const MAXB=50*1024*1024,KEY='py_tt';
const cfg=()=>g.PY_CONFIG||{};
const live=()=>!!(g.Cloud&&Cloud.enabled&&Cloud.user&&Cloud.user());
const native=()=>{try{return !!(g.Capacitor&&Capacitor.isNativePlatform&&Capacitor.isNativePlatform())}catch{return false}};
const getMap=()=>{try{return JSON.parse(localStorage.getItem(KEY)||'{}')}catch{return{}}};
const setMap=m=>{try{localStorage.setItem(KEY,JSON.stringify(m))}catch{}};
class TtErr extends Error{constructor(code,msg){super(msg);this.code=code}}
const MSG={
 not_configured:'TikTok aún no está configurado en el servidor (faltan secretos en Supabase).',
 no_session:'Tu sesión venció. Cierra sesión, entra otra vez e inténtalo de nuevo.',
 denied:'Cancelaste el permiso de TikTok. Vuelve a intentarlo y pulsa «Autorizar».',
 scope_missing:'Falta un permiso de TikTok. Desconecta y vuelve a conectar la cuenta marcando todos los permisos.',
 auth_expired:'TikTok cerró el acceso a tu cuenta. Desconéctala y vuelve a conectarla.',
 plan_limit:'El plan Free permite 1 cuenta por red. Con Pro puedes conectar varias.',
 bad_state:'La conexión venció o no es válida. Pulsa «Conectar» otra vez.',
 bad_return:'La dirección de retorno no está permitida en el servidor (secreto ALLOWED_RETURNS).',
 db_setup:'Falta preparar la base de datos: ejecuta supabase/03-youtube.sql en Supabase.',
 not_deployed:'Las funciones de TikTok no están desplegadas en Supabase. Ejecuta el workflow «Desplegar funciones de Supabase».',
 offline:'Sin conexión con el servidor: no se pudo llegar a Supabase desde este teléfono. Revisa tu internet o VPN e inténtalo otra vez.',
 no_account:'Esa cuenta de TikTok ya no está conectada. Conéctala de nuevo.',
 account_in_use:'Esa cuenta de TikTok ya está vinculada a otro usuario de PublicaYa. Desvincúlala allí primero o conecta otra cuenta.',
 file_missing:'El video no llegó al servidor. Vuelve a intentarlo.',
 private_only:'En modo de prueba TikTok solo deja publicar a cuentas PRIVADAS. En TikTok: Perfil → Ajustes y privacidad → Privacidad → Cuenta privada.',
 rate_limit:'TikTok limitó las solicitudes por ahora. Espera unos minutos e inténtalo otra vez.',
 daily_limit:'Esta cuenta llegó al límite de publicaciones de hoy en TikTok. Inténtalo mañana.',
 bad_video:'TikTok no aceptó el video. Usa MP4 (H.264 + AAC).',
 scope_stats:'Para ver las visualizaciones, los me gusta y los comentarios de TikTok, desconecta y vuelve a conectar tu cuenta (se pide un permiso nuevo de solo lectura).',
 not_real:'Esta cuenta de TikTok no está conectada con TikTok. Desconéctala y pulsa «Conectar» para ver cifras reales.'};
const say=(c,d)=>MSG[c]||d||('No se pudo completar con TikTok ('+c+').');

async function token(){
 try{if(Cloud.token)return await Cloud.token()}catch{}
 try{const k=Object.keys(localStorage).find(x=>/^sb-.*-auth-token$/.test(x));return k?(JSON.parse(localStorage.getItem(k)).access_token||null):null}catch{return null}}

/* ¿Llega el teléfono a Supabase? Un GET "no-cors" devuelve una respuesta opaca si el servidor contesta (con cualquier código) y falla SOLO si no hay red.
   Es mucho más fiable que navigator.onLine, que en Android WebView a veces dice false teniendo internet. */
async function reachable(name){
 const ac=typeof AbortController!=='undefined'?new AbortController():null,tm=setTimeout(()=>{try{ac&&ac.abort()}catch{}},7000);
 try{await fetch(cfg().SUPABASE_URL+'/functions/v1/'+name,{method:'GET',mode:'no-cors',cache:'no-store',signal:ac?ac.signal:undefined});return true}
 catch{return false}finally{clearTimeout(tm)}}
const why=e=>String((e&&e.message)||e||'sin detalle');

async function api(name,body){
 const t=await token();if(!t)throw new TtErr('no_session',MSG.no_session);
 let res;
 try{res=await fetch(cfg().SUPABASE_URL+'/functions/v1/'+name,{method:'POST',headers:{Authorization:'Bearer '+t,apikey:cfg().SUPABASE_KEY,'Content-Type':'application/json'},body:JSON.stringify(body||{})})}
 catch(e){
  /* El fetch falló sin respuesta HTTP. NO se asume "sin internet": se comprueba de verdad si Supabase es alcanzable. */
  if(!(await reachable(name)))throw new TtErr('offline',MSG.offline+' ('+why(e)+')');
  /* Hay red y el servidor contesta, pero el navegador bloqueó la respuesta (casi siempre CORS): la función no está desplegada o falló al arrancar y Supabase respondió sin cabeceras CORS. */
  throw new TtErr('unreachable','La función «'+name+'» de Supabase respondió, pero el navegador bloqueó la respuesta ('+why(e)+'). Suele significar que no está desplegada o que falló al arrancar: despliégala en GitHub → Actions → «Desplegar funciones de Supabase» y revisa sus registros en Supabase → Edge Functions → '+name+' → Logs.')}
 let raw='',j=null;try{raw=await res.text();j=raw?JSON.parse(raw):null}catch{}
 if(res.status===404&&(!j||typeof j.code!=='string'||j.code==='NOT_FOUND'))throw new TtErr('not_deployed',MSG.not_deployed);
 if(!res.ok||!j||j.ok===false){const c=(j&&typeof j.code==='string')?j.code:'http_'+res.status;throw new TtErr(c,(j&&j.message)||MSG[c]||('Supabase respondió con error HTTP '+res.status+(raw&&!j?': '+raw.trim().slice(0,200):'')))}   /* el error REAL del servidor, no un mensaje genérico */
 return j}

async function openExternal(url){
 const P=g.Capacitor&&Capacitor.Plugins;
 if(P&&P.Browser&&P.Browser.open){await P.Browser.open({url});return}
 if(!g.open(url,'_blank'))location.href=url}

let PENDING=0;
/* ---------- conectar ---------- */
async function connect(){
 try{
  toast('Abriendo TikTok…');
  const ret=native()?'publicaya://auth':location.href.split('#')[0].split('?')[0];
  const j=await api('tiktok-connect',{app_ws:S.ws,ret});
  PENDING=Date.now();await openExternal(j.url)}
 catch(e){toast(e.message,'err')}}

/* vuelve de TikTok: publicaya://auth?tt=ok&handle=...  (o ?tt=err&code=...) */
async function back(url){
 let q;try{q=new URL(String(url).replace(/^publicaya:\/\//,'https://app.local/')).searchParams}catch{return false}
 const st=q.get('tt');if(!st)return false;
 PENDING=0;
 if(st==='ok'){await sync();toast('✓ TikTok conectado','ok')}
 else{const c=q.get('code')||'error';toast(say(c,'No se pudo conectar TikTok ('+c+').'),'err')}
 S.tab='acc';if(typeof closeModal==='function')closeModal();render();return true}

/* trae del servidor las cuentas REALES y las refleja en la pestaña Cuentas */
async function sync(){
 if(!live())return 0;
 try{
  const j=await api('tiktok-accounts'),m={},a=social.acc(),ids=social.wsList().map(w=>w.id);
  (j.accounts||[]).forEach(r=>{const ws=ids.includes(r.app_ws)?r.app_ws:ids[0],l=((a[ws]||={}).tiktok||=[]);if(!l.includes(r.handle))l.push(r.handle);m[ws+'|'+r.handle]=r.id});
  store.set('py_acc',a);setMap(m);return Object.keys(m).length}
 catch(e){return Object.keys(getMap()).length}}

/* ---------- subir ---------- */
function toStorage(file,onPct){
 return new Promise(async(res,rej)=>{
  const t=await token(),u=Cloud.user();
  if(!t||!u)return rej(new TtErr('no_session',MSG.no_session));
  const safe=String(file.name||'video.mp4').replace(/[^\w.\-]+/g,'_').slice(-60),path=u.id+'/tt/'+Date.now()+'-'+safe,fd=new FormData(),x=new XMLHttpRequest();
  fd.append('cacheControl','3600');fd.append('',file,safe);
  x.open('POST',cfg().SUPABASE_URL+'/storage/v1/object/media/'+path);
  x.setRequestHeader('Authorization','Bearer '+t);x.setRequestHeader('apikey',cfg().SUPABASE_KEY);
  x.upload.onprogress=e=>{if(e.lengthComputable)onPct(Math.min(85,Math.round(e.loaded/e.total*85)))};
  x.onload=()=>{if(x.status>=200&&x.status<300)return res(path);
   let m='';try{m=JSON.parse(x.responseText).message||''}catch{}
   if(x.status===413||/exceed|too large|maximum/i.test(m))return rej(new TtErr('too_big','El video es más grande de lo que permite el servidor (50 MB). Comprímelo o usa uno más corto.'));
   if(/bucket not found/i.test(m))return rej(new TtErr('db_setup','Falta el almacenamiento «media» en Supabase (ejecuta supabase/schema.sql).'));
   if(x.status===401||x.status===403)return rej(new TtErr('no_session',MSG.no_session));
   rej(new TtErr('upload_failed','No se pudo subir el video al servidor ('+x.status+(m?': '+m:'')+').'))};
  x.onerror=()=>rej(new TtErr('offline','Se cortó la conexión al subir el video. Inténtalo otra vez.'));
  x.send(fd)})}

/* La app no pasa la cuenta al publicar: se toma la del trabajo en curso (cada trabajo reclama una cuenta distinta) */
const CLAIM=new Set();
function claimJob(){const j=(S.jobs||[]).find(x=>x.pid==='tiktok'&&x.st==='run'&&!CLAIM.has(x));if(j)CLAIM.add(j);return j||null}
function accountId(handle){
 const m=getMap(),keys=Object.keys(m);
 if(handle){const k=keys.find(k=>k===S.ws+'|'+handle)||keys.find(k=>k.endsWith('|'+handle));if(k)return m[k]}
 else if(keys.length)return m[keys.find(k=>k.startsWith(S.ws+'|'))||keys[0]];
 return null}

async function upload(media,text,onPct,handle){
 const job=handle?null:claimJob();
 try{
  const id=accountId(handle||(job&&job.h));
  if(!id)throw new TtErr('not_real','Esta cuenta de TikTok es de prueba (no está conectada con TikTok). Desconéctala y pulsa «Conectar» para publicar videos reales.');
  if(Array.isArray(media))throw new TtErr('video_only','TikTok solo admite video por ahora, no imágenes.');
  if(!media||typeof media.size!=='number')throw new TtErr('file_missing','El archivo de esta publicación ya no está disponible (la app se cerró). Créala de nuevo.');
  if(!media.r2Key&&media.size>MAXB)throw new TtErr('too_big','El video pesa '+(media.size/1048576).toFixed(0)+' MB y el máximo actual es 50 MB. Comprímelo o usa uno más corto.');
  const r2=media.r2Key||null,path=r2?null:await toStorage(media,onPct);   /* sin R2 el servidor borra este archivo al terminar; con R2 lo borra la app (r2-delete) cuando todas las redes terminan */
  onPct(88);
  const t=text||{},caption=[t.title,t.desc,t.tags].filter(Boolean).join('\n\n')||String(media.name||'').replace(/\.[^.]+$/,'');
  const j=await api('tiktok-upload',{account_id:id,...(r2?{r2_key:r2}:{path}),title:caption.slice(0,2200),privacy:cfg().TT_PRIVACY||'SELF_ONLY'});
  onPct(100);
  if(j.note)toast(j.note);
  return{url:j.url,video_id:j.publish_id||null}}
 finally{if(job)CLAIM.delete(job)}}

/* ---------- enganches (las demás redes no se tocan) ---------- */
const pub1=social.publish.bind(social);   /* ya incluye el enganche de YouTube */
social.publish=function(media,p,text,onPct,attempt,handle){
 if(!p||p.id!=='tiktok'||!live())return pub1.apply(this,arguments);
 return upload(media,text,onPct||(()=>{}),handle)};

const dis1=social.disconnect.bind(social);
social.disconnect=function(ws,pid,h){
 if(pid==='tiktok'){const m=getMap(),k=ws+'|'+h,id=m[k];if(id){delete m[k];setMap(m);api('tiktok-disconnect',{account_id:id}).catch(e=>toast(e.message,'err'))}}
 return dis1(ws,pid,h)};

const cm1=g.connectModal;
g.connectModal=function(pid){if(pid==='tiktok'&&live()){connect();return}return cm1.apply(this,arguments)};

const ol1=g.onLink;
g.onLink=function(url){if(/[?&]tt=/.test(String(url||'')))return back(url);return ol1.apply(this,arguments)};

/* ---------- al abrir la app ---------- */
function whenReady(fn,t=15000){const t0=Date.now(),i=setInterval(()=>{if(live()){clearInterval(i);fn()}else if(Date.now()-t0>t)clearInterval(i)},400)}
whenReady(()=>{
 if(/[?&]tt=/.test(location.search)){const u=location.href;history.replaceState(null,'',location.pathname);back(u)}
 else sync().then(()=>{if(typeof render==='function')render()})});
document.addEventListener('visibilitychange',async()=>{
 if(document.visibilityState!=='visible'||!PENDING||Date.now()-PENDING>6e5)return;
 const n0=Object.keys(getMap()).length,n1=await sync();
 if(n1>n0){PENDING=0;toast('✓ TikTok conectado','ok');S.tab='acc';render()}});

/* ---------- estadísticas reales (view_count / like_count / comment_count) para Historial y métricas ---------- */
/* items: [{k,ts,title,vid,handle}] → {items:{k:{video_id,views,likes,comments,shares,url}},missing:[k],err:TtErr|null}
   TikTok solo comparte las cifras de videos PÚBLICOS: en Sandbox (todo privado) los videos salen en «missing». */
async function stats(items){
 const by={},out={},miss=[];let err=null;
 (items||[]).forEach(x=>{const a=accountId(x.handle);if(!a){err=err||new TtErr('not_real',MSG.not_real);miss.push(x.k);return}(by[a]||=[]).push({k:x.k,ts:x.ts,title:x.title,vid:x.vid})});
 for(const a of Object.keys(by))for(let i=0;i<by[a].length;i+=50){
  const part=by[a].slice(i,i+50);
  try{const j=await api('tiktok-stats',{account_id:a,items:part});Object.assign(out,j.items||{});(j.missing||[]).forEach(m=>miss.push(m))}
  catch(e){err=e;part.forEach(x=>miss.push(x.k))}}
 return{items:out,missing:miss,err}}

g.PYTikTok={connect,sync,upload,stats};
})(window);
