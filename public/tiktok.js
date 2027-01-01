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

/* ---------- ajustes de TikTok integrados en el paso «¿Cuándo se publica?» ----------
   TikTok exige (Direct Post → Content Sharing Guidelines): usuario del creador, privacidad SIN valor por defecto (solo las opciones que devuelve TikTok),
   comentarios / dúo / stitch apagados por defecto, declaración de contenido comercial y aceptación de la Confirmación de uso de música.
   Se muestra dentro del paso (sin ventana emergente) solo si hay una cuenta REAL de TikTok seleccionada; "Publicar ahora" valida y envía en un solo clic. */
const OPTS={};   /* elecciones confirmadas al pulsar «Publicar ahora», solo en memoria: nunca se publica sin ellas */
const PRIV={PUBLIC_TO_EVERYONE:'Todos',MUTUAL_FOLLOW_FRIENDS:'Amigos',FOLLOWER_OF_CREATOR:'Seguidores',SELF_ONLY:'Solo yo'};
const URL_MUSIC='https://www.tiktok.com/legal/page/global/music-usage-confirmation/en',URL_BC='https://www.tiktok.com/legal/page/global/bc-policy/en';
const CI={};   /* handle → {t,load} | {t,err} | {t,c:datos del creador} */
const ST={};   /* handle → lo que el usuario va eligiendo en pantalla */
const stOf=h=>ST[h]||(ST[h]={priv:'',cm:false,du:false,st:false,brand:false,own:false,bc:false});
const ttList=()=>{if(!live()||S.mode!=='video'||S.when==='sched')return[];return[...S.sel].filter(k=>k.indexOf('tiktok|')===0).map(k=>k.slice(7)).filter(h=>accountId(h))};
function ttLoad(h){
 const x=CI[h];if(x&&(x.load||Date.now()-x.t<3e5))return;   /* datos frescos: se piden de nuevo pasados 5 min */
 CI[h]={t:Date.now(),load:true};
 api('tiktok-upload',{action:'creator_info',account_id:accountId(h)})
  .then(j=>{CI[h]={t:Date.now(),c:j.creator||{}}})
  .catch(e=>{CI[h]={t:Date.now(),err:say(e&&e.code,e&&e.message)}})
  .finally(()=>{try{render()}catch{}})}
function ttTitle(){
 const t0=(typeof textFor==='function'&&textFor('tiktok'))||S.text||{},t=typeof t0==='string'?{desc:t0}:t0,tt=String(t.title||'').trim(),dd=String(t.desc||'').trim(),tg=String(t.tags||'').trim();
 /* Descripción; si está vacía, Título; el nombre del archivo solo si no hay ningún texto */
 return[dd||tt,tg].filter(Boolean).join('\n\n')||String(S.file&&S.file.name||'').replace(/\.[^.]+$/,'')}
function ttMissing(h){   /* qué falta para poder publicar ('' = todo listo) */
 const x=CI[h],s=stOf(h);
 if(!x||x.load)return'Cargando los ajustes de tu cuenta de TikTok…';
 if(!x.c)return x.err||'No se pudieron cargar los ajustes de TikTok.';
 const c=x.c,d=(S.meta&&S.meta.d)||0,mx=Number(c.max_video_post_duration_sec)||0;
 if(!s.priv||!(c.privacy_level_options||[]).includes(s.priv))return'Elige quién puede ver el video para activar «Publicar ahora».';
 if(s.brand&&!s.own&&!s.bc)return'Indica si el contenido promociona tu marca, a un tercero o ambos para activar «Publicar ahora».';
 if(s.brand&&s.bc&&s.priv==='SELF_ONLY')return'El contenido de marca no puede ser privado: elige otra visibilidad.';
 if(mx&&d>mx)return'Tu cuenta de TikTok permite videos de hasta '+mx+' s y este dura '+Math.round(d)+' s.';
 return''}
function ttGate(){   /* «Publicar ahora» queda desactivado mientras falte algo (solo si hay TikTok seleccionado) */
 const b=document.querySelector('.abar .cta[onclick="publish()"]');if(!b)return;
 const m=ttList().map(ttMissing).find(Boolean);
 if(m){b.disabled=true;b.title=m}}
