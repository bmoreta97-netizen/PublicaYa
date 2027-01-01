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
 account_in_use:'Esa cuenta ya está vinculada a otro usuario de PublicaYa.',
 file_missing:'El video no llegó al servidor. Vuelve a intentarlo.',
 private_only:'En modo de prueba TikTok solo deja publicar a cuentas PRIVADAS. En TikTok: Perfil → Ajustes y privacidad → Privacidad → Cuenta privada.',
 rate_limit:'TikTok limitó las solicitudes por ahora. Espera unos minutos e inténtalo otra vez.',
 daily_limit:'Esta cuenta llegó al límite de publicaciones de hoy en TikTok. Inténtalo mañana.',
 bad_video:'TikTok no aceptó el video. Usa MP4 (H.264 + AAC).',
 scope_stats:'Para ver las visualizaciones, los me gusta y los comentarios de TikTok, desconecta y vuelve a conectar tu cuenta (se pide un permiso nuevo de solo lectura).',
 not_real:'Esta cuenta de TikTok no está conectada con TikTok. Desconéctala y pulsa «Conectar» para ver cifras reales.'};
const say=(c,d)=>MSG[c]||d||('No se pudo completar con TikTok. Inténtalo de nuevo.');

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
 else{const c=q.get('code')||'error';toast(say(c,'No se pudo conectar TikTok. Inténtalo de nuevo.'),'err')}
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
  const hk=handle||(job&&job.h),id=accountId(hk);
  if(!id)throw new TtErr('not_real','Esta cuenta de TikTok es de prueba (no está conectada con TikTok). Desconéctala y pulsa «Conectar» para publicar videos reales.');
  if(Array.isArray(media))throw new TtErr('video_only','TikTok solo admite video por ahora, no imágenes.');
  if(!media||typeof media.size!=='number')throw new TtErr('file_missing','El archivo de esta publicación ya no está disponible (la app se cerró). Créala de nuevo.');
  if(!media.r2Key&&media.size>MAXB)throw new TtErr('too_big','El video pesa '+(media.size/1048576).toFixed(0)+' MB y el máximo actual es 50 MB. Comprímelo o usa uno más corto.');
  const o=OPTS[hk];   /* lo que el usuario eligió en la pantalla «Publicar en TikTok» */
  if(!o)throw new TtErr('need_consent','Antes de publicar en TikTok debes confirmar la privacidad y las opciones en la pantalla de TikTok. Vuelve a pulsar «Publicar».');
  const r2=media.r2Key||null,path=r2?null:await toStorage(media,onPct);   /* sin R2 el servidor borra este archivo al terminar; con R2 lo borra la app (r2-delete) cuando todas las redes terminan */
  onPct(88);
  const t=text||{},caption=[t.title,t.desc,t.tags].filter(Boolean).join('\n\n')||String(media.name||'').replace(/\.[^.]+$/,'');
  const j=await api('tiktok-upload',{ui:2,account_id:id,...(r2?{r2_key:r2}:{path}),title:String(o.title||caption).slice(0,2200),privacy:o.privacy,allow_comment:o.comment,allow_duet:o.duet,allow_stitch:o.stitch,brand_organic:o.own,brand_content:o.bc});
  delete OPTS[hk];
  onPct(100);
  if(j.note)toast(j.note);
  return{url:j.url,video_id:j.publish_id||null}}
 finally{if(job)CLAIM.delete(job)}}

/* ---------- pantalla «Publicar en TikTok» ----------
   TikTok la exige (Direct Post → Content Sharing Guidelines): usuario del creador, título editable, privacidad SIN valor por defecto (solo las opciones
   que devuelve TikTok), comentarios / dúo / stitch apagados por defecto, declaración de contenido comercial, aceptación explícita, vista previa y aviso
   de que puede tardar unos minutos. Solo se muestra al publicar en TikTok con una cuenta REAL; las demás redes no la ven. */
