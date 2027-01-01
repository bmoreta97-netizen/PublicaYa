/* PublicaYa · menú lateral (drawer) v27
   Panel derecho del botón de 3 rayas: cuenta y acceso (push, correo, huella), plan y workspace,
   ajustes de la APK (localStorage), soporte y legal, eliminar cuenta en 2 pasos y cerrar sesión.
   Se carga DESPUÉS del script principal de index.html y reutiliza sus funciones (S, social, modal, toast, I, upgrade…).
   No reemplaza nada: envuelve publish / render / pick / resetStudio / sysNotify / authService.signOut para añadir los ajustes.
   No toca social.publish, connectModal ni onLink (eso es de youtube.js). */
(function(){
'use strict';
const LS={get(k){try{return localStorage.getItem(k)}catch{return null}},set(k,v){try{localStorage.setItem(k,v)}catch{}},del(k){try{localStorage.removeItem(k)}catch{}}};
const DW=window.DW={};
const P=()=>(window.Capacitor&&Capacitor.Plugins)||{};
const native=()=>{try{return Cloud.native()}catch{return false}};

/* ---------- iconos extra (se suman al set IC de index.html) ---------- */
Object.assign(IC,{
 bell:'<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
 mail:'<rect x="2" y="4" width="20" height="16" rx="3"/><path d="m22 7-10 6L2 7"/>',
 finger:'<path d="M12 11c0 3-.5 5.5-1.5 8"/><path d="M8 15c.3-1.3.5-2.6.5-4a3.5 3.5 0 0 1 7 0c0 1.2 0 2.3-.2 3.4"/><path d="M5 11a7 7 0 0 1 14 0c0 2.2-.2 4-.6 5.6"/><path d="M5.5 16c.3-1.6.5-3.2.5-5"/>',
 shield:'<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/><path d="m9 12 2 2 4-4"/>',
 help:'<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.7M12 17v.01"/>',
 msg:'<path d="M21 12a8 8 0 0 1-11.6 7.1L3 20l1-5.2A8 8 0 1 1 21 12z"/>',
 doc:'<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
 grid:'<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
 moon:'<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
 play:'<circle cx="12" cy="12" r="9"/><path d="m10 8.5 5 3.5-5 3.5z"/>',
 sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'});

/* ---------- ajustes de la APK (localStorage, todos apagados por defecto = comportamiento de siempre) ---------- */
const PK={confirm:'py_pref_confirm',lastnet:'py_pref_lastnet',histopen:'py_pref_histopen'};
const pref=k=>LS.get(PK[k])==='1', setPref=(k,v)=>LS.set(PK[k],v?'1':'0');

/* ---------- "Recordar última red usada" (por workspace) ---------- */
const LNK='py_pref_lastnets';
const lastMap=()=>{try{return JSON.parse(LS.get(LNK)||'{}')}catch{return{}}};
function saveLast(){if(!pref('lastnet'))return;const m=lastMap();m[S.ws]=[...S.sel];LS.set(LNK,JSON.stringify(m))}
function applyLast(){if(!pref('lastnet'))return;const k=lastMap()[S.ws];if(!k||!k.length)return;try{const E=new Set(eligible());S.sel=new Set(k.filter(x=>E.has(x)))}catch{}}

/* ---------- Tema: Automático (sigue al sistema) / Oscuro (el de siempre) / Claro ---------- */
const mqD=window.matchMedia&&matchMedia('(prefers-color-scheme: dark)'),mqL=window.matchMedia&&matchMedia('(prefers-color-scheme: light)');
const themePref=()=>{const v=LS.get('py_theme');return v==='dark'||v==='light'||v==='auto'?v:'light'};   /* sin elección guardada: CLARO por defecto */
const sysTheme=()=>mqD&&mqD.matches?'dark':mqL&&mqL.matches?'light':'dark';
const effTheme=()=>{const t=themePref();return t==='auto'?sysTheme():t};
function applyTheme(){const e=effTheme(),h=document.documentElement;h.dataset.theme=e;h.style.colorScheme=e;
 const m=document.querySelector('meta[name=theme-color]');if(m)m.setAttribute('content',e==='light'?'#F2F4FB':'#080C18')}
[mqD,mqL].forEach(q=>{if(!q)return;const f=()=>{if(themePref()==='auto')applyTheme()};if(q.addEventListener)q.addEventListener('change',f);else if(q.addListener)q.addListener(f)});
function setTheme(v){LS.set('py_theme',v);applyTheme();if(root&&root.classList.contains('on'))paint();
 toast(v==='auto'?'Tema automático: sigue al sistema ('+(effTheme()==='dark'?'oscuro':'claro')+')':v==='dark'?'Tema oscuro activado':'Tema claro activado','ok')}
window.PYTheme={set:setTheme,get:themePref,effective:effTheme};
applyTheme();

/* ---------- huella digital (plugin de biometría de Capacitor) ---------- */
let asking=false,hidAt=0,skipUntil=0;
const GRACE=30000;                                  /* tiempo fuera de la app antes de volver a pedir la huella */
const skipLock=ms=>{skipUntil=Date.now()+ms};       /* galería / compartir pausan la app: no bloquear al volver */
DW.skipLock=skipLock;   /* lo usa el envío a X para no mostrar el bloqueo con huella al volver de X */
document.addEventListener('click',e=>{const t=e.target;if(!t||!t.closest)return;const l=t.closest('label,input[type=file]');
 if(l&&(l.matches('input[type=file]')||l.querySelector('input[type=file]')))skipLock(180000)},true);
const Bio={
 plugin(){const p=P();return p.BiometricAuthNative||p.BiometricAuth||null},
 alt(){return P().NativeBiometric||null},
 async available(){
  if(!native())return{ok:false,why:'Solo disponible en la app Android.'};
  try{const p=this.plugin();
   if(p&&p.checkBiometry){const r=await p.checkBiometry(),c=String((r&&(r.code||r.reason))||'');
    if(r&&r.isAvailable)return{ok:true};
    if(/enrolled/i.test(c))return{ok:false,why:'No hay huellas registradas. Agrégala en Ajustes del teléfono > Seguridad.'};
    if(/lockout/i.test(c))return{ok:false,why:'Demasiados intentos fallidos. Espera unos segundos y vuelve a intentar.'};
    return{ok:false,why:'Este teléfono no tiene sensor de huella disponible.'}}
   const a=this.alt();
   if(a&&a.isAvailable){const r=await a.isAvailable();return r&&r.isAvailable?{ok:true}:{ok:false,why:'Este teléfono no tiene huella disponible o no hay ninguna registrada.'}}
  }catch(e){return{ok:false,why:'No se pudo comprobar la huella en este teléfono.'}}
  return{ok:false,why:'Este APK no incluye el plugin de huella. Genera un APK nuevo en GitHub (Actions → Construir app Android) e instálalo; en el menú debe decir v28 o superior.'}},
 /* devuelve: ok | cancel | fail | unavail | none */
 async ask(reason){
  asking=true;
  try{const p=this.plugin();
   if(p&&p.internalAuthenticate){await p.internalAuthenticate({reason,cancelTitle:'Cancelar',allowDeviceCredential:true,iosFallbackTitle:'Usar código',androidTitle:'PublicaYa',androidSubtitle:reason,androidConfirmationRequired:false});return'ok'}
   if(p&&p.authenticate){await p.authenticate({reason,cancelTitle:'Cancelar',allowDeviceCredential:true,androidTitle:'PublicaYa',androidSubtitle:reason});return'ok'}
   const a=this.alt();
   if(a&&a.verifyIdentity){await a.verifyIdentity({reason,title:'PublicaYa',subtitle:reason,useFallback:true,maxAttempts:3});return'ok'}
   return'none'}
  catch(e){const c=String((e&&(e.code||e.message))||'');
   if(/cancel|dismiss/i.test(c))return'cancel';
   if(/notenrolled|notavailable|not.?available|passcodenotset|nodevicecredential|no_hardware/i.test(c))return'unavail';
   return'fail'}
  finally{asking=false;hidAt=0}}};
const bioOn=()=>{const s=session();return !!s&&native()&&LS.get('py_bio')===s.email};
const rmLock=()=>{const l=document.getElementById('lock');if(l)l.remove()};
function showLock(){if(document.getElementById('lock'))return;
 const d=document.createElement('div');d.id='lock';
 d.innerHTML=`<div class="lk-c"><img src="icons/logo-mark.png" width="76" height="76" alt=""><h2>PublicaYa bloqueada</h2><p id="lkm">Usa tu huella para entrar.</p><button type="button" class="cta" id="lkb">${I('lock')} Desbloquear con huella</button><button type="button" class="btn w-full" style="min-height:50px;margin-top:12px" id="lko">${I('logout','sm')} Cerrar sesión</button></div>`;
 document.body.append(d);
 d.querySelector('#lkb').onclick=unlock;
 d.querySelector('#lko').onclick=()=>{rmLock();doLogout()};   /* respaldo: siempre se puede cerrar sesión desde el bloqueo */
 unlock()}
async function unlock(){if(asking)return;const m=document.getElementById('lkm');
 if(m)m.textContent='Confirma tu identidad…';
 const r=await Bio.ask('Desbloquea PublicaYa');
 if(r==='ok'){rmLock();return}
 if(r==='none'||r==='unavail'){LS.del('py_bio');rmLock();toast('Se desactivó el bloqueo con huella: no está disponible en este teléfono.','err');return}  /* nunca dejar al usuario encerrado */
 if(m)m.textContent=r==='cancel'?'Desbloqueo cancelado. Vuelve a intentarlo o cierra sesión.':'No se reconoció la huella. Inténtalo otra vez o cierra sesión.'}
function onHide(){if(!asking&&!hidAt)hidAt=Date.now()}
function onShow(){const t=hidAt;hidAt=0;if(!t||asking)return;if(Date.now()-t<GRACE||Date.now()<skipUntil)return;if(bioOn())showLock()}
document.addEventListener('visibilitychange',()=>document.hidden?onHide():onShow());
try{const CA=P().App;if(CA&&CA.addListener)CA.addListener('appStateChange',s=>s&&s.isActive?onShow():onHide())}catch{}

/* ---------- cerrar sesión (limpia el bloqueo: no queda nada que atrape al usuario) ---------- */
let lnDone=false,boot=true,root=null,hist=false,T0=Date.now();
const _so=authService.signOut;
authService.signOut=function(){LS.del('py_bio');rmLock();lnDone=false;return _so.apply(authService,arguments)};
function doLogout(){closeDrawer();authService.signOut();render()}

/* ---------- envolver funciones existentes para aplicar los ajustes ---------- */
const _render=window.render;
window.render=function(){
 const s=session();
 if(!s){rmLock();if(root&&root.classList.contains('on'))closeDrawer(true);lnDone=false}
 else{
  if(boot){boot=false;if(Date.now()-T0<8000){if(bioOn())showLock();if(pref('histopen'))S.tab='hist'}}   /* solo al abrir la app (primeros 8 s) */
  if(!lnDone){lnDone=true;try{const w=social.wsList();if(!w.find(x=>x.id===S.ws))S.ws=w[0].id}catch{}applyLast()}}
 return _render.apply(this,arguments)};
['pick','pickAll','grpUse'].forEach(n=>{const f=window[n];if(typeof f!=='function')return;window[n]=function(){const r=f.apply(this,arguments);saveLast();return r}});
const _rs=window.resetStudio;
if(typeof _rs==='function')window.resetStudio=function(){const r=_rs.apply(this,arguments);applyLast();return r};
const _sn=window.sysNotify;
if(typeof _sn==='function')window.sysNotify=function(){if(LS.get('py_push')==='0')return;return _sn.apply(this,arguments)};
const _pub=window.publish;
window.publish=function(){
 if(pref('confirm')&&!S.busy&&maxStep()>=3&&S.sel.size&&!(S.when==='sched'&&!S.at))return confirmPub();
 return _pub.apply(this,arguments)};
function confirmPub(){const t=targets(),sched=S.when==='sched'&&S.at,n=t.length,vid=S.mode==='video';
 const tx=(t.length&&textFor(t[0].pid))||S.text||{},title=(tx.title||'').trim(),desc=(tx.desc||'').trim().slice(0,100),tags=(tx.tags||'').split(/\s+/).filter(x=>/^#\w/.test(x)).slice(0,3).join(' ');
 const name=vid?(S.file?S.file.name:'Sin video'):S.imgs.length+' imagen'+(S.imgs.length===1?'':'es');
 const thumb=vid&&S.url?`<video src="${S.url}#t=${(S.seek||0)+.1}" ${S.cover?`poster="${S.cover}"`:''} muted playsinline preload="metadata"></video>`:(!vid&&S.imgs[0]?`<img src="${S.imgs[0].url}" alt="">`:I(vid?'video':'image'));
 const chips=[vid&&S.meta&&S.meta.d?fmtDur(S.meta.d):'',vid&&S.file?fmtSize(S.file.size):''].filter(Boolean).map(x=>`<span>${x}</span>`).join('');
 const rows=t.map(x=>{const p=PL(x.pid),c=(NETC[x.pid]||['#8097FF','#5068F0'])[1],st=(typeof fitTag==='function'&&fitTag(p))||(sched?`<span class="pill ac">${I('clock','sm')}Programada</span>`:`<span class="pill ok"><span class="dot"></span>Lista</span>`);
  return`<div class="pc-r"><span class="ico" style="box-shadow:0 0 0 1.5px ${c}66">${p.l}</span><div class="min-w-0 flex-1"><b class="block truncate" style="font-size:14px">${p.name}</b><span class="block truncate t3" style="font-size:12px">${esc(x.h)}</span></div>${st}</div>`}).join('');
 modal(`<div class="grab"></div>
 <div class="pc-h"><span class="pc-ic">${I('send')}</span><div class="min-w-0"><div class="pc-t">${sched?'¿Programar publicación?':'¿Publicar ahora?'}</div><div class="pc-s">Se ${sched?'programará':'publicará'} en ${n} red${n===1?'':'es'}${sched?' · '+fmtDate(new Date(S.at).getTime()):' · al instante'}</div></div></div>
 <div class="pc-pv"><div class="pc-th">${thumb}</div><div class="pc-i"><div class="pc-n">${esc(title||name)}</div>${title?`<div class="pc-n t3" style="font-weight:500;font-size:12px;margin-top:1px">${esc(name)}</div>`:''}${chips?`<div class="pc-m">${chips}</div>`:''}${desc?`<div class="pc-d">${esc(desc)}</div>`:`<div class="pc-d t3">Sin descripción</div>`}${tags?`<div class="pc-g">${esc(tags)}</div>`:''}</div></div>
 <div class="pc-l">${rows}</div>
 <div class="grid grid-cols-2 gap-3"><button class="btn pc-rv" onclick="closeModal()">Revisar</button><button class="cta pc-go" onclick="DW.pubGo()">${sched?'Programar':'Publicar'}</button></div>`,1)}
DW.pubGo=()=>{closeModal();const P=window.PYTikTok;if(P&&P.pre)P.pre().then(ok=>{if(ok)_pub()});else _pub()};

/* ---------- el panel ---------- */
function build(){if(root)return;
 root=document.createElement('div');root.className='dw';root.id='dw';root.setAttribute('aria-hidden','true');
 root.innerHTML='<div class="dw-bd"></div><aside class="dw-p" role="dialog" aria-modal="true" aria-label="Menú"></aside>';
 document.body.append(root);
 root.querySelector('.dw-bd').addEventListener('click',()=>closeDrawer());
 const p=root.querySelector('.dw-p');let x0=null;
 p.addEventListener('touchstart',e=>{x0=e.touches[0].clientX},{passive:true});
 p.addEventListener('touchend',e=>{if(x0==null)return;const d=e.changedTouches[0].clientX-x0;x0=null;if(d>90)closeDrawer()},{passive:true});   /* deslizar a la derecha = cerrar */
 root.addEventListener('click',e=>{const b=e.target.closest('[data-a]');if(!b)return;const f=ACT[b.dataset.a];if(f)f(b)});
 root.addEventListener('change',onChange)}
let painted=false;   /* el contenido se pinta UNA vez antes de abrir; las siguientes veces se refresca DESPUÉS del primer fotograma para no bloquear la animación */
function openDrawer(){
 if(!session()){if(typeof menuModal==='function')return menuModal();return}
 const fresh=!painted;
 try{build();if(fresh){paint();painted=true}}catch(e){console.error('drawer',e);if(typeof menuModal==='function'){if(root){root.remove();root=null}painted=false;return menuModal()}return}   /* si algo fallara, el menú antiguo sigue funcionando */
 root.classList.add('on');root.setAttribute('aria-hidden','false');document.body.classList.add('dw-open');
 if(!hist){try{history.pushState({dw:1},'');hist=true}catch{}}                 /* el botón "atrás" de Android cierra el panel */
 if(!fresh)requestAnimationFrame(()=>requestAnimationFrame(()=>{try{if(root&&root.classList.contains('on'))paint()}catch(e){console.error('drawer',e)}}))}
function closeDrawer(fromPop){if(!root||!root.classList.contains('on'))return;
 root.classList.remove('on');root.setAttribute('aria-hidden','true');document.body.classList.remove('dw-open');
 if(hist&&!fromPop){hist=false;try{history.back()}catch{}}else hist=false}
addEventListener('popstate',()=>{if(hist&&root&&root.classList.contains('on')){hist=false;closeDrawer(true)}});
window.openDrawer=openDrawer;window.closeDrawer=closeDrawer;

const row=(a,ic,t,sub,cls)=>`<button type="button" class="dw-r ${cls||''}" data-a="${a}"><span class="dw-i">${I(ic)}</span><span class="dw-t"><b>${t}</b>${sub?`<small>${sub}</small>`:''}</span>${I('chevR','sm')}</button>`;
const tgl=(k,ic,t,sub,on,dis)=>`<label class="dw-r ${dis?'off':''}"><span class="dw-i">${I(ic)}</span><span class="dw-t"><b>${t}</b><small>${sub}</small></span><input type="checkbox" class="sw" data-sw="${k}" ${on?'checked':''} ${dis?'disabled':''}></label>`;
function langBlock(){if(!window.PYLang)return'';const L=PYLang.get();
 return`<div class="dw-r static"><span class="dw-i">${I('msg')}</span><span class="dw-t"><b>Idioma</b><small>${L==='en'?'English':'Español'}</small></span></div><div style="padding:0 14px 14px"><div class="seg">${[['es','ES'],['en','EN']].map(([k,l])=>`<button type="button" class="${L===k?'on':''}" data-a="lang-${k}">${l}</button>`).join('')}</div></div>`}
function themeBlock(){const th=themePref(),ef=effTheme();
 const sub=th==='auto'?'Automático · sigue al sistema ('+(ef==='dark'?'oscuro':'claro')+')':th==='dark'?'Oscuro · el tema de siempre':'Claro';
 return`<div class="dw-r static"><span class="dw-i">${I(ef==='dark'?'moon':'sun')}</span><span class="dw-t"><b>Tema de la app</b><small>${sub}</small></span></div><div style="padding:0 14px 14px"><div class="seg">${[['auto','Automático'],['dark','Oscuro'],['light','Claro']].map(([k,l])=>`<button type="button" class="${th===k?'on':''}" data-a="theme-${k}">${l}</button>`).join('')}</div></div>`}
function paint(){const s=session();if(!s||!root)return;
 const pro=s.plan==='pro',tr=pro?billingService.trialInfo():null,em=s.email||'',ws=social.wsList(),nat=native(),pushOff=LS.get('py_push')==='0',nh=social.history().length,sl=syncLine();
 const test=(typeof DEV==='function'&&DEV())?`<div class="dw-r static"><span class="dw-i">${I('bolt')}</span><span class="dw-t"><b>Plan de prueba (solo desarrollo)</b><small>Solo cambia la interfaz; el servidor decide el plan real</small></span></div><div style="padding:0 14px 14px"><div class="seg"><button type="button" class="${!pro?'on':''}" data-a="planfree">Free</button><button type="button" class="${pro?'on':''}" data-a="planpro">${I('crown','sm')} Pro</button></div></div>`:'';
 /* Saldo de IA (usos restantes, no tokens): se lee del servidor y se repinta al llegar; se refresca como mucho cada 30 s */
 if(window.PYGemini&&PYGemini.quota&&Date.now()-(PYGemini.usageAt||0)>30000&&!paint.aiBusy){paint.aiBusy=true;PYGemini.quota().then(()=>{paint.aiBusy=false;if(root&&root.classList.contains('on'))paint()},()=>{paint.aiBusy=false})}
 const aiu=window.PYGemini&&PYGemini.usage&&PYGemini.usageText?PYGemini.usageText(PYGemini.usage):'';
 const aib=aiu?`<div class="dw-r static" style="padding-bottom:11px"><span class="dw-i">${I('sparkles')}</span><span class="dw-t"><b>Uso de IA</b><small>${aiu}${typeof PYGemini.usage.day_remaining==='number'?' · hoy: '+PYGemini.usage.day_remaining:''}</small></span></div>`:'';
 const wsb=pro?`<div class="dw-r static"><span class="dw-i">${I('grid')}</span><span class="dw-t"><b>Espacio de trabajo</b><small>Cambia de marca o perfil</small></span></div><div class="dw-ws"><select class="inp" data-ws aria-label="Espacio de trabajo">${ws.map(w=>`<option value="${w.id}" ${w.id===S.ws?'selected':''}>${esc(w.name)}</option>`).join('')}</select><button type="button" class="btn" style="min-height:48px" aria-label="Nuevo espacio de trabajo" data-a="wsnew">${I('plus')}</button></div>`
  :`<button type="button" class="dw-r" data-a="wslock"><span class="dw-i">${I('grid')}</span><span class="dw-t"><b>Espacio de trabajo</b><small>Varias marcas y perfiles</small></span><span class="pro">PRO</span></button>`;
 root.querySelector('.dw-p').innerHTML=`
 <div class="dw-h"><span class="mav">${esc((em||'?').charAt(0).toUpperCase())}</span><div class="min-w-0 flex-1"><div class="dw-em">${esc(em)}</div><span class="badge ${pro?'pro':''}">${pro?I('crown','sm'):''}${tr?'Prueba · '+tr.days+(tr.days===1?' día':' días'):'Plan '+(pro?'Pro':'Free')}</span></div><button type="button" class="iconbtn" aria-label="Cerrar menú" data-a="close">${I('x')}</button></div>
 <div class="dw-body">
 ${sl?`<div style="margin-top:14px">${sl}</div>`:''}
 <div class="sec-label dw-l">Cuenta y acceso</div>
 <div class="dw-c">${row('push','bell','Notificaciones Push',pushOff?'Desactivadas':'Avisos de publicación en tu teléfono')}${row('mail','mail','Configuración de correo electrónico',esc(em))}${tgl('bio','finger','Huella digital para entrar',nat?'Pide tu huella al abrir la app':'Solo disponible en la app Android',bioOn(),!nat)}</div>
 <div class="sec-label dw-l">Plan y workspace</div>
 <div class="dw-c">${row('plans','crown','Ver planes y suscripción',pro?(tr?'Prueba gratis · quedan '+tr.days+(tr.days===1?' día':' días'):'Plan Pro activo'):'Free · Pro desde $7.50/mes')}${test}${aib}${wsb}</div>
 <div class="sec-label dw-l">Configuración de la APK</div>
 <div class="dw-c">${themeBlock()}${langBlock()}${tgl('confirm','shield','Confirmar antes de publicar','Muestra un resumen antes de enviar',pref('confirm'))}${tgl('lastnet','link','Recordar última red usada','Preselecciona tus redes de la última vez',pref('lastnet'))}${tgl('histopen','chart','Ver historial al abrir','La app abre directo en Historial',pref('histopen'))}${row('export','download','Exportar historial','CSV / Excel · '+nh+' publicaci'+(nh===1?'ón':'ones'))}</div>
 <div class="sec-label dw-l">Soporte y legal</div>
 <div class="dw-c">${row('feedback','msg','Enviar sugerencia / Reportar error','Cuéntanos qué mejorar')}${row('help','help','Centro de ayuda y tutoriales','Preguntas frecuentes y recorrido')}${row('legal','doc','Términos, Condiciones y Privacidad','Léelos dentro de la app')}${row('del','trash','Eliminar mi cuenta y datos','Borrado en 2 pasos','dng')}</div>
 <button type="button" class="btn dw-out w-full" data-a="logout">${I('logout','sm')} Cerrar sesión</button>
 <p class="dw-ver">PublicaYa v${APP_V} · ${nat?'app Android':'web'}</p></div>`}

const ACT={
 close:()=>closeDrawer(),
 push:()=>{closeDrawer();pushModal()},
 mail:()=>{closeDrawer();mailModal()},
 plans:()=>{closeDrawer();if(plan()==='pro'&&!billingService.trialInfo())plansModal();else upgrade()},   /* en la prueba gratis no hay nada que cancelar: se muestran los planes para suscribirse */
 planfree:()=>{closeDrawer();window.setDevPlan('free')},
 planpro:()=>{closeDrawer();window.setDevPlan('pro')},
 wsnew:()=>{closeDrawer();wsModal()},
 wslock:()=>{closeDrawer();upgrade('Los workspaces son exclusivos del plan Pro.')},
 export:()=>{closeDrawer();exportModal()},
 feedback:()=>{closeDrawer();feedbackModal()},
 help:()=>{closeDrawer();helpModal()},
 legal:()=>{closeDrawer();legalModal('terminos')},
 del:()=>{closeDrawer();delStep1()},
 'theme-auto':()=>setTheme('auto'),'theme-dark':()=>setTheme('dark'),'theme-light':()=>setTheme('light'),'lang-es':()=>{PYLang.set('es');paint()},'lang-en':()=>{PYLang.set('en');paint()},
 logout:()=>doLogout()};
function onChange(e){const t=e.target;if(!t)return;
 if(t.dataset.ws!==undefined){S.ws=t.value;S.sel=new Set();applyLast();closeDrawer();render();
  const w=social.wsList().find(x=>x.id===S.ws);toast('Espacio de trabajo: '+(w?w.name:''),'ok');return}
 const k=t.dataset.sw;if(!k)return;
 if(k==='bio')return toggleBio(t);
 setPref(k,t.checked);
 if(k==='lastnet'){if(t.checked)saveLast();else LS.del(LNK)}
 const PT={confirm:['Confirmación antes de publicar activada ✓','Confirmación antes de publicar desactivada'],lastnet:['Se recordará tu última red ✓','Ya no se recordará la última red'],histopen:['La app abrirá directo en Historial ✓','La app abrirá como siempre']};
 if(PT[k])toast(PT[k][t.checked?0:1],t.checked?'ok':'')}
async function toggleBio(t){
 if(!t.checked){LS.del('py_bio');toast('Huella desactivada');return}
 t.disabled=true;
 const a=await Bio.available();
 if(!a.ok){t.checked=false;t.disabled=false;return toast(a.why,'err')}
 const r=await Bio.ask('Confirma tu huella para activar el bloqueo');
 t.disabled=false;
 if(r==='ok'){LS.set('py_bio',session().email);toast('Huella activada ✓ · se pedirá al abrir la app','ok')}
 else{t.checked=false;toast(r==='cancel'?'Activación cancelada.':'No se pudo verificar la huella.','err')}}

/* ---------- Notificaciones Push ---------- */
async function pushPerm(){try{const ln=P().LocalNotifications;if(ln){const p=await ln.checkPermissions();return p.display}
 if('Notification' in window)return Notification.permission==='granted'?'granted':Notification.permission==='denied'?'denied':'prompt'}catch{}return'unsupported'}
async function pushModal(){const st=await pushPerm(),on=LS.get('py_push')!=='0',ok=st==='granted';
 const txt=ok?'Permitido':st==='denied'?'Bloqueado en el teléfono':st==='unsupported'?'No disponible aquí':'Falta dar permiso';
 modal(`<div class="grab"></div><div class="flex items-center gap-3" style="margin-bottom:6px"><span class="dw-i">${I('bell')}</span><h2 class="m-title">Notificaciones Push</h2></div>
 <p class="text-sm t2 mb-4">Te avisamos cuando una publicación termina o falla, incluso con la app en segundo plano.</p>
 <div class="dw-c" style="margin-bottom:14px"><label class="dw-r"><span class="dw-t"><b>Avisos de publicación</b><small>Publicada, programada y errores</small></span><input type="checkbox" class="sw" ${on?'checked':''} onchange="DW.pushSet(this.checked)"></label>
 <div class="dw-r static"><span class="dw-t"><b>Permiso del teléfono</b><small>${txt}</small></span></div></div>
 ${ok?`<button class="btn w-full" style="min-height:50px;margin-bottom:10px" onclick="DW.pushTest()">${I('bell','sm')} Enviar aviso de prueba</button>`:(st==='denied'?`<p class="text-xs t3 mb-4">Actívalas en Ajustes del teléfono &gt; Apps &gt; PublicaYa &gt; Notificaciones.</p>`:st==='unsupported'?'':`<button class="cta mb-3" onclick="DW.pushPerm()">Permitir notificaciones</button>`)}
 <button class="btn w-full" style="min-height:50px" onclick="closeModal()">Cerrar</button>`,'top')}
DW.pushSet=async v=>{LS.set('py_push',v?'1':'0');if(v)await askNotifPerm();try{if(window.PYPush)v?await PYPush.on():await PYPush.off()}catch{}   /* servidor: quita o vuelve a registrar el token de este dispositivo en device_tokens */
 toast(v?'Avisos activados':'Avisos desactivados',v?'ok':'')};
DW.pushPerm=async()=>{await askNotifPerm();pushModal()};
DW.pushTest=async()=>{if(!_sn)return;if(LS.get('py_push')==='0')return toast('Activa los avisos primero.','err');await _sn('PublicaYa · Aviso de prueba','¡Listo! Así verás los avisos de tus publicaciones.');toast('Aviso enviado ✓','ok')};

/* ---------- Correo electrónico y contraseña ---------- */
const email=()=>{const s=session();return s?s.email:''};
const sbc=()=>{try{return Cloud.enabled&&Cloud.client&&Cloud.client()}catch{return null}};
function mailModal(){const em=email();
 modal(`<div class="grab"></div><div class="flex items-center gap-3" style="margin-bottom:6px"><span class="dw-i">${I('mail')}</span><h2 class="m-title">Correo electrónico</h2></div>
 <p class="text-sm t2 mb-4">Cuenta actual: <b style="color:var(--tx)">${esc(em)}</b></p>
 <label class="fld">Nuevo correo</label><input id="dwem" type="email" class="inp mb-2" placeholder="nuevo@ejemplo.com" autocomplete="email">
 <button class="btn w-full" style="min-height:50px" onclick="DW.mailSave()">Cambiar correo</button>
 <div class="divider"></div>
 <label class="fld">Nueva contraseña</label><input id="dwpw" type="password" class="inp mb-2" placeholder="Mínimo 6 caracteres" autocomplete="new-password">
 <button class="btn w-full" style="min-height:50px" onclick="DW.passSave()">Cambiar contraseña</button>
 <button class="btn w-full" style="min-height:50px;margin-top:14px" onclick="closeModal()">Cerrar</button>`,'top')}
DW.mailSave=async()=>{const v=($('#dwem').value||'').trim();
 if(!/^\S+@\S+\.\S+$/.test(v))return toast('Correo no válido.','err');
 if(v.toLowerCase()===email().toLowerCase())return toast('Ese ya es tu correo actual.','err');
 try{const sb=sbc();
  if(sb){const r=await sb.auth.updateUser({email:v},{emailRedirectTo:Cloud.redirect()});if(r.error)throw r.error;
   closeModal();toast('Te enviamos un enlace de confirmación. El cambio se aplica al confirmarlo (revisa también el spam).','ok')}
  else{const s=store.get('py_session',null);if(!s)throw new Error('Sin sesión.');s.email=v;store.set('py_session',s);closeModal();toast('Correo actualizado ✓','ok');render()}}
 catch(e){toast(Cloud.message?Cloud.message(e):(e.message||'No se pudo cambiar el correo.'),'err')}};
DW.passSave=async()=>{const v=$('#dwpw').value||'';
 if(v.length<6)return toast('La contraseña necesita al menos 6 caracteres.','err');
 const sb=sbc();if(!sb)return toast('En modo demo no hay contraseña que cambiar.','err');
 try{const r=await sb.auth.updateUser({password:v});if(r.error)throw r.error;closeModal();toast('Contraseña actualizada ✓','ok')}
 catch(e){toast(Cloud.message?Cloud.message(e):(e.message||'No se pudo cambiar la contraseña.'),'err')}};

/* ---------- Planes y suscripción ---------- */
/* Estado de la suscripción (Pro): lo que diga billingService.subscriptionStatus(); null = aún sin dato del servidor */
const CYN={month:'Pro Mensual',quarter:'Pro Trimestral',year:'Pro Anual (Agencia)'};
/* ciclo activo: solo se conoce en la simulación local (py_dev_cycle); con pagos reales vendrá de la fila de "subscriptions" */
const curCycle=()=>{try{const c=SIM()&&store.get('py_dev_cycle',null);return CYN[c]?c:null}catch{return null}};
function subBlock(){let st=null;try{st=billingService.subscriptionStatus()}catch{}
 const cy=curCycle();
 const line=!st?'Suscripción Pro activa':st.cancelAtEnd?'Cancelado · Pro disponible hasta '+(st.end?new Date(st.end).toLocaleDateString('es'):'el fin del periodo'):'Renovación automática activa';
 return`<div class="dw-pl" style="margin-bottom:12px"><div class="text-sm t2">Plan actual</div><b style="font-size:16px">${cy?CYN[cy]:'Pro'}</b><div class="text-sm" style="margin-top:4px;color:var(--ok,#6EE7B7)">${line}</div></div>
 <p class="text-xs t3 mb-3">Si cancelas, seguirás teniendo acceso Pro hasta que termine el periodo que ya pagaste.</p>
 <button type="button" class="link mut mb-3" style="display:block;margin:0 auto 6px" onclick="DW.manage()">Administrar / Cancelar suscripción</button>`}
DW.manage=async()=>{try{await billingService.manageSubscription();closeModal();render()}catch(e){toast(e&&e.message||'No se pudo abrir la gestión de la suscripción.','err')}};
function plansModal(){const pro=plan()==='pro',cy=pro?curCycle():null,ck=t=>`<li>${I('check','sm')}${t}</li>`;
 modal(`<div class="grab"></div><h2 class="m-title mb-1">Planes y suscripción</h2><p class="text-sm t2 mb-4">Tu plan actual: <b style="color:var(--tx)">${pro?'Pro':'Free'}</b></p>
 <div class="dw-pl ${pro?'':'cur'}"><div class="flex items-center justify-between"><b>Free</b>${pro?'':'<span class="badge">Plan actual</span>'}</div><div class="text-sm t2" style="margin-top:2px">$0 · para probar</div>
  <ul>${ck('3 publicaciones de prueba')}${ck('Programar publicaciones')}${ck('1 cuenta por red')}${ck('1 workspace')}${ck('15 usos de IA en total (máx. 3 al día)')}</ul></div>
 <div class="dw-pl gold ${cy==='month'?'cur':''}"><div class="flex items-center justify-between"><b>Pro Mensual</b><span class="badge ${cy==='month'?'pro':''}">Básico${cy==='month'?' • PLAN ACTUAL':''}</span></div><div class="text-sm t2" style="margin-top:2px">$10 / mes</div>
  <ul>${ck('Publicaciones ilimitadas (TikTok, IG, YT, FB, X)')}${ck('Subtítulos con IA y encuadre 9:16')}${ck('Textos con IA')}${ck('3 workspaces')}${ck('100 usos de IA al mes (máx. 15 al día)')}</ul></div>
 <div class="dw-pl gold ${cy==='quarter'?'cur':''}"><div class="flex items-center justify-between"><b>Pro Trimestral</b><span class="badge pro">AHORRA 20%${cy==='quarter'?' • PLAN ACTUAL':''}</span></div><div class="text-sm t2" style="margin-top:2px">$24 / 3 meses (Equivale a $8/mes)</div>
  <ul>${ck('Todo lo de Pro Mensual')}${ck('4 workspaces')}${ck('150 usos de IA al mes (máx. 20 al día)')}${ck('Facturado cada 3 meses')}</ul></div>
 <div class="dw-pl gold ${cy==='year'?'cur':''}"><div class="flex items-center justify-between"><b>Pro Anual (Agencia)</b><span class="badge pro">AHORRA 25%${cy==='year'?' • PLAN ACTUAL':''}</span></div><div class="text-sm t2" style="margin-top:2px">$90 / año (Equivale a $7.50/mes)</div>
  <ul>${ck('Todo lo de Pro Mensual')}${ck('5 workspaces/marcas')}${ck('200 usos de IA al mes (máx. 25 al día)')}</ul></div>
 ${pro?subBlock()
 :`<button class="cta gold" style="margin-bottom:10px" onclick="upgrade()">${I('crown')} Suscribirme a Pro · elegir plan</button>`}
 <button class="btn w-full" style="min-height:50px" onclick="closeModal()">Cerrar</button>`)}
DW.toFree=()=>{closeModal();setPlan('free')};

/* ---------- Exportar historial ---------- */
function exportModal(){const n=social.history().length;
 if(!n)return toast('Aún no hay publicaciones para exportar.','err');
 modal(`<div class="grab"></div><div class="flex items-center gap-3" style="margin-bottom:6px"><span class="dw-i">${I('download')}</span><h2 class="m-title">Exportar historial</h2></div>
 <p class="text-sm t2 mb-4">${n} publicaci${n===1?'ón':'ones'} registradas. Elige el formato.</p>
 <div class="grid gap-3"><button class="btn" style="min-height:52px" onclick="DW.exp('xlsx')">${I('download','sm')} Excel (.xlsx)${plan()==='pro'?'':'<span class="pro">PRO</span>'}</button><button class="btn" style="min-height:52px" onclick="DW.exp('csv')">${I('download','sm')} CSV (.csv)${plan()==='pro'?'':'<span class="pro">PRO</span>'}</button><button class="btn" style="min-height:52px" onclick="closeModal()">Cancelar</button></div>`,'top')}
DW.exp=k=>{closeModal();skipLock(180000);
 if(plan()==='free')return upgrade('Exportar el historial a Excel o CSV es exclusivo del plan Pro.');
 if(k==='csv')return exportCsvLegacy();
 return exportCsv()};

/* ---------- Sugerencia / reporte de error ---------- */
function feedbackModal(){
 modal(`<div class="grab"></div><div class="flex items-center gap-3" style="margin-bottom:6px"><span class="dw-i">${I('msg')}</span><h2 class="m-title">Sugerencia o error</h2></div>
 <p class="text-sm t2 mb-4">Tu mensaje nos ayuda a mejorar PublicaYa.</p>
 <label class="fld">Tipo</label><select id="fbt" class="inp mb-3"><option>Sugerencia</option><option>Reportar error</option><option>Otro</option></select>
 <label class="fld">Mensaje</label><textarea id="fbm" rows="5" class="inp mb-3" placeholder="Cuéntanos qué pasó o qué te gustaría ver…"></textarea>
 <label class="row mb-4" style="gap:10px"><span class="text-sm">Incluir datos técnicos (versión, plan, dispositivo)</span><input id="fbi" type="checkbox" class="sw" checked></label>
 <div class="grid grid-cols-2 gap-3"><button class="btn" style="min-height:52px" onclick="closeModal()">Cancelar</button><button class="cta" style="padding:13px" onclick="DW.fbSend()">Enviar</button></div>`,'top')}
DW.fbSend=async()=>{const t=$('#fbt').value,m=($('#fbm').value||'').trim();
 if(m.length<10)return toast('Cuéntanos un poco más (mínimo 10 caracteres).','err');
 const info=$('#fbi').checked?`\n\n— Datos técnicos —\nApp: PublicaYa v${APP_V} (${native()?'Android':'web'})\nPlan: ${plan()}\nCuenta: ${email()}\nDispositivo: ${navigator.userAgent}`:'';
 const subject='[PublicaYa] '+t,body=m+info,to=(window.PY_CONFIG&&PY_CONFIG.CONTACT_EMAIL)||'';
 if(to){location.href='mailto:'+to+'?subject='+encodeURIComponent(subject)+'&body='+encodeURIComponent(body);closeModal();toast('Se abrió tu app de correo para enviarlo ✓','ok');return}
 /* sin CONTACT_EMAIL en config.js: se comparte o se copia el mensaje */
 try{skipLock(120000);const Sh=P().Share;
  if(Sh&&Sh.share){await Sh.share({title:subject,text:body,dialogTitle:'Enviar sugerencia o reporte'});closeModal();return}
  if(navigator.share){await navigator.share({title:subject,text:body});closeModal();return}
  await navigator.clipboard.writeText(subject+'\n\n'+body);closeModal();toast('Mensaje copiado. Pégalo y envíalo a soporte.','ok')}
 catch(e){if(/abort|cancel|dismiss/i.test(String((e&&(e.name+' '+e.message))||'')))return;toast('No se pudo enviar. Inténtalo otra vez.','err')}};

/* ---------- Centro de ayuda y tutoriales ---------- */
function helpModal(){
 const Q=[['¿Cómo publico un video?','En Estudio sigues 4 pasos: eliges el video o las imágenes, marcas las redes, escribes título, descripción y hashtags, y tocas Publicar (o programas la fecha y hora).'],
  ['¿Cómo conecto mis redes?','Ve a la pestaña Cuentas y toca Conectar en cada red. Con el plan Pro puedes añadir varias cuentas por red y usar workspaces.'],
  ['¿Cómo programo una publicación?','La programación en segundo plano estará disponible próximamente. Por ahora, en el paso 4 usa «Ahora» para publicar al instante. Cuando se active, elegirás día y hora y se publicará sola desde el servidor, aunque cierres la app.'],
  ['¿Qué pasa si falla una red?','Si el fallo es temporal (red saturada, límite momentáneo), se reintenta sola: 1 intento y hasta 2 reintentos, con una pausa corta. Si sigue fallando, o el error no se arregla solo (permiso, cuenta o límite diario), aparece un aviso con la red afectada y un botón para reintentar solo esa red.'],
  ['¿Qué incluye el plan Pro?','Publicaciones ilimitadas, subtítulos automáticos y encuadre 9:16, IA para textos, workspaces, métricas y exportar a Excel.'],
  ['¿Cómo exporto mi historial?','Desde este menú: Configuración de la APK > Exportar historial, o en la pestaña Historial. Disponible en el plan Pro.'],
  ['¿Cómo borro mis datos?','En este menú: Soporte y legal > Eliminar mi cuenta y datos. Se pide una confirmación en dos pasos.']];
 modal(`<div class="grab"></div><div class="flex items-center gap-3" style="margin-bottom:6px"><span class="dw-i">${I('help')}</span><h2 class="m-title">Centro de ayuda</h2></div>
 <p class="text-sm t2 mb-4">Respuestas rápidas y un recorrido por la app.</p>
 <div class="grid grid-cols-2 gap-2 mb-4"><button class="btn" style="min-height:50px" onclick="DW.tour()">${I('play','sm')} Ver recorrido</button><button class="btn" style="min-height:50px" onclick="DW.goAcc()">${I('link','sm')} Conectar redes</button></div>
 <div class="dw-faq">${Q.map(x=>`<details><summary>${x[0]}</summary><p>${x[1]}</p></details>`).join('')}</div>
 <button class="btn w-full" style="min-height:50px;margin-top:6px" onclick="DW.fb()">${I('msg','sm')} ¿Sigues con dudas? Escríbenos</button>
 <button class="btn w-full" style="min-height:50px;margin-top:10px" onclick="closeModal()">Cerrar</button>`)}
DW.tour=()=>{closeModal();proIntro(0)};
DW.goAcc=()=>{closeModal();S.tab='acc';window.scrollTo(0,0);render()};
DW.fb=()=>{closeModal();feedbackModal()};

/* ---------- Términos, Condiciones y Privacidad (vistas legibles dentro de la app) ---------- */
const LEG=[['terminos','Términos'],['privacidad','Privacidad'],['eliminar-datos','Tus datos']];
function legalModal(tab){
 modal(`<div class="grab"></div><h2 class="m-title mb-3">Legal y privacidad</h2>
 <div class="seg mb-3" id="dwlt">${LEG.map(([k,l])=>`<button class="${k===tab?'on':''}" data-k="${k}" onclick="DW.legal('${k}')">${l}</button>`).join('')}</div>
 <iframe id="dwfr" class="dw-fr" title="Documento legal" src="${tab}.html" onload="DW.frLoad(this)"></iframe>
 <button class="btn w-full" style="min-height:50px;margin-top:12px" onclick="closeModal()">Cerrar</button>`)}
DW.legal=k=>{const f=$('#dwfr');if(f)f.src=k+'.html';document.querySelectorAll('#dwlt button').forEach(b=>b.classList.toggle('on',b.dataset.k===k))};
DW.frLoad=f=>{try{const d=f.contentDocument,st=d.createElement('style');
 st.textContent='.back{display:none!important}body{padding-top:8px}'+(effTheme()==='light'?':root{--bg:#F2F4FB;--card:#fff;--bd:rgba(14,21,48,.12);--t1:#0E1530;--t2:#4B567C;--t3:#7580A6;--ac:#4C5FE0;--er:#C53030}a{color:#3F51D0}':'');
 d.head.append(st)}catch{}};

/* ---------- Eliminar mi cuenta y datos (confirmación en 2 pasos) ---------- */
function delStep1(){
 modal(`<div class="grab"></div><div class="empty" style="padding:6px 0 18px"><div class="eic" style="color:var(--er);background:var(--ers);border-color:rgba(248,113,113,.3)">${I('alert')}</div><b>¿Eliminar tu cuenta y tus datos?</b><span class="text-sm" style="max-width:36ch">Se borrarán tu historial, publicaciones programadas, workspaces, cuentas conectadas y ajustes. No borra lo que ya publicaste en tus redes y no se puede deshacer.</span></div>
 <div class="grid grid-cols-2 gap-3"><button class="btn" style="min-height:52px" onclick="closeModal()">Cancelar</button><button class="cta dangerbg" style="padding:13px" onclick="DW.del2()">Continuar</button></div>`,1)}
DW.del2=()=>{
 modal(`<div class="grab"></div><h2 class="m-title mb-1" style="color:#FCA5A5">Confirmación final</h2><p class="text-sm t2 mb-4">Para confirmar, escribe <b style="color:var(--tx)">ELIMINAR</b> en el recuadro.</p>
 <input id="dwdel" class="inp mb-4" autocomplete="off" autocapitalize="characters" placeholder="ELIMINAR" oninput="DW.delChk(this.value)">
 <div class="grid grid-cols-2 gap-3"><button class="btn" style="min-height:52px" onclick="closeModal()">Cancelar</button><button id="dwdelb" class="cta dangerbg" style="padding:13px" disabled onclick="DW.delGo()">Eliminar todo</button></div>`,'top')};
DW.delChk=v=>{const b=$('#dwdelb');if(b)b.disabled=String(v).trim().toUpperCase()!=='ELIMINAR'};
let deleting=false;
DW.delGo=async()=>{if(deleting)return;const inp=$('#dwdel');if(!inp||inp.value.trim().toUpperCase()!=='ELIMINAR')return;
 deleting=true;const b=$('#dwdelb');if(b){b.disabled=true;b.textContent='Eliminando…'}
 let full=false;
 try{
  const sb=sbc(),u=Cloud.enabled&&Cloud.user();
  if(sb&&u){
   try{await Cloud.flush()}catch{}                                         /* nada pendiente por subir: evita que se vuelva a crear lo borrado */
   {const ses=(await sb.auth.getSession()).data.session,cf=window.PY_CONFIG||{};let res,j=null;   /* Edge Function «delete-account»: borra Auth, tablas y archivos (R2 y Storage) */
   try{res=await fetch(cf.SUPABASE_URL+'/functions/v1/delete-account',{method:'POST',headers:{Authorization:'Bearer '+(ses&&ses.access_token),apikey:cf.SUPABASE_KEY,'Content-Type':'application/json'},body:JSON.stringify({confirm:true})});j=await res.json().catch(()=>null)}
   catch{const x=new Error('Sin conexión con el servidor. Revisa tu internet e inténtalo otra vez.');x.py=1;throw x}
   if(!res.ok||!j||j.ok===false){const x=new Error((j&&j.message)||('No se pudo eliminar la cuenta (error '+res.status+'). Si acabas de actualizar la app, despliega la función delete-account.'));x.py=1;throw x}
   full=true}   /* borra también el acceso, si existe la función en Supabase */
   if(!full){try{await sb.from('user_state').delete().eq('user_id',u.id)}catch{}}}
  /* ajustes y datos locales (se conserva solo la marca de "intro vista") */
  Object.keys(localStorage).filter(k=>/^py_/.test(k)&&k!=='py_intro_seen').forEach(k=>LS.del(k));
  authService.signOut();render();
  deleting=false;
  modal(`<div class="grab"></div><div class="empty" style="padding:6px 0 16px"><div class="eic" style="color:var(--ok,#6EE7B7)">${I('check')}</div><b>${full?'Cuenta eliminada':'Datos eliminados'}</b><span class="text-sm" style="max-width:36ch">${full?'Borramos tu cuenta y tus datos. Gracias por usar PublicaYa.':'Borramos tus datos y cerramos tu sesión. El acceso (correo y contraseña) se elimina siguiendo el proceso de la página «Eliminar datos»; si quieres acelerarlo, escríbenos desde ahí.'}</span></div>
  ${full?'':`<a class="btn w-full" style="min-height:50px;margin-bottom:10px" href="eliminar-datos.html" target="_blank" rel="noopener">Ver cómo completar la eliminación</a>`}<button class="cta" onclick="closeModal()">Entendido</button>`,'center')}
 catch(e){deleting=false;toast(e&&e.py?e.message:'No se pudo completar la eliminación. Revisa tu conexión e inténtalo otra vez.','err');if(b){b.disabled=false;b.textContent='Eliminar todo'}}};
})();
