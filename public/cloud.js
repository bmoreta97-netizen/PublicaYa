/* PublicaYa · nube (Supabase): cuentas de usuario + datos de cada cliente.
   Funciona como "caché local + sincronización": la app sigue leyendo de localStorage (rápido y sin internet)
   y cada cambio se sube a Supabase en segundo plano. Al iniciar sesión se descargan los datos del usuario. */
(function(){
const C=window.PY_CONFIG||{};
const KEYS=['py_ws','py_acc','py_history','py_sched','py_used','py_notifs'];   /* datos que se guardan por usuario */
const LS={get(k){try{return localStorage.getItem(k)}catch{return null}},set(k,v){try{localStorage.setItem(k,v)}catch{}},del(k){try{localStorage.removeItem(k)}catch{}}};
const enabled=!!(C.SUPABASE_URL&&C.SUPABASE_KEY&&window.supabase&&window.supabase.createClient);
let sb=null,user=null,plan='free',timer=null,flushing=false,status='idle',noTable=false,onChange=()=>{};
let dirty=new Set((()=>{try{return JSON.parse(LS.get('py_dirty')||'[]')}catch{return[]}})());
const saveDirty=()=>LS.set('py_dirty',JSON.stringify([...dirty]));

function msg(e){const m=String((e&&e.message)||e||'');
 if(/invalid login credentials/i.test(m))return'Correo o contraseña incorrectos.';
 if(/already registered|already been registered/i.test(m))return'Ese correo ya tiene una cuenta. Inicia sesión.';
 if(/email not confirmed/i.test(m))return'Confirma tu correo antes de entrar (revisa tu bandeja y el spam).';
 if(/rate limit|too many|seconds/i.test(m))return'Demasiados intentos. Espera un minuto e inténtalo de nuevo.';
 if(/password should be|at least \d+ char|weak/i.test(m))return'La contraseña es muy débil. Usa al menos 6 caracteres.';
 if(/signups? (not allowed|disabled)/i.test(m))return'El registro está desactivado en este momento.';
 if(/expired|otp_expired|invalid or has expired/i.test(m))return'El enlace venció o ya se usó. Inicia sesión; si no puedes, regístrate de nuevo.';
 if(/failed to fetch|networkerror|load failed|network request/i.test(m))return'Sin conexión. Revisa tu internet e inténtalo otra vez.';
 return m||'No se pudo completar. Inténtalo otra vez.'}

const native=()=>{try{return !!(window.Capacitor&&Capacitor.isNativePlatform&&Capacitor.isNativePlatform())}catch{return false}};
/* a dónde vuelve el cliente al pulsar el enlace del correo: la app (APK) o la página web */
const redirect=()=>native()?'publicaya://auth':location.href.split('#')[0].split('?')[0];
const landing={hash:'',error:''};
function setUser(u){user=u?{id:u.id,email:u.email||''}:null;if(user)LS.set('py_uid',user.id)}
function wipeLocal(){KEYS.forEach(k=>LS.del(k));LS.del('py_dirty');LS.del('py_plan_override');LS.del('py_uid');dirty=new Set();clearTimeout(timer)}

async function loadPlan(){
 try{const r=await sb.from('profiles').select('plan').eq('id',user.id).maybeSingle();
  plan=(r&&r.data&&r.data.plan==='pro')?'pro':'free'}catch{plan='free'}}

async function load(){
 const r=await sb.from('user_state').select('key,value').eq('user_id',user.id);
 if(r.error){
  /* la tabla user_state aún no existe en Supabase: se entra igual y los datos quedan solo en este teléfono */
  if(r.error.code==='PGRST205'||r.error.code==='42P01'||/schema cache|does not exist|Could not find the table/i.test(r.error.message||'')){noTable=true;status='setup';await loadPlan();onChange();return}
  throw r.error}
 noTable=false;
 const rows=Object.fromEntries((r.data||[]).map(x=>[x.key,x.value]));
 KEYS.forEach(k=>{
  if(dirty.has(k))return;                                   /* cambio local aún sin subir: se conserva */
  if(k in rows&&rows[k]!==null)LS.set(k,JSON.stringify(rows[k]));else LS.del(k)});
 await loadPlan();
 if(dirty.size)flush()}

async function flush(){
 if(!enabled||!user||flushing||!dirty.size||noTable)return;
 flushing=true;status='saving';onChange();
 const keys=[...dirty],now=new Date().toISOString(),rows=[];
 keys.forEach(k=>{const raw=LS.get(k);if(raw===null)return;try{rows.push({user_id:user.id,key:k,value:JSON.parse(raw),updated_at:now})}catch{}});
 try{
  if(rows.length){const r=await sb.from('user_state').upsert(rows,{onConflict:'user_id,key'});if(r.error)throw r.error}
  keys.forEach(k=>dirty.delete(k));saveDirty();status=dirty.size?'pending':'ok'}
 catch(e){status='error';clearTimeout(timer);timer=setTimeout(flush,15000)}
 flushing=false;onChange();
 if(dirty.size&&status!=='error')timer=setTimeout(flush,300)}

/* entra con este usuario: borra datos de otra persona, descarga los suyos; si falla la red, no deja la sesión a medias */
async function enter(u){
 if(LS.get('py_uid')!==u.id)wipeLocal();setUser(u);
 try{await load()}catch(e){user=null;try{await sb.auth.signOut()}catch{}throw new Error(msg(e))}
 return user}
const Cloud={
 enabled,
 noTable:()=>noTable,
 testMode:!!C.TEST_MODE,
 onChange(f){onChange=f||(()=>{})},
 user:()=>user,
 plan:()=>plan,
 client:()=>sb,   /* cliente de Supabase (lo usa el menú lateral para cambiar correo/contraseña) */
 status:()=>status,
 pending:()=>dirty.size,
 message:msg,

 /* Al abrir la app: recupera la sesión guardada y descarga los datos. Nunca bloquea más de unos segundos. */
 async init(){
  if(!enabled)return null;
  try{const h=location.hash||'';
   if(/access_token=/.test(h)&&/type=(signup|email|magiclink|recovery|invite)/.test(h))landing.hash=h;
   else if(/error_description=/.test(h))landing.error=msg(decodeURIComponent((h.match(/error_description=([^&]+)/)||[])[1]||'').replace(/\+/g,' '))}catch{}
  sb=window.supabase.createClient(C.SUPABASE_URL,C.SUPABASE_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,storage:window.localStorage}});
  sb.auth.onAuthStateChange((ev,s)=>{if(ev==='SIGNED_OUT'&&user){user=null;onChange('out')}});
  try{
   const {data}=await Promise.race([sb.auth.getSession(),new Promise((_,j)=>setTimeout(()=>j(new Error('timeout')),6000))]);
   if(data&&data.session){setUser(data.session.user);
    try{await Promise.race([load(),new Promise((_,j)=>setTimeout(()=>j(new Error('timeout')),6000))])}
    catch(e){/* sin internet: se usa lo guardado en el teléfono y se sincroniza después */ status='error'}}
  }catch(e){const u=(()=>{try{const k=Object.keys(localStorage).find(x=>/^sb-.*-auth-token$/.test(x));return k&&JSON.parse(LS.get(k)).user}catch{return null}})();if(u)setUser(u)}
  addEventListener('online',()=>flush());
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&user){flush();loadPlan().then(()=>onChange('plan'))}else if(user&&dirty.size)flush()});
  addEventListener('pagehide',()=>{if(dirty.size)flush()});
  return user},

 async signIn(email,pw){
  const r=await sb.auth.signInWithPassword({email,password:pw});
  if(r.error)throw new Error(msg(r.error));
  return enter(r.data.user)},

 /* devuelve {confirm:true} si Supabase exige confirmar el correo antes de entrar */
 async signUp(email,pw){
  const r=await sb.auth.signUp({email,password:pw,options:{emailRedirectTo:redirect()}});
  if(r.error)throw new Error(msg(r.error));
  const u=r.data&&r.data.user;
  if(u&&Array.isArray(u.identities)&&u.identities.length===0)throw new Error(msg('User already registered'));
  if(!r.data.session)return{confirm:true};
  await enter(r.data.user);return{confirm:false}},

 /* la app Android recibe el enlace publicaya://auth#access_token=... del correo de confirmación */
 async handleUrl(url){
  if(!enabled||!sb||!url)return null;
  const i=url.indexOf('#'),q=url.indexOf('?'),frag=i>=0?url.slice(i+1):q>=0?url.slice(q+1):'',p=new URLSearchParams(frag);
  if(p.get('error_description'))throw new Error(msg(p.get('error_description')));
  const at=p.get('access_token'),rt=p.get('refresh_token');if(!at||!rt)return null;
  const r=await sb.auth.setSession({access_token:at,refresh_token:rt});
  if(r.error)throw new Error(msg(r.error));
  const u=r.data.user||(r.data.session&&r.data.session.user);if(!u)return null;
  await enter(u);return{user,type:p.get('type')||''}},
 landing:()=>landing,
 native,
 redirect,

 /* cierra sesión al instante en la pantalla; la red se avisa en segundo plano */
 signOut(){
  const pend=dirty.size&&user?flush():Promise.resolve();
  const s=sb;setUser(null);plan='free';status='idle';
  return pend.catch(()=>{}).then(()=>s&&s.auth.signOut().catch(()=>{})).then(()=>wipeLocal())},

 /* la app avisa cada vez que guarda una clave en localStorage */
 touch(k){if(!enabled||!user||!KEYS.includes(k))return;dirty.add(k);saveDirty();status=noTable?'setup':'pending';clearTimeout(timer);timer=setTimeout(flush,700);onChange()},
 flush};
window.Cloud=Cloud;
})();