const OPTS={};   /* elecciones por cuenta, solo en memoria: nunca se publica sin que el usuario las confirme */
const PRIV={PUBLIC_TO_EVERYONE:'Todos',MUTUAL_FOLLOW_FRIENDS:'Amigos',FOLLOWER_OF_CREATOR:'Seguidores',SELF_ONLY:'Solo yo'};
const URL_MUSIC='https://www.tiktok.com/legal/page/global/music-usage-confirmation/en',URL_BC='https://www.tiktok.com/legal/page/global/bc-policy/en';
let TTX=null;
const $id=i=>document.getElementById(i);
function ttClose(v){const x=TTX;TTX=null;if(x){clearInterval(x.w);x.res(v)}}
function ttCancel(){try{closeModal()}catch{}ttClose(null)}
function ttSync(){
 if(!TTX||!$id('tt_priv'))return;
 const brand=$id('tt_brand').checked,own=$id('tt_own').checked,bc=$id('tt_bc').checked,priv=$id('tt_priv').value,self=$id('tt_priv').querySelector('option[value="SELF_ONLY"]');
 $id('tt_sub').style.display=brand?'':'none';
 if(self){self.disabled=brand&&bc;self.textContent=PRIV.SELF_ONLY+(brand&&bc?' (no disponible con contenido de marca)':'')}   /* contenido de marca no puede ser privado */
 $id('tt_bc').disabled=priv==='SELF_ONLY';
 $id('tt_bcnote').style.display=brand&&priv==='SELF_ONLY'?'':'none';
 const lab=brand?(bc?'Tu video se etiquetará como «Colaboración pagada»':own?'Tu video se etiquetará como «Contenido promocional»':''):'';
 $id('tt_label').textContent=lab;$id('tt_label').style.display=lab?'':'none';
 const bad=brand&&!own&&!bc;$id('tt_warn').style.display=bad?'':'none';
 const a=(u,t)=>`<a href="#" style="text-decoration:underline" onclick="PYTikTok.open('${u}');return false">${t}</a>`;
 $id('tt_consent').innerHTML=brand&&bc?'Al publicar, aceptas la '+a(URL_BC,'Política de contenido de marca')+' y la '+a(URL_MUSIC,'Confirmación de uso de música')+' de TikTok.':'Al publicar, aceptas la '+a(URL_MUSIC,'Confirmación de uso de música')+' de TikTok.';
 const go=$id('tt_go'),ok=!!priv&&!bad;go.disabled=!ok;go.style.opacity=ok?'':'.5';
 go.title=bad?'Debes indicar si tu contenido promociona tu marca, a un tercero o ambos.':'';
}
function ttGo(){
 const x=TTX;if(!x||!$id('tt_priv'))return;
 const brand=$id('tt_brand').checked,own=brand&&$id('tt_own').checked,bc=brand&&$id('tt_bc').checked,priv=$id('tt_priv').value;
 if(!priv||(brand&&!own&&!bc))return ttSync();
 if(bc&&priv==='SELF_ONLY')return ttSync();
 const o={title:($id('tt_title').value||'').trim(),privacy:priv,comment:$id('tt_cm').checked&&!$id('tt_cm').disabled,duet:$id('tt_du').checked&&!$id('tt_du').disabled,stitch:$id('tt_st').checked&&!$id('tt_st').disabled,own,bc};
 try{closeModal()}catch{}ttClose(o)}
