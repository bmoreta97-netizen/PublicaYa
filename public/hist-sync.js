/* PublicaYa · Historial y métricas en Supabase (tabla publication_history, ver supabase/07-historial.sql).
   - Cada vez que la app guarda el historial (publicar, refrescar métricas de YouTube/TikTok/Instagram/Facebook, «Eliminar de redes», quitar registro…)
     este archivo sube a Supabase SOLO las publicaciones que cambiaron y borra las que se quitaron.
   - Al abrir la app, al entrar a Historial o al volver a ella, baja el historial de Supabase (también en otro dispositivo).
     El almacenamiento local queda como caché rápida.
   Se escribe con la sesión del usuario (RLS: cada quien solo ve lo suyo). No hay ninguna clave aquí. */
(function(g){'use strict';
const ST='py_hsync',cfg=()=>g.PY_CONFIG||{};
const live=()=>!!(g.Cloud&&Cloud.enabled&&Cloud.user&&Cloud.user());
const uid=()=>{try{return Cloud.user().id}catch{return null}};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function token(){
 try{if(Cloud.token)return await Cloud.token()}catch{}
 try{const k=Object.keys(localStorage).find(x=>/^sb-.*-auth-token$/.test(x));return k?(JSON.parse(localStorage.getItem(k)).access_token||null):null}catch{return null}}
/* JSON con claves ordenadas: jsonb de Postgres reordena las claves, así que el hash no puede depender del orden */
const stable=o=>o===null||typeof o!=='object'?JSON.stringify(o===undefined?null:o):Array.isArray(o)?'['+o.map(stable).join(',')+']':'{'+Object.keys(o).filter(k=>o[k]!==undefined).sort().map(k=>JSON.stringify(k)+':'+stable(o[k])).join(',')+'}';
const hash=e=>{const s=stable(e);let h=5381;for(let i=0;i<s.length;i++)h=((h<<5)+h+s.charCodeAt(i))>>>0;return h+'.'+s.length};
const getSt=()=>{try{return JSON.parse(localStorage.getItem(ST)||'{}')}catch{return{}}};
const setSt=s=>{try{localStorage.setItem(ST,JSON.stringify(s))}catch{}};
const orig=social.saveHistory.bind(social);   /* escritura local SIN enganche (la usa el pull para no crear un bucle) */
let busy=false,again=false,timer=null,pulling=false,lastPull=0;

async function rest(path,opt){
 const t=await token();if(!t)throw new Error('no_session');
 const r=await fetch(cfg().SUPABASE_URL+'/rest/v1/'+path,Object.assign({},opt,{headers:Object.assign({Authorization:'Bearer '+t,apikey:cfg().SUPABASE_KEY,'Content-Type':'application/json'},(opt&&opt.headers)||{})}));
 if(!r.ok){const x=await r.text().catch(()=>'');throw new Error('HTTP '+r.status+' '+x.slice(0,160))}
 return r}
const row=(e,u)=>({user_id:u,entry_id:e.id,name:String(e.name||'').slice(0,300),date_text:e.date||null,sched:e.sched||null,nets:e.nets||[],updated_at:new Date().toISOString()});

/* sube lo que cambió y borra lo que se quitó */
async function flush(){
 if(!live())return;
 if(busy){again=true;return}
 busy=true;
 try{
  const u=uid(),st=getSt();if(!u||(st.uid&&st.uid!==u))return;   /* caché de otra cuenta: no se sube; el pull la reemplaza */
  const map=st.map||{},cur=social.history(),ids=new Set(cur.map(e=>e.id)),up=cur.filter(e=>hash(e)!==map[e.id]),del=Object.keys(map).filter(k=>!ids.has(+k));
  for(let i=0;i<up.length;i+=40){const part=up.slice(i,i+40);
   await rest('publication_history?on_conflict=user_id,entry_id',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify(part.map(e=>row(e,u)))});
   part.forEach(e=>{map[e.id]=hash(e)})}
  for(let i=0;i<del.length;i+=60){const part=del.slice(i,i+60);
   await rest('publication_history?entry_id=in.('+part.join(',')+')',{method:'DELETE'});part.forEach(k=>{delete map[k]})}
  setSt({uid:u,map})}
 catch(e){console.warn('historial→Supabase:',e&&e.message)}
 finally{busy=false;if(again){again=false;queue(1500)}}}
function queue(ms){clearTimeout(timer);timer=setTimeout(flush,ms==null?1200:ms)}

/* baja el historial de Supabase y lo mezcla con la caché local */
async function pull(){
 if(!live()||pulling)return;
 pulling=true;
 try{
  const r=await rest('publication_history?select=entry_id,name,date_text,sched,nets&order=entry_id.desc&limit=1000'),rows=await r.json();
  const u=uid(),st=getSt(),local=social.history();
  const srv=(rows||[]).map(x=>({id:+x.entry_id,name:x.name,date:x.date_text,...(x.sched?{sched:x.sched}:{}),nets:Array.isArray(x.nets)?x.nets:[]}));
  let merged,map={};
  if(st.uid&&st.uid!==u){merged=srv;srv.forEach(e=>{map[e.id]=hash(e)})}   /* la caché era de otra cuenta: se reemplaza */
  else{
   const old=st.map||{},sid=new Set(srv.map(e=>e.id)),lm=new Map(local.map(e=>[e.id,e]));
   /* local que nunca se subió → se conserva y se sube; local que sí se subió pero ya no está en Supabase → se borró en otro dispositivo */
   const mine=local.filter(e=>!sid.has(e.id)&&old[e.id]===undefined);
   const both=srv.map(s=>{const l=lm.get(s.id);if(l&&hash(l)!==old[s.id]){map[s.id]=old[s.id];return l}map[s.id]=hash(s);return s});   /* si cambió aquí desde la última sync, gana lo local */
   merged=[...mine,...both].sort((a,b)=>b.id-a.id)}
  orig(merged);setSt({uid:u,map});lastPull=Date.now();
  if(typeof render==='function'&&g.S&&S.tab==='hist')render();
  queue(300)}
 catch(e){console.warn('Supabase→historial:',e&&e.message)}
 finally{pulling=false}}

social.saveHistory=function(h){const r=orig(h);queue();return r};

function whenReady(fn,t=15000){const t0=Date.now(),i=setInterval(()=>{if(live()){clearInterval(i);fn()}else if(Date.now()-t0>t)clearInterval(i)},400)}
whenReady(pull);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&Date.now()-lastPull>12e4)pull()});
g.PYHist={pull,flush,kick(){if(Date.now()-lastPull>18e4)pull()}};
})(window);