function ttTitleSet(i,v){const h=ttList()[i];if(!h)return;const s=stOf(h);s.title=String(v);s.te=true}   /* sin render: no se pierde el foco al escribir */
function ttCloseDD(){Object.keys(ST).forEach(h=>{ST[h].open=false});document.querySelectorAll('.tt-dl').forEach(x=>x.remove());document.querySelectorAll('.tt-sel').forEach(x=>x.setAttribute('aria-expanded','false'))}
function ttDD(i){const h=ttList()[i];if(!h)return;const s=stOf(h);if(s.open){ttCloseDD();return}ttCloseDD();s.open=true;render()}   /* abre / cierra el menú de privacidad */
function ttPick(i,k){const h=ttList()[i];if(!h)return;stOf(h).open=false;ttSet(i,'priv',k)}
document.addEventListener('pointerdown',e=>{if(!Object.keys(ST).some(h=>ST[h].open))return;if(e.target.closest&&e.target.closest('.tt-dd'))return;ttCloseDD()},true);   /* tocar fuera lo cierra sin cambiar la selección */
(()=>{const st=document.createElement('style');st.textContent='.tt-sel{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;text-align:left;cursor:pointer;font:inherit;color:var(--tx)}.tt-sel svg{flex:none;transition:transform .15s}.tt-sel[aria-expanded=true] svg{transform:rotate(180deg)}.tt-dl{margin-top:6px;border:1px solid var(--bd2);border-radius:14px;background:var(--bx);overflow:hidden}.tt-op{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;padding:13px 14px;background:none;border:0;border-bottom:1px solid var(--bd);color:var(--tx);font:inherit;text-align:left;cursor:pointer}.tt-op:last-child{border-bottom:0}.tt-op:disabled{opacity:.45;cursor:not-allowed}.tt-op small{display:block;color:var(--t3);font-size:11.5px}.tt-rd{flex:none;width:20px;height:20px;border-radius:50%;border:2px solid var(--bd2);position:relative}.tt-rd.on{border-color:var(--gold)}.tt-rd.on::after{content:"";position:absolute;inset:3px;border-radius:50%;background:var(--gold)}';document.head.appendChild(st)})();
function ttSet(i,k,v){
 const h=ttList()[i];if(!h)return;const s=stOf(h);s[k]=v;s.open=false;
 if(k==='priv'&&v==='SELF_ONLY')s.bc=false;
 if(k==='brand'&&!v){s.own=false;s.bc=false}
 if(k==='bc'&&v&&s.priv==='SELF_ONLY')s.priv='';
 render()}
