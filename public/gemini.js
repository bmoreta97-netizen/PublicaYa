/* PublicaYa · IA con Google Gemini (subtítulos automáticos y textos por red).
   Habla con las funciones de Supabase «gemini-subtitles» y «gemini-captions». Aquí NO hay ninguna clave:
   GEMINI_API_KEY vive solo en Supabase (Edge Functions → Secrets).
   Subtítulos: el audio se extrae en el teléfono (WAV 16 kHz mono, ~1,9 MB por minuto) para no subir el video entero. */
(function(g){'use strict';
const cfg=()=>g.PY_CONFIG||{};
const DIRECT_MAX=12*1024*1024,MAX_AUDIO_SEC=360;
class AiErr extends Error{constructor(c,m){super(m);this.code=c}}
const MSG={
 no_session:'Tu sesión venció. Cierra sesión, entra otra vez e inténtalo de nuevo.',
 not_deployed:'Las funciones de IA no están desplegadas en Supabase. Ejecuta el workflow «Desplegar funciones de Supabase».',
 offline:'Sin conexión con el servidor: no se pudo llegar a Supabase desde este teléfono. Revisa tu internet o VPN e inténtalo otra vez.',
 no_audio:'No se pudo leer el audio de este video en el teléfono. Prueba con un MP4 (H.264 + AAC).'};
const why=e=>String((e&&e.message)||e||'sin detalle');

async function token(){
 /* Sesión FRESCA de Supabase (renueva el token si venció); si no hay cliente, se usa el token guardado. */
 try{const sb=g.Cloud&&Cloud.client&&Cloud.client();if(sb){const r=await sb.auth.getSession(),t=r&&r.data&&r.data.session&&r.data.session.access_token;if(t)return t}}catch{}
 try{if(g.Cloud&&Cloud.token)return await Cloud.token()}catch{}
 try{const k=Object.keys(localStorage).find(x=>/^sb-.*-auth-token$/.test(x));return k?(JSON.parse(localStorage.getItem(k)).access_token||null):null}catch{return null}}
async function reachable(name){
 const ac=typeof AbortController!=='undefined'?new AbortController():null,tm=setTimeout(()=>{try{ac&&ac.abort()}catch{}},7000);
 try{await fetch(cfg().SUPABASE_URL+'/functions/v1/'+name,{method:'GET',mode:'no-cors',cache:'no-store',signal:ac?ac.signal:undefined});return true}
 catch{return false}finally{clearTimeout(tm)}}

/* Misma lógica de errores honestos que tiktok.js: se muestra el error REAL del servidor, no un «sin conexión» genérico. */
async function api(name,body,ms){
 const t=await token();if(!t)throw new AiErr('no_session',MSG.no_session);
 let res;
 const ac=(ms&&typeof AbortController!=='undefined')?new AbortController():null,tm=ac?setTimeout(()=>{try{ac.abort()}catch{}},ms):0;
 try{res=await fetch(cfg().SUPABASE_URL+'/functions/v1/'+name,{method:'POST',headers:{Authorization:'Bearer '+t,apikey:cfg().SUPABASE_KEY,'Content-Type':'application/json'},body:JSON.stringify(body||{}),signal:ac?ac.signal:undefined});clearTimeout(tm)}
 catch(e){
  clearTimeout(tm);
  if(e&&e.name==='AbortError')throw new AiErr('timeout','La función «'+name+'» tardó más de '+Math.round(ms/1000)+' s en responder (video demasiado largo o servidor ocupado). Prueba con un video más corto.');
  if(!(await reachable(name)))throw new AiErr('offline',MSG.offline+' ('+why(e)+')');
  throw new AiErr('unreachable','La función «'+name+'» de Supabase respondió, pero el navegador bloqueó la respuesta ('+why(e)+'). Suele significar que no está desplegada o que falló al arrancar: despliégala en GitHub → Actions → «Desplegar funciones de Supabase» y revisa sus registros en Supabase → Edge Functions → '+name+' → Logs.')}
 let raw='',j=null;try{raw=await res.text();j=raw?JSON.parse(raw):null}catch{}
 if(res.status===404&&(!j||typeof j.code!=='string'||j.code==='NOT_FOUND'))throw new AiErr('not_deployed',MSG.not_deployed);
 if(!j&&res.status===413)throw new AiErr('too_big','El archivo es demasiado grande para el servidor (HTTP 413). Usa un video más corto.');
 if(!j&&[502,503,504,546].includes(res.status))throw new AiErr('server_timeout','El servidor tardó demasiado o se quedó sin recursos (HTTP '+res.status+'). Prueba con un video más corto o inténtalo en un minuto.');
 if(!res.ok||!j||j.ok===false){const c=(j&&typeof j.code==='string')?j.code:'http_'+res.status;throw new AiErr(c,(j&&j.message)||MSG[c]||('Supabase respondió con error HTTP '+res.status+(raw&&!j?': '+raw.trim().slice(0,200):'')))}
 return j}

/* ---- Saldo de IA por plan (usos/generaciones, nunca tokens). El servidor lo calcula (supabase/11-ia-limites.sql); aquí solo se muestra. ---- */
function usageText(u){if(!u||typeof u.remaining!=='number')return'';const n=u.remaining;
 return (n===1?'Te queda 1 uso de IA ':'Te quedan '+n+' usos de IA ')+(u.scope==='month'?'este mes':'en total')}
function noteUsage(u){if(!u||typeof u.remaining!=='number')return;g.PYGemini.usage=u;g.PYGemini.usageAt=Date.now();
 const t=usageText(u)+(typeof u.day_remaining==='number'?' · hoy: '+u.day_remaining:'');
 try{setTimeout(()=>{if(typeof g.toast==='function')g.toast(t)},1200)}catch{}}
/* Lee el saldo actual sin gastar ningún uso (función my_ai_quota de Supabase). Devuelve null si no hay nube o falta el SQL. */
async function quota(){
 try{const sb=g.Cloud&&Cloud.client&&Cloud.client();if(!sb||!(g.Cloud.user&&Cloud.user()))return null;
  const r=await sb.rpc('my_ai_quota');if(r.error||!r.data||typeof r.data.remaining!=='number')return null;
  g.PYGemini.usage=r.data;g.PYGemini.usageAt=Date.now();return r.data}catch{return null}}

const fileB64=blob=>new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(String(r.result).split(',')[1]||'');r.onerror=()=>no(r.error);r.readAsDataURL(blob)});

