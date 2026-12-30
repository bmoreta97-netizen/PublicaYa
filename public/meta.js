/* PublicaYa · Meta real (Instagram Reels + Facebook Páginas).
   - Conectar: la app pide a Supabase la dirección de Facebook Login for Business (meta-auth), el usuario autoriza en el navegador
     y vuelve a la app (publicaya://auth?meta=ok&fb=1&ig=1  o  ?meta=err&code=...).
   - Publicar: el video ya está en R2 (media.r2Key) y la función "meta-publish" lo envía a Instagram y/o Facebook.
   Aquí NO hay ninguna clave: el secreto de Meta y los tokens viven solo en Supabase (Edge Functions → Secrets).
   Se carga DESPUÉS de tiktok.js y solo actúa sobre Instagram y Facebook: YouTube, TikTok, X siguen exactamente igual. */
(function(g){'use strict';
const KEY='py_meta',META=['instagram','facebook'],isMeta=p=>META.includes(p);
const cfg=()=>g.PY_CONFIG||{};
const live=()=>!!(g.Cloud&&Cloud.enabled&&Cloud.user&&Cloud.user());
const native=()=>{try{return !!(g.Capacitor&&Capacitor.isNativePlatform&&Capacitor.isNativePlatform())}catch{return false}};
const getMap=()=>{try{return JSON.parse(localStorage.getItem(KEY)||'{}')}catch{return{}}};
const setMap=m=>{try{localStorage.setItem(KEY,JSON.stringify(m))}catch{}};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
class MtErr extends Error{constructor(code,msg){super(msg);this.code=code}}
const MSG={
 not_configured:'Meta aún no está configurado en el servidor (faltan secretos en Supabase).',
 no_session:'Tu sesión venció. Cierra sesión, entra otra vez e inténtalo de nuevo.',
 denied:'Cancelaste el permiso de Meta. Vuelve a intentarlo y acepta los permisos.',
 bad_state:'La conexión venció o no es válida. Pulsa «Conectar» otra vez.',
 bad_return:'La dirección de retorno no está permitida en el servidor (secreto ALLOWED_RETURNS).',
 no_pages:'No encontramos Páginas de Facebook en tu cuenta. Crea o elige una Página y, para Instagram, vincúlale una cuenta profesional.',
 plan_limit:'El plan Free permite 1 cuenta por red. Con Pro puedes conectar varias.',
 no_workspace:'No se encontró tu espacio de trabajo en el servidor. Cierra sesión y entra otra vez.',
 nothing_saved:'No se pudo guardar ninguna cuenta. Inténtalo otra vez.',
 meta_error:'Meta rechazó la solicitud. Inténtalo otra vez en unos minutos.',
 auth_expired:'Meta cerró el acceso a esta cuenta. Desconéctala y vuelve a conectarla.',
 not_connected:'No hay una cuenta de Instagram o Facebook conectada para publicar. Conéctala en la pestaña Cuentas.',
 account_in_use:'Esa cuenta de Instagram o Facebook ya está vinculada a otro usuario de PublicaYa. Desvincúlala allí primero o conecta otra.',
 timeout:'Meta sigue procesando el video. Revisa tu perfil o Página en unos minutos antes de reintentar (puede que ya se haya publicado).',
 not_deployed:'Las funciones de Meta no están desplegadas en Supabase. Ejecuta el workflow «Desplegar funciones de Supabase».',
 offline:'Sin conexión con el servidor. Revisa tu internet o VPN e inténtalo otra vez.',
 not_real:'Esta cuenta es de prueba (no está conectada con Meta). Desconéctala y pulsa «Conectar» para publicar de verdad.',
 video_only:'Instagram y Facebook solo admiten video (Reels) por ahora, no imágenes.',
 no_r2:'El video no está listo en el servidor (almacenamiento temporal desactivado o la app se cerró). Créala de nuevo.',
 multi_account:'Por ahora solo se puede publicar en una cuenta por red de Meta en cada publicación.',
 partial_or_failed:'Meta no pudo publicar en esta red.',
 error:'No se pudo completar con Meta. Inténtalo otra vez.'};
const say=(c,d)=>(c==='meta_error'&&d)?d:(MSG[c]||d||('No se pudo completar con Meta ('+c+').'));

async function token(){
 try{if(Cloud.token)return await Cloud.token()}catch{}
 try{const k=Object.keys(localStorage).find(x=>/^sb-.*-auth-token$/.test(x));return k?(JSON.parse(localStorage.getItem(k)).access_token||null):null}catch{return null}}

/* Llama a una función de Supabase. Devuelve el JSON aun con ok:false si trae "results" (meta-publish responde 207 con el detalle por red). */
async function api(name,body){
 const t=await token();if(!t)throw new MtErr('no_session',MSG.no_session);
 let res;
 try{res=await fetch(cfg().SUPABASE_URL+'/functions/v1/'+name,{method:'POST',headers:{Authorization:'Bearer '+t,apikey:cfg().SUPABASE_KEY,'Content-Type':'application/json'},body:JSON.stringify(body||{})})}
 catch(e){throw new MtErr('offline',MSG.offline+' ('+String((e&&e.message)||e||'sin detalle')+')')}
 let raw='',j=null;try{raw=await res.text();j=raw?JSON.parse(raw):null}catch{}
 if(res.status===404&&(!j||typeof j.code!=='string'||j.code==='NOT_FOUND'))throw new MtErr('not_deployed',MSG.not_deployed);
 if(j&&j.results)return j;
 if(!res.ok||!j||j.ok===false){const c=(j&&typeof j.code==='string')?j.code:'http_'+res.status;const err=new MtErr(c,(j&&j.message)||MSG[c]||('Supabase respondió con error HTTP '+res.status+(raw&&!j?': '+raw.trim().slice(0,200):'')));err.status=res.status;throw err}
 return j}

async function openExternal(url){
 const P=g.Capacitor&&Capacitor.Plugins;
 if(P&&P.Browser&&P.Browser.open){await P.Browser.open({url});return}
 if(!g.open(url,'_blank'))location.href=url}

let PENDING=0,LAST_OK=0;   /* LAST_OK: evita avisar dos veces el mismo «conectado» (volver a la app + enlace de retorno) */
/* ---------- conectar ---------- */
async function connect(){
 try{
  toast('Abriendo Meta…');
  const ret=native()?'publicaya://auth':location.href.split('#')[0].split('?')[0];
  const j=await api('meta-auth',{app_ws:S.ws,ret});
  PENDING=Date.now();await openExternal(j.url)}
 catch(e){toast(say(e.code,e.message),'err')}}

/* vuelve de Meta: publicaya://auth?meta=ok&fb=1&ig=1  (o ?meta=err&code=...) */
async function back(url){
 let q;try{q=new URL(String(url).replace(/^publicaya:\/\//,'https://app.local/')).searchParams}catch{return false}
 const st=q.get('meta');if(!st)return false;
 PENDING=0;
 if(st==='ok'){
  LAST_OK=Date.now();await sync();
  const fb=+q.get('fb')||0,ig=+q.get('ig')||0,parts=[];
  if(ig)parts.push('Instagram');if(fb)parts.push('Facebook');
  toast('✓ '+(parts.length?parts.join(' y '):'Meta')+' conectado'+(parts.length>1?'s':''),'ok')}
 else{const c=q.get('code')||'error';toast(say(c),'err')}
 S.tab='acc';if(typeof closeModal==='function')closeModal();render();return true}

/* ---------- cuentas reales (tabla social_accounts, solo lectura con la sesión del usuario) ---------- */
async function sync(){
 if(!live())return 0;
 try{
  const t=await token();if(!t)return Object.keys(getMap()).length;
  const r=await fetch(cfg().SUPABASE_URL+'/rest/v1/social_accounts?select=id,platform,handle,app_ws&platform=in.(instagram,facebook)&order=created_at',
   {headers:{Authorization:'Bearer '+t,apikey:cfg().SUPABASE_KEY}});
  if(!r.ok)return Object.keys(getMap()).length;
  const rows=await r.json(),m={},a=social.acc(),ids=social.wsList().map(w=>w.id);
  ids.forEach(ws=>META.forEach(p=>{(a[ws]||={})[p]=[]}));   /* las cuentas de prueba se reemplazan por las reales */
  (rows||[]).forEach(x=>{const ws=ids.includes(x.app_ws)?x.app_ws:ids[0],l=a[ws][x.platform];if(l&&!l.includes(x.handle))l.push(x.handle);m[ws+'|'+x.platform+'|'+x.handle]=x.id});
  store.set('py_acc',a);setMap(m);return Object.keys(m).length}
 catch{return Object.keys(getMap()).length}}

function accountId(pid,handle){
 const m=getMap(),keys=Object.keys(m);
 if(handle){const k=keys.find(k=>k===S.ws+'|'+pid+'|'+handle)||keys.find(k=>k.endsWith('|'+pid+'|'+handle));if(k)return m[k]}
 return null}

/* ---------- publicar ---------- */
/* Instagram y Facebook de la MISMA publicación se envían en UNA llamada a meta-publish (así el video temporal de R2 no se borra
   a medias), y esa llamada espera a que terminen YouTube/TikTok, que leen el mismo archivo de R2. */
const CLAIM=new Set();
function claimJob(pid){const j=(S.jobs||[]).find(x=>x.pid===pid&&x.st==='run'&&!CLAIM.has(x));if(j)CLAIM.add(j);return j||null}
async function until(fn,max){const t0=Date.now();while(!fn()&&Date.now()-t0<max)await sleep(800)}
const capOf=j=>{const t=(j&&j.text)||{};return([t.title,t.desc,t.tags].filter(Boolean).join('\n\n')||String((S.snap&&S.snap.name)||'').replace(/\.[^.]+$/,'')).slice(0,2200)};

function newBatch(snap,key){
 const b={jobs:{},acc:{},arrived:new Set(),consumed:new Set(),res:{},done:false};
 (S.jobs||[]).filter(j=>isMeta(j.pid)&&j.st==='run').forEach(j=>{const id=accountId(j.pid,j.h);if(id&&!b.jobs[j.pid]){b.jobs[j.pid]=j;b.acc[j.pid]=id}});
 b.promise=(async()=>{
  const gone=()=>S.snap!==snap;
  await until(()=>gone()||Object.keys(b.jobs).every(p=>b.arrived.has(p)||b.jobs[p].st!=='run'),180000);
  await until(()=>gone()||(S.jobs||[]).filter(j=>!isMeta(j.pid)&&j.pid!=='x').every(j=>j.st==='ok'||j.st==='err'),900000);
  const tg=Object.keys(b.jobs).filter(p=>b.arrived.has(p)&&b.jobs[p].st==='run');
  try{
   if(!tg.length)throw new MtErr('error',MSG.error);
   const lead=b.jobs.instagram&&tg.includes('instagram')?b.jobs.instagram:b.jobs[tg[0]];
   const body={r2_key:key,caption:capOf(lead),targets:tg,app_ws:S.ws};
   if(tg.includes('instagram'))body.instagram_account_id=b.acc.instagram;
   if(tg.includes('facebook'))body.facebook_account_id=b.acc.facebook;
   const j=await api('meta-publish',body);
   tg.forEach(p=>{const r=(j.results||{})[p];b.res[p]=r||{ok:false,code:j.code||'error',error:j.message}})}
  catch(e){tg.forEach(p=>{b.res[p]={ok:false,code:e.code||'error',error:e.message}})}
  b.done=true})();
 return b}

async function upload(media,p,onPct){
 const pid=p.id,job=claimJob(pid);
 try{
  if(!job)throw new MtErr('error',MSG.error);
  const acc=accountId(pid,job.h);
  if(!acc)throw new MtErr('not_real',MSG.not_real);
  if(Array.isArray(media))throw new MtErr('video_only',MSG.video_only);
  if(!media||!media.r2Key)throw new MtErr('no_r2',MSG.no_r2);
  const snap=S.snap,cd=((snap.mf||={})[pid+'|'+acc]);
  if(cd&&Date.now()-cd.t<12000)throw cd.e;   /* los 3 reintentos automáticos de la app NO repiten la llamada (evita publicar dos veces) */
  let b=snap.mb;
  if(!b||(b.done&&!(b.res[pid]&&!b.consumed.has(pid+'|'+acc))))b=snap.mb=newBatch(snap,media.r2Key);
  if(b.acc[pid]!==acc)throw new MtErr('multi_account',MSG.multi_account);
  b.arrived.add(pid);
  let pc=5;onPct(pc);const tick=setInterval(()=>{pc=Math.min(92,pc+2);onPct(pc)},1500);
  try{await b.promise}finally{clearInterval(tick)}
  b.consumed.add(pid+'|'+acc);
  const r=b.res[pid];
  if(!r||!r.ok){const e=new MtErr((r&&r.code)||'error',say(r&&r.code,r&&r.error));if(e.code!=='meta_transient')snap.mf[pid+'|'+acc]={t:Date.now(),e};throw e}   /* meta_transient (límite de uso / error 5xx de Meta, ocurrió antes de publicar) SÍ se reintenta de verdad; el resto sigue protegido contra doble publicación */
  onPct(100);
  return{url:r.url||null,video_id:r.id||null}}
 finally{if(job)CLAIM.delete(job)}}

/* ---------- enganches (las demás redes no se tocan) ---------- */
const pub1=social.publish.bind(social);   /* ya incluye los enganches de YouTube y TikTok */
social.publish=function(media,p,text,onPct,attempt,handle){
 if(!p||!isMeta(p.id)||!live())return pub1.apply(this,arguments);
 return upload(media,p,onPct||(()=>{}))};

const dis1=social.disconnect.bind(social);
social.disconnect=function(ws,pid,h){
 if(isMeta(pid)&&live()){const m=getMap(),k=ws+'|'+pid+'|'+h,id=m[k];
  if(id){delete m[k];setMap(m);
   token().then(t=>t&&fetch(cfg().SUPABASE_URL+'/rest/v1/social_accounts?id=eq.'+encodeURIComponent(id),{method:'DELETE',headers:{Authorization:'Bearer '+t,apikey:cfg().SUPABASE_KEY}}))
    .catch(()=>toast('No se pudo desconectar en el servidor. Inténtalo otra vez.','err'))}}
 return dis1(ws,pid,h)};

const cm1=g.connectModal;
g.connectModal=function(pid){if(isMeta(pid)&&live()){connect();return}return cm1.apply(this,arguments)};

const ol1=g.onLink;
g.onLink=function(url){if(/[?&]meta=/.test(String(url||'')))return back(url);return ol1.apply(this,arguments)};

/* ---------- al abrir la app ---------- */
function whenReady(fn,t=15000){const t0=Date.now(),i=setInterval(()=>{if(live()){clearInterval(i);fn()}else if(Date.now()-t0>t)clearInterval(i)},400)}
whenReady(()=>{
 if(/[?&]meta=/.test(location.search)){const u=location.href;history.replaceState(null,'',location.pathname);back(u)}
 else sync().then(()=>{if(typeof render==='function')render()})});
document.addEventListener('visibilitychange',async()=>{
 if(document.visibilityState!=='visible'||!PENDING||Date.now()-PENDING>6e5)return;
 const n0=Object.keys(getMap()).length,n1=await sync();
 if(n1>n0){PENDING=0;if(Date.now()-LAST_OK>8000)toast('✓ Meta conectado','ok');LAST_OK=Date.now();S.tab='acc';render()}});

/* ---------- métricas reales (meta-stats) ----------
   items: [{k,pid,id,handle,dur}] → {items:{k:{views,likes,comments,ret}},missing:[k],err:MtErr|null}  (ret = retención % o null) */
async function stats(items){
 const by={},out={},miss=[];let err=null;
 (items||[]).forEach(x=>{const a=accountId(x.pid,x.handle);if(!a){err=err||new MtErr('not_real',MSG.not_real);miss.push(x.k);return}(by[a]||=[]).push({k:x.k,id:x.id,dur:x.dur})});
 for(const a of Object.keys(by))for(let i=0;i<by[a].length;i+=30){
  const part=by[a].slice(i,i+30);
  try{const j=await api('meta-stats',{account_id:a,items:part});Object.assign(out,j.items||{});(j.missing||[]).forEach(m=>miss.push(m));if(j.err)err=err||new MtErr(j.err.code,j.err.message)}
  catch(e){err=err||e;part.forEach(x=>miss.push(x.k))}}
 return{items:out,missing:miss,err}}

/* ---------- borrar un Reel/video publicado (meta-delete) ---------- */
async function remove(pid,id,handle){
 const a=accountId(pid,handle);
 if(!a)throw new MtErr('not_real',MSG.not_real);
 const j=await api('meta-delete',{platform:pid,id:String(id),account_id:a});
 return{already:!!j.already}}

g.PYMeta={connect,sync,upload,stats,remove};
})(window);
