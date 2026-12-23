/* PublicaYa · Portada del video: tira de fotogramas (filmstrip).
   - Saca 10 miniaturas reales del video (56 px de alto, JPEG liviano) con <video> + <canvas>, una sola vez por video.
   - Un marcador se arrastra (o se toca) sobre la tira: el video de arriba salta a ese segundo y la portada queda elegida.
   - La portada se guarda igual que antes (S.cover = JPEG), así Programadas y la subida siguen funcionando.
   - Se muestra justo debajo del reproductor; si el video aún carga o son fotos, no aparece. */
(function(g){'use strict';
const N=10,H=56,CV={key:'',frames:null,busy:false,drag:false,raf:0,t:0};
const q=s=>document.querySelector(s);
const fmt=t=>{t=Math.max(0,Math.round(Number(t)||0));return String(Math.floor(t/60)).padStart(2,'0')+':'+String(t%60).padStart(2,'0')};
const CSS=`.cv-wrap{margin:0 0 14px;padding:12px 12px 10px;border-radius:20px;background:rgba(8,13,30,.55);border:1px solid var(--bd2)}
.cv-head{display:flex;align-items:center;gap:10px;margin-bottom:12px}.cv-head b{font-size:14px}
.cv-time{font-variant-numeric:tabular-nums;font-size:12.5px;font-weight:700;color:#C7D1FF;background:rgba(128,151,255,.14);padding:3px 9px;border-radius:99px}
.cv-up{margin-left:auto;min-height:32px;padding:0 12px;font-size:12.5px;width:auto}
.cv-strip{position:relative;height:${H+4}px;touch-action:none;user-select:none;-webkit-user-select:none;cursor:pointer;margin:0 6px}
.cv-frames{display:flex;height:100%;gap:2px;border-radius:12px;overflow:hidden}
.cv-frames i{flex:1;min-width:0;background:#141c3a center/cover no-repeat;border-radius:5px}
.cv-mark{position:absolute;top:-6px;bottom:-6px;width:4px;margin-left:-2px;border-radius:4px;background:#fff;box-shadow:0 0 0 2px #5068F0,0 6px 14px -4px #000;pointer-events:none}
.cv-mark::before{content:"";position:absolute;top:-5px;left:50%;width:12px;height:12px;margin-left:-6px;border-radius:50%;background:#fff;box-shadow:0 0 0 2px #5068F0}
.cv-cur{display:flex;align-items:center;gap:10px;margin-top:12px;font-size:12.5px;color:var(--t2)}
.cv-cur img{height:44px;border-radius:8px;border:1.5px solid var(--ok)}
.cv-cur .link{margin-left:auto}`;
if(!document.getElementById('cv-css')){const s=document.createElement('style');s.id='cv-css';s.textContent=CSS;document.head.appendChild(s)}

const curHTML=()=>S.cover
 ?`<img src="${S.cover}" alt="Portada"><span>Portada elegida</span><button class="link" onclick="S.cover=null;toast('Portada quitada');render()">Quitar</button>`
 :'<span>Toca o arrastra la tira para elegir la portada</span>';

/* HTML de la tira (la llama mediaView justo debajo del reproductor) */
g.cvStrip=function(vid,m){
 if(!vid||!S.url||!m||!(m.d>0))return'';
 const fr=(CV.key===S.url&&CV.frames)||[],p=Math.min(100,Math.max(0,(Number(S.seek)||0)/m.d*100));
 return`<div class="cv-wrap" id="cover-sec"><div class="cv-head"><b>Portada</b><span class="cv-time" id="cv-time">${fmt(S.seek)} / ${fmt(m.d)}</span><label class="btn sm cursor-pointer cv-up">${I('image','sm')} Subir imagen<input type="file" accept="image/*" class="hidden" onchange="upCover(this.files[0]);this.value=''"></label></div>
<div class="cv-strip" id="cv-strip" aria-label="Elegir portada del video" onpointerdown="cvDown(event)"><div class="cv-frames">${Array.from({length:N},(_,i)=>`<i${fr[i]?` style="background-image:url(${fr[i]})"`:''}></i>`).join('')}</div><div class="cv-mark" id="cv-mark" style="left:${p}%"></div></div>
<div class="cv-cur" id="cv-cur">${curHTML()}</div>
<img class="hidden" alt="" src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==" onload="cvInit()"></div>`};

/* Después de dibujar: deja el video en el segundo elegido y saca las miniaturas (una sola vez por video) */
g.cvInit=function(){
 const m=S.meta;if(!S.url||!m||!(m.d>0))return;
 const vv=q('#vid');
 if(vv&&Number(S.seek)>0){const set=()=>{try{vv.currentTime=Number(S.seek)}catch(e){}};vv.readyState>0?set():vv.addEventListener('loadedmetadata',set,{once:true})}
 if(CV.key===S.url&&CV.frames&&CV.frames.every(Boolean))return;
 if(CV.busy&&CV.key===S.url)return;
 CV.key=S.url;CV.frames=new Array(N).fill('');CV.busy=true;
 const url=S.url,d=m.d,v=document.createElement('video'),c=document.createElement('canvas');
 v.muted=true;v.playsInline=true;v.preload='auto';v.src=url;
 const wait=(ev,ms)=>new Promise(r=>{let done=false;const f=()=>{if(!done){done=true;v.removeEventListener(ev,f);r()}};v.addEventListener(ev,f);setTimeout(f,ms)});
 (async()=>{try{
  if(!v.videoWidth)await wait('loadedmetadata',6000);
  if(!v.videoWidth)return;
  c.height=H;c.width=Math.max(1,Math.round(H*v.videoWidth/v.videoHeight));
  const x=c.getContext('2d');
  for(let i=0;i<N;i++){
   if(S.url!==url)return;
   const sk=wait('seeked',4000);v.currentTime=Math.min(d-.05,Math.max(0,(i+.5)/N*d));await sk;
   x.drawImage(v,0,0,c.width,c.height);
   const u=c.toDataURL('image/jpeg',.6);CV.frames[i]=u;
   const el=document.querySelectorAll('#cv-strip .cv-frames i')[i];if(el)el.style.backgroundImage='url('+u+')'}
 }catch(e){}finally{CV.busy=false;try{v.removeAttribute('src');v.load()}catch(e){}}})()};

/* Arrastrar / tocar la tira */
function pos(ev){const r=q('#cv-strip').getBoundingClientRect(),x=Math.min(Math.max(ev.clientX-r.left,0),r.width);return{p:x/r.width,t:S.meta.d*x/r.width}}
function move(ev){
 if(!CV.drag)return;const o=pos(ev);S.seek=Math.round(o.t*10)/10;CV.t=S.seek;
 const mk=q('#cv-mark'),tm=q('#cv-time'),v=q('#vid');
 if(mk)mk.style.left=(o.p*100)+'%';if(tm)tm.textContent=fmt(S.seek)+' / '+fmt(S.meta.d);
 if(v){if(!v.paused)v.pause();if(!CV.raf)CV.raf=requestAnimationFrame(()=>{CV.raf=0;try{v.currentTime=CV.t}catch(e){}})}}
function up(ev){
 if(!CV.drag)return;CV.drag=false;
 const el=q('#cv-strip');if(el){el.onpointermove=el.onpointerup=el.onpointercancel=null;try{el.releasePointerCapture(ev.pointerId)}catch(e){}}
 const v=q('#vid');if(!v)return;
 if(CV.raf){cancelAnimationFrame(CV.raf);CV.raf=0;try{v.currentTime=CV.t}catch(e){}}
 const grab=()=>{try{const c=document.createElement('canvas');c.width=v.videoWidth;c.height=v.videoHeight;c.getContext('2d').drawImage(v,0,0);S.cover=c.toDataURL('image/jpeg',.85);const e=q('#cv-cur');if(e)e.innerHTML=curHTML()}catch(e){toast('No se pudo capturar la portada.','err')}};
 if(!v.videoWidth)return toast('El video aún no está listo.','err');
 v.seeking?v.addEventListener('seeked',grab,{once:true}):grab()}
g.cvDown=function(ev){
 const el=q('#cv-strip');if(!el||!S.meta)return;ev.preventDefault();CV.drag=true;
 try{el.setPointerCapture(ev.pointerId)}catch(e){}
 el.onpointermove=move;el.onpointerup=el.onpointercancel=up;move(ev)};
})(window);