function ask(handle){return new Promise(async res=>{
 const id=accountId(handle);let c;
 try{toast('Consultando tu cuenta de TikTok…');c=(await api('tiktok-upload',{action:'creator_info',account_id:id})).creator||{}}
 catch(e){toast(say(e&&e.code,e&&e.message),'err');return res(null)}
 const opts=(Array.isArray(c.privacy_level_options)?c.privacy_level_options:[]).filter(k=>PRIV[k]);
 if(!opts.length){toast('TikTok no permite publicar con esta cuenta en este momento. Inténtalo más tarde.','err');return res(null)}
 const d=(S.meta&&S.meta.d)||0,mx=Number(c.max_video_post_duration_sec)||0;
 if(mx&&d>mx){toast('Tu cuenta de TikTok permite videos de hasta '+mx+' s y este dura '+Math.round(d)+' s.','err');return res(null)}
 const t0=(typeof textFor==='function'&&textFor('tiktok'))||S.text||{},t=typeof t0==='string'?{desc:t0}:t0,tt=String(t.title||'').trim(),dd=String(t.desc||'').trim(),tg=String(t.tags||'').trim();
 /* Título del Estudio → se precarga lo que el usuario escribió: Título + Descripción, o el que tenga texto; el nombre del archivo solo si todo está vacío */
 const cap=[tt&&dd?tt+'\n\n'+dd:(dd||tt),tg].filter(Boolean).join('\n\n')||String(S.file&&S.file.name||'').replace(/\.[^.]+$/,'');
 const who=c.username?'@'+String(c.username).replace(/^@/,''):(c.nickname||handle),dis=(f,l)=>f?' disabled':'',note=f=>f?'<small>Desactivado en tu TikTok</small>':'';
 const row=(i,ttl,off,sub)=>`<label class="dw-r ${off?'off':''}"><span class="dw-t"><b>${ttl}</b>${sub||''}</span><input type="checkbox" class="sw" id="${i}" ${off?'disabled':''} onchange="PYTikTok.ttSync()"></label>`;
 const av=c.avatar?`<img src="${esc(c.avatar)}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:16px">`:I('video');
 const thumb=S.url?`<video src="${S.url}#t=${(S.seek||0)+.1}" ${S.cover?`poster="${S.cover}"`:''} muted playsinline preload="metadata"></video>`:I('video');
 modal(`<div class="grab"></div>
 <div class="pc-h"><span class="pc-ic" style="overflow:hidden;padding:0">${av}</span><div class="min-w-0"><div class="pc-t">Publicar en TikTok</div><div class="pc-s">Cuenta: <b>${esc(who)}</b>${c.nickname&&c.username?' · '+esc(c.nickname):''}</div></div></div>
 <div class="pc-pv"><div class="pc-th">${thumb}</div><div class="pc-i"><div class="pc-n">${esc(String(S.file&&S.file.name||'Video'))}</div><div class="pc-m">${d?`<span>${fmtDur(d)}</span>`:''}</div><div class="pc-d t3">Vista previa del video que se enviará</div></div></div>
 <label class="fld">Título</label><textarea id="tt_title" class="inp mb-3" rows="3" maxlength="2200" style="min-height:84px;resize:vertical">${esc(cap)}</textarea>
 <label class="fld">¿Quién puede ver este video?</label>
 <select id="tt_priv" class="inp mb-3" onchange="PYTikTok.ttSync()"><option value="">Selecciona quién puede ver este video</option>${opts.map(k=>`<option value="${k}">${PRIV[k]}</option>`).join('')}</select>
 <label class="fld">Permitir a los usuarios</label>
 <div class="dw-c mb-3">${row('tt_cm','Comentarios',c.comment_disabled,note(c.comment_disabled))}${row('tt_du','Dúo',c.duet_disabled,note(c.duet_disabled))}${row('tt_st','Stitch',c.stitch_disabled,note(c.stitch_disabled))}</div>
 <div class="dw-c mb-3"><label class="dw-r"><span class="dw-t"><b>Divulgar contenido del video</b><small>Actívalo si este video promociona tu marca, un producto o un servicio</small></span><input type="checkbox" class="sw" id="tt_brand" onchange="PYTikTok.ttSync()"></label>
  <div id="tt_sub" style="display:none">${row('tt_own','Tu marca',false,'<small>Promocionas tu propio negocio o marca</small>')}${row('tt_bc','Contenido de marca',false,'<small>Promocionas a un tercero (colaboración pagada)</small>')}<div id="tt_bcnote" class="text-xs t3" style="display:none;padding:0 14px 10px">La visibilidad del contenido de marca no puede ser privada.</div></div></div>
 <div id="tt_label" class="text-xs" style="display:none;margin:-4px 2px 8px;color:var(--gold)"></div>
 <div id="tt_warn" class="text-xs" style="display:none;margin:-4px 2px 8px;color:var(--er,#F87171)">Debes indicar si tu contenido promociona tu marca, a un tercero o ambos.</div>
 <p id="tt_consent" class="text-xs t2 mb-2"></p>
 <p class="text-xs t3 mb-3">TikTok puede tardar unos minutos en mostrar la publicación en tu perfil.${opts.length===1&&opts[0]==='SELF_ONLY'?' Mientras la app no esté aprobada por TikTok, solo se permite «Solo yo».':''}</p>
 <div class="grid grid-cols-2 gap-3"><button type="button" class="btn pc-rv" onclick="PYTikTok.ttCancel()">Cancelar</button><button type="button" id="tt_go" class="cta pc-go" disabled style="opacity:.5" onclick="PYTikTok.ttGo()">Publicar en TikTok</button></div>`,'top');
 TTX={res,handle,w:setInterval(()=>{const m=document.getElementById('modal');if(!m||!m.firstElementChild)ttClose(null)},600)};
 ttSync()})}

/* ---------- enganches (las demás redes no se tocan) ---------- */
const pub1=social.publish.bind(social);   /* ya incluye el enganche de YouTube */
social.publish=function(media,p,text,onPct,attempt,handle){
 if(!p||p.id!=='tiktok'||!live())return pub1.apply(this,arguments);
 return upload(media,text,onPct||(()=>{}),handle)};

/* Antes de publicar: por cada cuenta REAL de TikTok seleccionada se muestra la pantalla de TikTok; si el usuario cancela, no se publica nada. Sin TikTok seleccionado no cambia nada. */
const pub0=g.publish;
/* pre(): true si se puede seguir (sin TikTok, o ya confirmado); false si el usuario canceló. Lo usa también el «Publicar» del aviso de confirmación de drawer.js. */
let PRE=false;
async function pre(){
 if(PRE)return false;PRE=true;
 try{
  if(!S.busy&&S.mode==='video'&&S.file&&S.when!=='sched'&&live()&&typeof maxStep==='function'&&maxStep()>=3){
   const hs=[...S.sel].filter(k=>k.indexOf('tiktok|')===0).map(k=>k.slice(7)).filter(h=>accountId(h)&&!OPTS[h]);
   for(const h of hs){const o=await ask(h);if(!o)return false;OPTS[h]=o}}
  return true}
 catch(e){console.warn('tiktok ux:',e);return true}   /* si algo fallara aquí, upload() no publica sin las opciones confirmadas */
 finally{PRE=false}}
if(typeof pub0==='function')g.publish=function(){const a=arguments,self=this;pre().then(ok=>{if(ok)pub0.apply(self,a)})};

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

g.PYTikTok={connect,sync,upload,stats,pre,open:openExternal,ttGo,ttCancel,ttSync};
})(window);
