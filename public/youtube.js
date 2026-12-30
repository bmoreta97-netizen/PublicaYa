/* PublicaYa · YouTube real (Shorts).
   - Conectar: la app pide a Supabase la dirección de Google, el usuario autoriza en el navegador y vuelve a la app.
   - Subir: el video va a Supabase Storage y la función "youtube-upload" lo envía a YouTube con la API oficial.
   Aquí NO hay ninguna clave: el secreto de Google y los tokens viven solo en Supabase (Edge Functions → Secrets).
   Si algo falta, cada paso muestra un mensaje claro. Las demás redes siguen exactamente igual. */
(function(g){'use strict';
const MAXB=50*1024*1024,KEY='py_yt';
const cfg=()=>g.PY_CONFIG||{};
const live=()=>!!(g.Cloud&&Cloud.enabled&&Cloud.user&&Cloud.user());
const native=()=>{try{return !!(g.Capacitor&&Capacitor.isNativePlatform&&Capacitor.isNativePlatform())}catch{return false}};
const getMap=()=>{try{return JSON.parse(localStorage.getItem(KEY)||'{}')}catch{return{}}};
const setMap=m=>{try{localStorage.setItem(KEY,JSON.stringify(m))}catch{}};
class YtErr extends Error{constructor(code,msg){super(msg);this.code=code}}
const MSG={
 not_configured:'YouTube aún no está configurado en el servidor (faltan secretos en Supabase). Mira docs/YOUTUBE.md.',
 no_session:'Tu sesión venció. Cierra sesión, entra otra vez e inténtalo de nuevo.',
 denied:'Cancelaste el permiso de Google. Vuelve a intentarlo y pulsa «Permitir».',
 scope_missing:'Debes marcar el permiso «Subir videos a YouTube» al conectar.',
 scope_force_ssl:'En la pantalla de Google marca TODOS los permisos de YouTube (incluido «Administrar tu cuenta de YouTube»). Sin ese permiso no se puede comentar ni borrar videos. Vuelve a pulsar «Conectar».',
 auth_expired:'Google cerró el acceso a tu cuenta. Desconéctala y vuelve a conectarla.',
 quota_exceeded:'Se agotó el cupo diario de la API de YouTube. Inténtalo mañana.',
 upload_limit:'Tu canal llegó al límite de subidas de hoy. Inténtalo mañana.',
 no_channel:'Esa cuenta de Google no tiene canal de YouTube. Créalo en youtube.com y vuelve a conectar.',
 plan_limit:'El plan Free permite 1 cuenta por red. Con Pro puedes conectar varias.',
 bad_state:'La conexión venció o no es válida. Pulsa «Conectar» otra vez.',
 bad_return:'La dirección de retorno no está permitida en el servidor (secreto ALLOWED_RETURNS). Mira docs/YOUTUBE.md.',
 db_setup:'Falta preparar la base de datos: ejecuta supabase/03-youtube.sql en Supabase.',
 not_deployed:'Las funciones de YouTube no están desplegadas en Supabase. Mira docs/YOUTUBE.md (paso 5).',
 offline:'Sin conexión. Revisa tu internet e inténtalo otra vez.',
 no_account:'Esa cuenta de YouTube ya no está conectada. Conéctala de nuevo.',
 account_in_use:'Esa cuenta de YouTube ya está vinculada a otro usuario de PublicaYa. Desvincúlala allí primero o conecta otra cuenta.',
 file_missing:'El video no llegó al servidor. Vuelve a intentarlo.',
 forbidden:'YouTube rechazó la subida (permisos o proyecto de Google sin verificar).',
 scope_stats:'Para ver las visualizaciones y me gustas reales de YouTube, desconecta y vuelve a conectar tu cuenta (se pide un permiso nuevo de solo lectura).'};
const say=(c,d)=>MSG[c]||d||('No se pudo completar con YouTube ('+c+').');

/* sesión del usuario (para llamar a las funciones de Supabase) */
async function token(){
 try{if(Cloud.token)return await Cloud.token()}catch{}
 try{const k=Object.keys(localStorage).find(x=>/^sb-.*-auth-token$/.test(x));return k?(JSON.parse(localStorage.getItem(k)).access_token||null):null}catch{return null}}

async function api(name,body){
 const t=await token();if(!t)throw new YtErr('no_session',MSG.no_session);
 let res;
 try{res=await fetch(cfg().SUPABASE_URL+'/functions/v1/'+name,{method:'POST',headers:{Authorization:'Bearer '+t,apikey:cfg().SUPABASE_KEY,'Content-Type':'application/json'},body:JSON.stringify(body||{})})}
 catch{throw new YtErr('offline',MSG.offline)}
 let j=null;try{j=await res.json()}catch{}
 if(res.status===404&&(!j||typeof j.code!=='string'))throw new YtErr('not_deployed',MSG.not_deployed);
 if(!res.ok||!j||j.ok===false){const c=(j&&typeof j.code==='string')?j.code:'http_'+res.status;throw new YtErr(c,(j&&j.message)||say(c))}
 return j}

async function openExternal(url){
 const P=g.Capacitor&&Capacitor.Plugins;
 if(P&&P.Browser&&P.Browser.open){await P.Browser.open({url});return}
 if(!g.open(url,'_blank'))location.href=url}   /* Google no permite el login dentro de un WebView: se abre el navegador */

let PENDING=0;
/* ---------- conectar ---------- */
async function connect(){
 try{
  toast('Abriendo Google…');
  const ret=native()?'publicaya://auth':location.href.split('#')[0].split('?')[0];
  const j=await api('youtube-connect',{app_ws:S.ws,ret});
  PENDING=Date.now();await openExternal(j.url)}
 catch(e){toast(e.message,'err')}}

/* vuelve de Google: publicaya://auth?yt=ok&handle=...  (o ?yt=err&code=...) */
async function back(url){
 let q;try{q=new URL(String(url).replace(/^publicaya:\/\//,'https://app.local/')).searchParams}catch{return false}
 const st=q.get('yt');if(!st)return false;
 PENDING=0;
 if(st==='ok'){await sync();toast('✓ YouTube conectado: '+(q.get('handle')||''),'ok')}
 else{const c=q.get('code')||'error';toast(say(c,'No se pudo conectar YouTube ('+c+').'),'err')}
 S.tab='acc';if(typeof closeModal==='function')closeModal();render();return true}

/* trae del servidor las cuentas REALES y las refleja en la pestaña Cuentas */
async function sync(){
 if(!live())return 0;
 try{
  const j=await api('youtube-accounts'),m={},a=social.acc(),ids=social.wsList().map(w=>w.id);
  (j.accounts||[]).forEach(r=>{const ws=ids.includes(r.app_ws)?r.app_ws:ids[0],l=((a[ws]||={}).youtube||=[]);if(!l.includes(r.handle))l.push(r.handle);m[ws+'|'+r.handle]=r.id});
  store.set('py_acc',a);setMap(m);return Object.keys(m).length}
 catch(e){return Object.keys(getMap()).length}}   /* sin red o sin funciones: se queda lo último guardado */

/* ---------- subir ---------- */
const UPLOADED=new WeakMap();
function toStorage(file,onPct){
 return new Promise(async(res,rej)=>{
  const t=await token(),u=Cloud.user();
  if(!t||!u)return rej(new YtErr('no_session',MSG.no_session));
  const safe=String(file.name||'video.mp4').replace(/[^\w.\-]+/g,'_').slice(-60),path=u.id+'/yt/'+Date.now()+'-'+safe,fd=new FormData(),x=new XMLHttpRequest();
  fd.append('cacheControl','3600');fd.append('',file,safe);
  x.open('POST',cfg().SUPABASE_URL+'/storage/v1/object/media/'+path);
  x.setRequestHeader('Authorization','Bearer '+t);x.setRequestHeader('apikey',cfg().SUPABASE_KEY);
  x.upload.onprogress=e=>{if(e.lengthComputable)onPct(Math.min(85,Math.round(e.loaded/e.total*85)))};
  x.onload=()=>{if(x.status>=200&&x.status<300)return res(path);
   let m='';try{m=JSON.parse(x.responseText).message||''}catch{}
   if(x.status===413||/exceed|too large|maximum/i.test(m))return rej(new YtErr('too_big','El video es más grande de lo que permite el servidor (50 MB). Comprímelo o usa uno más corto.'));
   if(/bucket not found/i.test(m))return rej(new YtErr('db_setup','Falta el almacenamiento «media» en Supabase (ejecuta supabase/schema.sql).'));
   if(x.status===401||x.status===403)return rej(new YtErr('no_session',MSG.no_session));
   rej(new YtErr('upload_failed','No se pudo subir el video al servidor ('+x.status+(m?': '+m:'')+').'))};
  x.onerror=()=>rej(new YtErr('offline','Se cortó la conexión al subir el video. Inténtalo otra vez.'));
  x.send(fd)})}

function accountId(handle){
 const m=getMap(),keys=Object.keys(m);
 if(handle){const k=keys.find(k=>k===S.ws+'|'+handle)||keys.find(k=>k.endsWith('|'+handle));if(k)return m[k]}
 else if(keys.length===1)return m[keys[0]];
 return null}

async function upload(media,text,onPct,handle){
 const id=accountId(handle);
 if(!id)throw new YtErr('not_real','Esta cuenta de YouTube es de prueba (no está conectada con Google). Desconéctala y pulsa «Conectar» para subir videos reales.');
 if(Array.isArray(media))throw new YtErr('video_only','YouTube Shorts solo admite video, no imágenes.');
 if(!media||typeof media.size!=='number')throw new YtErr('file_missing','El archivo de esta publicación ya no está disponible (la app se cerró). Créala de nuevo.');
 if(!media.r2Key&&media.size>MAXB)throw new YtErr('too_big','El video pesa '+(media.size/1048576).toFixed(0)+' MB y el máximo actual es 50 MB. Comprímelo o usa uno más corto.');
 if(typeof S!=='undefined'&&S.meta&&S.meta.d>180)toast('Dura más de 3 min: YouTube lo publicará como video normal, no como Short.');
 const r2=media.r2Key||null;   /* con R2 (index.html ya lo subió y lo borrará con r2-delete cuando todas las redes terminen) no se duplica la subida a Supabase Storage */
 let path=r2?null:UPLOADED.get(media);
 if(!r2&&!path){path=await toStorage(media,onPct);UPLOADED.set(media,path)}   /* si hay reintento no se vuelve a subir */
 onPct(88);
 const t=text||{},tags=String(t.tags||'').split(/\s+/).filter(x=>/^#\w/.test(x)).map(x=>x.slice(1));
 const j=await api('youtube-upload',{account_id:id,...(r2?{r2_key:r2}:{path}),title:(t.title||String(media.name||'Video').replace(/\.[^.]+$/,'')).slice(0,100),description:[t.desc,t.tags].filter(Boolean).join('\n\n'),tags,privacy:cfg().YT_PRIVACY||'private',shorts:true});
 UPLOADED.delete(media);onPct(100);
 if(j.note)toast(j.note);
 return{url:j.url,video_id:j.video_id||null}}

/* ---------- enganches (las demás redes no se tocan) ---------- */
const pub0=social.publish.bind(social);
social.publish=function(media,p,text,onPct,attempt,handle){
 if(!p||p.id!=='youtube'||!live())return pub0(media,p,text,onPct,attempt);
 return upload(media,text,onPct||(()=>{}),handle)};

const dis0=social.disconnect.bind(social);
social.disconnect=function(ws,pid,h){
 if(pid==='youtube'){const m=getMap(),k=ws+'|'+h,id=m[k];if(id){delete m[k];setMap(m);api('youtube-disconnect',{account_id:id}).catch(e=>toast(e.message,'err'))}}
 return dis0(ws,pid,h)};

const cm0=g.connectModal;
g.connectModal=function(pid){if(pid==='youtube'&&live()){connect();return}return cm0.apply(this,arguments)};

const ol0=g.onLink;
g.onLink=function(url){if(/[?&]yt=/.test(String(url||'')))return back(url);return ol0.apply(this,arguments)};

/* ---------- al abrir la app ---------- */
function whenReady(fn,t=15000){const t0=Date.now(),i=setInterval(()=>{if(live()){clearInterval(i);fn()}else if(Date.now()-t0>t)clearInterval(i)},400)}
whenReady(()=>{
 if(/[?&]yt=/.test(location.search)){const u=location.href;history.replaceState(null,'',location.pathname);back(u)}
 else sync().then(()=>{if(typeof render==='function')render()})});
document.addEventListener('visibilitychange',async()=>{
 if(document.visibilityState!=='visible'||!PENDING||Date.now()-PENDING>6e5)return;
 const n0=Object.keys(getMap()).length,n1=await sync();
 if(n1>n0){PENDING=0;toast('✓ YouTube conectado','ok');S.tab='acc';render()}});
/* ---------- estadísticas reales (viewCount / likeCount) para Historial y métricas ---------- */
/* items: [{id:'idDelVideo',handle:'cuenta'}] → {items:{idDelVideo:{views,likes}},missing:[ids],err:YtErr|null} */
async function stats(items){
 const by={},out={},miss=[];let err=null;
 (items||[]).forEach(x=>{const a=accountId(x.handle);if(!a){err=err||new YtErr('not_real',MSG.not_real||'Esta cuenta de YouTube no está conectada con Google.');return}(by[a]||=[]).push(x.id)});
 for(const a of Object.keys(by))for(let i=0;i<by[a].length;i+=50){
  try{const j=await api('youtube-stats',{account_id:a,ids:by[a].slice(i,i+50)});Object.assign(out,j.items||{});(j.missing||[]).forEach(m=>miss.push(m))}
  catch(e){err=e}}
 return{items:out,missing:miss,err}}

/* ---------- borrar un video de YouTube (función youtube-delete → videos.delete) ---------- */
/* Devuelve {ok:true,deleted:true} o {ok:true,deleted:false,already:true} (ya no existía en YouTube).
   Si la cuenta no tiene el permiso de borrado lanza YtErr('scope_missing') con el aviso para desconectar y volver a conectar. */
async function remove(id){
 if(!live())throw new YtErr('no_session',MSG.no_session);
 if(!/^[\w-]{11}$/.test(String(id||'')))throw new YtErr('bad_request','No se encontró el identificador real del video de YouTube.');
 return api('youtube-delete',{id})}

/* ---------- primer comentario (función youtube-comment; llamada aparte: si falla, el video ya está publicado) ---------- */
async function comment(videoId,text){
 const t=String(text||'').trim();
 if(!t||!/^[\w-]{11}$/.test(String(videoId||'')))return{ok:true,skipped:true};
 return api('youtube-comment',{video_id:videoId,text:t})}

g.PYYouTube={connect,sync,upload,stats,remove,comment};
})(window);