/* Video → WAV mono 16 kHz (decodeAudioData ya lo remuestrea al ritmo del contexto, así gasta poca memoria). */
async function wav16k(file){
 const AC=g.OfflineAudioContext||g.webkitOfflineAudioContext;
 if(!AC)throw new AiErr('no_audio',MSG.no_audio);
 let ab;
 try{
  const buf=await file.arrayBuffer(),ctx=new AC(1,16000,16000);
  ab=await new Promise((ok,no)=>{const p=ctx.decodeAudioData(buf,ok,no);if(p&&p.catch)p.catch(no)})
 }catch(e){throw new AiErr('no_audio',MSG.no_audio)}
 const n=Math.min(ab.length,16000*MAX_AUDIO_SEC),c0=ab.getChannelData(0),c1=ab.numberOfChannels>1?ab.getChannelData(1):null;
 const out=new DataView(new ArrayBuffer(44+n*2)),w=(o,s)=>{for(let i=0;i<s.length;i++)out.setUint8(o+i,s.charCodeAt(i))};
 w(0,'RIFF');out.setUint32(4,36+n*2,true);w(8,'WAVE');w(12,'fmt ');out.setUint32(16,16,true);out.setUint16(20,1,true);out.setUint16(22,1,true);
 out.setUint32(24,16000,true);out.setUint32(28,32000,true);out.setUint16(32,2,true);out.setUint16(34,16,true);w(36,'data');out.setUint32(40,n*2,true);
 for(let i=0;i<n;i++){let v=c1?(c0[i]+c1[i])/2:c0[i];v=v<-1?-1:v>1?1:v;out.setInt16(44+i*2,v<0?v*32768:v*32767,true)}
 return{blob:new Blob([out.buffer],{type:'audio/wav'}),dur:n/16000,cut:ab.length>n}}

/* Subtítulos: devuelve [{start,end,text}]. */
async function subtitles(file,o){
 o=o||{};let body;
 if(file.size<=DIRECT_MAX){body={audio_b64:await fileB64(file),mime:file.type||'video/mp4'};if(o.duration)body.duration=o.duration}
 else{const a=await wav16k(file);body={audio_b64:await fileB64(a.blob),mime:'audio/wav',duration:a.dur};subtitles.cut=a.cut}
 body.lang=o.lang||'es';
 if(body.audio_b64.length>19e6)throw new AiErr('too_big','El video es demasiado grande para transcribirlo ('+Math.round(body.audio_b64.length/1.37e6)+' MB). Usa uno más corto.');
 const j=await api('gemini-subtitles',body,150000);
 g.PYGemini.last={detected:j.detected_language||'',target:j.target||body.lang,translated:!!j.translated,model:j.model||''};noteUsage(j.usage);
 return Array.isArray(j.subtitles)?j.subtitles:[]}

/* Textos por red, en UNA sola llamada: devuelve {tiktok:{title,desc,tags},…}. */
async function captions(o){
 const j=await api('gemini-captions',{topic:o.topic||'',transcript:o.transcript||'',nets:o.nets||[],lang:o.lang||'es'});
 noteUsage(j.usage);return j.captions||{}}

g.PYGemini={subtitles,captions,quota,usageText,usage:null,usageAt:0,MAX_AUDIO_SEC};
})(window);