function ttRetry(i){const h=ttList()[i];if(h){delete CI[h];render()}}
function ttPanel(){
 const hs=ttList();if(!hs.length)return'';
 const a=(u,l)=>`<a href="#" style="text-decoration:underline" onclick="PYTikTok.open('${u}');return false">${l}</a>`;
 return hs.map((h,i)=>{
  ttLoad(h);const x=CI[h]||{load:true},s=stOf(h),c=x.c||{},ok=!!x.c;
  const who=c.username?'@'+String(c.username).replace(/^@/,''):h,sub=c.nickname&&c.username?' • '+esc(c.nickname):'';
  const av=c.avatar?`<img src="${esc(c.avatar)}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:16px">`:I('video');
  const head=`<div class="pc-h" style="margin-bottom:12px"><span class="pc-ic" style="overflow:hidden;padding:0">${av}</span><div class="min-w-0"><div class="pc-t" style="font-size:17px">Ajustes de TikTok</div><div class="pc-s">${esc(who)}${sub}</div></div></div>`;
  if(!ok)return`<div class="card" style="margin-top:14px;padding:18px">${head}${x.err?`<div class="text-sm" style="color:var(--er,#F87171)">${esc(x.err)}</div><button type="button" class="btn sm" style="margin-top:10px" onclick="PYTikTok.retry(${i})">Reintentar</button>`:`<div class="text-sm t2">Cargando los ajustes de tu cuenta de TikTok…</div>`}</div>`;
  const opts=(c.privacy_level_options||[]).filter(k=>PRIV[k]),self=s.brand&&s.bc;
  const row=(k,l,sb,on,off)=>`<label class="dw-r ${off?'off':''}"><span class="dw-t"><b>${l}</b>${sb?`<small>${sb}</small>`:''}</span><input type="checkbox" class="sw" ${on?'checked':''} ${off?'disabled':''} onchange="PYTikTok.set(${i},'${k}',this.checked)"></label>`;
  const dis=f=>f?'Desactivado en tu TikTok':'';
  const lab=s.brand?(s.bc?'Tu video se etiquetará como «Colaboración pagada»':s.own?'Tu video se etiquetará como «Contenido promocional»':''):'';
  const d=(S.meta&&S.meta.d)||0,miss=ttMissing(h),ttl=s.te?String(s.title||''):ttTitle();
  const thumb=S.url?`<video src="${S.url}#t=${(S.seek||0)+.1}" ${S.cover?`poster="${S.cover}"`:''} muted playsinline preload="metadata"></video>`:I('video');
  const prev=`<div class="pc-pv" style="margin-bottom:12px"><div class="pc-th">${thumb}</div><div class="pc-i"><div class="pc-n">${esc(String(S.file&&S.file.name||'Video'))}</div><div class="pc-m">${d?`<span>${fmtDur(d)}</span>`:''}</div><div class="pc-d t3">Vista previa del video que se enviará</div></div></div>`;
  return`<div class="card" style="margin-top:14px;padding:18px">${prev}${head}
 <label class="fld" style="margin-top:0">Título</label>
 <textarea class="inp mb-3" rows="3" maxlength="2200" style="min-height:84px;resize:vertical" oninput="PYTikTok.title(${i},this.value)">${esc(ttl)}</textarea>
 <label class="fld">¿Quién puede ver este video?</label>
 <div class="tt-dd mb-3"><button type="button" class="inp tt-sel" aria-haspopup="listbox" aria-expanded="${s.open?'true':'false'}" onclick="PYTikTok.dd(${i})"><span class="${s.priv?'':'t3'}">${s.priv?PRIV[s.priv]:'Selecciona quién puede ver este video'}</span><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>
 ${s.open?`<div class="tt-dl" role="listbox">${opts.map(k=>{const off=k==='SELF_ONLY'&&self;return`<button type="button" role="option" aria-selected="${s.priv===k}" class="tt-op" ${off?'disabled':''} onclick="PYTikTok.pick(${i},'${k}')"><span>${PRIV[k]}${off?'<small>No disponible con contenido de marca</small>':''}</span><i class="tt-rd ${s.priv===k?'on':''}"></i></button>`}).join('')}</div>`:''}</div>
 <label class="fld">Permitir a los usuarios</label>
 <div class="dw-c mb-3">${row('cm','Comentarios',dis(c.comment_disabled),s.cm&&!c.comment_disabled,c.comment_disabled)}${row('du','Dúo',dis(c.duet_disabled),s.du&&!c.duet_disabled,c.duet_disabled)}${row('st','Stitch',dis(c.stitch_disabled),s.st&&!c.stitch_disabled,c.stitch_disabled)}</div>
 <div class="dw-c mb-3">${row('brand','Divulgar contenido del video','Actívalo si este video promociona tu marca, un producto o un servicio',s.brand,false)}
  ${s.brand?`${row('own','Tu marca','Promocionas tu propio negocio o marca',s.own,false)}${row('bc','Contenido de marca','Promocionas a un tercero (colaboración pagada)',s.bc,s.priv==='SELF_ONLY')}${s.priv==='SELF_ONLY'?'<div class="text-xs t3" style="padding:0 14px 10px">La visibilidad del contenido de marca no puede ser privada.</div>':''}`:''}</div>
 ${lab?`<div class="text-xs" style="margin:-4px 2px 8px;color:var(--gold)">${lab}</div>`:''}
 ${miss?`<div class="text-xs" style="margin:0 2px 8px;color:var(--gold)">${esc(miss)}</div>`:''}
 <p class="text-xs t2" style="margin:0">${s.brand&&s.bc?'Al publicar, aceptas la '+a(URL_BC,'Política de contenido de marca')+' y la '+a(URL_MUSIC,'Confirmación de uso de música')+' de TikTok.':'Al publicar, aceptas la '+a(URL_MUSIC,'Confirmación de uso de música')+' de TikTok.'} Puede tardar unos minutos en aparecer en tu perfil.${opts.length===1&&opts[0]==='SELF_ONLY'?' Mientras la app no esté aprobada por TikTok, solo se permite «Solo yo».':''}</p></div>`}).join('')}

/* Valida lo elegido y lo deja listo para upload(). false = no publicar (ya avisó con un mensaje). Lo usa «Publicar ahora» y el «Publicar» del aviso de confirmación de drawer.js. */
async function pre(){
 if(S.busy||typeof maxStep!=='function'||maxStep()<3)return true;
 const hs=ttList(),err=m=>{toast(m,'err');return false};
 for(const h of hs){
  const x=CI[h],s=stOf(h);
  if(!x||x.load)return err('Cargando los ajustes de TikTok… inténtalo en un momento.');
  if(!x.c)return err(x.err||'No se pudieron cargar los ajustes de TikTok.');
  const c=x.c;
  if(!s.priv||!(c.privacy_level_options||[]).includes(s.priv))return err('Por favor, selecciona quién puede ver el video en TikTok');
  if(s.brand&&!s.own&&!s.bc)return err('Debes indicar si tu contenido promociona tu marca, a un tercero o ambos.');
  if(s.brand&&s.bc&&s.priv==='SELF_ONLY')return err('La visibilidad del contenido de marca no puede ser privada.');
  const d=(S.meta&&S.meta.d)||0,mx=Number(c.max_video_post_duration_sec)||0;
  if(mx&&d>mx)return err('Tu cuenta de TikTok permite videos de hasta '+mx+' s y este dura '+Math.round(d)+' s.');
  OPTS[h]={title:((s.te?String(s.title||'').trim():'')||ttTitle()),privacy:s.priv,comment:s.cm&&!c.comment_disabled,duet:s.du&&!c.duet_disabled,stitch:s.st&&!c.stitch_disabled,own:s.brand&&s.own,bc:s.brand&&s.bc}}
 return true}
g.ttPanel=ttPanel;
const rnd0=g.render;   /* tras cada render se aplica el bloqueo del botón «Publicar ahora» si falta algo de TikTok */
if(typeof rnd0==='function')g.render=function(){const r=rnd0.apply(this,arguments);try{ttGate()}catch{}return r};

/* ---------- enganches (las demás redes no se tocan) ---------- */
const pub1=social.publish.bind(social);   /* ya incluye el enganche de YouTube */
social.publish=function(media,p,text,onPct,attempt,handle){
 if(!p||p.id!=='tiktok'||!live())return pub1.apply(this,arguments);
 return upload(media,text,onPct||(()=>{}),handle)};

/* «Publicar ahora»: primero se validan los ajustes de TikTok (si hay cuenta real seleccionada); sin TikTok no cambia nada. */
const pub0=g.publish;
/* Una sola cadena por pulsación: validar → subir → publicar, hasta el final. Mientras dura, el botón queda deshabilitado (S.pubing) y se ignoran pulsaciones repetidas. */
let BUSYP=false;
if(typeof pub0==='function')g.publish=async function(){
 if(BUSYP||S.busy)return;
 BUSYP=true;S.pubing=true;try{render()}catch{}
 try{
  let ok=false;
  try{ok=await pre()}catch(e){console.warn('tiktok pre:',e);toast('No se pudieron validar los ajustes de TikTok. Inténtalo de nuevo.','err')}
  if(ok)await pub0.apply(this,arguments)}
 catch(e){console.error('publish:',e);toast((e&&e.message)||'No se pudo publicar. Inténtalo de nuevo.','err')}
 finally{BUSYP=false;S.pubing=false;try{render()}catch{}}};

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

g.PYTikTok={connect,sync,upload,stats,pre,open:openExternal,set:ttSet,title:ttTitleSet,dd:ttDD,pick:ttPick,retry:ttRetry};
})(window);
